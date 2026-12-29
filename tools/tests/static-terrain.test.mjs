import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { terrainView } from "../../dist/js/engine/world/landscape-rules.js";
import { partitionStaticTerrain } from "../../dist/js/engine/core/static-terrain.js";

test("a distant field shares its original vertices and leaves no cracks across detail changes", () => {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(55, 1, .1, 1000);
  const grid = new THREE.PlaneGeometry(64, 64, 64, 64).rotateX(-Math.PI / 2);
  const { position } = grid.attributes;
  grid.setAttribute("color", new THREE.BufferAttribute(new Float32Array(position.count * 3), 3));
  grid.setAttribute("mask", new THREE.BufferAttribute(new Uint8Array(position.count), 1));
  const ridge = 11 * 65 + 9, paint = 9 * 65 + 21, contact = 21 * 65 + 21;
  position.setY(ridge, 3);
  grid.attributes.color.setX(paint, .5);
  grid.attributes.mask.setX(contact, 1);
  grid.computeVertexNormals();
  const ground = new THREE.Mesh(grid);
  ground.userData = { visionTerrain: true, gridDetailMask: "mask" };
  scene.add(ground);
  partitionStaticTerrain(scene, new Set(), 32);
  assert.equal(scene.children.length, 4);
  const edges = new Map(), vertices = new Set();
  for (const mesh of scene.children) {
    const g = mesh.geometry, box = g.boundingBox;
    assert.equal(g.attributes.position, position);
    const full = 32 * 32 * 6;
    function draw(distance, view = camera) {
      box.getCenter(view.position);
      view.position.z = box.max.z + distance;
      view.updateMatrixWorld();
      mesh.onBeforeRender(null, scene, view);
      const { start, count } = g.drawRange;
      mesh.onAfterRender(null, scene, view);
      assert.deepEqual(g.drawRange, { start: 0, count: full });
      return g.index.array.subarray(start, start + count);
    }
    assert.equal(draw(184).length, full);
    assert.ok(draw(191).length < full / 2);
    assert.ok(draw(184).length < full / 2);
    assert.equal(draw(179).length, full);
    assert.equal(draw(184).length, full);
    assert.equal(draw(300, new THREE.PerspectiveCamera(20)).length, full);
    assert.equal(draw(300, new THREE.OrthographicCamera()).length, full);
    scene.overrideMaterial = new THREE.MeshDepthMaterial();
    assert.equal(draw(300).length, full);
    scene.overrideMaterial = null;
    const visible = draw(box.min.x < 0 ? 320 : 0);
    for (let i = 0; i < visible.length; i += 3) {
      const a = visible[i], b = visible[i + 1], c = visible[i + 2];
      assert.ok((position.getZ(b) - position.getZ(a)) * (position.getX(c) - position.getX(a)) >
        (position.getX(b) - position.getX(a)) * (position.getZ(c) - position.getZ(a)));
      for (const [u, v] of [[a, b], [b, c], [c, a]]) {
        vertices.add(u);
        const edge = Math.min(u, v) * position.count + Math.max(u, v);
        edges.set(edge, (edges.get(edge) || 0) + 1);
      }
    }
  }
  for (const id of [ridge, paint, contact]) assert.ok(vertices.has(id));
  for (const [edge, count] of edges) {
    const a = Math.floor(edge / position.count), b = edge % position.count;
    const outside = [position.getX, position.getZ].some(get =>
      Math.abs(get.call(position, a)) === 32 && get.call(position, a) === get.call(position, b));
    assert.equal(count, outside ? 1 : 2);
  }
});

test("a ridge hides a whole box only when its upper edge and both flanks are covered", () => {
  const eye = { x: 0, z: 0, y: 2 };
  const hill = (x, z) => Math.abs(x) >= 11 && Math.abs(x) <= 14 && Math.abs(z) <= 2 ? 5 : 0;
  const map = terrainView(160, 60, 160, 60, i => hill(i % 161 - 80, Math.floor(i / 161) - 30));
  assert.equal(map.groundSurfaceHeight(-11.4, 0), 5);
  for (const x of [-60, 60]) {
    assert.equal(map.behindRidge(eye, x, 3, 0, 2.5), true);
    assert.equal(map.behindRidge(eye, x, 3, 7, 4), false);
    assert.equal(map.behindRidge(eye, x, 3, 0, 17), false);
    assert.equal(map.behindRidge(eye, x, 19, 0, 2.5), false);
    assert.equal(map.behindRidge({ ...eye, y: 6 }, x, 3, 0, 2.5), false);
    assert.equal(map.behindRidge(eye, x / 6, 0, 0, .25), false);
  }
  assert.equal(map.behindRidge(eye, 0, 2, 50, 1), false);
});
