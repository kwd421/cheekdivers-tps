import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { attachOutlines } from "../../dist/js/engine/render/actors/outline.js";
import { fadeDetail, installProjectedLods, levelShown, lodBands, prepareProjectedLods }
  from "../../dist/js/engine/render/model-lod.js";

// Projected LOD bands (engine/render/model-lod.js): a pair is one band, a list
// runs near to far; outside a band exactly one level draws, inside it the two
// levels it joins.
const BANDS = [[0.068, 0.105], [0.058, 0.066]];

test("lodBands takes a pair or a near-to-far list and rejects overlaps", () => {
  assert.deepEqual(lodBands([0.068, 0.105]), [[0.068, 0.105]]);
  assert.deepEqual(lodBands(BANDS), BANDS);
  assert.throws(() => lodBands([[0.068, 0.105], [0.06, 0.07]]), /overlap/);
  assert.throws(() => lodBands([[0.058, 0.066], [0.068, 0.105]]), /overlap/);
  assert.throws(() => lodBands([[0.1, 0.05]]), /lo < hi/);
  assert.throws(() => lodBands([[0.05, NaN]]), /lo < hi/);
});

test("levelShown draws one level outside bands and both levels of a band inside it", () => {
  const shown = size => [0, 1, 2].filter(level => levelShown(BANDS, level, size));
  assert.deepEqual(shown(0.2), [0]);
  assert.deepEqual(shown(0.08), [0, 1]);
  assert.deepEqual(shown(0.067), [1]);
  assert.deepEqual(shown(0.06), [1, 2]);
  assert.deepEqual(shown(0.05), [2]);
  // Two levels, one band: the old [lo, hi] form.
  const pair = lodBands([0.068, 0.105]);
  assert.deepEqual([0, 1].filter(level => levelShown(pair, level, 0.2)), [0]);
  assert.deepEqual([0, 1].filter(level => levelShown(pair, level, 0.08)), [0, 1]);
  assert.deepEqual([0, 1].filter(level => levelShown(pair, level, 0.01)), [1]);
});

function model(levels) {
  const root = new THREE.Group(), parent = new THREE.Group();
  root.add(parent);
  for (let i = 0; i < levels; i++)
    parent.add(Object.assign(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()), { name: `Elf_LOD${i}` }));
  return root;
}

test("each level gets its own fade variant, and the level count must match the bands", () => {
  const root = model(3);
  prepareProjectedLods(root, BANDS);
  const meshes = root.children[0].children;
  // three keys programs by material type plus this key: one variant per level and type.
  for (const kind of [mesh => mesh.material, mesh => fadeDetail(mesh).depth, mesh => fadeDetail(mesh).distance])
    assert.equal(new Set(meshes.map(mesh => kind(mesh).customProgramCacheKey())).size, 3);
  assert.deepEqual(meshes.map(mesh => [fadeDetail(mesh).near, fadeDetail(mesh).far]),
    [[null, BANDS[0]], [BANDS[0], BANDS[1]], [BANDS[1], null]]);
  installProjectedLods(root);
  const lod = root.children[0].children.find(child => child.isProjectedLod);
  assert.equal(lod.levels.length, 3);
  assert.throws(() => prepareProjectedLods(model(3), [0.068, 0.105]), /3 LOD levels for 1 fade bands/);
});

test("distant projected actors keep their body and regain the thin outline as the lens zooms in", () => {
  const root = model(2);
  prepareProjectedLods(root, BANDS[0]);
  installProjectedLods(root);
  const far = root.getObjectByName("Elf_LOD1"), other = new THREE.Group();
  other.visible = false;
  far.add(other);
  far.castShadow = true;
  far.material = far.material.clone();
  attachOutlines(root);
  const ink = far.children.find(child => child.userData.outline);
  const view = new THREE.PerspectiveCamera(90, 1, 0.1, 500);
  view.position.z = 150;
  view.updateMatrixWorld();
  for (const zoom of [1, 1.5, 3, 1]) {
    view.zoom = zoom;
    view.updateProjectionMatrix();
    far.parent.update(view);
    assert.equal(far.visible, true);
    assert.equal(other.visible, false);
    assert.equal(ink.visible, zoom > 1);
  }
});
