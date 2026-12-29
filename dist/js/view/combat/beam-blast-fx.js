import * as THREE from "three";
import { MEDIA } from "../../content/fx/beam-media.js";
import { plasmaMaterial, RAMP } from "./beam-blast-shader.js";
import { beamHitMaterial, BEAM_HIT_LIFE } from "./beam-hit-shader.js";
import { glowing } from "../../engine/core/bloom-pipeline.js";
import { EffectPool, MeshEffectBatch, RibbonEffectBatch } from "../../engine/render/effect-batch.js";
import { GroundDecalBatch } from "../../engine/render/ground-projection.js";
import { gridHeight } from "../../engine/world/height-grid.js";
import { SALVO_MARKS } from "./support-marks.js";
import { ParticleBatch } from "../../engine/particles.js";

// Geometry, textures and programs for beam impacts, fizzles and charges
// belong to the raid. Each blast borrows a slot from the same pool.
const C = RAMP.map(color => new THREE.Color(color));
const FLASH = { size: 0.35, life: 0.08 }, HALO = { size: 1.36, life: 0.6, opacity: 0.24 };
const BALL = { life: 0.6, from: 0.15, to: 0.6, flat: 0.8, hollow: [0.25, 0.95] };
const RINGS = [{ delay: 0, life: 0.45, to: 1.25, color: 6 }, { delay: 0.07, life: 0.65, to: 0.9, color: 3 }];
const SPARKS = { count: 14, speed: [5, 13], up: [2, 9], life: [0.35, 0.85], size: 0.29, gravity: 18 };
const ARCS = { count: 4, life: 0.75, reach: [0.35, 0.7], restrike: 18, points: 7, jag: 0.28, lift: 0.12, rise: 0.8,
  width: { core: 0.022, glow: 0.14 }, shine: { core: 1, glow: 0.4 }, twig: { at: [2, 4], turn: 0.75, reach: 0.45 } };
const SCORCH = { size: 0.85, life: 1.6 };
const HALF_GRID = 2, SIDE = HALF_GRID * 2 + 1;
export const BEAM_PARTS = { dome: true, rings: true, scorch: true, impact: true, sparks: 1, count: SPARKS.count };
export const FIZZLE_PARTS = { dome: false, rings: false, scorch: false, sparks: 0.22, count: 14 };
export const CHARGE_PARTS = { dome: true, rings: true, scorch: false, sparks: 0.55, count: 48, arcs: 9, from: 0.15, pulse: 0.4,
  snap: 0.11 };
const UP = new THREE.Vector3(0, 1, 0), IDENTITY = new THREE.Quaternion();
const outCubic = u => 1 - (1 - u) ** 3;
const smooth = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
const rand = (a, b) => a + Math.random() * (b - a);
const additive = options => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false,
  blending: THREE.AdditiveBlending, forceSinglePass: true, ...options });
const textured = map => additive({ map, alphaTest: 1e-6 });

function arcPath() {
  return { points: Array.from({ length: ARCS.points }, () => new THREE.Vector3()), sideX: 0, sideZ: 0 };
}
function createBlast() {
  return {
    at: new THREE.Vector3(), tilt: new THREE.Quaternion(), rings: RINGS.map(() => new THREE.Quaternion()),
    bolts: Array.from({ length: CHARGE_PARTS.arcs }, () => ({ main: arcPath(), twig: arcPath(), on: false })),
    motion: Array.from({ length: CHARGE_PARTS.count }, () => ({})),
    patch: { step: 0, values: new Float32Array(SIDE * SIDE) },
  };
}
// Re-strikes move over the same patch for the life of the blast. The
// longest branch (including the fork and jitter) stays within full radius.
// Keep offsets local so the scorch retains its exact centre height.
function sampleFloor(b, heightAt) {
  const { patch, at, full } = b;
  patch.step = heightAt ? full / HALF_GRID : 0;
  b.groundY = at.y;
  if (!patch.step) return;
  let i = 0;
  for (let row = -HALF_GRID; row <= HALF_GRID; row++) {
    for (let col = -HALF_GRID; col <= HALF_GRID; col++) {
      const h = heightAt(at.x + col * patch.step, at.z + row * patch.step);
      if (!row && !col) b.groundY = h;
      patch.values[i++] = h - at.y;
    }
  }
}
function height(b, x, z) {
  return b.patch.step ? gridHeight(b.patch, 2 * b.full, 2 * b.full, x, z) : 0;
}
function path(out, b, x0, y0, z0, a, length, rise) {
  const sin = Math.sin(a), cos = Math.cos(a);
  out.sideX = -sin;
  out.sideZ = cos;
  for (let i = 0; i < ARCS.points; i++) {
    const p = out.points[i];
    const u = i / (ARCS.points - 1), inner = i && i < ARCS.points - 1;
    const jag = inner ? rand(-1, 1) * ARCS.jag * length : 0;
    const x = x0 + cos * length * u - sin * jag, z = z0 + sin * length * u + cos * jag;
    p.set(x, height(b, x, z) + 0.05 + y0 * (1 - u) + rise * Math.sin(Math.PI * u)
      + (inner ? rand(-1, 1) * ARCS.lift * length : 0), z);
  }
}
function strike(bolt, b, left) {
  const a = Math.random() * Math.PI * 2, length = b.radius * rand(...ARCS.reach) * (0.45 + 0.55 * left);
  path(bolt.main, b, 0, 0, 0, a, length, ARCS.rise * (0.5 + 0.5 * left));
  const from = bolt.main.points[ARCS.twig.at[0] + Math.floor(Math.random() * (ARCS.twig.at[1] - ARCS.twig.at[0] + 1))];
  path(bolt.twig, b, from.x, from.y - height(b, from.x, from.z) - 0.05, from.z,
    a + (Math.random() < 0.5 ? -1 : 1) * ARCS.twig.turn, length * ARCS.twig.reach, ARCS.rise * 0.3);
}
function spark(s, scale, born) {
  const a = Math.random() * Math.PI * 2, speed = rand(...SPARKS.speed) * scale;
  s.x = 0; s.y = 0.2; s.z = 0;
  s.vx = Math.cos(a) * speed; s.vy = rand(...SPARKS.up) * scale; s.vz = Math.sin(a) * speed;
  s.life = born + rand(...SPARKS.life);
}

export class BeamBlastFX {
  constructor(scene, players = 1) {
    // Overlapping salvos share the batches. Only the flagship needs a
    // charge's extra bolts and sparks, once per player.
    const reserve = Math.max(64, players * (SALVO_MARKS + 2));
    const arcs = reserve * ARCS.count + players * CHARGE_PARTS.arcs;
    this.group = new THREE.Group();
    scene.add(this.group);
    const loader = new THREE.TextureLoader();
    const { noiseArt, ringArt, scorchArt, sparkArt, glowArt } = MEDIA;
    const [noise, ring, scorch, sparkMap, glow] = this.maps = [noiseArt, ringArt, scorchArt, sparkArt, glowArt].map(url => loader.load(url));
    noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
    this.ball = new MeshEffectBatch(this.group, new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2),
      plasmaMaterial(noise), reserve, { fixed: true, order: 3, data: true });
    this.flash = new ParticleBatch(this.group, textured(glow), reserve, { fixed: true, order: 5, gain: 0.8 });
    this.halo = new ParticleBatch(this.group, textured(glow), reserve, { fixed: true, order: 4 });
    this.rings = new ParticleBatch(this.group, textured(ring), reserve * RINGS.length, { fixed: true, order: 2, flat: true });
    this.sparks = new ParticleBatch(this.group, textured(sparkMap), reserve * SPARKS.count + players * CHARGE_PARTS.count,
      { fixed: true, order: 4, pointSize: true, gain: 2 });
    this.scorch = new GroundDecalBatch(this.group, textured(scorch), reserve, { fixed: true, order: 2 });
    const ribbons = (color) => new RibbonEffectBatch(this.group, ARCS.points, arcs * 2,
      additive({ color, vertexColors: true, side: THREE.DoubleSide }), 4, { fixed: true });
    this.core = ribbons(C[7]);
    glowing(this.core.mesh, 1.3);
    this.arcGlow = ribbons(C[5]);
    this.impact = new MeshEffectBatch(this.group, new THREE.PlaneGeometry(), beamHitMaterial(),
      reserve, { fixed: true, order: 6, data: true });
    this.batches = [this.ball, this.flash, this.halo, this.rings, this.sparks, this.scorch, this.core, this.arcGlow, this.impact];
    this.pool = new EffectPool(createBlast, reserve, { fixed: true });
    this.blasts = [];
    this.position = new THREE.Vector3();
    this.scale = new THREE.Vector3();
    this.turn = new THREE.Quaternion();
  }

  spawn(ground, radius, _muffin, normal = UP, heightAt = null, parts = BEAM_PARTS, pace = parts.pace ?? 1) {
    const b = this.pool.take();
    if (!b) return;
    b.pace = pace;
    b.at.copy(ground);
    b.tilt.setFromUnitVectors(UP, normal);
    b.parts = parts;
    b.radius = b.full = radius;
    b.age = 0;
    b.strikeAt = -1;
    sampleFloor(b, heightAt);
    b.seed = Math.random() * 10;
    b.scorchTurn = Math.random() * Math.PI * 2;
    for (const q of b.rings) q.copy(b.tilt).multiply(this.turn.setFromAxisAngle(UP, Math.random() * Math.PI * 2));
    for (let i = 0; i < parts.count; i++) spark(b.motion[i], parts.sparks, 0);
    this.blasts.push(b);
    // A cast can land after the effects update for this frame. Expose its
    // first flash and dome immediately, then animate them on the next step.
    const { position, scale } = this;
    position.copy(b.at).y += radius * 0.25;
    scale.setScalar(1);
    this.flash.add(position, IDENTITY, scale, C[7]);
    this.flash.flush();
    this.halo.add(position, IDENTITY, scale, C[4]);
    this.halo.flush();
    if (parts.dome) {
      this.ball.add(b.at, b.tilt, scale, C[7], 1, 0, 0, 2, b.seed);
      this.ball.flush();
    }
    if (parts.impact) {
      this.addImpact(b, 0);
      this.impact.flush();
    }
  }

  addImpact(b, age) {
    const { position, scale } = this;
    position.copy(b.at).y += 0.32;
    this.impact.add(position, b.tilt, scale.setScalar(b.full), C[7], 1, age / BEAM_HIT_LIFE, b.seed);
  }

  update(dt) {
    for (const batch of this.batches) batch.clear();
    let live = 0;
    for (const b of this.blasts) {
      const { parts } = b, step = dt * (parts.hold ? 1 : b.pace);
      const t = b.age += step;
      if (t >= (parts.hold || SCORCH.life)) {
        this.pool.release(b);
        continue;
      }
      this.blasts[live++] = b;
      this.animate(b, step);
    }
    this.blasts.length = live;
    for (const batch of this.batches) batch.flush();
  }

  animate(b, dt) {
    const { at, age: t, parts } = b, held = Boolean(parts.hold), grow = held ? t / parts.hold : 0;
    const R = b.radius = held ? b.full * (parts.from + (1 - parts.from) * grow) : b.full;
    const flicker = held ? rand(0.65, 1) : 1, h = t / HALO.life;
    const { position, scale } = this;
    if (b.patch.step && parts.scorch) {
      const cool = t / SCORCH.life;
      position.copy(at).y = b.groundY;
      this.scorch.stamp(position, R * SCORCH.size, C[Math.max(2, 6 - Math.floor(cool * 5))], (1 - cool) ** 1.5, b.scorchTurn);
    }
    // Only the decal survives the last spark.
    if (!held && t >= .9 && t >= BEAM_HIT_LIFE * b.pace) return;
    position.copy(at).y += b.full * 0.25;
    if (t < FLASH.life) this.flash.add(position, IDENTITY, scale.setScalar(R * FLASH.size * 2 * (1 - 0.5 * t / FLASH.life)),
      C[7], 0.84 * (1 - (t / FLASH.life) ** 2));
    if (held || h < 1) {
      const size = held ? 1 : 0.7 + 0.3 * outCubic(h);
      this.halo.add(position, IDENTITY, scale.setScalar(R * HALO.size * size), C[4], HALO.opacity * (held ? flicker : (1 - h) ** 2));
    }
    const u = held ? 0.25 : t / BALL.life;
    if (parts.dome && u < 1) {
      const r = R * (held ? BALL.to : BALL.from + (BALL.to - BALL.from) * outCubic(u));
      scale.set(r * (held ? rand(0.96, 1.04) : 1), r * BALL.flat, r * (held ? rand(0.96, 1.04) : 1));
      const hollow = held ? 1.15 : 1.15 - smooth(...BALL.hollow, u) * 1.3;
      this.ball.add(at, b.tilt, scale, C[7], 1, t, u, hollow, b.seed);
    }
    if (parts.rings) for (let k = 0; k < RINGS.length; k++) {
      const ring = RINGS[k];
      const elapsed = t - ring.delay, v = held ? (elapsed / parts.pulse) % 1 : elapsed / ring.life;
      if (elapsed <= 0 || v >= 1) continue;
      position.copy(at).y += 0.08;
      this.rings.add(position, b.rings[k], scale.setScalar(2 * R * (0.15 + (ring.to - 0.15) * outCubic(v))), C[ring.color],
        held ? (1 - v) ** 2 * 0.7 : Math.min(1, 1.2 - v) * (1 - v * v));
    }
    const opacity = held ? 1 : 1 - smooth(0.3, 0.9, t), drag = Math.exp(-1.83 * dt);
    if (opacity > 0) for (let i = 0; i < parts.count; i++) {
      const s = b.motion[i];
      if (t > s.life) {
        if (!held) continue;
        spark(s, parts.sparks * (0.5 + grow), t);
      }
      s.vy -= SPARKS.gravity * dt;
      s.x += s.vx * dt; s.y = Math.max(0.05, s.y + s.vy * dt); s.z += s.vz * dt;
      if (!held) { s.vx *= drag; s.vz *= drag; }
      position.set(at.x + s.x, at.y + s.y, at.z + s.z);
      this.sparks.add(position, IDENTITY, scale.setScalar(SPARKS.size), C[6], opacity);
    }
    this.arcs(b, held ? flicker : 1 - smooth(0.1, ARCS.life, t), held);
    const impactAge = t / (b.pace || 1);
    if (parts.impact && impactAge < BEAM_HIT_LIFE) this.addImpact(b, impactAge);
  }

  arcs(b, level, held) {
    if (level <= 0.05) return;
    const frame = Math.floor(b.age * ARCS.restrike), restrike = frame !== b.strikeAt;
    b.strikeAt = frame;
    for (let i = 0; i < (b.parts.arcs ?? ARCS.count); i++) {
      const bolt = b.bolts[i];
      if (restrike) {
        bolt.on = Math.random() < (held ? 0.8 : 0.85);
        if (bolt.on) strike(bolt, b, held ? 1 : level);
      }
      if (!bolt.on) continue;
      for (let j = 0; j < 2; j++) {
        const p = j ? bolt.twig : bolt.main, width = j ? .7 : 1;
        this.core.add(p.points, b.at, p.sideX, p.sideZ, ARCS.width.core * width, 0.9 * level);
        this.arcGlow.add(p.points, b.at, p.sideX, p.sideZ, ARCS.width.glow * width, 0.9 * level * ARCS.shine.glow);
      }
    }
  }

  dispose() {
    this.group.removeFromParent();
    for (const batch of this.batches) batch.dispose();
    for (const map of this.maps) map.dispose();
    this.blasts.length = 0;
    this.pool.clear();
  }
}
