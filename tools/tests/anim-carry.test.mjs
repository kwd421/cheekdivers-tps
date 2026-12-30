// The engine's hand-carry node and decomposeAffine against three r187: the
// reference calculation with three objects, bit for bit, on seeded
// random hands, items and tosses.
import assert from "node:assert/strict";
import * as THREE from "three";
import { createHandCarry, CATCH } from "../../dist/js/engine/anim/nodes/hand-carry.js";
import { decomposeAffine, invert4 } from "../../dist/js/engine/lib/math/affine.js";

let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const quat = () => new THREE.Quaternion(rand() - 0.5, rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
const vec = (k = 1) => new THREE.Vector3((rand() - 0.5) * k, (rand() - 0.5) * k, (rand() - 0.5) * k);
const matrix = (scale = 1) => new THREE.Matrix4().compose(vec(4), quat(), new THREE.Vector3(scale, scale, scale));
const flat = (m) => Float64Array.from(m.elements);
const same = (a, b, what) => assert.deepEqual([...a], [...b], what);

// decomposeAffine = Matrix4.decompose (mirrored too).
for (let i = 0; i < 200; i++) {
  const m = matrix(0.5 + rand());
  if (i % 7 === 0) m.scale(new THREE.Vector3(-1, 1, 1));
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), out = new Float64Array(10);
  m.decompose(p, q, s);
  decomposeAffine(flat(m), 0, out, 0, out, 3, out, 7);
  same(out, [p.x, p.y, p.z, q.x, q.y, q.z, q.w, s.x, s.y, s.z], `decompose ${i}`);
}

// The three reference: capture, then a carried clip with a toss.
const UP = new THREE.Vector3(0, 1, 0);
function referenceCarry(state, hand, item, root, torso, toss, main) {
  if (item) {
    state.offset.copy(hand).invert().multiply(item);
    const inHand = new THREE.Matrix4().copy(hand).multiply(state.offset);
    state.onBody.setFromMatrixPosition(inHand).applyMatrix4(new THREE.Matrix4().copy(root).invert());
    state.onBody.z = 0; state.ready = false;
    return null;
  }
  const inHand = new THREE.Matrix4().copy(hand).multiply(state.offset), now = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3() };
  const s = toss ? toss.s : -1;
  if (s > 0 && s < 1) {
    if (!state.ready) { inHand.decompose(state.launchP, state.launchQ, now.s); state.ready = true; }
    inHand.decompose(now.p, now.q, now.s);
    const landing = state.onBody.clone().applyAxisAngle(UP, toss.yaw).add(toss.landing);
    const flight = new THREE.Vector3().lerpVectors(state.launchP, landing, 1 - (1 - s) ** 3);
    flight.y = THREE.MathUtils.lerp(state.launchP.y, landing.y, s) + toss.height * 4 * s * (1 - s);
    const turn = 1 - (1 - s) * Math.sqrt(1 - s);
    const spin = new THREE.Quaternion().setFromAxisAngle(toss.axis, Math.PI * 2 * (main ? toss.turns : -toss.turns) * turn);
    const k = THREE.MathUtils.smoothstep(s, CATCH, 1);
    now.p.lerpVectors(flight, now.p, k);
    now.q.copy(spin.multiply(state.launchQ.clone().slerp(now.q, k)));
    inHand.compose(now.p, now.q, now.s);
  } else if (s <= 0) state.ready = false;
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
  new THREE.Matrix4().copy(torso).invert().multiply(inHand).decompose(p, q, sc);
  return [p.x, p.y, p.z, q.x, q.y, q.z, q.w, sc.x, sc.y, sc.z];
}

for (let run = 0; run < 20; run++) {
  const old = { offset: new THREE.Matrix4(), onBody: new THREE.Vector3(), launchP: new THREE.Vector3(), launchQ: new THREE.Quaternion(), ready: false };
  const carry = createHandCarry(), root = matrix(), torso = matrix(), main = run % 2 === 0;
  const rootInv = new Float64Array(16), torsoInv = new Float64Array(16);
  invert4(rootInv, 0, flat(root), 0); invert4(torsoInv, 0, flat(torso), 0);
  const hand0 = matrix(), item = matrix();
  referenceCarry(old, hand0, item, root, torso);
  carry.capture(flat(hand0), flat(item), rootInv);
  const toss = { yaw: rand() * 6, landing: vec(3), height: rand(), axis: vec(1).normalize(), turns: 1 + Math.floor(rand() * 3), s: 0 };
  for (let f = 0; f <= 24; f++) {
    toss.s = f === 24 ? 1 : f / 23;
    const hand = matrix(), tossNow = run % 5 === 4 ? null : toss;
    same(carry.carry(flat(hand), tossNow, main, torsoInv), referenceCarry(old, hand, null, root, torso, tossNow, main), `carry ${run}:${f}`);
  }
}

// When a wall stops the roll, the grip can be behind the predicted landing.
// Finish each full turn and close that gap before the carried frame resumes.
for (const turns of [-2, 1, 2]) {
  const hand = flat(new THREE.Matrix4()), grip = createHandCarry();
  grip.capture(hand, hand, hand);
  const toss = { yaw: 0, landing: new THREE.Vector3(0,0,2), height: 1, axis: UP, turns };
  let last = new THREE.Quaternion();
  for (let i = 1; i <= 24; ++i) {
    toss.s = i / 24;
    const frame = grip.carry(hand, toss, true, hand);
    const next = new THREE.Quaternion().fromArray(frame, 3);
    assert.ok(last.angleTo(next) < Math.PI / 3, "no reversed half-turn on catch");
    last = next;
  }
  toss.s = 1 - 1e-6;
  const end = grip.carry(hand, toss, true, hand);
  assert.ok(Math.hypot(...end.slice(0,3)) < 1e-6 && Math.abs(end[6]) > .999999);
}

// The ease back to the hold = the old lerpVectors / slerp by smoothstep.
const carry = createHandCarry(), from = { p: vec(2), q: quat() };
carry.keep([from.p.x, from.p.y, from.p.z, from.q.x, from.q.y, from.q.z, from.q.w]);
carry.startFade(10, 0.15);
for (const time of [10, 10.05, 10.1, 10.149]) {
  const e = carry.ease(time), hold = { p: vec(2), q: quat() };
  const w = Math.min(1, (time - 10) / 0.15), k = w * w * (3 - 2 * w);
  const want = new THREE.Vector3().lerpVectors(from.p, hold.p, k), wantQ = from.q.clone().slerp(hold.q, k);
  const at = [hold.p.x, hold.p.y, hold.p.z, hold.q.x, hold.q.y, hold.q.z, hold.q.w];
  carry.blend(e, at);
  same(at, [want.x, want.y, want.z, wantQ.x, wantQ.y, wantQ.z, wantQ.w], `ease ${time}`);
}
assert.equal(carry.ease(10.2), -1);
assert.equal(carry.fade.active, false);
carry.startFade(0, 1); carry.launchReady = true; carry.stop();
assert.ok(!carry.fade.active && !carry.launchReady);
carry.reset();
assert.equal(carry.offsetReady, false);
console.log("anim-carry ok: decompose and the hand carry equal three's to the bit");
