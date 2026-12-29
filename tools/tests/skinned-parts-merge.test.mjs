import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { mergeSkinnedParts } from "../../dist/js/engine/core/skinned-merge.js";
import { modelLevels } from "../../dist/js/engine/render/model-lod.js";

// A rigged model's same-material parts (the drones) merge into one skinned
// mesh per material and level (engine/core/skinned-merge.js): the merged
// vertices skin to exactly where the parts' did, and level pairs still pair.
function rig() {
  const root = new THREE.Group(), bones = ["body", "gun", "prop"].map(name => Object.assign(new THREE.Bone(), { name }));
  bones[1].position.set(0.5, 0, 0); bones[2].position.set(-0.5, 0.3, 0);
  bones[0].add(bones[1], bones[2]);
  root.add(bones[0]);
  root.updateMatrixWorld(true);
  return { root, skeleton: new THREE.Skeleton(bones) };
}
function part(geometry, bone, material, name, skeleton) {
  geometry.clearGroups(); // as a GLB primitive: one draw range
  const count = geometry.attributes.position.count;
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(new Uint16Array(count * 4).map((_, i) => i % 4 ? 0 : bone), 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(new Float32Array(count * 4).map((_, i) => i % 4 ? 0 : 1), 4));
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.name = name;
  mesh.userData.rig_part = name;
  mesh.bind(skeleton);
  return mesh;
}
function build({ clash = false, missingLevel = false } = {}) {
  const { root, skeleton } = rig(), paint = new THREE.MeshToonMaterial(), trim = new THREE.MeshToonMaterial(),
    far = new THREE.MeshToonMaterial();
  const parts = [];
  for (const level of [0, 1]) {
    const material = level ? far : paint, segments = level ? 4 : 8;
    parts.push(part(new THREE.BoxGeometry(1, 1, 1, segments, 1, 1), 0, material, `body_surface0_LOD${level}`, skeleton));
    parts.push(part(new THREE.SphereGeometry(0.2, segments, segments), clash ? 0 : 1, material, `gun_surface0_LOD${level}`, skeleton));
    if (!(missingLevel && level)) parts.push(part(new THREE.SphereGeometry(0.3, 6, 6), 2, material, `prop_surface0_LOD${level}`, skeleton));
    parts.push(part(new THREE.BoxGeometry(0.2, 0.2, 0.2), 0, trim, `body_surface1_LOD${level}`, skeleton));
  }
  root.add(...parts);
  return { root, skeleton, parts };
}
function skinned(mesh) {
  const out = [], v = new THREE.Vector3();
  for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
    v.fromBufferAttribute(mesh.geometry.attributes.position, i);
    mesh.applyBoneTransform(i, v);
    out.push(v.x, v.y, v.z);
  }
  return out;
}
function pose(skeleton) {
  skeleton.bones[1].rotation.set(0.3, 0.7, -0.2);
  skeleton.bones[2].rotation.set(0, 2.1, 0);
  skeleton.bones[0].position.set(0.1, 0.2, 0.3);
  skeleton.bones[0].updateMatrixWorld(true);
  skeleton.update();
}

test("same-material rigid parts merge per level and skin to the same places", () => {
  const { root, skeleton, parts } = build();
  pose(skeleton);
  const before = new Map(parts.map(p => [p.name, skinned(p)]));
  assert.equal(mergeSkinnedParts(root), 2);
  const levels = modelLevels(root);
  const stem = "body_surface0+gun_surface0+prop_surface0";
  assert.ok(levels.get(stem)?.[0] && levels.get(stem)?.[1], "the merged levels pair by stem");
  assert.ok(levels.get("body_surface1")?.[0], "a lone part stays");
  for (const level of [0, 1]) {
    const merged = levels.get(stem)[level];
    pose(skeleton);
    const expected = ["body", "gun", "prop"].flatMap(name => before.get(`${name}_surface0_LOD${level}`));
    assert.deepEqual(skinned(merged), expected);
    assert.equal(merged.skeleton, parts[0].skeleton);
    assert.deepEqual(merged.userData.mergedExtras.map(e => e.rig_part), ["body", "gun", "prop"].map(n => `${n}_surface0_LOD${level}`));
  }
});

test("parts sharing a bone, or a stem set missing a level, stay apart", () => {
  for (const options of [{ clash: true }, { missingLevel: true }]) {
    const { root } = build(options);
    const meshes = [];
    root.traverse(o => { if (o.isSkinnedMesh) meshes.push(o.name); });
    mergeSkinnedParts(root);
    const after = [];
    root.traverse(o => { if (o.isSkinnedMesh) after.push(o.name); });
    if (options.clash) assert.deepEqual(after.sort(), meshes.sort());
    else assert.ok(after.every(name => !name.includes("+")), after.join(","));
  }
});
