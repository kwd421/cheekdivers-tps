import test from "node:test";
import assert from "node:assert/strict";
import { addFarHills, addSkyline } from "../../dist/js/content/maps/mapgen/field-edge.js";
import { farHills } from "../../dist/js/view/world/geometry/far-hills.js";

test("far hills stand past the field's corners, one sheet facing up", () => {
  const field = { seed: 7, width: 600, depth: 600, heights: Float32Array.from([-20, 3, 10]), terrain: {} };
  addFarHills(field);
  const spec = field.terrain.farHills;
  assert.equal(spec.base, -21);
  assert.ok(spec.inner >= Math.hypot(300, 300));
  assert.ok(spec.rings.every(([r]) => r > spec.inner + 40));
  const parent = { children: [], add(o) { this.children.push(o); } };
  const hills = farHills(parent, spec, "#647651");
  const p = hills.geometry.attributes.position, n = hills.geometry.attributes.normal;
  assert.ok(p.count / 3 < 12000, `${p.count / 3} triangles`);
  let up = 0;
  for (let i = 0; i < n.count; i++) if (n.getY(i) > 0) up++;
  assert.ok(up / n.count > 0.95);
  assert.equal(hills.castShadow, false);
});

test("the offshore channels and islands stay in one lighter sheet beyond the playable grid", () => {
  const field = { seed: 116, width: 600, depth: 600, heights: [-40, 0, 23], terrain: {} };
  addFarHills(field);
  const spec = { ...field.terrain.farHills, rock: "#8db4c2" };
  const parent = { children: [], add(o) { this.children.push(o); } };
  const hills = farHills(parent, spec, "#647651", -7);
  const { position, normal } = hills.geometry.attributes;
  let channel = 0, island = 0, extent = 0;
  for (let i = 0; i < position.count; i++) {
    const r = Math.hypot(position.getX(i), position.getZ(i));
    assert.ok(r > field.width / 2);
    if (r < spec.inner) position.getY(i) < -7 ? channel++ : island++;
    extent = Math.max(extent, r);
  }
  assert.ok(extent > 900 && channel > 0 && island > 0);
  assert.equal(parent.children.length, 1);
  assert.ok(normal.array.every(Number.isFinite));
  assert.ok(hills.geometry.index.count / 3 < 38400);
  hills.geometry.dispose();
  hills.material.dispose();
});

test("the skyline shares one hill draw, stays beyond the map, and survives a data round trip", () => {
  function make(seed) {
    const field = { seed, width: 600, depth: 600, heights: [-40, 0, 23], terrain: {} };
    addFarHills(field);
    const spec = field.terrain.farHills;
    spec.rock = "#8db4c2";
    addSkyline(field, { x: -163, z: -166 }, { x: -169, z: 138 });
    assert.deepEqual(new Set(spec.skyline.map(b => b.kind)), new Set(["cooler", "stack", "tower"]));
    for (const b of spec.skyline) assert.ok(Math.hypot(b.x, b.z) - b.width * .71 > spec.inner);
    return spec;
  }
  for (const seed of [1, 10, 3]) {
    const spec = make(seed), group = { children: [], add(o) { this.children.push(o); } };
    assert.deepEqual(make(seed), JSON.parse(JSON.stringify(spec)));
    const hills = farHills(group, spec, "#647651");
    assert.equal(group.children.length, 1);
    assert.equal(hills.castShadow || hills.receiveShadow, false);
    const { position, normal, color } = hills.geometry.attributes;
    for (const a of [normal, color]) assert.equal(a.count, position.count);
    assert.ok(normal.array.every(Number.isFinite));
    assert.ok(position.array.every(Number.isFinite));
    assert.ok(hills.geometry.index.array.every(i => i < position.count));
    assert.ok(hills.geometry.index.count/3 < 48000);
    hills.geometry.dispose();
  }
});
