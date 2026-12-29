import { clamp } from "../../engine/lib/math/scalar.js";

// A ship's warp as the motion its shadow makes on the ground, nothing else
// drawn (fleet-shadows.js, where calls happen in the world: rules
// callsInWorld; user 2026-12-12). Coming in, the ship travels: its front runs in from far back along
// the course, fast and then braking hard, the body trailing long behind, and
// the tail catches up as it stops. Leaving is the mirror of it: slow, then
// gone ahead, the front first and the tail after.
export const RUN = {
  seconds: 0.6, // s the whole run takes, from the ship's beat (the sound's onset) to the tail's stop
  lag: 0.18, // s the tail runs behind the front
  from: 4, // how far back the front starts, in ship lengths
  brake: 5, // the run's power: the higher, the faster it starts and the longer it brakes
  squash: 0.35, // width = length^-squash: thinner while long
  settle: 0.03, settleSeconds: 0.2, // the squeeze past its length once it stops, and its time
  fade: 0.08, // s the shadow takes to darken as it sets out
};

// The pose t s into the run in: length and width (of the ship's own), shift
// (its middle, in ship lengths astern of where it stops), presence (0..1).
export function runIn(t, pose) {
  t = Math.max(0, t); // not set out yet: waiting far back, unseen
  const run = RUN.seconds - RUN.lag, back = (at) => RUN.from * (1 - Math.min(1, at / run)) ** RUN.brake;
  const front = back(t), tail = back(t - RUN.lag), rest = clamp((t - RUN.seconds) / RUN.settleSeconds, 0, 1);
  pose.length = 1 + tail - front - RUN.settle * Math.sin(rest * Math.PI) ** 2;
  pose.width = pose.length ** -RUN.squash;
  pose.shift = (front + tail) / 2;
  pose.presence = clamp(t / RUN.fade, 0, 1);
  return pose;
}

// The same run backwards in time and on ahead, q s from its turn to go.
export function runOut(q, pose) {
  runIn(Math.max(0, RUN.seconds - q), pose);
  pose.shift = -pose.shift;
  return pose;
}
