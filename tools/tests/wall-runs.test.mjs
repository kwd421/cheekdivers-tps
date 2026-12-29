import assert from "node:assert/strict";
import { test } from "node:test";
import { Field } from "../../dist/js/content/maps/mapgen/field-kit.js";
import { wallRun } from "../../dist/js/content/maps/mapgen/field-pieces.js";
import { SightQuery } from "../../dist/js/rules/game/sight.js";
import { WorldQueryRules } from "../../dist/js/rules/game/world-query-rules.js";
import { wallKit, wallRuns, wallStretch } from "../../dist/js/rules/world/wall-runs.js";

const row = (id, points) => ({ id, model: "compoundWall", step: 3.1, points: points.map(([x, z]) => ({ x, z })) });

test("wall rows share corners and collapse collinear points and duplicate edges", () => {
  const runs = wallRuns([
    row("straight", [[0, 0], [4, 0], [4, 0], [8, 0]]),
    row("corner", [[8, 5], [8, 0], [12, 0]]),
    row("duplicate", [[8, 0], [4, 0]]),
    row("apart", [[14, 0], [20, 0]]),
  ]);
  assert.equal(runs.length, 2);
  const [joined, apart] = runs;
  assert.deepEqual([...joined.ids].sort(), ["corner", "duplicate", "straight"]);
  assert.deepEqual(joined.joints.map(({ x, z }) => [x, z]), [[0, 0], [8, 0], [8, 5], [12, 0]]);
  assert.equal(joined.stretches.length, 3);
  assert.equal(apart.stretches.length, 1);
  assert.equal(wallRuns([row("loop", [[0, 0], [4, 0], [4, 4], [0, 0]])])[0].stretches.length, 3);
});

test("procedural wall openings survive field checks, collision, sight and projectile queries", () => {
  const field = new Field({ width: 40, depth: 40 });
  wallRun(field, [-10, 0], [10, 0], [{ at: 11, width: 4 }, { at: 8, width: 4 }]);
  const world = new WorldQueryRules({ width: 40, depth: 40, height: () => 0 });
  const sight = new SightQuery(world);
  const boxes = field.solids();
  assert.equal(boxes.length, 2);
  for (const box of boxes) world.addCollider({ ...box, kind: "wall" });
  for (const [x, open] of [[-5, false], [-4.01, false], [0, true], [2.99, true], [3.01, false], [6.1, false]]) {
    const a = { x, y: 1.5, z: -1 }, b = { x, y: 1.5, z: 1 };
    assert.equal(world.canStand(x, 0, 0.001), open, String(x));
    assert.equal(sight.clear(a, b), open, String(x));
    assert.equal(!sight.traceSolid(a, b), open, String(x));
  }
  assert.equal(field.taken(-5, 2), false);
  const kit = wallKit("compoundWall");
  const [short] = wallRuns([row("short", [[0, 0], [0.2, 0]])]);
  const stretch = wallStretch(short.stretches[0], kit);
  assert.equal(stretch.box.w, 0.2);
  assert.ok(stretch.to > stretch.from);
});
