import * as THREE from "three";
import { CALLS } from "../../content/calls.js";
import { GroundDecalBatch } from "../../engine/render/ground-projection.js";

const MARK = { color: new THREE.Color(0xff4a5c), from: 0.08, to: 1, size: 0.5, grow: 0.7 };
export const SALVO_MARKS = Object.values(CALLS).reduce((n, call) => n + (call.marks?.count ?? 0), 0);

// The fleet shadows already project onto the terrain. Stamp all players'
// warnings into the same pass so a growing light follows the slope too.
export class SupportMarks extends GroundDecalBatch {
  constructor(scene, texture, players = 1) {
    super(scene, new THREE.MeshBasicMaterial({ map: texture, transparent: true,
      depthWrite: false, blending: THREE.AdditiveBlending }), players * SALVO_MARKS, { fixed: true, order: 2 });
    this.mesh.name = "Salvo warnings";
  }
  update(casts) {
    this.clear();
    for (const c of casts) {
      if (!c.call.marks) continue;
      for (const shell of c.shells) {
        if (shell.lit === undefined || c.age < shell.lit || c.age >= shell.time) continue;
        const e = ((c.age - shell.lit) / (shell.time - shell.lit)) ** 2;
        this.stamp(shell.at, shell.blast.radius * MARK.size * (MARK.grow + (1 - MARK.grow) * e),
          MARK.color, MARK.from + (MARK.to - MARK.from) * e);
      }
    }
    this.flush();
  }
}
