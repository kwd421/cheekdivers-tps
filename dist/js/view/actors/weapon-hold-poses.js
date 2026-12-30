import * as THREE from "three";
import { simClock } from "../../engine/core/sim-clock.js";
import { angleDelta } from "../../engine/lib/math/scalar.js";
import { HOLD_EASE } from "../../content/actors/hold-ease.js";
import { createWeaponHold, compileHoldPoses } from "../../engine/anim/nodes/weapon-hold.js";

// How a held GLB gun sits in each pose (its model's holdPoses, from
// visual.poses in content/weapons.js):
// the aim pose while aiming or just after a shot, the move pose while
// walking, else the still one (names and numbers: content/actors/hold-ease.js).
// Each pose: { at: [m], turn: [x, y, z rad], bodyTurn (rad, minus = to the
// holder's right), support (the off hand on the gun's support point; false:
// it hangs free), duck (0..1 crouch), lean (rad, the waist forward) }.
// The aim pose is the gun's own hold (no move or turn), so the shot origin
// (the rules' muzzle) is the aim pose's; a shot snaps the gun to it at once,
// so the drawn gun fires from where the rules do. The others move the gun's
// model by its firing grip: at is where that grip sits on the gun's node
// (default: where it is in the aim hold), turn turns the gun round it. A gun
// without poses keeps its single hold. Poses ease into each other (RATE /s
// of simulation time, simClock.time, so slow motion slows them too).
// The pose's crouch and lean are its look only: the hit volumes follow the
// holder's own crouch (rules hit-pose.js motion.duck), which a gun's look
// does not change.
const { linger: AIM_LINGER, aimAt: AIM_AT, keys: KEYS } = HOLD_EASE; // content/actors/hold-ease.js
const rest = new THREE.Quaternion(), tilt = new THREE.Quaternion(), shift = new THREE.Vector3();
const base = new THREE.Matrix4(), row = new Float64Array(11);
const pivot = new THREE.Matrix4(), angles = new THREE.Euler();
// Compiled poses per poses object, shared by the guns of a kind; each gun
// keeps its own (weapon.holdCompiled, for its holdPoses at edit count
// holdEdit), so a held frame reads two fields, no map. A tool that edits
// poses in place says so (the hold preview): its guns compile again.
const compiled = new WeakMap();
let edits = 0;
export const holdPosesChanged = (poses) => { if (poses) { compiled.delete(poses); edits++; } };
const compile = (poses) => { let c = compiled.get(poses); if (!c) compiled.set(poses, c = compileHoldPoses(poses, HOLD_EASE)); return c; };
// The gun's compiled poses (null: one fixed hold), made again only when its poses or an edit changed.
function compiledFor(weapon) {
  const poses = weapon.modelSlot ? weapon.holdPoses ?? null : null;
  if (weapon.holdFor !== poses || weapon.holdEdit !== edits) {
    weapon.holdCompiled = poses ? compile(poses) : null;
    weapon.holdFor = poses; weapon.holdEdit = edits;
  }
  return weapon.holdCompiled;
}

export function holdPoseName(motion, walk) {
  const gun = motion.gunPose;
  if (gun && (gun.ads > AIM_AT || gun.shot < AIM_LINGER)) return KEYS.aim;
  return walk ? KEYS.move : KEYS.still;
}

// The hit torso crouches instantly. Match the visible leg bend and the
// return from a cancelled magazine change in actor space, before arm IK.
// Normal aiming, camera motion and recoil are never continuously filtered.
export function createHoldTransition(actor) {
  const last = new THREE.Vector3(), turn = new THREE.Quaternion(), inverse = new THREE.Quaternion();
  const start = new THREE.Vector3(), rotation = new THREE.Quaternion();
  let weapon = null, crouched = false, previous = 0, cancelled = 0, began = 0, seconds = 0;
  let twist = 0, shotTime = 0;
  function reset() {
    if (weapon) weapon.reloadPose.returning = 0;
    weapon = null;
    twist = previous = cancelled = seconds = 0;
  }
  function sample(next, crouch, shotYaw) {
    const { root, reloadPose: reload } = next, torso = root.parent, now = simClock.time;
    if (weapon !== next) reset();
    // At engagement the rules already face the shot. Let the legs finish
    // their turn underneath the shoulders, without steering the camera.
    const left = Math.max(0, 1 - (now - shotTime) / HOLD_EASE.follow);
    let trail = twist * left * left;
    if (Number.isFinite(shotYaw)) {
      const delta = angleDelta(shotYaw, actor.rotation.y);
      reset();
      actor.rotation.y = shotYaw;
      trail = twist = Math.max(-HOLD_EASE.twist, Math.min(HOLD_EASE.twist, trail + delta));
      shotTime = now;
    }
    const phase = reload.active ? reload.phase : 0;
    const stop = previous > 0 && !phase && previous < .96 && !reload.perShell;
    if (weapon && (stop || crouched !== crouch)) {
      start.copy(last); rotation.copy(turn);
      began = now; seconds = stop ? HOLD_EASE.recover : HOLD_EASE.lower;
      cancelled = stop ? previous : 0;
    }
    weapon = next; crouched = crouch; previous = phase;
    reload.returning = 0;
    if (seconds && (now < began || now - began >= seconds)) seconds = 0;
    last.copy(root.position).applyQuaternion(torso.quaternion).add(torso.position);
    turn.multiplyQuaternions(torso.quaternion, root.quaternion);
    if (!seconds) return trail;
    const t = (now - began) / seconds, back = 1 - t * t * (3 - 2 * t);
    last.lerp(start, back); turn.slerp(rotation, back);
    inverse.copy(torso.quaternion).invert();
    root.position.subVectors(last, torso.position).applyQuaternion(inverse);
    root.quaternion.multiplyQuaternions(inverse, turn);
    root.updateMatrix();
    if (cancelled && !phase) {
      reload.returning = back;
      reload.from = cancelled;
    }
    return trail;
  }
  return { sample, reset };
}

// The hold this frame: { bodyTurn, duck, lean, support (0..1, eased), grip,
// supportPoint, matrix } (points on the gun's node; matrix: the pose's move
// of the model on the node), worked out by the engine weapon hold node
// (engine/anim/nodes/weapon-hold.js; a gun without poses or a model slot
// keeps its one hold). Moves the gun's model. Its record and node are made
// with the gun's model (prepareHold): holding it makes nothing. weapon.hold
// is that record while held, null when let go: letting go is one call
// (releaseHoldPose), which also tells the node the next hold starts afresh.
export function prepareHold(weapon) {
  weapon.holdNode ||= createWeaponHold();
  compiledFor(weapon); // compiled with the gun, not on its first hold
  return weapon.holdState ||= { bodyTurn: 0, duck: 0, lean: 0, support: 1, drawGrip: 1, drawSupport: 1, grip: new THREE.Vector3(),
    supportPoint: new THREE.Vector3(), matrix: new THREE.Matrix4() };
}
export function holdPose(weapon, motion, walk, shot = motion.gunPose?.shot ?? Infinity) {
  const poses = weapon.holdPoses, slot = weapon.modelSlot, h = weapon.hold = weapon.holdState ?? prepareHold(weapon);
  const gun = motion.gunPose, g = weapon.gripPoint, p = weapon.supportPoint;
  if (weapon.sightMount && gun && !motion.clip) weapon.sightMount.visible = Boolean(gun.sighted);
  // Lying with the gun up (a dive's motion.gunUp, hit-pose.js proneBody) it is in its aim pose by that share:
  // the rules fire from it, and a lowered still pose would point the gun into the ground.
  row[0] = Math.max(gun ? gun.ads : motion.alert ? 1 : 0, motion.gunUp || 0); row[1] = shot; row[2] = walk ? 1 : 0; row[3] = simClock.time;
  row[4] = g.x; row[5] = g.y; row[6] = g.z; row[7] = p.x; row[8] = p.y; row[9] = p.z; row[10] = weapon.bodyTurn;
  const out = weapon.holdNode.evaluate(compiledFor(weapon), row, 0);
  h.bodyTurn = out[0]; h.duck = out[1]; h.lean = out[2]; h.support = out[3];
  if (h.drawSupport < 1) {
    if (!weapon.posed || motion.clip) h.drawSupport = 1;
    h.support *= h.drawSupport;
  }
  h.grip.fromArray(out, 4); h.supportPoint.fromArray(out, 7); h.matrix.fromArray(out, 10);
  if (!poses || !slot) return h;
  // The slung model starts with an unturned slot. Bring the artwork and
  // both hand targets into the hold together as the grip comes up.
  if (h.drawSupport < 1 && h.drawGrip < 1) {
    const k = h.drawGrip, m = h.matrix;
    tilt.setFromRotationMatrix(m).slerp(rest, 1 - k);
    shift.setFromMatrixPosition(m).multiplyScalar(k);
    m.makeRotationFromQuaternion(tilt).setPosition(shift);
    h.grip.copy(g).applyMatrix4(m); h.supportPoint.copy(p).applyMatrix4(m);
  }
  slot.matrixAutoUpdate = false;
  slot.matrix.copy(h.matrix).multiply(base.compose(slot.position, slot.quaternion, slot.scale));
  slot.matrixWorldNeedsUpdate = true;
  return h;
}

// The body's motion carries the held gun (after holdPose this frame): its
// model and both hand targets move by (x, y, z) m on the gun's node.
// Rotate around the trigger hand, including the fore-end and wrist frames.
export function carryHold(weapon, h, x, y, z, pitch = 0, yaw = 0, roll = 0) {
  const slot = weapon.modelSlot;
  if (!slot) return; // No model to move: the hands stay on the gun as built.
  if (pitch || yaw || roll) {
    pivot.makeRotationFromEuler(angles.set(pitch, yaw, roll, "YXZ"));
    shift.copy(h.grip).applyMatrix4(pivot).negate().add(h.grip);
    pivot.setPosition(shift);
    h.supportPoint.applyMatrix4(pivot);
    h.matrix.premultiply(pivot);
  }
  h.grip.x += x; h.grip.y += y; h.grip.z += z;
  h.supportPoint.x += x; h.supportPoint.y += y; h.supportPoint.z += z;
  // The eye, cheek and wrist frames share the model's full displacement.
  const m = h.matrix.elements;
  m[12] += x; m[13] += y; m[14] += z;
  slot.matrixAutoUpdate = false;
  slot.matrix.copy(h.matrix).multiply(base.compose(slot.position, slot.quaternion, slot.scale));
  slot.matrixWorldNeedsUpdate = true;
}

// Reach the same contact from low ready, jogging or ADS. Both wrists
// and the rigid gun follow one rotation about the actual trigger grip.
const blow = new THREE.Quaternion();
export function strikeHold(weapon, h, frame) {
  const k = Math.min(1,Math.max(0,frame[15])), rad = Math.PI/180;
  if (!k || !weapon.modelSlot) return;
  tilt.setFromRotationMatrix(h.matrix);
  blow.setFromEuler(angles.set(frame[12]*rad,frame[13]*rad,frame[14]*rad,"YXZ"));
  tilt.slerp(blow,k);
  shift.set(frame[9]*.01,frame[10]*.01,frame[11]*.01);
  h.grip.lerp(shift,k);
  shift.copy(weapon.gripPoint).applyQuaternion(tilt).negate().add(h.grip);
  h.matrix.makeRotationFromQuaternion(tilt).setPosition(shift);
  h.supportPoint.copy(weapon.supportPoint).applyMatrix4(h.matrix);
  const slot = weapon.modelSlot;
  slot.matrix.copy(h.matrix).multiply(base.compose(slot.position,slot.quaternion,slot.scale));
  slot.matrixWorldNeedsUpdate = true;
}

// The gun back as built: put away, taken from its pool, or carried by a
// full-body clip (the roll) whose pose owns it. The next hold starts afresh.
export function releaseHoldPose(weapon) {
  if (!weapon?.hold) return;
  weapon.reloadPose?.insert?.setScalar(0);
  weapon.holdNode?.release();
  weapon.hold = null;
  const slot = weapon.modelSlot;
  if (!slot || slot.matrixAutoUpdate) return;
  slot.matrixAutoUpdate = true;
  slot.updateMatrix();
  slot.matrixWorldNeedsUpdate = true;
}
