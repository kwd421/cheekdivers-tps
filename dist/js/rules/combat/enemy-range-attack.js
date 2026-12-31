import { settleNumbers } from "../../engine/lib/object-shape.js";
import { groundDistance, shapeOverlaps } from "../../engine/areas.js";
import { Vec3 } from "../../engine/lib/math/vec3.js";
import { ballisticsOf, SHOT_HEIGHT } from "./ballistics.js";
import { EnemyLunge } from "./enemy-lunge.js";
import { GunTurn } from "./gun-turn.js";
import { meleeTargetPosition } from "../simulation/enemy-melee.js";
import { emitView } from "../simulation/view-events.js";
import { ANIMATION } from "../simulation/animation-signals.js";

const EPSILON = 1e-8;
export class EnemyRangeAttack {
  constructor(enemy, spec) {
    this.enemy = enemy;
    this.spec = spec;
    // Areas refilled each test: centre fields first set to fractions (one shape).
    this.area = { shape: spec.dashSpeed ? "round" : "sphere", radius: spec.range, inclusive: true, x: .5, y: .5, z: .5 };
    this.minimum = { shape: "sphere", radius: spec.minRange, margin: -EPSILON, x: .5, y: .5, z: .5 };
    this.retreatArea = { shape: "round", radius: spec.minRange, inclusive: false };
    this.meleeArea = spec.melee && { shape: "sphere", radius: spec.melee.reach, inclusive: true };
    this.meleeImpact = spec.melee?.radius !== undefined && { shape: "sphere", radius: spec.melee.radius, inclusive: true };
    this.contact = new Vec3();
    this.direction = new Vec3();
    this.lockedDirection = new Vec3();
    this.lockedDistance = 0; // from the gun to the target as locked
    this.aimPoint = new Vec3();
    this.center = new Vec3();
    this.retreat = new Vec3();
    this.blastOptions = { source: enemy };
    this.cooldown = 0;
    this.age = 0;
    this.rounds = 0;
    this.bearing = 0;
    this.active = false;
    // Its aim is fixed for the coming shot (`settle`).
    this.settled = false;
    this.inFlight = false;
    // A gun slower than its target (`aimTurn`), and its preparation under way.
    this.gun = spec.aimTurn ? new GunTurn(enemy, spec.aimTurn) : null;
    this.preparing = false;
    // A dash attack (`dashSpeed`): the dash, and the hit it lands with
    // (`strike`, a melee row) until that swing is over.
    this.lunge = spec.dashSpeed ? new EnemyLunge(enemy) : null;
    this.jump = spec.jump && { contact: -Infinity, shown: false, height: 0 };
    // A dash's `windup`: seconds it holds still, facing her, before it goes
    // (enemy.aimTell over 0 to 1 meanwhile; `windupTell` names how it shows).
    this.winding = 0;
    this.strike = null;
    this.staggered = 0; // seconds left standing after a dash that missed
    settleNumbers(this, ["cooldown", "age", "bearing", "lockedDistance", "staggered", "winding"]);
  }
  inRange(player, sight, aiming = this.preparing) {
    // `sight`: it attacks only while it sees her itself, else it comes closer.
    return (!this.spec.sight || this.enemy.canSee) && this.inReach(player, sight, aiming);
  }
  // Selection checks each candidate's sight independently of the previous target.
  inReach(player, sight, aiming = false) {
    const { enemy, area, spec, contact } = this, p = enemy.position;
    // Start at the authored distance. A visible target crossing that line
    // during windup is still within the round's reach. A launcher may
    // finish tracking closer in, up to its safe blast clearance.
    area.radius = aiming && spec.sight && spec.reach > spec.range ? spec.reach : spec.range;
    area.x = p.x; area.y = p.y; area.z = p.z;
    const q = player.position;
    const minimum = this.minimum;
    minimum.radius = aiming ? spec.holdMin ?? spec.minRange : spec.minRange;
    minimum.x = p.x; minimum.y = p.y; minimum.z = p.z;
    if (spec.minRange && shapeOverlaps(minimum, q)) return false;
    if (!spec.dashSpeed) return shapeOverlaps(area, q);
    area.y += enemy.bodyProfile.aimHeight ?? 0;
    contact.copy(player.position);
    contact.y += SHOT_HEIGHT;
    if (!shapeOverlaps(area, contact)) return false;
    if (enemy.profile.rangeOnlyAfterContact) return true;
    // The hull shielding a rider is itself the target of a dash.
    const hit = sight.traceSolid(area, contact);
    return !hit || hit.record === player.damageBody;
  }
  inMelee(position) {
    return this.meleeArea && !(this.staggered > 0) && shapeOverlaps(Object.assign(this.meleeArea, this.enemy.position), position);
  }
  meleeLands(position, bearing, melee = this.spec.melee) {
    const zone = melee === this.spec.melee ? this.meleeImpact : melee.radius !== undefined &&
      Object.assign(this.strikeImpact ||= { shape: "sphere", inclusive: true }, { radius: melee.radius });
    if (!zone) return this.inMelee(position);
    const { x, y, z } = this.enemy.position, { centerDistance = 0 } = melee;
    zone.x = x + Math.sin(bearing) * centerDistance;
    zone.y = y;
    zone.z = z + Math.cos(bearing) * centerDistance;
    return shapeOverlaps(zone, position);
  }
  get lockedDash() { return this.winding > 0 && this.spec.lockAim; }
  move(player, due, ai) {
    const { enemy, spec } = this, p = enemy.position;
    if (enemy.committedMotion || this.lockedDash) return true;
    if (enemy.profile.rangeOnlyAfterContact) {
      if (!this.confirmed(player)) return false;
      // The attack owns the body only while it holds still to attack; the rest
      // of the fight is the behaviour tree's (decision.js pursueContact).
      if (!this.holds(player, ai)) return false;
      enemy.navigator.stop();
      enemy.firingStance = true;
      return true;
    }
    if ((!enemy.profile.requireVisualContact || enemy.canSee) &&
        (this.active || this.winding > 0 || this.committed() || (!spec.dashSpeed && this.inRange(player, ai.sight)))) {
      if (enemy.state !== "combat") {
        this.contact.copy(player.position);
        this.contact.y += SHOT_HEIGHT;
        enemy.noticeThreat(this.contact, "contact", false);
        if (!enemy.answeredAlarm) enemy.raiseAlarm(ai.sounds, this.contact);
      }
      enemy.navigator.stop();
      enemy.firingStance = true;
      return true;
    }
    enemy.firingStance = false;
    const target = enemy.alarmPlayer;
    if (enemy.state !== "combat") return false;
    const live = target && !target.dead && !target.extracted ? target : spec.pursue || enemy.canSee ? player : null;
    const goal = live?.position ?? enemy.combatTarget;
    if (due && goal) enemy.navigator.setCrossingGoal(p, goal);
    return true;
  }
  // Standing to attack: a burst running, a swing committed, melee reach, or a
  // ready attack in range (`moveDuringCooldown` walks while it recovers, up to
  // `standoff` metres from her).
  holds(player, ai) {
    const { enemy, spec } = this, p = enemy.position, q = player.position;
    // A turret can keep tracking inside the gun's minimum. Closing farther
    // would pin the operator against the controls without enabling a shot.
    if (this.gun?.turret && enemy.canSee && spec.minRange && !spec.backOff && !spec.melee &&
        shapeOverlaps(Object.assign(this.minimum, p), q)) return true;
    if (this.gun?.mount?.blocked || this.gun?.mount?.crowded) return false;
    const walks = spec.moveDuringCooldown && this.cooldown > EPSILON &&
      !(Math.hypot(q.x - p.x, q.z - p.z) <= spec.standoff);
    return this.active || this.winding > 0 || this.strike || this.staggered > 0 || enemy.committedAttack?.() === "melee" || this.inMelee(q) ||
      (!spec.dashSpeed && !walks && this.inRange(player, ai.sight));
  }
  // Walk toward a confirmed target; a `backOff` attack steps out past its minimum range.
  pursue(player) {
    const { enemy, spec } = this, p = enemy.position, q = player.position;
    // Approach a hull from outside. The navigator places the attacker's
    // centre, so a wide attacker cannot stand right on the hull surface.
    let goal = meleeTargetPosition(p, q, player.damageBody);
    if (goal !== q && enemy.profile.trace?.lastKnown) {
      const clearance = enemy.navigator.radius + .02;
      goal = this.retreat.copy(goal).lerp(p, clearance / Math.max(clearance, groundDistance(p, goal)));
    }
    const mount = this.gun?.mount;
    if (enemy.canSee && (mount?.blocked || mount?.crowded)) {
      goal = mount.reposition(this.retreat, q, spec.minRange);
    } else if (spec.backOff && shapeOverlaps(Object.assign(this.retreatArea, p), q)) {
      const yaw = p.x !== q.x || p.z !== q.z ? Math.atan2(p.x - q.x, p.z - q.z) : enemy.yaw + Math.PI;
      goal = this.retreat.set(q.x + Math.sin(yaw) * (spec.minRange + .5), p.y, q.z + Math.cos(yaw) * (spec.minRange + .5));
    }
    enemy.navigator.setCrossingGoal(p, goal);
  }
  // The half-width a round strays by, degrees: `hurt` { seconds, spread }
  // makes it `spread` times as wide for so long after a hit.
  get spread() {
    const { spread = 0, hurt } = this.spec;
    return hurt && this.enemy.hitAge < hurt.seconds ? spread * hurt.spread : spread;
  }
  // The gun's own turn holds the body, or leaves a turret's hull to its way
  // (enemy.js: the body does not face the player by itself).
  get steers() { return Boolean(this.gun) && (this.gun.turret || this.active || this.preparing); }
  face(yaw) { if (!this.gun?.turret) this.enemy.face(yaw); }
  // Finish a burst on its last visible bearing when the target takes cover.
  aimAt(player) {
    const { enemy } = this;
    return this.active && !enemy.canSee && enemy.profile.trace?.lastKnown && enemy.lastSeen
      ? enemy.lastSeen : player.position;
  }
  turnGun(dt, player, ai) {
    const { enemy, gun, center: p } = this;
    if (this.settled) return;
    // Track and fire from the gun's pivot, even across the hull.
    p.copy(enemy.position);
    if (gun.turret) {
      const [x, z] = enemy.bodyProfile.turret, s = Math.sin(enemy.yaw), c = Math.cos(enemy.yaw);
      p.x += x * c + z * s;
      p.z += z * c - x * s;
    }
    const target = this.confirmed(player) ? this.aimAt(player) :
      gun.turret && enemy.profile.trace?.lastKnown && enemy.state === "combat" && !enemy.combatSearching && enemy.combatTarget;
    const height = target && target === player?.position && player.equipmentAim ? player.equipmentAim.y :
      (target?.rootY ?? target?.y ?? 0) + ballisticsOf(ai.map).aimHeight;
    gun.advance(dt, target ? Math.atan2(target.x - p.x, target.z - p.z) : enemy.yaw,
      !this.active && !this.preparing, target, height, ai.sight);
  }
  interrupted() {
    this.active = this.settled = this.preparing = false;
    if (this.gun?.mount) this.gun.mount.crowded = false;
    this.winding = 0;
    this.enemy.aimTell = 0;
    this.strike = null;
    this.lunge?.release();
    if (this.jump) {
      this.jump.contact = -Infinity;
      this.jump.shown = false;
      if (this.jump.height && !this.enemy.forced) this.lift(0);
      this.jump.height = 0;
    }
  }
  // Keep navigation on the floor. The existing body offset reaches both
  // bullet queries and party snapshots. A short hop starts from rest.
  lift(height) {
    const { enemy, jump } = this, at = enemy.motion.transform;
    jump.height = height;
    at.position.y = enemy.position.y + height;
    emitView(enemy, "actor.lie", { y: at.position.y, roll: at.rotation.z });
  }
  stepJump() {
    const { enemy, jump, spec } = this;
    const t = enemy.clock - jump.contact, { height, settle } = spec.jump;
    const lead = spec.strike.delay;
    if (t < -lead) return;
    if (t >= settle) {
      if (jump.height) this.lift(0);
      return;
    }
    if (!jump.shown) {
      jump.shown = true;
      enemy.signalAnimation(ANIMATION.melee, { lead: Math.max(0, -t) });
    }
    // First compress, then let the legs extend. The visor is at chest
    // height on contact. If the target dodges, finish the same arc.
    const a = t / (t < 0 ? lead * .62 : settle);
    if (a > -1) this.lift(height * Math.max(0, 1 - a * a));
  }
  // The dash's strike swing is over (enemy-fire.js swing): its cooldown starts.
  struck() {
    this.strike = null;
    this.cooldown = this.spec.cooldown ?? 0;
  }
  exploded() {
    this.inFlight = false;
    if (this.spec.fuseAfterLanding !== undefined) this.cooldown = this.spec.cooldown;
  }
  // In combat with no player held (null) is not a confirmed contact: pursue()
  // would walk to null's position and throw out of the frame.
  // `commit`: a windup once begun ends in its shot (the gun follows her all
  // through it), though she leaves its range or sight meanwhile; only its
  // fall or the fight's end stops it. Else it starts over each time she does.
  committed(record = null) {
    return this.lockedDash || Boolean(this.jump && this.lunge.running) ||
      Boolean(this.spec.commit) && (record ? record.aimTime > 0 : this.preparing);
  }
  confirmed(player) {
    return Boolean(player) && this.enemy.state === "combat" && this.enemy.combatPlayer === player;
  }
  update(dt, player, record, combat, melee = false) {
    const { spec, enemy } = this;
    if (this.gun) this.turnGun(dt, player, combat.ai);
    this.preparing = false;
    enemy.aimTell = 0;
    if (spec.dashSpeed) {
      const lunge = this.lunge;
      this.cooldown = Math.max(0, this.cooldown - dt);
      this.staggered = Math.max(0, this.staggered - dt);
      if (lunge.running) {
        if (lunge.done) this.landed(combat);
        return;
      }
      if (melee || this.strike || this.cooldown > EPSILON || (!this.winding && (enemy.sprintSpent || this.jump && record.cooldown > 0))) return;
      const locked = this.lockedDash;
      const ready = locked || this.inRange(player, combat.ai.sight) &&
          (enemy.profile.rangeOnlyAfterContact ? this.confirmed(player) :
            enemy.state === "combat" && enemy.canSee && enemy.hasFiringSight(player, combat.ai.sight));
      if (!ready) { this.winding = 0; return; }
      // A locked dash commits on the first warning, not at takeoff. The
      // regular contact scratch may be reused by the AI during the windup.
      if (!locked) {
        this.aimPoint.copy(this.contact);
        if (spec.diveRadius) this.leadDive(player, combat.ai);
        if (this.jump) {
          const travel = groundDistance(enemy.position, this.aimPoint) - spec.strike.reach;
          this.jump.contact = enemy.clock + Math.max(0, (spec.windup ?? 0) - dt) + Math.max(0, travel / spec.dashSpeed);
          this.jump.shown = false;
        }
      }
      if (spec.windup) {
        const p = enemy.position, q = this.aimPoint;
        if (spec.windupCue && !this.winding && dt > 0) combat.ai.audio.cue(spec.windupCue, { at: p });
        this.winding += dt;
        enemy.navigator.stop();
        enemy.firingStance = true;
        enemy.face(Math.atan2(q.x - p.x, q.z - p.z));
        enemy.aimTell = Math.min(1, this.winding / spec.windup);
        if (this.winding + EPSILON < spec.windup) return;
        this.winding = 0;
      }
      lunge.start(this.aimPoint, { speed: spec.dashSpeed, time: spec.dashTime,
        follow: spec.steer ? player : null, stopAt: spec.strike?.reach ?? 0,
        turn: spec.turn, overshoot: spec.overshoot, diveRadius: spec.diveRadius, ai: combat.ai });
      return;
    }
    const cooldown = this.cooldown;
    this.cooldown = Math.max(0, cooldown - dt);
    if (melee) return;
    if (this.gun?.mount?.blocked) {
      this.gun.mount.crowded = false;
      this.active = this.settled = false;
      record.aimTime = 0;
      return;
    }
    if (enemy.profile.requireVisualContact && (enemy.profile.rangeOnlyAfterContact ? !this.confirmed(player) :
        enemy.state !== "combat" || !enemy.hasFiringSight(player, combat.ai.sight))) {
      if (this.active) this.finish();
      record.aimTime = 0;
      return;
    }
    if (!this.active && !this.committed(record) && (this.cooldown > EPSILON || this.inFlight || !this.inRange(player, combat.ai.sight, record.aimTime > 0))) {
      record.aimTime = 0;
      return;
    }
    if (spec.kind === "burst") {
      const { aimHeight } = ballisticsOf(combat.ai.map);
      if (!this.active && spec.windup) {
        const p = this.gun ? this.center : enemy.position, q = player.position, to = Math.atan2(q.x - p.x, q.z - p.z);
        if (!record.aimTime) this.settled = false;
        this.preparing = enemy.firingStance = true;
        this.face(this.settled ? this.bearing : this.gun?.yaw ?? to);
        // A slow gun first comes round to its target.
        if (this.gun && !record.aimTime && !this.gun.bears(to)) return;
        // Reuse the aim clock. Only time after recovery counts toward preparation.
        if (spec.windupCue && !record.aimTime && dt > cooldown)
          combat.ai.audio.cue(spec.windupCue, { at: p });
        record.aimTime += Math.max(0, dt - cooldown);
        if (spec.settle && !this.settled && record.aimTime + EPSILON >= spec.windup - spec.settle) {
          this.takeAim(player, record, aimHeight);
          this.settled = true;
        }
        // How far it is through preparing a heavy shot: the red star at the
        // muzzle (`tell`) or the barrel's heat (`glow`; view/combat/melee-cues.js).
        if (spec.tell || spec.glow) enemy.aimTell = Math.min(1, record.aimTime / spec.windup);
        if (record.aimTime + EPSILON < spec.windup) return;
        record.aimTime = 0;
      }
      this.burst(dt, player, record, aimHeight, combat);
    } else if (spec.kind === "throw") {
      if (spec.windup) {
        const p = enemy.position, q = player.position;
        this.preparing = enemy.firingStance = true;
        enemy.face(Math.atan2(q.x - p.x, q.z - p.z));
        if (!record.aimTime && dt > cooldown) enemy.signalAnimation(ANIMATION.toss, { lead: spec.windup });
        record.aimTime += Math.max(0, dt - cooldown);
        if (record.aimTime + EPSILON < spec.windup) return;
        record.aimTime = 0;
      }
      if (combat.grenades.throwFrom(enemy, player.position, this)) {
        this.inFlight = true;
        // The next pull-back occupies the end of the normal throw cycle.
        if (spec.fuse !== undefined) this.cooldown = Math.max(0, Math.max(spec.cooldown, spec.shotInterval) - (spec.windup || 0));
      }
    } else if (spec.kind === "ram") this.ram(combat);
  }
  // Lock once at the first warning. From the end of the windup, solve
  // |offset + velocity * t| = dashSpeed * t. Bound the lead on a car
  // pulling away faster than the attack. Changing course can dodge it.
  leadDive(player, ai) {
    const { enemy, spec, aimPoint: q } = this, p = enemy.position;
    if (player.equipmentAim) q.copy(player.equipmentAim);
    else q.y = player.position.y + ballisticsOf(ai.map).aimHeight;
    const v = player.vehicle ? player.vehicle.velocity : player.velocity;
    if (!v || (!v.x && !v.z) || player.rolling || player.forced || player.inventoryOpen) return;
    const wait = spec.windup ?? 0, speed = spec.dashSpeed;
    const x = q.x + v.x * wait - p.x, z = q.z + v.z * wait - p.z;
    const y = q.y - p.y - enemy.bodyProfile.aimHeight;
    const sq = x * x + y * y + z * z, dot = x * v.x + z * v.z;
    const disc = dot * dot + sq * (speed * speed - v.x * v.x - v.z * v.z);
    const closing = disc >= 0 ? Math.sqrt(disc) - dot : 0;
    const lead = wait + Math.min(2 * spec.range / speed, closing > 0 ? sq / closing : Infinity);
    q.x += v.x * lead; q.z += v.z * lead;
    // Read the slope once. During the run the path stays straight even over a bank.
    q.y += ai.world.floorHeightAt(q.x, q.z) - ai.world.floorHeightAt(player.position.x, player.position.z);
  }
  // The dash is over: a `selfDestruct` ram blows itself up there, any other
  // dash swings its `strike` (enemy-fire.js). One that `missed` (`turn`) only staggers.
  landed(combat) {
    const { missed } = this.lunge;
    this.lunge.release();
    if (missed) {
      if (this.jump && !this.jump.height) this.jump.contact = -Infinity;
      this.staggered = this.spec.stagger ?? 0;
      this.cooldown = Math.max(this.spec.cooldown ?? 0, this.staggered);
    } else if (this.spec.selfDestruct) this.ram(combat);
    else if (this.spec.strike) this.strike = this.spec.strike;
    else this.cooldown = this.spec.cooldown ?? 0;
  }
  ram(combat) {
    const { enemy, spec } = this;
    this.interrupted();
    this.center.copy(enemy.position);
    this.center.y += enemy.bodyProfile.aimHeight ?? 0;
    enemy.health = 0;
    combat.shotResolution.fellEnemy(enemy);
    if (spec.impactCue) combat.ai.audio.cue?.(spec.impactCue, { at: this.center });
    combat.grenades.explode(this.center, spec.blast, this.blastOptions);
  }
  // Where the player stands now becomes the point the attack is aimed at; a
  // slow gun's is as far off along its own line.
  takeAim(player, record, aimHeight) {
    const p = this.gun ? this.center : this.enemy.position, q = this.aimAt(player);
    this.bearing = this.gun?.yaw ?? Math.atan2(q.x - p.x, q.z - p.z);
    if (this.gun?.mount) {
      record.target.copy(this.gun.mount.end);
      return;
    }
    record.target.copy(q).y = q === player.position && player.equipmentAim ? player.equipmentAim.y : (q.rootY ?? q.y) + aimHeight;
    if (!this.gun) return;
    const away = Math.hypot(q.x - p.x, q.z - p.z);
    record.target.x = p.x + Math.sin(this.bearing) * away;
    record.target.z = p.z + Math.cos(this.bearing) * away;
  }
  burst(dt, player, record, aimHeight, combat) {
    const { enemy, spec } = this;
    if (!this.active) { record.allyBlockedTime = 0; record.pending.sampled = false; }
    if (record.allyBlockedTime > 0 && !this.inRange(player, combat.ai.sight, true)) {
      if (this.gun?.mount) this.gun.mount.crowded = false;
      if (this.rounds) this.finish();
      else this.active = this.settled = false;
      record.allyBlockedTime = 0;
      return;
    }
    if (this.active) this.age += dt;
    else {
      this.active = true;
      this.age = this.rounds = 0;
      if (!this.settled) this.takeAim(player, record, aimHeight);
    }
    if (spec.duration !== undefined && this.age + EPSILON >= spec.duration) return this.finish();
    if ((!spec.lockAim || !this.rounds) && !this.settled) this.takeAim(player, record, aimHeight);
    this.face(this.bearing);
    enemy.firingStance = true;
    const weapon = record.weapons[record.barrelIndex], runtime = weapon?.runtime;
    // Keep aiming during mechanical recovery. Empty pulls still reach the
    // shared dry-fire/reload path.
    if (runtime?.cooldown > 0 && !runtime.dry) return;
    if (combat.enemyFire.blockedBurst(record)) {
      enemy.waitingForAlly = true;
      enemy.firePhase = "aim";
      if (spec.tell || spec.glow) enemy.aimTell = 1;
      record.allyBlockedTime += dt;
      if (record.allyBlockedTime >= .65) {
        if (this.gun?.mount) {
          this.gun.mount.crowded = true;
          enemy.firingStance = false;
        }
        else enemy.beginCrowdYield(record.target);
      }
      return;
    }
    record.allyBlockedTime = 0;
    if (this.gun?.mount) this.gun.mount.crowded = false;
    enemy.firePhase = "fire";
    if (enemy.character.fire(weapon) && ++this.rounds === spec.rounds) this.finish();
  }
  finish() {
    this.active = this.settled = false;
    this.cooldown = this.spec.cooldown ?? 0;
  }
}
