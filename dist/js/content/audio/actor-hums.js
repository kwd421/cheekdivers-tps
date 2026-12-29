// The running sounds an actor makes all the time it is up (its profile's
// `hum`, content/ai/archetypes.js), played by view/audio/actor-hums.js: one
// looped recording per actor, placed at it every frame, stopped when it falls.
//   sample   a looped clip (content/audio/sfx-sounds.js)
//   gain     its level up close
//   reach    metres it is heard to; the last `fade` of them it fades out
//   nearest  how many of the nearest play at once (the rest are silent)
//   rate     playback rate at rest, and `perSpeed` more for each m/s it
//            moves (the rotors climb as it speeds up)
//   cutoff   low-pass frequency (Hz) for the loop on its pooled voice
//   rolling  optional running gear. Full at `full` m/s, silent at rest.
// A windup's tell (content/combat/windup-tells.js `rotor`) raises rate and
// level on top as the windup runs.
// Where the game places sounds in 3D (rules `listening`), the distance's own
// fall-off is the listener's, and its `loops` say from how far they are heard
// (reach) and from where at full level (full), the level rising straight
// between (else this hum's own reach and last `fade` metres); elsewhere the
// level falls straight to 0 at reach. A loop fades in over the listening's
// `fadeIn` seconds when it starts (engine/audio/sample-bank.js).
// `blend` controls how much neighbouring loops share the loudest one's level.
// Optional 3D rolloff is for the running sound only. Dive warnings stay on the listener's curve.
export const ACTOR_HUMS = Object.freeze({
  // Keep the DJI recording's 172/352 Hz peaks clear of the dive warning.
  // Patrol 4 m/s, combat 8, dash 16: rate .97, 1.02, 1.12.
  rotor: Object.freeze({ sample: "droneRotor", gain: .066, cutoff: 910, rolloff: 3, blend: 1,
    reach: 90, fade: 15, nearest: 4, rate: .92, perSpeed: .0125 }),
  engine: Object.freeze({ sample: "motor", gain: .088, blend: .7, reach: 90, fade: 15, nearest: 2, rate: .96, perSpeed: .107,
    rolling: { sample: "treads", gain: .066, full: 2.25, rate: .29, perSpeed: .22 } }),
});
