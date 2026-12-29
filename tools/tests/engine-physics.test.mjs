// node tools/tests/engine-physics.test.mjs
import assert from "node:assert/strict";
import { loadPhysics, PhysicsWorld } from "../../dist/js/engine/physics.js";
await loadPhysics();
// Asymmetric terrain: east (x>0) is a 2 m plateau, north-east (z>0) is 1 m higher still.
const map = { width: 40, depth: 40, height: (x, z) => (x > 0 ? 2 : 0) + (x > 0 && z > 0 ? 1 : 0) };
const world = { map, records: [{ x: -10, z: 0, w: 1, d: 10, angle: 0, minY: 0, maxY: 3 }], moving: [] };
const physics = new PhysicsWorld(world);
const drop = (x, z) => { const b = physics.addBall({ position: { x, y: 6, z }, velocity: { x: 0, y: 0, z: 0 } }); return b; };
const a = drop(-15, -15), b = drop(15, -15), c = drop(15, 15);
for (let i = 0; i < 240; i++) physics.update(1 / 60);
const y = h => +physics.position(h).y.toFixed(2);
assert.ok(Math.abs(y(a) - 0.05) < 0.1, "west rests on 0: " + y(a));
assert.ok(Math.abs(y(b) - 2.05) < 0.1, "south-east rests on 2: " + y(b));
assert.ok(Math.abs(y(c) - 3.05) < 0.1, "north-east rests on 3: " + y(c));
// Thrown east into the wall at x=-10 from x=-14: bounces back, never passes.
const t = physics.addBall({ position: { x: -14, y: 1, z: 0 }, velocity: { x: 20, y: 0, z: 0 } });
let maxX = -Infinity;
for (let i = 0; i < 120; i++) { physics.update(1 / 60); maxX = Math.max(maxX, physics.position(t).x); }
assert.ok(maxX < -10.4, "wall stops the ball: " + maxX);
assert.ok(physics.impacts(t) > 0, "impact events fire");
console.log("engine-physics ok", { west: y(a), se: y(b), ne: y(c), wallMaxX: +maxX.toFixed(2), impacts: physics.impacts(t) });

physics.dispose();

const arena = () => new PhysicsWorld({
  map: { width: 20, depth: 20, height: () => 0 },
  records: [-3, 3].map(x => ({ x, z: 0, w: 1, d: 10, angle: 0, minY: 0, maxY: 3 })),
  moving: [],
}, { gravity: 0 });
const ball = (world, x = 0, vx = 20) => world.addBall({
  position: { x, y: 1, z: 0 }, velocity: { x: vx, y: 0, z: 0 },
  restitution: 1, linearDamping: 0, angularDamping: 0,
});
const tick = (world, n = 120) => { for (let i = 0; i < n; i++) world.simulate(); };
const methods = ["position", "rotation", "velocity", "angularVelocity", "impacts",
  "setVelocity", "setAngularVelocity", "onImpact"];
const unknown = (world, h) => {
  for (const method of methods)
    assert.throws(() => world[method](h, null), { message: "unknown physics handle" }, method);
};
const p = arena(), h = ball(p);
assert.equal(Object.keys(h).length, 0);
assert.ok(Object.isFrozen(h));
for (const method of ["position", "rotation", "velocity", "angularVelocity"]) {
  const original = p[method](h), copy = p[method](h);
  assert.notStrictEqual(original, copy, method);
  assert.equal(Object.getPrototypeOf(copy), Object.prototype);
  for (const key of Object.keys(copy)) copy[key] = 999;
  assert.deepEqual(p[method](h), original, method + " is a value copy");
}
const control = arena(), controlHandle = ball(control);
p.simulate(); control.simulate();
for (const method of ["position", "rotation", "velocity", "angularVelocity"])
  assert.deepEqual(p[method](h), control[method](controlHandle), method + " mutation leaves simulation unchanged");
control.dispose();
const v = { x: 2, y: 0, z: 0 }, w = { x: 0, y: 2, z: 0 };
p.setVelocity(h, v); p.setAngularVelocity(h, w);
v.x = 999; w.y = 999;
assert.deepEqual(p.velocity(h), { x: 2, y: 0, z: 0 });
assert.deepEqual(p.angularVelocity(h), { x: 0, y: 2, z: 0 });
const before = p.position(h), rotation = p.rotation(h);
p.simulate();
assert.ok(p.position(h).x > before.x);
assert.notDeepEqual(p.rotation(h), rotation);
assert.deepEqual(p.velocity(h), { x: 2, y: 0, z: 0 });
assert.ok(Math.abs(p.angularVelocity(h).y - 2) < 1e-6);
let first = 0, second = 0;
p.onImpact(h, received => { assert.strictEqual(received, h); first++; });
p.setVelocity(h, { x: 20, y: 0, z: 0 });
tick(p);
assert.ok(first > 0);
assert.equal(p.impacts(h), first);
const firstCount = first;
p.onImpact(h, received => { assert.strictEqual(received, h); second++; });
p.setVelocity(h, { x: p.position(h).x > 0 ? -20 : 20, y: 0, z: 0 });
tick(p);
assert.equal(first, firstCount);
assert.ok(second > 0);
const impactCount = p.impacts(h), secondCount = second;
p.onImpact(h, null);
p.setVelocity(h, { x: p.position(h).x > 0 ? -20 : 20, y: 0, z: 0 });
tick(p);
assert.equal(second, secondCount);
assert.ok(p.impacts(h) > impactCount);
p.onImpact(h, () => second++);
const removed = p.handles.get(h);
p.remove(h); p.remove(h);
assert.equal(removed.listener, null);
unknown(p, h);
tick(p);
assert.equal(second, secondCount);
p.dispose();

// Both callbacks can be first: do not depend on Jolt's pair ordering.
const pair = arena(), left = ball(pair, -1, 5), right = ball(pair, 1, -5);
let calls = 0, removedRecord;
for (const [self, other] of [[left, right], [right, left]]) pair.onImpact(self, received => {
  assert.strictEqual(received, self);
  calls++;
  removedRecord = pair.handles.get(other); // Test-only inspection after removal.
  pair.remove(other);
});
for (let i = 0; i < 30 && !calls; i++) pair.simulate();
assert.equal(calls, 1);
assert.equal(removedRecord.impacts, 0);
assert.equal(removedRecord.listener, null);
pair.dispose();

const owner = arena(), foreign = arena(), owned = ball(owner);
let ownerCalls = 0;
owner.onImpact(owned, received => { assert.strictEqual(received, owned); ownerCalls++; });
unknown(foreign, owned);
foreign.remove(owned);
const oldPosition = owner.position(owned);
tick(owner);
assert.notDeepEqual(owner.position(owned), oldPosition);
assert.ok(ownerCalls > 0);
const records = [...owner.bodies];
owner.dispose();
assert.equal(owner.handles.size, 0);
assert.equal(owner.bodies.size, 0);
assert.equal(owner.contacts.size, 0);
assert.ok(records.every(record => record.listener === null));
foreign.dispose();
console.log("engine-physics handle contracts ok");

// A record that moves (a vehicle's box) stops a ball where it is now, and a
// disabled record (cover shot down) lets it through.
{
  const car = { x: 5, z: 0, w: 2, d: 4, angle: 0, minY: 0, maxY: 1.4 },
    crate = { x: -5, z: 0, w: 1, d: 4, angle: 0, minY: 0, maxY: 2 },
    w = new PhysicsWorld({ map: { width: 40, depth: 40, height: () => 0 }, records: [crate], moving: [car] }, { gravity: 0 });
  car.x = 8;
  const east = ball(w, 0, 20), west = ball(w, 0, -20);
  let far = 0;
  for (let i = 0; i < 60; i++) { w.simulate(); far = Math.max(far, w.position(east).x); }
  assert.ok(far > 6 && far < 7.1, "the ball meets the box where it moved to: " + far);
  assert.ok(w.position(west).x > -4.6, "a standing record stops the ball");
  crate.disabled = true;
  const through = ball(w, 0, -20);
  for (let i = 0; i < 60; i++) w.simulate();
  assert.ok(w.position(through).x < -6, "a disabled record lets the ball through: " + w.position(through).x);
  w.dispose();
  console.log("engine-physics moving and disabled records ok");
}

// A throw at a wall 45° off its normal: once it bounces, the ball goes where
// the bounce sends it (normal speed x restitution, along the wall x friction,
// as the aim preview reckons) and keeps that heading to where it stops; it is
// not pulled back toward where it was thrown (the scene's colliders bounce 0,
// which Jolt's default would halve the ball's restitution with).
{
  const R = await import("../../dist/js/rules/simulation/grenade-rules.js");
  const w = new PhysicsWorld({ map: { width: 40, depth: 40, height: () => 0 },
    records: [{ x: 4, z: 0, w: 1, d: 30, angle: 0, minY: 0, maxY: 3 }], moving: [] });
  const origin = { x: 0, y: 1.45, z: 0 }, aim = { x: 8, y: 0, z: 8 };
  const { dx, dz, reach } = R.throwReach(origin, aim, 0, false);
  const { velocity } = R.throwVelocity(origin, dx, dz, reach, 0, false);
  const h = w.addBall({ position: origin, velocity, spin: R.throwSpin(velocity, () => 0.5), ...R.BALL });
  const heading = (v) => Math.atan2(v.z, v.x) * 180 / Math.PI;
  let bounce = null, landed = null, prev = w.velocity(h);
  for (let i = 0; i < 180; i++) {
    w.simulate(1 / 60);
    const t = w.position(h), v = w.velocity(h);
    if (!bounce && v.x < 0) bounce = { at: t, out: v,
      rule: heading({ x: -prev.x * R.BALL.restitution, z: prev.z * R.BALL.friction }) };
    if (landed || !R.aboveFloor(t.y, 0)) {
      landed ||= R.rollLanding(t, v);
      const left = R.rollLeft(landed, t), capped = R.rollVelocity(landed, left, v);
      if (capped) w.setVelocity(h, capped);
      w.setAngularVelocity(h, R.rollSpin(w.angularVelocity(h), left));
    }
    prev = v;
  }
  const rest = w.position(h), off = (a) => Math.abs(((a - bounce.rule + 540) % 360) - 180);
  const outOff = off(heading(bounce.out)),
    restOff = off(heading({ x: rest.x - bounce.at.x, z: rest.z - bounce.at.z }));
  assert.ok(bounce, "the ball meets the wall");
  assert.ok(outOff < 3, "leaves the wall the way it bounced: " + outOff.toFixed(1) + "°");
  assert.ok(restOff < 3, "stops along that heading: " + restOff.toFixed(1) + "°");
  w.dispose();
  console.log("engine-physics oblique bounce ok", { outOff: +outOff.toFixed(1), restOff: +restOff.toFixed(1) });
}

// Throws use a disabled ball family. A new lease starts clean, and reading
// into a caller-owned result never creates or aliases a Jolt value.
{
  const w = arena(), options = { restitution: 1, linearDamping: 0, angularDamping: 0 };
  const pool = w.reserveBalls(1, options), origin = { x: 0, y: 1, z: 0 }, velocity = { x: 20, y: 0, z: 0 };
  const h = w.takeBall(pool, origin, velocity, { x: 0, y: 2, z: 0 });
  const bodies = w.sys.GetNumBodies();
  assert.equal(w.takeBall(pool, origin, velocity), null);
  const out = {};
  assert.strictEqual(w.position(h, out), out);
  assert.deepEqual(out, origin);
  let impacts = 0;
  w.onImpact(h, () => impacts++);
  tick(w, 60);
  assert.ok(impacts > 0);
  w.remove(h);
  w.remove(h);
  unknown(w, h);
  tick(w, 2);
  const first = impacts;
  assert.strictEqual(w.takeBall(pool, origin, velocity), h);
  assert.deepEqual(w.position(h), origin);
  assert.deepEqual(w.rotation(h), { x: 0, y: 0, z: 0, w: 1 });
  assert.deepEqual(w.angularVelocity(h), { x: 0, y: 0, z: 0 });
  assert.equal(w.impacts(h), 0);
  tick(w, 60);
  assert.equal(impacts, first);
  assert.ok(w.impacts(h) > 0);
  assert.equal(w.sys.GetNumBodies(), bodies);
  w.dispose();
  console.log("engine-physics fixed ball capacity, stable body, read targets and clean reactivation ok");
}
