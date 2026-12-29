import * as THREE from "three";
import { createClipSet, sampleClip } from "../../engine/anim/clip-set.js";
import { PoseBuffer } from "../../engine/anim/pose-buffer.js";
import { rigFromBones } from "../../engine/anim/rig.js";
import { poseByQuaternion } from "../../engine/core/scene-matrices.js";
import { fillModelSlots } from "../../engine/world/model-slots.js";

// All copies of a GLB share one rig and its clip samplers.
// Each copy writes only its own cloned bones.
const byClips = new WeakMap();
function bindPose(crew, clips) {
  const bones = [];
  crew.traverse(o => {
    if (o.isBone) { bones.push(o); poseByQuaternion(o); }
  });
  let set = byClips.get(clips);
  if (!set) {
    set = createClipSet(clips, rigFromBones(bones, crew));
    byClips.set(clips, set);
  }
  const idle = set.get("Idle"), fire = set.get("Fire"), volley = set.get("Burst"), salute = set.get("Salute"), dead = set.get("Dead");
  const look = set.get("Look"), reach = set.get("Reach"), finish = set.get("Finish");
  const pose = new PoseBuffer(bones.length), from = new PoseBuffer(bones.length);
  const row = new Float64Array(4); // clip time, previous pose, reach and departure weights
  const via = new PoseBuffer(bones.length).copy(set.rig.rest);
  const passes = new Uint8Array(bones.length);
  if (reach) {
    sampleClip(reach,row,0,via);
    for (const {bone} of reach.tracks) passes[bone] = 1;
  }
  let active = null, last = -Infinity, changed = -Infinity, idleStart = 0;
  return (phase, clock, death = -1, take = phase < 1 ? "Fire" : "Idle") => {
    // Fire and Burst meet at the same captured pose. Only blend when
    // entering/leaving the volley, or falling. A reset/seek starts clean.
    const clip = death >= 0 ? dead : set.get(take);
    const action = clip === volley || clip === salute || clip === finish ? fire : clip;
    const dt = clock - last;
    const fade = action === dead ? .12 : action === idle ? .31 : .265;
    if (dt === 0 && action === active && clock - changed < fade) return;
    if (dt < 0 || dt > .1 || (dt === 0 && action !== active)) { changed = -Infinity; idleStart = 0; }
    else if (active !== action) {
      changed = last;
      from.copy(pose);
      // Rejoin the sway with the loading arm down, whatever the salvo length.
      if (action === idle) idleStart = last+fade-idle.duration;
    }
    const left = fade - (clock - changed);
    active = action;
    last = clock;
    row[0] = action === idle ? (clock-idleStart) % idle.duration
      : action === dead ? Math.min(death, dead.duration) : phase * clip.duration;
    pose.copy(set.rig.rest);
    sampleClip(clip, row, 0, pose);
    if (look && action === idle) {
      row[0] = clock % look.duration;
      sampleClip(look, row, 0, pose);
    }
    if (left > 0) {
      // Clear the torso with a spherical arc through the forward reach.
      const { smoothstep } = THREE.MathUtils;
      row[1] = smoothstep(left,0,fade);
      row[2] = smoothstep(left,0,.88*fade);
      row[3] = smoothstep(left,.15*fade,fade);
      for (let i = 0; i < bones.length; i++) {
        if (action !== dead && passes[i]) {
          pose.slerpBone(i,via,row,2);
          pose.slerpBone(i,from,row,3);
        } else pose.slerpBone(i,from,row,1);
      }
    }
    pose.writeBones(bones);
  };
}

export function createMortarCrew(id = "canoa") {
  const crew = new THREE.Group();
  crew.name = "MortarCrew";
  crew.userData.pose = () => {};
  crew.userData.modelSlot = { id, filled(sockets, clips) {
    if (!clips?.length) return;
    crew.userData.pose = bindPose(crew, clips);
    crew.userData.pose(1, 0); // A late fill missed the mount's initial pose.
  } };
  fillModelSlots(crew);
  return crew;
}
