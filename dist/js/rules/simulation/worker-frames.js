// One transaction is one display frame, just like the main-thread runner.
// Physics owns its internal fixed steps; repeating the entire traversal at
// 240 Hz also repeats HUD drawing, cues and immediate reaction poses.
export class WorkerFrames {
  constructor(sim) { this.sim = sim; }
  advance(dt, input, commands = [], beforeStep) {
    this.sim.step(dt, Array.isArray(input) ? input : [input], commands, beforeStep);
    return 1;
  }
}
