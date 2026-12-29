import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// Explicit provenance: only the original bodies created by trunkPile qualify.
// Clones, similarly shaped meshes and later additions never enter this registry.
const authoredPiles = new WeakMap();
export function registerAuthoredLogPile(pile, logs) {
  authoredPiles.set(pile, logs.map(log => ({
    log, geometry: log.geometry, materials: [...log.material],
  })));
}

export function batchAuthoredLogPiles(root, protectedObjects) {
  const piles = [], uses = new Map();
  root.traverse(object => {
    if (object.geometry) uses.set(object.geometry, (uses.get(object.geometry) || 0) + 1);
  });
  function collect(object, held = false) {
    held ||= protectedObjects.has(object);
    if (!held && authoredPiles.has(object)) piles.push(object);
    for (const child of object.children) collect(child, held);
  }
  collect(root);
  const callbacks = ["onBeforeRender", "onAfterRender", "onBeforeShadow", "onAfterShadow"];
  const state = ["castShadow", "receiveShadow", "visible", "frustumCulled", "renderOrder"];
  for (const pile of piles) {
    const records = authoredPiles.get(pile), first = records[0]?.log;
    if (records.length < 2 || !pile.isGroup || pile._listeners) continue;
    const valid = records.every(({log, geometry, materials}) => {
      const groups = geometry.groups, attributes = geometry.attributes;
      return log.parent === pile && Object.getPrototypeOf(log) === THREE.Mesh.prototype &&
        !protectedObjects.has(log) && !log.children.length && !log.animations.length &&
        !log._listeners && !Object.keys(log.userData).length &&
        log.geometry === geometry && uses.get(geometry) === 1 &&
        !geometry._listeners && !Object.keys(geometry.userData).length && !geometry.morphTargetsRelative &&
        !Object.keys(geometry.morphAttributes).length &&
        !log.morphTargetInfluences && !log.morphTargetDictionary &&
        !log.customDepthMaterial && !log.customDistanceMaterial &&
        callbacks.every(key => log[key] === THREE.Object3D.prototype[key]) &&
        log.raycast === THREE.Mesh.prototype.raycast &&
        log.matrixAutoUpdate && log.matrixWorldAutoUpdate &&
        log.scale.x === 1 && log.scale.y === 1 && log.scale.z === 1 &&
        state.every(key => log[key] === first[key]) && log.layers.mask === first.layers.mask &&
        Array.isArray(log.material) && log.material.length === 3 &&
        log.material.every((material, i) => material === materials[i] &&
          material === first.material[i] && material.isMeshStandardMaterial &&
          !material.transparent && material.opacity === 1 && material.depthWrite &&
          material.onBeforeRender === THREE.Material.prototype.onBeforeRender &&
          material.onBeforeCompile === THREE.Material.prototype.onBeforeCompile &&
          material.customProgramCacheKey === THREE.Material.prototype.customProgramCacheKey) &&
        materials[1] === materials[2] &&
        geometry.index?.count === 120 && geometry.index.itemSize === 1 &&
        !geometry.index.normalized &&
        geometry.drawRange.start === 0 && geometry.drawRange.count === Infinity &&
        groups.length === 2 && groups[0].start === 0 && groups[0].count === 60 &&
        groups[0].materialIndex === 0 && groups[1].start === 60 &&
        groups[1].count === 60 && groups[1].materialIndex === 1 &&
        Object.keys(attributes).length === 3 &&
        ["position", "normal", "uv"].every(name => {
          const attribute = attributes[name];
          return attribute?.isBufferAttribute && !attribute.isInterleavedBufferAttribute &&
            attribute.array instanceof Float32Array && !attribute.normalized &&
            attribute.itemSize === (name === "uv" ? 2 : 3) && attribute.count === 64;
        });
    });
    if (!valid) continue;
    for (const {log} of records) log.updateMatrix();
    if (records.some(({log}) => !log.matrix.elements.every(Number.isFinite) ||
        log.matrix.determinant() <= 0)) continue;
    // Bake only the direct child's transform. The pile (including truck-load
    // nonuniform scale) and all room/building ancestry remain intact.
    const geometries = records.map(({log, geometry}) => geometry.clone().applyMatrix4(log.matrix));
    const merged = mergeGeometries(geometries, false);
    for (const geometry of geometries) geometry.dispose();
    if (!merged) continue;
    // Concatenated original groups would still issue two draws per log. Move
    // complete triangles into one bark range and one cap range instead.
    const indices = [], index = merged.index;
    for (const start of [0, 60])
      for (let body = 0; body < records.length; body++)
        for (let i = start; i < start + 60; i++) indices.push(index.getX(body * 120 + i));
    merged.setIndex(indices);
    merged.clearGroups();
    merged.addGroup(0, records.length * 60, 0);
    merged.addGroup(records.length * 60, records.length * 60, 1);
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, first.material);
    mesh.name = "Authored log pile bodies";
    for (const key of state) mesh[key] = first[key];
    mesh.layers.mask = first.layers.mask;
    // Keep the three-slot material array: generic scenery batching excludes it.
    pile.add(mesh);
    for (const {log, geometry} of records) {
      log.removeFromParent();
      geometry.dispose(); // Individually owned; cached materials are never disposed.
    }
    authoredPiles.delete(pile);
  }
}
