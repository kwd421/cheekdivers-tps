import { random as simulationRandom, navigationNow } from "../simulation/context.js";
import { emitView } from "../simulation/view-events.js";
import { PAIN } from "../simulation/player-stamina.js";
import { stridePhase } from "../simulation/character-motion.js";
import { ThreatResponse } from "./threat-response.js";
import { TEAM } from "../simulation/team.js";
import { decisionInterval } from "../simulation/decision-interval.js";
import { createItem } from "../inventory/items.js";
import { angleDelta } from "../../engine/lib/math/scalar.js";
import { RouteFollower } from "./route-follower.js";
import { ARCHETYPES } from "../../content/ai/archetypes.js";
import { DEFAULT_HEARING_ABILITY } from "./sound-perception.js";
import { SourceNotice, registerSourceReceiver, releaseSourceReceiver } from "./source-notice.js";
import { mixin } from "../../engine/lib/mixin.js";
import { perceptionMethods } from "./enemy/perception.js";
import { decisionMethods } from "./enemy/decision.js";
import { crowdYieldMethods } from "./enemy/crowd-yield.js";
import { enemyStateMethods } from "./enemy-state.js";
import { enemyKnockMethods } from "./enemy/knock.js";
import { facingMethods } from "./enemy/facing.js";
import { attachCharacter, characterActorMethods } from "../actors/character-actor.js";
import { restrictMovement } from "../game/world-query-rules.js";
import { shapeOverlaps } from "../../engine/areas.js";
import { EnemyShield } from "./enemy-shield.js";
import { EnemyConstitution } from "./enemy-constitution.js";
import { HitSway } from "../combat/hit-sway.js";
import { declareEnemyFields, settleEnemyNumbers } from "./enemy-fields.js";
import { attachChassis, detachChassis } from "./body-separation.js";

// One AI enemy: state, the per-frame update (perceive -> decide -> move ->
// animate) and damage. Perception, decisions, crowd yielding and being
// knocked down live in ./enemy/ and are mixed into Enemy below.

// Limbs and hit pose share the original 60 Hz gate; hits, reactions and
// crouched patterns bypass it. Simulation spawn order supplies the phase.
import { ENEMY_BODY, ENEMY_BODIES } from "../../content/actors/simulation-body.js";
const POSE_RATE = 60;
export class Enemy {
  constructor(route, { events, headAnchor, poseLead, body, bleedingEnabled, enemyWalkOnly, hitSway }, diagnostics = false) {
    this.id = route.id;
    this.diagnostics = diagnostics;
    this.doorWait = 0;
    this.waitingDoor = null;
    this.profile = {
      // Common neutral fallback; per-profile source coverage is documented.
      hearingAbility: DEFAULT_HEARING_ABILITY,
      ...(ARCHETYPES[route.role] || ARCHETYPES.guard),
      ...(route.profile || {}),
    };
    this.shield = this.profile.shield ? new EnemyShield(this.profile.shield) : null;
    this.constitution = this.profile.constitution ? new EnemyConstitution(this.profile.constitution) : null;
    // A game whose hits sway the body (its hitStagger.sway): drawn so in place of the flinch.
    this.sway = hitSway ? new HitSway(hitSway) : null;
    this.walkOnly = Boolean(enemyWalkOnly) &&
      this.profile.locomotion !== "runner" && this.profile.locomotion !== "jumper";
    // Narrowed at night by AISystem each update.
    this.fovDegrees = this.profile.fov;
    this.route = route;
    this.events = events;
    this.eventActor = route.id;
    attachCharacter(this, {
      profile: body || ENEMY_BODIES[this.profile.appearance] || ENEMY_BODY,
      headAnchor: headAnchor || undefined, team: TEAM.enemy,
      vitals: { maxHealth: this.profile.health, capDamage: true, bleedingEnabled },
    });
    this.poseLead = poseLead;
    declareEnemyFields(this);
  }
  initializeEquipment() {
    // profile.vestKind / helmetKind: the armour item worn, if any.
    Object.assign(this.character.gear, {
      vest: this.profile.vestKind ? createItem(this.profile.vestKind) : null,
      helmet: this.profile.helmetKind ? createItem(this.profile.helmetKind) : null,
    });
    if (this.profile.dpsReset) this.dps = { total: 0, time: 0, idle: Infinity, peak: 0 };
  }
  initialize(world, index, { modelMs, setupProfile }) {
    const { route, diagnostics } = this;
    const spawnStart = diagnostics ? performance.now() : 0;
    const deck = this.watch = route.watch && world.records.find(r=>!r.disabled && r.breakable?.id===route.watch);
    const { x, z } = deck ?? route.points[0];
    this.setMovementSpace(world, x, z, this.profile.movement ?? this.bodyProfile.movement);
    const spawn = deck ? { x:x+Math.sin(deck.angle)*1.34, y:deck.maxY, z:z+Math.cos(deck.angle)*1.34 }
      : this.movementWorld.findStandable(x, z, this.bodyProfile.radius ?? 0.43, undefined, this.bodyProfile.height);
    if (diagnostics) this.setupProfile = {modelMs,spawnMs:performance.now()-spawnStart,
      spawnShift:Math.hypot(spawn.x-route.points[0].x,spawn.z-route.points[0].z),
      ...setupProfile};
    this.seenBody = null;
    this.arrival = route.arrival && { ...route.arrival, y: spawn.y, elapsed: 0 };
    this.place(spawn.x-(this.arrival?.dx??0), spawn.y + (this.arrival?.height ?? 0), spawn.z-(this.arrival?.dz??0));
    this.chassis = null;
    attachChassis(this, world);
    if (route.area) this.character.movementWorld = restrictMovement(this.movementWorld, route.area,
      () => !this.unrestrictedPatrol);
    emitView(this, "actor.register");
    this.navigator = new RouteFollower(this.character, navigationNow,
      { forwardOnly: Boolean(this.profile.facesWay), crowdArrival: Boolean(this.profile.crowdArrival) });
    this.world = world;
    this.state = "patrol";
    this.stateTime = 0;
    this.clock = 0;
    registerSourceReceiver(this, this.id);
    this.sourceNotice = new SourceNotice(this);
    this.locomotionWeight = 0;
    this.threat = new ThreatResponse(this);
    this.seenCasualties = new Set();
    this.thinkDelay = index * 0.023;
    this.perceptionElapsed = 0;
    this.decisionCount = 0;
    this.lastSeen = null;
    this.lastSeenHead = null;
    this.lastSeenTime = -100;
    this.lastSoundId = 0;
    this.canSee = false;
    this.exposure = 0;
    this.visualSamples = { head: null, torso: null, headPoint: {}, torsoPoint: {} };
    this.sightInfo = {};
    this.sightEye = {};
    this.seenBody = {};
    this.seenPoint = {};
    this.seenHead = {};
    this.visibleToPlayer = false;
    this.patrolIndex = route.points.length > 1 ? 1 : 0;
    this.pause = 0.5 + index * 0.17;
    this.searchIndex = 0;
    this.searchTime = 0;
    this.suspiciousPoint = null;
    this.phase = 0;
    this.flankSide = index % 2 ? 1 : -1;
    // Duckov CharacterRandomPreset: traceTargetChance = Random(min, max) once
    // per spawned character. Profiles without a range always trace (source 1).
    const trace = this.profile.traceTargetChanceRange;
    this.traceTargetChance = trace ? trace[0] + simulationRandom() * (trace[1] - trace[0]) : 1;
    this.traceRollFor = null;
    this.traceRoll = true;
    this.yieldSide = index % 2 ? 1 : -1;
    this.crowdYield = null;
    this.yieldRetryAt = 0;
    this.attackIntent = null;
    this.attackSample = { target: {} };
    this.attackPoint = {};
    this.committedAttack = null;
    this.committedMotion = null;
    this.combatAdvance = null;
    this.advancedThisFrame = false;
    this.combatSound = null;
    this.combatSearching = false;
    this.combatSearchCenter = null;
    this.nextReturnReport = 0;
    const next = route.points[1] || route.points[0];
    this.face(deck ? deck.angle : Math.atan2(next.x - spawn.x, next.z - spawn.z));
    settleEnemyNumbers(this);
  }
  startPatrol(slot) {
    this.pause = slot * .17;
    this.thinkDelay = 0;
  }
  get health() { return this.vitals.health; }
  set health(value) { this.vitals.health = value; }
  get alive() { return this.character.alive; }
  set alive(value) { this.character.alive = value; }
  get gear() { return this.character.gear; }
  get weaponRuntime() { return this.character.weapon?.runtime; }
  // An enemy built on a Duckov wiki row (profile.referencePreset): its
  // memory and holder coefficients follow that row.
  get presetEnemy() {
    return Boolean(this.profile.referencePreset);
  }

  advanceArrival(dt) {
    const arrival = this.arrival;
    if (!arrival) return false;
    arrival.elapsed += dt;
    const t = Math.min(1, arrival.elapsed / arrival.descent), { x, z } = this.position;
    if (arrival.exitX!==undefined) {
      const forward=Math.min(0,2*t-1), side=Math.max(0,2*t-1);
      const px=arrival.exitX+arrival.dx*forward+arrival.stepX*side;
      const pz=arrival.exitZ+arrival.dz*forward+arrival.stepZ*side;
      const dist=Math.hypot(px-x,pz-z);
      this.place(px,side ? this.world.floorAt(px,pz).y : arrival.y,pz);
      if(dist>.0001){
        this.clock+=dt;
        this.face(Math.atan2(px-x,pz-z));
        arrival.moved=dist;
        arrival.x=(px-x)/dist;
        arrival.z=(pz-z)/dist;
        this.walkPose(arrival,dt,dist/dt,this.yaw);
      }
    } else this.place(x, arrival.y + arrival.height * (1 - t * t), z);
    if (t === 1) this.arrival = null;
    return true;
  }

  get sprintSpent() {
    return this.profile.sprintSeconds != null && this.state === "combat" && this.stateTime >= this.profile.sprintSeconds;
  }

  update(dt, player, sight, sounds, neighbors, observeCasualties = null) {
    if (!this.alive) return;
    this.advancedThisFrame = false;
    this.combatAdvance?.tick(dt);
    this.clock += dt;
    this.shield?.update(dt);
    this.hitAge = (this.hitAge ?? 10) + dt;
    this.painTime = Math.max(0, (this.painTime || 0) - dt);
    this.stateTime += dt;
    if (
      this.diagnostics &&
      this.state === "return" &&
      this.clock >= this.nextReturnReport
    ) {
      this.nextReturnReport = this.clock + 8;
      this.trace("return-progress", {
        waypoint: this.patrolIndex,
        goal: this.navigator.goal,
        request: this.navigator.request?.status || null,
        expanded: this.navigator.request?.expanded || 0,
        pathRemaining: this.navigator.path.length,
        blocked: Number(this.navigator.blocked.toFixed(2)),
        failed: this.navigator.failed,
      });
    }
    this.pause = Math.max(0, this.pause - dt);
    if (this.state === "search") this.searchTime += dt;
    this.thinkDelay -= dt;
    this.perceptionElapsed += dt;
    // Accept a first casualty before ordinary sight, so this observation can
    // promote a genuinely visible player rather than pursuing the corpse clue.
    observeCasualties?.();
    const decisionDue = this.thinkDelay <= 0;
    if (decisionDue) {
      this.attackIntent = null;
      const elapsed = this.perceptionElapsed;
      this.perceptionElapsed = 0;
      this.thinkDelay = decisionInterval(this);
      this.decisionCount++;
      if (player) this.observe(player, sight, sounds, elapsed);
    } else if (this.profile.requireVisualContact && this.canSee && !this.hasFiringSight(player, sight)) {
      this.canSee = false;
      this.thinkDelay = 0;
    }
    // Keep the observed point for the search, never the live player behind
    // cover. An already committed shot or burst still has to complete.
    const lastKnown = this.profile.trace?.lastKnown;
    if (!this.canSee && lastKnown && !this.rangeAttack?.active && !this.rangeAttack?.committed())
      this.combatPlayer = null;
    // Scheduled observations/events get first chance to supply genuinely new
    // evidence. Every normal update then expires memory before decide/movement,
    // including unscheduled ticks and the existing distant .3-second cadence.
    this.expireThreatMemory();
    // A guard that crossed its boundary must be able to walk back inside it.
    const pursuing = (this.answeredAlarm || lastKnown) && this.state === "combat";
    if (this.profile.rangeAttack && this.route.area && (pursuing || this.unrestrictedPatrol)) {
      this.unrestrictedPatrol = pursuing || !shapeOverlaps(this.route.area, this.position);
    }
    if ((!player || !this.rangeMovement?.(player, decisionDue)) && decisionDue && !this.watch) this.decide(sight);
    if (this.watch && this.navigator.goal) this.navigator.stop();
    const { profile, state } = this;
    const wounded = this.constitution?.wounded && profile.constitution.woundedSpeed;
    const pursuit = state === "combat" ? this.sprintSpent ? profile.chase :
      profile.combatSpeed ?? (profile.rangeOnlyAfterContact ? profile.chase : undefined) : undefined;
    const speed = wounded || (pursuit ??
      (this.walkOnly || profile.rangeAttack || state === "patrol" || state === "return"
        ? this.profile.patrol
        : state === "search"
          ? 2
          : this.profile.chase));
    let movementSpeed =
      this.firingStance ||
      this.turningToTarget ||
      this.committedAttack?.() ||
      (this.threat.reacting && !this.profile.rangeAttack)
        ? 0
        : (state === "patrol" && !wounded ? this.route.pace ?? speed : speed);
    if (this.combatAdvance?.phase === "moving") {
      movementSpeed = Math.min(movementSpeed, this.combatAdvance.speed);
      if (!this.combatAdvance.beforeMovement()) movementSpeed = 0;
    }
    let hasClosedDoor = false;
    const waypoint = this.navigator.path[0],
      position = this.position;
    // A full wall/roof ray can only affect this branch near an actionable door.
    // The panel's bounding circle covers every rotation; keep the exact ray below.
    let possibleDoor = false;
    if (waypoint) for (const door of this.world.doors) {
      if (door.locked || door.open) continue;
      const r = door.record;
      if (Math.hypot(r.x-position.x, r.z-position.z) <=
          1.9 + Math.hypot(r.w, r.d)/2 + 1e-6) {
        possibleDoor = true;
        break;
      }
    }
    if (possibleDoor) {
      const dx = waypoint.x - position.x,
        dz = waypoint.z - position.z,
        length = Math.hypot(dx, dz) || 1;
      const eye = { x: position.x, y: position.y + 1, z: position.z };
      const hit = sight.trace(
        eye,
        {
          x: eye.x + (dx / length) * 1.9,
          y: eye.y,
          z: eye.z + (dz / length) * 1.9,
        },
        { vision: false },
      );
      if (hit?.record.kind === "door") {
        const door = this.world.doors.find((d) => d.id === hit.record.doorId);
        if (door && !door.locked && !door.open) {
          hasClosedDoor = true;
          if (this.waitingDoor !== door.id) {
            this.waitingDoor = door.id;
            this.doorWait = 0;
          }
          this.doorWait += dt;
          movementSpeed = 0;
          if (this.doorWait >= 0.4) {
            this.world.interactDoor(door, this.id, this.position);
            sounds.emit(position, 7, "door", this);
            this.doorWait = 0;
          }
        }
      }
    }
    if (!hasClosedDoor) {
      this.waitingDoor = null;
      this.doorWait = 0;
    }
    // A heard sound is looked at before it is walked to.
    if (this.lookAtSound && this.state !== "investigate") this.lookAtSound = null;
    if (this.lookAtSound) movementSpeed = 0;
    // A gun that turns by itself leaves the body to its way (combat/gun-turn.js).
    // An idle turret follows the hull. Let the hull turn to an investigation
    // clue or it will wait for the gun while the gun waits for the hull.
    const steered = Boolean(this.rangeAttack?.steers) && !(profile.facesWay && this.lookAtSound);
    // Its way or its seen target, and the turn to its way before it steps (enemy/facing.js).
    movementSpeed *= this.planFacing(player, steered, movementSpeed);
    const facingWay = this.facingWay, wayOnly = facingWay && profile.facesWay;
    if (this.painTime > 0 && !this.profile.rangeAttack) movementSpeed *= PAIN.mobility;
    movementSpeed *= this.statusMobility ?? 1;
    this.yieldedThisFrame = false;
    if (this.crowdYield && (this.committedAttack?.() || this.state !== "combat" || !this.canSee ||
        this.weaponDry || this.threat.reacting))
      this.crowdYield = null;
    const committed = this.committedMotion;
    const motion = committed?.advance(dt) ?? (this.crowdYield ? this.updateCrowdYield(dt, neighbors) : this.navigator.update(
      dt,
      this.position,
      movementSpeed,
      neighbors,
    ));
    this.actualMovementSpeed = motion.moved / Math.max(0.001, dt);
    this.moveHeading = motion; // world heading, independent of where the character is aiming
    this.combatAdvance?.afterMovement(dt, motion,
      !this.threat.reacting);
    let desired = this.yaw;
    let focus = null;
    if (!this.threat.reacting && !steered && !wayOnly) {
      // Confirmed sight supersedes the older captured incoming-hit point.
      if (this.state === "combat" && this.canSee) focus = this.lastSeen;
      else if (this.clock < (this.hitFocusUntil || 0)) focus = this.hitFocus;
      else if (this.lookAtSound) focus = this.lookAtSound;
      // A live trace looks where it walks, as Duckov's TraceTarget aims along
      // the move direction without an aim target; facing the old sighting
      // walked it backwards into the player unseen.
      else if (this.state === "combat" && !this.combatSearching && !this.tracingLive)
        focus = this.combatTarget;
      else if (this.state === "investigate" && this.threat.defensive)
        focus = this.threat.point;
      else if (this.state === "alert") focus = this.threat.point;
      else if (this.state === "suspicious") focus = this.suspiciousPoint;
    }
    // What it faces, for the dev API's record (tools/dev/enemy-facing.js).
    this.faceWhy = !focus ? (this.threat.reacting ? "reacting" : steered ? "gun" : "way")
      : focus === this.lastSeen ? "seen" : focus === this.hitFocus ? "hit" : focus === this.lookAtSound ? "sound"
        : focus === this.combatTarget ? "combatTarget" : "threat";
    if (focus)
      desired = Math.atan2(
        focus.x - this.position.x,
        focus.z - this.position.z,
      );
    else if (motion.moved > 0.001) desired = Math.atan2(motion.x, motion.z);
    // Near a right angle the first forward step can be under a millimetre.
    // Keep turning on those frames so the squad can follow a bend.
    else if (this.watch) desired = this.watch.angle + .81*Math.sin(this.clock*.77);
    else if (facingWay) desired = this.wayHeading;
    else if (!steered && (this.state === "search" || this.combatSearching || this.pause > 0))
      desired += Math.sin(this.clock * 1.7) * dt * 0.65;
    // Ease toward the facing (at most 3.8 rad/s, or the unit's own turnRate). The focus point refreshes
    // only on decision ticks (0.16 s in combat); a capped snap reached each
    // new point in one frame and then stood still, so tracking a walking
    // player turned in visible jerks.
    const turn = angleDelta(this.yaw, desired) * (1 - Math.exp(-Math.max(0, dt) / 0.15));
    const most = dt * (profile.turnRate ?? 3.8);
    let yaw = this.yaw + Math.max(-most, Math.min(most, turn));
    // In combat with the player in sight it faces her every frame, moving or
    // reloading alike (user 2026-11-04).
    // Its seen target is planFacing's (enemy/facing.js): none while it walks facing its way.
    if (committed && (motion.x || motion.z)) { yaw = Math.atan2(motion.x, motion.z); this.faceWhy = "committed"; }
    else if (this.aimFocus) {
      const aim = this.aimFocus;
      yaw = Math.atan2(aim.x - this.position.x, aim.z - this.position.z);
      this.faceWhy = "player";
    }
    this.character.aim(yaw);
    // Nothing to face but its way: next frame it turns before it walks (profile.turnFirst).
    this.facesWalk = !focus && !committed && !(this.state === "combat" && this.canSee && player);
    if (focus === this.lookAtSound && Math.abs(angleDelta(this.yaw, desired)) < 0.26)
      this.lookAtSound = null;
    this.walkPose(motion,dt,speed,yaw);
  }

  walkPose(motion,dt,speed,yaw) {
    this.locomotionWeight += ((motion.moved > 0.001 ? 1 : 0) - this.locomotionWeight) * (1 - Math.exp(-Math.max(0, dt) / 0.12));
    const stride = speed > 3 ? 0.28 : 0.22;
    // Only the two-footed common rig uses the deck and player foot plants.
    this.phase += this.bodyProfile.plantedGait ? stridePhase(motion.moved, stride, this.bodyProfile.rigScale)
      : (motion.moved * Math.PI * 2) / (stride * 4);
    this.poseBody(motion, stride, yaw);

  }
  // A hit's flinch (0.24 s, or a stagger's whole length: rules/combat/hit-stagger.js),
  // or in a game that sways the body by its hits, the sway (hit-sway.js) instead.
  poseBody(motion, stride, yaw) {
    const enemy = this, flinch = enemy.forced?.stagger ?? 0.24, sway = enemy.sway;
    this.posedAt ??= enemy.clock - this.poseLead;
    if (!sway?.due && !enemy.threat.reacting && enemy.hitAge >= flinch && !enemy.patternCrouch &&
        enemy.clock - this.posedAt < 0.9 / POSE_RATE) return;
    this.posedAt = enemy.clock;
    const input = this.poseInput ||= { direction: { x: 0, z: 0 } };
    input.time = enemy.clock;
    input.locomotionWeight = enemy.locomotionWeight;
    input.flinch = sway ? 0 : Math.max(0, 1 - enemy.hitAge / flinch);
    sway?.write(input);
    // Ducking from a shot, or crouched in a pattern.
    input.duck = enemy.threat.reacting
      ? Math.sin(Math.PI * Math.min(1, Math.max(0, 1 -
        (enemy.threat.reactionUntil - enemy.clock) / (enemy.profile.named ? 0.14 : 0.23))))
      : enemy.patternCrouch ?? 0;
    input.walking = motion.moved > 0.001;
    input.alert = enemy.state === "combat" || enemy.threat.reacting;
    input.stride = stride;
    input.direction.x = motion.x * Math.cos(yaw) - motion.z * Math.sin(yaw);
    input.direction.z = motion.x * Math.sin(yaw) + motion.z * Math.cos(yaw);
    if (enemy.viewYaw !== undefined) {
      input.gunYaw = angleDelta(yaw, enemy.viewYaw);
      input.gunPitch = enemy.rangeAttack?.gun?.mount?.pitch ?? 0;
    }
    this.setPose(enemy.threat.reacting ? "ready" : input.walking ? "walk"
      : enemy.state === "combat" || enemy.threat.cautious ? "ready" : "idle", enemy.phase, input);
  }

  dispose() {
    detachChassis(this);
    releaseSourceReceiver(this);
    this.sourceNotice.clear();
    this.navigator.stop();
    emitView(this, "actor.dispose");
  }
}

mixin(Enemy, characterActorMethods, perceptionMethods, decisionMethods, crowdYieldMethods, enemyStateMethods, enemyKnockMethods, facingMethods);
