import * as THREE from "three";
import { poseRefresh } from "./pose-sections.js";
import { posedSkeleton } from "../../engine/render/crowd/posed-skeleton.js";
import { uniformScale } from "../../engine/lib/math/scalar.js";

// Bone math in a chibi skin's wrapper space (butter-appearance.js): x = her
// left, y = up, z = forward, unit scale inside. Rotations about wrapper-space
// axes and two-bone arm IK.
// A node's rotation in wrapper space is the product of the local rotations
// from the wrapper down to it: no world matrices are refreshed for it (a
// pose turns about 250 bones a frame, each refresh walked the whole ancestry).
// That holds only under unit-free (uniform, positive) scales; a rig with
// any other scale reads its world matrices as before.
// A bone's position comes from its skeleton's flat form (posed-skeleton.js
// chain()): the local matrices from the rig down to it, times the rig's
// place in the wrapper, so the arm IK refreshes no node matrices either.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const uniform = (s) => uniformScale(s.x, s.y, s.z); // the engine's rule (engine/anim/rig.js uses it too)

export function createRigSpace(wrapper) {
  // inv: world to wrapper space, set by the pose before it reads positions.
  const inv = new THREE.Matrix4(), wrapQ = new THREE.Quaternion();
  const chains = new Map();
  let bones = null, chained = false, posed = null, boneIndex = null;
  const rigPlace = new THREE.Matrix4(), step = new THREE.Matrix4();
  function chainOf(object) {
    let chain = chains.get(object);
    if (!chain) {
      chain = [];
      for (let o = object; o && o !== wrapper; o = o.parent) chain.unshift(o);
      chains.set(object, chain);
    }
    return chain;
  }
  function modelQ(object, out) {
    if (!chained) return object.getWorldQuaternion(out).premultiply(wrapQ.copy(wrapper.getWorldQuaternion(wrapQ)).invert());
    out.identity();
    for (const o of chainOf(object)) out.multiply(o.quaternion);
    return out;
  }
  const parentQ = new THREE.Quaternion(), axis = new THREE.Vector3(), delta = new THREE.Quaternion();
  function rotate(name, along, angle) {
    const bone = bones.get(name);
    if (!bone || !angle) return;
    modelQ(bone.parent, parentQ);
    axis.copy(along).applyQuaternion(parentQ.invert());
    bone.quaternion.premultiply(delta.setFromAxisAngle(axis, angle));
  }
  const a = new THREE.Vector3(), b = new THREE.Vector3(), dir = new THREE.Vector3(), pole = new THREE.Vector3();
  const shoulder = new THREE.Vector3(), elbow = new THREE.Vector3(), wrist = new THREE.Vector3();
  const worldQ = new THREE.Quaternion();
  // The rig's place in the wrapper (the nodes between them), from their locals.
  function placeRig() {
    rigPlace.identity();
    for (let o = posed.rig; o !== wrapper; o = o.parent) rigPlace.premultiply(step.compose(o.position, o.quaternion, o.scale));
  }
  function local(object, out) {
    const i = posed ? boneIndex.get(object) : undefined;
    if (i === undefined) return out.setFromMatrixPosition(object.matrixWorld).applyMatrix4(inv);
    const m = posed.chain(i);
    return out.set(m[i * 16 + 12], m[i * 16 + 13], m[i * 16 + 14]).applyMatrix4(rigPlace);
  }
  // Without a flat skeleton: reads world matrices fresh from reachArm or the
  // previous pointBone, which leaves the bone and its chain child current.
  function pointBone(bone, child, endpoint) {
    local(bone, a);
    local(child, b);
    b.sub(a).normalize();
    dir.copy(endpoint).sub(a).normalize();
    modelQ(bone, worldQ).premultiply(delta.setFromUnitVectors(b, dir));
    modelQ(bone.parent, parentQ);
    bone.quaternion.copy(parentQ.invert().multiply(worldQ));
    // The next step reads only the chain's next joint; the rest of the
    // branch waits for the frame's scene update.
    if (!posed) { poseRefresh(bone, false, false); poseRefresh(child, false, false); }
  }
  // Two-bone IK in wrapper space (unit scale inside, so lengths are Euclidean).
  function reachArm(side, point) {
    const upper = bones.get(`UpperArm_${side}`), lower = bones.get(`Forearm_${side}`), hand = bones.get(`Hand_${side}`);
    if (posed) placeRig();
    else poseRefresh(upper, true, true);
    local(upper, shoulder); local(lower, elbow); local(hand, wrist);
    const l1 = shoulder.distanceTo(elbow), l2 = elbow.distanceTo(wrist);
    dir.copy(point).sub(shoulder);
    const d = clamp(dir.length(), Math.abs(l1-l2)+0.001, l1+l2-0.002);
    dir.normalize();
    wrist.copy(shoulder).addScaledVector(dir, d);
    const along = (l1*l1 - l2*l2 + d*d) / (2*d), bend = Math.sqrt(Math.max(0, l1*l1 - along*along));
    pole.set(side === "L" ? 0.6 : -0.6, -1, -0.3);
    pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    elbow.copy(shoulder).addScaledVector(dir, along).addScaledVector(pole, bend);
    pointBone(upper, lower, elbow);
    // The second step reads the hand where the turned upper arm put it (a
    // flat skeleton's chain is worked out from the current locals; the node
    // path refreshes the hand below the forearm it just refreshed). Reading
    // it where it stood before (2026-11-23 stage 3) pitched reinforcement
    // elves' held guns up to 42 degrees off the hold.
    if (!posed) poseRefresh(hand, false, false);
    pointBone(lower, hand, wrist);
  }
  return {
    inv, rotate, reachArm,
    // A bone's position in wrapper space (inv must be current for other nodes).
    local(object, out) {
      if (posed) placeRig();
      return local(object, out);
    },
    // The loaded copy's bones (name -> bone); its scales decide the shortcut
    // above, its skeleton whether positions are read flat.
    setBones(map, visual) {
      bones = map;
      chained = true;
      posed = null;
      visual.traverse((o) => {
        if (!uniform(o.scale)) chained = false;
        if (!posed && o.isSkinnedMesh) posed = posedSkeleton(o.skeleton);
      });
      for (const bone of bones.values()) if (posed && !posed.bones.includes(bone)) posed = null;
      boneIndex = posed ? new Map(posed.bones.map((bone, i) => [bone, i])) : null;
      if (posed && !chained) posed = null;
    },
  };
}
