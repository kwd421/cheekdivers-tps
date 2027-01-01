// What each vehicle event (rules/game/vehicle-events.js) sounds like,
// played by view/audio/vehicle-sound.js, per sound set (a vehicle's
// spec.sounds, content/world/vehicles.js). In a set, events: one entry per
// event name:
//   sample   a recorded clip at gain, optional low-pass cutoff in Hz.
//            spatialOnly plays at the vehicle in a 3D mix.
//   synth    a sound made in code by VehicleSound (thud: a low thump with a
//            rattle, louder with the event's impact)
//   engine   true: its running loops start (after the starter); false: they
//            fade out. Only the vehicle that started them stops them.
//   horn     true / false: the held two-note horn on / off
// An event with no entry is silent. Its running loops:
//   engine   { idle, low, high, gain, cabinGain, startIdle }: the engine loops
//            (content/audio/sfx-sounds.js): idle, then the low- and
//            high-gear drones. cabinGain matches the level of the 3D mix
//            when riding. Delay in seconds: spec.startIdle ?? engine.startIdle.
//   music    { sample, gain }: a track looped while it runs (ridden); a
//            sample with no file (sfx-sounds.js) plays nothing
const LEVEL = 1.2; // the engine recording's level
const VOICE = 0.2; // 스피키's voice, near the boss's grunts (cue-sounds.js) (trial)
export const VEHICLE_SOUNDS = {
  bigwood: {
    events: {
      bend: { sample:"creak", gain:.145, cutoff:3400 },
      unfold: { sample:"branch", gain:.163 },
      palm: { sample:"bodyThud", gain:.12 },
      scoop: { sample:"giantRise", gain:.22 },
      latch: { sample:"doorSeat", gain:.19, cutoff:2100 },
      spring: { sample:"springBack", gain:.225 },
      land: { sample:"stepEarth", gain:.34 },
      ram: { synth:"thud" }, crash: { synth:"thud" },
      broken: { sample:"shelfCrash", gain:.32 },
      hornOn: { sample:"windup", gain:.19 },
    },
  },
  car: {
    events: {
      start: { sample: "carStart", gain: LEVEL * .8, engine: true },
      stop: { engine: false, horn: false },
      shut: { sample: "doorSeat", gain: .34, spatialOnly: true, cutoff: 4300 },
      gear: { sample: "carGear", gain: LEVEL * 0.3 },
      shift: { sample: "carShift", gain: LEVEL * 0.3 },
      crash: { synth: "thud" },
      ram: { synth: "thud" },
      // The blast that goes with it is the explosion's own sound (rules/combat/grenades.js).
      broken: { engine: false, horn: false },
      hornOn: { horn: true },
      hornOff: { horn: false },
    },
    engine: { idle: "carIdle", low: "carLow", high: "carHigh", scrub: "tyreScrub", dry: "tyreBed", wet: "tyreWash", gain: LEVEL, cabinGain: .87, startIdle: 3.0 },
  },
  // Her voice by event; no engine. start: on her back; gear: off from a
  // stop; T calls out (no held horn).
  speaki: {
    events: {
      start: { sample: "speakiOn", gain: VOICE, engine: true },
      stop: { sample: "speakiOff", gain: VOICE, engine: false },
      gear: { sample: "speakiGo", gain: VOICE },
      crash: { sample: "speakiCry", gain: VOICE },
      ram: { sample: "speakiBump", gain: VOICE },
      broken: { sample: "speakiDown", gain: VOICE, engine: false },
      hornOn: { sample: "speakiCall", gain: VOICE },
    },
    music: { sample: "speakiRide", gain: 0.3 }, // no track yet (trial gain)
  },
};
