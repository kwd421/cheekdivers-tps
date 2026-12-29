// A small raid world with vehicles on their wheels in physics, as a raid has
// them (rules/simulation/create-simulation.js): WorldQuery from map roots,
// the raid's physics world, every wheeled vehicle attached. step() is the
// raid's fixed step (call it before the frame's rules, as Lifecycle does);
// dispose() gives its Jolt memory back (Jolt's heap is fixed: a test file
// that builds many worlds frees each when done).
import * as THREE from "three";
import { loadPhysics } from "../../../dist/js/engine/physics.js";
import { RaidPhysics } from "../../../dist/js/rules/game/raid-physics.js";
import { WorldQuery } from "../../../dist/js/view/game/world-query.js";
import { attachVehicles } from "../../../dist/js/rules/game/vehicle-body.js";

export const DT = 1 / 60;

// cars: [{ spec, at: [x, z, yaw] }]; colliders: WorldQuery.addCollider records.
export async function vehicleWorld({ cars, height = () => 0, colliders = [], size = 400 }) {
  await loadPhysics();
  const root = new THREE.Group();
  for (const { spec, at: [x, z, yaw = 0] } of cars) {
    const car = new THREE.Group();
    car.userData.vehicle = spec;
    car.position.set(x, height(x, z), z);
    car.rotation.y = yaw;
    root.add(car);
  }
  const query = new WorldQuery({ root, width: size, depth: size, height, colliders: [] });
  for (const c of colliders) query.addCollider(c);
  const raid = new RaidPhysics({ width: size, depth: size, height }, query);
  query.physics = raid;
  attachVehicles(query.vehicles, raid.physics);
  const life = { alpha: 1 };
  return { query, raid, vehicles: query.vehicles, step: () => raid.fixedUpdate(DT, life), dispose: () => raid.onDestroy() };
}
