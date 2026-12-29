import { settleNumbers } from "../../engine/lib/object-shape.js";
import { groundDistance } from "../../engine/areas.js";
// Threat evidence is deliberately separate from confirmed visual contact.
// Timings are REEDLINE tuning, not claims about Duckov's internal values.
const severity = {
  gunshot: 2,
  alarm: 2,
  impact: 3,
  allyHit: 3,
  casualty: 3,
  nearMiss: 4,
  hit: 5,
  friendlyHit: 5,
  contact: 6,
  shared: 6,
  reported: 6,
  forced: 6,
  traced: 6,
  lostSight: 2,
};
const combatDuration = { contact: 9, shared: 9, reported: 9, forced: 9, traced: 9, hit: 18, allyHit: 18, casualty: 24 };
export class ThreatResponse {
  constructor(owner) {
    this.owner = owner;
    this.point = null;
    this.until = 0;
    this.defensiveUntil = 0;
    this.combatUntil = 0;
    this.combatPoint = null;
    this.combatNotedAt = -100;
    this.combatStartedAt = -100;
    this.combatKind = null;
    this.cautiousUntil = 0;
    this.reactionUntil = 0;
    this.nextReaction = 0;
    this.notedAt = -100;
    this.lastEvidenceAt = null;
    this.kind = null;
    this.revision = 0;
    settleNumbers(this, ["until", "defensiveUntil", "combatUntil", "combatNotedAt", "combatStartedAt", "cautiousUntil", "reactionUntil", "nextReaction", "notedAt"]);
  }
  get active() {
    return !!this.point && this.owner.clock < this.until;
  }
  get defensive() {
    return this.owner.clock < this.defensiveUntil;
  }
  get combatCertain() {
    return !!this.combatPoint && this.owner.clock < this.combatUntil;
  }
  // A common pursuit duration on each member's own clock. This never
  // creates a target, changes the bearing or counts as a fresh sighting.
  holdReport(seconds) {
    if (!this.combatCertain || this.owner.canSee) return;
    this.combatUntil = Math.max(this.combatUntil, this.owner.clock + seconds);
    this.until = Math.max(this.until, this.combatUntil);
  }
  get cautious() {
    return !!this.point && this.owner.clock < this.cautiousUntil;
  }
  get reacting() {
    return this.owner.clock < this.reactionUntil;
  }
  noteEvidence() {
    if (!this.owner.presetEnemy) return;
    const now = this.owner.clock, deadline = now + this.owner.profile.forgetTime;
    // Fresh physical vision or an accepted event renews existing memory, but
    // never turns a sound/pre-awareness glimpse into confirmed hostility.
    if (this.active) this.until = deadline;
    if (this.defensive) this.defensiveUntil = deadline;
    if (this.combatCertain) this.combatUntil = deadline;
    if (this.cautious) this.cautiousUntil = deadline;
    this.lastEvidenceAt = now;
  }
  clearMemory() {
    this.point = this.combatPoint = null;
    this.kind = this.combatKind = null;
    this.until = this.defensiveUntil = this.combatUntil = this.cautiousUntil = 0;
    this.reactionUntil = 0;
    this.notedAt = this.combatNotedAt = this.combatStartedAt = -100;
  }
  notice(point, kind, react = true) {
    if (!point || ![point.x, point.y, point.z].every(Number.isFinite))
      return false;
    const low = this.owner.presetEnemy;
    // Losing an observation is a state change, never fresh evidence. In the
    // low preset it cannot manufacture another pursuit/search grace period.
    if (low && kind === "lostSight") return false;
    const now = this.owner.clock,
      fresh = !this.active;
    this.noteEvidence();
    const rank = severity[kind] || 1;
    // Damage/witnessed casualties establish hostility without granting sight.
    // Unknown sounds, near misses and known friendly fire remain danger clues.
    const { profile } = this.owner, lastKnown = profile.trace?.lastKnown;
    const confirmsCombat = !profile.requireVisualContact || kind === "contact" || kind === "reported" ||
      (lastKnown && kind === "hit");
    // A distant report gets time to reach the recorded ground. Some heavy
    // units advance in combat more slowly than they patrol.
    let travel = 0;
    if (lastKnown && (kind === "hit" || kind === "reported")) {
      const speed = Math.min(profile.patrol, profile.combatSpeed ?? profile.chase ?? profile.patrol);
      if (speed > 0) travel = groundDistance(this.owner.position, point) / speed;
    }
    if (confirmsCombat && combatDuration[kind]) {
      const newCombat = !this.combatCertain;
      if (newCombat) this.combatStartedAt = now;
      const deadline = now + (low ? profile.forgetTime : Math.max(combatDuration[kind], travel));
      this.combatUntil = lastKnown && kind === "contact" ? deadline : Math.max(this.combatUntil, deadline);
      // Sight is cached between observations. Keep fresh incoming-hit evidence;
      // combatTarget still gives confirmed vision priority while sight holds.
      if (newCombat || kind === "contact" || kind === "hit" ||
          (!this.owner.canSee && rank >= (severity[this.combatKind] || 1))) {
        this.combatPoint = { x: point.x, y: point.y, z: point.z };
        this.combatNotedAt = now;
        this.combatKind = kind;
      }
    }
    // A new actual impact replaces an old visual bearing after sight is lost.
    // It remains directional evidence, never renewed visual confirmation.
    const hitAfterLostContact = kind === "hit" &&
      this.kind === "contact" && !this.owner.canSee;
    if (fresh || hitAfterLostContact || rank >= (severity[this.kind] || 1) ||
        (!this.defensive && now - this.notedAt > 3)) {
      const shifted =
        !this.point ||
        Math.hypot(this.point.x - point.x, this.point.z - point.z) > 1.5;
      this.point = { x: point.x, y: point.y, z: point.z };
      this.kind = kind;
      this.notedAt = now;
      if (fresh || shifted) this.revision++;
    }
    const duration = low ? this.owner.profile.forgetTime : kind === "casualty" ? 24
      : kind === "contact" || kind === "lostSight" ? 9 : 18;
    this.until = lastKnown && kind === "contact" ? now + duration : Math.max(this.until, now + duration, now + travel);
    // A newer sound bearing must not erase an ongoing response to being hit,
    // a nearby impact or confirmed contact. Sound memory can still update.
    if (rank >= 3 || kind === "lostSight")
      this.defensiveUntil = Math.max(this.defensiveUntil, now + duration);
    this.cautiousUntil = this.until + (low ? 0 : 12);
    if (react && now >= this.nextReaction && (fresh || rank >= 3)) {
      this.reactionUntil = now + (this.owner.profile.named ? 0.14 : 0.23);
      this.nextReaction = now + 1.2;
    }
    return fresh;
  }
}
