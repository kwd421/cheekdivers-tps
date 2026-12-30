import * as THREE from "three";
import { placedAs } from "./placed-vertices.js";

// Shadow proxies: a sun shadow needs a faithful outline, not the inside. A
// caster's shadow is drawn from a cheap copy instead of the full mesh: the
// same vertices (so the same skinning or placed-vertex depth material moves
// it), a smaller index made by vertex clustering (every vertex snaps to the
// first vertex met in its `cell`, triangles that fold flat are dropped), the
// way a mesh simplifier's quick level does it (Rossignac-Borrel). The outline
// moves at most a cell. The copy is drawn only by the sun's shadow camera
// (SHADOW_LAYER); the full mesh stops casting.
export const SHADOW_LAYER = 8; // 5 FX_LAYER, 6 GROUND_PROJECTION_LAYER, 7 NAME_LABEL_LAYER
// The default cell (the mesh's own units: a rig's metres): the outline moves at most this.
export const SHADOW_CELL = 0.03;

const SURFACE = new Set(["position", "uv", "uv1", "uv2", "color"]);

// The summed area of an index's triangles.
function coverOf(position, index) {
  let sum = 0;
  for (let i = 0; i + 2 < index.length; i += 3) {
    const a = index[i], b = index[i + 1], c = index[i + 2];
    const ux = position.getX(b) - position.getX(a), uy = position.getY(b) - position.getY(a), uz = position.getZ(b) - position.getZ(a);
    const vx = position.getX(c) - position.getX(a), vy = position.getY(c) - position.getY(a), vz = position.getZ(c) - position.getZ(a);
    sum += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
  }
  return sum / 2;
}

// The index of `geometry` clustered at `cell` (its own units), or null when
// that saves too little to be worth a second mesh.
export function clusteredIndex(geometry, cell, least = 0.8, keepCover = 0.98) {
  const position = geometry.attributes.position, index = geometry.index;
  if (!position || !index || !(cell > 0)) return null;
  const firstOf = new Map(), to = new Uint32Array(position.count);
  // Vertices a shader places apart (other bones, a hair shell's own offset)
  // or that face apart (a cloth's two sides) never merge, however near at
  // rest: within a cell only UVs and a normal's fine turn may differ.
  const apart = Object.entries(geometry.attributes).filter(([name]) => !SURFACE.has(name))
    .map(([name, attribute]) => [attribute, name === "normal" || name === "outlineSmooth" ? 1 : /share|weight/i.test(name) ? 4 : 1 / cell]);
  for (let v = 0; v < position.count; v++) {
    let key = Math.floor(position.getX(v) / cell) + "," + Math.floor(position.getY(v) / cell) + "," + Math.floor(position.getZ(v) / cell);
    for (const [attribute, steps] of apart)
      for (let k = 0; k < attribute.itemSize; k++) key += "," + Math.round(attribute.getComponent(v, k) * steps);
    let first = firstOf.get(key);
    if (first === undefined) firstOf.set(key, first = v);
    to[v] = first;
  }
  const kept = [], seen = new Set();
  for (let i = 0; i + 2 < index.count; i += 3) {
    const a = to[index.getX(i)], b = to[index.getX(i + 1)], c = to[index.getX(i + 2)];
    if (a === b || b === c || a === c) continue;
    // A triangle met twice (folded onto one already kept, same winding) is kept once.
    const key = a < b && a < c ? `${a},${b},${c}` : b < c ? `${b},${c},${a}` : `${c},${a},${b}`;
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(a, b, c);
  }
  if (kept.length > index.count * least) return null;
  // Thin sheets (hair cards, sleeves) lose cover when clustered: light would show through.
  if (coverOf(position, kept) < coverOf(position, index.array) * keepCover) return null;
  const Type = position.count > 65535 ? Uint32Array : Uint16Array;
  return new THREE.BufferAttribute(new Type(kept), 1);
}

// A shadow-only copy of `object` drawn from its clusteredIndex at `cell`: it
// shares the geometry's attributes (a placed mesh gets its own placed depth
// material); the original stops casting. Returns the copy (the caller places
// it as it places the original and disposes its geometry), or null.
export function shadowProxy(object, cell, contour = null) {
  if (!object.castShadow || !object.geometry) return null;
  const index = contour && cell > 0 ? new THREE.BufferAttribute(contour, 1) : clusteredIndex(object.geometry, cell);
  if (!index) return null;
  const geometry = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(object.geometry.attributes)) geometry.setAttribute(name, attribute);
  geometry.setIndex(index);
  geometry.boundingSphere = object.geometry.boundingSphere;
  geometry.boundingBox = object.geometry.boundingBox;
  // A plain material with the original's sides (the shadow pass reads only
  // those from it); never drawn in colour (SHADOW_LAYER).
  const proxy = new THREE.Mesh(geometry, proxyMaterial(object.material));
  proxy.name = `${object.name || "mesh"} shadow`;
  proxy.castShadow = true;
  proxy.receiveShadow = false;
  proxy.frustumCulled = object.frustumCulled;
  proxy.matrixAutoUpdate = object.matrixAutoUpdate;
  proxy.userData.placed = object.userData.placed;
  // A placed mesh's depth material is its own (placed-vertices.js).
  proxy.customDepthMaterial = proxy.userData.placed ? placedAs(new THREE.MeshDepthMaterial(), proxy) : object.customDepthMaterial;
  proxy.customDistanceMaterial = object.customDistanceMaterial;
  proxy.userData.shadowProxy = true;
  proxy.layers.set(SHADOW_LAYER);
  object.castShadow = false;
  return proxy;
}

const shared = new Map();
const proxyMaterial = (m) => {
  const key = m.side + ":" + m.shadowSide;
  if (!shared.has(key)) shared.set(key, new THREE.MeshBasicMaterial({ side: m.side, shadowSide: m.shadowSide, colorWrite: false, depthWrite: false }));
  return shared.get(key);
};

// The sun's shadow camera sees what `camera` sees plus the proxies.
export function seeShadowProxies(shadowCamera, camera) {
  shadowCamera.layers.mask = camera.layers.mask | (1 << SHADOW_LAYER);
}

// Intersect the path of an offscreen caster, swept along the sunlight,
// with the six extended camera planes. No terrain-height assumption or
// distance cutoff. A shadow across a valley must survive both.
export function shadowReaches(view, sphere, sun) {
  const e = sun.matrixWorld.elements;
  let enter = 0, exit = Infinity;
  for (let i = 0; i < 6; i++) {
    const plane = view.planes[i], normal = plane.normal;
    const depth = plane.distanceToPoint(sphere.center) + sphere.radius + .5;
    const towardLight = normal.x * e[8] + normal.y * e[9] + normal.z * e[10];
    if (towardLight > 0) exit = Math.min(exit, depth / towardLight);
    else if (towardLight < 0) enter = Math.max(enter, depth / towardLight);
    else if (depth < 0) return false;
    if (enter > exit) return false;
  }
  return true;
}

// A live batch has one set of streaming attributes shared by both draws.
// Keep the sun's members first, in order, so its depth draw can skip the
// distant suffix. Only the designated camera uses that shorter range.
export function liveShadowRange(mesh, tail) {
  const layers = mesh.layers.mask;
  let sun = null, count = 0, full = 0;
  mesh.onBeforeShadow = (renderer, object, camera, shadowCamera) => {
    full = mesh.count;
    if (sun && sun === shadowCamera) mesh.count = count;
  };
  mesh.onAfterShadow = () => { mesh.count = full; };
  return (camera, records, n) => {
    sun = camera;
    count = n;
    mesh.layers.mask = layers;
    // See-through draws need their own back-to-front order.
    if (!sun || mesh.material.transparent) return;
    count = 0;
    let inCamera = false;
    for (let i = 0; i < n; i++) {
      const item = records[i];
      inCamera ||= item.inCamera;
      if (item.inSun) records[count++] = item;
      else tail.push(item);
    }
    // A whole batch behind the camera can still cast into the view.
    // Keep it on the sun's layer without drawing it a second time in colour.
    if (!inCamera && (sun.layers.mask & layers) && sun.layers.isEnabled(SHADOW_LAYER))
      mesh.layers.set(SHADOW_LAYER);
    for (let i = 0; i < tail.count; i++) records[count + i] = tail.items[i];
    tail.clear();
  };
}
