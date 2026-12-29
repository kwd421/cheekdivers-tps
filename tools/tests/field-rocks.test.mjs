import assert from "node:assert/strict";
import test from "node:test";
import { Raycaster, Vector3 } from "three";
import { Field } from "../../dist/js/content/maps/mapgen/field-kit.js";
import { WORLD_RECIPES } from "../../dist/js/content/maps/world-recipes.js";
import { HULLS } from "../../dist/js/content/world/collider-hulls.js";
import { intersectVolumeSegmentT } from "../../dist/js/engine/lib/geometry/volume-query.js";
import { loadPhysics, PhysicsWorld } from "../../dist/js/engine/physics.js";
import { RAY_QUERIES } from "../../dist/js/rules/game/raid-physics.js";
import { WorldQueryRules } from "../../dist/js/rules/game/world-query-rules.js";
import { serializeWorld } from "../../dist/js/rules/simulation/world-data.js";
import { loadWorld } from "../../dist/js/rules/simulation/world-load.js";
import { createField } from "../../dist/js/view/world/map-field.js";

test("shots and walkers clear the edges of rotated field rocks in the scene, sight mirror and physics worker", async t => {
  const site = new Field({ id: "ridge", name: "ridge", width: 80, depth: 80, look: { spawn: { x: 0, z: 0 } } });
  site.add("block", -9, 2, { y: -.6, rotation: 1.94, look: "cliff", formation: "spire", w: 6.08, d: 5, height: 5.04 });
  site.add("block", 8, 1, { w: 5, d: 5, height: 3, look: "stones", parts: [[8, 1, 1.8, 3, .71, true, -.25]] });
  site.add("block", 16, 0, { w: 6, d: 6, height: 5, look: "woods", parts: [[16, 0, .85, 2.03], [20, 0, 1.2, .18, true]] });
  const map = createField(site.document(), { only: new Set(site.entities.map(v => v.id)) });
  map.root.updateMatrixWorld(true);
  const view = new WorldQueryRules(map);
  for (const record of map.colliders) view.addCollider(record);
  const sim = loadWorld(serializeWorld(view, map), WORLD_RECIPES);
  await loadPhysics();
  const physics = sim.physics = new PhysicsWorld({ records: sim.records, moving: [], hulls: HULLS, map }, { queries: RAY_QUERIES });
  t.after(() => physics.dispose());
  const [ridge, stone, pine, oak] = view.records;
  for (const b of [ridge, stone]) {
    const { x, z, w, d, angle, maxY } = b, s = Math.sin(angle), c = Math.cos(angle);
    let clear = 0, blocked = 0;
    for (const side of [-.38, -.2, 0, .2, .38]) for (let y = .51; y < maxY; y += .23) {
      const point = k => new Vector3(x + k*c*w + side*d*s, y, z - k*w*s + side*d*c);
      const from = point(-1), to = point(1);
      const ray = new Raycaster(from, to.clone().sub(from).normalize(), 0, 2*w);
      const visible = ray.intersectObject(map.root)[0]?.distance;
      const mark = intersectVolumeSegmentT(b, from, to, 0), hit = physics.ray("bullet", from, to);
      if (visible === undefined) {
        assert.equal(mark, null); assert.equal(hit, null); clear++;
      } else {
        assert.ok(mark != null && Math.abs(2*w*mark - visible) < .002);
        assert.ok(hit && Math.abs(2*w*hit.t - visible) < .002); blocked++;
      }
    }
    assert.ok(clear && blocked);
    // These corners are inside the placement box but clear of stone.
    // Check spawn and swept movement on the unthreaded and transferred records.
    const floor = (a, b) => ({ x: x + a*w*c + b*d*s, z: z - a*w*s + b*d*c });
    const from = floor(.75, .75), corner = floor(.48, .48), side = floor(.75, 0);
    let stop;
    for (const world of [view, sim]) {
      assert.ok(!world.canStand(x, z), "do not spawn within the solid");
      assert.ok(world.canStand(corner.x, corner.z));
      const reached = world.resolveMove(from, corner.x - from.x, corner.z - from.z);
      assert.ok(Math.hypot(reached.x - corner.x, reached.z - corner.z) < 1e-6);
      const end = world.resolveMove(side, x - side.x, z - side.z);
      assert.ok(Math.hypot(end.x - x, end.z - z) > 1 && world.canStand(end.x, end.z, .41));
      if (stop) assert.deepEqual(end, stop);
      stop = end;
      if (b === ridge) {
        const notch = k => { const p = floor(.49, k); return world.canStand(p.x, p.z); };
        assert.ok(!notch(0) && notch(.12) && !notch(.2), "preserve the notch between two blocks");
      }
    }
  }
  assert.ok(pine.w < oak.w);
  for (const tree of [pine, oak]) {
    const r = tree.w / 2 + .32;
    assert.ok(sim.canStand(tree.x + .75*r, tree.z + .75*r, .32));
    assert.ok(!sim.canStand(tree.x + .65*r, tree.z + .65*r, .32));
  }
});
