// Simulation clock for the main loop. Normally dt follows real time (capped
// at 40 ms). In manual mode (dev API / tests) the game only advances by
// queued fixed steps, one per animation frame, so a run is repeatable; with
// nothing queued it still draws, with dt = 0. slow(scale, seconds): slow
// motion, the world's dt times scale for seconds of the loop's own time (a
// presentation's call, e.g. a just-dodge effect; the latest
// wins). Input is read every frame as before; only the step is shorter.
// time: the simulated seconds so far (the sum of the dts given out), for
// presentation that eases with the world (view/actors/weapon-hold-poses.js).
export const simClock = {
  manual: false,
  pending: 0,
  step: 1 / 60,
  scale: 1,
  slowLeft: 0,
  time: 0,
  slow(scale, seconds) {
    this.scale = scale;
    this.slowLeft = seconds;
  },
  dt(realSeconds) {
    let dt = this.manual ? 0 : Math.min(0.04, realSeconds);
    if (this.manual && this.pending > 0) {
      this.pending--;
      dt = this.step;
    }
    if (this.slowLeft > 0) { this.slowLeft -= dt; dt *= this.scale; }
    this.time += dt;
    return dt;
  },
};
