import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { attachOutlines, instanceOutlineKey } from "../../dist/js/engine/render/actors/outline.js";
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

test("coverage follows the level through a shared program for body, ink and shadows", () => {
  const root = model(3);
  prepareProjectedLods(root, BANDS);
  const meshes = root.children[0].children.slice();
  const limits = [[0, 0, ...BANDS[0]], BANDS.flat(), [...BANDS[1], 0, 0]];
  assert.deepEqual(meshes.map(mesh => [fadeDetail(mesh).near, fadeDetail(mesh).far]),
    [[null, BANDS[0]], [BANDS[0], BANDS[1]], [BANDS[1], null]]);
  installProjectedLods(root);
  const lod = root.children[0].children.find(child => child.isProjectedLod);
  assert.equal(lod.levels.length, 3);
  for (const mesh of meshes) mesh.castShadow = true;
  attachOutlines(root);
  const ink = mesh => mesh.children.find(child => child.userData.outline);
  for (const kind of [mesh => mesh.material, mesh => mesh.customDepthMaterial,
    mesh => mesh.customDistanceMaterial, mesh => ink(mesh).material]) {
    const materials = meshes.map(kind);
    assert.equal(new Set(materials.map(m => m.customProgramCacheKey())).size, 1);
    const values = materials.map(m => {
      const shader = { uniforms: {}, vertexShader: "", fragmentShader: "" };
      m.onBeforeCompile(shader);
      return shader.uniforms.modelLodBands.value;
    });
    assert.deepEqual(values.map(v => v.toArray()), limits);
  }
  const keys = meshes.map(mesh => instanceOutlineKey(ink(mesh)));
  assert.ok(keys.every(Boolean));
  assert.equal(new Set(keys).size, meshes.length, "incompatible ink coverage cannot share a draw");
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

test("outline copies share the source hull without borrowing an earlier model with the same UUID", () => {
  // Loading the same map can replay a setup RNG sequence.
  const hull = (geometry, scale = 1) => {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
    mesh.scale.setScalar(scale);
    mesh.castShadow = true;
    attachOutlines(mesh);
    return mesh.children.find(child => child.userData.outline).geometry;
  };
  for (const merged of [false, true]) {
    const box = () => {
      const geo = new THREE.BoxGeometry();
      if (merged) geo.userData.parts = [{ geometry: geo.clone(), matrix: new THREE.Matrix4() }];
      return geo;
    };
    const start = box(), moved = box();
    moved.uuid = start.uuid;
    const offset = new THREE.Vector3(4, 0, 0);
    moved.translate(...offset);
    if (merged) moved.userData.parts[0].matrix.makeTranslation(offset);
    const a = hull(start), b = hull(moved);
    assert.equal(hull(start), a);
    assert.notEqual(hull(start, 2), a);
    for (const ink of [a, b]) ink.computeBoundingBox();
    assert.deepEqual(b.boundingBox, a.boundingBox.clone().translate(offset));
  }
});
