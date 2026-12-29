// The chibi skins' pose code on THREE objects as it was before it moved onto
// the engine animation module (plan card A4a, git 7807074f..e2122832:
// weapon-hold-poses.js holdPose, clip-layer.js kickWithHand's matrix and
// layerBoneClipDelta): the references the engine nodes are held to, bit for
// bit (anim-hold.test.mjs). Test-only.
import * as THREE from "three";

// holdPose's numbers for a weapon { holdPoses, modelSlot, gripPoint, supportPoint, bodyTurn }
// at simulation time `time`; state: this weapon's reference record (null: a first hold).
export function referenceHold(state, weapon, motion, walk, time, { linger, rate, keys }) {
  const poses = weapon.holdPoses, slot = weapon.modelSlot;
  if (!poses || !slot) return { matrix: new THREE.Matrix4(), bodyTurn: weapon.bodyTurn, duck: 0, lean: 0, support: 1,
    grip: weapon.gripPoint.clone(), supportPoint: weapon.supportPoint.clone(), started: false };
  // Between the rest pose (move while walking, else still) and the aim pose by
  // the ADS amount (smoothstep), the aim pose whole within linger of a shot.
  const gun = motion.gunPose, own = poses[walk ? keys.move : keys.still] || null, aim = poses[keys.aim] || {}, rest = own || aim, g = weapon.gripPoint;
  const shot = gun?.shot ?? Infinity, ads = Math.min(1, Math.max(0, gun ? gun.ads : 0));
  const w = shot < linger ? 1 : ads * ads * (3 - 2 * ads), mix = (a, b) => a + (b - a) * w;
  const fresh = !state?.started, snap = fresh || (shot < state.shot && shot < linger);
  const h = fresh ? { place: new THREE.Vector3(), turn: new THREE.Vector3(), bodyTurn: 0, duck: 0, lean: 0, support: 1,
    time: 0, shot: Infinity, started: true, grip: new THREE.Vector3(), supportPoint: new THREE.Vector3(), matrix: new THREE.Matrix4() } : state;
  const k = snap ? 1 : 1 - Math.exp(-Math.min(0.1, Math.max(0, time - h.time)) * rate);
  h.time = time; h.shot = shot;
  const restAt = own && own.at ? own.at : g.toArray(), grip = g.toArray();
  h.place.lerp(new THREE.Vector3(...[0, 1, 2].map(c => restAt[c] + (grip[c] - restAt[c]) * w)), k);
  h.turn.lerp(new THREE.Vector3(...[0, 1, 2].map(c => (own && own.turn ? own.turn[c] : 0) * (1 - w))), k);
  h.bodyTurn += (mix(rest.bodyTurn ?? weapon.bodyTurn, aim.bodyTurn ?? weapon.bodyTurn) - h.bodyTurn) * k;
  h.duck += (mix(rest.duck ?? 0, aim.duck ?? 0) - h.duck) * k;
  h.lean += (mix(rest.lean ?? 0, aim.lean ?? 0) - h.lean) * k;
  h.support += (mix(rest.support === false ? 0 : 1, aim.support === false ? 0 : 1) - h.support) * k;
  const turn = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(h.turn.x, h.turn.y, h.turn.z)));
  h.matrix.copy(new THREE.Matrix4().makeTranslation(h.place.x, h.place.y, h.place.z)).multiply(turn).multiply(new THREE.Matrix4().makeTranslation(-g.x, -g.y, -g.z));
  h.grip.copy(h.place);
  h.supportPoint.copy(weapon.supportPoint).applyMatrix4(h.matrix);
  return h;
}

// kickWithHand's matrix: the gun's move in its parent's space from the hand's world matrix before and after.
export function referenceKick(parent, before, after, grip) {
  const m = parent.clone().invert().multiply(after).multiply(before.clone().invert()).multiply(parent);
  const moved = grip.clone().applyMatrix4(m).sub(grip);
  moved.x = 0;
  const pitch = new THREE.Euler().setFromRotationMatrix(m, "YXZ");
  return m.makeTranslation(grip.x + moved.x, grip.y + moved.y, grip.z + moved.z)
    .multiply(new THREE.Matrix4().makeRotationX(pitch.x)).multiply(new THREE.Matrix4().makeTranslation(-grip.x, -grip.y, -grip.z));
}

// layerBoneClipDelta: rotation x (first^-1 x now) on the named bones (sharedClipTracks slots).
export function referenceClipDelta(clip, time, names, targets) {
  for (const { bone, slot, interpolant } of clip.tracks) {
    const target = targets[slot];
    if (!target || !names.has(bone) || target.isVector3) continue;
    const start = new THREE.Quaternion().fromArray(interpolant.evaluate(0)).invert();
    const now = new THREE.Quaternion().fromArray(interpolant.evaluate(time));
    target.multiply(start.multiply(now));
  }
}
