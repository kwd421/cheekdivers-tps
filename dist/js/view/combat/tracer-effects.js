import * as THREE from "three";
import { sphereDistance } from "../../engine/areas.js";
import { ParticleEffect } from "../../engine/particles.js";
import { ROCKET_SMOKE } from "../fx/grenade-burst.js";
import { createBulletSpark } from "../fx/muzzle-flashes.js";
import { sweets, sugarCoat } from "../fx/candy-rounds.js";
import { CandyBurst } from "../fx/candy-burst.js";
import { AMMO_RULES } from "../../rules/combat/ammunition.js";
import { ballisticsOf } from "../../rules/combat/ballistics.js";
import { TracerLook, tracerLength, shellLooks } from "../fx/tracer-look.js";

const TRACER_UP = new THREE.Vector3(0, 1, 0), AXIS = new THREE.Vector3(0, 0, 1);
const IMPACTS = 16, impactAxis = new THREE.Vector3(), lifted = new THREE.Vector3();
const forward = new THREE.Matrix4(), origin = new THREE.Vector3();
const exhaust = new THREE.Vector3(), viewSize = new THREE.Vector2();
const bore = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),Math.PI/2);

// The streak is only a pivot. Keep the face upright and the nose on
// the simulated hit, even while the round is clearing the muzzle.
function showShell({ line, shell, body }, along, length) {
  const head = Math.min(shell.length,length);
  line.quaternion.setFromRotationMatrix(forward.lookAt(along,origin,TRACER_UP)).multiply(bore);
  line.position.addScaledVector(along,length/2-head);
  line.scale.set(1,head/shell.length,1);
  body.matrixWorldNeedsUpdate = true;
}

// Tracer effects: a pooled set of bullet tracers and
// impacts (fx/muzzle-flashes.js), shown only where the player can see. A
// tracer has a round nose, thinning toward the tail in its candy's colour.
// Width, length and the glow around the core come from the game's tracer
// settings (fx/tracer-look.js).
const TRACER_RED = 0xfc3947, WHITE = new THREE.Color(0xffffff);
const TAIL = 0.3;
// A bullet that leaves from over the gun (its lift: rules/combat/firing-line.js)
// is drawn on the straight line from the gun to where its path ends (its
// liftReach, m along it; a shot without one, this far): it leaves the muzzle
// straight. Drawn 2 m up its path, a bullet seen from its first frame on (5 m
// out at 300 m/s) flew a metre over the gun (user 2026-12-18).
const LIFT_BLEND = 2;
const sparkColors = new Map();
for (const hex of [TRACER_RED, ...Object.values(AMMO_RULES).map(rule => rule.tracer)]) {
  const secondary = new THREE.Color(hex);
  sparkColors.set(hex, [new THREE.Color(secondary.clone().lerp(WHITE, 0.5).getHex()), secondary]);
}
export class TracerEffects {
  constructor(render, player, ai) {
    Object.assign(this, { render, player, ai });
    this.size = ballisticsOf(ai.map);
    this.look = new TracerLook(this.size);
    this.effects = [];
    this.effectCursor = 0;
    this.eventFlights = [];
  }
  pop(point, floor) { this.candy.pop(point, floor); }
  dispose() {
    const geometries = new Set(), materials = new Set();
    for (const { line } of this.effects) {
      line.removeFromParent();
      geometries.add(line.geometry);
      materials.add(line.material);
    }
    if (this.shells) for (const shell of Object.values(this.shells)) {
      geometries.add(shell.geometry);
      materials.add(shell.body);
      shell.map.dispose();
    }
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    for (const slot of this.impacts.spark) slot.fx.dispose();
    this.candy.dispose();
    this.smoke?.dispose();
  }
  createTracerPool() {
    this.createStreaks();
    // Impacts: the round's sweet breaks on actors (fx/candy-burst.js); the
    // rest spark in its colour and throw its pieces back, a ring of pooled
    // flashes played by age.
    this.candy = new CandyBurst(this.render.scene, this.size.candyCrack);
    this.impacts = { spark: [], cursor: 0 };
    for (let i = 0; i < IMPACTS; i++) {
      const fx = createBulletSpark();
      this.render.scene.add(fx.root);
      this.impacts.spark.push({ fx, age: Infinity, glint: false });
    }
  }
  // The pooled streaks, drawn as this.look makes them.
  createStreaks() {
    const geometry = this.look.geometry(TAIL);
    this.burnTime = 0;
    this.burn = { value:1 };
    this.shells = this.size.tracer?.shells ? shellLooks(this.burn) : null;
    if (this.shells) {
      this.smoke = new ParticleEffect([ROCKET_SMOKE], { name: "Rocket trail" });
      this.smoke.stop();
      this.render.scene.add(this.smoke.group);
    }
    const moulds = this.shells && { ...this.shells, ...sweets };
    for (let i = 0; i < 48; i++) {
      const line = new THREE.Mesh(geometry, this.look.material(TRACER_RED));
      const effect = { line, shell: null, body: null, bodies: null,
        flight: null, held: 0, travelled: 0, offset: new THREE.Vector3(), join: 0, mounted: false };
      if (this.shells) {
        // Warm each slot for the shells and both candy grades. The occlusion pass replaces
        // each opaque material before LiveInstances reserves its batch.
        // Keep that material and its geometry paired for the entire raid.
        effect.bodies = {};
        for (const [key, look] of Object.entries(moulds)) {
          const body = effect.bodies[key] = new THREE.Mesh(look.geometry,look.body ?? sugarCoat(look));
          body.visible = body.frustumCulled = body.matrixAutoUpdate = false;
          line.add(body);
        }
      }
      this.look.watch(line);
      if (this.look.spread > 1) line.renderOrder = 4; // above transparent water
      line.visible = false;
      line.frustumCulled = false;
      this.render.scene.add(line);
      this.effects.push(effect);
    }
  }
  nextEffect() {
    const effect = this.effects[this.effectCursor++ % this.effects.length];
    if (effect.flight) effect.flight.visual = null;
    effect.flight = null;
    effect.held = 0;
    effect.line.material.opacity = 1;
    effect.line.visible = false;
    return effect;
  }
  beginProjectileVisual(projectile, muzzle) {
    const effect = this.nextEffect();
    effect.flight = projectile;
    const rules = projectile.shot.rules;
    const shell = effect.shell = this.shells?.[rules.projectileLook] ?? null;
    if (effect.body) effect.body.visible = false;
    const sweet = sweets[rules.projectileLook];
    const kind = shell || sweet ? rules.projectileLook : AMMO_RULES[rules.ammoKind]?.candy;
    effect.body = effect.bodies?.[kind] ?? null;
    effect.line.material.visible = !shell;
    effect.line.userData.streak = this.size.tracer?.profiles?.[rules.projectileLook];
    if (effect.body) effect.body.visible = true;
    effect.bodyScale = sweet?.size ?? (effect.line.userData.streak ? .158 : .105);
    if (!shell) effect.line.material.color.setHex(sweet?.tracer ?? AMMO_RULES[rules.ammoKind]?.tracer ?? TRACER_RED);
    projectile.visual = effect;
    // Exact rounds already originate at the physical socket. A later
    // rendered pose (or recoil) must never bend their first segment.
    effect.mounted = Boolean(muzzle) && !this.size.exact;
    if (effect.mounted) muzzle.getWorldPosition(effect.offset).sub(projectile.position);
    effect.join = 0;
    effect.travelled = 0; // m flown at its last move (its streak's length)
  }
  // Sample by metres at the nozzle. Duplicate snapshots add nothing and a late
  // one costs a bounded segment. Old smoke yields to a fresh nozzle.
  trail(tail, along, distance, moved, spacing = .24, limit = 10, scale = 1) {
    if (!this.smoke || moved <= 0 || distance < spacing) return;
    const emitter = this.smoke.emitters[0];
    const first = Math.max(0, Math.floor((distance - moved) / spacing));
    const last = Math.floor(distance / spacing);
    for (let i = Math.max(first, last - limit) + 1; i <= last; ++i) {
      emitter.burst(1, exhaust.copy(tail).addScaledVector(along, i * spacing - distance), TRACER_UP, undefined, undefined, scale);
    }
  }
  updateProjectileVisual(projectile) {
    const effect = projectile.visual;
    if (!effect || effect.flight !== projectile) return;
    const shell = effect.shell;
    let length = shell ? Math.min(projectile.travelled,shell.length) :
      tracerLength(this.size, projectile, projectile.travelled - effect.travelled);
    let along = projectile.direction;
    const line = effect.line, { travelled, lift } = projectile, blend = projectile.liftReach || LIFT_BLEND;
    const moved = travelled - effect.travelled;
    line.position.copy(projectile.position).addScaledVector(along, -length / 2);
    effect.travelled = travelled;
    if (effect.mounted && length > 0) {
      // Join the simulated path at the first tip. Overlapping streaks
      // keep their tail on that segment. The impact never moves.
      effect.join ||= travelled;
      const tail = Math.max(0, 1 - (travelled - length) / effect.join);
      if (tail > 0) {
        line.position.addScaledVector(effect.offset, tail / 2);
        along = lifted.copy(along).multiplyScalar(length).addScaledVector(effect.offset, -tail);
        // A close obstruction can lie behind an overhanging muzzle.
        if (along.dot(projectile.direction) <= 0) { line.visible = false; return; }
        length = along.length(); along.divideScalar(length);
      }
    } else if (!this.size.exact && lift > 0 && travelled - length < blend && length > 0) {
      const nose = lift * Math.max(0, 1 - travelled / blend), tail = lift * (1 - (travelled - length) / blend);
      line.position.y -= (nose + tail) / 2;
      along = lifted.copy(along).multiplyScalar(length);
      along.y += tail - nose;
      length = along.length(); along.divideScalar(length);
    }
    line.visible = length > 0.001 && (!this.ai.playerVision || this.ai.playerVision.contains(line.position));
    if (shell) {
      if (line.visible) {
        showShell(effect,along,length);
        this.trail(line.position, along, travelled - shell.length, moved);
      }
      return;
    }
    line.quaternion.setFromUnitVectors(TRACER_UP, along);
    const width = this.size.drawnRadius * this.look.spread;
    line.scale.set(width, this.size.exact ? length : Math.max(0.03, length), width);
    if (effect.body && line.visible) {
      // Invert the streak's nonuniform stretch. Only the tail should
      // lengthen with speed. Keep the far edge of the sweet on the hit.
      const size = effect.bodyScale;
      effect.body.matrix.makeScale(size/width, size/line.scale.y, size/width)
        .multiply(forward.makeRotationZ(travelled*.41))
        .setPosition(0,.5-.5*size/line.scale.y,0);
      effect.body.matrixWorldNeedsUpdate = true;
    }
  }
  endProjectileVisual(projectile, hit, impact) {
    const effect = projectile.visual;
    if (effect) {
      effect.flight = null;
      projectile.visual = null;
      // Always show the final segment once, even on a point-blank hit.
      // A luminous round then fades in real time, independent of refresh rate.
      effect.held = this.look.holds && effect.line.visible ? 2 : 0;
      effect.line.visible = effect.held > 0;
    }
    // The blast already owns the impact, even if the pool evicted the round.
    if (this.shells?.[projectile.shot.rules.projectileLook]) return;
    if (impact && hit?.shielded) {
      const p = hit.point;
      if (p && (!this.ai.playerVision || this.ai.playerVision.contains(p)))
        this.candy.stop(p, this.ai.world.floorAt(p.x, p.z).y, AMMO_RULES[projectile.shot.rules.ammoKind]?.candy);
    } else if (impact && hit && !hit.dodged) {
      const colored = this.size.friendlyFire || projectile.shot.policy.tracerHitMode === "any-actor"
        ? Boolean(hit.target) : hit.target === this.player;
      this.placeImpact(hit.point, colored && !hit.ricochet, projectile.direction, projectile.shot.rules.ammoKind, hit.ricochet);
    }
  }
  // An actor hit breaks the round's sweet on along the bullet (direction:
  // its travel; ammo: the round's kind, ammunition.js); anything else sparks
  // in its colour back toward the shooter and throws its pieces that way.
  placeImpact(point, hit, direction, ammo, ricochet = false) {
    if (this.ai.playerVision && !this.ai.playerVision.contains(point)) return;
    impactAxis.copy(direction).normalize();
    const rules = AMMO_RULES[ammo];
    if (hit) {
      // Keep the shell just beyond the sight at fighting distance. Cap
      // its span in metres so a far hit cannot light up a whole squad.
      const camera = this.render.camera;
      const span = this.size.candyCrack && camera?.isPerspectiveCamera
        ? Math.min(1.45, .081 * camera.getViewSize(sphereDistance(camera.position, point), viewSize).y) : 1;
      this.candy.burst(point, impactAxis, rules?.candy, undefined, span);
      return;
    }
    const slot = this.impacts.spark[this.impacts.cursor++ % IMPACTS];
    slot.age = 0;
    const glint = ricochet && this.size.ricochet;
    slot.glint = Boolean(glint);
    slot.fx.setColors(glint || sparkColors.get(rules?.tracer ?? TRACER_RED));
    const root = slot.fx.root, camera = this.render.camera;
    root.position.copy(point);
    impactAxis.negate();
    if (glint && camera?.isPerspectiveCamera) {
      // Slope the wall spark out past the reticle. Cap its reach in the
      // world, so a distant bounce stays next to the plate that took it.
      camera.getViewSize(sphereDistance(camera.position, point), viewSize);
      const size = Math.min(4.5, .15 * viewSize.y), side = this.impacts.cursor % 2 ? 1 : -1;
      root.scale.set(size, .2 * size, .36);
      root.quaternion.copy(camera.quaternion);
      root.rotateZ(side * .62).translateX(side * .16 * size).translateZ(.32);
    } else {
      root.scale.setScalar(.36);
      root.quaternion.setFromUnitVectors(AXIS, impactAxis);
    }
    this.showImpact(slot);
    const world = this.ai.world;
    this.candy.burst(point, impactAxis, rules?.candy, world.floorHeightAt?.(point.x, point.z) ?? world.floorAt(point.x, point.z).y);
  }
  effect(from, to, hit, impact) {
    if (impact) this.placeImpact(to, hit, impactAxis.copy(to).sub(from));
  }
  showImpact(slot) {
    // Keep the initial gleam for a few ticks within the same lifetime.
    slot.fx.show(slot.glint ? slot.age * (slot.age / slot.fx.life) : slot.age);
    if (slot.fx.root.visible && this.ai.playerVision && !this.ai.playerVision.contains(slot.fx.root.position))
      slot.fx.root.visible = false;
  }
  updateImpactSparks(dt) {
    if (this.shells) this.burn.value = 1 + .13*Math.sin(this.burnTime += dt*43);
    if (this.look.holds) for (const effect of this.effects) {
      if (!effect.held) continue;
      if (effect.held === 2) { effect.held = 1; continue; }
      if (effect.body) effect.body.visible = false;
      const fade = !effect.shell && this.size.tracer.fade;
      effect.held = fade ? Math.max(0, effect.held - dt / fade) : 0;
      effect.line.visible = effect.held > 0;
      effect.line.material.opacity = effect.held * effect.held;
    }
    this.candy.update(dt);
    this.smoke?.update(dt);
    for (const slot of this.impacts.spark) {
      if (!(slot.age < slot.fx.life)) continue;
      slot.age += dt;
      this.showImpact(slot);
    }
  }
}
