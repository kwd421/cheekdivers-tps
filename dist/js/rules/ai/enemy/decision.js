import { random as simulationRandom } from "../../simulation/context.js";
import { runBehavior } from "../../../engine/behavior.js";
import { rangedReach } from "../tactics.js";
import { withinMeleeReach, meleeTargetPosition } from "../../simulation/enemy-melee.js";
import { BOX_LIFT, CORPSE, SEARCH_SECONDS, TRACE } from "./perception.js";
import { SHOT_HEIGHT } from "../../combat/ballistics.js";

// Duckov NodeCanvas TraceTarget (duckovsrc 31af938, traceTargetTransform):
// overTime 8 s, re-path every 0.15 s toward the target's live position.

// Behaviour leaves. Each takes the decision context { enemy, sight, p } and
// returns true when it handled the tick (an action) or the check passed (a
// condition). "Do and continue" steps inside a sequence return true.
const VISION_FREE = { vision: false };
function attack(enemy, type, target, role) {
  const record = enemy.attackSample ||= { target: {} }, point = record.target;
  for (const key in point) if (!Object.hasOwn(target, key)) delete point[key];
  Object.assign(point, target);
  record.type = type;
  if (role !== undefined) record.role = role; else delete record.role;
  enemy.attackIntent = record;
  return true;
}
function attackPoint(enemy, x, y, z) {
  const point = enemy.attackPoint ||= {};
  point.x = x; point.y = y; point.z = z;
  return point;
}

const LEAVES = {
  inState: ({ enemy }, ...states) => states.includes(enemy.state),
  hasTarget: ({ enemy }) => Boolean(enemy.combatTarget),

  patrol({ enemy: e, p }) {
    if (e.routeFinished) return true;
    if (e.pause > 0) return true;
    if (e.navigator.failed) {
      if (!e.route.once) e.patrolIndex = (e.patrolIndex + 1) % e.route.points.length;
      e.navigator.failed = false;
      e.pause = 0.6;
      return true;
    }
    if (e.navigator.arrived) {
      const goal = e.route.points[e.patrolIndex];
      // A large body can arrive beside a mate more than 1.1 m from the point.
      if (e.navigator.arrivedBeside || Math.hypot(goal.x - p.x, goal.z - p.z) < 1.1) {
        e.navigator.arrivedBeside = false;
        if (e.route.once && e.patrolIndex === e.route.points.length - 1) e.routeFinished = true;
        else e.patrolIndex = (e.patrolIndex + 1) % e.route.points.length;
        // A travelling squad follows bends without halting as a group.
        if (e.profile.trace?.lastKnown && !e.route.area && e.route.points.length > 1) e.thinkDelay = 0;
        else e.pause = 1.1;
        e.transition("patrol");
      } else if (e.route.once) e.navigator.setCrossingGoal(p, goal);
      else e.navigator.setGoal(p, goal);
    }
    return true;
  },
  // Resume old saves without reviving the removed cover-planning state.
  resumeInvestigation({ enemy: e }) {
    const point = e.suspiciousPoint || e.lastSeen || e.threat.point;
    if (point) e.suspiciousPoint = { ...point };
    e.transition(point ? "investigate" : "return", "resume-investigation");
    return true;
  },
  holdStill({ enemy: e }) {
    e.navigator.stop();
    return true;
  },
  investigate({ enemy: e, p }) {
    // Look before routing. A running engine's sound starts inside its hull,
    // where a failed walking goal would otherwise discard the turn itself.
    if (e.lookAtSound && e.profile.trace?.lastKnown) return true;
    const clue = e.suspiciousPoint || e.lastSeen;
    if (!clue) {
      e.transition("return");
      return true;
    }
    const goal = e.navigator.limitGoal(p, clue);
    if (Math.hypot(goal.x - p.x, goal.z - p.z) < 1.6 || e.navigator.failed) {
      e.transition("search");
      return true;
    }
    const routeGoal = e.navigator.goal;
    const clueMoved = routeGoal && Math.hypot(goal.x - routeGoal.x, goal.z - routeGoal.z) > 2.5;
    if (e.navigator.arrived || clueMoved) {
      if (e.navigator.setGoal(p, goal) && clueMoved) e.stateTime = 0;
    }
    if (e.stateTime > 17) e.transition("search");
    return true;
  },
  searchAround({ enemy: e, p }) {
    // A body's search: round it for CORPSE.seconds, then back to the route.
    if (e.corpseSearch) {
      if (e.clock >= e.corpseSearch.until) {
        e.transition("return", "corpse-done");
      } else if (e.navigator.arrived || e.navigator.failed || !e.navigator.goal) {
        e.navigator.failed = false;
        walkSearchRing(e, p, e.corpseSearch, CORPSE_RINGS);
      }
      return true;
    }
    if (e.searchTime > SEARCH_SECONDS) {
      e.transition("return");
      return true;
    }
    if (e.navigator.arrived || e.navigator.failed) {
      e.navigator.failed = false;
      walkSearchRing(e, p, e.suspiciousPoint || e.lastSeen || p);
    }
    return true;
  },

  // Combat: reset the per-tick stance flags, then the first option that applies.
  resetCombatStance({ enemy: e }) {
    e.tracingLive = false;
    e.turningToTarget = false;
    e.firingStance = false;
    return true;
  },
  // Attack clocks live in EnemyFire. Retain their stationary action until it
  // completes or that owner cancels it, even if the target crosses us.
  holdCommittedAttack({ enemy: e, p }) {
    const action = e.committedAttack?.();
    if (!action) return false;
    e.navigator.stop();
    e.firingStance = true;
    const target = e.combatTarget;
    // A shooter faces its target at once (no turning stage; user 2026-11-04).
    if (action === "ranged") e.yaw = Math.atan2(target.x - p.x, target.z - p.z);
    if (e.canSee) attack(e, action, target, e.route.role);
    else e.attackIntent = null;
    return true;
  },
  yieldToCrowd({ enemy: e }) {
    if (!e.crowdYield) return false;
    e.combatAdvance?.cancelMove("crowd-yield");
    e.attackIntent = null;
    return true;
  },
  retainAdvanceMove: ({ enemy: e }) => Boolean(e.combatAdvance?.retainMove()),
  // A step that was due after the last burst is dropped once sight is lost:
  // the chase replaces it, and on regaining sight the enemy shoots first
  // (otherwise a player walking away was followed, never fired at).
  dropDueStepOnLostContact({ enemy: e }) {
    if (!e.canSee && e.combatAdvance?.phase === "pending") e.combatAdvance.clear();
    return true;
  },
  // Lost contact: roll the trace-target chance once per confirmed sighting.
  // A failed roll skips the live trace; the enemy still walks to the last
  // confirmed point and searches around it until memory expires (standing
  // still there read as forgetting the fight).
  rollTraceOnce({ enemy: e }) {
    if (!e.canSee && e.traceTargetChance < 1 && e.traceRollFor !== e.lastSeenTime) {
      e.traceRollFor = e.lastSeenTime;
      e.traceRoll = simulationRandom() < e.traceTargetChance;
      e.trace("trace-roll", { chance: e.traceTargetChance, trace: e.traceRoll });
    }
    return true;
  },
  noteFailedApproach(ctx) {
    const e = ctx.enemy;
    ctx.failed = e.navigator.failed;
    if (ctx.failed) {
      e.navigator.failed = false;
      e.navigator.stop();
      e.approachRetryAt = e.clock + 1;
    }
    return true;
  },
  // After a won trace roll a lost player closer than TRACE.reach is followed
  // where it actually is, not the last sighting, for 8 s after it (closer
  // than TRACE.force perception.js keeps it the target anyway): each decision (0.16 s; Duckov 0.15 s)
  // re-paths once the player has moved >1.1 m from the goal. Firing still
  // needs sight; seeing the player again resumes the fight.
  // A trace that ends unseen (its time or the player past TRACE.reach)
  // searches where it stopped, with fresh memory (user 2026-11-05); while it
  // runs it keeps the memory alive.
  traceLivePlayer({ enemy: e, p }) {
    const to = e.tracePlayer?.position;
    if (e.canSee || !to || !e.traceRoll || !e.allowsLiveTrace(to) || e.clock - e.lastSeenTime > TRACE.overTime ||
        Math.hypot(to.x - p.x, to.z - p.z) >= (e.profile.trace ?? TRACE).reach) {
      if (e.tracing && !e.canSee && !e.route.area)
        e.noticeThreat({ x: p.x, y: p.y + SHOT_HEIGHT, z: p.z, rootY: p.y }, "traced", false);
      e.tracing = false;
      return false;
    }
    e.tracing = true;
    e.threat.noteEvidence();
    e.tracingLive = true; // faces where it walks (enemy.js)
    e.attackIntent = null;
    e.combatSearching = false;
    if (e.clock >= (e.approachRetryAt || 0)) e.navigator.setGoal(p, e.tracePlayer.position);
    return true;
  },
  clearMovedSearch({ enemy: e }) {
    const target = e.combatTarget;
    if (e.combatSearching && e.combatSearchCenter &&
        Math.hypot(target.x - e.combatSearchCenter.x, target.z - e.combatSearchCenter.z) > 2.5) {
      e.combatSearching = false;
      e.combatSearchCenter = null;
      e.navigator.stop();
      e.approachRetryAt = 0;
    }
    return true;
  },
  // Searching: a box inside the search rings is gone for with BOX_LIFT.chance,
  // rolled once per wearing; perception.js lifts it on reaching it.
  liftBox({ enemy: e, p }) {
    const player = e.tracePlayer, box = player?.box;
    const center = e.combatSearching ? e.combatSearchCenter
      : e.state === "search" && !e.corpseSearch ? e.suspiciousPoint || e.lastSeen : null;
    if (!box?.worn || !center || e.canSee) return false;
    const at = player.position;
    if (e.boxRoll !== box.id) {
      if (Math.hypot(at.x - center.x, at.z - center.z) > SEARCH_RINGS.at(-1)) return false;
      e.boxRoll = box.id;
      e.boxLifting = simulationRandom() < BOX_LIFT.chance ? box.id : null;
    }
    if (e.boxLifting !== box.id) return false;
    e.attackIntent = null;
    e.threat.noteEvidence(); // going for the box keeps the search alive
    const goal = e.navigator.goal;
    if (!goal || Math.hypot(goal.x - at.x, goal.z - at.z) > 0.8) e.navigator.setGoal(p, at);
    return true;
  },
  // Search locally around the stored clue while remaining in combat. No unseen
  // player position or predicted motion enters these goals.
  searchLostTarget({ enemy: e, p, failed }) {
    if (e.canSee) return false;
    const target = e.combatTarget, goal = e.navigator.limitGoal(p, target);
    if (!(Math.hypot(goal.x - p.x, goal.z - p.z) < 1.6 || failed || e.combatSearching)) return false;
    e.attackIntent = null;
    if (!e.combatSearching) {
      e.combatSearching = true;
      e.combatSearchCenter = { ...target };
      e.searchIndex = 0;
      e.navigator.stop();
    }
    if (e.navigator.arrived && e.clock >= (e.approachRetryAt || 0) &&
        !walkSearchRing(e, p, e.combatSearchCenter))
      e.approachRetryAt = e.clock + 1;
    return true;
  },
  // A confirmed field target (profile.rangeOnlyAfterContact) is known where it
  // is: the unit walks to its attack's range (enemy-range-attack.js pursue).
  confirmedContact: ({ enemy: e }) => Boolean(e.profile.rangeOnlyAfterContact && e.rangeAttack?.confirmed(e.combatPlayer)),
  pursueContact({ enemy: e }) {
    e.attackIntent = null;
    e.rangeAttack.pursue(e.combatPlayer);
    return true;
  },
  meleeInReach({ enemy: e, p }) {
    const target = e.combatTarget;
    if (!meleeOnly(e) || !e.canSee || !withinMeleeReach(p,
      meleeTargetPosition(p, attackPoint(e, target.x, target.rootY, target.z), target.body))) return false;
    e.navigator.stop();
    return attack(e, "melee", target);
  },
  shootWhenClear({ enemy: e, sight, p }) {
    // Aims the moment the visible target is within reach.
    const target = e.combatTarget;
    const clearShot = !meleeOnly(e) && e.canSee &&
      Math.hypot(target.x - p.x, target.z - p.z) <= rangedReach(e) &&
      (e.fireLine ? e.fireLine() : sight.clear(attackPoint(e, p.x, p.y + 1.05, p.z), target, VISION_FREE));
    if (!clearShot) return false;
    if (e.combatAdvance?.tryStart(target)) return true;
    e.navigator.stop();
    // Faces the target at once and aims (no turning stage; user 2026-11-04).
    e.yaw = Math.atan2(target.x - p.x, target.z - p.z);
    return attack(e, "ranged", target, e.route.role);
  },
  // Calling the alarm (perception.js raiseAlarm): it faces the target and
  // neither fires, steps nor chases until the call is over.
  shoutFirst({ enemy: e, p }) {
    if (!(e.clock < e.shoutingUntil)) return false;
    e.navigator.stop();
    e.attackIntent = null;
    const t = e.combatTarget;
    if (t) e.yaw = Math.atan2(t.x - p.x, t.z - p.z);
    return true;
  },
  // One goal: approach the last confirmed point. The ordinary route solver goes
  // around solid obstacles; stop as soon as range and firing lane work.
  approachLastSeen({ enemy: e, p }) {
    e.attackIntent = null;
    if (e.clock < (e.approachRetryAt || 0)) return true;
    if ((e.route.once || e.profile.trace?.lastKnown) && !e.canSee) e.navigator.setCrossingGoal(p, e.combatTarget);
    else e.navigator.setGoal(p, e.combatTarget);
    return true;
  },
};

const meleeOnly = (e) => e.profile.tactic === "charge" || e.weaponDry;

// The next point on the search ring around a clue (alternating 2.5/4.5 m,
// golden-angle steps). False when no walkable point was found.
// Search rings (m), taken in turn; a body's reach out to CORPSE.radius.
const SEARCH_RINGS = [2.5, 4.5], CORPSE_RINGS = [CORPSE.radius * 0.35, CORPSE.radius * 0.7, CORPSE.radius];
function walkSearchRing(e, p, center, rings = SEARCH_RINGS) {
  const angle = e.searchIndex * 2.399 + e.flankSide, radius = rings[e.searchIndex % rings.length];
  center = e.navigator.limitGoal(p, center);
  const goal = e.navigator.navigation.destination(center.x + Math.sin(angle) * radius, center.z + Math.cos(angle) * radius);
  e.searchIndex++;
  if (goal) e.navigator.setGoal(p, goal, true);
  return Boolean(goal);
}

// Behaviour trees by name; an archetype picks one with profile.behavior.
export const BEHAVIORS = {
  default: { sel: [
    { seq: [{ leaf: "inState", args: ["patrol", "return"] }, { leaf: "patrol" }] },
    { seq: [{ leaf: "inState", args: ["alert"] }, { leaf: "resumeInvestigation" }] },
    { seq: [{ leaf: "inState", args: ["suspicious"] }, { leaf: "holdStill" }] },
    { seq: [{ leaf: "inState", args: ["investigate"] }, { leaf: "investigate" }] },
    { seq: [{ leaf: "inState", args: ["search"] }, { sel: [{ leaf: "liftBox" }, { leaf: "searchAround" }] }] },
    { seq: [{ leaf: "inState", args: ["combat"] }, { leaf: "confirmedContact" }, { leaf: "resetCombatStance" }, { sel: [
      { leaf: "shoutFirst" }, { leaf: "pursueContact" },
    ] }] },
    { seq: [{ leaf: "inState", args: ["combat"] }, { leaf: "hasTarget" }, { leaf: "resetCombatStance" }, { sel: [
      { leaf: "shoutFirst" },
      { leaf: "holdCommittedAttack" },
      { leaf: "yieldToCrowd" },
      { leaf: "retainAdvanceMove" },
      { seq: [{ leaf: "dropDueStepOnLostContact" }, { leaf: "rollTraceOnce" }, { leaf: "noteFailedApproach" }, { sel: [
        { leaf: "traceLivePlayer" },
        { seq: [{ leaf: "clearMovedSearch" }, { sel: [
          { leaf: "liftBox" },
          { leaf: "searchLostTarget" },
          { leaf: "meleeInReach" },
          { leaf: "shootWhenClear" },
          { leaf: "approachLastSeen" },
        ] }] },
      ] }] },
    ] }] },
  ] },
};

// Enemy methods. Decision: on each think tick, run the archetype's behaviour
// tree to pick the next goal for the current state.
export const decisionMethods = {
  decide(sight) {
    runBehavior(BEHAVIORS[this.profile.behavior || "default"], { enemy: this, sight, p: this.position }, LEAVES);
  },
};
