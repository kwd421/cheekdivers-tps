import { random as simulationRandom } from "../simulation/context.js";
// Pinned Shoot action signals, separate from the equipped weapon's acceptance.
// Preparation/rest and their overlap are REEDLINE's missing-graph adaptation.
const sample = range => range[0] + simulationRandom() * (range[1] - range[0]);
const validRange = range => Array.isArray(range) && range.length === 2 &&
  range.every(value => Number.isFinite(value) && value > 0) && range[1] >= range[0];

export class AiFireWindow {
  constructor(profile) {
    this.delay = profile.shootDelay;
    this.durationRange = [...profile.shootTimeRange];
    this.intervalRange = [...profile.shootTimeSpaceRange];
    this.semiInterval = 0.35; // Exposed original Shoot action's semi edge period.
    this.clear();
  }
  // Every ranged enemy. A profile without its own row takes the
  // CharacterRandomPreset defaults: shootDelay 0.2, shootTimeRange 0.4-1.5,
  // shootTimeSpaceRange 2-3 (duckovsrc).
  static forEnemy(enemy, melee) {
    if (melee) return null;
    const p = enemy.profile, timing = {
      shootDelay: p.shootDelay ?? 0.2,
      shootTimeRange: p.shootTimeRange ?? [0.4, 1.5],
      shootTimeSpaceRange: p.shootTimeSpaceRange ?? [2, 3],
    };
    if (!(Number.isFinite(timing.shootDelay) && timing.shootDelay > 0 &&
        validRange(timing.shootTimeRange) && validRange(timing.shootTimeSpaceRange)))
      throw new Error(`Invalid shoot window for ${enemy.route.role}`);
    return new AiFireWindow(timing);
  }
  clear() {
    this.phase = "aim";
    this.aimElapsed = 0;
    this.windowDuration = this.windowElapsed = 0;
    this.intervalDuration = this.intervalRemaining = 0;
    this.semiElapsed = this.shots = 0;
    this.trigger ??= { held: false, edge: false };
    this.releaseTrigger();
  }
  get windowRemaining() {
    return this.phase === "fire"
      ? Math.max(0, this.windowDuration - this.windowElapsed) : 0;
  }
  releaseTrigger() {
    // Only this frame's request is consumed. Stop/pause cannot queue a shot.
    this.trigger.held = this.trigger.edge = false;
  }
  finish() {
    if (this.phase !== "fire") return;
    const fired = this.shots > 0;
    this.phase = "interval";
    this.intervalDuration = sample(this.intervalRange);
    this.intervalRemaining = this.intervalDuration;
    this.windowElapsed = this.aimElapsed = this.semiElapsed = 0;
    this.releaseTrigger();
    if (fired) this.onActionEnd?.();
  }
  interrupt() {
    this.finish(); // One interval sample, even when several gates reject a frame.
    this.aimElapsed = 0;
    this.releaseTrigger();
  }
  advance(dt) {
    this.releaseTrigger();
    if (this.phase === "fire") {
      this.windowElapsed += dt;
      this.semiElapsed += dt;
      // Shoot.OnUpdate increments first, emits at most one edge, then resets
      // to zero. No carried remainder or long-frame catch-up loop is sourced.
      if (this.semiElapsed >= this.semiInterval) {
        this.trigger.edge = true;
        this.semiElapsed = 0;
      }
      // Completion follows this update's edge/hold request, including the
      // terminal frame. EnemyFire calls completeUpdate after its safety gates.
      return 0;
    }
    if (this.phase === "interval") {
      this.intervalRemaining = Math.max(0, this.intervalRemaining - dt);
      // Only the portion of this frame inside the interval's final aim window.
      const aimDt = Math.max(0, Math.min(dt, this.delay - this.intervalRemaining));
      if (this.intervalRemaining === 0) this.phase = "aim";
      return aimDt;
    }
    return dt;
  }
  request(aimDt) {
    if (this.phase !== "fire") {
      this.aimElapsed = Math.min(this.delay, this.aimElapsed + aimDt);
      if (this.phase === "interval" || this.aimElapsed < this.delay)
        return null;
      this.phase = "fire";
      this.windowDuration = sample(this.durationRange);
      this.windowElapsed = this.aimElapsed = this.shots = 0;
      // Shoot.OnExecute holds and emits an immediate edge while leaving the
      // timer at .35. The very first OnUpdate therefore emits another edge.
      this.semiElapsed = this.semiInterval;
      this.trigger.edge = true;
    }
    this.trigger.held = true;
    return this.trigger;
  }
  completeUpdate() {
    if (this.phase === "fire" && this.windowElapsed >= this.windowDuration)
      this.finish();
    this.trigger.edge = false;
  }
  noteShot() {
    if (this.phase === "fire") this.shots++;
  }
}
