// node tools/tests/engine-collision.test.mjs
import assert from "node:assert/strict";
import { WorldQueryRules } from "../../dist/js/rules/game/world-query-rules.js";
import { SightQuery } from "../../dist/js/rules/game/sight.js";
import { Collision, Triggers, bodyOverlaps } from "../../dist/js/engine/collision.js";
const world = new WorldQueryRules({ width: 120, depth: 120, height: () => 0 });
const sight = new SightQuery(world);
for (const z of [35.5,44.5]) world.addCollider({ x:-4, z, w:.4, d:7, minY:0, maxY:3, kind:"wall" });
const col = new Collision(world, sight);
// Rooms 01 and 02 share a 0.4 m wall along x = -4 (z 32..48) with a 2 m door at z = 40.
const ray = col.raycast({ x: -8, y: 1.2, z: 34 }, { x: 0, y: 1.2, z: 34 });
assert.ok(ray && Math.abs(ray.point.x + 4.2) < 0.1, "ray stops at wall face x=-4.2: " + JSON.stringify(ray?.point));
assert.equal(col.raycast({ x: -10, y: 1.2, z: 44 }, { x: -10, y: 1.2, z: 46 }), null, "short clear ray");
const spec = { id: "swing", w: 2, h: 2.4, d: .18 };
const door = world.registerDoorState(spec, false, { x:-4, z:40 });
door.placement = { position:[0,0,0], rotation:0, scale:[1,1,1], parent:[0,0,-1,0,0,1,0,0,1,0,0,0,-4,0,40,1] };
world.updateDoor(door, 0);
// Closed door blocks a circle sweep and a ray through the doorway; open, both pass.
const sweep = () => col.circlecast({ x: -8, y: 0, z: 40 }, { x: 0, y: 0, z: 40 }, 0.42, { minY: 0, maxY: 1.9 });
const doorRay = () => col.raycast({ x: -8, y: 1.2, z: 40 }, { x: 0, y: 1.2, z: 40 });
const blocked = sweep();
assert.ok(blocked && blocked.record.doorId === spec.id && blocked.point.x < -4, "door blocks sweep: " + JSON.stringify(blocked?.point));
assert.ok(Math.abs(blocked.normal.x + 1) < 0.01, "normal faces back toward -x");
const shut = doorRay();
assert.ok(shut && shut.record.doorId === spec.id, "closed door stops a ray: " + JSON.stringify(shut?.point));
world.interactDoor(door); for (let i = 0; i < 90; i++) world.updateDoor(door, 1 / 60);
assert.equal(sweep(), null, "open doorway is clear");
assert.equal(doorRay(), null, "open door lets the ray through");
assert.ok(col.overlapCircle(-4, 34, 0.3, 0, 2).length > 0, "standing inside the wall overlaps it");
const moved = col.moveAndSlide({ x: -8, y: 0, z: 40 }, 6, 0);
assert.ok(moved.x > -3, "moveAndSlide passes the open door: " + moved.x);
// A trigger box: walked through, swept through, only overlapped; Enter,
// Stay, Exit in order. Solid again, it blocks.
const y0 = world.floorAt(-10, 44).y, gate = { x: -10, z: 44, w: 1, d: 1, minY: y0, maxY: y0 + 2, angle: 0, kind: "test", trigger: true };
world.dynamic.push(gate);
assert.ok(world.canStand(-10, 44), "one can stand in a trigger");
assert.ok(col.moveAndSlide({ x: -11.2, y: y0, z: 44 }, 3.2, 0).x > -8.5, "and walk through it");
const sweptGate = col.circlecast({ x: -11.2, y: y0, z: 44 }, { x: -8, y: y0, z: 44 }, 0.42, { minY: y0, maxY: y0 + 1.9 }); assert.equal(sweptGate, null, JSON.stringify(sweptGate && [sweptGate.point, sweptGate.record.kind, sweptGate.record.x, sweptGate.record.z]));
assert.ok(col.overlapCircle(-10, 44, 0.3, y0, y0 + 1.9).includes(gate), "overlap still finds it");
const triggers = new Triggers(), actor = { position: { x: -12, y: y0, z: 44 } }, seen = [];
const tick = (x) => {
  actor.position.x = x;
  const { enter, stay, exit } = triggers.update(gate, [actor]);
  seen.push(enter.length ? "enter" : stay.length ? "stay" : exit.length ? "exit" : "-");
};
[-12, -10, -10, -10.2, -12, -12].forEach(tick);
assert.deepEqual(seen, ["-", "enter", "stay", "stay", "exit", "-"]);
// A box body (another record) comes in and goes out the same way.
const crate = { x: -12, z: 44, w: 0.6, d: 0.6, minY: y0, maxY: y0 + 1, angle: 0.5 };
assert.equal(bodyOverlaps(gate, crate), false);
assert.deepEqual(triggers.update(gate, [crate]).enter, []);
crate.x = -10.6;
assert.deepEqual(triggers.update(gate, [crate]).enter, [crate], "a box enters");
crate.minY = y0 + 2.5; crate.maxY = y0 + 3;
assert.deepEqual(triggers.update(gate, [crate]).exit, [crate], "above it, it is out");
gate.trigger = false;
assert.equal(world.canStand(-10, 44), false, "solid again, it blocks");
world.dynamic.splice(world.dynamic.indexOf(gate), 1);
console.log("engine-collision ok", { ray: ray.point, blocked: blocked.point, moved: moved.x });
