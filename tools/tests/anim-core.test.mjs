// Engine animation core (dist/js/engine/anim): the flat pose math against
// three r187's own (bit for bit), rig masks, clip sampling, the four-way gait
// node (turn-by-turn slerp, the accumulated cycle), the state graph, the
// output fade, and no allocation per frame. The reference steps below are
// the chibi skin's (view/actors/butter-appearance.js sampleGait, setPose's
// fade, computePose's soft curl) on THREE objects.
import assert from "node:assert/strict";
import v8 from "node:v8";
import vm from "node:vm";
import * as THREE from "three";
import { hypot } from "../../dist/js/engine/lib/math/hypot.js";
import { qMultiply, qSlerp, qFromAxisAngle, qFromUnitVectors, qFromBasis, vApplyQuat, vApplyMatrix } from "../../dist/js/engine/anim/pose-math.js";
import { PoseBuffer } from "../../dist/js/engine/anim/pose-buffer.js";
import { Rig, rigFromBones } from "../../dist/js/engine/anim/rig.js";
import { createClipSet, sampleClip, MIRROR } from "../../dist/js/engine/anim/clip-set.js";
import { trackSampler } from "../../dist/js/engine/anim/track-sampler.js";
import { createCardinal4 } from "../../dist/js/engine/anim/nodes/cardinal4.js";
import { createStateMachine } from "../../dist/js/engine/anim/state-machine.js";
import { createOutputFade } from "../../dist/js/engine/anim/output-fade.js";

let seed = 7;
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const randomQ = () => new THREE.Quaternion(random() - 0.5, random() - 0.5, random() - 0.5, random() - 0.5).normalize();
const arr = (q) => new Float64Array([q.x, q.y, q.z, q.w]);
const same = (a, q, o = 0, label = "") => assert.deepEqual([a[o], a[o + 1], a[o + 2], a[o + 3]], [q.x, q.y, q.z, q.w], label);

// 1. Pose math = three's arithmetic exactly.
for (let n = 0; n < 200; n++) {
  const a = randomQ(), b = randomQ(), out = new Float64Array(4);
  qMultiply(out, 0, arr(a), 0, arr(b), 0);
  same(out, new THREE.Quaternion().multiplyQuaternions(a, b), 0, "multiply");
  for (const t of [0, 0.3, 0.5, 1]) {
    const s = arr(a); qSlerp(s, 0, arr(b), 0, [t], 0);
    same(s, a.clone().slerp(b, t), 0, "slerp");
  }
  const near = a.clone().slerp(b, 1e-4), s = arr(a); qSlerp(s, 0, arr(near), 0, [0.4], 0); // the lerp-normalise branch
  same(s, a.clone().slerp(near, 0.4), 0, "slerp near");
  const axis = new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize(), angle = random() * 6 - 3;
  qFromAxisAngle(out, 0, [axis.x, axis.y, axis.z, angle], 0);
  same(out, new THREE.Quaternion().setFromAxisAngle(axis, angle), 0, "axis angle");
  const to = new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize();
  qFromUnitVectors(out, 0, axis.toArray(), 0, to.toArray(), 0);
  same(out, new THREE.Quaternion().setFromUnitVectors(axis, to), 0, "unit vectors");
  const m = new THREE.Matrix4().makeRotationFromQuaternion(a), e = m.elements;
  qFromBasis(out, 0, [e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]], 0);
  same(out, new THREE.Quaternion().setFromRotationMatrix(m), 0, "basis");
  const v = new Float64Array([to.x, to.y, to.z]); vApplyQuat(v, 0, arr(a), 0);
  assert.deepEqual([...v], to.clone().applyQuaternion(a).toArray(), "apply quaternion");
  vApplyQuat(v, 0, arr(a), 0, true);
  const back = to.clone().applyQuaternion(a).applyQuaternion(a.clone().invert());
  assert.deepEqual([...v], back.toArray(), "apply inverse");
  const affine = new THREE.Matrix4().compose(to, a, new THREE.Vector3(1.3, 1.3, 1.3));
  vApplyMatrix(v, 0, new Float64Array(affine.elements));
  assert.deepEqual([...v], back.applyMatrix4(affine).toArray(), "apply matrix");
}

// 2. A rig from bones, masks.
const NAMES = ["Hips", "Spine", "Chest", "Head", "Thigh_L", "Calf_L", "Thigh_R", "Calf_R", "UpperArm_L", "UpperArm_R"];
const PARENT = { Spine: "Hips", Chest: "Spine", Head: "Chest", Thigh_L: "Hips", Calf_L: "Thigh_L", Thigh_R: "Hips", Calf_R: "Thigh_R",
  UpperArm_L: "Chest", UpperArm_R: "Chest" };
const top = new THREE.Group(), node = new THREE.Group(), boneOf = new Map();
node.position.set(0.01, 0.2, -0.1); node.quaternion.copy(randomQ());
top.add(node);
for (const name of NAMES) {
  const bone = new THREE.Bone();
  bone.name = name; bone.position.set(random() * 0.2, random() * 0.2, random() * 0.2); bone.quaternion.copy(randomQ());
  (PARENT[name] ? boneOf.get(PARENT[name]) : node).add(bone);
  boneOf.set(name, bone);
}
const bones = [...boneOf.values()].reverse(); // children first: the rig orders them
const rig = rigFromBones(bones, top, { sides: ["_L", "_R"] });
assert.equal(rig.count, NAMES.length);
for (let k = 0; k < rig.order.length; k++) {
  const i = rig.order[k];
  assert.ok(rig.parents[i] < 0 || [...rig.order].indexOf(rig.parents[i]) < k, "parents first");
}
same(rig.base.q, node.quaternion, 0, "base rotation");
assert.equal(rig.index("Tail1"), -1);
const upper = rig.mask({ include: ["Spine", "Chest", "Head", "UpperArm_L", "Tail9"], weights: { Spine: 0.5, Head: 0.5 }, positions: false });
assert.equal(upper.q[rig.index("Hips")], 0);
assert.equal(upper.q[rig.index("Spine")], 0.5);
assert.equal(upper.q[rig.index("Chest")], 1);
assert.equal(upper.p[rig.index("Chest")], 0, "rotations only");
const noArms = rig.mask({ exclude: ["UpperArm_L", "UpperArm_R"] });
assert.equal(noArms.q[rig.index("UpperArm_R")], 0);
assert.equal(noArms.p[rig.index("Hips")], 1);
assert.throws(() => rig.mask({ weights: { Spine: 2 } }));
// The chibi curl: half the spine's and head's rotation, all of their moves (positionWeights default 1).
const curl = rig.mask({ weights: { Spine: 0.5, Head: 0.5 } });
assert.equal(curl.q[rig.index("Spine")], 0.5);
assert.equal(curl.p[rig.index("Spine")], 1, "position weights apart from rotation weights");
assert.equal(rig.mask({ positionWeights: { Hips: 0.25 } }).p[rig.index("Hips")], 0.25);
assert.equal(rig.mirror[rig.index("Thigh_L")], rig.index("Thigh_R"), "sides from rig data");
assert.equal(rig.mirror[rig.index("Spine")], rig.index("Spine"));
assert.throws(() => new Rig({ names: ["A", "B"], parents: [-1, 0], rest: new PoseBuffer(3) }), "rest of another size");
assert.throws(() => new Rig({ names: ["A"], parents: [-1], rest: new PoseBuffer(1), scales: [1, 1.001, 1] }), "non-uniform scale");
new Rig({ names: ["A"], parents: [-1], rest: new PoseBuffer(1), scales: [1, 1.0000001, 1.0000135] }); // export noise: uniform
assert.throws(() => new Rig({ names: ["Arm_L", "Spine"], parents: [-1, 0], rest: new PoseBuffer(2), sides: ["_L", "_R"] }), "a side without its pair");
const restCopy = new PoseBuffer(1), copied = new Rig({ names: ["A"], parents: [-1], rest: restCopy });
restCopy.q[0] = 0.5;
assert.equal(copied.rest.q[0], 0, "the rig keeps its own rest");
assert.throws(() => new Rig({ names: ["A", "A"], parents: [-1, 0], rest: new PoseBuffer(2) }));

// 3. Clip sampling: a half-curl bone = the clip value slerped halfway to rest (setPose's soft curl).
const keys = (n) => Array.from({ length: n }, randomQ).flatMap((q) => q.toArray());
const track = (bone, n = 5) => new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, [0, 0.25, 0.5, 0.75, 1].slice(0, n), keys(n));
const lift = (bone) => new THREE.VectorKeyframeTrack(`${bone}.position`, [0, 1], [0, 0.5, 0, 0.1, 0.45, 0.2]);
const clipNamed = (name, bonesDriven) => new THREE.AnimationClip(name, 1, [...bonesDriven.map((b) => track(b)), lift("Hips")]);
const clips = [clipNamed("Walk", ["Hips", "Thigh_L", "Calf_L", "Thigh_R", "Calf_R", "Spine"]),
  clipNamed("Back", ["Hips", "Thigh_L", "Calf_L", "Thigh_R", "Calf_R"]), clipNamed("Left", ["Hips", "Thigh_L", "Calf_R"]),
  clipNamed("Right", ["Hips", "Thigh_R", "Calf_L", "Tail1"]), clipNamed("Wave", ["Spine", "Chest", "Head", "UpperArm_L"])];
// The track sampler = the track's own interpolant (linear rotation, linear vector, step), at, between, before and past keys.
const stepTrack = new THREE.VectorKeyframeTrack("Hips.position", [0, 0.3, 0.7], [1, 2, 3, 4, 5, 6, 7, 8, 9], THREE.InterpolateDiscrete);
for (const t of [track("Spine"), lift("Hips"), stepTrack, new THREE.QuaternionKeyframeTrack("Head.quaternion", [0.2], randomQ().toArray())]) {
  const own = t.createInterpolant(), mine = trackSampler(t, t.name.endsWith("quaternion"));
  for (const time of [-1, 0, 0.1, 0.25, 0.3, 0.31, 0.5, 0.7, 0.99, 1, 1.5, ...Array.from({ length: 40 }, random)])
    assert.deepEqual([...mine.evaluate(time)], [...own.evaluate(time)], `${t.name} at ${time}`);
}
const set = createClipSet(clips, rig);
assert.equal(createClipSet(clips, rig), set, "one set per (clips, rig)");
assert.ok(set.has("Wave" + MIRROR) && !set.get("Right").tracks.some((t) => t.bone < 0), "mirrors; missing bones left out");
const wave = set.get("Wave"), pose = new PoseBuffer(rig.count).copy(rig.rest);
sampleClip(wave, [0.4], 0, pose, upper);
for (const name of ["Spine", "Chest", "Head", "UpperArm_L"]) {
  const i = rig.index(name), value = new THREE.Quaternion().fromArray(clips[4].tracks.find((t) => t.name.startsWith(name + ".")).createInterpolant().evaluate(0.4));
  if (upper.q[i] < 1) value.slerp(boneOf.get(name).quaternion, 0.5);
  same(pose.q, value, i * 4, name);
}
assert.deepEqual([...pose.p], [...rig.rest.p], "rotations-only mask leaves positions");
// A curl clip as butter.glb's (every clip has Spine, Chest, Neck, Head positions): rotations half, positions whole.
const curlClip = createClipSet([new THREE.AnimationClip("Curl", 1, [track("Spine"), new THREE.VectorKeyframeTrack("Spine.position", [0, 1], [0, 0.1, 0, 0.02, 0.2, 0.01])])], rig).get("Curl");
const curled = new PoseBuffer(rig.count).copy(rig.rest), si = rig.index("Spine");
sampleClip(curlClip, [0.6], 0, curled, curl);
const spineQ = new THREE.Quaternion().fromArray(curlClip.tracks[0].interpolant.evaluate(0.6)).slerp(boneOf.get("Spine").quaternion, 0.5);
same(curled.q, spineQ, si * 4, "curl: half the rotation");
assert.deepEqual([...curled.p.subarray(si * 3, si * 3 + 3)], [...curlClip.tracks[1].interpolant.evaluate(0.6)], "curl: the whole move");
const mirror = new PoseBuffer(rig.count).copy(rig.rest);
sampleClip(set.get("Right" + MIRROR), [0.3], 0, mirror);
assert.equal(createClipSet(clips, new Rig({ names: ["Hips"], parents: [-1], rest: new PoseBuffer(1) })).has("Walk" + MIRROR), false, "no sides, no mirrors");
const flipped = new THREE.Quaternion().fromArray(clips[3].tracks[1].createInterpolant().evaluate(0.3));
same(mirror.q, new THREE.Quaternion(flipped.x, -flipped.y, -flipped.z, flipped.w), rig.index("Thigh_L") * 4, "mirrored to the other side");

// 4. Four-way gait = sampleGait (turn-by-turn slerp in order forward, back,
//    left, right with k = w / total; the cycle accumulated from phase steps).
const LOWER = ["Hips", "Thigh_L", "Calf_L", "Thigh_R", "Calf_R"];
function referenceGait(state, out, list, phase, d) {
  const dl = hypot(d.x, d.z) || 1; // the game's Math.hypot (build.mjs injects it)
  const w = [Math.max(0, d.z / dl), Math.max(0, -d.z / dl), Math.max(0, d.x / dl), Math.max(0, -d.x / dl)];
  if (!w.some((x, i) => x > 0.01 && list[i])) return false;
  const side = Math.abs(d.x / dl), step = phase - (state.phase ?? phase);
  state.phase = phase;
  if (step > 0 && step < 1) state.cycle += step / (Math.PI * 2) * (1 + (1.6 - 1) * side);
  const cycle = ((state.cycle % 1) + 1) % 1, got = new Map();
  let total = 0;
  for (let i = 0; i < 4; i++) {
    if (w[i] <= 0.01 || !list[i]) continue;
    total += w[i];
    const k = w[i] / total;
    for (const t of list[i].tracks) {
      const name = rig.names[t.bone], key = name + t.rotation;
      if (!LOWER.includes(name)) continue;
      const value = t.interpolant.evaluate(cycle * list[i].duration);
      const now = t.rotation ? new THREE.Quaternion().fromArray(value) : new THREE.Vector3().fromArray(value);
      if (!got.has(key)) got.set(key, now);
      else if (t.rotation) got.get(key).slerp(now, k);
      else got.get(key).lerp(now, k);
    }
  }
  for (const [key, value] of got) out.set(key, value.clone());
  return true;
}
const gait = createCardinal4(rig, { mask: rig.mask({ include: LOWER }) });
const list = ["Walk", "Back", "Left", "Right"].map((name) => set.get(name));
const kept = new Map(), state = { phase: null, cycle: 0 }, out = new PoseBuffer(rig.count).copy(rig.rest);
const phases = [0, 0.2, 0.45, 3.1, 3.3, 3.2, 3.9, 4.6, 5.0, 5.1];
const directions = [{ x: 0, z: 1 }, { x: 0.6, z: 0.8 }, { x: -1, z: -0.2 }, { x: 0.3, z: -0.9 }, { x: 0, z: 0 }];
phases.forEach((phase, f) => {
  const d = directions[f % directions.length];
  assert.equal(gait.evaluate(out, ...list, [phase, d.x, d.z], 0, 1, 2), referenceGait(state, kept, list, phase, d));
  assert.equal(gait.cycle, state.cycle, "accumulated cycle");
  for (const [key, value] of kept) {
    const i = rig.index(key.replace(/(true|false)$/, ""));
    if (key.endsWith("true")) same(out.q, value, i * 4, `gait ${key} frame ${f}`);
    else assert.deepEqual([...out.p.subarray(i * 3, i * 3 + 3)], value.toArray(), `gait ${key} frame ${f}`);
  }
});
// The cycle: a step of 1 rad or more (or backward) is dropped; sideways steps count 1.6x.
const clock = createCardinal4(rig), probe = new PoseBuffer(rig.count);
clock.evaluate(probe, ...list, [1, 0, 1], 0, 1, 2);
assert.equal(clock.cycle, 0, "first frame: no step");
clock.evaluate(probe, ...list, [1.5, 0, 1], 0, 1, 2);
assert.equal(clock.cycle, 0.5 / (Math.PI * 2));
clock.evaluate(probe, ...list, [2.6, 0, 1], 0, 1, 2);
clock.evaluate(probe, ...list, [2.4, 0, 1], 0, 1, 2);
assert.equal(clock.cycle, 0.5 / (Math.PI * 2), "large and backward steps dropped");
clock.evaluate(probe, ...list, [2.9, 1, 0], 0, 1, 2);
assert.equal(clock.cycle, 0.5 / (Math.PI * 2) + 0.5 / (Math.PI * 2) * 1.6, "sideways cadence");
assert.equal(clock.evaluate(probe, null, null, null, null, [3, 0, 1], 0, 1, 2), false, "no clips: nothing written");
// A shared walk/run phase survives entry on either foot and low-rate
// sampling. Neither a hitch nor switching to strafe changes the clock.
const absolute = createCardinal4(rig, { absolutePhase: true });
for (const angle of [5, 7.5, 7.5, .5]) {
  assert.ok(absolute.evaluate(probe, ...list, [angle, 1, 0], 0, 1, 2));
  assert.equal(absolute.cycle, angle / (Math.PI * 2));
}
// Sequential, not a normalised average: forward 0.8 then left 0.6 = slerp(f, l, 0.6 / 1.4).
const two = createCardinal4(rig, { mask: rig.mask({ include: ["Thigh_L"], positions: false }) }), pair = new PoseBuffer(rig.count);
two.evaluate(pair, list[0], null, list[2], null, [0, 0.6, 0.8], 0, 1, 2);
const thigh = (clip) => new THREE.Quaternion().fromArray(clip.tracks.find((t) => t.bone === rig.index("Thigh_L")).interpolant.evaluate(0));
same(pair.q, thigh(list[0]).slerp(thigh(list[2]), 0.6 / (0.8 + 0.6)), rig.index("Thigh_L") * 4, "turn-by-turn slerp");

// 5. State graph: first true transition out of the state, any-state rules, one step a frame.
const graph = createStateMachine({ initial: "idle", states: [{ name: "idle" }, { name: "walk", gait: true }, { name: "roll" }],
  transitions: [
    { from: "*", to: "roll", when: (p) => p.roll },
    { from: "idle", to: "walk", when: (p) => p.moving },
    { from: ["walk", "roll"], to: "idle", when: (p) => !p.moving && !p.roll },
  ] });
const machine = graph.instance();
assert.equal(machine.update({ moving: false }, [0.1], 0).name, "idle");
assert.equal(machine.changed, false);
assert.ok(Math.abs(machine.time - 0.1) < 1e-12);
assert.equal(machine.update({ moving: true }).name, "walk");
assert.ok(machine.changed && machine.time === 0 && machine.state.gait);
assert.equal(machine.update({ moving: true, roll: true }).name, "roll", "any state");
assert.equal(machine.update({ moving: true, roll: true }).name, "roll", "no transition into itself");
assert.equal(machine.changed, false);
assert.equal(machine.update({}).name, "idle");
machine.reset();
assert.equal(machine.state.name, "idle");
assert.throws(() => machine.update({}, 0.016), "dt as a number");
assert.throws(() => createStateMachine({ states: [{ name: "a" }], transitions: [{ to: "b", when: () => true }] }));
// "*" transitions as a priority list (the last `when: null`): a state put
// in front by data alone holds while its condition does, no flip-flop.
const ladder = [{ from: "*", to: "run", when: (p) => p.run }, { from: "*", to: "stand", when: null }];
const added = createStateMachine({ initial: "stand", states: [{ name: "run" }, { name: "stand" }, { name: "crouch" }],
  transitions: [{ from: "*", to: "crouch", when: (p) => p.crouch }, ...ladder] }).instance();
const seen = [];
for (let i = 0; i < 6; i++) seen.push(added.update({ crouch: true, run: i % 2 === 0 }).name);
assert.deepEqual(seen, Array(6).fill("crouch"), "the added state holds");
assert.equal(added.update({ run: true }).name, "run");
assert.equal(added.update({}).name, "stand", "the unconditional last");
assert.equal(added.update({}).name, "stand");
assert.equal(added.changed, false);
// Made with the mistakes it would hide: a misspelt key (it would be always), a
// missing when, a transition after the unconditional one (never runs).
const AB = [{ name: "a" }, { name: "b" }];
assert.throws(() => createStateMachine({ states: AB, transitions: [{ to: "b", whne: () => false }, { to: "a", when: null }] }), /no key whne/);
assert.throws(() => createStateMachine({ states: AB, transitions: [{ to: "b" }] }), /when must be/);
assert.throws(() => createStateMachine({ states: AB, transitions: [{ to: "a", when: null }, { to: "b", when: () => true }] }), /never runs/);
// A from-list transition after a "*" fallback is dead only in the states the fallback covers.
assert.throws(() => createStateMachine({ states: AB, transitions: [{ to: "a", when: null }, { from: "b", to: "b", when: () => true }] }), /out of b/);
// Time in the state: dt[at] added each frame it stays, 0 on a change.
const timed = createStateMachine({ initial: "stand", states: [{ name: "run" }, { name: "stand" }], transitions: ladder }).instance(), tick = [0.1];
timed.update({}, tick, 0); timed.update({}, tick, 0);
assert.ok(Math.abs(timed.time - 0.2) < 1e-12);
timed.update({ run: true }, tick, 0);
assert.equal(timed.time, 0);

// 6. Output fade = setPose's: from the kept output, smoothstep over 0.15 s, slerp from the held rotation.
const fade = createOutputFade(rig.count), shown = new PoseBuffer(rig.count);
const frame = (seedQ) => { const p = new PoseBuffer(rig.count); for (let i = 0; i < rig.count; i++) { p.q.set(arr(randomQ()), i * 4); p.p.set([seedQ, i, -i], i * 3); } return p; };
const first = frame(1);
assert.equal(fade.source([10], 0, "idle"), false, "first frame: nothing to fade from");
fade.apply(first, [10], 0); fade.keep(first);
shown.copy(first);
const next = frame(2), expected = new PoseBuffer(rig.count).copy(next);
assert.equal(fade.source([10.05], 0, "clip", true), true);
fade.apply(next, [10.05], 0);
const w = (10.05 - 10.05) / 0.15, k = w * w * (3 - 2 * w);
for (let i = 0; i < rig.count; i++) {
  const held = new THREE.Quaternion().fromArray(shown.q, i * 4), to = new THREE.Quaternion().fromArray(expected.q, i * 4);
  same(next.q, held.clone().slerp(to, k), i * 4, "fade start");
}
fade.keep(next);
const later = frame(3), target = new PoseBuffer(rig.count).copy(later);
fade.source([10.12], 0, "clip", true);
fade.apply(later, [10.12], 0);
const w2 = (10.12 - 10.05) / 0.15, k2 = w2 * w2 * (3 - 2 * w2);
for (let i = 0; i < rig.count; i++) {
  const held = new THREE.Quaternion().fromArray(shown.q, i * 4), to = new THREE.Quaternion().fromArray(target.q, i * 4);
  same(later.q, held.clone().slerp(to, k2), i * 4, "fade mid");
  const from = new THREE.Vector3().fromArray(shown.p, i * 3), toP = new THREE.Vector3().fromArray(target.p, i * 3);
  assert.deepEqual([...later.p.subarray(i * 3, i * 3 + 3)], new THREE.Vector3().lerpVectors(from, toP, k2).toArray(), "fade positions");
}
const done = frame(4), untouched = new PoseBuffer(rig.count).copy(done);
fade.source([10.3], 0, "clip", true);
fade.apply(done, [10.3], 0);
assert.deepEqual([...done.q], [...untouched.q], "fade over");
assert.equal(fade.active, false);
fade.reset();
assert.equal(fade.source([11], 0, "other"), false, "after reset: no fade");

// 7. No allocation per frame (after warm-up), every node, with fractional
//    inputs as the game has them (times, phases, directions in a row of
//    numbers): nothing is boxed or made, on a small rig or one six times larger.
v8.setFlagsFromString("--expose-gc");
const gc = vm.runInNewContext("gc");
// The least of three runs: a run can catch V8 re-optimising (its code and feedback are heap too).
function perFrame(step, n = 40000) {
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
function stepsOn(r, driven, curlBones) {
  const named = (name) => new THREE.AnimationClip(name, 1, [...driven.map((b) => track(b)), lift(driven[0])]);
  const cs = createClipSet(["F", "B", "L", "R"].map(named), r), [f, b, l, rt] = ["F", "B", "L", "R"].map((x) => cs.get(x));
  const softMask = r.mask({ weights: Object.fromEntries(curlBones.map((x) => [x, 0.5])) });
  const node = createCardinal4(r, { mask: softMask }), row = new Float64Array(8);
  const out = new PoseBuffer(r.count).copy(r.rest), fader = createOutputFade(r.count), held = new PoseBuffer(r.count);
  const graphOf = graph.instance(), p = { moving: false, roll: false };
  return {
    clip: (i) => { row[0] = (i % 100) / 100; sampleClip(f, row, 0, out, softMask); },
    gait: (i) => { row[1] = i * 0.05; row[2] = Math.sin(i * 0.1); row[3] = Math.cos(i * 0.1); node.evaluate(out, f, b, l, rt, row, 1, 2, 3); },
    machine: (i) => { p.moving = i % 7 < 3; p.roll = i % 11 === 0; row[4] = 0.016; graphOf.update(p, row, 4); },
    fade: (i) => { row[5] = i * 0.016; fader.source(row, 5, i % 20 < 10 ? "a" : "b"); fader.apply(out, row, 5); fader.keep(out); },
    slerp: (i) => { row[6] = (i % 10) / 10; out.slerpBone(1, held, row, 6); },
  };
}
const bigNames = Array.from({ length: 60 }, (_, i) => "Bone" + i);
const bigRig = new Rig({ names: bigNames, parents: bigNames.map((_, i) => i - 1), rest: new PoseBuffer(60) });
const small = stepsOn(rig, NAMES, ["Spine", "Head"]), big = stepsOn(bigRig, bigNames, bigNames.slice(0, 20));
for (const name of Object.keys(small)) {
  const bytes = perFrame(small[name]), more = perFrame(big[name]);
  console.log(`anim-core alloc ${name}: ${bytes.toFixed(2)} bytes/frame (${rig.count} bones), ${more.toFixed(2)} (60 bones)`);
  assert.ok(bytes < 0.5 && more < 0.5, `${name}: ${bytes} / ${more} bytes a frame`);
}
console.log("anim-core ok");
