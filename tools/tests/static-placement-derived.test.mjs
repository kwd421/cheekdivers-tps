import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { updateStaticPlacement } from "../../dist/js/engine/core/static-world.js";

// A model moved by updateStaticPlacement (a ridden vehicle) is drawn from its
// new matrices: an attached skinned mesh and its outline twin re-invert their
// bind matrix, a detached one keeps bindMatrix's inverse, a camera its view.
function skinned(mode) {
  const bone = new THREE.Bone(), geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  mesh.add(bone);
  mesh.bindMode = mode;
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton([bone]), mode === THREE.DetachedBindMode ? new THREE.Matrix4().makeTranslation(0, 2, 0) : undefined);
  return mesh;
}
const close = (a, b) => a.elements.every((v, i) => Math.abs(v - b.elements[i]) < 1e-9);

test("updateStaticPlacement re-derives bind and camera inverses of a moved model", () => {
  const map = new THREE.Group(), model = new THREE.Group();
  const body = skinned(THREE.AttachedBindMode), twin = skinned(THREE.AttachedBindMode), detached = skinned(THREE.DetachedBindMode);
  const camera = new THREE.PerspectiveCamera();
  body.add(twin);
  model.add(body, detached, camera);
  map.add(model);
  map.updateMatrixWorld(true);
  const detachedBefore = detached.bindMatrixInverse.clone();
  model.position.set(0, 0, 8);
  model.rotation.y = 0.7;
  updateStaticPlacement(model);
  for (const mesh of [body, twin]) assert.ok(close(mesh.bindMatrixInverse, mesh.matrixWorld.clone().invert()), "attached: inverse of the new world matrix");
  assert.ok(close(detached.bindMatrixInverse, detachedBefore), "detached: bindMatrix's inverse, unchanged");
  assert.ok(close(camera.matrixWorldInverse, camera.matrixWorld.clone().invert()), "camera: its new view");
});
