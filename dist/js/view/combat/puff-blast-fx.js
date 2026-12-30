import { numberFields } from "../../engine/lib/object-shape.js";
import { GRENADE } from "../../rules/simulation/grenade-rules.js";
import { MEDIA } from "../../content/fx/puff-media.js";
const { burstArt } = MEDIA;
import * as THREE from "three";
import { EffectPool, MeshEffectBatch } from "../../engine/render/effect-batch.js";
import { GroundDecalBatch } from "../../engine/render/ground-projection.js";
import { nearSize } from "../../engine/near-view.js";
import { outCubic, easeOutBack, drawBillow, pressureMist, billowMaterial, muffinBatch, starTexture, discTexture, scorchTexture } from "./puff-blast-shader.js";
import { drawWreck } from "./wreck-fx.js";
import { ParticleBatch } from "../../engine/particles.js";
import { GrenadeBurst } from "../fx/grenade-burst.js";

// The muffin rises into a crown. Light shells and strafing hits stay at the surface.
const COLORS = { cream: "#fffef7", glow: "#fef28e", yellow: "#fba81d", orange: "#fd7800", crust: "#ea5e03", line: "#a22e0e", ash: "#37252b" };
// Near the camera, heavy bursts shrink about the point of impact. Raising
// the pivot with the face would pull the dirt off the ground as well.
const ACROSS = 2;
// [count, ring (share of the cloud radius), height, puff size, colour, delay s, life s]
const LAYERS = [
  [1, 0, .48, .66, "cream", 0, 1.36],
  [3, .28, .59, .44, "orange", .065, 1.67],
  [4, .33, .94, .46, "yellow", .107, 2.15],
  [4, .57, .16, .4, "crust", .012, .94],
];
const MUFFIN = { height: .68, size: 1.57, inAt: .085, goAt: .34, endAt: 1.03 };
const PUFF_COUNT = LAYERS.reduce((count, layer) => count + layer[0], 0);

function muffinScale(t) {
  const { inAt } = MUFFIN;
  if (t < inAt) return .27 + .85 * outCubic(t / inAt);
  return 1 + .12 * Math.exp(-(t - inAt) * 16) * Math.cos((t - inAt) * 24);
}
const RING_LIFE = 0.3, SPARKLE_LIFE = 0.6;
const waveAge = b => (b.age - .03) / (RING_LIFE + .26 * b.yield);
const waveFront = u => .2 + .8 * outCubic(Math.min(1, u));
const IMPACT_LIFE = .84, IMPACT_FLASH = .105;
// Flash, flare and scorch from pixelfx Grenade (src/fx/explosions/grenade.js,
// MIT, 0.1 m per pixel). Loose particles live in fx/grenade-burst.js.
const FLASH = { size: 2.2, life: 0.07 }, FLARE = { size: 8, life: 0.2 };
const SCORCH = { radius: 2.2, cool: 1.6, life: 2.6, fadeFor: 0.65 };
const SPARKS = 4, CHIPS = 3, STARS = 6, GRAVITY = 9.8;
const UP = new THREE.Vector3(0, 1, 0);
// Fuse and cooldown are independent clocks. Allow a boundary frame on both,
// plus every vehicle on the map breaking during the same effect window.
const THROW_RESERVE = Math.ceil(SCORCH.life / GRENADE.cooldown) + Math.ceil(GRENADE.fuse / GRENADE.cooldown) + 1;
const WHITE = new THREE.Color(0xffffff);
const ink = Object.fromEntries(Object.entries(COLORS).map(([key, value]) => [key, new THREE.Color(value)]));

const rand = (a, b) => a + Math.random() * (b - a);

export class PuffBlastFX {
  // inWorld: the muffin stands in the world (core/world-marks.js).
  constructor(scene, vehicles = 0, inWorld = false, rounds = 0) {
    const reserve = THROW_RESERVE + vehicles, marks = reserve + rounds;
    this.blasts = [];
    this.group = new THREE.Group();
    scene.add(this.group);
    this.position = new THREE.Vector3();
    this.scale = new THREE.Vector3();
    this.rotation = new THREE.Quaternion();
    this.spare = 0;
    this.cloud = new MeshEffectBatch(this.group, new THREE.IcosahedronGeometry(1, 2), billowMaterial(),
      PUFF_COUNT * reserve, { fixed: true, data: true });
    // Soft smoke overlaps without writing hard holes in the next fold.
    // Wrecks and small rounds retain depth testing against one another.
    this.plume = new MeshEffectBatch(this.group, new THREE.IcosahedronGeometry(1, 1), billowMaterial(true),
      PUFF_COUNT * reserve, { fixed: true, data: true, order: 3 });
    this.chips = new MeshEffectBatch(this.group, new THREE.DodecahedronGeometry(1, 0),
      new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), CHIPS * reserve, { fixed: true });
    // The scorched ground must not project onto the smoke.
    this.plume.mesh.userData.groundProjectionReceiver = this.cloud.mesh.userData.groundProjectionReceiver = this.chips.mesh.userData.groundProjectionReceiver = false;
    this.starMap = starTexture();
    this.flashMap = discTexture();
    const billboard = (map, count, order, near = true, slots = reserve) => new ParticleBatch(this.group,
      new THREE.MeshBasicMaterial({ map, blending: THREE.AdditiveBlending, depthWrite: false,
        transparent: true, toneMapped: false }), count * slots, { order, fixed: true, near });
    this.sparkles = {
      spark: billboard(this.starMap, SPARKS, 3),
      star: billboard(this.starMap, STARS, 5),
      flash: billboard(this.flashMap, 1, 6, false, marks),
      flare: billboard(this.starMap, 1, 6, false, marks),
    };
    // Drawn over the cloud, so the puffs never cut into the muffin.
    this.burstMap = new THREE.TextureLoader().load(burstArt);
    this.burstMap.colorSpace = THREE.SRGBColorSpace;
    this.muffins = muffinBatch(this.group, this.burstMap, reserve, inWorld);
    this.scorchMap = scorchTexture();
    const decalMaterial = (map, blending) => new THREE.MeshBasicMaterial({
      map, blending, transparent: true, depthWrite: false, toneMapped: false,
    });
    this.scorch = new GroundDecalBatch(this.group, decalMaterial(this.scorchMap, THREE.NormalBlending), marks, { fixed: true, order: 0 });
    this.hot = new GroundDecalBatch(this.group, decalMaterial(this.flashMap, THREE.AdditiveBlending), marks, { fixed: true, order: 1 });
    this.rings = new MeshEffectBatch(this.group, new THREE.RingGeometry(0.86, 1, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ transparent: true, vertexColors: true, depthWrite: false, toneMapped: false }), reserve, { fixed: true, order: 2 });
    this.batches = [this.scorch, this.hot, this.rings, this.cloud, this.plume, this.muffins, this.chips, ...Object.values(this.sparkles)];
    for (const batch of this.batches) batch.mesh.name ||= "Grenade blast";
    this.pool = new EffectPool(() => this.createBlast(), marks, { fixed: true });
    this.particles = new GrenadeBurst(this.group, reserve, rounds);
  }
  createBlast() {
    const parts = [];
    const part = kind => {
      const state = { kind, position: new THREE.Vector3(), velocity: new THREE.Vector3() };
      parts.push(state);
      return state;
    };
    for (const [count, ring, height, size, color, delay, life] of LAYERS) for (let i = 0; i < count; i++) {
      const p = part("puff");
      p.color = ink[color];
      p.angle = 0;
      p.layer = { i, angle: i / count * Math.PI * 2 + ring * 3, ring, height, size, delay, life };
    }
    const muffin = { visible: false, position: new THREE.Vector3() };
    for (let i = 0; i < STARS; i++) part("star").i=i;
    for (let i = 0; i < SPARKS; i++) part("spark");
    for (let i = 0; i < CHIPS; i++) Object.assign(part("chip"), { i, rotation: new THREE.Euler() });
    part("flash");
    part("flare");
    const blast = { at: new THREE.Vector3(), parts, muffin, tilt: new THREE.Quaternion(), plane: new THREE.Color(), withMuffin: true, shared: false, only: null };
    numberFields(blast, ["age", "size", "groundY", "offset", "scorchTurn", "hotTurn", "mark", "stain", "clearAt", "cookoff", "weight", "reach", "yield", "ventAt", "ventX", "ventZ"]);
    return blast;
  }

  // Active bursts stay in birth order. An old trace never takes a slot
  // from a new impact, even when a salvo lands before the last one clears.
  claim() {
    return this.pool.take() ?? (this.blasts[0]?.age > SCORCH.life ? this.blasts.shift() : null);
  }
  // Air expelled by a failing frame sweeps its own hot smoke up and
  // away. Only the first nearby structure can deflect a given column.
  vent(at,w,d) {
    for(const b of this.blasts) {
      if(b.only || !b.weight || b.ventAt>=0 || b.age>1.45) continue;
      const dx=b.at.x-at.x, dz=b.at.z-at.z, r=Math.hypot(dx,dz);
      if(r>.5*Math.hypot(w,d)+b.size || Math.abs(b.at.y-at.y)>4+b.size) continue;
      b.ventAt=b.age;
      b.ventX=dx/Math.max(1,r);
      b.ventZ=dz/Math.max(1,r);
    }
  }
  spawn(ground, radius, muffin = true, normal = UP, floorY = null, mark = SCORCH.radius, look = null, cookoff = 0, weight = 0, reach = radius) {
    const b = this.claim();
    if (!b) return;
    const size = radius * 0.42;
    b.age = 0;
    b.ventAt = -1;
    b.weight = weight;
    b.reach = reach;
    b.yield = weight ? THREE.MathUtils.smoothstep(radius, 8, 30) : 0;
    b.size = size;
    b.mark = weight ? Math.max(mark, size * 1.22) : mark;
    b.stain = SCORCH.life;
    b.groundY = floorY ?? ground.y;
    b.scorchTurn = Math.random() * Math.PI * 2;
    b.hotTurn = Math.random() * Math.PI * 2;
    b.at.copy(ground);
    b.muffin.position.copy(ground).y += MUFFIN.height * size;
    b.tilt.setFromUnitVectors(UP, normal);
    if (weight) {
      const n = b.plane.setRGB(normal.x, normal.y, normal.z).multiplyScalar(1 / THREE.MathUtils.clamp(.37 * size, .36, 1.8));
      b.offset = -(n.r * ground.x + n.g * b.groundY + n.b * ground.z);
    }
    // Share only the trailing plume of the same kind. A second flier
    // keeps its own white flash, individual parts and brief hot core.
    const air = look === "air";
    b.shared = false;
    if (air || weight) for (const other of this.blasts) {
      if (other.only !== (air ? "air" : null) || other.shared || other.age > (air ? .55 : .85) || other.weight < weight || other.size < size) continue;
      if (other.at.distanceToSquared(ground) < (1.5 * (other.size + size)) ** 2) { b.shared = true; break; }
    }
    if (weight && !b.shared) b.stain += 2 + 1.92 * weight + .24 * size;
    if (look === "wreck" || air) {
      b.only = look;
      b.cookoff = cookoff;
      // Keep the operator and folding mechanism visible on small emplacements.
      if (look === "wreck" && size < 1.5) b.size *= .59;
      b.withMuffin = b.muffin.visible = false;
      b.clearAt = air ? (b.shared ? .64 : 2.04) : Math.max(2.1, b.size * 2.1, weight ? b.stain : 0);
      if (air) this.particles.impact(ground, normal, b.groundY, false);
      else {
        b.mark = Math.max(mark, b.size * 1.2);
        if (b.size < 1.5) {
          this.particles.impact(ground, normal, b.groundY, false);
          this.particles.fragments(this.position.copy(ground).addScaledVector(normal, radius * .16), Math.ceil(radius), b.groundY, normal);
        } else this.particles.spawn(ground, normal, radius);
      }
      this.blasts.push(b);
      return;
    }
    b.only = look === "round" ? "round" : null;
    b.withMuffin = !b.only && muffin;
    if (b.only) this.particles.round(ground, normal);
    else {
      b.clearAt = MUFFIN.endAt + .03;
      for (const p of b.parts) {
        this.resetPart(p, size, weight, b.scorchTurn);
        if (b.shared && p.kind === "puff") {
          // One hot core and one bank of dirt. Neighbours supply the canopy.
          if (p.layer.i || p.layer.height > .5) p.life = 0;
          else if (p.layer.ring) { p.life = 1.18; p.size *= .83; }
          else { p.life = 1.52; p.size *= 1.13; }
        } else if (b.yield && p.kind === "puff" && !p.layer.i && p.layer.height > .2 && p.layer.height < .8) {
          // A high-yield blast leaves a slow, wind-sheared stem under
          // the cap. Reuse the core and a single off-axis fold.
          const linger = p.layer.ring ? 8.9 : 11.4;
          p.life += (linger - p.life) * b.yield;
          p.velocity.x *= 1 - .62 * b.yield;
        }
        b.clearAt = Math.max(b.clearAt, p.delay + p.life);
      }
      this.particles.spawn(ground, normal, 0, weight);
    }
    this.blasts.push(b);
  }

  // One short fireball per contact patch. Consecutive rockets on different
  // sides of a truck stay distinct. No gameplay event is coalesced here.
  impact(at, radius, normal, floor) {
    const size = radius * .36;
    for (const b of this.blasts) {
      if (b.only !== "impact" || b.age >= IMPACT_FLASH || b.at.distanceToSquared(at) > (size + b.size) ** 2) continue;
      this.particles.impact(at, normal, floor, true);
      return;
    }
    this.particles.impact(at, normal, floor, false);
    const b = this.claim();
    if (!b) return;
    b.only = "impact";
    b.withMuffin = b.muffin.visible = false;
    b.at.copy(at);
    b.size = size;
    b.age = 0;
    b.hotTurn = Math.random() * Math.PI * 2;
    this.blasts.push(b);
  }

  drawImpact(b, camera) {
    const t = b.age / IMPACT_LIFE, q = this.rotation.identity(), at = this.position;
    const size = b.size * (camera ? nearSize(camera.distanceTo(b.at), b.size * ACROSS) : 1);
    const front = outCubic(Math.min(1, b.age / .115));
    for (let i = 0; i < 4; i++) {
      const angle = b.hotTurn + i * 2 * Math.PI / 3;
      const spread = i ? size * .57 * front : 0;
      const rise = i ? .16 + i * .07 : .65;
      at.set(Math.cos(angle) * spread, size * rise * (.35 * front + t), Math.sin(angle) * spread).add(b.at);
      const w = size * (.24 + .76 * front) * (i ? .47 : .68);
      this.cloud.add(at, q, this.scale.set(w, w * .92, w), i ? ink.orange : ink.cream, 1, t, angle, rise);
    }
    const pulse = 1 - b.age / IMPACT_FLASH;
    if (pulse > 0) {
      const w = size * pulse;
      this.sparkles.flash.add(b.at, q, this.scale.set(3.4 * w, 2.8 * w, 1), ink.orange);
      this.sparkles.flare.add(b.at, q, this.scale.set(4.2 * w, 2.4 * w, 1), ink.cream);
    }
  }

  // Support pods use just the stars as they open.
  sparkle(at) {
    const b = this.claim();
    if (!b) return;
    b.age = 0; b.size = 0; b.weight = 0; b.withMuffin = false; b.only = "star";
    b.at.copy(at);
    for (const p of b.parts) if (p.kind === "star") {
      this.resetPart(p, 0);
      p.delay = rand(0, 0.05);
    }
    this.blasts.push(b);
  }

  resetPart(p, size, weight = 0, turn = 0) {
    const { position } = p;
    switch (p.kind) {
      case "puff": {
        const a = p.layer.angle + rand(-.23, .23) + (weight ? turn : 0), r = p.layer.ring * size * rand(.8, 1.23), h = p.layer.height;
        position.set(Math.cos(a) * r, h * size * rand(.76, 1.17), Math.sin(a) * r);
        p.seed = rand(0, 6.28);
        p.velocity.set(rand(-.04, .22) * size, (.08 + 1.41 * h * h) * size, rand(-.06, .09) * size);
        p.delay = p.layer.delay + (r ? rand(0, .03) : 0);
        p.life = p.layer.life + rand(-.1, .1);
        p.size = p.layer.size * size * rand(.84, 1.12);
        if (weight) {
          p.delay *= h < .2 ? .26 : .43 + .14 * p.layer.i;
          const skirt = h < .2;
          // The pressure edge is fast. Vapour at the root clears first,
          // exposing a dirt bank down low and wind-sheared smoke overhead.
          const carry=skirt ? 3.36 : h>.8 ? 1.35 : r ? .86 : 1.73;
          p.life *= 1 + weight * carry * (.79 + .19 * Math.sin(p.seed) + .066 * p.layer.i);
          if (skirt) p.life = Math.min(7.41, p.life);
          if (h>.8 && !p.layer.i) p.life = 2.76+2.61*weight+.1*size;
          p.size *= 1 + weight * (skirt ? .55 : !r ? .18 : h > .8 ? .42 : .34);
          p.velocity.y *= !r ? .16 : .55 + .26 * Math.sin(a + p.seed);
          p.velocity.x += (.24 + .17 * Math.cos(a)) * size;
          p.angle = a;
        }
        break;
      }
      case "star": {
        // The second accent clears the cloud instead of twinkling inside it.
        const a=turn+p.i*2.4+rand(-.23,.23), speed=size ? 6.2*Math.min(size,3.8) : rand(3,6);
        p.delay=rand(.102,.18)+.046*(p.i%3); p.life=rand(.41,.54); p.size=rand(.41,.78);
        p.velocity.set(Math.cos(a)*speed,speed*(.19+.56*(p.i%3)),Math.sin(a)*speed);
        break;
      }
      case "spark":
        p.velocity.randomDirection();
        p.velocity.y = Math.abs(p.velocity.y) * 0.8 + 0.2;
        position.set(0, size * 0.5, 0);
        p.delay=rand(.009,.041); p.life=rand(.27,.42); p.size=rand(.69,1.13);
        p.velocity.normalize().multiplyScalar(rand(8,11)*Math.min(3,size));
        break;
      case "chip": {
        const a = weight ? turn + p.i * 2.09 : Math.random() * Math.PI * 2;
        position.set(0, size * 0.4, 0);
        p.rotation.set(0, 0, 0);
        p.delay = 0; p.life = rand(0.8, 1.1) + .88 * weight; p.size = .12 + .066 * weight;
        p.velocity.set(Math.cos(a) * rand(2.5, 4.5), rand(5, 7.5), Math.sin(a) * rand(2.5, 4.5));
        if (weight) p.velocity.set(Math.cos(a), .32 + p.i * .23, Math.sin(a)).multiplyScalar(Math.min(5.5, size) * rand(2.4, 3.6));
        break;
      }
      default: {
        const config = p.kind === "flash" ? FLASH : FLARE;
        position.set(0, size * 0.45, 0);
        p.delay = 0; p.life = config.life; p.size = config.size;
        if (weight) {
          p.size += weight * size * (p.kind === "flash" ? 1.29 : 1.95);
          p.life += .034 * weight;
        }
      }
    }
  }

  // Reuse two grass contact slots at most, even across a full bombing run.
  bendGrass(bend) {
    let left = 2;
    for (let i = this.blasts.length - 1; i >= 0 && left; --i) {
      const b = this.blasts[i];
      if (!b.weight || b.only || b.shared) continue;
      const u = waveAge(b);
      if (u < 0 || u >= 1.64) continue;
      bend.wave(b.at, b.reach * waveFront(u), b.reach * .56, 1 - THREE.MathUtils.smoothstep(u, .66, 1.64));
      left--;
    }
  }
  marks(b, round) {
    const t = b.age, at = this.position.copy(b.at), u = waveAge(b);
    const high = !b.weight && b.at.y - b.groundY > .5;
    if (!high && !round && u >= 0 && u < 1) {
      at.y = b.groundY + .06 + .12 * b.weight;
      const radius = (b.weight ? b.reach : b.size * 1.9) * waveFront(u);
      this.rings.add(at, b.tilt, this.scale.setScalar(radius), u < .4 ? ink.cream : ink.glow,
        (b.weight ? .25 + .31 * b.yield : .79) * (1 - u) ** 1.4);
      if (b.yield > .5 && !b.only && !b.shared) pressureMist(this, b, u, radius);
    }
    if (!high) {
      at.copy(b.at).y = b.groundY;
      this.scorch.stamp(at, b.mark, WHITE, .72 * Math.min(1, t / .08, (b.stain - t) / (SCORCH.fadeFor + .92*b.weight)), b.scorchTurn);
      const cool = round ? 0.42 : SCORCH.cool;
      if (t < cool) {
        // The broad flash recedes into the scorch as the ground glow fades.
        const spill = b.weight && !round ? 1 - THREE.MathUtils.smoothstep(t, .28, .45) : 1;
        this.hot.stamp(at, b.mark * (.8 + .9 * b.weight * spill), ink.orange,
          (1 - t / cool) ** 1.4 * (b.weight ? .17 + 1.16 * Math.max(0, 1 - t / .28) : 1), b.hotTurn);
      }
    }
    // Keep a brief spark where each tracer meets the ground.
    if (round && t < 0.14) {
      const pulse = b.size * (1 - t / 0.14), q = this.rotation.identity();
      at.y += b.size * 0.56;
      this.sparkles.flash.add(at, q, this.scale.set(pulse * 2.5, pulse * 1.65, 1), ink.orange);
      this.sparkles.flare.add(at, q, this.scale.set(pulse * 4.4, pulse * 3.3, 1), ink.cream);
    }
  }

  update(dt, camera = null) {
    this.particles.update(dt);
    for (const batch of this.batches) batch.clear();
    this.spare = Math.max(0, this.plume.capacity - this.blasts.length * PUFF_COUNT);
    let live = 0;
    for (const blast of this.blasts) {
      blast.age += dt;
      const wreck = blast.only === "wreck" || blast.only === "air";
      const life = wreck ? blast.clearAt : blast.only === "impact" ? IMPACT_LIFE : blast.only === "star" ? SPARKLE_LIFE :
        blast.only ? SCORCH.life : Math.max(blast.stain, blast.clearAt);
      if (blast.age >= life) {
        blast.muffin.visible = false;
        this.pool.release(blast);
        continue;
      }
      this.blasts[live++] = blast;
      if (wreck) {
        if (blast.only === "wreck" && blast.age < blast.stain) this.marks(blast, false);
        drawWreck(this, blast, camera);
        continue;
      }
      if (blast.only === "impact") {
        this.drawImpact(blast, camera);
        continue;
      }
      const round = blast.only === "round";
      if (blast.only !== "star" && blast.age < blast.stain) this.marks(blast, round);
      if (round || (!blast.only && blast.age >= blast.clearAt)) {
        blast.muffin.visible = false;
        continue;
      }
      const heart = blast.muffin.position;
      if (!blast.only) heart.y = blast.at.y + blast.size * (MUFFIN.height + .13 * blast.weight + .54 * Math.min(blast.age, MUFFIN.endAt));
      const near = camera && !blast.only ? nearSize(camera.distanceTo(blast.weight ? blast.at : heart), blast.size * (ACROSS - .58 * blast.yield)) : 1;
      // Overlapping plumes shed their cream sooner.
      const billow = blast.withMuffin ? Math.sin(blast.hotTurn) : 0;
      const rate = (1.12 + .12 * billow + .123 * blast.weight - .43 * blast.yield) * (blast.shared ? 3.6 : 1);
      const muffinAge = (blast.age - .03 * (1 + blast.weight)) * rate;
      blast.muffin.visible = blast.withMuffin && muffinAge >= 0 && muffinAge < MUFFIN.endAt;
      if (blast.muffin.visible) {
        const phase = Math.max(0, (muffinAge - MUFFIN.goAt) / (MUFFIN.endAt - MUFFIN.goAt));
        const heavy = blast.weight, age = muffinAge / MUFFIN.endAt;
        if (heavy) heart.y = blast.at.y + near * blast.size * (blast.shared ? .36 + .58 * age : .36 + .69 * outCubic(age) + (.63 + .69 * blast.yield) * age);
        const s = near * blast.size * MUFFIN.size * (1 - .13 * billow) * muffinScale(muffinAge) * (blast.shared ? .35 : heavy ? .84 : 1);
        const peel = blast.shared ? .4 + .6 * age : age;
        // A single world-space quad keeps closer walls and characters in front.
        const face = camera && heavy ? this.position.subVectors(camera, heart).normalize()
          .multiplyScalar((blast.shared ? .45 : .4 * heavy + .46 * age) * blast.size * near).add(heart) : heart;
        // A compressed contact, fast rising stretch, then one softer settle.
        const width = 1 + (.51-.13*heavy)*Math.cos(22*muffinAge)*Math.exp(-6.4*muffinAge);
        this.muffins.add(face,this.rotation.identity(),this.scale.set(s*width*(1+.12*phase),s/width*(1+.32*phase),1),WHITE,heavy ? 2+peel : phase);
      }
      for (const p of blast.parts) {
        const t = blast.age - p.delay;
        if (t < 0 || t >= p.life || (blast.only && p.kind !== blast.only)) continue;
        const { position, velocity, kind } = p;
        const scale = this.scale, rotation = this.rotation.identity();
        let size = p.size;
        if (kind === "puff") {
          drawBillow(this, blast, p, t, near);
          continue;
        }
        if (!blast.withMuffin && !blast.only && (kind === "star" || kind === "chip")) continue;
        if (kind === "chip") {
          if (blast.weight) {
            position.copy(velocity).multiplyScalar(1 - Math.exp(-4.6 * t) + .41 * t);
            position.y += blast.size * .38 - GRAVITY * .78 * t * t;
            if (position.y < 0) {
              const since = -position.y / (GRAVITY * 1.56 * t - .41 * velocity.y);
              if (since > .42) continue;
              position.y = 6 * since * (.42 - since);
            }
          } else {
            position.copy(velocity).multiplyScalar(t);
            position.y += blast.size*.4 - .5*GRAVITY*t*t;
          }
          if (position.y < .08) position.y=.08;
          p.rotation.set(t*9,0,t*7);
          rotation.setFromEuler(p.rotation);
          size *= Math.min(1, (p.life - t) / 0.2);
        } else if (kind === "flare") {
          size = Math.max(0.001, size * (1 - t / p.life) ** 1.4);
        } else if (kind !== "flash") {
          // Analytic drag. The tip and fall sample the same path even
          // if a slow frame straddles the part's launch time.
          const u=t/p.life, late=kind==="star";
          position.copy(velocity).multiplyScalar(.2*(1-Math.exp(-5*t)));
          position.y += blast.size*(late ? MUFFIN.height : .5)-(late ? 2.9 : 1.25)*t*t;
          size*=easeOutBack(Math.min(1,u*(late?4.3:8)))*(1-u*u);
        }
        const at = this.position.addVectors(blast.at, position);
        if (near < 1 && kind === "star") {
          at.lerp(heart, 1 - near);
          size = Math.max(0.001, size * near);
        } else if (camera && kind === "chip") size = Math.max(0.001, size * nearSize(camera.distanceTo(at), size * 2));
        if (blast.weight && (kind === "flash" || kind === "flare")) {
          const w = size * near * (1 - t / p.life) * (1 + .42 * blast.yield);
          at.y = blast.at.y + near * position.y;
          this.sparkles[kind].add(at, rotation, scale.set(w, w * (kind === "flash" ? .6 : .17), 1),
            t < .075 ? ink.cream : ink.yellow, kind === "flash" ? .86 : 1);
        } else if (kind === "chip") this.chips.add(at, rotation, scale.set(size, size * (1 + blast.weight * .6), size / (1 + blast.weight)), blast.weight ? ink.ash : ink.line);
        else {
          const stretch=kind==="spark" ? 1+1.16*(1-t/p.life)**3 : kind==="star" ? 1+.36*Math.cos(t*17) : 1;
          this.sparkles[kind].add(at,rotation,scale.set(size/stretch,size*stretch,1),kind==="flash" ? ink.cream : ink.glow);
        }
      }
    }
    this.blasts.length = live;
    for (const batch of this.batches) batch.flush();
  }

  dispose() {
    this.group.removeFromParent();
    for (const batch of this.batches) batch.dispose();
    this.pool.clear();
    this.blasts.length = 0;
    this.starMap.dispose();
    this.burstMap.dispose();
    this.flashMap.dispose();
    this.scorchMap.dispose();
    this.particles.dispose();
  }
}
