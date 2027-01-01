import { emoteFor } from "../../content/anim/chibi-humanoid.js";
import { courierEquipment } from "../../content/actors/courier-inputs.js";
import * as THREE from "three";
import { createCourierAppearance } from "./courier-appearance.js";
import { CHIBI_RAGDOLL } from "../../content/anim/chibi-ragdoll.js";
import { createCourierHitVolumes } from "../../content/actors/courier-hit-volumes.js";
import { createHitVolumeSource } from "../../rules/simulation/hit-volumes.js";
import { createHitPose, poseBody } from "../../rules/simulation/hit-pose.js";
import { createCharacterWeaponMount } from "./character-weapon-mount.js";
import { createWeaponStow } from "./weapon-stow.js";
import { releaseHoldPose, createHoldTransition } from "./weapon-hold-poses.js";
import { undoHandKick, handKickOverwritten } from "../../engine/render/actors/clip-layer.js";
import { weaponTraits } from "../../content/weapons.js";
import { ActorAnimator, copyPoseMotion } from "./actor-animator.js";
import { disposeActorVisualMerge, mergeActorVisuals } from "../../engine/core/skinned-merge.js";
import { refreshWorld } from "../../engine/core/scene-matrices.js";
import { createHandCarry } from "../../engine/anim/nodes/hand-carry.js";
import { invert4, elementsInto } from "../../engine/lib/math/affine.js";
import { profiler } from "../../engine/profiler/frame-profiler.js";
import { POSE_SECTIONS, poseRefresh } from "./pose-sections.js";
// A drawn weapon's start in the torso's space (setWeapon; scratch, made once).
const drawFrom = new THREE.Matrix4();

const EMPTY_MOTION = Object.freeze({});
const HAND_CLIP_FIELDS = ["clip", "clipTime", "clipUpper", "holdInHand", "carryWeapon", "toss"];

// Compatibility-facing actor. This layer owns the world root, gameplay
// dimensions, hit volumes and canonical weapon attachment, not its skin.
const handScale = new THREE.Vector3(), torsoScale = new THREE.Vector3();

export function createCourier({
  appearanceFactory = createCourierAppearance,
  appearanceContext = null,
  bodyProfile = null,
  transform = { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } },
  pose = createHitPose(bodyProfile?.headAnchor, bodyProfile?.rigScale),
  ...options
} = {}) {
  const root = new THREE.Group();
  root.name = "REEDLINE courier";
  if (bodyProfile?.rigScale) root.scale.setScalar(bodyProfile.rigScale);
  const torso = new THREE.Group(), head = new THREE.Group();
  // The actor owns pose; drawing uses separate scratch numbers so tools and
  // attachment redraws never change the hit record. Both use the same formulas.
  const drawnPose = createHitPose(pose.head);
  torso.position.y = pose.torsoY;
  head.position.set(...pose.head);
  root.add(torso);
  torso.add(head);
  const rig = { torso, head, pose };
  const volumes = bodyProfile?.createHitVolumes?.(rig, appearanceContext) ||
    bodyProfile?.hitVolumes?.map(v => ({ ...v, node: v.anchor === "root" ? root : rig[v.anchor] })) || createCourierHitVolumes(rig);
  const anchors = new Map([[root, "root"], [torso, "torso"], [head, "head"]]);
  if (rig.board) anchors.set(rig.board, "board");
  const hitVolumes = volumes.map(volume => {
    if (!anchors.has(volume.node)) throw new TypeError("Hit volumes hang on the root, torso, head or board");
    return {
      ...volume,
      anchor: anchors.get(volume.node),
      center: Array.isArray(volume.center) ? new THREE.Vector3(...volume.center) : volume.center,
      radii: Array.isArray(volume.radii) ? new THREE.Vector3(...volume.radii) : volume.radii,
    };
  });
  const hitPose = createHitVolumeSource({ profile: bodyProfile, transform, pose,
    hitVolumes: hitVolumes.map(v => ({ ...v, center: v.center.toArray(), radii: v.radii.toArray() })) });
  const mount = createCharacterWeaponMount(torso, bodyProfile?.weaponMount);
  const animator = new ActorAnimator();
  const appearance = appearanceFactory({ root, rig, options, animator, context:appearanceContext });
  animator.appearance = appearance;
  for (const method of ["setPose", "setEquipment", "dispose"])
    if (typeof appearance?.[method] !== "function")
      throw new TypeError(`Character appearance must implement ${method}()`);
  // Legacy inspection fields remain available; no AI code depends on them.
  rig.arms = appearance.arms || [];
  rig.legs = appearance.legs || [];
  let disposed = false, handItem = null;
  const supportsVisualCulling = appearance.supportsVisualCulling === true;
  // Opt-in appearances defer visual hierarchy flushing until rendering.
  // Visible runtime poses still refresh their gameplay anchors immediately.
  // Explicit skin inspection can still call root.updateMatrixWorld(true).
  const deferVisualMatrixFlush = appearance.deferVisualMatrixFlush === true;
  const narrowDuckLogicalMatrixRefresh = appearance.narrowDuckLogicalMatrixRefresh === true;
  let initializing = true;
  let visualActive = true;
  const poseMotion = {}, endedMotion = {};
  const stow = createWeaponStow(root, appearance, poseMotion, options.thirdPerson);
  const firing = { ads: 0, pitch: 0, brace: 0, shot: 0, offShot: Infinity, kick: 0, sighted: false };
  let transition;
  let poseName = "idle", posePhase = 0;
  let endedHandClip = null;
  function refreshLogicalMatrices() {
    if (narrowDuckLogicalMatrixRefresh) {
      // Duck visuals share the logical torso. Refresh just the head ancestry,
      // including a player's roll pivot/content, and the attached weapon tree.
      refreshWorld(head, true, false);
      if (mount.current) refreshWorld(mount.current.root, false, true);
      return;
    }
    // The skin is a root sibling of this gameplay subtree. A pose keeps the
    // gameplay anchors (root, torso, head, board) fresh for readers that take
    // their matrices as they are (world UI, cues). The held gun's parts wait
    // for the frame's scene update; their readers refresh them (muzzle
    // flashes: getWorldPosition). Hits and shots read the pose as numbers.
    refreshWorld(root, true, false);
    if (initializing) { refreshWorld(torso, false, true); return; }
    for (const anchor of anchors.keys()) refreshWorld(anchor, true, false);
  }
  function setVisualActive(active) {
    if (!supportsVisualCulling || disposed) return;
    const next = Boolean(active);
    if (next === visualActive) return;
    visualActive = next;
    if (next) {
      // Visibility can be reacquired after simulation. Sample the latest
      // absolute pose now, without advancing any gameplay or animation clock.
      appearance.setPose(poseName, posePhase, poseMotion, mount.current);
      root.updateMatrixWorld(true);
    }
  }
  // A clip-driven pose moves the skin's hand, not the torso anchor the weapon
  // hangs on. With motion.carryWeapon (the roll) a pistol keeps the
  // hand-to-weapon offset of the last ordinary pose (where the arm IK holds
  // its grip) and long guns are hugged by the skin (chibi-hug.js, the arm
  // layer "hug"). Given motion.toss (DodgeRoll, now and then) any gun is thrown
  // from the hand to where the hand will be: the actor's spot at the catch
  // (toss.landing) plus the hand's height and side in an ordinary pose, on a
  // lob thrown hard forward and high enough to clear the body: it travels most of the way early (about
  // 0.75 m ahead of the rolling body mid-flight), never back, and the body
  // rolls in under it; tumbling about a random axis, snapping into the hand
  // as it is caught. (A gun only just ahead read as going straight up and
  // down under the high camera.)
  // Other clips (the throw) need both hands, so the weapon is put away.
  // Akimbo: the second pistol rides the left hand alike and is tossed with
  // the first, spinning the other way.
  // The arithmetic is the engine's hand-carry node (engine/anim/nodes/hand-carry.js), one per hand.
  const HOLD_FADE = 0.15;
  const hands = { R: { side: "R", carry: createHandCarry() }, L: { side: "L", carry: createHandCarry() } };
  const handStates = [hands.R, hands.L];
  // THREE matrices' elements copied into typed arrays before the node's flat math reads them (elementsInto).
  const handAt = new Float64Array(16), itemAt = new Float64Array(16), inverse = new Float64Array(16), world = new Float64Array(16);
  const placed = new Float64Array(7); // the gun's position and rotation in and out of the node
  const flat = elementsInto;
  const keepGun = (carry, root) => {
    placed[0] = root.position.x; placed[1] = root.position.y; placed[2] = root.position.z;
    placed[3] = root.quaternion.x; placed[4] = root.quaternion.y; placed[5] = root.quaternion.z; placed[6] = root.quaternion.w;
    carry.keep(placed);
  };
  function followHand(name, motion) {
    if (emoteFor.has(name) || motion.dive) {
      if (mount.current) mount.current.root.visible = false;
      if (mount.offhand) mount.offhand.root.visible = false;
      return;
    }
    if (mount.offhand) mount.offhand.root.visible = true;
    followWeapon(hands.R, mount.current, name, motion);
    followWeapon(hands.L, mount.offhand, name, motion);
  }
  // Return from a carried clip or a draw before solving the two wrists.
  // For a sighted gun the destination can move throughout the crossfade.
  function resumeHold({ carry }, weapon, sighted) {
    if (!weapon?.posed) return;
    const now = performance.now() / 1000;
    if (!carry.fade.active) carry.startFade(now, HOLD_FADE);
    const e = carry.ease(now);
    mount.hold(weapon, sighted ? weapon.rulesHold : null);
    weapon.posed = e >= 0;
    // Join the drawing hand only after the grip clears the hip or sling.
    const h = weapon.holdState;
    if (h?.drawSupport < 1) {
      // A crosswise sling starts the grip on the far side of the belt.
      // Let it swing round before reaching across the body.
      const across = options.thirdPerson && weapon.stowEntry?.place === "waist";
      h.drawGrip = e < 0 || !options.thirdPerson ? 1 : THREE.MathUtils.smoothstep(e, across ? .6 : 0, across ? 1 : .28);
      h.drawSupport = e < 0 ? 1 : THREE.MathUtils.smoothstep(e, .36, across ? 1 : .97);
    }
    if (!weapon.posed) return;
    const p = weapon.root.position, q = weapon.root.quaternion;
    p.toArray(placed); q.toArray(placed, 3);
    carry.blend(e, placed);
    if (h?.drawSupport < 1) placed[0] += stow.swing(weapon, e);
    p.fromArray(placed); q.fromArray(placed, 3);
    weapon.root.updateMatrix();
  }
  function followWeapon(h, weapon, name, motion) {
    const hand = appearance.handBone?.(h.side), main = h.side === "R";
    if (!weapon) return;
    // holdInHand: a clip that keeps the gun in its hand (reload, heal); the
    // right one unless motion.hand says (akimbo left pistol's reload).
    const inHandClip = motion.clip && motion.holdInHand && h.side === (motion.hand || "R");
    // Down in a ragdoll (chibi-ragdoll.js) the gun is put away as under a fall clip.
    if (main) weapon.root.visible = !motion.dive && !appearance.ragdolled?.() && (!motion.clip || Boolean(motion.carryWeapon) || Boolean(motion.holdInHand));
    if (!hand) return;
    poseRefresh(hand, true, false);
    poseRefresh(weapon.root, true, false);
    const carry = h.carry;
    if (!motion.clip) {
      // A plain "roll" pose is only the frame's first pass before the roll
      // clip: it neither re-reads the grip nor restarts a toss.
      if (name === "roll" || weapon.posed) return;
      // The held weapon's place on the hand and on the body (actor-local: the roll may face elsewhere).
      invert(inverse, root.matrixWorld);
      carry.capture(flat(handAt, hand.matrixWorld), flat(itemAt, weapon.root.matrixWorld), inverse);
      return;
    }
    // The pose owns the weapon's transform for a carried clip (WeaponRuntime
    // leaves it alone).
    weapon.posed = Boolean(motion.carryWeapon || inHandClip);
    carry.cancelFade();
    const toss = motion.toss;
    if (!weapon.posed || !carry.offsetReady || (!toss && !inHandClip && weaponTraits(weapon.kind).hands > 1)) return keepGun(carry, weapon.root);
    invert(inverse, torso.matrixWorld);
    const out = carry.carry(flat(handAt, hand.matrixWorld), toss, main, inverse);
    weapon.root.position.set(out[0], out[1], out[2]);
    weapon.root.quaternion.set(out[3], out[4], out[5], out[6]);
    weapon.root.scale.set(out[7], out[8], out[9]);
    weapon.root.updateMatrix();
    handKickOverwritten(weapon);
    keepGun(carry, weapon.root);
  }
  function invert(out, matrix) { invert4(out, 0, flat(world, matrix), 0); return out; }
  function setPose(name = "idle", phase = 0, motion = EMPTY_MOTION, fired = null, held = null) {
    // A firing snap resamples the resolved pose. Don't add its sway twice.
    if (motion !== poseMotion) motion = animator.pose(motion, mount.current, mount.offhand);
    if (motion.clip !== endedHandClip) endedHandClip = null;
    if (endedHandClip) {
      motion = copyPoseMotion(endedMotion, motion);
      for (const key of HAND_CLIP_FIELDS) delete motion[key];
    }
    const released = (poseMotion.dive || poseMotion.handwheel) && !motion.dive && !motion.handwheel;
    poseName = name; posePhase = phase;
    copyPoseMotion(poseMotion, motion);
    mount.setPose(name, name === "roll" ? motion.gunUp || 0 : 0);
    if (fired) {
      // Pose the hands on the very transform used for this shot. The model
      // slot also needs shot=0 now, or it still carries the lowered pose.
      fired.root.position.fromArray(held.position);
      fired.root.rotation.set(held.rotation[0], held.rotation[1], held.rotation[2]);
      fired.root.scale.set(1, 1, 1);
      fired.root.updateMatrix();
      handKickOverwritten(fired);
      firing.ads = held.ads ?? poseMotion.gunPose?.ads ?? 0;
      firing.pitch = held.pitch ?? poseMotion.gunPose?.pitch ?? 0;
      firing.brace = held.brace ?? 0;
      firing.sighted = Boolean(held.sighted);
      firing.shot = fired === mount.offhand ? poseMotion.gunPose?.shot ?? Infinity : 0;
      firing.offShot = fired === mount.offhand ? 0 : poseMotion.gunPose?.offShot ?? Infinity;
      poseMotion.gunPose = firing;
      motion = poseMotion;
    }
    // The torso carries the held gun on the rules' formula (hit-pose.js
    // poseBody: no walk bob since 2026-11-28).
    poseBody(drawnPose, name, phase, motion);
    torso.position.set(drawnPose.torsoSide, drawnPose.torsoY, drawnPose.torsoZ);
    torso.rotation.x = drawnPose.torsoX;
    head.rotation.x = drawnPose.headX;
    const sampleVisual = !supportsVisualCulling || visualActive;
    if (sampleVisual) {
      profiler.enterDetail(POSE_SECTIONS.skin);
      const gun = mount.current;
      if (!motion.clip && name !== "roll") {
        // Bring the weapon up from below the hands after they let go of
        // a handle, a load or the dirt rim. A real shot still takes priority.
        if (released && !fired && gun?.holdState && !mount.offhand) {
          gun.root.position.y -= .27;
          gun.root.rotation.x += .82;
          keepGun(hands.R.carry, gun.root);
          hands.R.carry.startFade(performance.now() / 1000, HOLD_FADE * 2);
          gun.holdState.drawSupport = 0;
          gun.posed = true;
        }
        resumeHold(hands.R, gun, motion.gunPose?.sighted);
        resumeHold(hands.L, mount.offhand, false);
      }
      if (gun && motion.gunPose?.sighted && !motion.clip && name !== "roll" && !gun.posed) {
        transition ||= createHoldTransition(root);
        poseMotion.followTurn = transition.sample(gun, name === "crouch", fired ? held.yaw : null);
        motion = poseMotion;
      } else transition?.reset();
      if (handItem) {
        poseMotion.handItem = handItem;
        motion = poseMotion;
      }
      appearance.setPose(name, phase, motion, mount.current, mount.offhand);
      profiler.lapDetail(POSE_SECTIONS.hand); // one clock reading between sections (lapDetail)
      followHand(name, motion);
      profiler.lapDetail(POSE_SECTIONS.stow);
      stow.update();
      profiler.exitDetail();
    }
    profiler.enterDetail(POSE_SECTIONS.matrices);
    if (sampleVisual && (initializing || !deferVisualMatrixFlush)) root.updateMatrixWorld(true);
    // Hidden anchors are refreshed by their readers (getWorldPosition),
    // rather than eagerly after each pose; hits read the pose numbers.
    else if (sampleVisual || initializing) refreshLogicalMatrices();
    profiler.exitDetail();
  }
  appearance.setEquipment(courierEquipment(options));
  const poseStart = options.diagnostics ? performance.now() : 0;
  setPose();
  const poseMs = options.diagnostics ? performance.now()-poseStart : 0;
  appearance.finalize?.();
  const merged = options.mergeVisuals === false || appearance.mergeVisuals === false ? [] :
    mergeActorVisuals(root, appearance.gear);
  initializing = false;
  const model = {
    root, transform, rig, hitVolumes, hitPose, gear:appearance.gear || {},
    height: bodyProfile?.height ?? 1.91, radius: bodyProfile?.radius ?? 0.48,
    setupProfile:options.diagnostics ? {...appearance.setupProfile, poseMs} : null,
    setPose, setVisualActive,
    resetSpawn(next) {
      const { position: p, rotation: r } = next;
      root.position.set(p.x, p.y, p.z);
      root.rotation.set(r.x, r.y, r.z);
      root.visible = true;
      animator.once = null;
      animator.firedAt = 0;
      transition?.reset();
      endedHandClip = null;
      for (const hand of handStates) {
        hand.carry.reset();
      }
      if (mount.current) {
        mount.current.posed = false;
        mount.hold();
      }
      appearance.reset?.();
      visualActive = true;
      setPose();
    },
    snapFiringHold(weapon, held) {
      endedHandClip = poseMotion.clip || null;
      for (const h of handStates) h.carry.stop();
      if (weapon.posed || endedHandClip) appearance.endHandClip?.();
      weapon.posed = false;
      setPose(poseName, posePhase, poseMotion, weapon, held);
      weapon.posed = false;
      weapon.root.visible = true;
      root.updateMatrixWorld(true);
    },
    hasAction(action) { return Boolean(appearance.hasClip?.(appearance.animationClips?.[action])); },
    hasClip(name) { return Boolean(appearance.hasClip?.(name)); },
    // The ground's height (x, z) => y for the skin's feet (a skin that stands on it: chibi FOOTING).
    setFloor(height) { appearance.setFloor?.(height); },
    // A windup's tell over the skin (rigged-appearance.js windup), where it has one.
    windup(share, tell, lights) { appearance.windup?.(share, tell, lights); },
    clipDuration(name) { return appearance.clipDuration?.(name) || 0; },
    // Overhead marks: the skin's own point, else straight up.
    overhead(position, height, out) {
      return appearance.overhead ? appearance.overhead(position, height, out)
        : out.copy(position).setY(position.y + height + (bodyProfile?.height ?? 1.91) - 1.91);
    },
    // The skin's head bone (camera close-up), or null.
    headBone() { return appearance.headBone?.() || null; },
    // A bare hand's prop, placed in its bone frame with bone scale undone.
    // The support hand may carry food without replacing the right grip.
    setHandItem(object, place) {
      const side = place?.side || "R", hand = appearance.handBone?.(side);
      if (side === "R") {
        if (handItem && handItem !== object) handItem.removeFromParent();
        handItem = object;
      }
      if (!object || !hand) return;
      hand.add(object);
      refreshWorld(hand, true, false);
      refreshWorld(torso, true, false);
      const own = hand.getWorldScale(handScale), k = torso.getWorldScale(torsoScale).divide(own);
      object.position.fromArray(place.position).multiply(k);
      object.rotation.set(...place.rotation);
      object.scale.copy(k).multiplyScalar(place.scale ?? 1);
      object.updateMatrix();
    },
    // One-shot actor signal. An appearance can map it to its own clip.
    animate(signal, lead, values) { animator.trigger(signal, lead, values); },
    // Down in its ragdoll (chibi-ragdoll.js): the root is not laid over.
    ragdolled() { return Boolean(appearance.ragdolled?.()); },
    // Seconds a fallen body in its ragdoll lies before it fades (0: none).
    ragdollLies() { return appearance.ragdolled?.() ? CHIBI_RAGDOLL.lieSeconds : 0; },
    updateAnimation() { if (visualActive) appearance.updateAnimation?.(); },
    fixedMuzzles: appearance.fixedMuzzles,
    wreckPart: appearance.wreckPart,
    settleFall: appearance.settleFall,
    setFixedFlash: appearance.setFixedFlash,
    setEquipment(values) { appearance.setEquipment(values); },
    // drawSeconds: a weapon drawn from its stowed place eases into the hand
    // over that time (the weapon put away eases to its place).
    setWeapon(weapon, drawSeconds = 0) {
      const old = mount.current;
      if (old !== weapon) transition?.reset();
      // Put away: its model back as built (weapon-hold-poses.js), not in the last pose.
      // A kick under way comes off with it (else the gun drawn again would take it off a second time).
      if (old && old !== weapon) { undoHandKick(old, true); stow.release(old); releaseHoldPose(old); }
      const from = weapon && weapon !== old ? stow.take(weapon) : null;
      mount.setWeapon(weapon);
      if (!weapon || !from || !(drawSeconds > 0)) return;
      refreshWorld(torso, true, false);
      drawFrom.copy(torso.matrixWorld).invert().multiply(from);
      hands.R.carry.fadeFrom(flat(world, drawFrom), performance.now() / 1000, drawSeconds);
      if (options.thirdPerson) {
        drawFrom.decompose(weapon.root.position, weapon.root.quaternion, weapon.root.scale);
        weapon.root.updateMatrix();
      }
      if (weapon.holdState) weapon.holdState.drawSupport = 0;
      weapon.posed = true;
    },
    setOffhand(weapon) {
      const old = mount.offhand;
      if (old && old !== weapon) { stow.release(old); releaseHoldPose(old); }
      if (weapon && weapon !== old) stow.take(weapon);
      mount.setOffhand(weapon);
    },
    // Carried weapons: [{ model, place }] (weapon-stow.js places).
    setStowed(list) { stow.set(list); },
    forgetWeapon(model) { stow.forget(model); },
    // After the body was moved past its pose (the roll's ground lift): put
    // the held and carried weapons back on the hand and bones.
    refreshAttachments() {
      if (supportsVisualCulling && !visualActive) return;
      root.updateMatrixWorld(true);
      appearance.settle?.();
      followHand(poseName, poseMotion);
      stow.update();
      refreshLogicalMatrices();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      handItem?.removeFromParent();
      stow.dispose();
      mount.dispose();
      disposeActorVisualMerge(merged);
      appearance.dispose();
      root.removeFromParent();
    },
  };
  // A body going down in its ragdoll may get no pose events (a knock sends
  // none): its weapons are put right once it does (butter-appearance.js ragdoll).
  animator.posed = () => model.refreshAttachments();
  return model;
}
