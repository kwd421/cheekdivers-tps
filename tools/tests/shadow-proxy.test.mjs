import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { clusteredIndex, shadowProxy, SHADOW_LAYER } from "../../dist/js/engine/render/shadow-proxy.js";

test("a dense sphere clusters to far fewer triangles, keeping its cover", () => {
  const geometry = new THREE.SphereGeometry(0.5, 96, 64);
  const index = clusteredIndex(geometry, 0.05);
  assert.ok(index && index.count < geometry.index.count * 0.3);
});

test("vertices facing apart never merge (a sheet's two sides)", () => {
  const front = new THREE.PlaneGeometry(1, 1, 40, 40), back = front.clone().rotateY(Math.PI);
  const both = new THREE.BufferGeometry();
  const merged = [front, back].map(g => g.toNonIndexed());
  both.setAttribute("position", new THREE.Float32BufferAttribute([...merged[0].attributes.position.array, ...merged[1].attributes.position.array], 3));
  both.setAttribute("normal", new THREE.Float32BufferAttribute([...merged[0].attributes.normal.array, ...merged[1].attributes.normal.array], 3));
  both.setIndex([...Array(both.attributes.position.count).keys()]);
  const index = clusteredIndex(both, 0.1, 1, 0);
  const n = both.attributes.normal;
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i), b = index.getX(i + 1);
    assert.equal(Math.sign(n.getZ(a)), Math.sign(n.getZ(b)));
  }
});

test("the proxy casts on the shadow layer and the original stops", () => {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.5, 96, 64), new THREE.MeshBasicMaterial());
  mesh.castShadow = true;
  const proxy = shadowProxy(mesh, 0.05);
  assert.ok(proxy.castShadow && !mesh.castShadow);
  assert.equal(proxy.layers.mask, 1 << SHADOW_LAYER);
  assert.equal(proxy.geometry.attributes.position, mesh.geometry.attributes.position);
});
