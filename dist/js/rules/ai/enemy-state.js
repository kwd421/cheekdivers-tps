// Enemy methods: memory, damage taken, inert targets (the training dummy),
// diagnostics traces and state transitions.
import { dpsView } from "../simulation/view-events.js";
import { decisionInterval } from "../simulation/decision-interval.js";

export const enemyStateMethods = {
  expireThreatMemory() {
    // A body's search ends on its own clock (decision.js searchAround), and
    // so does going to a heard sound and searching there: it ends on arrival
    // (then the search's own SEARCH_SECONDS) or on meeting the player, not
    // on forgetting (user 2026-11-05). A bounded patrol also completes its
    // investigation and search after an expired pursuit.
    const ownClock = (this.state === "investigate" || this.state === "search") && !this.afterFight;
    if (!this.presetEnemy || this.corpseSearch || ownClock || (Number.isFinite(this.threat.lastEvidenceAt) &&
        this.clock < this.threat.lastEvidenceAt + this.profile.forgetTime)) return false;
    const memoryState = this.state === "combat" || this.state === "alert" ||
      this.state === "suspicious" || this.state === "investigate" || this.state === "search";
    if (!memoryState && !this.lastSeen && !this.lastSeenHead && !this.combatSound &&
        !this.suspiciousPoint && !this.threat.point && !this.threat.combatPoint &&
        !this.combatSearchCenter && !this.canSee &&
        !this.attackIntent && !this.firingStance && !this.turningToTarget &&
        !this.combatAdvance?.blocksFire) return false;
    const clue = this.route.area && this.state === "combat" && !this.canSee ? this.lastSeen : null;
    // Expiry is scalar-only. No new sight/routing queries or forgotten-event
    // rereads: sound ID and seenCasualties dedup remain untouched.
    this.lastSeen = this.lastSeenHead = this.combatSound = this.suspiciousPoint = null;
    this.lastSeenTime = -100;
    this.canSee = false;
    this.exposure = 0;
    this.visualSamples.head = this.visualSamples.torso = null;
    this.threat.clearMemory();
    this.hitFocus = null;
    this.hitFocusUntil = this.hitConfirmedUntil = 0;
    this.attackIntent = null;
    this.firingStance = this.turningToTarget = this.meleeWinding = false;
    this.combatSearching = this.advancedThisFrame = false;
    this.combatSearchCenter = this.crowdYield = null;
    this.searchTime = this.searchIndex = this.approachRetryAt = 0;
    this.combatAdvance?.clear();
    this.navigator.stop();
    this.navigator.failed = false;
    this.waitingDoor = null;
    this.doorWait = 0;
    if (clue) {
      this.suspiciousPoint = { ...clue };
      this.transition("investigate", "combat-memory-ended");
    } else if (memoryState) this.transition("return", "evidence-forgotten");
    this.thinkDelay = 0;
    return true;
  },
  takeDamage(raw, head = false, penetration = null, armorless = false, flatArmor) {
    const immortal = this.profile.immortal || (this.profile.inert && this.profile.wakeOnHit);
    const damage = this.vitals.hurt(raw, head, penetration, armorless, false, immortal, flatArmor);
    if (this.constitution && damage > 0 && !(this.vitals.health > 0))
      this.constitution.healthOut(this.vitals, this.vitals.overkill);
    if (this.profile.inert && this.profile.wakeOnHit) {
      this.profile.inert = false;
      this.wokenByHit = true;
    }
    this.sinceHurt = 0;
    // An immortal target reports full damage even at its 1 HP floor.
    if (this.profile.immortal && this.dps) {
      this.dps.total += damage;
      this.dps.idle = 0;
    }
    return damage;
  },
  // Inert targets have no AI: they only refill after regenDelay unhurt.
  updateInert(dt) {
    this.sinceHurt = (this.sinceHurt ?? Infinity) + dt;
    // DPS: damage since the first hit of a run of hits over the time since
    // then (at least 1 s), showing the run's peak (a new high shows at once,
    // a fall does not); dpsReset s without a hit ends the run, back to 0.
    const dps = this.dps;
    if (dps) {
      dps.idle += dt;
      if (dps.idle >= this.profile.dpsReset) dps.total = dps.time = dps.peak = 0;
      else {
        dps.time += dt;
        dps.peak = Math.max(dps.peak, dps.total / Math.max(1, dps.time));
      }
      dpsView(this);
    }
    if (this.sinceHurt >= (this.profile.regenDelay ?? Infinity))
      this.vitals.health = Math.min(this.vitals.maxHealth, this.vitals.health + (this.profile.regenPerSecond || 0) * dt);
  },
  trace(event, detail = {}) {
    this.onTrace?.({ event, id: this.id, time: this.clock, ...detail });
    if (!this.diagnostics) return;
    console.info(
      "[REEDLINE AI] " +
        JSON.stringify({
          event,
          id: this.id,
          time: Number(this.clock.toFixed(2)),
          position: {
            x: Number(this.position.x.toFixed(2)),
            z: Number(this.position.z.toFixed(2)),
          },
          ...detail,
        }),
    );
  },
  transition(state, reason = "decision") {
    if (this.state === state) return;
    this.trace("state", {
      from: this.state,
      to: state,
      reason,
      lastSeen: this.lastSeen,
    });
    this.state = state;
    if (state === "investigate") this.afterFight = !this.route.area && reason === "combat-memory-ended";
    this.tracing = false;
    if (state === "return" || state === "patrol") {
      this.answeredAlarm = false;
      this.alarmPlayer = null;
    }
    this.corpseSearch = null;
    this.combatSearching = false;
    this.combatSearchCenter = null;
    this.crowdYield = null;
    this.attackIntent = null;
    this.combatAdvance?.clear();
    if (this.decisionPolicy === "scheduled")
      this.thinkDelay = Math.min(this.thinkDelay, decisionInterval(this));
    this.stateTime = 0;
    this.approachRetryAt = 0;
    this.navigator.stop();
    if (state === "combat" && this.profile.trace?.lastKnown) {
      this.navigator.cooldown = 0;
      this.navigator.failed = false;
    }
    this.turningToTarget = false;
    this.firingStance = false;
    if (state === "return") {
      const passing = this.route.once && this.profile.trace?.lastKnown;
      if (passing) this.routeFinished = false;
      // Rejoin the nearest authored patrol point instead of crossing the whole
      // camp to the waypoint that happened to be next before the chase.
      const p = this.position;
      this.patrolIndex = passing ? this.route.points.length - 1 : this.route.points.reduce(
        (best, point, index, points) =>
          Math.hypot(point.x - p.x, point.z - p.z) <
          Math.hypot(points[best].x - p.x, points[best].z - p.z)
            ? index
            : best,
        0,
      );
      this.navigator.failed = false;
      this.nextReturnReport = this.clock;
    }
    if (state === "search") {
      this.searchIndex = 0;
      this.searchTime = 0;
    }
  },
};
