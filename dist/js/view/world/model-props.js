import * as THREE from "three";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";
import { gltfLoader } from "../../engine/render/gltf-loader.js";
import { createModelLod, installPartLods, mergeByMaterial, modelLevels, registerInstanceCell } from "../../engine/render/model-lod.js";
import { celShade } from "../actors/sd-toon.js";
import { attachOutlines } from "../../engine/render/actors/outline.js";
import { freezeLateChild } from "../../engine/core/static-world.js";
import { applyLateSceneLook } from "../../engine/core/scene-look.js";
import { registerModelSlotFiller } from "../../engine/world/model-slots.js";
import { rigVehicle } from "./vehicle-rig.js";
import { finishModel } from "./machine-finish.js";

// Props and weapons modelled (GLB) rather than built from boxes. A map places
// one with modelProp() while it builds, as it does a crate: the group and its
// collider exist at once, the model fills it when its GLB has parsed (raids
// wait for that before their render warmup: modelPropsReady). Every copy
// shares the GLB's geometry, materials and textures. A GLB whose nodes are
// named *_LOD0, *_LOD1… is drawn as a THREE.LOD: level n from lod[n] metres
// from the camera (several stems: each under its own node, switched together,
// model-lod.js installPartLods). The gameplay camera sits ~35 m from the player and the
// view's far edge ~45 m, so LOD1 starts at 60 m: everything on screen at the
// default zoom is LOD0 (at 18 m every prop showed its LOD1). merge: its
// meshes that share a material are drawn as one (a static prop built of
// many parts, none looked up by name; far fewer draw calls). A skinned GLB
// gets its own bones per copy, and its clips go to its vehicle rig.
import { MODEL_PRELOADS } from "../../content/world/model-preloads.js";
import { MODEL_PROPS } from "../../content/world/model-props.js";
export { MODEL_PROPS };

const templates = new Map(), waiting = new Map();
const pending = new Map();
const instances = new WeakMap();
// Groups filling a model slot (fillModelSlots), placed whole before they fill.
const slotFills = new WeakSet();
// Runtime models plus every model already placed under root.
export function modelPropIds(root, runtime = MODEL_PRELOADS) {
  const ids = new Set(runtime);
  root?.traverse(o => { if (o.userData.modelPropId) ids.add(o.userData.modelPropId); });
  return [...ids];
}
export function modelPropsReady(root, runtime) {
  return Promise.all(modelPropIds(root, runtime).map(loadModelProp));
}
function loadModelProp(id) {
  const spec = MODEL_PROPS[id];
  if (!spec) throw new Error(`Unknown model prop: ${id}`);
  if (!pending.has(id)) pending.set(id,
    gltfLoader().loadAsync(spec.url).then((gltf) => {
      // Read before a merge folds the nodes away.
      const sockets = socketsIn(gltf.scene, spec.scale);
      const partsScene = gltf.scenes.find((scene) => scene.name === "WallRun");
      for (const scene of partsScene ? [gltf.scene, partsScene] : [gltf.scene]) {
        if (spec.finish) finishModel(scene, spec.finish);
        celShade(scene);
        if (scene === gltf.scene && spec.merge) mergeByMaterial(scene);
        scene.traverse((o) => {
          if (!o.isMesh) return;
          o.castShadow = o.receiveShadow = true;
          o.geometry.userData.shared = true;
          o.material.userData.shared = true;
          for (const value of Object.values(o.material)) if (value?.isTexture) value.userData.shared = true;
        });
      }
      const levels = modelLevels(gltf.scene, false).get("") ?? [];
      let skinned = false;
      gltf.scene.traverse((o) => { skinned ||= Boolean(o.isSkinnedMesh); });
      const partLods = modelLevels(gltf.scene).size > 1;
      templates.set(id, { scene: gltf.scene, levels: levels.filter(Boolean), partLods, clips: gltf.animations, skinned,
        parts: partsScene && modelLevels(partsScene), sockets });
      for (const group of waiting.get(id) || []) fill(group, id);
      waiting.delete(id);
    }));
  return pending.get(id);
}

// A model's sockets: its empty nodes (no mesh below them) by name, where they
// stand in the model (times the prop's own scale), e.g. Grip_R and Grip_L on a
// held gun (view/actors/weapon-builders.js buildModelGun).
function socketsIn(scene, scale = [1, 1, 1]) {
  scene.updateMatrixWorld(true);
  const sockets = {}, at = new THREE.Vector3();
  scene.traverse((o) => {
    if (o === scene || !o.name || o.isMesh || o.isBone) return;
    let solid = false;
    o.traverse((child) => { solid ||= Boolean(child.isMesh); });
    if (solid) return;
    o.getWorldPosition(at);
    sockets[o.name] = [at.x * scale[0], at.y * scale[1], at.z * scale[2]];
  });
  return Object.keys(sockets).length ? sockets : null;
}

// A long instanced run culls and selects detail in local cells so the
// nearest panel cannot submit every panel around the compound at full detail.
function instanceCells(matrices, size) {
  if (!size) return [{ x: 0, z: 0, matrices }];
  const cells = new Map();
  for (const matrix of matrices) {
    const ix = Math.floor(matrix.elements[12] / size), iz = Math.floor(matrix.elements[14] / size), key = ix + ":" + iz;
    if (!cells.has(key)) cells.set(key, { x: (ix + .5) * size, z: (iz + .5) * size, matrices: [] });
    const cell = cells.get(key), local = matrix.clone();
    local.elements[12] -= cell.x;
    local.elements[14] -= cell.z;
    cell.matrices.push(local);
  }
  return cells.values();
}

function fill(group, id) {
  const { scene, levels, partLods, clips, skinned, parts, sockets } = templates.get(id);
  // Filled after its root was outlined (the GLB parsed late): outline it now.
  let outlined = group;
  while (outlined && !outlined.userData.outlineSkip) outlined = outlined.parent;
  const done = () => {
    group.userData.filled?.(sockets, clips);
    delete group.userData.filled;
    // A vehicle's wheels, doors and lamps (vehicle-rig.js), before its outlines.
    if (MODEL_PROPS[id].vehicle) rigVehicle(group, MODEL_PROPS[id].vehicle, clips);
    if (outlined) attachOutlines(group, outlined.userData.outlineSkip);
    applyLateSceneLook(group);
    // Late into a finalized map: freeze its nodes with the rest (a vehicle or
    // an animated model moves). A still slot fill arrives after its frozen
    // placeholder: it freezes as a whole (nothing else writes its transform).
    const live = Boolean(MODEL_PROPS[id].vehicle || skinned || clips.length);
    if (!live && slotFills.has(group) && group.parent && !group.parent.matrixAutoUpdate) freezeLateChild(group.parent, group);
    else for (const child of group.children) freezeLateChild(group, child, live);
  };
  if (instances.has(group)) {
    const { lod, instanceCellSize, instanceLod = lod } = MODEL_PROPS[id];
    for (const [name, matrices] of Object.entries(instances.get(group))) {
      if (!matrices.length) continue;
      for (const cell of instanceCells(matrices, instanceCellSize)) {
        const copies = parts.get(name).map((mesh) => {
          const batch = new THREE.InstancedMesh(mesh.geometry, mesh.material, cell.matrices.length);
          batch.name = mesh.name;
          batch.castShadow = batch.receiveShadow = true;
          cell.matrices.forEach((matrix, i) => batch.setMatrixAt(i, matrix));
          batch.computeBoundingSphere();
          batch.computeBoundingBox();
          registerInstanceCell(batch);
          return batch;
        });
        const detail = createModelLod(copies, instanceLod);
        detail.position.set(cell.x, 0, cell.z);
        group.add(detail);
      }
    }
    instances.delete(group);
    return done();
  }
  if (partLods) {
    const copy = scene.clone();
    installPartLods(copy, MODEL_PROPS[id].lod);
    group.add(copy);
    return done();
  }
  if (levels.length < 2) { group.add(skinned ? cloneSkinned(scene) : scene.clone()); return done(); }
  const copies = levels.map(level => {
    const copy = level.clone();
    copy.position.set(0, 0, 0);
    return copy;
  });
  group.add(createModelLod(copies, MODEL_PROPS[id].lod));
  done();
}

export function modelProp(parent, id, x, y, z, yaw = 0) {
  return placeProp(parent, id, x, y, z, yaw);
}

export function modelPropInstances(parent, id, x, y, z, parts) {
  return placeProp(parent, id, x, y, z, 0, parts);
}

function placeProp(parent, id, x, y, z, yaw, parts, slotScale = null, filled = null) {
  const group = new THREE.Group();
  if (filled) group.userData.filled = filled;
  group.name = id;
  group.userData.modelPropId = id;
  group.position.set(x, y, z);
  group.rotation.y = yaw;
  if (slotScale) slotFills.add(group);
  if (parts) instances.set(group, parts);
  else {
    if (MODEL_PROPS[id].scale) group.scale.set(...MODEL_PROPS[id].scale);
    if (slotScale) group.scale.multiply(slotScale);
    // hull: bodies and rays meet the model's own hull (content/world/collider-hulls.js).
    if (MODEL_PROPS[id].collider) group.userData.collider = { ...MODEL_PROPS[id].collider, ...(MODEL_PROPS[id].hull && { hull: id }) };
    if (MODEL_PROPS[id].vehicle) group.userData.vehicle = MODEL_PROPS[id].vehicle;
  }
  parent.add(group);
  if (templates.has(id)) fill(group, id);
  else {
    waiting.set(id, [...(waiting.get(id) || []), group]);
    // Also serves map review. The loading barrier still observes failures.
    loadModelProp(id).catch(() => {});
  }
  return group;
}

// Builders that Node tests also load (world/geometry, weapon models) cannot
// import GLBs: they leave userData.modelSlot = { id, scaleX } and call
// model-slots.js fillModelSlots, which this registers (optional scale [x,y,z]
// and offset [x,y,z] in the slot's frame, times the prop's own scale;
// filled(sockets, clips): the template's sockets and animations, now or on load).
function fillModelSlots(root) {
  const slots = [];
  root.traverse((o) => { if (o.userData.modelSlot) slots.push(o); });
  for (const o of slots) {
    const { id, scaleX = 1, scale = [scaleX, 1, 1], offset = [0, 0, 0], filled } = o.userData.modelSlot;
    delete o.userData.modelSlot;
    placeProp(o, id, ...offset, 0, undefined, new THREE.Vector3(...scale), filled);
  }
}
registerModelSlotFiller(fillModelSlots, Object.keys(MODEL_PROPS));
