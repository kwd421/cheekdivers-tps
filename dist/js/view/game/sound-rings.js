import { actorFrame } from "./actor-snapshot.js";
import * as THREE from "three";

// Tutorial aid (user 2026-11-05): in rooms marked showSound (map data) each
// step the player is heard taking (ai/system.js, with the planted foot) and
// each roll is drawn as a white ring spreading from their feet out to its
// hearing radius (crouch 2.2, walk 7, sprint 15, roll 9 m), so they see how
// far it carries.
const LIFE = 0.55, POOL = 10;
const ease = (t) => 1 - (1 - t) ** 3;

export class SoundRings {
  // inRoom(position): whether a point stands in a showSound room.
  constructor(scene, player, inRoom) {
    Object.assign(this, { player, inRoom });
    this.geometry = new THREE.RingGeometry(0.965, 1, 96).rotateX(-Math.PI / 2);
    this.rings = Array.from({ length: POOL }, () => {
      const mesh = new THREE.Mesh(this.geometry, new THREE.MeshBasicMaterial({
        color: "#ffffff", transparent: true, depthWrite: false, fog: false }));
      mesh.renderOrder = 9;
      mesh.visible = false;
      scene.add(mesh);
      return { mesh, age: LIFE, radius: 1 };
    });
  }
  onSound(event) {
    if (event.source === this.player && event.kind === "roll") this.step(event.radius);
  }
  step(radius) {
    if (!this.inRoom(actorFrame(this.player).position)) return;
    const ring = this.rings.find((r) => r.age >= LIFE) || this.rings.reduce((a, b) => (a.age > b.age ? a : b));
    const p = actorFrame(this.player).position;
    ring.mesh.position.set(p.x, p.y + 0.04, p.z);
    ring.radius = radius;
    ring.age = 0;
  }
  update(dt) {
    for (const r of this.rings) {
      r.mesh.visible = r.age < LIFE;
      if (!r.mesh.visible) continue;
      r.age += dt;
      const t = Math.min(1, r.age / LIFE);
      r.mesh.scale.setScalar(Math.max(0.05, r.radius * ease(t)));
      r.mesh.material.opacity = 0.7 * (1 - t);
    }
  }
  dispose() {
    for (const r of this.rings) { r.mesh.removeFromParent(); r.mesh.material.dispose(); }
    this.geometry.dispose();
  }
}
