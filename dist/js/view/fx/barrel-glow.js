import * as THREE from "three";
import { defineRuntimeObject } from "../core/runtime-objects.js";
import { glowing } from "../../engine/core/bloom-pipeline.js";
import { BARREL_GLOWS } from "../../content/combat/barrel-glows.js";

// A heavy gun's barrel heating before its shot (rangeAttack `glow`, its look
// content/combat/barrel-glows.js): a red skin over the barrel, brightest at
// the muzzle and fading back along it, that grows longer, brighter and
// hotter in colour over the windup k (0..1), and a soft light at the mouth.
// It hangs from the gun's muzzle point (the barrel lies along its -z), so it
// turns with the turret, and it takes the depth test as the barrel does: a
// wall or the player before it hides it. Pooled: made at load.
const SOFT = (() => {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d"), g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.3, "rgba(255,255,255,0.45)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
// A tube one metre long from z 0 back to z -1, opaque (vertex alpha) at the
// muzzle and fading out at its far end.
const TUBE = (() => {
  const geometry = new THREE.CylinderGeometry(1, 1, 1, 14, 4, true).translate(0, .5, 0).rotateX(-Math.PI / 2);
  const z = geometry.attributes.position, rgba = new Float32Array(z.count * 4);
  for (let i = 0; i < z.count; i++) rgba.set([1, 1, 1, (1 + z.getZ(i)) ** 1.5], i * 4);
  geometry.setAttribute("color", new THREE.BufferAttribute(rgba, 4));
  return geometry;
})();
const cold = new THREE.Color(), hot = new THREE.Color();
// Its bloom (engine/core/bloom-pipeline.js), as a beam warning's core blooms.
const BLOOM = 1.4;

// Painted over (normal blending), so it reads red on a bright ground or sky
// too; only the small core at the mouth adds light.
const sprite = (blending) => new THREE.Sprite(new THREE.SpriteMaterial({ map: SOFT, transparent: true, depthWrite: false,
  blending, toneMapped: false }));

class BarrelGlow {
  constructor(root) {
    this.skin = new THREE.Mesh(TUBE, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false,
      toneMapped: false }));
    this.halo = sprite(THREE.NormalBlending);
    this.core = sprite(THREE.AdditiveBlending);
    this.halo.position.z = this.core.position.z = 0.05;
    this.parts = [this.skin, this.halo, this.core];
    for (const part of this.parts) glowing(part, BLOOM);
    root.add(...this.parts);
    this.hide();
  }
  hide() { for (const part of this.parts) part.visible = false; }
  // look: a BARREL_GLOWS name; k: the windup, 0..1.
  update(name, k) {
    const look = BARREL_GLOWS[name];
    if (!look) return this.hide();
    const heat = Math.min(1, Math.max(0, k)), color = cold.set(look.cold).lerp(hot.set(look.hot), heat);
    for (const part of this.parts) part.visible = true;
    this.skin.scale.set(look.radius, look.radius, look.length * (look.start + (1 - look.start) * heat));
    this.skin.material.color.copy(color);
    this.skin.material.opacity = 0.55 + 0.45 * heat;
    this.halo.material.color.copy(color);
    this.halo.material.opacity = 0.3 + 0.4 * heat;
    this.halo.scale.setScalar(look.tip * (0.4 + 0.6 * heat));
    this.core.material.color.copy(color).multiplyScalar(heat ** 2);
    this.core.scale.setScalar(look.tip * 0.35);
  }
}

export const barrelGlows = defineRuntimeObject(8, () => {
  const root = new THREE.Group();
  root.userData.glow = new BarrelGlow(root);
  return root;
}, { reset: root => root.userData.glow.hide() });
