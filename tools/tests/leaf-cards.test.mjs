import test from "node:test";
import assert from "node:assert/strict";
import { MeshBasicMaterial } from "three";
import { leafCardGeometry, leafCards } from "../../dist/js/engine/render/leaf-cards.js";

test("facing modes and the atlas bake keep distinct shader programs", () => {
  const key = (upright, shade) => {
    const material = new MeshBasicMaterial();
    if (shade) material.onBeforeCompile = shader => { shader.vertexShader += "\n"; };
    return leafCards(material, { upright }).customProgramCacheKey();
  };
  const keys = [key(false), key(true), key("ground"), key(false, true)];
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(key("ground"), keys[2]);
});

test("cards: four corners each, the bounds hold every turned corner", () => {
  const g = leafCardGeometry({ shape: { kind: "sphere", radius: 2 }, cards: 30, size: 0.6, seed: 3 });
  assert.equal(g.attributes.position.count, 120);
  assert.equal(g.index.count, 180);
  assert.equal(g.attributes.card.itemSize, 3);
  const p = g.attributes.position, c = g.attributes.card;
  for (let i = 0; i < p.count; i++) {
    const r = Math.hypot(p.getX(i), p.getY(i), p.getZ(i)) + Math.hypot(c.getX(i), c.getY(i));
    assert.ok(r <= g.boundingSphere.radius + Math.hypot(...g.boundingSphere.center.toArray()) + 1e-6);
  }
});

test("a flat card leans its normal to the camera; clump cards do not", () => {
  const flat = leafCardGeometry({ shape: { kind: "flat", radius: 2 }, cards: 1, size: 2, turn: 0 });
  assert.equal(flat.attributes.card.getZ(0), 2);
  const cone = leafCardGeometry({ shape: { kind: "cone", radius: 2, height: 4, skirt: 0.7 }, cards: 10, size: 0.4 });
  for (let i = 0; i < cone.attributes.card.count; i++) assert.equal(cone.attributes.card.getZ(i), 0);
  for (let i = 0; i < cone.attributes.position.count; i++) assert.ok(cone.attributes.position.getY(i) <= -2 + 4 * 0.7 + 1e-6);
});
