import { random as simulationRandom } from "../simulation/context.js";
import { combatEvent, combatId, wreckEvent } from "../simulation/combat-events.js";
import { EffectPool } from "../../engine/lib/effect-pool.js";
import { Vec3 } from "../../engine/lib/math/vec3.js";
import { projectileReach, damageAtDistance } from "../simulation/weapon-rules.js";
import { discloseFall } from "../ai/system-players.js";
import { enemyDies, FALLEN_POSE } from "../simulation/enemy-death.js";
import { ANIMATION } from "../simulation/animation-signals.js";
import { fallPushValues } from "../simulation/fall-push.js";
import { FALL_PUSH } from "../../content/combat/fall-push.js";
import { ballisticsOf, CHEST_HEIGHT } from "./ballistics.js";
import { createShotSpace } from "./shot-space.js";
import { ProjectileFlight } from "./projectile-flight.js";
import { FiringLine } from "./firing-line.js";
import { registerSourceReceiver } from "../ai/source-notice.js";
import { rootPoint } from "../simulation/weapon-pose.js";

// Compatibility policies are authored REEDLINE behavior, not full original
// weapon/ammo/holder parity. Damage resolves only at travelled actor contact;
// new player shots freeze weak point/critical credit at firing, NPCs use contact geometry.
const PLAYER_POLICY = Object.freeze({ name: "player-firing-time-weak-point-aim",
  muzzleMode: "clip-short-impact", includePlayer: false, includeNpcs: true,
  // Retained only for already-paid legacy saves without a captured boolean.
  requireAimedWeakPoint: true, weakPointMultiplier: 1.65,
  tracerHitMode: "any-actor" });
export const SHOT_POLICIES = Object.freeze({
  player: PLAYER_POLICY,
  // A game of exact bullets (ballistics.js): the weak point is the one the
  // bullet touches, wherever the crosshair was.
  playerExact: Object.freeze({ ...PLAYER_POLICY, name: "player-contact-weak-point",
    requireAimedWeakPoint: false, weakPointByContact: true }),
  // All current NPCs are one side; this is not a general faction relation.
  npc: Object.freeze({ name: "npc-ignore-same-side",
    muzzleMode: "abort", includePlayer: true, includeNpcs: false,
    requireAimedWeakPoint: false, weakPointMultiplier: 1.55,
    tracerHitMode: "player-only" }),
});

const SKIP_COVER = { skip: record => record.kind === "cover" };
const DOORS_ONLY = { dynamicOnly: true };
const NO_TARGETS = [];
class ShotRecord {
  constructor() {
    this.muzzle = new Vec3();
    this.chest = new Vec3();
    this.origin = new Vec3();
    this.lift = 0;
    this.liftReach = 0;
    this.rules = {};
    this.weakTargets = new Map(); // enemy id -> the body part of the weak point aimed at
    this.feedbackHits = new Map();
  }
  get weakPointAimed() { return this.critical; }
}

export class ShotResolution {
  constructor(combat) {
    this.combat = combat;
    registerSourceReceiver(combat.player, combat.player.eventActor ?? "player");
    this.space = createShotSpace(combat);
    const { weakPointDamage = null, eyes = null } = ballisticsOf(combat.ai.map);
    this.weakPointDamage = weakPointDamage;
    // Exact games: where a shot leaves from (firing-line.js).
    this.eyes = eyes;
    this.firingLine = eyes && new FiringLine((from, to) =>
      this.space.traceSolid(from, to, this.ownBody ? this.pastOwn : undefined));
    this.flight = new ProjectileFlight(this);
    this.deathCredits = new Map();
    this.downed = new Set();
    this.shotPool = new EffectPool(() => new ShotRecord(), 128);
    this.aggregatePool = new EffectPool(() => ({ point: new Vec3() }), 128);
    this.shotReserve = 128;
    this.dealt = {};
    this.resolveOptions = {};
    this.playerResolveOptions = {};
    this.noticeOptions = {};
    this.normal = new Vec3();
    this.coverContact = { point: new Vec3() };
    // A gun on a vehicle: its own body is passed (shot.ignore).
    this.ownBody = null;
    this.pastOwn = { skip: record => record === this.ownBody || (this.pastCover && record.kind === "cover") };
    this.pastOwnDoors = { dynamicOnly: true, skip: record => record === this.ownBody };
  }
  reserveShots(capacity) {
    for (let i = this.shotReserve; i < capacity; i++) {
      this.shotPool.release(new ShotRecord());
      this.aggregatePool.release({ point: new Vec3() });
    }
    this.shotReserve = Math.max(capacity, this.shotReserve);
  }
  recycle(shot) {
    // Tests and external shot inputs may supply their own records.
    if (!(shot instanceof ShotRecord)) return;
    shot.shooter = shot.onMuzzleAbort = shot.muzzleBlock = shot.ignore = null;
    this.shotPool.release(shot);
  }
  // What a weak point multiplies a shot's damage by: the game's own share
  // (ballistics.js), else the gun's crit multiplier; old saved shots without
  // one keep the policy-wide value.
  weakPointFactor(shot) {
    return this.weakPointDamage ?? (Number.isFinite(shot.rules.critMultiplier)
      ? shot.rules.critMultiplier : shot.policy.weakPointMultiplier);
  }
  // overCover: shooting over sandbags next to the shooter (they never block
  // the muzzle; CoverSystem). ignore: a record the shot passes (its own vehicle).
  queryMuzzleObstruction(chest, muzzle, overCover = false, ignore = null) {
    // Query only: HUD projection must not prepare a shot or advance its ID.
    this.ownBody = ignore; this.pastCover = overCover;
    const solid = this.space.traceProjectile(chest, muzzle,
        ignore ? this.pastOwn : overCover ? SKIP_COVER : undefined),
      door = this.space.traceProjectile(chest, muzzle, ignore ? this.pastOwnDoors : DOORS_ONLY);
    this.ownBody = null;
    return !solid ? door : !door || solid.t <= door.t ? solid : door;
  }
  // Exact games: the line a shot of this shooter at the aim point takes
  // (firing-line.js; the one record, until the next call).
  lineOf(shooter, chest, muzzle, aim, ignore = shooter.vehicle?.collider) {
    const { eyes } = this, height = shooter.bodyProfile?.eyeHeight ?? (shooter.crouched ? eyes.crouched : eyes.standing);
    this.ownBody = ignore; this.pastCover = false;
    const line = this.firingLine.solve(chest, muzzle, aim, shooter.position.y + height);
    this.ownBody = null;
    return line;
  }
  // aim: the point shot at (exact games choose the line by it: lineOf).
  // breechAt: the barrel's back end in the world, for a gun that is not held
  // (a sentry's); ignore: a record the shot passes (its mount's body).
  // marker: the player's own hit feedback (crosshair X, confirmation) on its
  // hits; false for rounds fired for her that are not her gun's (a sentry's).
  prepareShot({ shooter, muzzle, breech, breechAt = null, ignore = null, marker = true, rules, policy, aim = null, damageFactor = 1,
    projectileSpeedFactor = 1,
    weakPointAimed = false, weakTargets = null, onMuzzleAbort = null,
    aimOnActor = false, weaponKind = null, itemId = null }) {
    // The NPC consumer scopes this holder slice to the selected low preset.
    // Freeze effective speed once for flight, contact diagnostics and resume.
    const projectileSpeed = rules.projectileSpeed * projectileSpeedFactor;
    if (!Number.isFinite(projectileSpeedFactor) || projectileSpeedFactor <= 0 ||
        !Number.isFinite(projectileSpeed) ||
        projectileSpeed <= 0) throw new Error("Invalid shot projectile speed factor");
    const shot = this.shotPool.take(), { origin, chest } = shot, player = shooter === this.combat.player;
    origin.copy(muzzle);
    shot.muzzle.copy(muzzle);
    if (breechAt) chest.copy(breechAt);
    else if (breech) rootPoint(chest, shooter.motion.transform, breech);
    else chest.copy(shooter.position).y += CHEST_HEIGHT;
    // A handheld weapon starts at the passenger's own posed muzzle.
    // Remember the firing car even if the player steps out during flight.
    shot.fromSeat = player && !breechAt && Boolean(shooter.vehicle);
    if (shot.fromSeat) ignore = shooter.vehicle.collider;
    shot.ignore = ignore;
    shot.marker = marker;
    // A turret cannot lift its barrel to its operator's eye. Some infantry
    // also use fixed sockets, but can still raise their guns over sandbags.
    const line = this.eyes && aim && !shooter.bodyProfile?.turret && !breechAt ? this.lineOf(shooter, chest, muzzle, aim, ignore) : null,
      muzzleBlock = line ? line.block : this.queryMuzzleObstruction(chest, origin, !this.eyes, ignore);
    // Height of the raised weapon. Exact tracers use the firing origin
    // throughout. A blended tracer joins its line at liftReach metres.
    shot.lift = line ? line.lift : 0;
    if (line) origin.copy(line.origin);
    shot.liftReach = shot.lift ? origin.distanceTo(line.short ? line.end : aim) : 0;
    if (muzzleBlock && policy.muzzleMode === "clip-short-impact") {
      if (line) origin.copy(line.end);
      else origin.copy(chest).lerp(muzzle, muzzleBlock.t);
    }
    shot.id = this.flight.nextShotId++;
    shot.shooter = shooter;
    shot.sourceRole = player ? "player" : "npc";
    shot.sourceId = player ? shooter.eventActor ?? "player" : shooter.id;
    shot.weaponKind = weaponKind; shot.itemId = itemId;
    shot.policy = policy; shot.muzzleBlock = muzzleBlock;
    for (const key in shot.rules) if (!Object.hasOwn(rules, key)) delete shot.rules[key];
    Object.assign(shot.rules, rules);
    shot.rules.projectileSpeed = projectileSpeed;
    // The player's reach by the game (aim-rig.js gunView), an enemy's by its profile.
    const far = (player ? this.combat.aim?.gunView?.range : shooter.profile?.gunDistanceMultiplier) ?? 1;
    shot.rules.range = rules.range * far;
    if (player && rules.flightReach !== undefined) shot.rules.flightReach = rules.flightReach * far;
    shot.reach = projectileReach(shot.rules, !player);
    shot.damageFactor = damageFactor; shot.projectileSpeedFactor = projectileSpeedFactor;
    shot.weakTargets.clear();
    for (const [id, part] of weakTargets ?? NO_TARGETS) shot.weakTargets.set(id, part);
    shot.onMuzzleAbort = onMuzzleAbort; shot.aimOnActor = aimOnActor;
    shot.finished = false; shot.pending = 0; shot.killCuePlayed = false; shot.launchTime = this.combat.elapsed;
    shot.aimRadius = shot.aimRoll = undefined;
    // Null: the contact decides (applyImpact).
    shot.critical = policy.weakPointByContact ? null : player ? weakPointAimed === true
      : simulationRandom() < (rules.critRate ?? 0) * (1 + (shooter.profile?.gunCritRateGain ?? 0));
    return shot;
  }
  resolvePellet(shot, direction, pellet = 0) {
    if (shot.muzzleBlock) {
      if (shot.policy.muzzleMode === "abort") shot.onMuzzleAbort?.();
      combatEvent(this.combat, "tracer.effect", shot.chest,
        shot.policy.muzzleMode === "abort" ? shot.muzzle : shot.origin, false, true);
      return null;
    }
    return this.flight.launch(shot, direction, pellet);
  }
  finishShot(shot) {
    // This closes emission only. Impact batches finish at the end of each tick,
    // rather than waiting for every pellet's potentially different arrival time.
    shot.finished = true;
    if (!shot.pending) this.recycle(shot);
    return shot;
  }
  contact(shot, hit) {
    const { player, vitals } = this.combat;
    hit.dodged = Boolean((hit.target?.combat?.vitals ?? (hit.target === player ? vitals : null))?.invulnerable);
    if (hit.target && (!shot.rules.blast || shot.rules.damage > 0)) this.applyImpact(shot, hit);
    else if (hit.wall?.record.hp > 0) {
      const cover = hit.wall.record, before = cover.hp, fell = this.combat.cover.damage(cover, shot.rules.damage *
        damageAtDistance(shot.rules, hit.travelledDistance) * shot.damageFactor, "shot", shot.rules.blast);
      // The player's hit on cover feels like a hit on an enemy (marker, flash,
      // confirmation, the felled cue), without a damage number.
      if (cover.hp < before && shot.shooter === this.combat.player && shot.marker !== false) {
        const contact = this.coverContact;
        contact.point.copy(hit.point);
        contact.aimRadius = shot.aimRadius; contact.aimRoll = shot.aimRoll;
        contact.fell = fell; contact.cover = combatId(this.combat, cover);
        combatEvent(this.combat, "damage.cover", contact);
        this.combat.damage.confirm(fell, fell);
      }
    }
    if (this.combat.ai.diagnostics) {
      console.info("[REEDLINE COMBAT] " + JSON.stringify({
        event: "projectile-contact", shotId: shot.id, pellet: hit.pellet,
        time: Number(this.combat.elapsed.toFixed(6)),
        flightAge: Number((this.combat.elapsed - shot.launchTime).toFixed(6)),
        projectileSpeed: shot.rules.projectileSpeed,
        attacker: shot.sourceId, target: hit.target === player ? "player" : hit.target?.id,
        distance: Number(hit.travelledDistance.toFixed(2)),
        damage: hit.damage || 0, weakPoint: hit.weakPoint || false,
        weakContact: hit.weakContact, part: hit.part, weakPointAimed: shot.weakPointAimed,
        dodged: hit.dodged, blocker: hit.wall?.record.kind,
        point: [hit.point.x, hit.point.y, hit.point.z],
      }));
    }
  }
  applyImpact(shot, hit) {
    const { player, vitals } = this.combat, target = hit.target,
      targetVitals = target.combat?.vitals ?? (target === player ? vitals : null),
      // Credit selects the multiplier and armor route, not anatomical contact;
      // it goes only to a target whose weak point was aimed at.
      // Null takes the weak point touched: exact games, and legacy saves behind
      // the old target-ID gate.
      byAim = typeof shot.weakPointAimed === "boolean",
      weakPoint = byAim ? shot.weakPointAimed && shot.weakTargets.has(target.id)
        : hit.weakContact && (!shot.policy.requireAimedWeakPoint || shot.weakTargets.has(target.id)),
      // The helmet takes it when the credited weak point (by aim) or the part touched is a head.
      head = byAim ? weakPoint && shot.weakTargets.get(target.id) === "head" : hit.part === "head",
      raw = shot.rules.damage * damageAtDistance(shot.rules, hit.travelledDistance) *
        shot.damageFactor * (weakPoint ? this.weakPointFactor(shot) : 1),
      healthBefore = targetVitals?.health ?? target.health;
    // The shared pipeline applies it and records the hurt notice per accepted
    // contact, before deferred death moves any roots. A later 0/subthreshold
    // pellet replaces eligibility; summed feedback damage must never
    // manufacture a qualifying recent hit.
    const dealt = this.dealt;
    dealt.target = target; dealt.raw = raw; dealt.weakPoint = weakPoint; dealt.head = head; dealt.penetration = shot.rules.penetration;
    dealt.source = shot.shooter; dealt.sourceId = shot.sourceId; dealt.from = shot.origin;
    dealt.direction = hit.direction; dealt.location = hit.part ?? "body";
    // A direct cannon hit can fell its target before the splash is applied.
    dealt.push = shot.rules.blast && this.combat.damage.staggerRule?.blast ? FALL_PUSH.blast : null;
    dealt.armorPiercing = shot.rules.armorPiercing; dealt.tier = shot.rules.tier; dealt.stagger = shot.rules.stagger;
    dealt.speed = shot.rules.projectileSpeed; dealt.point = hit.point; dealt.dodged = hit.dodged;
    dealt.normal = hit.normal || this.normal.copy(hit.direction).multiplyScalar(-1);
    dealt.shielded = false; dealt.hurtNotice = null;
    const damage = this.combat.damage.apply(dealt);
    if (dealt.shielded) hit.shielded = true;
    const hurtNotice = dealt.hurtNotice ?? null,
      healthAfter = targetVitals?.health ?? target.health;
    hit.weakPoint = weakPoint; hit.raw = raw; hit.damage = damage; hit.ricochet = dealt.ricochet;
    hit.healthBefore = healthBefore; hit.healthAfter = healthAfter;
    const key = targetVitals ? target.eventActor ?? "player" : target.id;
    let aggregate = shot.feedbackHits.get(key);
    if (!aggregate) {
      aggregate = this.aggregatePool.take();
      aggregate.target = target;
      aggregate.damage = aggregate.pellets = aggregate.reportedDamage = 0;
      aggregate.plated = false;
      aggregate.weakPoint = aggregate.head = aggregate.ricochet = false; aggregate.from = null; aggregate.source = shot.shooter;
      aggregate.point.copy(hit.point);
      shot.feedbackHits.set(key, aggregate);
    }
    // An immortal target's health stops at 1; its number shows the damage.
    // A spent part's fall (dealt.fell: the rest of the body's health,
    // part-health.js) is not this hit's number.
    // The audible contact follows the first penetrating pellet, preferring
    // a weak spot. A deflected pellet must not turn a soft hit into steel.
    if (damage > 0 && (!aggregate.reportedDamage || weakPoint && !aggregate.weakPoint))
      aggregate.plated = dealt.plated;
    aggregate.damage += !targetVitals && target.profile.immortal ? damage : healthBefore - healthAfter - dealt.fell;
    aggregate.reportedDamage += damage;
    aggregate.pellets++;
    aggregate.weakPoint ||= weakPoint && damage > 0;
    aggregate.head ||= head;
    aggregate.ricochet ||= dealt.ricochet;
    aggregate.hurtNotice = hurtNotice;
    if (!targetVitals) {
      if (healthBefore > 0 && healthAfter <= 0) this.deathCredits.set(target, shot.id);
    }
    return hit;
  }
  finishEnemyDeath(target, shell) {
    if (!enemyDies(target)) return false;
    const flightY = target.position.y, wreck = target.profile?.wreck;
    if (wreck) target.rangeAttack?.interrupted();
    this.fellEnemy(target);
    // A ram goes straight to fellEnemy and supplies its own explosion.
    if (wreck) {
      const { x, y: floor, z } = target.position, body = target.bodyProfile;
      const y = body?.deathPose?.drop ? flightY + (body.aimHeight ?? 0) : floor + CHEST_HEIGHT;
      wreckEvent(this.combat, { x, y, z }, floor, wreck, shell);
    }
    return true;
  }
  fellEnemy(target) {
    target.alive = false;
    combatEvent(this.combat, "enemy.hideName", target.id);
    target.navigator.stop();
    target.attackIntent = null;
    target.forced = null; // knocked down and out: the fall below, not getting up
    const floor = this.space.floorAt(target.position.x, target.position.z).y;
    const wreck = target.profile?.wreck, pose = target.bodyProfile?.deathPose ?? FALLEN_POSE;
    if (wreck && !pose.drop) {
      target.firePhase = null;
      target.firingStance = target.signaling = false;
      target.signalWindup = target.actualMovementSpeed = 0;
      target.motion.transform.rotation.z = 0;
      target.place(target.position.x, floor, target.position.z);
      // A persistent pose reaches a guest even if it misses the impact frame.
      target.setPose("death");
      if (pose.animated) target.signalAnimation(ANIMATION.fall, { roll: 0, animated: true });
      target.snapshot?.write(target);
      discloseFall(target);
      return;
    }
    // A body rolled onto its side rests on it; a skin's own death stands on its feet.
    const y = floor + pose.floorOffset;
    target.motion.transform.rotation.z = pose.animated ? 0 : pose.roll;
    target.snapshot?.write(target);
    // push: how the felling hit throws it (fall-push.js), for a skin's ragdoll.
    const fall = { roll: target.motion.transform.rotation.z, animated: pose.animated };
    if (target.fallPush) fall.push = fallPushValues(target.fallPush);
    if (pose.drop) fall.dropHeight = target.position.y - y;
    discloseFall(target);
    target.signalAnimation(ANIMATION.fall, fall);
    target.place(target.position.x, y, target.position.z);
    if (wreck) return;
    // Sweets pop out of a fallen enemy as out of the player (user,
    // 2026-11-01), only where the player sees, like hit bursts; from where
    // it was hit (a flier's height, not the floor its body is set on).
    const at = target.position, vision = this.combat.ai?.playerVision;
    if (!vision || vision.contains(at))
      combatEvent(this.combat, "tracer.pop", { x: at.x, y: at.y + (fall.dropHeight ?? 0) + 0.6, z: at.z }, floor);
    // The blast waits for the constitution to burn down (enemy-constitution.js),
    // else the blast's own delay.
    if (target.profile?.fallBlast) {
      target.fallBlastLeft = target.constitution ? target.constitution.fuse : target.profile.fallBlast.delay ?? 0;
      if (Number.isFinite(target.fallBlastLeft)) this.combat.grenades.fallBlasts.push(target);
    }
  }
  finishFriendlyImpact(sourceId, hit, casualty) {
    const { ai } = this.combat, target = hit.target;
    if (hit.damage > 0) {
      target.hitAge = 0;
      if (target.visibleToPlayer) combatEvent(this.combat, "damage.friendly", target.id);
    }
    // Same source notice producer as hostile damage, separate authored friendly
    // classification. The impact snapshot cannot become hostile certainty.
    if (hit.hurtNotice) target.noticeThreat(hit.hurtNotice.point, "friendlyHit");
    this.noticeOptions.casualty = casualty;
    ai.notifyDamage(target, false, this.noticeOptions);
    if (ai.diagnostics) console.info("[REEDLINE COMBAT] " + JSON.stringify({
      event: "friendly-fire", attacker: sourceId, target: target.id,
      damage: hit.damage, health: target.health,
    }));
  }
  finishPlayerImpact(shot, hit) {
    const { ai, vitals } = hit.target.combat ?? this.combat;
    hit.from = shot.origin;
    const options = this.playerResolveOptions;
    options.pellets = shot.rules.pellets > 1 ? hit.pellets : 0;
    this.combat.damage.resolve(hit, options);
    // A shot's `status` (an enemy burst's, status-effects.js) lands with its damage.
    if (shot.rules.status && hit.damage > 0) this.combat.status.apply(hit.target, shot.rules.status, shot.shooter);
    if (ai.diagnostics) console.info("[REEDLINE COMBAT] " + JSON.stringify({
      event: hit.damage > 0 ? "player-hit" : "player-dodge", attacker: shot.sourceId,
      damage: hit.reportedDamage, health: vitals.health,
      armor: vitals.armor, helmet: vitals.helmet, weakPoint: hit.weakPoint, head: hit.head,
    }));
  }
  commitContacts(shots) {
    const { player } = this.combat, downed = this.downed;
    downed.clear();
    // Hold the living geometry through the whole tick's collision batch. A lethal
    // pellet cannot make its same-tick siblings pass through a newly fallen body.
    for (const shot of shots) for (const hit of shot.feedbackHits.values())
      if (hit.target !== player && !hit.target.combat && this.finishEnemyDeath(hit.target, shot.rules.blast)) downed.add(hit.target);
    for (const shot of shots) {
      let playerKilled = false, playerHit = false, shotDowned = false;
      for (const hit of shot.feedbackHits.values()) {
        if (hit.target === player || hit.target.combat) { this.finishPlayerImpact(shot, hit); continue; }
        const killed = downed.has(hit.target) && this.deathCredits.get(hit.target) === shot.id;
        // Collision geometry is held for the tick. Only a later shot that
        // found no health left hit the wreck, not the one that destroyed it.
        if (!hit.target.alive && hit.target.profile?.wreck && hit.damage <= 0) continue;
        shotDowned ||= killed;
        if (shot.shooter === player) {
          // The shot owns this point until the synchronous resolve below.
          // A mounted gun's firing position is independent of its caller.
          hit.from = shot.origin;
          playerHit ||= shot.marker !== false && (!hit.ricochet || hit.damage > 0);
          playerKilled ||= killed && hit.damage > 0;
          const options = this.resolveOptions;
          options.killed = killed; options.pellets = shot.rules.pellets > 1 ? hit.pellets : 0; options.point = hit.point;
          options.aimRadius = shot.aimRadius; options.aimRoll = shot.aimRoll; options.sound = shot.rules.hitSound;
          options.marker = shot.marker !== false;
          this.combat.damage.resolve(hit, options);
        } else this.finishFriendlyImpact(shot.sourceId, hit, killed);
      }
      if (playerHit) {
        const killCue = playerKilled && !shot.killCuePlayed;
        if (killCue) shot.killCuePlayed = true;
        this.combat.damage.confirm(shotDowned, killCue);
      }
      for (const hit of shot.feedbackHits.values()) {
        hit.target = hit.from = hit.hurtNotice = hit.source = null;
        this.aggregatePool.release(hit);
      }
      shot.feedbackHits.clear();
    }
    this.deathCredits.clear();
  }
}
