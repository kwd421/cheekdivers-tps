import { bridgeRailings } from "../../dist/js/content/maps/bridge-rules.js";
import { createField } from "../../dist/js/view/world/map-field.js";
import { WorldQueryRules } from "../../dist/js/rules/game/world-query-rules.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createFieldData, fieldWaterLevel, fieldHeight, fieldWater } from "../../dist/js/content/maps/map-field-rules.js";
import { WORLD_RECIPES } from "../../dist/js/content/maps/world-recipes.js";
import { decodeValue, encodeValue } from "../../dist/js/engine/world/recipes.js";
import { hd2FieldDocument } from "../../dist/js/content/maps/mapgen/hd2-field.js";

test("a ford follows the sloping channel for contact but keeps the shallow crossing rules", () => {
  const water = fieldWater([
    { p: [[-12, 0, 1], [12, 0, 7]], w: 8, deep: 1.3 },
    { p: [[-7, -8, 4], [7, 8, 4]], w: 5, shallow: true },
    { p: [[20, -8, 2], [20, 8, 2]], w: 5, shallow: true },
    { p: [[30, -8], [30, 8]], w: 5, shallow: true },
  ]);
  const blobs = [], copy = decodeValue(encodeValue(water, blobs), blobs, WORLD_RECIPES);
  for (const w of [water, copy]) {
    assert.deepEqual(w.crossings, [false, true, false, false]);
    assert.equal(w.shallowAt(2, 2), true);
    assert.equal(w.deepAt(2, 2), false);
    assert.equal(w.deepLevelAt(2, 2), undefined);
    assert.equal(w.surfaceAt(2, 2), 4.5);
    assert.equal(w.surfaceAt(-2, -2), 3.5);
    assert.equal(w.surfaceAt(-7, -8), undefined, "the ford path continues onto dry land");
    assert.equal(w.surfaceAt(20, 0), 2, "an independent shallow stream still has water");
    assert.equal(w.surfaceAt(30, 0), fieldWaterLevel(3));
    assert.equal(w.surfaceAt(9, 9), undefined);
    assert.equal(w.deepAt(-10, 0), true);
    assert.ok(w.slowZones.length > 0);
  }
});

test("both outlets reach their seed beds and inspection steps without crossing a defensive wall", () => {
  // The beds and end plates are ground dressing, not solids. A walkable
  // crank does not prove a full downstream run in a mirrored stronghold.
  for (const [seed, job] of [[79,"relay"],[79,"mill"],[46,"relay"],[120,"mill"]]) {
    const doc = hd2FieldDocument(seed, {job});
    const {x,z} = (job==="mill" ? doc.mission : doc.mission.second).origin;
    for (const a of [-1, 1]) for (const obstacle of doc.entities) {
      // Tree and stone collections span 40 m cells, not continuous walls.
      if (obstacle.kind!=="block" || obstacle.look==="fixture" || obstacle.parts) continue;
      const {w,d,rotation=0}=obstacle;
      const along=Math.abs(Math.sin(rotation))>.5;
      for (const [dx,z0,z1,r] of [[9,4.8,9.85,.73],[9,7.25,10.35,2.085],[10.45,5.1,6.46,.68]]) {
        const side=Math.abs(obstacle.x-x-a*dx)-r-(along?d:w)/2;
        const end=Math.abs(obstacle.z-z-(z0+z1)/2)-(z1-z0)/2-(along?w:d)/2;
        assert.ok(Math.max(side,end)>=0,`${seed} ${job} ${a} ${obstacle.look} at ${obstacle.x},${obstacle.z}`);
      }
    }
  }
});

test("field movement blocks only deep water above the drawn ground, including after world transfer", () => {
  const width = 20, depth = 20, resolution = 2, outskirts = 4;
  const doc = { width, depth, terrain: { resolution, outskirts }, spawn: { x: 0, z: 8 } };
  const water = fieldWater([
    { p: [[-8, 0], [8, 0]], w: 8 },
    { p: [[4, -8], [4, 8]], w: 2, shallow: true },
  ]);
  const heights = { step: 1, values: Array.from({ length: 441 }, (_, i) => i % 21 <= 4 ? 2 : 0) };
  // A spike between rendered vertices is above the water only in the height grid.
  heights.values[11 * 21 + 9] = 2;
  const h = fieldHeight(heights, width, depth, water.bed, outskirts);
  const { waterAt, walkable } = createFieldData(doc, h, water, {});
  const blobs = [], copy = decodeValue(encodeValue({ waterAt, walkable }, blobs), blobs, WORLD_RECIPES);

  assert.equal(water.deepAt(-6, 0), true);
  assert.ok(h(-6, 0) > fieldWaterLevel(0));
  assert.ok(h(-1, 1) > fieldWaterLevel(0));
  assert.ok(h(-2, 0) < fieldWaterLevel(0));
  assert.ok(h(4, 0) < fieldWaterLevel(1));
  for (const [x, z, wet] of [[-6, 0, false], [-1, 1, true], [-2, 0, true], [4, 0, false], [-2, 6, false]]) {
    for (const field of [{ waterAt, walkable }, copy]) {
      assert.equal(field.waterAt(x, z), wet);
      assert.equal(field.walkable(x, z), !wet);
    }
  }
});

test("the raised span crosses deep water with a connected deck and dry approaches at both ends", () => {
  const doc = hd2FieldDocument(79, { job: "mill" });
  const span = doc.entities.find(e => e.kind === "bridge");
  assert.ok(span?.length > 15);
  const map = createField(doc, { only: new Set([span.id]) });
  const world = new WorldQueryRules(map), { x,z, rotation, length } = span;
  assert.equal(map.waterAt(x, z), true);
  assert.equal(map.decks.length, 1);
  const deck = map.surfaces.find(s => s.kind === "bridge");
  assert.ok(deck.y > map.height(x,z) + 1);
  for (let t=-length/2-3; t<=length/2+3; t+=.5) {
    const u=x+Math.cos(rotation)*t, v=z-Math.sin(rotation)*t;
    if (Math.abs(t)>=length/2) assert.equal(map.waterAt(u,v),false);
    assert.ok(world.canStand(u,v,.414), "bridge at " + t);
  }
});

test("indexed bends keep the same water, including cell edges, wider margins and an overlapping ford", () => {
  const p = Array.from({ length: 121 }, (_, i) => [i - 60, 28 * Math.sin(i / 8), 3]);
  const channel = { p, w: 7, deep: 1 };
  const ford = { p: [[-2, -40], [-2, 40]], w: 5, shallow: true };
  const pieces = p.slice(1).map((end, i) => ({ ...channel, p: [p[i], end] }));
  const whole = fieldWater([channel, ford]), separate = fieldWater([...pieces, ford]);
  for (let x = -72; x <= 72; x += 2) for (let z = -48; z <= 48; z += 2) {
    for (const margin of [0, .43, 1.5, 6]) assert.equal(whole.deepAt(x, z, margin), separate.deepAt(x, z, margin));
    assert.equal(whole.deepLevelAt(x, z), separate.deepLevelAt(x, z));
  }
});

test("rail clearance follows the deck in both directions without a high invisible end", () => {
  for (const rise of [0, 2.97, -1.65]) {
    const yaw=.73, c=Math.cos(yaw), s=Math.sin(yaw), length=26;
    const rails=bridgeRailings(7, -13, 4, length, yaw, rise);
    if (!rise) assert.equal(rails.length,2);
    for (const rail of rails) {
      const dx=rail.x-7, dz=rail.z+13;
      assert.ok(Math.abs(Math.abs(dx*s+dz*c)-2.4)<1e-6);
      for (const edge of [-1, 1]) {
        const u=dx*c-dz*s+edge*rail.w/2;
        const top=4+rise*u/length+1.04;
        assert.ok(Math.abs(rail.minY+rail.height-top)<.06001);
      }
    }
  }
});
