import { EffectPool } from "../../engine/render/effect-batch.js";

const definitions = [];
const owners = new WeakMap();
const leases = new WeakMap();

function disposeObject(root) {
  const geometries = new Set(), materials = new Set();
  root.traverse(object => {
    if (!object.isSprite && object.geometry && !object.geometry.userData.shared) geometries.add(object.geometry);
    if (Array.isArray(object.material)) {
      for (const material of object.material) if (!material.userData.shared) materials.add(material);
    } else if (object.material && !object.material.userData.shared) materials.add(object.material);
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
}

// prepared(objects, raid): run once on a pool's objects at load, before the
// warmup compiles them (e.g. held weapons take the player's occlusion
// materials). It may return a promise: the loading draws wait for it (the
// item cards' pictures), so what it paints is uploaded there, not in play.
export function defineRuntimeObject(capacity, build, { reset, dispose = disposeObject, warm = true, warmAll = false, prepared = null } = {}) {
  const definition = { capacity, build, reset, dispose, warm, warmAll, prepared };
  definitions.push(definition);
  return definition;
}

export function prepareRuntimeObjects(scene, warm, raid = null) {
  let pools = owners.get(scene);
  if (!pools) owners.set(scene, pools = new Map());
  const ready = [];
  for (const definition of definitions) {
    if (pools.has(definition)) continue;
    const reserve = typeof definition.capacity === "function" ? definition.capacity(raid) : definition.capacity;
    const pool = new EffectPool(definition.build, reserve, { fixed: true });
    const objects = pool.free.slice();
    pools.set(definition, { pool, objects });
    for (const object of objects) leases.set(object, { pool, definition, active: false });
    ready.push(definition.prepared?.(objects, raid));
    if (!definition.warm) continue;
    if (definition.warmAll) for (const object of objects) warm.add(object);
    else if (objects.length) warm.add(objects[0]);
  }
  return Promise.all(ready);
}

export function runtimeObjectsPrepared(scene) { return owners.has(scene); }

export function runtimeObjectRoots(scene) {
  return [...(owners.get(scene)?.values() ?? [])].flatMap(({ objects }) => objects);
}

export function acquireRuntimeObject(scene, definition) {
  const object = owners.get(scene)?.get(definition)?.pool.take() ?? null;
  if (object) leases.get(object).active = true;
  return object;
}

export function releaseRuntimeObject(object) {
  const lease = leases.get(object);
  if (!lease?.active) return false;
  object.removeFromParent();
  lease.definition.reset?.(object);
  lease.active = false;
  lease.pool.release(object);
  return true;
}

export function disposeRuntimeObjects(scene) {
  const pools = owners.get(scene);
  if (!pools) return;
  owners.delete(scene);
  for (const [definition, { objects }] of pools) for (const object of objects) {
    object.removeFromParent();
    definition.dispose(object);
    leases.delete(object);
  }
}
