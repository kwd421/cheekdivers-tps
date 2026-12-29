import assert from "node:assert/strict";
import * as THREE from "three";
import { WorldQuery } from "../../dist/js/view/game/world-query.js";
import { FlatSpace } from "../../dist/js/tools/simulation/flat-space.js";
import { CharacterMotion } from "../../dist/js/rules/simulation/character-motion.js";
import { circleContact, localPoint } from "../../dist/js/engine/lib/geometry/rotated-rect.js";
import { actorMovementSpace } from "../../dist/js/rules/game/world-query-rules.js";
import { Navigation } from "../../dist/js/engine/game/navigation.js";

const radius = 0.46, height = 1.91;
const adapters = [
  { name: "FlatSpace", floorY: 0, make: colliders =>
    new FlatSpace({ width: 80, depth: 80, colliders }) },
  { name: "WorldQuery", floorY: 0.045, make: colliders =>
    new WorldQuery({ root: new THREE.Group(), width: 80, depth: 80,
      height: () => 0, colliders }) },
];
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, `${a} != ${b}`);
const wall = overrides => ({ x: 0, z: 0, w: 0.4, d: 12,
  angle: 0, minY: 0, maxY: 4, ...overrides });
const cases = [
  ["empty floor and immutable input", ({ make, floorY }) => {
    const space = make([]), p = Object.freeze({ x: -3, y: 9, z: -2 });
    const next = space.resolveMove(p, 1, 0.5, radius, height);
    assert.notStrictEqual(next, p);
    assert.deepEqual(p, { x: -3, y: 9, z: -2 });
    near(next.x, -2); near(next.z, -1.5); near(next.y, floorY);
  }],
  ["wall front", ({ make }) => {
    const r = wall(), next = make([r]).resolveMove({ x: -2, y: 0, z: 0 }, 3, 0, radius, height);
    assert.ok(next.x <= -r.w / 2 - radius + 0.01);
    assert.equal(circleContact(r, next.x, next.z, radius - 0.01), null);
  }],
  ["rotated wall slide", ({ make }) => {
    const r = wall({ angle: Math.PI / 6 }), a = r.angle;
    const start = { x: -2 * Math.cos(a), y: 0, z: 2 * Math.sin(a) };
    const next = make([r]).resolveMove(start,
      3 * Math.cos(a) + Math.sin(a), -3 * Math.sin(a) + Math.cos(a), radius, height);
    const local = localPoint(r, next.x, next.z);
    assert.ok(local.x <= -r.w / 2 - radius + 0.01);
    assert.ok(local.z > 0.5, "wall tangent component survives");
  }],
  ["disabled and height boundaries", ({ make, floorY }) => {
    for (const [record, blocked] of [
      [wall({ disabled: true }), false],
      [wall({ maxY: floorY + 0.09 }), false],
      [wall({ maxY: floorY + 0.1 }), true],
      [wall({ minY: floorY + height - 0.07 }), false],
      [wall({ minY: floorY + height - 0.08 }), true],
    ]) {
      const next = make([record]).resolveMove({ x: -2, y: floorY, z: 0 }, 3, 0, radius, height);
      if (blocked) assert.ok(next.x <= -0.2 - radius + 0.01);
      else near(next.x, 1);
    }
  }],
  ["spawn samples and fallback", ({ make, floorY }) => {
    const empty = make([]).findStandable(2, 3, radius);
    assert.deepEqual(empty, { x: 2, y: floorY, z: 3 });
    const r = wall(), space = make([r]), found = space.findStandable(0, 0, radius);
    assert.equal(found.y, floorY);
    assert.ok(space.canStand(found.x, found.z, radius));
    assert.equal(circleContact(r, found.x, found.z, radius), null);
    const blocked = make([wall({ w: 60, d: 60 })]);
    assert.deepEqual(blocked.findStandable(0, 0, radius), { x: 0, y: floorY, z: 0 });
  }],
  ["repeated motion stays in a four-wall room", ({ make, floorY }) => {
    const walls = [wall({ x: -3 }), wall({ x: 3 }),
      wall({ z: -3, w: 6, d: 0.4 }), wall({ z: 3, w: 6, d: 0.4 })];
    const space = make(walls), motion = new CharacterMotion(0, floorY, 0);
    for (const [x, z] of [[1, 0.7], [-1, 1], [-1, -0.5], [1, -1]])
      for (let i = 0; i < 100; i++) {
        motion.walk(x, z, 0.1, space, radius, height);
        const p = motion.position;
        assert.ok(Math.abs(p.x) <= 2.8 - radius + 0.01);
        assert.ok(Math.abs(p.z) <= 2.8 - radius + 0.01);
        assert.equal(p.y, floorY);
      }
  }],
];
for (const adapter of adapters) {
  for (const [name, run] of cases) {
    run(adapter);
    console.log(`${adapter.name}: ${name} ok`);
  }
}

// The flight plane uses the same collision and path clearance at its altitude.
{
  const world = adapters[1].make([wall({ maxY: 1 }), wall({ x: 2 })]);
  assert.equal(actorMovementSpace(world, { mode: "ground" }, -2, 0), world);
  const flight = actorMovementSpace(world, { mode: "flying", clearance: 2 }, -2, 0);
  const start = flight.findStandable(-2, 0, radius);
  const nav = new Navigation(flight);
  assert.equal(nav.segment(start, { x: 1, z: 0 }), true);
  assert.equal(nav.segment(start, { x: 3, z: 0 }), false);
  const next = flight.resolveMove(start, 5, 0, radius, height);
  near(start.y, 2.045); near(next.y, start.y);
  assert.ok(next.x > 1 && next.x <= 2 - 0.2 - radius);
}

// ShotSpace contract on the same example adapter (no rendering dependency).
{
  const wall = { kind: "wall", x: 0, z: 0, w: 1, d: 4, minY: 0, maxY: 3 };
  const space = new FlatSpace({ width: 20, depth: 20, colliders: [wall] });
  const from = { x: -2, y: 1, z: 0 }, to = { x: 2, y: 1, z: 0 };
  const hit = space.traceProjectile(from, to);
  assert.equal(hit.record, wall); near(hit.t, 0.375);
  assert.equal(space.traceProjectile(from, to, { dynamicOnly: true }), null);
  assert.equal(space.traceProjectile(from, to, { skip: r => r === wall }), null);
  assert.equal(space.lineClear(from, to), false);
  assert.equal(space.traceProjectile({ x: -0.5, y: 1, z: 0 }, from).t, 0);
  wall.disabled = true;
  assert.equal(space.traceProjectile(from, to), null);
  wall.disabled = false;
  for (const kind of ["fence", "wire-fence", "railing", "grating"]) {
    wall.kind = kind;
    assert.equal(space.traceProjectile(from, to), null);
  }
  wall.kind = "wall"; wall.bulletPassThrough = true;
  assert.equal(space.traceProjectile(from, to), null);
  assert.equal(space.floorAt(0, 0).y, 0);
  assert.equal(space.staticRevision(), 0);
  assert.equal(space.coverBlock(from, from, to), null);
  assert.equal(space.coverProtects(from, to), null);
  const ground = space.traceProjectile({ x: 0, y: 1.05, z: 0 }, { x: 0, y: -0.95, z: 0 });
  near(ground.t, 0.5); assert.equal(ground.record.kind, "terrain");
  console.log("FlatSpace: ShotSpace endpoints, identity, skip, pass-through, terrain, cover ok");
}
