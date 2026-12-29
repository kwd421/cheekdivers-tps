// Check from the live game's update. No timer, permission prompt, device
// selection or new context. Silence in the mix says nothing about the device.
const CHECK_MS = 250, STALL_MS = 1250, RETRY_MS = 3000;
const LOST_SECONDS = .01, RELIEF_MS = 3000;

export class OutputWatch {
  constructor() {
    this.started = false;
    this.next = this.retry = 0;
    this.clearClock();
  }
  clearClock() {
    this.render = this.output = -1;
    this.still = null;
    this.lost = null;
    this.reliefUntil = 0;
    this.congested = false;
  }
  check(audio, now = performance.now()) {
    if (now < this.next) return;
    const c = audio.context;
    if (now - this.next > STALL_MS) this.clearClock(); // inactive tab
    this.next = now + CHECK_MS;
    if (!c || audio.held || c.state === "closed") {
      this.clearClock();
      return;
    }
    if (c.state !== "running") {
      this.clearClock();
      // Initial autoplay permission still belongs to the input handler.
      if (!this.started || now < this.retry) return;
      this.retry = now + RETRY_MS;
      audio.resume();
      return;
    }
    this.started = true;
    // The counter is cumulative. Baseline it after a pause or background
    // gap. Neither Bluetooth latency nor a full pool implies an underrun.
    const lost = (c.playbackStats ?? c.playoutStats)?.underrunDuration;
    if (Number.isFinite(lost)) {
      if (this.lost !== null && lost - this.lost >= LOST_SECONDS) this.reliefUntil = now + RELIEF_MS;
      this.lost = lost;
    }
    this.congested = now < this.reliefUntil;
    const render = c.currentTime, output = c.getOutputTimestamp?.()?.contextTime;
    // A device can lose its clock while the render clock keeps advancing.
    // Zero only signals a stall after this device has reported real output.
    const stopped = render === this.render || (this.output > 0 && (output === this.output || output === 0));
    this.render = render;
    if (output > 0) this.output = output;
    if (!stopped || !audio.voices.voices.some(v => v.layers)) { this.still = null; return; }
    this.still ??= now;
    if (now - this.still < STALL_MS || now < this.retry) return;
    // resume() alone has no effect on a context that reports running.
    // Re-check the pause flag after suspend: a menu could have opened.
    this.clearClock();
    this.retry = now + RETRY_MS;
    c.suspend().then(() => {
      if (c === audio.context && !audio.held && c.state !== "closed") audio.resume();
    }).catch(() => {});
  }
}
