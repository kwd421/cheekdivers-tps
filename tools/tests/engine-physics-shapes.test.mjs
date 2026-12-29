// node tools/tests/engine-physics-shapes.test.mjs
import assert from "node:assert/strict";
import { loadPhysics, PhysicsWorld } from "../../dist/js/engine/physics.js";
import { circleContact } from "../../dist/js/engine/lib/geometry/rotated-rect.js";
await loadPhysics();

const wall = { kind: "wall", x: 0, z: 0, w: 0.4, d: 6, angle: 0, minY: 0, maxY: 3 };
const turned = { kind: "crate", x: 10, z: 0, w: 2, d: 1, angle: 0.6, minY: 0, maxY: 1 };
const post = { kind: "tree", x: 0, z: 10, w: 0.6, d: 0.6, angle: 0, minY: 0, maxY: 4, shape: "round" };
const shelf = { kind: "shelf", x: 0, z: -10, w: 2, d: 2, angle: 0, minY: 3, maxY: 4 };
const big = { kind: "pad", x: -30, z: 0, w: 20, d: 20, angle: 0, minY: 0, maxY: 1.2 };
const zone = { kind: "zone", x: 20, z: 0, w: 4, d: 4, angle: 0, minY: 0, maxY: 3, trigger: true };
// Two walls meeting at a seam (A along x, B along z), and a kerb whose top is exactly the band's foot.
const seamA = { kind: "wall", x: 0, z: 20, w: 2, d: 0.4, angle: 0, minY: 0, maxY: 3 };
const seamB = { kind: "wall", x: 1.1, z: 20.5, w: 0.4, d: 1.4, angle: 0, minY: 0, maxY: 3 };
const kerb = { kind: "kerb", x: -10, z: -20, w: 1, d: 1, angle: 0, minY: 0, maxY: 0.1 };
const queries = { move: { blocks: r => !r.trigger, ground: false } };
// A hill at x > 30: the ground never counts for move.
const world = { map: { width: 80, depth: 80, height: x => (x > 30 ? 3 : 0) }, records: [wall, turned, post, shelf, zone, big, seamA, seamB, kerb], moving: [], roofs: [] };
const physics = new PhysicsWorld(world, { queries });

// Pushed sideways out of the wall by the same depth as the 2D contact, whatever the height band.
const [hit] = physics.overlapUpright("move", 0.4, 1, 0.42, 0.1, 1.83);
assert.equal(hit.record, wall);
assert.ok(hit.x > 0.99 && Math.abs(hit.z) < 0.01, "pushed along +x " + JSON.stringify(hit));
assert.ok(Math.abs(hit.depth - 0.22) < 0.01, "depth " + hit.depth);
// A turned box and a round post: Jolt's way out matches circleContact.
for (const [r, x, z] of [[turned, 10.6, 0.5], [turned, 9.2, -0.1], [post, 0.5, 10.3]]) {
  const [h] = physics.overlapUpright("move", x, z, 0.42, 0.1, 1.83), c = circleContact(r, x, z, 0.42);
  assert.equal(h.record, r);
  assert.ok(Math.abs(h.depth - c.depth) < 0.02 && h.x * c.x + h.z * c.z > 0.99, JSON.stringify({ h: { x: h.x, z: h.z, d: h.depth }, c }));
}
// Height band: the shelf at 3..4 m is under a body standing up to 1.83 m only when it reaches.
assert.equal(physics.overlapUpright("move", 0, -10, 0.42, 0.1, 1.83).length, 0);
assert.equal(physics.overlapUpright("move", 0, -10, 0.42, 2.5, 3.5)[0].record, shelf);
// Triggers and the ground are not met; clear space is empty.
assert.equal(physics.overlapUpright("move", 20, 0, 0.42, 0.1, 1.83).length, 0);
assert.equal(physics.overlapUpright("move", 32, 0, 0.42, 0.1, 1.83).length, 0);
assert.equal(physics.overlapUpright("move", 5, 5, 0.42, 0.1, 1.83).length, 0);
// Deep inside a large record (centre 10 m from every edge): still a sideways way out, the record's own.
const [deep] = physics.overlapUpright("move", -28, 1, 0.42, 0.1, 1.83);
assert.equal(deep.record, big);
const c = circleContact(big, -28, 1, 0.42);
assert.ok(Math.abs(deep.depth - c.depth) < 1e-9 && Math.abs(deep.x - c.x) < 1e-9 && Math.abs(deep.z - c.z) < 1e-9, JSON.stringify(deep));
// Deepest first: at the seam B is 0.27 m in, A 0.17 m.
const two = physics.overlapUpright("move", 0.75, 20.45, 0.42, 0.1, 1.83);
assert.deepEqual(two.map(h => h.record), [seamB, seamA]);
assert.ok(Math.abs(two[0].depth - 0.27) < 1e-9 && Math.abs(two[1].depth - 0.17) < 1e-9, JSON.stringify(two.map(h => h.depth)));
// A record whose top is exactly the band's foot counts (as the cell loop), though Jolt's bounds are floats.
assert.equal(physics.overlapUpright("move", -10, -20, 0.42, 0.1, 1.83)[0]?.record, kerb);
// A record switched off is gone at once, before the world settles.
wall.disabled = true;
assert.equal(physics.overlapUpright("move", 0.4, 1, 0.42, 0.1, 1.83).length, 0);
wall.disabled = false;
// world.moving is read live: a record pushed in at run time blocks after settle(), and leaves when spliced out.
const prop = { kind: "furniture", x: 5, z: -5, w: 2, d: 2, angle: 0, minY: 0, maxY: 1, kinematic: true };
world.moving.push(prop);
physics.settle();
assert.equal(physics.overlapUpright("move", 5.5, -5, 0.42, 0.1, 1.83)[0]?.record, prop);
world.moving.splice(world.moving.indexOf(prop), 1);
physics.settle();
assert.equal(physics.overlapUpright("move", 5.5, -5, 0.42, 0.1, 1.83).length, 0);
// While a ball flies settle() leaves moving bodies to the next step: a moving
// record is met where it is now all the same, and blocks() is read now.
const door = { kind: "door", x: 5, z: 5, w: 2, d: 0.2, angle: 0, minY: 0, maxY: 2.2, kinematic: true };
world.moving.push(door);
physics.settle();
const ball = physics.addBall({ position: { x: -20, y: 6, z: -20 }, velocity: { x: 0, y: 0, z: 0 } });
door.x = 8;
physics.settle();
assert.equal(physics.overlapUpright("move", 5, 5.3, 0.42, 0.1, 1.83).length, 0, "not where its body was");
assert.equal(physics.overlapUpright("move", 8, 5.3, 0.42, 0.1, 1.83)[0]?.record, door, "where it is now");
door.trigger = true;
assert.equal(physics.overlapUpright("move", 8, 5.3, 0.42, 0.1, 1.83).length, 0, "blocks() read now");
assert.equal(physics.overlapUpright("move", 0.4, 1, 0.42, 0.1, 1.83)[0]?.record, wall, "fixed records still from the broad phase");
door.trigger = false;
assert.equal(physics.overlapUpright("move:static", 8, 5.3, 0.42, 0.1, 1.83).length, 0, ":static asks no moving record");
assert.equal(physics.overlapUpright("move:moving", 8, 5.3, 0.42, 0.1, 1.83)[0]?.record, door);
// The last ball leaving does the settle that waited: the body is where the record is.
physics.remove(ball);
assert.equal(physics.rayAll("move:moving", { x: 8, y: 1, z: 3 }, { x: 8, y: 1, z: 7 })[0]?.record, door, "body settled at x 8");
physics.dispose();
console.log("ok");
