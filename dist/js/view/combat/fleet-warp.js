import * as THREE from "three";
import { WarpGate, GATE } from "./warp-gate.js";
import { WarpTube } from "./warp-tube.js";
import { WarpHull, SHIP } from "./warp-hull.js";

// A ship's warp-in for fleet-shadows.js, after the Fatima teaser PV's
// escorts (1:59.3-2:01.5, looked over frame by frame at 24 fps 2026-11-10;
// user: the gate opens, a cylinder flickers out of it like a sound
// visualiser's bars, and as it goes the ship is pushed out of the gate),
// laid on the ground with the fleet's shadows; k the time from the beat:
const outCubic = (u) => 1 - (1 - u) ** 3;
const outBack = (u) => 1 + 2.7 * (u - 1) ** 3 + 1.7 * (u - 1) ** 2;
const clamp = (u) => Math.min(1, Math.max(0, u));

export class FleetWarp {
  // shadow: a ship's shadow opacity (fleet-shadows.js), its black frames'.
  constructor(shadow, renderer = null) {
    this.gate = new WarpGate(renderer);
    this.tube = new WarpTube();
    this.hull = new WarpHull(shadow);
  }
  build(group, geometry, texture) {
    const w = {};
    const add = (g, material, order) => {
      const mesh = new THREE.Mesh(g, material);
      mesh.renderOrder = order;
      mesh.frustumCulled = false;
      group.add(mesh);
      return mesh;
    };
    this.gate.build(w, add);
    this.tube.build(w, add);
    this.hull.build(w, add, geometry, texture);
    return w;
  }
  reset(w, s, flagship, ship) {
    w.flagship = flagship;
    w.width = s.size * ship[5];
    this.gate.reset(w, s);
    this.tube.reset(w, s);
    w.lit = SHIP.start + SHIP.lag + (flagship ? SHIP.flagship : SHIP.escort) + SHIP.hold;
    this.hull.reset(w, s, ship);
  }
  // k: seconds from the ship's beat. Returns how far its shadow has come in (0-1).
  update(w, s, k) {
    const push = w.flagship ? SHIP.flagship : SHIP.escort, lit = w.lit;
    const open = k < GATE.open * 0.4 ? outBack(clamp((k - GATE.open) / (-GATE.open * 0.6))) : k < lit ? 1 : 1 - outCubic(clamp((k - lit) / GATE.close));
    const on = k >= GATE.open && k < lit + GATE.close;
    this.gate.update(w, k, open, on);
    this.tube.update(w, k, SHIP.start + SHIP.lag);
    return this.hull.update(w, s, k, push);
  }
  // Meshes of the warp's programs (support-calls-view.js warms them at loading).
  warmMeshes(texture) {
    return [...this.gate.warmMeshes(), ...this.hull.warmMeshes(texture, this.gate.flat), ...this.tube.warmMeshes(this.gate.flat)];
  }
  dispose() {
    this.gate.dispose();
    this.tube.dispose();
    this.hull.dispose();
  }
}
