import * as THREE from "three";
import { bindInstanceRig } from "../../engine/render/instance-appearance.js";
import { RigActor } from "../../engine/render/actors/rig-actor.js";
import { bindRigShapes } from "../../engine/render/actors/rig-file.js";
import { MIXAMO_NAMES } from "../../content/actors/mixamo-bones.js";
import { FOOTING } from "../../content/anim/chibi-humanoid.js";
import { poseRefresh } from "./pose-sections.js";
import { dropWind } from "./chibi-procedural.js";

// One copy's rig dress (a look with `dress`, rig-skin.js): the rig actor
// (engine/render/actors/rig-actor.js: its own toon shaders, every character's lines, face
// layers and spring chains) in the copy's wrapper, its mixamo bones posed from
// the copy's pose, so it plays the skin's clips, holds and IK; its chains
// (robe, sleeves, sash, tassels) swing on them.
// rig, ops: the skin's engine rig and bone math (engine/anim); pose: the
// copy's pose buffer, read by update(); root: what moves in the world.
export function createRigDress({ look, skin, wrapper, root, animator, rig, ops, pose }) {
  const { scale, floor, light } = look.dress;
  // Its lines are every character's crayon (chibi-skins.js: the paper loads there).
  const actor = new RigActor(structuredClone(skin.rig.data), skin.rig.maps,
    { light, lineLook: "crayon", floorGap: FOOTING.clear / scale });
  // Only parts weighted to a spring chain rest against the window.
  // Keep skin driven by the hands and feet on its ordinary ground plane.
  const fixed = actor.parts.filter(p => p.low && !p.g.attributes.bendBones0.array
    .some(i => actor.bones[i % actor.bones.length].chain));
  actor.group.scale.setScalar(scale);
  actor.group.position.y = floor * scale;
  wrapper.add(actor.group);
  // Its lines are on already (the scene's outline pass leaves its parts alone).
  actor.group.traverse((object) => { if (object.isMesh) object.userData.outlined = true; });
  // The eyes through the hair show only from the front: the camera of the frame it is drawn in.
  actor.parts[0].meshes[0].onBeforeRender = (renderer, scene, camera) => actor.faceGhosts(camera);
  // A rig bone's turn is from its T pose, so each bone's turn at rest is undone.
  const frame = new Float64Array(4), rigIndex = new Map(actor.bones.map((bone, i) => [bone.n, i]));
  const links = rig.names.map((name, i) => ({ i, to: actor.bones[rigIndex.get(MIXAMO_NAMES[name])],
    rest: new THREE.Quaternion().fromArray(ops.modelRotation(rig.rest, i, frame, 0)).invert() })).filter((link) => link.to);
  for (const { to } of links) to.driven = true;
  let shown = rig.rest;
  actor.drive(() => {
    for (const { i, to, rest } of links) {
      to.w.fromArray(ops.modelPosition(shown, i, frame, 0)).divideScalar(scale);
      to.w.y -= floor;
      to.wq.fromArray(ops.modelRotation(shown, i, frame, 0)).multiply(rest);
    }
  });
  shown = pose;
  let clock = performance.now() / 1000, speed = 0, settled = false;
  const eyes = dressEyes(actor, look.dress.eyes);
  const head = actor.bones[rigIndex.get(MIXAMO_NAMES.Head)], origin = head?.o;
  if (head) head.scale = wrapper.getObjectByName("Head").scale;
  const last = root.position.clone(), velocity = new THREE.Vector3(), delta = new THREE.Vector3();
  // The ground in the rig's metres: the rig is lifted off it with the body (a roll), a height along the
  // world's up in the rig's space (actor.up: the body laid down by its group, a dive's lean, dodge-roll-view.js).
  const turn = new THREE.Quaternion(), at = new THREE.Vector3(), size = new THREE.Vector3();
  const ground = (support = 0) => {
    // The pose refreshed its wrapper, but the rig below it can still be at
    // last frame's height. Read both ends of this offset in the same frame.
    poseRefresh(actor.group, true);
    actor.group.matrixWorld.decompose(at, turn, size);
    actor.up.set(0, 1, 0).applyQuaternion(turn.invert());
    return (root.matrixWorld.elements[13] + support - at.y) / scale;
  };
  return {
    // Once the copy's pose of this frame is done.
    update(now, motion, support, contact, walking = false) {
      const dt = motion.dive?.dt ?? THREE.MathUtils.clamp(now - clock, 0, .1);
      clock = now;
      const rider = motion.rider, atWindow = rider?.seat.role === "window", driving = rider?.seat.steering;
      delta.set(root.position.x - last.x, 0, root.position.z - last.z);
      // Neither a teleport nor the speed of a closed cabin pulls on the cloth.
      if (driving || motion.dive || delta.lengthSq() > 36) velocity.set(0, 0, 0);
      else if (dt > 0) velocity.lerp(delta.divideScalar(dt).clampLength(0, 12), 1 - Math.exp(-12 * dt));
      speed = velocity.length();
      last.copy(root.position);
      // As last drawn: a body moved past its pose (settle) is drawn where it was put, not where its pose
      // holds it before the move (a dive's body lowered onto the ground after it is posed).
      const floor = ground(support);
      if (speed > .001) actor.travel.copy(velocity).divideScalar(speed).applyQuaternion(turn);
      eyes(dt, motion, walking ? actor.travel.x * Math.min(1, speed / 2) : 0, walking,
        animator?.firedAt ? now - animator.firedAt : Infinity);
      const press = actor.press.contactPress.value;
      if (contact?.share && origin) {
        const { point: p, up, along } = contact;
        press.set(origin.x + p.x / scale, origin.y + p.y / scale, origin.z + p.z / scale, contact.share);
        actor.press.pressUp.value.set(up.x, up.y, up.z, contact.curve / scale);
        actor.press.pressAlong.value.set(along.x, along.y, along.z, contact.half / scale);
      } else press.w = 0;
      if (driving) {
        // Bunch the hem over the cushion, away from the closed door.
        actor.up.set(-.30 * Math.sign(rider.gun.userData.driver[0]), 1, 0).normalize();
        actor.floor = (floor + .39 / scale) * actor.up.y;
      } else if (atWindow) {
        // The sill supports loose layers above the door. Its inward
        // slope lets them fall toward the lap, away from the outside.
        actor.up.set(-.42 * rider.x, 1, -.42 * rider.z).normalize();
        actor.floor = (floor + .63 / scale) * actor.up.y;
      } else if (motion.palm != null) {
        actor.floor = floor + motion.lap / scale;
      } else if (motion.handwheel?.angling) {
        // The chair gathers the long hanging sleeves and robe across
        // the knees instead of letting them sink through the shore.
        actor.floor = floor+motion.handwheel.lap/scale;
      } else if (!settled) actor.floor = floor;
      settled = false;
      // A firing snap can land on the same clock tick as the regular pose.
      // Refresh the visible bones without ticking the cloth a second time.
      const dive = motion.dive, falling = dive && !dive.takeoff;
      // The first view is already at speed. Settle the cloth for three
      // fixed steps in that pose before showing it.
      actor.update(falling && dive.enter ? 3 / 60 : dt, speed / scale, null, !!dive || motion.gunPose?.shot === 0,
        falling && dive.time < .25 ? dropWind : null, dive?.time);
      if (atWindow || driving) {
        actor.floor = floor;
        actor.up.set(0, 1, 0).applyQuaternion(turn);
        for (const part of fixed) {
          part.low.x = floor + actor.floorGap + (part.m.gap?.[0] ?? 0);
          part.up.copy(actor.up);
        }
      }
    },
    flash(held, offhand) { dressFlash(actor.flashAt.value, held, offhand); },
    // The body was moved past its pose (a roll's lift, dodge-roll-view.js): what lies on the ground, to where it is now.
    settle() {
      const now = ground();
      settled = true;
      if (Math.abs(now - actor.floor) < 0.001) return;
      actor.floor = now; actor.ground(); actor.skin();
    },
    dispose() { actor.dispose(); },
  };
}

// Reuse the visible barrel flash's clock, including left-hand shots.
// Hidden or holstered guns must never leave a lit silhouette behind.
export function dressFlash(out, held, offhand) {
  out.w = 0;
  reflectFlash(out, held);
  if (offhand) reflectFlash(out, offhand);
}
function reflectFlash(out, model) {
  const flash = model?.root.heldVisual?.flash;
  if (!flash?.root.visible || !model.root.visible) return;
  const strength = 1 - THREE.MathUtils.smoothstep(flash.lastAge, .009, flash.spec.life);
  if (strength <= out.w) return;
  poseRefresh(model.muzzle, true);
  const p = model.muzzle.matrixWorld.elements;
  out.set(p[12], p[13], p[14], strength);
}

// The same expression on a GLB. Bind names to each copy's own morph
// weights once. Closing the lids hides the pupil's sideways motion.
export function skinEyes(group, fit, animator, flash) {
  const blink = { value: 0 }, gaze = { value: new THREE.Vector2() }, parts = [];
  const wink = { value: 0 }, dizzy = { value: new THREE.Vector2() }, shapes = [];
  // Both LODs and all copies share materials. Change the uniforms on
  // the draw that uses them, so one soldier's muzzle never lights another.
  function shade(_r, _s, _c, _g, material) {
    const light = material.uniforms?.flashAt?.value;
    if (light && flash && (light.w || flash.w) && !light.equals(flash)) {
      light.copy(flash);
      material.uniformsNeedUpdate = true;
    }
    const angle = this.userData.iris && material.uniforms?.dizzy?.value;
    if (angle && !angle.equals(dizzy.value)) {
      angle.copy(dizzy.value);
      material.uniformsNeedUpdate = true;
    }
  }
  group.traverse(mesh => {
    if (mesh.material?.userData.rigSurface) {
      mesh.onBeforeRender = shade;
      bindInstanceRig(mesh, flash, dizzy.value);
    }
    const index = mesh.morphTargetDictionary;
    if (!index) return;
    const at = name => index[name] ?? -1;
    const lids = fit.blink.map(at), weights = mesh.morphTargetInfluences;
    if (fit.poses) for (const key of fit.poses) {
      if (at(key) >= 0) shapes.push({ key, weights, i: at(key) });
    }
    if (fit.poses || lids.some(i => i >= 0)) parts.push({ weights, lids, x: fit.x.map(at), y: fit.y.map(at),
      left: at("cheekL"), right: at("cheekR") });
  });
  if (!parts.length) return null;
  const express = fit.poses && (face => {
    for (const shape of shapes) shape.weights[shape.i] = face[shape.key];
  });
  const update = dressEyes({ group, blink, gaze, wink, dizzy, express }, fit);
  let last = performance.now() / 1000;
  return (now, motion, walking) => {
    const face = update(motion.dive?.dt ?? THREE.MathUtils.clamp(now - last, 0, .1), motion,
      motion.direction?.x || 0, walking, express && animator?.firedAt ? now - animator.firedAt : Infinity);
    last = now;
    const open = 1 - blink.value;
    for (let i = 0; i < parts.length; i++) {
      const { weights, lids, x, y, left, right } = parts[i];
      if (!express && left >= 0) weights[left] = face.cheekL;
      if (!express && right >= 0) weights[right] = face.cheekR;
      for (let k = 0; k < lids.length; k++) if (lids[k] >= 0)
        weights[lids[k]] = Math.max(blink.value, k ? -wink.value : wink.value);
      if (x[0] >= 0) weights[x[0]] = Math.max(0, -gaze.value.x) * open;
      if (x[1] >= 0) weights[x[1]] = Math.max(0, gaze.value.x) * open;
      if (y[0] >= 0) weights[y[0]] = Math.max(0, -gaze.value.y) * open;
      if (y[1] >= 0) weights[y[1]] = Math.max(0, gaze.value.y) * open;
    }
  };
}

// A rising pulse with a smaller ripple on the way down. Sample it on
// the descent clock so skipped poses do not change the timing.
const flutter = phase => .55 + .35 * Math.sin(phase) + .1 * Math.sin(phase * 2 - .85);

// One blink cycle per copy. The first short glance after a blink gives
// way to the movement direction, then to the sights as the gun comes up.
// A burst holds the expression, so it doesn't flicker on every round.
export function dressEyes(actor, fit) {
  const { smoothstep, clamp } = THREE.MathUtils;
  const express = actor.express || (actor.parts && bindRigShapes(actor.parts));
  const face = { grin: 0, laugh: 0, hurt: 0, relief: 0, intent: 0, shout: 0, cheekL: 0, cheekR: 0 };
  let cycle = actor.group.id * .618034 % 1, blink = -1.9 - 2.1 * cycle;
  let glance = 0, focus = 0, run = 0, burst = 0, release = 0, effort = 0, fallen = 0;
  let attack = 0, laugh = 0;
  return (dt, motion, side, walking = false, shotAge = Infinity) => {
    const gun = motion.gunPose;
    const shot = gun ? Math.min(gun.shot ?? Infinity, gun.offShot ?? Infinity) : shotAge;
    const firing = shot < .23;
    if (express && firing && blink < 0) blink = Math.min(blink, -.25);
    blink += dt;
    const close = smoothstep(blink, 0, .073) * (1 - smoothstep(blink, .102, .218));
    if (blink >= .218) {
      cycle = (cycle + .618034) % 1;
      blink = -2.6 - cycle * 2.8;
      glance = .52;
    }
    const squeezed = motion.shut ?? motion.dive?.wince ?? 0;
    if (actor.squeeze) actor.squeeze.value = motion.shut || 0;
    if (!fit) { actor.blink.value = Math.max(close, squeezed); return; }
    const aim = Math.max(gun?.ads || 0, firing || motion.alert ? 1 : 0);
    focus += (aim - focus) * (1 - Math.exp(-18 * dt));
    const flinch = Math.sin(Math.PI * clamp(motion.flinch || 0, 0, 1));
    // The player takes an upper-body action. Other actors may send the
    // continuous flinch channel. Each follows its pose, including replays.
    const t = motion.clipTime || 0, amount = fit.wince?.[motion.action] || 0;
    const wince = amount * smoothstep(t, 0, .049) * (1 - smoothstep(t, .087, .237));
    const dive = motion.dive;
    if (dive?.time < 0) {
      const s = dive.time, air = dive.air ?? 1, phase = s * (39 + 1.2 * s) + .28 * Math.sin(9.1 * s);
      face.cheekL = flutter(phase) * air;
      face.cheekR = flutter(phase - .54) * air;
    } else face.cheekL = face.cheekR = 0;
    if (express) {
      // One anticipation for the burst. The last round leaves time for
      // the smile to settle before the next movement or the idle pose.
      burst = firing ? burst + dt : 0;
      const squeeze = smoothstep(burst, 0, .067) * (1 - smoothstep(burst, .086, .214));
      const travel = walking && !motion.rider ? 1 : 0;
      run += (travel - run) * (1 - Math.exp(-13 * dt));
      const down = motion.action === "fall";
      const strain = Math.max(wince, flinch, down ? 1 : 0);
      effort += (strain - effort) * (1 - Math.exp((strain > effort ? -40 : -9) * dt));
      // Bracing at touchdown closes both lids. Tears belong to a hit.
      const push = motion.dive?.effort || 0;
      const rising = motion.dive ? (motion.dive.right || 0) * (1 - (motion.dive.plant || 0)) : 0;
      release += (rising - release) * (1 - Math.exp((rising ? -16 : -5) * dt));
      fallen = down ? fallen + dt : 0;
      const shut = down ? 1 - .97 * smoothstep(fallen, .22, .63) : 0;
      // Face the wind with eyes wide. As the feet brace, hand the
      // expression over to the landing wince, then the recovery.
      const wind = dive?.time < 0 && !dive.takeoff ? (dive.gasp ?? dive.air ?? 1) * (1 - squeezed) : 0;
      actor.dizzy?.value.set(wind || motion.spiral || 0, wind ? -8 * dive.time : motion.spin || 0);
      actor.blink.value = Math.max(close * (1 - wind), focus * fit.focus, squeeze * .97, squeezed, push * .89,
        effort * shut, .42 * wince, .23 * flinch);
      actor.wink.value = motion.wink || -Math.max(effort * .97, flinch, wince);
      const fade = Math.exp(-13 * dt);
      attack = Math.max(smoothstep(burst, 0, .127), attack * fade);
      laugh = Math.max(smoothstep(burst, .23, .46), motion.joy || 0, laugh * fade);
      face.hurt = Math.max(effort, motion.pout || 0);
      const call = smoothstep(motion.signalWindup ?? 0, .36, .68);
      face.shout = (1 - face.hurt) * Math.max(motion.gasp || 0, call * .68, wind ? wind * (.93 + .07 * Math.sin(23 * dive.time)) : 0);
      const remaining = 1 - face.hurt - face.shout;
      face.laugh = remaining * laugh;
      face.grin = (remaining - face.laugh) * Math.max(run, attack, motion.grin || 0);
      face.relief = (remaining - face.laugh - face.grin) * release;
      face.intent = (1 - effort) * Math.max(focus * .54, attack, push * .52, motion.intent || 0);
      express(face);
    } else actor.blink.value = Math.max(close, focus * fit.focus, flinch * .74, wince, squeezed);
    const gaze = actor.gaze.value, weight = 1 - Math.exp(-32 * dt);
    const look = (cycle * 2 - 1) * smoothstep(glance, .04, .19);
    glance = Math.max(0, glance - dt);
    const x = clamp(side + look * (1 - Math.abs(side)), -1, 1) * (1 - focus) * fit.horizontal;
    // The sight fit already turned the pupil to the notch. A second
    // glance at the ground would pull it off the line of aim.
    const brace = gun?.brace || 0;
    const y = -clamp((gun?.pitch || 0) * 1.6, -1, 1) * fit.vertical;
    gaze.x += (x * (1 - brace) - gaze.x) * weight;
    gaze.y += ((y + face.hurt * (fit.hurtY || 0)) * (1 - brace) - gaze.y) * weight;
    return face;
  };
}
