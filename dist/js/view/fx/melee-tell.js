import * as THREE from "three";
import { defineRuntimeObject } from "../core/runtime-objects.js";
import { preparedInWorld } from "../core/world-marks.js";

// An enemy's melee windup tell (ours, user 2026-11-05: red, plain to see, on
// the body): over the windup k (0..1) a red four-point star flashes at its
// chest, on a red glow. It flares at k 0, 0.45 and 0.8, each flare quicker
// and bigger than the last, the last staying lit to the swing; between flares
// it twinkles, turning a little. A dark star under it keeps the red edge on
// a bright floor; a white heart burns at the peaks.
// Overlay sprites (no depth test), so it reads behind cover and from behind;
// in third person they stand in the world (core/world-marks.js), LIFT m before
// the chest or muzzle they mark.
const RED = new THREE.Color("#ff2b2b"), DARK = new THREE.Color("#5a0610"), HEART = new THREE.Color("#ffe8e4");
const FLARES = [[0, 0.09, 0.7], [0.45, 0.07, 0.85], [0.8, 0.2, 1]];
const LIFT = 0.6;
const STAR = 1.1, GLOW = 2.2;

const texture = (paint) => {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  paint(c.getContext("2d"));
  return new THREE.CanvasTexture(c);
};
const SOFT = texture((ctx) => {
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.35, "rgba(255,255,255,0.4)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
});
const STAR_MAP = texture((ctx) => {
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4, r = i % 2 ? 7 : 31;
    ctx.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
  }
  ctx.fill();
});
const createSprite = (map, add, order) => {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, depthTest: false,
    blending: add ? THREE.AdditiveBlending : THREE.NormalBlending }));
  s.renderOrder = order;
  return s;
};

class MeleeTell {
  constructor(scene) {
    this.glow = createSprite(SOFT, true, 12);
    this.under = createSprite(STAR_MAP, false, 13);
    this.star = createSprite(STAR_MAP, false, 14);
    this.heart = createSprite(STAR_MAP, true, 15);
    this.glow.material.color.copy(RED);
    this.under.material.color.copy(DARK);
    this.star.material.color.copy(RED);
    this.heart.material.color.copy(HEART);
    this.all = [this.glow, this.under, this.star, this.heart];
    for (const o of this.all) { o.visible = false; scene.add(o); }
  }
  hide() { for (const o of this.all) o.visible = false; }
  // at: the chest (world); k: windup 0..1.
  update(at, k) {
    let flare = 0;
    for (const [from, width, peak] of FLARES) {
      if (k < from) continue;
      const q = (k - from) / width;
      flare = Math.max(flare, from === 0.8 ? peak * (q < 1 ? q : 1) : peak * Math.exp(-q * q));
    }
    const twinkle = 0.5 + 0.5 * Math.sin(Math.PI * 2 * (3 * k + 5 * k * k)),
      lit = Math.max(flare, 0.35 + 0.15 * twinkle), spin = 0.5 * k + 0.08 * Math.sin(k * 23);
    for (const o of this.all) { o.visible = true; o.position.copy(at); }
    this.glow.scale.setScalar(GLOW * (0.6 + 0.4 * lit));
    this.glow.material.opacity = 0.55 * lit;
    this.star.scale.setScalar(STAR * lit);
    this.under.scale.setScalar(STAR * lit * 1.3);
    this.heart.scale.setScalar(STAR * lit * 0.45);
    this.heart.material.opacity = Math.min(1, flare * 1.2);
    this.star.material.rotation = this.under.material.rotation = this.heart.material.rotation = spin;
  }
}

export const meleeTells = defineRuntimeObject(raid => Math.max(24, (raid?.ai.enemies.length ?? 0) + (raid?.ai.view.spawnModels?.capacity ?? 0)), () => {
  const root = new THREE.Group();
  root.userData.tell = new MeleeTell(root);
  return root;
}, { reset: root => root.userData.tell.hide(), prepared: preparedInWorld(LIFT) });
