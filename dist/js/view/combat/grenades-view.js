import * as THREE from "three";
import { localPoint } from "../../engine/lib/geometry/rotated-rect.js";
import { animeRealism } from "../../engine/core/scene-look.js";
import { setFlashLights } from "../../engine/render/actors/nilo-toon.js";
import { marksStandInWorld } from "../core/world-marks.js";
import { PuffBlastFX } from "./puff-blast-fx.js";
import { BeamBlastFX, FIZZLE_PARTS, BEAM_PARTS } from "./beam-blast-fx.js";
import { toon } from "../actors/sd-toon.js";
import { GROUND_DECAL_LIFT } from "../../content/maps/geometry/landscape.js";
import { GRENADE, GRAVITY, BALL, surfaceRoll, shockwaveRadius } from "../../rules/simulation/grenade-rules.js";
import { ITEMS } from "../../content/inventory/items.js";
import { FIRE } from "../../content/simulation/burn.js";
import { FireView } from "./fire-view.js";
import { acquireRuntimeObject, releaseRuntimeObject } from "../core/runtime-objects.js";
import { grenadeModel, VISUAL_LIFT } from "./grenade-models.js";
import { throwableOf } from "../../rules/combat/grenades.js";
import { CALLS } from "../../content/calls.js";
import { GroundDecalBatch, projectGround } from "../../engine/render/ground-projection.js";
import { EffectPool, MeshEffectBatch, RibbonEffectBatch } from "../../engine/render/effect-batch.js";
import { crossingSlots, enemyThrowableSlots } from "../../rules/ai/patrol-waves.js";
import { sentryShellSlots } from "../../rules/combat/support-sentries.js";
import { flyoverBlastSlots } from "../../rules/combat/flyover-cast.js";
import { rulesOf } from "../../content/games/rules-of.js";
// How far either side of a blast the ground's slope is measured (m).
const SLOPE_REACH = 2, slopeNormal = new THREE.Vector3();
const departure = new THREE.Vector3();
const releasePose = new THREE.Matrix4(), gripTime = .12;
const PREVIEW_DOTS = 32, PREVIEW_BOUNCES = 3, PREVIEW_STEP = 1 / 30;
const PREVIEW_POINTS = Math.ceil(GRENADE.fuse / PREVIEW_STEP) + 2;
const FIRE_RADIUS = GRENADE.radius * FIRE.reach;
// A call's beacon shows no area: where it lands is not where it strikes.
const showsArea = (kind) => !CALLS[kind];
const BEAM_GLOW = new THREE.Color(0xff3a50), PUFF_GLOW = new THREE.Color(0xffa860);
// Median of the bright fire in the reference frames, q0 6246 and q2 370.
const HOT_GLOW = new THREE.Color(0xf9ca92), COOLING_GLOW = new THREE.Color(0xee854f);
// A beacon whose call went out unspent burns away where it lies (user
// 2026-11-10): at each snap a fizzle of arcs and sparks (beam-blast-fx.js)
// and its shell a step more charred, the lens out after the first; over its
// last share (fall) it crumples into the ground. Seconds.
const BURN = { seconds: 0.75, snaps: [0, 0.2, 0.42], char: ["#4a3036", "#2a2024", "#151113"], radius: 0.55, fall: 0.35 };
// One ring and one growing fill for all live warnings. As with the fleet
// shadows, project their actual geometry onto the ground under each mark.
const dangerFill = new THREE.Color(0xff2a1a), dangerRing = new THREE.Color(0xff3b2a);
const flat = new THREE.Quaternion(), size = new THREE.Vector3();
const wake = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
function warnings(scene, geometry, capacity) {
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false });
  const batch = new MeshEffectBatch(scene, geometry.rotateX(-Math.PI / 2), material, capacity, { order: 2, fixed: true });
  projectGround(batch.mesh).userData.groundProjectionStamp = true;
  return batch;
}

export class GrenadesView {
  constructor(combat) {
    this.combat = combat;
    this.live = new Map();
    this.burning = [];
    this.burnAt = new THREE.Vector3();
    this.beaconChar = BURN.char.map(toon);
    this.blasts = [];
    // The blast itself: a cartoon puff cloud (puff-blast-fx.js), sized to the
    // damage radius.
    const { map } = combat.ai, crossings = rulesOf(map).patrolWaves?.oppositeCrossings;
    // The local kit doesn't describe other players' aircraft. Reserve their
    // runs too, but a gun hit needs no muffin cloud or shrapnel emitters.
    const players = combat.ai.players?.length || 1;
    const calls = players === 1 ? combat.session?.raid?.calls ?? combat.supportCalls?.mapCalls ?? Object.keys(CALLS) : Object.keys(CALLS);
    const rounds = players * flyoverBlastSlots(calls.filter(kind => CALLS[kind]?.run?.blast?.look === "round"));
    const shells = sentryShellSlots(map, true), airborne = enemyThrowableSlots(rulesOf(map).patrolWaves) + shells;
    if (shells) this.wakes = RibbonEffectBatch.wake(combat.view.render.scene, wake.length, shells, "Shell slipstream");
    const reserve = (combat.ai.world.vehicles?.length ?? 0) + airborne +
      (crossings ? (crossingSlots(rulesOf(map).patrolWaves) + 1) * crossings.members.length : 0) +
      players * (flyoverBlastSlots(calls) + calls.filter(kind => CALLS[kind]?.orbital).length);
    this.fragRadius = rulesOf(map).grenadeRules?.radius ?? GRENADE.radius;
    this.release = rulesOf(map).grenadeRules?.view;
    this.fills = warnings(combat.view.render.scene, new THREE.CircleGeometry(1, 56), 16 + airborne);
    this.rings = warnings(combat.view.render.scene, new THREE.RingGeometry(1 - .12 / GRENADE.radius, 1, 56), 16 + airborne);
    this.fx = new PuffBlastFX(combat.view.render.scene, reserve - rounds, marksStandInWorld(combat), rounds);
    this.blastAt = new THREE.Vector3();
    this.heightAt = (x, z) => combat.ai.world.floorHeightAt(x, z);
    // Blast light is an additive ground glow, not a PointLight: a scene light
    // costs every pixel every frame (~0.5 ms at 1440p on an iGPU) even at zero
    // intensity, and adding one per blast would recompile every shader.
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext("2d"), fade = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    fade.addColorStop(0, "rgba(255,255,255,1)");
    fade.addColorStop(0.35, "rgba(255,255,255,.45)");
    fade.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, 64, 64);
    this.glowTexture = new THREE.CanvasTexture(canvas);
    this.groundGlow = new GroundDecalBatch(combat.view.render.scene, new THREE.MeshBasicMaterial({
      map: this.glowTexture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, alphaTest: 1e-6,
    }), 48 + reserve, { order: 2, fixed: true });
    this.glowPool = new EffectPool(() => ({ at: new THREE.Vector3(), color: new THREE.Color(), afterglow: 0 }), 48 + reserve, { fixed: true });
    // A beam weapon's blast (blast look "beam"): plasma, not powder.
    this.beamFx = new BeamBlastFX(combat.view.render.scene, players);
    this.previewPath = Array.from({ length: PREVIEW_POINTS }, () => new THREE.Vector3());
    this.previewLengths = new Float64Array(PREVIEW_POINTS);
    this.previewVelocity = new THREE.Vector3();
    this.previewPoint = new THREE.Vector3();
    this.previewNormal = new THREE.Vector3();
    this.previewLocal = { x: 0, z: 0 };
    this.preview = this.createPreview();
  }
  fire() { return new FireView(this.combat); }
  effectRadius(kind) { return ITEMS[kind]?.throwable === "fire" ? FIRE_RADIUS : this.fragRadius; }
  now() { return performance.now(); }
  previewVisible(on) { this.preview.visible = on; }
  previewPlan(plan, held) { this.held = held; this.showPreview(plan); }
  createPreview() {
    const material = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false });
    const group = new THREE.Group();
    group.visible = false;
    this.dotGeometry = new THREE.SphereGeometry(0.045, 8, 6);
    this.dots = Array.from({ length: PREVIEW_DOTS }, () => {
      const dot = new THREE.Mesh(this.dotGeometry, material);
      group.add(dot);
      return dot;
    });
    this.discGeometry = new THREE.CircleGeometry(GRENADE.radius, 56).rotateX(-Math.PI / 2);
    this.ringGeometry = new THREE.RingGeometry(GRENADE.radius - 0.12, GRENADE.radius, 56).rotateX(-Math.PI / 2);
    this.disc = new THREE.Mesh(this.discGeometry, new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.12, depthWrite: false }));
    this.ring = new THREE.Mesh(this.ringGeometry, new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.45, depthWrite: false }));
    this.disc.renderOrder = this.ring.renderOrder = 2;
    group.add(this.disc, this.ring);
    this.bounceGeometry = new THREE.SphereGeometry(0.11, 10, 8);
    const bounceMaterial = new THREE.MeshBasicMaterial({ color: 0xffd08a, transparent: true, opacity: 0.85, depthWrite: false });
    this.bounceDots = Array.from({ length: PREVIEW_BOUNCES }, () => {
      const dot = new THREE.Mesh(this.bounceGeometry, bounceMaterial);
      group.add(dot);
      return dot;
    });
    this.previewMaterials = [material, this.disc.material, this.ring.material, bounceMaterial];
    // A support call's beacon (content/calls.js kind "support") marks blue.
    this.combat.view.render.scene.add(group);
    return group;
  }

  // Outward normal of the box face a point sits on (top face -> up). Terrain
  // hits come back as a bare { kind: "terrain" } record: ground, so up.
  faceNormal(record, at) {
    if (!Number.isFinite(record.maxY) || !record.w || !record.d) return this.previewNormal.set(0, 1, 0);
    const local = localPoint(record, at.x, at.z, this.previewLocal),
      gapX = record.w / 2 - Math.abs(local.x), gapZ = record.d / 2 - Math.abs(local.z);
    // Nearest face in metres: the top unless a side is closer.
    if (record.maxY - at.y <= Math.min(gapX, gapZ)) return this.previewNormal.set(0, 1, 0);
    const side = gapX <= gapZ,
      nx = side ? Math.sign(local.x) : 0, nz = side ? 0 : Math.sign(local.z),
      a = record.angle || 0, c = Math.cos(a), s = Math.sin(a);
    return this.previewNormal.set(nx * c + nz * s, 0, -nx * s + nz * c);
  }

  // Trace to the first bounce and estimate the skid within the existing point budget.
  showPreview({ origin, velocity, time }) {
    const { sight } = this.combat.ai, path = this.previewPath, lengths = this.previewLengths,
      v = this.previewVelocity.copy(velocity), p = this.previewPoint.copy(origin);
    const sticky = this.release && CALLS[this.held];
    let count = 1, bounces = 0, landed = false;
    path[0].copy(p);
    // A high lob can outlast the old fuse. Span the flight with the same
    // trace budget and include the ball's air drag on long, flat throws.
    const step = Math.max(PREVIEW_STEP, ((time || 0) + (this.release ? 2.65 : .5)) / (path.length - 1));
    const drag = 1 - BALL.linearDamping * step;
    // Jolt advances velocity before position. Include half a physics tick of drop.
    const drop = .5 * GRAVITY * step * (step + (this.release ? this.combat.ai.physics?.step ?? 1 / 60 : 0));
    while (count < path.length) {
      const next = path[count++].copy(p).addScaledVector(v, step * (.5 + .5 * drag));
      next.y -= drop;
      v.y -= GRAVITY * step;
      v.multiplyScalar(drag);
      // Probe with the bottom of a descending ball so it reaches a roof
      // before its centre passes the edge.
      const lift = this.release && v.y < 0 ? BALL.radius : 0;
      p.y -= lift; next.y -= lift;
      const hit = sight.traceSolid(p, next);
      p.y += lift; next.y += lift;
      if (hit && hit.t < 1) {
        next.lerp(p, 1 - hit.t);
        next.y -= lift;
        const n = this.faceNormal(hit.record, next);
        if (sticky) {
          this.bounceDots[bounces++].position.copy(next);
          break;
        }
        if (n.y <= .5) {
          if (bounces >= PREVIEW_BOUNCES) break;
          const into = v.dot(n);
          v.addScaledVector(n, -into).multiplyScalar(BALL.friction).addScaledVector(n, -into * BALL.restitution);
          this.bounceDots[bounces++].position.copy(next);
          p.copy(next).addScaledVector(n, .08);
          continue;
        }
      } else {
        const floor = this.heightAt(next.x, next.z);
        if (next.y > floor + BALL.radius) { p.copy(next); continue; }
        next.y = floor;
      }
      if (!this.release || sticky) break;
      const n = hit && hit.t < 1 && hit.record.kind !== "terrain" ? this.previewNormal : this.slope(next);
      const into = v.dot(n);
      v.addScaledVector(n, -into);
      if (into < -1) {
        // A glancing roof impact removes less forward speed than a steep hit.
        const keep = landed ? BALL.friction : Math.max(BALL.friction, 1 + (1 + BALL.restitution) * into / (v.length() || 1));
        v.multiplyScalar(keep).addScaledVector(n, -into * BALL.restitution);
      }
      if (!surfaceRoll(this.release, v, !landed, step, n)) break;
      if (!landed && bounces < PREVIEW_BOUNCES) this.bounceDots[bounces++].position.copy(next);
      p.copy(next); p.y += BALL.radius;
      landed = true;
    }
    for (let i = 1; i < count; i++) lengths[i] = lengths[i - 1] + path[i].distanceTo(path[i - 1]);
    const end = path[count - 1], total = lengths[count - 1] || 1;
    let k = 1;
    for (let i = 0; i < PREVIEW_DOTS; i++) {
      const want = total * (i + 1) / PREVIEW_DOTS;
      while (k < count - 1 && lengths[k] < want) k++;
      const span = lengths[k] - lengths[k - 1] || 1;
      this.dots[i].position.lerpVectors(path[k - 1], path[k], Math.min(1, (want - lengths[k - 1]) / span));
    }
    for (let i = 0; i < PREVIEW_BOUNCES; i++) this.bounceDots[i].visible = i < bounces;
    const floor = Math.min(end.y, this.heightAt(end.x, end.z)),
      size = this.effectRadius(this.held) / GRENADE.radius;
    this.disc.scale.setScalar(size);
    this.ring.scale.setScalar(size);
    this.disc.visible = this.ring.visible = showsArea(this.held);
    this.disc.position.set(end.x, floor + GROUND_DECAL_LIFT, end.z);
    this.ring.position.set(end.x, floor + GROUND_DECAL_LIFT + 0.01, end.z);
    this.preview.visible = true;
  }

  create(id, kind, origin, radius = this.effectRadius(kind)) {
    const { combat } = this;
    // All players' throws arrive in the same queue. Only our own round
    // can take the pose of the item visible in our hand on the last draw.
    const carrier = combat.player?.view;
    const thrown = origin.thrower && origin.thrower === combat.player?.eventActor && carrier?.charge?.parent;
    if (thrown) {
      releasePose.copy(carrier.charge.matrixWorld);
      carrier.items.releaseCharge(carrier);
    }
    // The kind's model (grenade-models.js) turns with the ball inside a
    // holder lifted so the bigger model's bottom meets the floor.
    const scene = combat.view.render.scene;
    const mesh = acquireRuntimeObject(scene, grenadeModel(throwableOf(kind) || kind));
    if (!mesh) return;
    const visual = mesh.userData.grenade;
    visual.dangerRadius = showsArea(kind) ? radius : 0;
    visual.fixedMark = Boolean(origin.target);
    if (origin.target) visual.mark.copy(origin.target);
    scene.add(mesh);
    visual.previous.p.copy(origin);
    visual.firing = visual.ballistic;
    visual.current.p.copy(origin);
    visual.previous.q.identity();
    visual.current.q.identity();
    mesh.position.copy(origin);
    visual.release = 0;
    visual.remaining = Infinity;
    visual.thrower = origin.thrower;
    if (thrown) {
      releasePose.decompose(visual.gripOffset, visual.gripTurn, size);
      visual.gripOffset.sub(origin);
      visual.gripOffset.y -= VISUAL_LIFT;
      visual.gripScale = size.x;
      if (visual.gripOffset.lengthSq() < 4) visual.release = gripTime;
    }
    this.live.set(id, visual);
  }
  capture(id, t, r) {
    const visual = this.live.get(id);
    if (!visual) return;
    visual.previous.p.copy(visual.current.p);
    visual.previous.q.copy(visual.current.q);
    visual.current.p.set(t.x, t.y, t.z);
    visual.current.q.set(r.x, r.y, r.z, r.w);
    // Use the first displacement for the bore direction on every client,
    // including when the barrel has already moved into recoil.
    if (visual.firing && !visual.current.p.equals(visual.previous.p)) {
      visual.firing = false;
      departure.subVectors(visual.current.p, visual.previous.p).normalize();
      this.fx.impact(visual.previous.p, .82, departure, -Infinity);
      this.fx.particles.plume(visual.previous.p, departure);
    }
  }
  // An unspent beacon: kept where it lies to burn away (BURN).
  burn(id) {
    const visual = this.live.get(id);
    if (!visual) return;
    this.live.delete(id);
    visual.age = 0;
    visual.snap = 0;
    this.burning.push(visual);
    this.combat.ai.audioView.fizzle?.(1, visual.mesh.position, BURN.snaps);
  }
  burnAway(dt) {
    for (let i = this.burning.length - 1; i >= 0; i--) {
      const v = this.burning[i], t = (v.age += dt);
      while (v.snap < BURN.snaps.length && t >= BURN.snaps[v.snap]) {
        const p = v.mesh.position, char = this.beaconChar[v.snap++];
        this.beamFx.spawn(this.burnAt.set(p.x, this.heightAt(p.x, p.z), p.z), BURN.radius, false, undefined, null, FIZZLE_PARTS);
        for (const [part] of v.parts) part.material = char;
      }
      const u = Math.max(0, (t - (BURN.seconds - BURN.fall)) / BURN.fall);
      v.model.scale.set(1 + 0.3 * u, Math.max(0.001, 1 - u), 1 + 0.3 * u);
      if (t < BURN.seconds) continue;
      releaseRuntimeObject(v.mesh);
      this.burning.splice(i, 1);
    }
  }
  remove(id) {
    const visual = this.live.get(id);
    if (!visual) return;
    releaseRuntimeObject(visual.mesh);
    this.live.delete(id);
  }
  effects(dt) {
    this.burnAway(dt);
    this.fx.update(dt, this.combat.view.render.camera.position);
    this.beamFx.update(dt);
  }
  draw(dt, life, live) {
    this.fills.clear();
    this.rings.clear();
    this.wakes?.clear();
    for (const g of live) {
      const visual = this.live.get(g.id);
      if (!visual) continue;
      visual.remaining = g.fuse - life.alpha * life.fixedStep;
      visual.mesh.position.lerpVectors(visual.previous.p, visual.current.p, life.alpha);
      visual.model.quaternion.slerpQuaternions(visual.previous.q, visual.current.q, life.alpha);
      const at = visual.mesh.position;
      if (!visual.ballistic) visual.mesh.position.y += VISUAL_LIFT;
      else if (this.wakes && !visual.firing) {
        // The iron ball can cover five lengths in a single tick.
        // A short wake follows its tangent, capped on a late snapshot.
        departure.subVectors(visual.previous.p, visual.current.p)
          .multiplyScalar(Math.min(.055, g.fuseTotal - g.fuse) / life.fixedStep).clampLength(0, 2.6);
        for (let i = 0; i < wake.length; i++) wake[i].copy(at).addScaledVector(departure, i / 2);
        this.wakes.addFacing(wake, this.combat.view.render.camera.position, .105, .63);
      }
      const { dangerRadius: radius, mark } = visual;
      if (radius && !visual.fixedMark) mark.set(at.x, Math.min(at.y - VISUAL_LIFT, this.heightAt(at.x, at.z)), at.z);
      if (visual.release > 0) {
        // Physics and the ground warning stay on the exact preview arc.
        // Lift clear of the shoulder before moving toward the centreline.
        visual.release = Math.max(0, visual.release - dt);
        const t = visual.release / gripTime, k = t * t * (3 - 2 * t);
        at.addScaledVector(visual.gripOffset, k);
        at.y -= visual.gripOffset.y * k * (1 - k);
        visual.mesh.quaternion.identity().slerp(visual.gripTurn, k);
        visual.mesh.scale.setScalar(1 + (visual.gripScale - 1) * k);
      }
      if (!radius) continue;
      const progress = Math.min(1, Math.max(0.001, 1 - visual.remaining / (g.fuseTotal ?? GRENADE.fuse)));
      this.rings.add(mark, flat, size.set(radius, 1, radius), dangerRing, .7);
      this.fills.add(mark, flat, size.set(radius * progress, 1, radius * progress), dangerFill, .28);
    }
    this.fills.flush();
    this.rings.flush();
    this.wakes?.flush();
    this.groundGlow.clear();
    let active = 0;
    for (const b of this.blasts) {
      b.age += dt;
      if (b.age >= 0.45) {
        this.glowPool.release(b);
        continue;
      }
      this.blasts[active++] = b;
      let radius = b.radius, opacity = 0.55 * (b.age < 0.05 ? b.age / 0.05 : 1 - (b.age - 0.05) / 0.4);
      if (b.afterglow) {
        const cooling = THREE.MathUtils.smoothstep(b.age, .04, .3);
        b.color.lerpColors(HOT_GLOW, COOLING_GLOW, cooling);
        // The flat stamp carries the full spill where surface lighting is off.
        if (animeRealism.value) opacity *= .72;
        else radius *= 1.38 + .2 * cooling;
      }
      this.groundGlow.stamp(b.at, radius, b.color, opacity);
    }
    // Airborne pulses share the two strongest local lights for this frame.
    // They never own a scorch, a ground stamp or a blast pool entry.
    this.blasts.length = active;
    if (animeRealism.value && this.combat.ai.pulses?.length) {
      for (const pulse of this.combat.ai.pulses) if (pulse.light?.radius) this.blasts.push(pulse.light);
    }
    setFlashLights(this.blasts, this.combat.view.render.camera.position);
    this.blasts.length = active;
    this.groundGlow.flush();
  }
  // The ground's slope under a blast: heights across its scorch's reach.
  slope(center) {
    const h = this.heightAt, r = SLOPE_REACH, { x, z } = center;
    return slopeNormal.set(-(h(x + r, z) - h(x - r, z)) / (2 * r), 1,
      -(h(x, z + r) - h(x, z - r)) / (2 * r)).normalize();
  }
  // blast: grenades.js's (radius, muffin, look; drawn: the radius it is
  // drawn to, none: radius; scorch: its mark's half width, m, none: the grenade's).
  explode(center, floorY, blast = GRENADE, face) {
    const normal = face ? slopeNormal.copy(face) : this.slope(center), radius = blast.drawn ?? blast.radius;
    // A light shell can hit a truck or wall metres above the ground.
    // Keep the flash on that surface and out of the ground decal pass.
    if (blast.look === "impact") {
      this.blastAt.copy(center);
      if (blast.fragments) {
        this.fx.spawn(this.blastAt, radius, false, normal, floorY, 0, "air");
        this.fx.particles.fragments(this.blastAt, blast.fragments, floorY);
      } else this.fx.impact(this.blastAt, radius, normal, floorY);
      return;
    }
    const raised = center.y - floorY > .55 && (face || blast.weight || blast.look === "round");
    const at = this.blastAt.set(center.x, raised ? center.y - (face ? 0 : .2) : floorY, center.z);
    // A heavy landing (a support pod): dust along the ground, no fire or glow.
    if (blast.look === "dust") {
      this.fx.particles.dust(at, normal, blast.puffs);
      if (blast.slam) this.fx.particles.slam(at, normal, blast.heave);
      return;
    }
    if (blast.look === "beam") this.beamFx.spawn(at, radius, false, normal, this.heightAt, BEAM_PARTS, blast.pace);
    else this.fx.spawn(at, radius, blast.muffin !== false, normal, floorY, blast.scorch, blast.look, blast.cookoff,
      blast.weight, shockwaveRadius(blast, rulesOf(this.combat.ai.map).hitStagger?.blast));
    if (face) this.fx.particles.fragments(at, blast.look === "round" ? 3 : 7, floorY, normal);
    if (raised && !blast.weight) return;
    const glow = this.glowPool.take();
    if (!glow) return;
    glow.at.set(center.x, floorY, center.z);
    glow.radius = radius;
    glow.color.copy(blast.look === "beam" ? BEAM_GLOW : PUFF_GLOW);
    glow.afterglow = !blast.look && blast.weight >= 2 ? .4 : 0;
    glow.age = 0;
    this.blasts.push(glow);
  }
  dispose() {
    for (const visual of this.live.values()) releaseRuntimeObject(visual.mesh);
    this.live.clear();
    for (const v of this.burning) releaseRuntimeObject(v.mesh);
    this.burning.length = 0;
    this.blasts.length = 0;
    setFlashLights(null);
    this.glowPool.clear();
    this.fx.dispose();
    this.beamFx.dispose();
    this.groundGlow.dispose();
    this.fills.dispose();
    this.rings.dispose();
    this.wakes?.dispose();
    this.glowTexture.dispose();
    this.preview.removeFromParent();
    for (const m of this.previewMaterials) m.dispose();
    this.dotGeometry.dispose();
    this.discGeometry.dispose();
    this.ringGeometry.dispose();
    this.bounceGeometry.dispose();
  }
}
