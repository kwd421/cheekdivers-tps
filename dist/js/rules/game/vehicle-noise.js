// What the AI hears of the driven car (TraversalRuntime mixin, via
// vehicle-runtime.js): its engine while it runs (spec.engine m) and its horn
// while T is held (spec.horn.radius m), into the sound field like footsteps
// (rules/ai/system.js). Not what the player hears (vehicle-events.js).
const NOISE_EVERY = 0.5; // s between engine noises (as footsteps, ai/system.js)
const HORN_EVERY = 1; // s between horn noises while it is held

export const vehicleNoiseMethods = {
  vehicleNoise(v, dt) {
    const sounds = this.ai.sounds, at = { x: v.x, y: v.y, z: v.z };
    v.noiseClock = (v.noiseClock || 0) + dt;
    v.hornClock = Math.max(0, (v.hornClock || 0) - dt);
    if (v.engineOn && v.spec.engine && v.noiseClock >= NOISE_EVERY) {
      v.noiseClock = 0;
      sounds.emit(at, v.spec.engine, "vehicle", this.player);
    }
    if (v.horn && v.spec.horn && !v.hornClock) {
      v.hornClock = HORN_EVERY;
      sounds.emit(at, v.spec.horn.radius, "horn", this.player);
    }
  },
};
