// Engine rig ops and two-bone IK (dist/js/engine/anim/rig-ops.js, ik.js) on
// a pose buffer: model-space turns and positions, and the IK's
// (shortest-arc) turns, equal the chibi skin's rig space
// (view/actors/chibi-rig-space.js rotate / local / reachArm, flat-skeleton
// path) on the same bones, bit for bit. Unit quaternions out on odd inputs.
// No allocation, fractional inputs. (anim-ik-glb.test.mjs: the same on
// butter.glb's and taida.glb's golden frames.)
import assert from "node:assert/strict";
import v8 from "node:v8";
import vm from "node:vm";
import * as THREE from "three";
import { rigFromBones } from "../../dist/js/engine/anim/rig.js";
import { PoseBuffer } from "../../dist/js/engine/anim/pose-buffer.js";
import { createRigOps } from "../../dist/js/engine/anim/rig-ops.js";
import { createTwoBoneIK } from "../../dist/js/engine/anim/ik.js";
import { createRigSpace } from "../../dist/js/view/actors/chibi-rig-space.js";
import { poseByQuaternion } from "../../dist/js/engine/core/scene-matrices.js";

let seed = 11;
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const randomQ = (spread = 1) => new THREE.Quaternion().slerp(new THREE.Quaternion(random() - 0.5, random() - 0.5, random() - 0.5, random() - 0.5).normalize(), spread);
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

// A chibi-like rig under two plain nodes (the GLB's scene root and armature),
// skinned so the rig space takes its flat-skeleton path. Left arm straight at
// rest (the chibi skins' A-pose), right arm bent.
const BONES = [["Hips", null, [0, 0.48, 0]], ["Spine", "Hips", [0, 0.14, 0]], ["Chest", "Spine", [0, 0.16, 0]],
  ["UpperArm_L", "Chest", [0.09, 0.07, 0]], ["Forearm_L", "UpperArm_L", [0.1, -0.1, 0]], ["Hand_L", "Forearm_L", [0.07, -0.07, 0]],
  ["UpperArm_R", "Chest", [-0.09, 0.07, 0]], ["Forearm_R", "UpperArm_R", [-0.1, -0.1, 0.01]], ["Hand_R", "Forearm_R", [0.02, -0.09, 0.03]]];
function model() {
  const wrapper = new THREE.Group(), visual = new THREE.Group(), armature = new THREE.Group(), bones = new Map();
  visual.position.set(0.014, -0.0003, -0.11); visual.quaternion.setFromAxisAngle(Y, 0.3);
  armature.quaternion.setFromAxisAngle(X, -0.2);
  wrapper.add(visual); visual.add(armature);
  for (const [name, parent, at] of BONES) {
    const bone = new THREE.Bone();
    bone.name = name; bone.position.fromArray(at);
    if (name !== "Forearm_L" && name !== "Hand_L") bone.quaternion.copy(randomQ(0.3));
    (parent ? bones.get(parent) : armature).add(bone);
    bones.set(name, bone);
    poseByQuaternion(bone);
  }
  const geometry = new THREE.BoxGeometry(0.1, 0.1, 0.1), count = geometry.attributes.position.count;
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(new Float32Array(count * 4).map((_, i) => (i % 4 ? 0 : 1)), 4));
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  visual.add(mesh);
  wrapper.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton([...bones.values()]));
  const space = createRigSpace(wrapper);
  space.setBones(bones, visual);
  space.inv.copy(wrapper.matrixWorld).invert();
  return { wrapper, bones, list: mesh.skeleton.bones, space };
}
const m = model(), rig = rigFromBones(m.list, m.wrapper), ops = createRigOps(rig), ik = createTwoBoneIK(ops);
const pose = new PoseBuffer(rig.count).readBones(m.list);
const near = (a, b, tolerance, label) => assert.ok(Math.abs(a - b) <= tolerance, `${label}: ${a} vs ${b}`);
const position = (i, buffer = pose) => { const out = new Float64Array(3); return ops.modelPosition(buffer, i, out, 0); };
const rotation = (i, buffer = pose) => { const out = new Float64Array(4); ops.modelRotation(buffer, i, out, 0); return new THREE.Quaternion().fromArray(out); };
const sameBones = (label) => { for (const bone of m.list) {
  const i = rig.index(bone.name), q = bone.quaternion;
  assert.deepEqual([...pose.q.subarray(i * 4, i * 4 + 4)], [q.x, q.y, q.z, q.w], `${label} ${bone.name}`);
} };

// 1. Turns about model-space axes = rotate(), in the same order, bit for bit.
const turn = new Float64Array(4);
for (let n = 0; n < 60; n++) {
  const name = BONES[Math.floor(random() * BONES.length)][0], axis = [X, Y, Z][n % 3], angle = random() * 2 - 1;
  m.space.rotate(name, axis, angle);
  turn.set([axis.x, axis.y, axis.z, angle]);
  ops.rotate(pose, rig.index(name), turn, 0);
}
sameBones("rotate");
// 2. Positions = the rig space's (chain of local matrices, then the rig's place in the model).
const old = new THREE.Vector3();
for (const bone of m.list) { m.space.local(bone, old); assert.deepEqual([...position(rig.index(bone.name))], old.toArray(), `position ${bone.name}`); }

// 3. Reach: reachArm's turns to the bit; the end on the target when in reach.
const POLE = { L: [0.6, -1, -0.3], R: [-0.6, -1, -0.3] };
const arm = (s) => ik.chain({ upper: `UpperArm_${s}`, lower: `Forearm_${s}`, end: `Hand_${s}` });
const chains = { L: arm("L"), R: arm("R") };
assert.equal(ik.chain({ upper: "UpperArm_X", lower: "Forearm_X", end: "Hand_X" }), null, "a model without the arm");
assert.throws(() => ik.chain({ upper: "Hips", lower: "Spine", end: "Hand_L" }));
const target = new THREE.Vector3(), goal = new Float64Array(6);
for (let n = 0; n < 40; n++) for (const side of ["L", "R"]) {
  const c = chains[side], s = position(c.upper);
  target.set(s[0] + (random() - 0.5) * 0.3, s[1] - random() * 0.2, s[2] + random() * 0.25);
  goal.set([target.x, target.y, target.z, ...POLE[side]]);
  pose.writeBones(m.list);
  m.space.reachArm(side, target);
  ik.reach(pose, c, goal, 0);
  sameBones(`reach ${side}`);
  const e = position(c.lower), w = position(c.end), d = target.distanceTo(new THREE.Vector3(...s));
  const l1 = Math.hypot(e[0] - s[0], e[1] - s[1], e[2] - s[2]), l2 = Math.hypot(w[0] - e[0], w[1] - e[1], w[2] - e[2]);
  if (d < l1 + l2 - 0.002 && d > Math.abs(l1 - l2) + 0.001) near(Math.hypot(w[0] - target.x, w[1] - target.y, w[2] - target.z), 0, 1e-9, `on target ${side}`);
}

// 4. Odd inputs: unit quaternions, finite joints.
const cL = chains.L, sL = position(cL.upper), start = pose.q.slice();
const unit = (label, buffer) => { for (const i of [cL.upper, cL.lower]) near(Math.hypot(...buffer.q.subarray(i * 4, i * 4 + 4)), 1, 1e-9, label); };
const dir = [0.3, -1, 0.3].map((x) => x / Math.hypot(0.3, -1, 0.3));
for (const [label, t, p] of [["on the shoulder", [0, 0, 0], POLE.L], ["far", [2, -1, 3], POLE.L], ["straight above", [0, 0.15, 0], POLE.L],
  ["pole along the reach", dir.map((x) => x * 0.15), dir], ["pole zero", dir.map((x) => x * 0.15), [0, 0, 0]],
  ["pole against the reach", dir.map((x) => x * 0.15), dir.map((x) => -x)]]) {
  for (const c of [cL]) {
    pose.q.set(start);
    goal.set([sL[0] + t[0], sL[1] + t[1], sL[2] + t[2], ...p]);
    ik.reach(pose, c, goal, 0);
    unit(label, pose);
    assert.ok([...position(cL.lower), ...position(cL.end)].every(Number.isFinite), label);
  }
}

// 5. No allocation: rotate, positions and reach with fractional inputs.
v8.setFlagsFromString("--expose-gc");
const gc = vm.runInNewContext("gc"), scratch = new Float64Array(4), row = new Float64Array(10);
function perFrame(step, n = 30000) {
  for (let i = 0; i < n; i++) step(i);
  let least = Infinity;
  for (let run = 0; run < 3; run++) {
    gc();
    const before = process.memoryUsage().heapUsed;
    for (let i = 0; i < n; i++) step(i);
    least = Math.min(least, (process.memoryUsage().heapUsed - before) / n);
  }
  return least;
}
const hand = rig.index("Hand_L"), spine = rig.index("Spine");
const aimAt = (i) => { row[0] = sL[0] + 0.05 + (i % 7) * 0.001; row[1] = sL[1] - 0.15; row[2] = sL[2] + 0.1; row[3] = 0.6; row[4] = -1; row[5] = -0.3; };
const steps = {
  rotate: (i) => { row[6] = 1; row[7] = 0; row[8] = 0; row[9] = Math.sin(i * 0.01) * 0.2; ops.rotate(pose, spine, row, 6); },
  position: () => ops.modelPosition(pose, hand, scratch, 0),
  rotation: () => ops.modelRotation(pose, hand, scratch, 0),
  reach: (i) => { aimAt(i); ik.reach(pose, cL, row, 0); },
};
for (const [name, step] of Object.entries(steps)) {
  const bytes = perFrame(step);
  console.log(`anim-ik alloc ${name}: ${bytes.toFixed(2)} bytes/call`);
  assert.ok(bytes < 0.5, `${name}: ${bytes} bytes a call`);
}

// When the shoulder-to-wrist target is just too far away, an opted-in
// parent can turn towards it. No translations or bone lengths may change.
{
  const pivot = rig.parents[cL.upper], assist = { pivot, limit: .54, bend: .032 };
  const reset = () => { pose.q.set(start); };
  reset();
  const joint = i => new THREE.Vector3().fromArray(position(i));
  const shoulder = joint(cL.upper), axis = shoulder.clone().sub(joint(pivot)).cross(Y).normalize();
  const length = shoulder.distanceTo(joint(cL.lower)) + joint(cL.lower).distanceTo(joint(cL.end));
  const rest = rotation(pivot), translations = pose.p.slice();
  for (const [extra, limited] of [[-.05, false], [.012, false], [1, true]]) {
    reset();
    const to = shoulder.clone().addScaledVector(axis, length + extra);
    goal.set(to.toArray());
    goal.set(POLE.L, 3);
    ik.reach(pose, cL, goal, 0, assist);
    const angle = rest.angleTo(rotation(pivot));
    if (extra < 0) near(angle, 0, 1e-6, 'in reach: no assistance');
    else assert.ok(angle > 0 && angle <= assist.limit + 1e-6);
    if (limited) near(angle, assist.limit, 1e-6, 'outside the whole chain: respect the angular limit');
    else near(to.distanceTo(joint(cL.end)), 0, 1e-7, 'assisted wrist reaches its target');
    assert.deepEqual(pose.p, translations);
    assert.ok(pose.q.every(Number.isFinite));
  }
}
console.log("anim-ik ok");
