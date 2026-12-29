import { gatesOf } from "../../dist/js/content/maps/mapgen/hd2/sites10.js";
import test from "node:test";
import assert from "node:assert/strict";
import { rulesOf } from "../../dist/js/content/games/rules-of.js";
import { hd2FieldDocument, hd2Map } from "../../dist/js/content/maps/mapgen/hd2-field.js";
import { OUTPOST_VARIANTS, TEMPLATES, rotateRows } from "../../dist/js/content/maps/mapgen/hd2/stamps.js";
import { fieldFromDocument, walkGrid } from "../../dist/js/content/maps/mapgen/field-kit.js";
import { clear } from "../../dist/js/content/maps/mapgen/field-checks.js";
import { patrolRegion } from "../../dist/js/rules/ai/spawn-placement.js";

test("post markers have no structures, footprint or gates, and stamps add no rocks", () => {
  assert.ok(!OUTPOST_VARIANTS.includes("outpost_fort"));
  for (const [name, stamp] of Object.entries(TEMPLATES)) {
    if (stamp.kind === "outpost" && !stamp.keep) {
      assert.equal(stamp.rows, undefined, name);
      assert.equal(stamp.floor, undefined, name);
      assert.equal(stamp.flat, 0, name);
    } else assert.doesNotMatch(stamp.rows.join(""), /[nr]/, name);
  }
  const map = hd2Map(3, { planet: "temperate", difficulty: 5, preview: false });
  assert.equal(map.stamps.filter(s => s.type === "outpost_fort").length, 1);
  const small = map.stamps.filter(s => OUTPOST_VARIANTS.includes(s.type));
  assert.equal(new Set(small.map(s => s.type)).size, small.length);
  for (const site of map.stamps.filter(s => s.role === "outpost")) {
    assert.deepEqual(site.gates, []);
    assert.equal(map.stampId.includes(site.id), false);
  }
  const doc = hd2FieldDocument(3);
  assert.equal(doc.generator.seed, map.seed);
  const rocks = doc.entities.filter(e => e.look === "stones").flatMap(e => e.parts.filter(p => p[5]));
  assert.equal(rocks.length, map.props.filter(p => p.alive && p.kind === "rock" && p.blocker).length);
});

for (const [planet, difficulty] of [["temperate", 5], ["desert", 1], ["frozen", 10]]) {
  test(planet + ": only site guards start on the map and their beats fit the finished floor", () => {
    const doc = hd2FieldDocument(3, { planet, difficulty });
    const field = fieldFromDocument(doc), grid = walkGrid(field), reached = patrolRegion(rulesOf(doc).patrolWaves);
    const actors = field.of("enemySpawn"), posts = field.of("landmark");
    assert.ok(actors.length && actors.every(e => e.patrolArea));
    assert.ok(posts.every(p => p.siteKind !== "nest"));
    assert.deepEqual(doc.patrolWaves.posts, posts.map(({ x, z }) => ({ x, z })));
    for (const e of actors) {
      for (const [i, a] of e.patrol.entries()) {
        const b = e.patrol[(i + 1) % e.patrol.length], dx = b.x - a.x, dz = b.z - a.z;
        const n = Math.ceil(Math.hypot(dx, dz) * 4);
        assert.ok(n > 0);
        for (let k = 0; k <= n; k++) {
          const x = a.x + dx * k / n, z = a.z + dz * k / n;
          assert.ok(clear(grid, x, z) && reached({ x, z }), e.id);
          assert.ok(Math.hypot(x - doc.spawn.x, z - doc.spawn.z) > 36);
        }
      }
    }
  });
}

test("the fort and relay gate markings track the actual openings after rotation and reflection", () => {
  for (const [type, count] of [["objective", 3], ["objective_yard", 3], ["objective_shelf", 2],
    ["extract", 3], ["compound", 3], ["citadel", 3]]) {
    for (const mirror of [true, false]) for (let turn = 0; turn < 4; turn++) {
      const grid = rotateRows(TEMPLATES[type].rows, turn, mirror), h = grid.length, w = grid[0].length;
      const gates = gatesOf({ grid, w, h, x0: 0, y0: 0 });
      assert.equal(gates.length, count, type);
      for (const { x, y, dx, dy } of gates) {
        assert.equal(grid[Math.floor(y / 2)][Math.floor(x / 2)], "g");
        assert.ok(x + dx * 2 < 0 || x + dx * 2 >= w * 2 || y + dy * 2 < 0 || y + dy * 2 >= h * 2);
      }
      // The usable terminal always faces world +z.
      if (type.startsWith("objective")) {
        assert.equal(grid[8].slice(6, 9).join(""), "OOO");
        assert.equal(grid[9].slice(6, 9).join(""), "...");
      }
    }
  }
});

test("workshop pads share a grade and field markers retain their guard units without structures", () => {
  const doc=hd2FieldDocument(930,{job:"press",faction:"machine"});
  const f=fieldFromDocument(doc), buildings=f.of("block");
  assert.equal(doc.generator.seed,930);
  const store=doc.mission.second;
  assert.ok(store.departure.length && store.warp);
  for (const {origin:o} of [doc.mission,store]) {
    const y=f.h(o.x,o.z);
    for (const part of buildings) {
      if (part.y!=null || !["fixture","market","press"].includes(part.look) ||
          Math.hypot(part.x-o.x,part.z-o.z)>27) continue;
      assert.equal(part.breakable,undefined);
      for (const u of [-1,1]) for (const v of [-1,1])
        assert.ok(Math.abs(f.h(part.x+u*part.w/2,part.z+v*part.d/2)-y)<.03,part.look);
    }
  }
  const posts=doc.patrolWaves.posts.filter(p=>!f.of("landmark").some(l=>l.type==="objective" && l.x===p.x && l.z===p.z));
  assert.equal(posts.length,5);
  for (const place of posts) {
    assert.ok(f.of("enemySpawn").some(e=>e.patrolArea?.x===place.x && e.patrolArea.z===place.z));
    assert.ok(!buildings.some(b=>b.breakable && Math.hypot(b.x-place.x,b.z-place.z)<7));
  }
  const fort=f.of("landmark").find(e=>e.siteKind==="fort");
  assert.ok(f.h(fort.x,fort.z-32)-f.h(fort.x,fort.z+32)>3);
});
