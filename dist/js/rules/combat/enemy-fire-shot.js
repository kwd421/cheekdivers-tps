import { random as simulationRandom } from "../simulation/context.js";
import { direction as aimDirection, rotateDirection, offScreen } from "../simulation/combat-math.js";
// EnemyFire methods: one enemy shot - the lane and aim it takes, friendly
// fire checks, the holder's factors and the pellets it fires.
import { intersectPose } from "../../engine/body-shapes.js";
import { segmentDistance } from "../../engine/lib/math/scalar.js";
import { modStats } from "./weapon-mods.js";
import { emitGunshot } from "./gunshot-sound.js";
import { ballisticsOf, CHEST_HEIGHT, SHOT_HEIGHT } from "./ballistics.js";
import { SHOT_POLICIES } from "./shot-resolution.js";
import { coneSample, pelletFanDegrees, pelletFanWidth, sampleScatterYaw, scatterInCone } from "./weapon-handling.js";
import { muzzlePoint, rootPoint, turretPoint } from "../simulation/weapon-pose.js";
import { ANIMATION } from "../simulation/animation-signals.js";
import { combatEvent } from "../simulation/combat-events.js";

const WORLD_UP = { x: 0, y: 1, z: 0 };
// Duckov AICharacterController/CharacterRandomPreset defaults (duckovsrc):
// aimed at the player, scatter x3 while the player runs, x4 while the
// shooter is off screen; the larger applies. The wiki lists no per-preset row.
const SCATTER_IF_TARGET_RUNNING = 3, SCATTER_IF_OFF_SCREEN = 4;
const turned = { muzzle: [0.5, 0.5, 0.5], breech: [0.5, 0.5, 0.5] };
const root = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, point = [0, 0, 0];

// An exact bullet's stray. It never strays down into its own cover: the wall
// the gun was lifted over, or one this near (m) that its line just clears.
// The cone's lower half is turned up then.
const OWN_COVER = 5;
const ahead = { x: 0.5, y: 0.5, z: 0.5 };
function stray(direction, degrees, shot, space, sample) {
  const { y } = direction, from = shot.origin;
  if (sample) coneSample(direction, degrees, sample.radial, sample.turn);
  else scatterInCone(direction, degrees);
  if (direction.y >= y) return direction;
  if (!shot.lift) {
    ahead.x = from.x + direction.x * OWN_COVER; ahead.y = from.y + direction.y * OWN_COVER; ahead.z = from.z + direction.z * OWN_COVER;
    const obstruction = space.traceSolid(from, ahead);
    if (!obstruction || obstruction.record?.kind === "terrain") return direction;
  }
  direction.y = 2 * y - direction.y;
  return direction.normalize();
}

export const enemyShotMethods = {
  // A fixed gun's `muzzle` or `breech` on its body now: turned with the turret it is on.
  mounted({ enemy, fixedWeapon, rangeAttack }, part) {
    const mount = rangeAttack?.gun?.mount;
    if (mount) return mount[part];
    const point = fixedWeapon?.[part], { turret } = enemy.bodyProfile;
    return point && turret && enemy.viewYaw !== undefined
      ? turretPoint(turned[part], point, turret, enemy.viewYaw - enemy.yaw) : point;
  },
  // The held gun's muzzle in the world into out, from the holder's root and
  // pose numbers and the gun as last held (rules/simulation/weapon-pose.js).
  muzzle(record, out) {
    const { hitPose, motion } = record.enemy;
    if (record.fixedWeapon) return rootPoint(out, motion.transform, this.mounted(record, "muzzle"));
    muzzlePoint(point, hitPose.root(root), hitPose.pose, record.runtime.held, record.muzzlePoint);
    return out.set(point[0], point[1], point[2]);
  },
  // A seen target is shot at whatever lies in the lane (user 2026-11-10):
  // the bullet meets it (shot-resolution.js); only a bad point is no shot.
  aimable(target) {
    return Boolean(target) && Number.isFinite(target.x) && Number.isFinite(target.y) && Number.isFinite(target.z);
  },
  target(enemy) {
    const player = enemy.focusPlayer ?? this.combat.player;
    return !player?.dead && !player?.extracted ? player : null;
  },
  selectAim(record) {
    const { enemy } = record, player = this.target(enemy);
    if (!player || !enemy.canSee || !enemy.lastSeen) return null;
    // Per-record scratch is synchronous; callers copy any committed aim point.
    const selected = record.selection, { current, aim } = selected;
    // Aimed as high on the player as the game's bullets are (ballistics.js).
    const { aimHeight } = ballisticsOf(this.combat.ai.map);
    current.copy(player.position);
    current.y += aimHeight;
    if (!this.aimable(current)) return null;
    // A sighting is remembered at SHOT_HEIGHT (perception.js).
    if (record.fireWindow)
      aim.set(enemy.lastSeen.x, enemy.lastSeen.y + (aimHeight - SHOT_HEIGHT), enemy.lastSeen.z);
    else aim.copy(current);
    return selected;
  },
  committedAction(record) {
    const { enemy } = record;
    // Every enemy, bosses included (user 2026-11-04).
    if (!enemy.alive || enemy.state !== "combat") return null;
    if (record.rangeAttack?.active && !enemy.waitingForAlly) return "ranged";
    if (record.melee || enemy.weaponDry || (record.rangeAttack?.spec.melee || record.rangeAttack?.strike) && record.meleeCueStarted)
      return record.aimTime > 0 ? "melee" : null;
    return enemy.canSee && record.fireWindow &&
      (record.fireWindow.phase === "fire" || record.fireWindow.aimElapsed > 0)
      ? "ranged" : null;
  },
  cancelShot(record) {
    const enemy = record.enemy;
    record.fireWindow?.interrupt();
    const wasPreparing = Boolean(enemy.attackIntent || record.aimTime);
    record.aimTime = 0;
    enemy.attackIntent = null;
    enemy.firingStance = false;
    enemy.turningToTarget = false;
    if (wasPreparing) enemy.thinkDelay = 0;
  },
  // Check the same raised muzzle and locked direction the next round
  // will take, before spending a shot or playing its firing animation.
  blockedBurst(record) {
    const { enemy, rangeAttack: attack, friendlyChest: chest, pending } = record;
    const resolver = this.combat.shotResolution;
    pending.ready = false;
    if (!resolver.flight.ballistics.friendlyFire || this.combat.ai.enemies.length < 2) return false;
    const muzzle = this.muzzle(record, record.muzzleAt), breech = this.mounted(record, "breech");
    if (breech) rootPoint(chest, enemy.motion.transform, breech);
    else chest.copy(enemy.position).y += CHEST_HEIGHT;
    const target = attack.spec.lockAim && attack.rounds
      ? attack.aimPoint.copy(muzzle).addScaledVector(attack.lockedDirection, attack.lockedDistance)
      : record.target;
    const line = resolver.eyes && !enemy.bodyProfile.turret ? resolver.lineOf(enemy, chest, muzzle, target) : null;
    const origin = line?.origin ?? muzzle;
    if (this.friendlyInLine(record, origin, chest) || this.friendlyInLine(record, target, origin)) return true;
    if (!attack.spread || !resolver.flight.ballistics.exact || record.rangeShotRules.pellets > 1) return false;
    // Clearing the centre line isn't enough for a wide burst. Hold
    // this particular round if its deviation would still clip a friend.
    if (!pending.sampled) {
      pending.radial = simulationRandom(); pending.turn = simulationRandom();
      pending.sampled = true;
    }
    pending.origin = origin;
    pending.lift = line?.lift ?? 0;
    const way = pending.direction.subVectors(target, origin), distance = way.length();
    stray(way.normalize(), 2 * attack.spread, pending, resolver.space, pending);
    if (this.friendlyInLine(record, pending.end.copy(origin).addScaledVector(way, distance), origin)) return true;
    pending.ready = true;
    return false;
  },
  friendlyInLine(record, target, from = null) {
    record.allyBlocker = null;
    if (this.combat.ai.enemies.length < 2) return false;
    const { flight } = this.combat.shotResolution;
    if (!flight.ballistics.friendlyFire && !SHOT_POLICIES.npc.includeNpcs) return false;
    const origin = record.friendlyOrigin;
    if (from) origin.copy(from);
    else this.muzzle(record, origin);
    const delta = record.friendlyDelta.copy(target).sub(origin),
      distance = delta.length();
    if (distance < 0.1) return false;
    delta.divideScalar(distance);
    // Current bodies only. The flight's moving-body trace still decides
    // contact when someone steps into a round already in the air.
    const lane = record.friendlyLane;
    lane.maxDistance = distance;
    for (const { actor: other, pose, reach } of flight.actors) {
      if (!other.alive || other === record.enemy || other.combat || other === this.combat.player) continue;
      const p = other.position;
      if (segmentDistance(p.x, p.z, origin.x, origin.z, target.x, target.z) > reach + lane.padding) continue;
      if (intersectPose(pose, origin, delta, lane)) { record.allyBlocker = other; return true; }
    }
    return false;
  },
  shotFactors(enemy, factors = {}) {
    // A Duckov-row enemy imports its holder stats (대미지 배율, 탄속 배율);
    // others keep the legacy role factor. They never stack.
    const low = enemy.presetEnemy;
    factors.damageFactor = low ? enemy.profile.gunDamageMultiplier : enemy.profile.fireDamage ?? 0.58;
    factors.projectileSpeedFactor = low ? enemy.profile.gunBulletSpeedMultiplier : 1;
    // Validate imported profile data before emission or pool-envelope sizing.
    if (low && (!Number.isFinite(factors.damageFactor) || factors.damageFactor < 0 ||
        !Number.isFinite(factors.projectileSpeedFactor) || factors.projectileSpeedFactor <= 0))
      throw new Error("Invalid preset holder coefficients");
    return factors;
  },
  shoot(record, rules, muzzle) {
    const range = record.rangeAttack;
    const factors = range ? null : this.shotFactors(record.enemy, record.shotFactors);
    rules = record.rangeShotRules ?? rules;
    if (range?.spec.lockAim && !range.rounds) {
      range.lockedDirection.copy(record.target).sub(muzzle);
      range.lockedDistance = range.lockedDirection.length();
      range.lockedDirection.normalize();
    }
    emitGunshot(this.combat.ai.sounds, muzzle, rules, record.enemy,
      record.runtime.instance.kind);
    record.shotCue.variant = record.barrelIndex;
    record.enemy.signalAnimation(ANIMATION.fire, record.shotCue);
    if (rules.muzzleFlash !== false) {
      record.weapons[record.barrelIndex].flashing = true;
      combatEvent(this.combat, "enemy.flash", record.enemy.id, 0, record.barrelIndex);
    }
    const input = record.shotInput;
    input.muzzle = muzzle; input.breech = this.mounted(record, "breech");
    input.rules = rules; input.policy = SHOT_POLICIES.npc;
    // A locked burst's point moves with the gun (its lines stay side by side).
    input.aim = range?.spec.lockAim ? range.aimPoint.copy(muzzle).addScaledVector(range.lockedDirection, range.lockedDistance)
      : record.target;
    input.weaponKind = record.runtime.instance.kind; input.itemId = record.runtime.instance.id;
    input.damageFactor = factors?.damageFactor ?? 1;
    input.projectileSpeedFactor = factors?.projectileSpeedFactor ?? 1;
    const shot = this.combat.shotResolution.prepareShot(input);
    for (let i = 0; i < (rules.pellets || 1); i++)
      this.shootPellet(record, shot, i);
    if (this.combat.ai.diagnostics)
      console.info("[REEDLINE COMBAT] " + JSON.stringify({
        event: "shot-launch", shotId: shot.id, attacker: shot.sourceId,
        time: Number(this.combat.elapsed.toFixed(6)),
        weapon: shot.weaponKind, itemId: shot.itemId, origin: shot.origin.toArray(),
        blockedMuzzle: Boolean(shot.muzzleBlock), pellets: rules.pellets,
        projectileSpeed: shot.rules.projectileSpeed, rounds: record.runtime.instance.rounds,
      }));
    // Scripted bursts sample their authored spread; weapon handling never
    // feeds back into that trajectory. Ordinary fire still grows scatter.
    if (!range) record.runtime.shotHandling(shot.rules);
    this.combat.shotResolution.finishShot(shot);
  },
  targetScatter(enemy) {
    const player = this.target(enemy);
    let factor = player?.sprinting && player.moving ? SCATTER_IF_TARGET_RUNNING : 1;
    if (offScreen(enemy.position, player?.combat?.frameInput ?? this.combat.frameInput)) factor = Math.max(factor, SCATTER_IF_OFF_SCREEN);
    return factor;
  },
  shootPellet(record, shot, pellet) {
    // AI supplies its intended direction and inaccuracy. Geometry, damage,
    // contact eligibility, dodge, death and effects belong to the shared resolver.
    if (shot.muzzleBlock)
      return this.combat.shotResolution.resolvePellet(shot, null, pellet);
    const { enemy } = record, { exact } = ballisticsOf(this.combat.ai.map);
    const attack = record.rangeAttack;
    if (attack) {
      if (record.pending.ready) {
        record.pending.sampled = record.pending.ready = false;
        return this.combat.shotResolution.resolvePellet(shot, record.pending.direction, pellet);
      }
      const direction = attack.spec.lockAim && !shot.lift ? attack.direction.copy(attack.lockedDirection)
        : attack.direction.copy(attack.spec.lockAim ? attack.aimPoint : record.target).sub(shot.origin).normalize();
      // Exact bullets: the same widths, as the round cone they fill.
      if (exact) return this.combat.shotResolution.resolvePellet(shot,
        stray(direction, 2 * attack.spread + pelletFanWidth(shot.rules, 0), shot, this.combat.shotResolution.space), pellet);
      if (attack.spread)
        direction.copy(rotateDirection(direction, WORLD_UP, sampleScatterYaw(2 * attack.spread)));
      if (shot.rules.pellets > 1) {
        const angle = pelletFanDegrees(shot.rules, 0, pellet) * Math.PI / 180;
        const { x, y, z } = direction, c = Math.cos(angle), s = Math.sin(angle);
        direction.set(x * c + z * s, y, z * c - x * s);
      }
      return this.combat.shotResolution.resolvePellet(shot, direction, pellet);
    }
    let direction = aimDirection(record.target, shot.origin);
    if (shot.rules.handling) {
      record.runtime.syncHandling();
      // Duckov CurrentScatter = gun scatter × holder GunScatterMultiplier
      // (wiki 총기 확산 배율; source default 1, floor 0.1).
      const holder = Math.max(0.1, enemy.profile.gunScatterMultiplier ?? 1),
        { ads, scatterDegrees } = record.runtime.handling, scatter = scatterDegrees * holder * this.targetScatter(enemy);
      direction = exact ? stray(direction, scatter + pelletFanWidth(shot.rules, ads), shot, this.combat.shotResolution.space)
        : rotateDirection(direction, WORLD_UP, sampleScatterYaw(scatter) + pelletFanDegrees(shot.rules, ads, pellet) * Math.PI / 180);
    } else {
      // Unmapped proxy weapons keep their authored role error in radians.
      // Source NPCs do not receive the main-player-only condition penalty.
      const inaccuracy =
        (record.runtime.instance.kind === "shotgun"
          ? 0.12
          : enemy.route.role === "marksman"
            ? 0.018
            : enemy.route.role === "scav"
              ? 0.065
              : 0.043) *
        modStats(record.runtime.instance).adsSpread * this.targetScatter(enemy);
      if (exact) scatterInCone(direction, inaccuracy * 2 * 180 / Math.PI);
      else {
        direction = rotateDirection(direction, WORLD_UP, (simulationRandom() - 0.5) * inaccuracy * 2);
        direction.y += (simulationRandom() - 0.5) * inaccuracy * 0.5;
      }
    }
    direction.normalize();
    return this.combat.shotResolution.resolvePellet(shot, direction, pellet);
  },
};
