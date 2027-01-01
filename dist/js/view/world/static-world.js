import { packed } from "../../content/pack.js";
import { batchSubtree, partitionInstances, finalizeStaticMatrices } from "../../engine/core/static-world.js";
import { cloneSharingUniforms } from "../../engine/core/material-clone.js";
import { allowInstanceShader, supportsInstanceShader } from "../../engine/render/instance-shader.js";
import * as THREE from "three";
import { celShade } from "../actors/sd-toon.js";
import { partitionStaticTerrain } from "../../engine/core/static-terrain.js";
import { installInstanceDetails } from "../../engine/render/model-lod.js";
import { batchAuthoredLogPiles } from "./static-log-piles.js";


// Authored indoor fixtures sometimes start directly under the map root. Give
// fully contained static fixtures their building owner before merging meshes,
// so room visibility never shares a material state with outside scenery.
function ownInteriorFixtures(root, buildings, protectedObjects) {
  buildings ||= [];
  if (!buildings.length) return;
  root.updateWorldMatrix(true, true);
  const owners = buildings.filter(b => b.userData.visibilityRooms?.length &&
    b.userData.bounds && b.userData.roof).map(building => {
    const inverse = building.matrixWorld.clone().invert();
    const roofPoint = new THREE.Vector3().setFromMatrixPosition(
      building.userData.roof.matrixWorld).applyMatrix4(inverse);
    const {w, d} = building.userData.bounds;
    const floor = building.userData.floorOffset ?? .24;
    const bounds = new THREE.Box3(new THREE.Vector3(-w / 2, floor - 1.2, -d / 2),
      new THREE.Vector3(w / 2, Math.max(floor + 2.2, roofPoint.y + .25), d / 2));
    return {building, inverse, bounds,
      worldBounds: bounds.clone().applyMatrix4(building.matrixWorld)};
  });
  const buildingSet = new Set(buildings), local = new THREE.Box3(),
    world = new THREE.Box3(), part = new THREE.Box3(), matrix = new THREE.Matrix4();
  for (const object of [...root.children]) {
    const meshes = [];
    let excluded = false;
    object.traverse(child => {
      const data = child.userData;
      if (protectedObjects.has(child) || buildingSet.has(child) ||
          child.isInstancedMesh || child.isSkinnedMesh || child.isBatchedMesh ||
          data.interactive || data.water || data.foliage || data.visionTerrain ||
          data.staticTerrainChunk || data.collisionInstances ||
          (child.geometry && Object.keys(child.geometry.morphAttributes).length))
        excluded = true;
      if (child.isMesh) meshes.push(child);
    });
    if (excluded || !meshes.length) continue;
    world.makeEmpty();
    for (const mesh of meshes) {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      world.union(part.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld));
    }
    for (const owner of owners) {
      if (!owner.worldBounds.containsBox(world)) continue;
      // Test actual mesh bounds in building coordinates, not a rotated world
      // AABB, which would wrongly reject fixtures along an angled inner wall.
      local.makeEmpty();
      for (const mesh of meshes) {
        matrix.multiplyMatrices(owner.inverse, mesh.matrixWorld);
        local.union(part.copy(mesh.geometry.boundingBox).applyMatrix4(matrix));
      }
      if (!owner.bounds.containsBox(local)) continue;
      owner.building.attach(object); // Preserve the exact world transform.
      break;
    }
  }
}


// The world is flat-coloured low poly: PBR specular is barely visible but
// costs ~3.9 ms of a 1440p frame on an integrated GPU (Radeon 780M). Static
// scenery is drawn cel-shaded instead (sd-toon.js celShade; user,
// 2026-10-28), before batching (batches key on material).
// A mesh whose top lies below the ground everywhere under it (map base
// blocks) can never show its top or its shadow, but frustum culling keeps a
// map-sized one in every pass. Drop its shadow and mark it buried: drawn
// after the ground (layerDrawOrder), depth test rejects it (it shaded every
// pixel and the whole shadow map).
function settleBuried(root, height) {
  root.updateWorldMatrix(true, true);
  const box = new THREE.Box3();
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    box.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
    let ground = Infinity;
    for (let i = 0; i <= 4; i++)
      for (let j = 0; j <= 4; j++)
        ground = Math.min(ground, height(
          box.min.x + (box.max.x - box.min.x) * i / 4, box.min.z + (box.max.z - box.min.z) * j / 4));
    if (box.max.y >= ground - 0.05) return;
    o.castShadow = false;
    o.userData.buried = true;
  });
}

// The shadow pass draws a mesh's back faces (three's guard against self-
// shadowing). An open shell (a tent's two slopes, a roof sheet) has no back
// faces where the sun faces both sides, so it cast no shadow under a high
// sun (tent at 15:30, user 2026-10-28). Every shadow caster with an open edge
// casts from both sides instead; closed solids keep the back-face pass.
function openEdged(geometry) {
  const position = geometry.attributes.position, index = geometry.index, edges = new Map();
  // Corners are equal when their positions round alike (mm): each vertex is
  // named once, then edges count by the pair of names.
  const names = new Map(), name = new Int32Array(position.count);
  for (let i = 0; i < position.count; i++) {
    const key = `${position.getX(i).toFixed(3)},${position.getY(i).toFixed(3)},${position.getZ(i).toFixed(3)}`;
    if (!names.has(key)) names.set(key, names.size);
    name[i] = names.get(key);
  }
  const corners = names.size, count = index ? index.count : position.count;
  for (let t = 0; t + 2 < count; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = name[index ? index.getX(t + k) : t + k], b = name[index ? index.getX(t + (k + 1) % 3) : t + (k + 1) % 3];
      const edge = a < b ? a * corners + b : b * corners + a;
      edges.set(edge, (edges.get(edge) || 0) + 1);
    }
  }
  for (const n of edges.values()) if (n === 1) return true;
  return false;
}
// Whether a geometry is open, kept per geometry: models share theirs across
// maps and the editor's rebuilds.
const open = new WeakMap();
function castOpenShells(root) {
  const twoSided = new Map();
  const both = (m) => {
    if (m.side === THREE.DoubleSide || m.shadowSide !== null) return m;
    // clone() drops shader hooks: without them the copy fell back to three's
    // stock toon lighting (the terrain was lit brighter than the roads and
    // grass on it, which kept the cel hook).
    if (!twoSided.has(m)) {
      const copy = Object.assign(cloneSharingUniforms(m), { shadowSide: THREE.DoubleSide,
        onBeforeCompile: m.onBeforeCompile, customProgramCacheKey: m.customProgramCacheKey });
      // The replacement draws the same terrain mask. Keep its owning
      // reference so world teardown can find the hook's sampler too.
      if (m.fieldPaint) copy.fieldPaint = m.fieldPaint;
      if (supportsInstanceShader(m)) allowInstanceShader(copy);
      twoSided.set(m, copy);
    }
    return twoSided.get(m);
  };
  root.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh || !o.castShadow || !o.geometry?.attributes.position) return;
    // A maker that knows its geometry is an open sheet says so (the ground:
    // reading 361,000 corners of a 600 m field took 0.8 s of its load).
    if (!open.has(o.geometry)) open.set(o.geometry, o.geometry.userData.openSheet || openEdged(o.geometry));
    if (open.get(o.geometry)) o.material = Array.isArray(o.material) ? o.material.map(both) : both(o.material);
  });
}

// Draw order by layer, top first, so depth test discards what each layer
// covers instead of shading it and painting over it: everything standing
// (default) -> opaque ground overlays (yards, roads, river beds; they now
// write depth) -> terrain -> buried blocks. Our floor shader (vision, AO,
// shadows) costs ~0.6 ms per million pixels per layer; stacked layers were
// shading the same pixels 3-4 times (river bank at 2880x1440: 12.0 -> 9.4 ms,
// yard 8.6 -> 7.5, forest 7.7 -> 6.9).
function layerDrawOrder(root) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material;
    if (o.userData.buried) o.renderOrder = 3;
    else if (o.userData.ground) o.renderOrder = 2;
    else if (!Array.isArray(m) && m && !m.transparent && m.depthWrite === false && m.polygonOffset) {
      m.depthWrite = true;
      o.renderOrder = 1;
    }
  });
}

// The map editor rebuilds a map on every change: it turns the draw-call
// batching off (the look is the same, the merge is what takes the time).
export const STATIC_WORLD = { batch: true };
export function compileStaticWorld({ root, height, buildings, animatedObjects,
  extraLootRoot, terrainCellSize, sceneryCellSize, drawCell }, buildingMinimum) {
  settleBuried(root, height);
  packed("presentation", "world", { materials: celShade }).materials(root);
  castOpenShells(root);
  if (!STATIC_WORLD.batch) { layerDrawOrder(root); return; }
  const held = new Set();
  if (extraLootRoot) { held.add(extraLootRoot); extraLootRoot.userData.hideable = true; }
  for (const object of animatedObjects || []) held.add(object);
  // Destructible props and vehicles retain their meshes. Vehicles move; a
  // destructible prop only hides when it falls, so its transform freezes
  // with the scenery (userData.hideable keeps it out of merged batches and
  // the shadow cache, which cannot hide one prop).
  const destructible = [];
  root.traverse((o) => { if (o.userData.destructible || o.userData.vehicle) destructible.push(o); });
  for (const o of destructible) {
    held.add(o);
    if (!o.userData.vehicle) o.userData.hideable = true;
  }
  // Open roofs (awnings, canopies) hide as a building's roof does, so they
  // stay their own live branch like one.
  const openRoofs = [], under = (o, b) => { let p = o; while (p && p !== b) p = p.parent; return p === b; };
  root.traverse((o) => { if (o.userData.openRoof) openRoofs.push(o); });
  for (const o of openRoofs) held.add(o);
  ownInteriorFixtures(root, buildings, held);
  const logHeld = new Set(held);
  for (const building of buildings || [])
    for (const part of [building.userData.roof, building.userData.door,
      ...(building.userData.doors || []).map(door => door.object)])
      if (part) logHeld.add(part);
  batchAuthoredLogPiles(root, logHeld);
  // drawCell (m, a map seen far across: map-field.js doc.drawCell): the fixed
  // instances and the ground in cells that size, like instances merged across
  // elements (engine/core/static-world.js partitionInstances).
  for (const [name, size] of [["drawCell", drawCell], ["terrainCellSize", terrainCellSize]])
    if (size != null && !(size > 0)) throw new Error(`compileStaticWorld: ${name} ${size} is not a size in metres`);
  partitionInstances(root, held, drawCell ?? undefined, { merge: Boolean(drawCell) });
  installInstanceDetails(root);
  for (const o of openRoofs)
    if (o.children.length && !(buildings || []).some((b) => under(o, b))) batchSubtree(o, new Set());
  for (const b of buildings || []) {
    // Its destructible props keep their own meshes too.
    const local = new Set(destructible.filter((o) => under(o, b)));
    for (const part of [b.userData.roof, b.userData.door,
      ...(b.userData.doors || []).map(door => door.object),
      ...openRoofs.filter((o) => under(o, b))])
      if (part) {
        local.add(part);
        if (part.children.length) batchSubtree(part, new Set());
      }
    batchSubtree(b, local, buildingMinimum, true);
    held.add(b);
  }
  for (const object of animatedObjects || []) held.add(object);
  batchSubtree(root, held, 6, true, false, sceneryCellSize);
  // Harbor has already recolored its ground, and these cells must
  // never be merged back into a map-wide terrain draw by scenery batching.
  partitionStaticTerrain(root, held, terrainCellSize ?? drawCell ?? undefined);
  layerDrawOrder(root);
  // Separate from held: building roots are fixed, but their roofs/doors stay live.
  const matrixHeld = new Set();
  // Population loot (extraLootRoot) stands still too.
  for (const object of animatedObjects || []) matrixHeld.add(object);
  for (const o of destructible) if (o.userData.vehicle) matrixHeld.add(o);
  for (const o of openRoofs) matrixHeld.add(o);
  for (const building of buildings || [])
    for (const part of [building.userData.roof, building.userData.door,
      ...(building.userData.doors || []).map(door => door.object)])
      if (part) matrixHeld.add(part);
  finalizeStaticMatrices(root, matrixHeld);
}
