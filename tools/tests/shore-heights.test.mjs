import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { bakeShoreHeights } from "../../dist/js/engine/render/water/shore-heights.js";
import { ribbon } from "../../dist/js/view/world/geometry/landscape.js";

test("a level sea keeps the sampled strip's two banks, centre seam, wave and edge coordinates", () => {
  const loop = [[0, 90], [80, 43], [71, -60], [-15, -89], [-86, -35], [-75, 56], [0, 90]];
  const material = new THREE.MeshBasicMaterial({ transparent: true });
  const strip = (path, y) => ribbon(new THREE.Group(), path, 64, material, y).geometry;
  // Callback heights take the fully sampled path with a 4 cm visual offset
  // and 1 mm draw-order offset. A numeric height is already the final level.
  const level = strip(loop, -4), sampled = strip(loop, () => -4.041);
  assert.deepEqual(level.index.array, sampled.index.array);
  for (const [key, attr] of Object.entries(sampled.attributes))
    assert.deepEqual(level.attributes[key].array, attr.array, key);
  const open = strip(loop.slice(1), -4);
  assert.ok(open.attributes.position.count > level.attributes.position.count, "open ends need a cross-strip fade");
  for (const resource of [material, level, sampled, open]) resource.dispose();
});

// The baked ground under water reads back the height function (above its
// base), and blocks no water can reach skip it and read as high ground.
test("shore heights bake the ground under the water", () => {
  const height = (x, z) => 0.1 * x - 2;
  const near = (x0) => x0 < 10;
  const { texture, origin, size, base } = bakeShoreHeights(height, [0, 20, 0, 4], { texel: 0.5, near });
  const { data, width } = texture.image;
  assert.equal(width, 40);
  assert.deepEqual([origin.x, origin.y, size.x, size.y], [0, 0, 20, 4]);
  assert.ok(Math.abs(base - height(0.25, 0)) < 1e-6);
  const at = (i, j) => THREE.DataUtils.fromHalfFloat(data[j * width + i]) + base;
  assert.ok(Math.abs(at(5, 2) - height(2.75, 0)) < 0.01);
  // x from 16 m: no water near, higher than any baked ground.
  assert.ok(at(35, 2) > height(10, 0));
});

test("drawnHeight is the terrain mesh's own height between its vertices", async () => {
  const { drawnHeight } = await import("../../dist/js/engine/world/height-grid.js");
  const height = (x, z) => Math.sin(x * 1.3) * 2 + Math.cos(z * 0.9) * 1.5 + x * z * 0.01;
  const width = 22, depth = 19, resolution = 1.1;
  // As geometry/landscape.js terrain() lays it.
  const geometry = new THREE.PlaneGeometry(width, depth, Math.round(width / resolution), Math.round(depth / resolution)).rotateX(-Math.PI / 2);
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i++) position.setY(i, height(position.getX(i), position.getZ(i)));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  mesh.updateMatrixWorld();
  const drawn = drawnHeight(height, width, depth, resolution), ray = new THREE.Raycaster();
  for (let k = 0; k < 400; k++) {
    const x = ((k * 0.618) % 1 - 0.5) * width * 0.98, z = ((k * 0.381) % 1 - 0.5) * depth * 0.98;
    ray.set(new THREE.Vector3(x, 50, z), new THREE.Vector3(0, -1, 0));
    assert.ok(Math.abs(ray.intersectObject(mesh)[0].point.y - drawn(x, z)) < 1e-4, `at ${x}, ${z}`);
  }
});
