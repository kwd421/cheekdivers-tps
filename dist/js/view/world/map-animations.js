import { mapRotationStep, rainFall, rainWrap } from "./map-animation-rules.js";
// A map's moving parts (map.animated), advanced by the frame's dt: harbor
// beacons, water wheels, clinic rain, the sawmill river's wave sim.
export function animateMap(map, dt, raid) {
  let waterSteps;
  for (const animation of map.animated || []) {
    if (animation.type === "water") {
      waterSteps ??= new Set();
      if (waterSteps.has(animation.step)) continue;
      waterSteps.add(animation.step);
      animation.step(dt, raid);
    }
    if (animation.type === "figure") animation.step(dt);
    if (animation.type === "beacon") animation.object.rotation.y += mapRotationStep(animation.type, dt);
    if (animation.type === "wheel") animation.object.rotation.z += mapRotationStep(animation.type, dt);
    if (animation.type === "beacon" || animation.type === "wheel") animation.object.updateMatrix();
    if (animation.type === "rain") {
      const matrices = animation.object.instanceMatrix.array;
      for (let i = 13; i < matrices.length; i += 16) {
        matrices[i] = rainFall(matrices[i], dt);
        if (rainWrap(matrices[i])) matrices[i] += 24;
      }
      animation.object.instanceMatrix.needsUpdate = true;
    }
  }
}
