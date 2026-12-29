import { patrolRegion } from "../../dist/js/rules/ai/spawn-placement.js";
import { SHOULDER_GAME } from "../../dist/js/content/games/shoulder.js";
import { rulesOf } from "../../dist/js/content/games/rules-of.js";
import { shapeOverlaps } from "../../dist/js/engine/areas.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { hd2FieldDocument } from "../../dist/js/content/maps/mapgen/hd2-field.js";
import { WorldQueryRules } from "../../dist/js/rules/game/world-query-rules.js";
import { createField } from "../../dist/js/view/world/map-field.js";

test("the generated landforms enclose the spawn before the engine movement bounds", () => {
  for (const seed of [9, 77, 110011615, 189747213, 642612278]) {
    // Use the field's live height and water recipes without scenery. The
    // hills and water must close the field even without any tree or rock.
    const doc = hd2FieldDocument(seed,{job:"relay"});
    const map = createField(doc, { only: new Set(doc.entities.filter(e=>e.kind==="bridge").map(e=>e.id)) });
    const world = new WorldQueryRules(map);
    const { width, depth, spawn } = map, halfW = width / 2, halfD = depth / 2;
    const step = 2, cols = width / step, rows = depth / step;
    const seen = new Uint8Array(cols * rows), queue = [];
    const snap = n => Math.round(n / step) * step;
    const cell = (x, z) => ((snap(z) + halfD) * cols + snap(x) + halfW) / step;
    let meetsOuterWater = false;
    const visit = (x, z) => {
      const at = cell(x, z);
      if (seen[at]) return;
      seen[at] = 1;
      if (world.canStand(x, z, 0.414)) {
        if (Math.abs(x) >= halfW - step || Math.abs(z) >= halfD - step)
          assert.fail("reachable map edge at " + [seed,x,z]);
        seen[at] = 2;
        queue.push([x, z]);
      } else if (Math.hypot(x, z) > 65 && map.waterAt(x, z)) {
        meetsOuterWater = true;
      }
    };
    visit(snap(spawn.x), snap(spawn.z));
    assert.ok(queue.length, `seed ${seed}: spawn must be standable`);
    for (const [x, z] of queue) {
      for (let dz = -step; dz <= step; dz += step) for (let dx = -step; dx <= step; dx += step)
        visit(x + dx, z + dz);
    }
    assert.ok(meetsOuterWater, `seed ${seed}: no reachable shore`);
    // The visible coast continues outside the 270 m desertion boundary. Patrols
    // only use cells in the mission area, never the out-of-bounds strip.
    const waves = rulesOf(map).patrolWaves, allowed = patrolRegion(waves);
    const ground = { shape: "polygon", points: waves.ground };
    let legal = 0;
    for (const [x,z] of queue) {
      if (!allowed({x,z})) continue;
      assert.ok(shapeOverlaps(ground,{x,z}));
      assert.ok(Math.hypot(x,z) <= doc.missionArea.radius + 1);
      legal++;
    }
    assert.ok(legal > queue.length * .75, "map " + seed + " has too little patrol ground");
    // Cliffs intentionally leave islands of dry rock outside the reachable floor.
    // Check actual approaches including both work sites and each detachment.
    for (const p of [doc.mission.objective,doc.mission.second.objective,...doc.patrolWaves.posts]) {
      assert.ok(queue.some(([x,z])=>Math.hypot(p.x-x,p.z-z)<6), 'unreachable site for seed ' + seed);
    }
    for (const exit of map.exits) {
      assert.equal(seen[cell(exit.x, exit.z)], 2, `seed ${seed}: exit is unreachable`);
      const radius = SHOULDER_GAME.rules.extraction.size / 2;
      for (const dx of [-radius, radius]) for (const dz of [-radius, radius])
        assert.ok(!map.waterAt(exit.x + dx, exit.z + dz), `seed ${seed}: flooded exit corner`);
    }
  }
});
