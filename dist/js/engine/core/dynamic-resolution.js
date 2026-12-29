// Adaptive state for the existing renderer pixel ratio; never changes saved resolution.
// trial: half the chosen linear resolution is the floor; 5% steps avoid large jumps.
const MIN_SCALE = 0.5, STEP = 0.05;
// trial: sustained overload for 0.8 s; recover only after 8 s of spare work time.
const DOWN_MS = 800, UP_MS = 8000;
// trial: settle allocations for 2 s; a failed recovery waits 30 s before retrying.
const SETTLE_MS = 2000, RETRY_MS = 30000;
// trial: 15% overload / 10% cadence slack / 25% CPU headroom form hysteresis.
const OVERLOAD = 1.15, CADENCE = 1.1, HEADROOM = 0.75;
// trial: omit stalls over 250 ms (loading, debugger, tab restoration).
const MAX_SAMPLE_MS = 250;
// trial: the target is 60 FPS even on a faster display (a 120 Hz screen at a
// steady 60 is not overload); a slower display keeps its own refresh.
const TARGET_MS = 1000 / 60;
export class DynamicResolution {
  constructor() {
    this.scale = 1;
    this.reset();
    this.wait = this.retry = 0;
  }
  reset() { this.slow = this.fast = 0; }
  configure(enabled, ceiling, cap) {
    if (this.enabled === enabled && this.ceiling === ceiling && this.cap === cap) return;
    this.enabled = enabled; this.ceiling = ceiling; this.cap = cap;
    this.scale = 1;
    this.wait = SETTLE_MS; this.retry = 0;
    this.reset();
  }
  sample(frameMs, workMs, budget, active) {
    if (!this.enabled || !active || !(frameMs > 0) || frameMs > MAX_SAMPLE_MS ||
        !(budget > 0) || !Number.isFinite(workMs)) {
      this.reset();
      this.wait = SETTLE_MS;
      return this.scale;
    }
    budget = Math.max(budget, TARGET_MS);
    this.retry = Math.max(0, this.retry - frameMs);
    if (this.wait > 0) { this.wait -= frameMs; return this.scale; }
    this.slow = frameMs > budget * OVERLOAD ? this.slow + frameMs : 0;
    this.fast = !this.retry && frameMs <= budget * CADENCE && workMs < budget * HEADROOM
      ? this.fast + frameMs : 0;
    if (this.slow >= DOWN_MS && this.scale > MIN_SCALE) {
      this.scale = Math.max(MIN_SCALE, this.scale - STEP);
      this.retry = RETRY_MS;
    } else if (this.fast >= UP_MS && this.scale < 1) {
      this.scale = Math.min(1, this.scale + STEP);
    } else return this.scale;
    this.reset();
    this.wait = SETTLE_MS;
    return this.scale;
  }
}
