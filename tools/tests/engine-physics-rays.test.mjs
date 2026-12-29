// node tools/tests/engine-physics-rays.test.mjs
import assert from "node:assert/strict";
import { loadPhysics, PhysicsWorld, TERRAIN } from "../../dist/js/engine/physics.js";
await loadPhysics();

const wall = { kind: "wall", x: 0, z: 0, w: 0.4, d: 6, angle: 0, minY: 0, maxY: 3 };
const tree = { kind: "tree", x: 0, z: 10, w: 0.6, d: 0.6, angle: 0, minY: 0, maxY: 4, shape: "round" };
const fence = { kind: "wire-fence", x: 0, z: -10, w: 0.1, d: 6, angle: 0, minY: 0, maxY: 2 };
const door = { kind: "door", x: 0, z: 20, w: 0.2, d: 1.2, angle: 0, minY: 0, maxY: 2.2 };
// A flat roof sheet 4 m up over x in [-2, 2], z in [28, 32] (two triangles, placed by a translation).
const roof = { owner: 7, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 4, 30, 1],
  triangles: new Float64Array([-2, 0, -2, 2, 0, -2, 2, 0, 2, -2, 0, -2, 2, 0, 2, -2, 0, 2]) };
const queries = {
  sight: r => r.kind !== "tree" && r.kind !== "wire-fence" && r.occludes !== false,
  bullet: r => r.kind !== "wire-fence",
};
const world = { map: { width: 80, depth: 80, height: (x) => (x > 30 ? 3 : 0) },
  records: [wall, tree, fence], moving: [door], roofs: [roof] };
const physics = new PhysicsWorld(world, { queries });
const at = (x, z, y = 1) => ({ x, y, z });

// The wall blocks both, at x = -0.2 of a ray from x = -5 to 5: t = 4.8 / 10.
const hit = physics.ray("sight", at(-5, 0), at(5, 0));
assert.equal(hit.record, wall);
assert.ok(Math.abs(hit.t - 0.48) < 0.01, "wall t " + hit.t);
assert.equal(physics.ray("bullet", at(-5, 0), at(5, 0)).record, wall);
// A tree is seen through and stops bullets; it is a cylinder (a ray past its box corner misses).
assert.equal(physics.ray("sight", at(-5, 10), at(5, 10)), null);
assert.equal(physics.ray("bullet", at(-5, 10), at(5, 10)).record, tree);
// The line x + (z - 10) = 0.55 cuts the 0.6 m box corner but passes 0.39 m from the trunk axis.
assert.equal(physics.ray("bullet", at(-5, 15.55), at(5, 5.55)), null, "corner of the round box is empty");
// A wire fence blocks neither.
assert.equal(physics.ray("sight", at(-5, -10), at(5, -10)), null);
assert.equal(physics.ray("bullet", at(-5, -10), at(5, -10)), null);
// Ending short of the wall: clear. maxT drops a hit beyond it.
assert.equal(physics.ray("sight", at(-5, 0), at(-1, 0)), null);
assert.equal(physics.ray("sight", at(-5, 0), at(5, 0), null, 0.4), null);
// Terrain: the 3 m step at x = 30 stops a ray at 1 m.
assert.equal(physics.ray("sight", at(25, 0), at(35, 0)).record, TERRAIN);
// Roof: from above and from below (both faces); beside it, nothing.
assert.equal(physics.ray("sight", at(0, 30, 6), at(0, 30, 2)).record.owner, 7);
assert.equal(physics.ray("bullet", at(0, 30, 2), at(0, 30, 6)).record.kind, "roof");
assert.equal(physics.ray("sight", at(5, 30, 6), at(5, 30, 2)), null);
// All hits, nearest first: tree then wall along z.
const hits = physics.rayAll("bullet", at(0, 15), at(0, -5));
assert.deepEqual(hits.map(h => h.record), [tree, wall]);
assert.ok(hits[0].t < hits[1].t);
// The door follows its record; disabled records leave the queries.
assert.equal(physics.ray("sight", at(-3, 20), at(3, 20)).record, door);
// ":static" leaves the moving records out, ":moving" meets only them.
assert.equal(physics.ray("sight:static", at(-3, 20), at(3, 20)), null);
assert.equal(physics.ray("sight:moving", at(-3, 20), at(3, 20)).record, door);
assert.equal(physics.ray("sight:moving", at(-5, 0), at(5, 0)), null, "the wall is not moving");
assert.equal(physics.ray("sight:static", at(25, 0), at(35, 0)).record, TERRAIN);
// advance() without a ball in the world puts the door where its record is, no solver step.
door.x = 3; physics.advance();
assert.equal(physics.ray("sight", at(-3, 20), at(1, 20)), null, "door moved to x = 3");
assert.equal(physics.ray("sight", at(1, 20), at(5, 20)).record, door);
// settle() between steps: a moving record's fields set its query layers now
// (a boarded vehicle stops blocking sight, the eye inside it included).
door.occludes = false; physics.settle();
assert.equal(physics.ray("sight", at(1, 20), at(5, 20)), null, "door no longer blocks sight");
assert.equal(physics.ray("sight", at(3, 20), at(3, 25)), null, "from inside it either");
assert.equal(physics.ray("bullet", at(1, 20), at(5, 20)).record, door, "still stops bullets");
delete door.occludes; door.x = 4; physics.settle();
assert.equal(physics.ray("sight", at(1, 20), at(5, 20)).record, door, "blocks again, moved without a step");
assert.ok(Math.abs(physics.ray("sight", at(1, 20), at(5, 20)).t - 0.725) < 0.01);
// A collider added after the build joins the queries.
const late = { kind: "wall", x: -20, z: 0, w: 0.4, d: 4, angle: 0, minY: 0, maxY: 3 };
physics.addRecord(late);
assert.equal(physics.ray("bullet", at(-25, 0), at(-15, 0)).record, late);
door.x = 10; physics.simulate();
assert.equal(physics.ray("sight", at(-3, 20), at(3, 20)), null, "door moved away");
wall.disabled = true; physics.simulate();
assert.equal(physics.ray("sight", at(-5, 0), at(5, 0)), null, "disabled wall");
assert.throws(() => physics.ray("smell", at(0, 0), at(1, 0)), /unknown ray query/);

// Balls still bounce off every record, whatever the queries say (the fence too).
const ball = physics.addBall({ position: { x: -3, y: 1, z: -10 }, velocity: { x: 20, y: 0, z: 0 } });
let maxX = -Infinity;
for (let i = 0; i < 60; i++) { physics.simulate(); maxX = Math.max(maxX, physics.position(ball).x); }
assert.ok(maxX < 0, "fence stops the ball: " + maxX);
physics.dispose();

// No queries: the old two-kind world (no ray kinds).
const plain = new PhysicsWorld({ map: { width: 10, depth: 10, height: () => 0 }, records: [wall], moving: [] });
assert.throws(() => plain.ray("sight", at(-5, 0), at(5, 0)), /unknown ray query/);
plain.dispose();
console.log("engine-physics-rays ok");
