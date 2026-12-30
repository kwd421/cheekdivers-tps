import { qSlerp } from "../pose-math.js";

// Four-way locomotion (forward, back, left, right clips; Unity's 2D Simple
// Directional in shape, our formula): each direction's weight is the travel
// direction's share along it (dx, dz in the body's frame, z forward), and
// the clips are folded in turn in that order, each slerped in by
// k = w / (sum of weights so far): sequential, not a normalised weighted
// average. All are sampled at one cycle point. The cycle is state the node
// accumulates from the gait phase (radians, distance-driven): a step
// 0 < step < 1 adds step / 2pi, a sideways share speeding it by up to
// sideCadence; a larger or backward step is dropped. So the result depends
// on how often it is evaluated (a 30 Hz actor drops what a 60 Hz one adds):
// keep one node per actor, fed every evaluated frame in order. With
// absolutePhase the caller provides the full cycle angle in radians,
// including any offset or cadence. No steps are discarded in this mode.
// Writes only the bones the clips drive, through `mask` (rig.mask()): a
// weight under 1 pulls the blend toward rest. Returns false (writing
// nothing, the cycle untouched) when no direction has a clip and weight.
// Inputs come from a row of numbers (the actor's ACTOR_ROW columns: phase
// and travel direction at given offsets), so no fraction is a call argument.
export function createCardinal4(rig, { sideCadence = 1.6, mask: fixed = null, absolutePhase = false } = {}) {
  let mask = fixed; // this evaluate's (a mask passed to it, else the node's)
  const n = rig.count, rest = rig.rest;
  const q = new Float64Array(n * 4), p = new Float64Array(n * 3), part = new Float64Array(4);
  const markQ = new Int32Array(n), markP = new Int32Array(n);
  // fold's numbers: [k, sample time] (typed array, not boxed arguments).
  const fold_ = new Float64Array(2);
  // The cycle state: last phase, cycle; numbers kept in a Float64Array (an
  // object field that starts null boxes every double stored in it).
  const clock = new Float64Array(2), cycle_ = new Float64Array(1);
  let phased = false;
  let frame = 0;
  // One direction folded in with factor fold_[0] at cycle_[0] (first: copied).
  function fold(clip, stamp) {
    const tracks = clip.tracks, k = fold_[0];
    fold_[1] = cycle_[0] * clip.duration;
    for (let t = 0; t < tracks.length; t++) {
      const { bone: i, rotation, interpolant } = tracks[t];
      if (!((rotation ? (mask ? mask.q[i] : 1) : (mask ? mask.p[i] : 1)) > 0)) continue;
      const value = interpolant.sample(fold_, 1);
      if (rotation) {
        const a = i * 4;
        if (markQ[i] !== stamp) { q[a] = value[0]; q[a + 1] = value[1]; q[a + 2] = value[2]; q[a + 3] = value[3]; }
        else { part[0] = value[0]; part[1] = value[1]; part[2] = value[2]; part[3] = value[3]; qSlerp(q, a, part, 0, fold_, 0); }
        markQ[i] = stamp;
      } else {
        const b = i * 3;
        if (markP[i] !== stamp) { p[b] = value[0]; p[b + 1] = value[1]; p[b + 2] = value[2]; }
        else { p[b] += (value[0] - p[b]) * k; p[b + 1] += (value[1] - p[b + 1]) * k; p[b + 2] += (value[2] - p[b + 2]) * k; }
        markP[i] = stamp;
      }
    }
  }
  return {
    // The accumulated cycle (turns; its fraction is the point sampled).
    get cycle() { return clock[1]; },
    // Clips from a clip set (null where the model has none); input[phaseAt]
    // the gait phase (radians), input[dxAt], input[dzAt] the travel direction;
    // use: this evaluate's mask (a state's own), else the node's.
    evaluate(out, forward, back, left, right, input, phaseAt, dxAt, dzAt, use = fixed) {
      mask = use;
      const phase = input[phaseAt], dx = input[dxAt], dz = input[dzAt];
      const dl = Math.sqrt(dx * dx + dz * dz) || 1; // the game's Math.hypot (lib/math/hypot.js), written out
      const w0 = Math.max(0, dz / dl), w1 = Math.max(0, -dz / dl), w2 = Math.max(0, dx / dl), w3 = Math.max(0, -dx / dl);
      if (!((w0 > 0.01 && forward) || (w1 > 0.01 && back) || (w2 > 0.01 && left) || (w3 > 0.01 && right))) return false;
      const side = Math.abs(dx / dl), step = phase - (phased ? clock[0] : phase);
      clock[0] = phase;
      phased = true;
      if (absolutePhase) clock[1] = phase / (Math.PI * 2);
      else if (step > 0 && step < 1) clock[1] += step / (Math.PI * 2) * (1 + (sideCadence - 1) * side);
      const cycle = ((clock[1] % 1) + 1) % 1, stamp = ++frame;
      let total = 0;
      cycle_[0] = cycle;
      if (w0 > 0.01 && forward) { total += w0; fold_[0] = w0 / total; fold(forward, stamp); }
      if (w1 > 0.01 && back) { total += w1; fold_[0] = w1 / total; fold(back, stamp); }
      if (w2 > 0.01 && left) { total += w2; fold_[0] = w2 / total; fold(left, stamp); }
      if (w3 > 0.01 && right) { total += w3; fold_[0] = w3 / total; fold(right, stamp); }
      const oq = out.q, op = out.p;
      for (let i = 0; i < n; i++) {
        if (markQ[i] === stamp) {
          const a = i * 4, w = mask ? mask.q[i] : 1;
          oq[a] = q[a]; oq[a + 1] = q[a + 1]; oq[a + 2] = q[a + 2]; oq[a + 3] = q[a + 3];
          if (w < 1) qSlerp(oq, a, rest.q, a, mask.pullQ, i);
        }
        if (markP[i] === stamp) {
          const b = i * 3, w = mask ? mask.p[i] : 1;
          op[b] = p[b]; op[b + 1] = p[b + 1]; op[b + 2] = p[b + 2];
          if (w < 1) { const k = mask.pullP[i]; op[b] += (rest.p[b] - op[b]) * k; op[b + 1] += (rest.p[b + 1] - op[b + 1]) * k; op[b + 2] += (rest.p[b + 2] - op[b + 2]) * k; }
        }
      }
      return true;
    },
    // A new life (pool take): the cycle starts over.
    reset() { phased = false; clock[0] = 0; clock[1] = 0; },
  };
}
