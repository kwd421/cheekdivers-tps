import { updateAimInput } from "./aim-input.js";
import { random as simulationRandom } from "../simulation/context.js";
import { aimBeamRay } from "../simulation/aim-beam.js";
import { groundRay, project, rotateDirection, shotDirection } from "../simulation/combat-math.js";
import { aimThroughWorld, solidPast } from "../simulation/aim-ray.js";
import { canUsePersonalGun } from "../game/vehicle-drive.js";
import { TPS_CAMERA } from "../../content/camera/tps.js";
import { intersectActor, intersectPose } from "../../engine/body-shapes.js";
import { modStats, partsSignature } from "./weapon-mods.js";
import { RecoilDisplacement, recoilProfile, sampleRecoil } from "./weapon-recoil.js";
import { AngleRecoil } from "./angle-recoil.js";
import { composeScatter, patternDirection, patternWidth, pelletFanDegrees, pelletFanWidth, sampleScatterYaw, scatterInCone } from "./weapon-handling.js";
import { ballisticsOf, bulletBody, CHEST_HEIGHT } from "./ballistics.js";
import { Vec3 } from "../../engine/lib/math/vec3.js";
import { painFactor } from "../simulation/player-stamina.js";
import { weaponFamily } from "../../content/weapons.js";
import { rulesOf } from "../../content/games/rules-of.js";
// The aim plane: Butter's gun height (actors/butter-profile.js), so a shot flies level.
const GUN_HEIGHT = 0.77;
// How far up an actor a shot is aimed: its authored aim height, or the aim plane's.
export const actorAimHeight = (actor) => actor.bodyProfile?.aimHeight ?? GUN_HEIGHT;
export const SIGHT_DOT_RADIUS = 5;
// The crosshair circle never closes under this (px at 1080): its ticks need a gap.
const CONE_MIN_RADIUS = 6;
const UP_SCREEN = Object.freeze({ x: 0, y: -1 });

// Screen-space aiming is also the input to the ballistic ray, not a decorative cursor.
export const AIM_PROFILES = {
  pistol: {
    hip: 25,
    ads: 7,
    max: 56,
    bloom: 0.22,
    settle: 2.4,
  },
  smg: {
    hip: 34,
    ads: 8,
    max: 76,
    bloom: 0.18,
    settle: 1.9,
  },
  carbine: {
    hip: 34,
    ads: 8,
    max: 76,
    bloom: 0.18,
    settle: 1.9,
  },
  shotgun: {
    hip: 42,
    ads: 23,
    max: 86,
    bloom: 0.42,
    settle: 1.5,
  },
  marksman: {
    hip: 40,
    ads: 6,
    max: 92,
    bloom: 0.42,
    settle: 1.3,
  },
};

// Each shot twists the crosshair by up to this much either way; it eases
// back (time constant ~0.1 s).
const SHOT_ROLL = (15 * Math.PI) / 180;

// Mouse movement after firing shorter than this (m on the ground) keeps the
// recoil recovering (design 2026-10-25).


export class AimRig {
  constructor(combat, view) {
    this.targetRay = { origin: new Vec3(), direction: new Vec3() };
    this.combat = combat;
    this.view = view;
    this.recoil = new RecoilDisplacement();
    // The game's kick in angles (rules angleRecoil), used with the locked
    // third-person camera: aim-input.js.
    this.angle = new AngleRecoil();
    this.anglesKick = false;
    this.recoilPitch = this.recoilYaw = 0;
    this.screen = { x: 0, y: 0 };
    this.bloom = 0;
    this.kickPeak = 0;
    this.ads = 0;
    this.radius = 25;
    // Enemies with a weak point under the crosshair: id -> that weak point's body part (or null).
    this.weakTargets = new Map();
    // Where the shot would really land (refreshLanding), shown while something takes it first.
    this.landing = { x: 0, y: 0, z: 0, shown: false };
    this.worldUp = new Vec3(0, 1, 0);
    this.update = updateAimInput;
    this.view?.bind(this);
  }
  get profile() {
    const instance = this.combat.active?.instance;
    const key = (instance?.kind || "pistol") + partsSignature(instance);
    if (this.profileKey !== key) {
      this.profileKey = key;
      const base = AIM_PROFILES[weaponFamily(instance?.kind)] || AIM_PROFILES.pistol,
        mods = modStats(instance);
      this.modifiedProfile = {
        ...base,
        ads: base.ads * mods.adsSpread,
        aimSpeed: mods.aimSpeed,
        zoom: mods.zoom,
        recoil: recoilProfile(instance?.kind || "pistol", mods),
        angle: rulesOf(this.combat.ai.map).angleRecoil?.[weaponFamily(instance?.kind || "pistol")] ?? null,
      };
    }
    return this.modifiedProfile;
  }

  get pelletSpreadAngle() {
    const rules = this.combat.active?.runtime.rules;
    return ((rules?.spread || 0.068) * this.radius) / AIM_PROFILES.shotgun.hip;
  }
  get displayedRadius() {
    const input = this.combat.frameInput;
    if (this.combat.active?.runtime.rules.handling) {
      // Exact bullets: the circle is the cone they fly in (coneDegrees).
      if (this.exact) return Math.max(CONE_MIN_RADIUS * input.height / 1080,
        Math.tan(this.coneDegrees / 2 * Math.PI / 180) * input.projection.elements[5] * input.height / 2);
      // Third person: the scatter's true angle on screen (projection [5] =
      // 1 / tan(half fov)), the crosshair is where the shots go from the eye.
      if (input.thirdPerson) return 20 * input.height / 1080 +
        Math.tan(this.angularScatterDegrees * Math.PI / 180) * input.projection.elements[5] * input.height / 2;
      return (20 + this.angularScatterDegrees * 5) * input.height / 1080;
    }
    if ((this.combat.active?.runtime.rules.pellets || 1) <= 1) return this.radius;
    const runtime = this.combat.active.runtime, pose = runtime.firingPose?.();
    if (!pose) return this.radius;
    const muzzle = new Vec3().fromArray(runtime.playerMuzzle([], pose.player, pose.mount, pose.side));
    const target = this.sampleTarget(false), radius = muzzle.distanceTo(target) * this.pelletSpreadAngle;
    const a = project(target, input), b = project(target.clone().addScaledVector(input.right, radius), input);
    return Math.max(5, Math.abs(b.x - a.x) * input.width * 0.5);
  }
  reset() {
    this.recoil.reset();
    this.angle.reset();
    this.bloom = 0;
    // The roll is left to ease back on its own: bare hands reset every frame.
    this.kickPeak = 0;
    this.combat.active?.runtime?.resetHandling(this.ads);
    this.weakTargets.clear();
    const pointer = this.combat.frameInput.pointer || this.screen;
    this.recoil.clip(pointer.x, pointer.y, this.combat.frameInput.width, this.combat.frameInput.height, this.screen);

    // ADS release still runs through updateZoom's existing captured pivot.
  }
  // Weak point credit at firing: the centre ray, and while aiming down sights
  // the whole sight dot (its rim at 8 points): a weak point under any part of
  // the dot counts, not only under its exact centre.
  refreshWeakTargets() {
    this.weakTargets.clear();
    if (!this.combat.input.aimBeam) return;
    const rim = this.ads > 0.5 ? SIGHT_DOT_RADIUS : 0;
    for (let i = 0; i <= (rim ? 8 : 0); i++) {
      const a = (i * Math.PI) / 4, r = i ? rim : 0;
      const ray = aimBeamRay(this.combat.input.aimBeam, Math.cos(a) * r, Math.sin(a) * r);
      // Third person: only weak points past the body and before the first solid
      // (the whole raid is in sight there, walls are not; docs/tps-camera.md).
      const span = this.combat.frameInput?.thirdPerson ? this.thirdSpan(ray) : null;
      for (const enemy of this.combat.ai.enemies) {
        if (!enemy.alive || !(this.combat.seesEnemy?.(enemy) ?? enemy.visibleToPlayer) || this.weakTargets.has(enemy.id)) continue;
        const hit = intersectActor(enemy, ray.origin, ray.direction, { weakOnly: true, from: span?.start, maxDistance: span?.end ?? Infinity });
        if (hit) this.weakTargets.set(enemy.id, hit.part);
      }
    }
  }
  // The stretch of a third-person ray that can be aimed at: from past the
  // body to the first solid (aimThroughWorld).
  thirdSpan(ray) {
    const o = ray.origin, d = ray.direction, body = this.thirdBody ||= new Vec3(), end = this.thirdEnd ||= new Vec3();
    body.copy(this.combat.player.position).y += 1;
    const start = aimThroughWorld(o.x, o.y, o.z, d.x, d.y, d.z, body,
      this.thirdSolid ||= solidPast(this.combat), TPS_CAMERA.aimReach, end);
    const span = this.span ||= { start: 0, end: 0 };
    span.start = start; span.end = end.distanceTo(o);
    return span;
  }
  // ground: the ground point under the cursor only (a throw lands where the
  // cursor is, not on the enemy or cover under it; user 2026-11-10).
  sampleTarget(spread = true, ground = false, out = new Vec3()) {
    const { player, input, ai } = this.combat;
    if (!input.pointer.inside || !input.aimBeam) return out.copy(player.aimTarget);
    // Mapped scatter is applied in direction space, never this pixel disk.
    spread = spread && !this.combat.active?.runtime.rules.handling;
    const angle = spread ? simulationRandom() * Math.PI * 2 : 0,
      radius = spread ? Math.sqrt(simulationRandom()) * this.radius : 0;
    const x = Math.cos(angle) * radius, y = Math.sin(angle) * radius;
    const ray = aimBeamRay(this.combat.input.aimBeam, x, y, this.targetRay);
    // Third person: the screen-centre ray meets the world past the body
    // (docs/tps-camera.md); top-down: the gun-height plane.
    const third = this.combat.frameInput?.thirdPerson;
    let start = 0, result;
    if (third) {
      const o = ray.origin, d = ray.direction, body = this.thirdBody ||= new Vec3();
      body.copy(player.position).y += 1;
      start = aimThroughWorld(o.x, o.y, o.z, d.x, d.y, d.z, body,
        this.thirdSolid ||= solidPast(this.combat), TPS_CAMERA.aimReach, out);
      result = out;
    } else result = groundRay(ray, player.position.y + GUN_HEIGHT, out);
    if (ground) return result;
    // Standing cover under the cursor is aimed at like an enemy.
    let nearest = third ? result.distanceTo(ray.origin) : Infinity;
    const cover = this.combat.cover.rayHit(ray.origin, ray.direction) ?? Infinity;
    if (cover < nearest && cover >= start) {
      nearest = cover;
      result.copy(ray.origin).addScaledVector(ray.direction, nearest);
    }
    // The enemy under the unspread crosshair (captureShotAim).
    if (!spread) this.aimedActor = null;
    // Exact: the body bullets hit, aimed at where the ray meets it.
    const ballistics = ballisticsOf(ai.map), { exact } = ballistics;
    // Converge the offset barrel on the first body the reticle actually
    // touches. Ignoring a teammate here aims past them at the ground, even
    // while the shot's collision test correctly includes their body.
    const party = third && exact && ballistics.friendlyFire ? ai.players : null;
    const npcs = ai.enemies.length, count = npcs + (party?.length ?? 0);
    for (let i = 0; i < count; i++) {
      const actor = i < npcs ? ai.enemies[i] : party[i - npcs];
      if (i < npcs) {
        if (!actor.alive || !(this.combat.seesEnemy?.(actor) ?? actor.visibleToPlayer)) continue;
      } else if (actor === player || actor.dead || actor.extracted || !actor.hitPose ||
          (player.vehicle && actor.vehicle === player.vehicle)) continue;
      const hit = intersectPose(bulletBody(ballistics, actor), ray.origin, ray.direction, {
        // Past the player's body; an enemy that close is met there if the ray is still in it.
        from: start, maxDistance: nearest, flight: exact, whole: exact,
      });
      if (hit) {
        nearest = hit.distance;
        if (!spread) this.aimedActor = actor;
        if (exact) {
          result.copy(ray.origin).addScaledVector(ray.direction, nearest);
          continue;
        }
        // Snap to the target's body centre at its authored aim height.
        // Ordinary standing actors use the same height as the ground aim plane.
        actor.hitPose.origin(result);
        result.y += actorAimHeight(actor);
      }
    }
    return result;
  }
  // The game's shares of the player's gun numbers (rules gunView:
  // content/games/shoulder.js), or null: the gun table's own.
  get gunView() { return rulesOf(this.combat.ai.map).gunView ?? null; }
  // Its reach share as a number (sent to the worker's mirror for the distance label).
  get reachShare() { return this.gunView?.range ?? 1; }
  get angularScatterDegrees() {
    const active = this.combat.active;
    active.runtime.syncHandling();
    // The crouch bonus is an authored overlay.
    return active.runtime.handling.scatterDegrees *
      (this.combat.player.crouched ? 0.8 : 1) * (this.gunView?.scatter ?? 1);
  }
  // The game's bullets are judged by their own path (ballistics.js).
  get exact() { return ballisticsOf(this.combat.ai.map).exact; }
  // The whole cone an exact gun's bullets leave in: its scatter and its pellet
  // fan or pattern (weapon-handling.js patternDirection).
  get coneDegrees() {
    const rules = this.combat.active.runtime.rules;
    return this.angularScatterDegrees + patternWidth(rules.pattern) +
      pelletFanWidth(rules, this.ads) * (this.gunView?.fan ?? 1);
  }
  // Exact games: where a shot now would land when something between the gun and
  // the aim point takes it (firing-line.js), for the small mark there.
  refreshLanding() {
    const { player, active, shotResolution } = this.combat, { landing } = this;
    landing.shown = false;
    const pose = this.exact && canUsePersonalGun(player) && active?.runtime.firingPose?.();
    if (!pose || !this.combat.input.pointer.inside || !this.combat.input.aimBeam) return;
    const chest = this.gunChest ||= new Vec3(), muzzle = this.gunMuzzle ||= new Vec3();
    chest.copy(player.position).y += CHEST_HEIGHT;
    muzzle.fromArray(active.runtime.playerMuzzle(this.muzzlePoint ||= [], pose.player, pose.mount, pose.side));
    const line = shotResolution.lineOf(player, chest, muzzle, this.sampleTarget(false, false, this.landingAim ||= new Vec3()));
    if (!line.block && !line.short) return;
    landing.x = line.end.x; landing.y = line.end.y; landing.z = line.end.z;
    landing.shown = true;
  }
  captureShotAim() {
    this.refreshWeakTargets();
    this.aimedActor = null;
    const point = this.sampleBaseAim(), weakPointAimed = this.weakTargets.size > 0;
    return { point, weakPointAimed, weakTargets: [...this.weakTargets], onActor: weakPointAimed || this.aimedActor !== null };
  }
  sampleBaseAim(target = this.sampleTarget(false)) {
    const player = this.combat.player, body = player.position;
    // Exact bullets go where the crosshair is, at her feet too.
    if (!this.combat.input.pointer.inside || !this.exact && target.distanceTo(body) < 0.7)
      target.set(body.x + Math.sin(player.yaw) * 15, body.y + 1,
        body.z + Math.cos(player.yaw) * 15);
    return target;
  }
  sampleShotDirection(origin, baseAim, rules = this.combat.active?.runtime.rules) {
    // The caller supplies its obstruction-adjusted muzzle. Recoil is already
    // in this.screen; applying another direction offset here would double it.
    if (rules?.handling) {
      const direction = this.aimDirection(origin, baseAim);
      if (this.exact) return scatterInCone(direction, this.coneDegrees);
      const angle = sampleScatterYaw(this.angularScatterDegrees), half = angle / 2,
        qx = 0 * Math.sin(half), qy = 1 * Math.sin(half), qz = 0 * Math.sin(half), qw = Math.cos(half),
        vx = direction.x, vy = direction.y, vz = direction.z,
        tx = 2 * (qy * vz - qz * vy), ty = 2 * (qz * vx - qx * vz), tz = 2 * (qx * vy - qy * vx);
      return direction.set(vx + qw * tx + qy * tz - qz * ty,
        vy + qw * ty + qz * tx - qx * tz, vz + qw * tz + qx * ty - qy * tx);
    }
    const target = this.combat.input.pointer.inside ? this.sampleTarget(true) : baseAim;
    return target.clone().sub(origin).normalize();
  }
  // From the muzzle to the aim point (her facing if they meet).
  aimDirection(origin, baseAim) {
    const direction = baseAim.clone().sub(origin).normalize();
    if (direction.lengthSq() < 0.001)
      direction.set(Math.sin(this.combat.player.yaw), 0, Math.cos(this.combat.player.yaw));
    return direction;
  }
  // Pellet i of a shot with mapped scatter. Duckov: pellets fan evenly across
  // the shot angle, each with its own scatter draw; exact pellets fill the cone.
  // A gun with a pellet pattern (rules.pattern, exact games): one scatter draw
  // and one turn for the shot (at pellet 0), each pellet its place in the pattern.
  samplePelletDirection(origin, baseAim, rules, i) {
    if (this.exact && rules.pattern) {
      if (i === 0 || !this.patternAxis) {
        this.patternAxis = scatterInCone(this.aimDirection(origin, baseAim), this.angularScatterDegrees);
        this.patternTurn = simulationRandom() * Math.PI * 2;
      }
      return patternDirection(this.patternAxis.clone(), rules.pattern, i, this.patternTurn);
    }
    const direction = this.sampleShotDirection(origin, baseAim, rules);
    return this.exact ? direction : rotateDirection(direction, this.worldUp,
      pelletFanDegrees(rules, this.ads, i) * (this.gunView?.fan ?? 1) * Math.PI / 180);
  }
  shot(rules) {
    // Third person kicks straight up the screen (the camera pitches up).
    const direction = this.combat.frameInput?.thirdPerson ? UP_SCREEN
      : shotDirection(this.screen, this.combat.player, this.combat.frameInput);
    const lateral = { x: -direction.y, y: direction.x };
    const profile = this.profile.recoil;
    const pain = painFactor(this.combat.player);
    if (this.anglesKick) {
      // In angles: the stance's share of the gun family's pattern step.
      const row = this.profile.angle;
      this.angle.shot(row, (1 - (1 - row.ads) * this.ads) * (this.combat.player.crouched ? row.crouch : 1) * pain, simulationRandom);
    } else {
      const sampled = sampleRecoil(profile, this.ads, this.combat.frameInput.height);
      this.recoil.shot(
        (direction.x * sampled.vertical + lateral.x * sampled.horizontal) * pain,
        (direction.y * sampled.vertical + lateral.y * sampled.horizontal) * pain,
        profile, sampled.recoverySpeed, rules.cycle,
      );
    }
    if (rules.handling) this.combat.active.runtime.shotHandling(rules);
    else this.bloom = Math.min(1, this.bloom + this.profile.bloom);
    this.twist();
    this.kickPeak = this.spreadExtra();
  }
  // Every attack (a shot, a punch) twists the crosshair up to SHOT_ROLL
  // either way; it eases back. A punch neither spreads nor kicks it.
  twist() {
    if (rulesOf(this.combat.ai.map).aimRoll === false) return;
    this.roll = (simulationRandom() * 2 - 1) * SHOT_ROLL;
  }
  // Spread above its resting value: scatter degrees, or bloom when unmapped.
  spreadExtra() {
    const runtime = this.combat.active?.runtime;
    if (!runtime?.rules.handling) return this.bloom;
    return Math.max(0, runtime.handling.scatterDegrees - composeScatter(runtime.rules, runtime.handling.ads).base);
  }
  dispose() {
    this.view?.dispose();
    this.reset();
  }
}
