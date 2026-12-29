import { SIGNAL_ABILITY } from "../../content/ai/archetypes.js";
import { random as simulationRandom } from "../simulation/context.js";
import { knockedOver } from "../simulation/knock.js";
import { EnemyLunge } from "../combat/enemy-lunge.js";
import { ANIMATION } from "../simulation/animation-signals.js";

// Unit abilities (profile.abilities), one part per entry, by `kind`. A part:
//   update(dt, enemy, player) -> true when it takes this attack turn (the
//     enemy's attack waits); run in combat only
//   tick?(dt, enemy)          every frame, any state (a cloak)
//   interrupt?()              a hit reaction or a lost target
// ctx = { alarm, ready, combat }: the alarm call, the flare allowance and the
// combat system (damage, status effects, sight).

const EPSILON = 1e-8;
const flat = (a, b) => Math.hypot(b.x - a.x, b.z - a.z);
// `sight3d` (heights count): a blow on the ground reaches this far up and down (m).
const REACH_UP = 2;
const reaches = (enemy, from, to, radius) => flat(from, to) <= radius &&
  (!enemy.profile.sight3d || Math.abs(to.y - from.y) <= REACH_UP);
const sees = (ctx, enemy, player) => Boolean(player) && enemy.hasFiringSight(player, ctx.combat.ai.sight);
const players = ctx => ctx.combat.ai.activePlayers ?? [ctx.combat.player];

// Land a row on every player inside `radius` of `center`: damage through the
// pipeline, then its `knockdown` seconds and `status` (status-effects.js).
function strikePlayers(ctx, enemy, center, row) {
  const { combat } = ctx;
  for (const player of players(ctx)) {
    if (player.dead || player.extracted || !reaches(enemy, center, player.position, row.radius + EPSILON)) continue;
    let landed = !row.damage;
    if (row.damage) landed = combat.damage.deal({ target: player, raw: row.damage, source: enemy, sourceId: enemy.id,
      from: enemy.position, melee: true, armorPiercing: Boolean(row.armorPiercing) }).damage > 0;
    if (!landed) continue;
    if (row.knockdown && "downed" in player) {
      const d = flat(enemy.position, player.position) || 1;
      player.forced = knockedOver({ x: (player.position.x - enemy.position.x) / d, z: (player.position.z - enemy.position.z) / d }, row.knockdown);
    }
    if (row.status) combat.status.apply(player, row.status, enemy);
  }
}

// The alarm call: { initialDelay, cooldown, windup, radius, reinforcement,
// range }. range (m, optional): a reinforcement call starts only on a seen
// target this near (flat distance); its sight may reach further. A mob
// under attack may instead send its nearest witness to report the shot.
function signal(spec, { alarm, ready, combat }) {
  const { initialDelay, cooldown = Infinity, windup, radius, reinforcement, range = Infinity } = spec;
  let remaining = initialDelay, age = 0, caller = null;
  function reset() {
    caller?.mob?.endCall(caller);
    caller = null;
    age = 0;
  }
  return {
    update(dt, enemy, player) {
      const mob = reinforcement ? enemy.mob : null, report = mob?.caller === enemy && mob.request;
      if (reinforcement && ((!report && (!enemy.canSee || !player || flat(enemy.position, player.position) > range)) ||
          !ready(enemy, report) || (mob && !mob.beginCall(enemy)))) {
        if (report) mob.endCall(enemy);
        reset();
        return false;
      }
      if (mob) caller = enemy;
      remaining -= dt;
      if (remaining > 0) return false;
      if (!age && dt > 0 && spec.windupCue) combat?.ai.audio.cue(spec.windupCue, { at: enemy.position });
      age += dt;
      enemy.signaling = true;
      // How far a call for help is through its windup (0..1): a game may mark
      // it with the red star (rules warningStars "alarm", view/combat/melee-cues.js).
      if (reinforcement) enemy.signalWindup = Math.min(1, age / windup);
      enemy.firingStance = true;
      if (age > windup) {
        alarm(enemy, radius, reinforcement, report);
        // A reinforcement call's next one is up to its owner (ready: PatrolWaves.canSignal).
        remaining = reinforcement ? 0 : cooldown;
        reset();
      }
      return true;
    },
    interrupt() {
      // Abandon an interrupted windup for this cycle.
      if (age > 0 && !reinforcement) remaining = cooldown;
      reset();
    },
  };
}

// A strike around the unit once a seen target is within [minRange, range]:
// { minRange, range, windup, recovery, cooldown, initialDelay, radius, damage,
//   armorPiercing, knockdown, status, sight }. It stands still from the windup
// to the end of `recovery`. sight: false lands without a clear line (a stomp).
function pulse(spec, ctx) {
  const { minRange = 0, range, windup = 0, recovery = 0, cooldown = 0, sight = true } = spec;
  let remaining = spec.initialDelay ?? 0, age = -1;
  return {
    update(dt, enemy, player) {
      remaining -= dt;
      if (age < 0) {
        if (remaining > EPSILON || !player) return false;
        const d = flat(enemy.position, player.position);
        if (d < minRange || !reaches(enemy, enemy.position, player.position, range) || (sight && !sees(ctx, enemy, player))) return false;
        age = 0;
        if (enemy.profile.thirdPerson) enemy.signalAnimation(ANIMATION.pulse, { lead: windup });
      }
      enemy.firingStance = true;
      if (player) enemy.face(Math.atan2(player.position.x - enemy.position.x, player.position.z - enemy.position.z));
      const before = age;
      age += dt;
      if (before < windup && age + EPSILON >= windup) strikePlayers(ctx, enemy, enemy.position, spec);
      if (age + EPSILON >= windup + recovery) {
        age = -1;
        remaining = cooldown;
      }
      return true;
    },
    interrupt() {
      if (age >= 0 && age < windup) {
        age = -1;
        remaining = cooldown;
      }
    },
  };
}

// A leap or a charge at a seen target within [minRange, range], as the
// enemy's committed motion (rules/combat/enemy-lunge.js): { minRange, range,
// speed, time, steer, stopAt, cooldown, initialDelay, strike, recovery }. It ends
// on the target (stopAt, else strike.reach, short of it), at a wall or after `time`; with
// `turn` (degrees a second) it turns no faster and runs on past her `overshoot` metres,
// then stands for `stagger` seconds instead of striking. A
// `strike` row { reach, radius, centerDistance, damage, knockdown, status }
// lands ahead of it there, then it recovers for `recovery` seconds.
function lunge(spec, ctx) {
  const { minRange = 0, range, speed, time, steer = false, cooldown = 0, recovery = 0, strike, turn, overshoot, stagger = recovery } = spec;
  let remaining = spec.initialDelay ?? 0, recovering = 0, motion = null;
  const center = { x: 0, y: 0, z: 0 };
  return {
    update(dt, enemy, player) {
      motion ||= new EnemyLunge(enemy);
      remaining -= dt;
      if (motion.running) {
        if (!motion.done) return true;
        const { x, z } = enemy.position, d = flat(enemy.position, motion.goal) || 1, { missed } = motion;
        motion.release();
        if (strike && !missed) {
          if (enemy.profile.thirdPerson) enemy.signalAnimation(ANIMATION.melee, { lead: 0 });
          const at = strike.centerDistance ?? 0;
          // A charge strikes where it heads.
          center.x = x + (turn ? Math.sin(motion.heading) : (motion.goal.x - x) / d) * at; center.y = enemy.position.y;
          center.z = z + (turn ? Math.cos(motion.heading) : (motion.goal.z - z) / d) * at;
          strikePlayers(ctx, enemy, center, strike);
        }
        recovering = missed ? stagger : recovery;
        remaining = cooldown;
      }
      if (recovering > EPSILON) {
        recovering -= dt;
        enemy.firingStance = true;
        return true;
      }
      if (remaining > EPSILON || !player) return false;
      const d = flat(enemy.position, player.position);
      if (d < minRange || d > range || !sees(ctx, enemy, player)) return false;
      const stopAt = spec.stopAt ?? strike?.reach ?? 0;
      motion.start(player.position, { speed, time, follow: steer ? player : null, stopAt, turn, overshoot });
      if (enemy.profile.thirdPerson)
        enemy.signalAnimation(ANIMATION.lunge, { lead: Math.min(time ?? Infinity, Math.max(.1, (d - stopAt) / speed)) });
      return true;
    },
    interrupt() {
      motion?.release();
      recovering = 0;
    },
  };
}

// Hidden from the players' sight (enemy.cloaked; rules/ai/system-players.js):
// { reveal, regen, near }. reveal "combat": seen once it fights; "attack": seen
// while it winds up, strikes or dashes; "never": always hidden. `near`: seen
// also within that many metres of a player. regen heals
// health per second while hidden (not past full, not on a constitution).
function cloak(spec, ctx) {
  const { reveal = "combat", regen = 0, near = 0 } = spec;
  const close = enemy => {
    if (near) for (const player of players(ctx)) if (!player.dead && flat(enemy.position, player.position) < near) return true;
    return false;
  };
  return {
    update: () => false,
    tick(dt, enemy) {
      const shown = reveal === "combat" ? enemy.state === "combat"
        : reveal === "attack" ? Boolean(enemy.meleeWinding || enemy.committedAttack?.() || enemy.committedMotion)
          : false;
      enemy.cloaked = !shown && !close(enemy);
      const vitals = enemy.vitals;
      if (enemy.cloaked && regen && enemy.alive && !enemy.constitution?.wounded && vitals.health < vitals.maxHealth)
        vitals.health = Math.min(vitals.maxHealth, vitals.health + regen * dt);
    },
  };
}

// A teleport: { when, near, minRange, range, cooldown, failCooldown, tries }.
// when "hurt": after a hit (health or shield went down); "near": a player
// closer than `near` metres. It lands on a standable point minRange-range
// metres away in a random direction; with none found it waits failCooldown.
function blink(spec, ctx) {
  const { when = "hurt", near = 0, minRange = 0, range, cooldown = 0, failCooldown = cooldown, tries = 8 } = spec;
  let remaining = 0, last = null;
  const triggered = (enemy) => {
    const pool = enemy.vitals.health + (enemy.shield?.health ?? 0), hurt = last !== null && pool < last - EPSILON;
    last = pool;
    if (when === "hurt") return hurt;
    for (const player of players(ctx)) if (!player.dead && flat(enemy.position, player.position) < near) return true;
    return false;
  };
  return {
    update: () => false,
    // Any state: a hit or a near player sets it off even before a fight.
    tick(dt, enemy) {
      remaining -= dt;
      if (!triggered(enemy) || remaining > EPSILON || enemy.committedMotion || enemy.frozen) return false;
      const world = enemy.movementWorld, { radius = .43, height } = enemy.bodyProfile, p = enemy.position;
      for (let i = 0; i < tries; i++) {
        const yaw = simulationRandom() * Math.PI * 2, d = minRange + simulationRandom() * (range - minRange);
        const x = p.x + Math.sin(yaw) * d, z = p.z + Math.cos(yaw) * d;
        if (!world.canStand(x, z, radius, height) || world.inMovementArea?.(x, z) === false) continue;
        const spot = world.findStandable(x, z, radius, undefined, height);
        enemy.navigator.stop();
        enemy.place(spot.x, spot.y, spot.z);
        remaining = cooldown;
        return true;
      }
      remaining = failCooldown;
      return false;
    },
  };
}

const FACTORIES = new Map([["signal", signal], ["pulse", pulse], ["lunge", lunge], ["cloak", cloak], ["blink", blink]]);

export function createEnemyAbilities(profile, alarm, ready, combat = null) {
  // Older pack/route profiles can override the built-in ability via special.
  const specs = profile.special === undefined ? profile.abilities
    : profile.special === "signal" ? [SIGNAL_ABILITY] : [];
  const ctx = { alarm, ready, combat };
  return (specs ?? []).map(spec => FACTORIES.get(spec.kind)?.(spec, ctx)).filter(Boolean);
}
