import * as THREE from "three";
import { freezeLateChild } from "./static-world.js";
import { batchedOutline } from "../render/actors/outline.js";

// Static world drawn the way Unity 6's GPU Resident Drawer draws it: every
// fixed mesh becomes an instance of a BatchedMesh, one per shader look, so
// meshes that differed only in colour share one multi-draw per pass. The
// scene graph loses the fixed leaves three walked three times a frame
// (matrices, camera and shadow culling); culling runs over a flat instance
// list instead. Sawmill: 623 meshes -> 52 batches, yard draws 519 -> 284,
// main thread -1.35 ms a frame, same pixels.
// Runs once the raid systems have read the individual meshes (colliders,
// vision depth, room materials, outlines), so it sees their final materials.
// Only fixed, visible leaves join: roofs, doors and animated parts keep
// live matrices (liveMatrix) and stay as they are, and a still prop that can
// hide later (hideable: a destructible one) keeps its own meshes.
const FLAGS = ["occluder", "visionOccluder", "visionTerrain", "playerOcclusionKind", "buried", "ground",
  "groundOverlay", "foliage", "staticTerrainChunk", "visionMask"];
const TEXTURES = ["map", "alphaMap", "emissiveMap", "bumpMap", "normalMap", "aoMap", "lightMap"];

// A batch's material: everything of the source but its colour (each
// instance carries its own). Batches of one material look draw with one copy
// (one asset, one material: asset-registry.js's rule), whatever their shadow flags or
// tags: one material switch fewer per such batch. `userData.lookKey` carries the
// values a shader hook bakes in as uniforms (nilo-toon.js: ramp row, metal).
function materialLook(m) {
  return [m.type, m.customProgramCacheKey(), m.side, m.shadowSide, m.vertexColors, m.flatShading, m.alphaTest,
    m.depthWrite, m.depthTest, m.polygonOffset, m.polygonOffsetFactor, m.polygonOffsetUnits, m.fog,
    m.emissive?.getHexString(), m.emissiveIntensity, m.opacity, m.stencilWrite, m.stencilRef, m.stencilFunc,
    m.stencilZPass, m.colorWrite, m.userData.reedRoof, m.userData.lookKey, ...TEXTURES.map((k) => m[k]?.uuid)].join("|");
}
function look(o, m) {
  return [materialLook(m), o.castShadow, o.receiveShadow, o.renderOrder, ...FLAGS.map((k) => o.userData[k])].join("|");
}

function fixedLeaf(o, root, whole) {
  const materials = Array.isArray(o.material) ? o.material : [o.material];
  if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.isBatchedMesh ||
      // The batch copies built-in material colors and attributes into instances.
      materials.some((m) => m.transparent || !m.visible || m.isShaderMaterial) || o.userData.water || o.userData.interactive ||
      // A terrain chunk keeps its own mesh (an index subset over the shared
      // vertex grid other systems read) unless the world joins whole (each
      // cell then joins with its own vertices).
      o.userData.staticTerrainChunk && !whole ||
      // Overhead pieces stay single: their outline hulls carry the same cut.
      o.userData.overhead ||
      (Array.isArray(o.material) && !o.geometry.groups.length) ||
      o.children.some((c) => !c.userData.outline) || !o.geometry.attributes.normal && (!whole || materials.some(readsNormals)) ||
      Object.keys(o.geometry.morphAttributes).length) return false;
  for (let p = o; p && p !== root; p = p.parent)
    if (p.isLOD || p.matrixAutoUpdate || p.userData.liveMatrix || p.userData.hideable || p.userData.renderPipeline === false ||
        !p.visible) return false;
  return true;
}

// An unlit flat colour (MeshBasicMaterial without an environment map) never
// reads a normal: in a world joined whole such a mesh may have none (the
// greybox grid's strips).
const readsNormals = (m) => !(m.isMeshBasicMaterial && !m.envMap);

// A terrain chunk (static-terrain.js) is an index subset over its whole
// terrain's shared vertex grid: it joins with the vertices it uses only (its
// instance keeps the chunk's own bounds), not a copy of the whole grid.
function compactChunk(source) {
  const index = source.index.array, remap = new Map(), order = [];
  const local = new Uint32Array(index.length);
  for (let i = 0; i < index.length; i++) {
    let at = remap.get(index[i]);
    if (at === undefined) { remap.set(index[i], at = order.length); order.push(index[i]); }
    local[i] = at;
  }
  const g = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) {
    const { itemSize, normalized } = attribute, array = new attribute.array.constructor(order.length * itemSize);
    for (let v = 0; v < order.length; v++)
      for (let k = 0; k < itemSize; k++) array[v * itemSize + k] = attribute.getComponent(order[v], k);
    g.setAttribute(name, new THREE.BufferAttribute(array, itemSize, normalized));
  }
  g.setIndex(new THREE.BufferAttribute(local, 1));
  return g;
}

// A multi-material mesh joins as one part per material group.
const parts = new Map();
function partsOf(o) {
  if (o.userData.staticTerrainChunk && !Array.isArray(o.material)) {
    const key = o.geometry.uuid;
    if (!parts.has(key)) parts.set(key, compactChunk(o.geometry));
    return [{ geometry: parts.get(key), material: o.material }];
  }
  if (!Array.isArray(o.material)) return [{ geometry: o.geometry, material: o.material }];
  const source = o.geometry;
  return source.groups.map((group) => {
    const key = source.uuid + ":" + group.start + ":" + group.count;
    if (!parts.has(key)) {
      const g = new THREE.BufferGeometry();
      for (const [name, attribute] of Object.entries(source.attributes)) g.setAttribute(name, attribute);
      const end = group.start + Math.min(group.count, (source.index ? source.index.count : source.attributes.position.count) - group.start);
      g.setIndex(source.index ? Array.from(source.index.array.slice(group.start, end))
        : Array.from({ length: end - group.start }, (_, i) => group.start + i));
      parts.set(key, g);
    }
    return { geometry: parts.get(key), material: o.material[group.materialIndex] };
  });
}

// Same attribute set for every geometry of a batch, all indexed.
function conform(geometry, names) {
  const g = geometry.clone();
  for (const name of Object.keys(g.attributes)) if (!names.includes(name)) g.deleteAttribute(name);
  const count = g.attributes.position.count;
  for (const uv of ["uv", "uv1", "uv2", "uv3"])
    if (names.includes(uv) && !g.attributes[uv])
      g.setAttribute(uv, new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  if (names.includes("color") && !g.attributes.color)
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(count * 3).fill(1), 3));
  if (!g.index) g.setIndex([...Array(count).keys()]);
  g.clearGroups();
  return g;
}

function build(entries, material, names, make) {
  const geometries = new Map();
  let vertices = 0, indices = 0;
  for (const { geometry } of entries)
    if (!geometries.has(geometry)) {
      const g = conform(geometry, names);
      geometries.set(geometry, { g, id: -1 });
      vertices += g.attributes.position.count;
      indices += g.index.count;
    }
  const batch = make(entries.length, vertices, indices, material);
  for (const item of geometries.values()) {
    item.id = batch.addGeometry(item.g);
    item.g.dispose();
  }
  for (const { geometry, matrix, color } of entries) {
    const id = batch.addInstance(geometries.get(geometry).id);
    batch.setMatrixAt(id, matrix);
    batch.setColorAt(id, color);
  }
  batch.computeBoundingBox();
  batch.computeBoundingSphere();
  return batch;
}

// whole: a world only drawn, its meshes read by no other system (the greybox
// look): its terrain chunks join as instances, culled as the fixed world's
// cells are (cell-culling.js), and unlit meshes join without normals.
export function batchStaticMeshes(root, { whole = false } = {}) {
  root.updateWorldMatrix(true, true);
  const inverse = root.matrixWorld.clone().invert(), groups = new Map(), outlines = [], users = new Map();
  root.traverse((o) => { if (o.geometry) users.set(o.geometry, (users.get(o.geometry) || 0) + 1); });
  const batched = [];
  root.traverse((o) => { if (fixedLeaf(o, root, whole)) batched.push(o); });
  for (const o of batched) {
    const matrix = new THREE.Matrix4().multiplyMatrices(inverse, o.matrixWorld);
    for (const { geometry, material } of partsOf(o)) {
      const key = look(o, material);
      if (!groups.has(key)) groups.set(key, { first: o, source: material, entries: [] });
      groups.get(key).entries.push({ geometry, matrix, color: material.color });
    }
    for (const twin of o.children)
      outlines.push({ geometry: twin.geometry, matrix, color: twin.material.color, twin });
  }
  const added = [], copies = new Map();
  for (const { first, source, entries } of groups.values()) {
    const key = materialLook(source);
    let material = copies.get(key);
    if (!material) {
      copies.set(key, material = source.clone());
      // clone() drops shader hooks; the batch keeps the vision and room passes.
      material.onBeforeCompile = source.onBeforeCompile;
      material.customProgramCacheKey = source.customProgramCacheKey;
      material.color.setScalar(1); // instance colours carry each mesh's colour
    }
    const names = ["position"];
    if (!whole || readsNormals(source) || entries.every(({ geometry }) => geometry.attributes.normal)) names.push("normal");
    if (TEXTURES.some((k) => source[k])) names.push("uv");
    // Textures read through another UV set (ribbons: world, edge) keep it.
    for (const channel of [1, 2, 3])
      if (TEXTURES.some((k) => source[k]?.channel === channel)) names.push("uv" + channel);
    if (source.vertexColors) names.push("color");
    const batch = build(entries, material, names, (n, v, i, m) => new THREE.BatchedMesh(n, v, i, m));
    batch.name = "Static batch";
    if (whole) batch.userData.instanceCells = true;
    batch.castShadow = first.castShadow;
    batch.receiveShadow = first.receiveShadow;
    batch.renderOrder = first.renderOrder;
    for (const k of FLAGS) if (first.userData[k] !== undefined) batch.userData[k] = first.userData[k];
    added.push(batch);
  }
  if (outlines.length) {
    const batch = build(outlines, null, ["position", "outlineSmooth"], batchedOutline);
    batch.name = "Static outline batch";
    // After the solids it rims: drawn first, every hull back face would shade
    // (twins used to sort right behind their own mesh).
    batch.renderOrder = 0.5;
    added.push(batch);
  }
  for (const { twin } of outlines) twin.removeFromParent();
  for (const o of batched) {
    o.removeFromParent();
    // Geometry only these meshes used goes with them (shared ones stay; a
    // terrain chunk's borrows the terrain's attributes: they stay too).
    const left = users.get(o.geometry) - 1;
    users.set(o.geometry, left);
    if (!left && !o.geometry.userData.shared && !o.userData.staticTerrainChunk) o.geometry.dispose();
  }
  parts.clear();
  for (const batch of added) {
    root.add(batch);
    batch.updateMatrixWorld(true);
    freezeLateChild(root, batch);
  }
  return { meshes: batched.length, batches: added.length };
}

// After batching and the shadow cache, groups left with no children (or only
// collider data, read into WorldQuery records at raid setup) are still walked
// by three three times a frame (matrices, camera and shadow culling): drop them.
const SPENT = new Set(["collider", "colliders", "kind"]);
export function pruneEmptyGroups(root) {
  let pruned = 0;
  const prune = (o) => {
    for (const child of [...o.children]) prune(child);
    if (o !== root && Object.getPrototypeOf(o) === THREE.Group.prototype && !o.children.length &&
        Object.keys(o.userData).every((k) => SPENT.has(k))) {
      o.removeFromParent();
      pruned++;
    }
  };
  prune(root);
  return pruned;
}
