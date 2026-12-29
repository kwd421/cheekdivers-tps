// Engine animation A3 nodes against the chibi skins' code they replaced (kept
// as references in lib/anim-reference.mjs), bit for bit: the weapon hold
// (engine/anim/nodes/weapon-hold.js, and the skins' holdPose on it, vs the
// old holdPose: pose choice, easing on the simulation clock, the snap on a
// shot, the model's move, the hand targets), the shot kick carried by the
// hand (nodes/hand-kick.js vs kickWithHand's matrix), the kick clip's delta
// layer (clip-set.js layerClipDelta vs layerBoneClipDelta) and the socket
// point (sockets.js vs two applyMatrix4). No allocation, fractional inputs.
import assert from "node:assert/strict";
import v8 from "node:v8";
import vm from "node:vm";
import * as THREE from "three";
import { holdPose, releaseHoldPose, prepareHold } from "../../dist/js/view/actors/weapon-hold-poses.js";
import { simClock } from "../../dist/js/engine/core/sim-clock.js";
import { HOLD_EASE } from "../../dist/js/content/actors/hold-ease.js";
import { referenceHold, referenceKick, referenceClipDelta as oldDelta } from "./lib/anim-reference.mjs";
import { sharedClipTracks } from "../../dist/js/view/actors/chibi-clip-tracks.js";
import { createWeaponHold, compileHoldPoses } from "../../dist/js/engine/anim/nodes/weapon-hold.js";
import { createHandKick } from "../../dist/js/engine/anim/nodes/hand-kick.js";
import { createClipSet, layerClipDelta } from "../../dist/js/engine/anim/clip-set.js";
import { socketPoint } from "../../dist/js/engine/anim/sockets.js";
import { Rig } from "../../dist/js/engine/anim/rig.js";
import { PoseBuffer } from "../../dist/js/engine/anim/pose-buffer.js";

let seed = 5;
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const randomQ = () => new THREE.Quaternion(random() - 0.5, random() - 0.5, random() - 0.5, random() - 0.5).normalize();
const vec = (out, at) => [out[at], out[at + 1], out[at + 2]];

// 1. Weapon hold (the game's numbers, content/actors/hold-ease.js) = the old holdPose, and the skins' holdPose on it, frame by frame (aim, walk, stand, shots, slow and big steps, let go, no poses).
const POSES = { stand: { at: [0.31, -0.12, 0.02], turn: [0.1, Math.PI / 2, -0.2], support: false, duck: 0.3 },
  move: { at: [0.2, -0.05, 0.1], lean: 0.12, bodyTurn: -0.7 }, aim: { duck: 0.5, bodyTurn: -0.5 } };
const gun = (poses) => {
  const modelSlot = new THREE.Group();
  modelSlot.position.set(0.1, 0.01, -0.02);
  const g = { modelSlot, holdPoses: poses, bodyTurn: -1, gripPoint: new THREE.Vector3(0.1, -0.03, 0.05), supportPoint: new THREE.Vector3(0.1, 0.2, 0.4) };
  prepareHold(g);
  return g;
};
for (const poses of [POSES, { aim: { duck: 0.2 } }, null]) {
  const old = gun(poses), node = createWeaponHold(), compiled = compileHoldPoses(poses, HOLD_EASE), input = new Float64Array(11);
  let ref = null;
  simClock.time = 3.7;
  let shot = Infinity;
  for (let f = 0; f < 400; f++) {
    simClock.time += [0.016, 0.033, 0, 0.25][f % 4] * (f % 37 === 0 ? 0 : 1);
    shot = f % 53 === 7 ? 0.01 : shot + 0.016;
    const ads = (f % 90) / 90, walk = f % 70 < 30, release = f % 113 === 112;
    const motion = f % 17 === 3 ? {} : { gunPose: { ads, shot } };
    input.set([motion.gunPose ? ads : 0, motion.gunPose ? shot : Infinity, walk ? 1 : 0, simClock.time,
      old.gripPoint.x, old.gripPoint.y, old.gripPoint.z, old.supportPoint.x, old.supportPoint.y, old.supportPoint.z, old.bodyTurn]);
    if (release) { releaseHoldPose(old); node.release(); ref = null; continue; }
    const h = ref = referenceHold(ref, old, motion, walk, simClock.time, HOLD_EASE), out = node.evaluate(poses ? compiled : null, input, 0);
    const skin = holdPose(old, motion, walk);
    assert.deepEqual([skin.bodyTurn, skin.duck, skin.lean, skin.support, ...skin.grip.toArray(), ...skin.supportPoint.toArray(), ...skin.matrix.elements],
      [out[0], out[1], out[2], out[3], ...vec(out, 4), ...vec(out, 7), ...out.subarray(10, 26)], "the skins' holdPose = the node");
    const label = `${poses ? "posed" : "plain"} frame ${f}`;
    assert.deepEqual([out[0], out[1], out[2], out[3]], [h.bodyTurn, h.duck, h.lean, h.support], `${label}: body`);
    assert.deepEqual(vec(out, 4), h.grip.toArray(), `${label}: grip`);
    assert.deepEqual(vec(out, 7), h.supportPoint.toArray(), `${label}: support point`);
    assert.deepEqual([...out.subarray(10, 26)], h.matrix.elements, `${label}: the model's move`);
  }
}

// 2. The hand-carried kick = kickWithHand's matrix (reference).
const matrix = () => new THREE.Matrix4().compose(new THREE.Vector3(random() - 0.5, random(), random() - 0.5), randomQ(), new THREE.Vector3(1, 1, 1));
const kick = createHandKick();
for (let n = 0; n < 100; n++) {
  const parent = new THREE.Object3D(), root = new THREE.Object3D(), hand = new THREE.Object3D();
  parent.matrixWorld.copy(matrix()); parent.matrixAutoUpdate = false;
  root.position.set(random() * 0.2, -random() * 0.1, random() * 0.3);
  parent.add(root);
  const before = matrix(), after = matrix();
  hand.matrixWorld.copy(after);
  const grip = new Float64Array(root.position.toArray());
  const expected = referenceKick(parent.matrixWorld, before, hand.matrixWorld, root.position);
  kick.solve(new Float64Array(parent.matrixWorld.elements), 0, new Float64Array(after.elements), 0, new Float64Array(before.elements), 0, grip, 0);
  assert.deepEqual([...kick.matrix], expected.elements, `kick ${n}`);
}

// 3. The kick clip's delta layer = layerBoneClipDelta on bone objects (reference).
const NAMES = ["Spine", "UpperArm_R", "Forearm_R", "Hand_R"];
const keys = () => Array.from({ length: 4 }, randomQ).flatMap((q) => q.toArray());
const shotClip = new THREE.AnimationClip("Pistol_Shoot", 0.4, NAMES.map((b) => new THREE.QuaternionKeyframeTrack(`${b}.quaternion`, [0, 0.1, 0.25, 0.4], keys())));
const rig = new Rig({ names: NAMES, parents: [-1, 0, 1, 2], rest: new PoseBuffer(4) }), arm = rig.mask({ include: NAMES.slice(1), positions: false });
const set = createClipSet([shotClip], rig), shared = sharedClipTracks([shotClip]);
const targets = shared.slots.map(() => randomQ()), pose = new PoseBuffer(4);
// (the shared tracks also hold the mirrored clip's slots, the other side's bones: not on this rig)
const onRig = (slot) => rig.index(shared.slots[slot].bone) >= 0;
targets.forEach((q, slot) => { if (onRig(slot)) pose.setRotation(rig.index(shared.slots[slot].bone), q.x, q.y, q.z, q.w); });
for (const time of [0, 0.05, 0.1, 0.17, 0.4, 0.5]) {
  oldDelta(shared.clips.get("Pistol_Shoot"), time, new Set(NAMES.slice(1)), targets);
  layerClipDelta(set.get("Pistol_Shoot"), [time], 0, pose, arm);
  targets.forEach((q, slot) => { if (!onRig(slot)) return; const i = rig.index(shared.slots[slot].bone);
    assert.deepEqual([...pose.q.subarray(i * 4, i * 4 + 4)], q.toArray(), `kick layer at ${time}: ${NAMES[i]}`); });
}

// 4. A socket point = point.applyMatrix4(node).applyMatrix4(toModel).
for (let n = 0; n < 50; n++) {
  const node = matrix(), toModel = matrix().invert(), p = new THREE.Vector3(random(), random(), random()), out = new Float64Array(3);
  socketPoint(out, 0, p.toArray(), 0, node.elements, 0, toModel.elements, 0);
  assert.deepEqual([...out], p.clone().applyMatrix4(node).applyMatrix4(toModel).toArray(), "socket point");
}

// 5. No allocation, fractional inputs.
v8.setFlagsFromString("--expose-gc");
const gc = vm.runInNewContext("gc");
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
const node = createWeaponHold(), compiled = compileHoldPoses(POSES, HOLD_EASE), row = new Float64Array(16);
const mats = new Float64Array(48), points = new Float64Array(6), out = new Float64Array(3);
mats.set(matrix().elements, 0); mats.set(matrix().elements, 16); mats.set(matrix().elements, 32);
row.set([0.3, 0.2, 1, 0, 0.1, -0.03, 0.05, 0.1, 0.2, 0.4, -1]);
const steps = {
  hold: (i) => { row[0] = (i % 10) / 10; row[1] = (i % 70) * 0.016; row[2] = i % 3 ? 1 : 0; row[3] = i * 0.016; node.evaluate(compiled, row, 0); },
  kick: (i) => { points[0] = 0.1 + (i % 7) * 0.001; points[1] = -0.04; points[2] = 0.2; kick.solve(mats, 0, mats, 16, mats, 32, points, 0); },
  "kick layer": (i) => { row[12] = (i % 40) / 100; layerClipDelta(set.get("Pistol_Shoot"), row, 12, pose, arm); },
  socket: (i) => { points[3] = (i % 9) * 0.01; points[4] = 0.2; points[5] = -0.1; socketPoint(out, 0, points, 3, mats, 0, mats, 16); },
};
for (const [name, step] of Object.entries(steps)) {
  const bytes = perFrame(step);
  console.log(`anim-hold alloc ${name}: ${bytes.toFixed(2)} bytes/call`);
  assert.ok(bytes < 0.5, `${name}: ${bytes} bytes a call`);
}
assert.throws(() => compileHoldPoses(POSES, {}), "the numbers come from the game's data");
console.log("anim-hold ok");
