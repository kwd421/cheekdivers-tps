import { copyPoseMotion, MELEE_CUE } from "./actor-animator.js";
import * as THREE from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import commonAssetURL from "../../../assets/common-body.glb";
import { skins, preloadSkin } from "./chibi-skins.js";
import { createRigSpace } from "./chibi-rig-space.js";
import { addShoulderPivots, bindChibiLook } from "./chibi-binding.js";
import { rigFromBones } from "../../engine/anim/rig.js";
import { createClipSet } from "../../engine/anim/clip-set.js";
import { createRigOps } from "../../engine/anim/rig-ops.js";
import { createTwoBoneIK } from "../../engine/anim/ik.js";
import { createOutputFade } from "../../engine/anim/output-fade.js";
import { punchContact } from "./chibi-actions.js";
import { emoteFor, SIDES, BLEND_SECONDS, FOOTING, LOWER_BODY, HELD_REACTIONS } from "../../content/anim/chibi-humanoid.js";
import { createChibiPoseKind, createChibiPose } from "./chibi-pose.js";
import { attachOutlines, ownOutline } from "../../engine/render/actors/outline.js";
import { installProjectedLods } from "../../engine/render/model-lod.js";
import { BUTTER_ACTION_CLIPS } from "../../content/actors/butter-profile.js";
import { poseByQuaternion, refreshWorld } from "../../engine/core/scene-matrices.js";
import { MIRROR } from "../../engine/anim/clip-set.js";
import { profiler } from "../../engine/profiler/frame-profiler.js";
import { POSE_SECTIONS as S, poseRefresh } from "./pose-sections.js";
import { chibiRagdollKind, createChibiRagdoll } from "./chibi-ragdoll.js";
import { footSoles } from "./chibi-soles.js";
import { createRigDress, dressFlash, skinEyes } from "./rig-dress.js";
import { bindBodyFit } from "./body-fit.js";
export { MIRROR };

// Common chibi bind pose and motion library. Uros is dressed on this rig.
// The R41 player GLBs contribute their own surfaces and accessory tracks.
// No skirt: the idle arms hang closer.
// armDrop: its arms rest 57 degrees under level (Butter's 47), so 10 degrees less brings them to the same hang.
// Body and head fade to their far level by the file's own range (tools/common-body/lod.mjs, extras.lodRange).
export const COMMON = Object.freeze({ url: commonAssetURL, name: "CommonBody", idleArmSplay: 0.3, armDrop: 0.57,
  neckFit: { parts: ["CommonBody_LOD0", "CommonBody_LOD1"], from: 1.014, to: 1.081, centre: [0, -.03], waist: .12 },
  headFit: { parts: ["CommonHead_LOD0", "CommonHead_LOD1"], base: 1.048, height: .452, radius: .304,
    depth: 0, width: .004, crown: .22, cheeks: -.04, chin: .065, lift: .03, drop: .045 } });
export { BUTTER_ACTOR_PROFILE } from "../../content/actors/butter-profile.js";

const EMPTY = Object.freeze({});
const DOWN = Object.freeze({ action: "fall" });
// The engine pose's shared parts per look (rig, clip set, ops, IK, masks; chibi-pose.js).
const kinds = new WeakMap();

export function createChibiAppearance({ root, animator, context, options }, look) {
  const SCALE = look.scale ?? 1; // visual only; gameplay anchors stay at the original 1.5 m calibration
  const cutMaterials = [];
  const flash = look.rigFace && new THREE.Vector4(0, 0, 0, 0);
  const wrapper = new THREE.Group();
  wrapper.name = look.name;
  wrapper.scale.setScalar(SCALE);
  root.add(wrapper);
  const space = createRigSpace(wrapper);
  let bones = null, list = null, disposed = false, chibi = null, fade = null, ragdoll = null, dress = null;
  const skeletons = new Set();
  const boneRest = new Map();
  // The look's clips on the engine (clip-set.js; the fade's source key, hasClip).
  let clipSet = null, eyes = null, bodyFit = null;
  const last = ["idle", 0, EMPTY, null, null], animated = {};
  // The GLB and the dressed rig share this visual joint, never a hit volume.
  const headRest = new THREE.Vector3();
  let deformed = null, rollPlane = null;
  function resetStretch() {
    if (rollPlane) rollPlane.set(0, 0, 0, 1);
    if (deformed) deformed.scale.copy(headRest);
    deformed = null;
  }
  // Where the arms' IK last put each hand (model space; the akimbo re-reach after the fade).
  const armHold = { L: new THREE.Vector3(), R: new THREE.Vector3() };
  const clock = new Float64Array(1), akimboGoal = new Float64Array(6);
  function attach(skin) {
    const { scene, clips, lodRange } = skin;
    if (disposed) return;
    const visual = clone(scene);
    for (const name of look.omit ?? []) visual.getObjectByName(name)?.removeFromParent();
    if (lodRange) installProjectedLods(visual);
    if (look.offset) visual.position.fromArray(look.offset);
    visual.traverse(object => {
      if (object.isMesh) {
        object.receiveShadow = true;
        object.castShadow = !(look.rigFace && (object.material.transparent || object.material.userData.rigLine === false));
      }
      if (object.isSkinnedMesh) skeletons.add(object.skeleton);
    });
    wrapper.add(visual);
    addShoulderPivots(visual);
    bones = new Map();
    // Bones are posed by quaternion only (no Euler kept in step).
    const extra = [];
    visual.traverse(object => {
      if (!object.isBone) return;
      poseByQuaternion(object);
      if (object.userData.windJoint) extra.push(object);
      else bones.set(object.name, object);
    });
    // Keep every shared pose index, including those after the head.
    for (const joint of extra) bones.set(joint.name, joint);
    space.setBones(bones, visual);
    list = [...bones.values()];
    // The engine pose's parts, one set per look (every copy's rig is the same).
    let kind = kinds.get(look);
    if (!kind) {
      const rig = rigFromBones(list, wrapper, { sides: SIDES }), ops = createRigOps(rig);
      kind = createChibiPoseKind(rig, createClipSet(clips, rig), ops, createTwoBoneIK(ops), undefined, skin.accessories);
      kind.fit = bindChibiLook(kind, look, visual, list, skin.authoredFingerAxes);
      kinds.set(look, kind);
    }
    chibi = createChibiPose(kind, { look: kind.fit, bones: list, byName: bones, wrapper, inv: space.inv, armHold, animator,
      localView: context?.player && root.userData, thirdPerson: options?.thirdPerson });
    // A look dressed by a rig file (rig-skin.js): the rig drawn on this pose (rig-dress.js).
    if (look.dress) dress = createRigDress({ look, skin, wrapper, root, animator, rig: kind.rig, ops: kind.ops, pose: chibi.pose });
    if (look.eyes) eyes = skinEyes(visual, look.eyes, animator, flash);
    if (look.bodyFit) bodyFit = bindBodyFit(visual, bones.get("Chest"), look.bodyFit);
    if (context?.player || options?.portal) rollPlane = bindFallPlane(wrapper, root, cutMaterials);
    clipSet = kind.clipSet;
    fade = createOutputFade(kind.rig.count, BLEND_SECONDS);
    // Its ragdoll (chibi-ragdoll.js): the look's shared rig sized to the model's top.
    let top = 0;
    visual.traverse(object => {
      if (!object.isSkinnedMesh) return;
      object.geometry.boundingBox || object.geometry.computeBoundingBox();
      top = Math.max(top, object.geometry.boundingBox.max.y + visual.position.y);
    });
    const ragdollKind = context && chibiRagdollKind(look, kind.rig, kind.ops, top, context.player);
    // Rest frames (actor space) of the bones carried weapons ride. Taken
    // with the bones at rest; the roll pivot is identity at rest.
    kind.rig.rest.writeBones(list);
    refreshWorld(root, true, true);
    ragdoll = ragdollKind && createChibiRagdoll({ look, kind: ragdollKind, rig: kind.rig, ops: kind.ops, root, wrapper,
      redraw: () => setPose(...last) });
    kind.soles ||= footSoles(visual, bones, wrapper, (name, out) => {
      kind.ops.modelPosition(kind.rig.rest, kind.rig.index(name), out, 0);
      kind.ops.modelRotation(kind.rig.rest, kind.rig.index(name), out, 3);
    });
    const unroot = root.matrixWorld.clone().invert();
    for (const name of ["Chest", "Hips"]) boneRest.set(name, unroot.clone().multiply(bones.get(name).matrixWorld).invert());
    setPose(...last);
  }

  // Crossfade: when the pose source changes (a clip starts or ends, another
  // clip takes over) the last pose shown is eased into the new one over
  // BLEND_SECONDS (engine/anim/output-fade.js), so the throw or the roll does
  // not snap back to the stance.
  let floor = null, strideExit = false;
  // During the final push, the support plane rises with the actor from
  // inside the hole. Blend in the actual slope before starting the walk.
  const lip = (x, z) => {
    const d = last[2].dive;
    return THREE.MathUtils.lerp(root.position.y, floor(x, z) - d.depth, d.stand);
  };
  function setPose(name = "idle", phase = 0, motion = EMPTY, heldWeapon = null, offhand = null) {
    resetStretch();
    // Only sample the slope while a shoulder, bow or hem bears weight.
    // Keep a ledge or a nearby high step from becoming a vertical plane.
    const t = motion.rollPhase;
    if (rollPlane && t > .29 && t < .935) {
      const { x,y,z } = root.position;
      const slope = (a,b) => THREE.MathUtils.clamp((floor(a,b)-y)/.33,-.5,.5);
      const dx = floor ? slope(x+.33,z) : 0, dz = floor ? slope(x,z+.33) : 0;
      const fade = Math.max(0, .37-t, t-.84);
      rollPlane.set(-dx,1,-dz,x*dx+z*dz-y+fade*5);
    }
    // Release the displayed grip. Legs and hip height were already saved
    // before grounding, and will receive the next sample of terrain.
    if (options?.thirdPerson && last[3] && !heldWeapon && list)
      for (let i = 0; i < list.length; i++)
        if (!LOWER_BODY.includes(list[i].name)) fade.keepRotation(chibi.pose, i);
    const previousRoll = last[2].rollPhase != null;
    last[0] = name; last[1] = phase; last[2] = motion; last[3] = heldWeapon; last[4] = offhand;
    if (!bones || disposed) return;
    // One presentation sample for the body, foot planting, cloth and face.
    const now = clock[0] = performance.now() / 1000;
    // Down in its ragdoll: the ragdoll's pose, nothing else.
    if (ragdoll?.drive(chibi.pose)) {
      fade.keep(chibi.pose);
      chibi.pose.writeBones(list);
      dress?.update(now, DOWN, ragdoll.support);
      bodyFit?.(now, true);
      return;
    }
    if (motion.dive) {
      chibi.dive(motion.dive);
      // Hand the last push-off to the normal walk/weapon blend.
      fade.source(clock, 0, chibi.dive);
      fade.keep(chibi.pose);
      // A horizontal flight puts the toes above the surface that
      // supports the cloth. Hand over to normal foot planting on rise.
      let support = motion.dive.support;
      if (motion.dive.stand && floor) {
        poseRefresh(wrapper, true, false);
        space.inv.copy(wrapper.matrixWorld).invert();
        support = chibi.footing.ground(lip, now);
      }
      chibi.pose.writeBones(list);
      dress?.update(now, motion, support);
      bodyFit?.(now);
      eyes?.(now, motion);
      return;
    }
    const cue = motion.palm == null && animator?.sample(now);
    if (cue) {
      motion = copyPoseMotion(animated, motion);
      if (cue.recover) {
        // Keep both hands on an equipped weapon. Bare hands use the punch
        // found on every common rig, timed to the same impact.
        if (cue.toss) motion.tossPhase = cue.phase;
        else { motion.drive = cue.drive; motion.strikePhase = cue.phase; }
        if (!heldWeapon && !cue.toss) {
          motion.strikePhase = null;
          motion.action = "punch"; motion.clipUpper = true; motion.clip = BUTTER_ACTION_CLIPS.punch;
          const hit = punchContact;
          motion.clipTime = (cue.phase < 1 ? hit * cue.phase : hit + (1 - hit) * (cue.phase - 1))
            * (clipSet.get(motion.clip)?.duration || 0);
        }
      } else {
        motion.clip = cue.clip; motion.clipTime = cue.time; motion.clipUpper = Boolean(cue.upper);
      }
    }
    const pose = chibi.pose;
    const dancing = emoteFor.get(name);
    if (motion.palm != null || motion.rider?.gun || motion.handwheel || dancing) heldWeapon = offhand = null;
    let idle, heldClip, standing = false;
    const full = chibi.select(name, motion, now);
    if (motion.palm != null) {
      chibi.onPalm(motion);
      idle = "palm";
    } else if (full) heldClip = chibi.fullBody(motion, heldWeapon, now);
    else {
      standing = !chibi.lying;
      poseRefresh(wrapper, true, false);
      space.inv.copy(wrapper.matrixWorld).invert();
      if (dancing) {
        motion = copyPoseMotion(animated, motion);
        motion.joy = chibi.emote(phase, dancing.slot, motion);
      } else idle = chibi.compute(phase, motion, heldWeapon, offhand, now);
    }
    const key = (motion.clip && clipSet.get(motion.clip)) || false, upper = key && Boolean(motion.clipUpper);
    // Holstering changes the arm layer even when the gait stays the
    // same. Fade from the grip to the free swing as well as into a draw.
    const draw = heldWeapon?.hold?.drawSupport < 1 ? heldWeapon : Boolean(options?.thirdPerson && !heldWeapon);
    // Let the first running step carry the hips out of the tuck.
    if (fade.source(clock, 0, key || draw, upper, dancing ? name : idle))
      strideExit = previousRoll && chibi.walking;
    profiler.enterDetail(S.fade);
    fade.apply(pose, clock, 0, motion.rollPhase != null ? .046 : strideExit ? .074 : BLEND_SECONDS);
    // Impacts, running and bracing may peak on the same frame.
    const stretch = Math.max(.775,Math.min(1.235,chibi.stretch));
    if (stretch !== 1) {
      deformed = bones.get("Head");
      headRest.copy(deformed.scale);
      const cross = 1 / Math.sqrt(stretch);
      deformed.scale.set(headRest.x*cross,headRest.y*stretch,headRest.z*cross);
    }
    // The arms and the gun must follow the same chest through the crossfade.
    if (heldClip) {
      profiler.lapDetail(S.ik);
      heldClip.hold(pose, heldWeapon);
      profiler.lapDetail(S.fade);
    }
    const rise = ragdoll?.blend(pose);
    profiler.exitDetail();
    // Akimbo: the clip is one pistol's; the other hand keeps its own, past the crossfade too.
    if (motion.clip && motion.hand && offhand && heldWeapon) {
      profiler.enterDetail(S.ik);
      const side = motion.hand === "L" ? "R" : "L", goal = armHold[side];
      akimboGoal[0] = goal.x; akimboGoal[1] = goal.y; akimboGoal[2] = goal.z;
      chibi.reachSide(side, akimboGoal);
      profiler.exitDetail();
    }
    profiler.enterDetail(S.rest);
    fade.keep(pose);
    // On its feet (not in a full-body clip: a roll, a fall), on the real ground.
    let support, contact;
    if (standing && !ragdoll?.shown) {
      profiler.lapDetail(S.ik);
      const atWindow = motion.rider?.seat.role === "window" && motion.gunPose?.sighted;
      if (motion.rider) chibi.ride(motion.rider, atWindow);
      else if (motion.handwheel?.angling) chibi.footing.ride(motion.handwheel);
      else if (floor) support = chibi.footing.ground(floor, now, rise || motion.handwheel?.bend);
      if (motion.handwheel) chibi.grip(motion.handwheel);
      // A walk/idle crossfade moves the shoulders even on flat ground.
      // Keep the grip through it, leaving carried clips to the hand layer.
      const brace = motion.strikePhase != null ? 0 : (motion.gunPose?.brace || 0) * (1 - (heldWeapon?.reloadPose?.returning || 0));
      // The sill, like a stride, can pull a shoulder off the fore-end.
      const carry = (!motion.rider || atWindow) && (motion.strikePhase != null || motion.gunPose?.sighted || options?.thirdPerson && motion.alert) &&
        !offhand && heldWeapon?.supportPoint && !heldWeapon.reloadPose?.active;
      // A draw can finish closing the support hand several frames before
      // the sling transition ends. Keep both wrists with the moving gun.
      const drawing = options?.thirdPerson && carry && !motion.rider &&
        (name === "walk" || name === "idle" || name === "ready") &&
        heldWeapon.posed && heldWeapon.hold?.drawGrip > 0;
      if (heldWeapon && (!heldWeapon.posed || drawing) && !key && name !== "roll" && (motion.rider || carry || brace || fade.active || Math.abs(support) > FOOTING.still))
        contact = chibi.replant(pose, heldWeapon, offhand, brace, carry, atWindow, drawing);
      if (!offhand && !key && !dancing && !motion.rider && !motion.handwheel) chibi.signal();
      // The item clip keeps the weapon in the right hand. Guide only the
      // free wrist up from its sampled position, following the moving head.
      if (motion.bitePhase != null && !offhand && !motion.handwheel && !motion.rider) {
        const { ops, rig, chains } = chibi.kind, goal = akimboGoal, t = motion.bitePhase;
        const { smoothstep } = THREE.MathUtils;
        const reach = smoothstep(t,.07,.32)*(1-smoothstep(t,.76,.98));
        const bite = smoothstep(t,.32,.39) - smoothstep(t,.4,.47) + smoothstep(t,.51,.58) - smoothstep(t,.59,.67);
        ops.modelPosition(pose, chains.L.end, goal, 0);
        ops.modelPosition(pose, rig.index("Head"), goal, 3);
        goal[0] += (goal[3] + .108 - goal[0]) * reach;
        goal[1] += (goal[4] - .181 + .025*bite - goal[1]) * reach;
        goal[2] += (goal[5] + .334 - .045*bite - goal[2]) * reach;
        if (reach > 0) chibi.reachSide("L", goal);
      }
      profiler.lapDetail(S.rest);
    }
    pose.writeBones(list);
    dress?.update(now, motion, support, contact, standing && chibi.walking);
    bodyFit?.(now);
    eyes?.(now, motion, standing && chibi.walking);
    profiler.exitDetail();
    ragdoll?.track(root.position.x, root.position.z, clock[0]);
  }
  // A held fall clip keeps playing while drawn: the frame's matrix walk runs
  // it first (root.userData.beforeDraw, scene-matrices.js and the crowd).
  let posed = null;
  const poseFallen = () => {
    if (posed === (posed = document.timeline.currentTime)) return;
    setPose(last[0], last[1], last[2], last[3], last[4]);
  };
  // Flash events arrive after the pose. Sample them in the same scene
  // walk as the held weapon so the first visible frame has its light.
  const lightHeld = () => flash ? dressFlash(flash, last[3], last[4]) : dress?.flash(last[3], last[4]);
  if (look.dress || flash) root.userData.beforeDraw = lightHeld;
  const ready = skins.get(look.url);
  if (ready?.scene) attach(ready); else preloadSkin(look.url, look.lodRange, look).then(attach);
  return {
    supportsVisualCulling:true, deferVisualMatrixFlush:true, // the renderer's scene update flushes the bones
    animationClips: BUTTER_ACTION_CLIPS,
    heldReactions: HELD_REACTIONS,
    // A replica gets the fire cue even when it has no continuous weapon pose.
    animationTriggers: context?.player ? { fire: { recoil: true }, fall: { ragdoll: true }, knock: { ragdoll: true } }
      : context ? { fire: { recoil: true }, fall: { clip: "Death_A", hold: true, ragdoll: true },
      knock: { ragdoll: true }, melee: MELEE_CUE, toss: { recover: .46, toss: true } } : null,
    setPose,
    // The world ground's height (x, z) => y under its feet (FOOTING; unset: the clips' flat plane).
    setFloor(height) { floor = height; },
    // A ragdoll for a fall or knock (actor-animator.js): true when it took the body.
    ragdoll(values, seconds) {
      if (!ragdoll?.start(chibi.pose, values, seconds)) return false;
      resetStretch();
      animator?.posed?.(); // its held gun put away now (a knock sends no pose events)
      return true;
    },
    // Down in its ragdoll or rising from it (the rules' lying roll and the held gun wait).
    ragdolled:() => Boolean(ragdoll?.shown),
    reset() {
      resetStretch();
      bodyFit?.(clock[0], true);
      ragdoll?.reset();
      fade?.reset();
      chibi?.footing.reset();
      if (root.userData.beforeDraw === poseFallen) {
        if (look.dress || flash) root.userData.beforeDraw = lightHeld;
        else delete root.userData.beforeDraw;
      }
    },
    endHandClip() { fade?.reset(); },
    onAnimation(cue) {
      // Fallen actors stop sending pose frames while their last clip plays.
      posed = null;
      if (cue.hold) {
        dress?.flash();
        if (flash) flash.w = 0;
        root.userData.beforeDraw = poseFallen;
      }
    },
    // Clips arrive with the GLB; false until it has loaded.
    hasClip:(name) => clipSet?.has(name) ?? false,
    clipDuration:(name) => clipSet?.get(name)?.duration || 0,
    // The bone holding the weapon grip (courier followHand).
    handBone:(side = "R") => bones?.get(`Hand_${side}`) || null,
    headBone:() => bones?.get("Head") || null,
    // Actor-space (at rest) to world, carried by a bone: the bone's world
    // matrix after its rest frame is undone (weapon-stow places). Includes
    // the roll pivot and the bone's pose.
    stowBack: look.stowBack ?? 0, stowPlaces: look.stowPlaces,
    // The body was moved past its pose (the roll's ground lift).
    settle() { dress?.settle(); bodyFit?.(clock[0], true); },
    followMatrix(name, out) {
      const bone = bones?.get(name), restInverse = boneRest.get(name);
      if (!bone || !restInverse) return false;
      refreshWorld(bone, true, false);
      out.copy(bone.matrixWorld).multiply(restInverse);
      return true;
    },
    setEquipment() {},
    dispose() {
      if (disposed) return;
      disposed = true;
      if (root.userData.beforeDraw === lightHeld || root.userData.beforeDraw === poseFallen) delete root.userData.beforeDraw;
      ragdoll?.reset();
      dress?.dispose();
      for (const material of cutMaterials) material.dispose();
      wrapper.traverse(o => { if (o.userData.outline && !o.material.userData.shared) o.material.dispose(); });
      wrapper.removeFromParent();
      for (const skeleton of skeletons) skeleton.dispose();
    },
  };
}

// Cut after skinning. The dressed rig already supplies its world position W.
// The stock skin and its ink hulls use Three's transformed vertex instead.
// One plane per player, including two players wearing the same outfit.
function bindFallPlane(wrapper, root, owned) {
  const contact = { value: new THREE.Vector4(0,0,0,1) };
  const plane = { value: root.userData.fallPlane = new THREE.Vector4(0, 0, 0, 1) };
  const copies = new Map();
  attachOutlines(wrapper);
  wrapper.traverse(o => {
    // The invisible roll envelope is reused by SkeletonUtils.clone across sorties.
    // It has no pixels to clip. Its material must never acquire a player's hook.
    if (!o.isMesh || o.userData.shadowProxy || o.userData.bodyShape) return;
    const original = o.material;
    if (copies.has(original)) { o.material = copies.get(original); return; }
    if (o.userData.outline) ownOutline(o);
    else if (original.userData.shared) {
      const copy = original.clone();
      if (original.userData.rigSurface) Object.assign(copy.uniforms, original.uniforms);
      copy.onBeforeCompile = original.onBeforeCompile;
      copy.customProgramCacheKey = original.customProgramCacheKey.bind(original);
      o.material = copy;
      owned.push(copy);
    }
    const mat = o.material;
    copies.set(original, mat);
    const before = mat.onBeforeCompile, key = mat.customProgramCacheKey.bind(mat);
    mat.customProgramCacheKey = () => key() + "-fall-plane";
    mat.onBeforeCompile = (shader, renderer) => {
      before.call(mat, shader, renderer);
      shader.uniforms.fallPlane = plane;
      shader.uniforms.rollPlane = contact;
      const rig = mat.isShaderMaterial;
      if (!rig) shader.vertexShader = "varying float fallDistance; uniform vec4 fallPlane;\n" +
        shader.vertexShader.replace("#include <project_vertex>",
          "#include <project_vertex>\nfallDistance = dot(fallPlane, modelMatrix * vec4(transformed,1.));");
      // Same skinned surface and outline pass. The last 7 cm compress
      // continuously instead of pulling the entire player up by the hair.
      const projected = shader.vertexShader.includes("#include <project_vertex>") ?
        "#include <project_vertex>" : "gl_Position=projectionMatrix*mvPosition;";
      const world = rig ? "vec4(W,1.)" : "modelMatrix*vec4(transformed,1.)";
      shader.vertexShader = "uniform vec4 rollPlane;\n" + shader.vertexShader.replace(projected,
        projected + `\nfloat hRoll=dot(rollPlane,${world});
        if(hRoll<.07) gl_Position+=projectionMatrix*viewMatrix[1]*(.0049/(.14-hRoll)-hRoll);
        `);
      shader.fragmentShader = (rig ? "uniform vec4 fallPlane;" : "varying float fallDistance;") + "\n" +
        shader.fragmentShader.replace(/void main\s*\(\s*\)\s*\{/, rig
          ? "$& if(dot(fallPlane, vec4(W, 1.))<0.) discard;"
          : "$& if(fallDistance<0.) discard;");
    };
  });
  return contact.value;
}
