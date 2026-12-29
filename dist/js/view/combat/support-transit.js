import * as THREE from "three";
import { smooth } from "../../engine/lib/math/scalar.js";
import { settings } from "../../rules/settings/settings.js";
import { supportCoverSpecs } from "../../rules/combat/support-cover.js";
import { comet } from "./apostle-dive.js";
import { returnGate, drawGate } from "./warp-gate.js";

const UP = new THREE.Vector3(0, 0, 1);

// Four simultaneous drops. A drop can overlap the spent weapon it replaces.
// The existing dive wake and return gate keep the same shading at both scales.
export class SupportTransit {
  constructor(combat, scene, players, deliveries) {
    this.combat = combat;
    this.wakes = [];
    this.tails = [];
    this.next = 0;
    this.gates = [];
    for (let i = 0; i < players; i++) {
      const wake = comet(this.wakes[0]?.geometry);
      wake.visible = false;
      this.wakes.push(wake);
      // Simultaneous arrivals share the shape but use independent clocks.
      const tail = comet(wake.geometry);
      tail.visible = false;
      this.tails.push(tail);
      scene.add(wake, tail);
    }
    // Several guns can empty as the last pack leaves its pod. Reserve one
    // aperture per recoverable model, excluding the fixed supply sites.
    let count = deliveries.filter(d => d.pod && !d.call.reinforce).length;
    for (const [,spec] of supportCoverSpecs(combat.ai.map)) if (spec.sentry) count++;
    for (let i = 0; i < count; i++) this.gates.push({ gate: returnGate(scene, 1.55) });
  }
  fall(position, time, width) {
    if (this.next === this.wakes.length || settings.general.motionSicknessRelief) return;
    const wake = this.wakes[this.next++];
    wake.visible = true;
    wake.position.copy(position);
    wake.position.y += .69;
    wake.scale.set(width, .88, width);
    const u = wake.material.uniforms;
    u.tint.value.setHex(0xff9c46);
    u.drive.value = .68 + .32 * time;
    u.travel.value = 5 * time * time;
    // A worker snapshot can reach zero before the placement event. Hold
    // the wake through that sample and let the impact tail take it over.
    u.intensity.value = smooth(0, .18, time) * (1 - .21 * smooth(.96, 1, time));
  }
  impact(at) {
    const view = this.combat.grenades.view;
    view.fx.particles.slam(at, view.slope(at));
    // At arm's length the housing can cross the camera in a single frame.
    // The trailing air catches it, spreads and gutters out above the ground.
    if (settings.general.motionSicknessRelief) return;
    const tail = this.tails.find(m => !m.visible);
    if (!tail) return;
    tail.visible = true;
    tail.position.copy(at);
    tail.position.y += .43;
    tail.age = 0;
    tail.material.uniforms.tint.value.setHex(0xff9951);
    tail.material.uniforms.drive.value = 1;
    this.trail(tail, 0);
  }
  trail(tail, dt) {
    const t = Math.min(1, (tail.age += dt) / .186);
    tail.visible = t < 1;
    const w = 1 + .59 * Math.sin(2.25 * t);
    tail.scale.set(w, .064 + .8 * (1-t)**3, w);
    tail.material.uniforms.travel.value = 5 + .95 * t;
    tail.material.uniforms.intensity.value = .79 * (1-t)**1.52;
  }
  cancel(object) {
    for (const rec of this.gates) if (rec.object === object) {
      rec.gate.visible = false;
      rec.object = null;
    }
  }
  recall(object, packs) {
    const at = object.position, view = this.combat.grenades.view;
    if (this.gates.some(entry => entry.object === object)) return;
    const rec = this.gates.find(entry => !entry.object);
    const gate = rec.gate;
    rec.time = 0;
    rec.object = object;
    rec.packs = packs;
    rec.height = at.y;
    gate.quaternion.setFromUnitVectors(UP, view.slope(at));
    gate.position.copy(at);
    gate.position.y += .09;
    drawGate(gate, 0, .035);
    this.combat.ai.audioView?.cue("tool:dispatch", { at: gate.position });
  }
  update(dt) {
    while (this.next) this.wakes[--this.next].visible = false;
    for (const tail of this.tails) if (tail.visible) {
      this.trail(tail, dt);
    }
    for (const rec of this.gates) {
      if (!rec.object) continue;
      const { gate, object, packs, time } = rec;
      const t = rec.time += dt;
      const pulse = smooth(0, .18, t) * (1 - smooth(.57, .82, t));
      drawGate(gate, t, pulse, pulse * smooth(.04, .39, t));
      const h = Math.min(1, Math.max(0, (t - .21) / .35));
      // Weight comes off the feet before free fall. The solid never shrinks.
      const lift = .13 * smooth(.065, .25, t) - 3.1 * h * h;
      object.position.y = rec.height + lift;
      object.updateMatrix();
      if (packs) for (const pack of packs) if (pack.visible)
        pack.position.lerp(object.position, 1 - Math.exp(-15 * dt));
      if (time < .34 && t >= .34) this.combat.ai.audioView?.cue("warp:pass", { at: gate.position });
      if (t >= .56) {
        object.visible = false;
        if (packs) for (const pack of packs) pack.visible = false;
      }
      if (t >= .82) rec.object = rec.packs = null;
    }
  }
  dispose() {
    this.wakes[0]?.geometry.dispose();
    for (const mesh of [...this.wakes, ...this.tails]) {
      mesh.removeFromParent();
      mesh.material.dispose();
    }
    for (const { gate: mesh } of this.gates) {
      mesh.removeFromParent();
      mesh.material.dispose();
      mesh.geometry.dispose();
    }
  }
}
