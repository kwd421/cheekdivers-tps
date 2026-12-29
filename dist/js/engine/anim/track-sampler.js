// 공식은 three.js r187(MIT)을 따른다. A keyframe track's value at a time,
// without three's Interpolant: its evaluate() passes the times through
// calls V8 does not inline, boxing about 40 bytes a sample (a 30-enemy fight
// samples thousands a frame). Same answer as the track's own interpolant:
// the interval [times[i - 1], times[i]) holding t (before the first key:
// the first value; at or past the last: the last), linear (rotations by
// Quaternion.slerpFlat) or step, the result kept in a Float32Array like
// three's result buffer. Other interpolations (glTF cubic spline) keep the
// track's own interpolant.
//   sampler.sample(input, at): the value at time input[at] (a typed array,
//   so the time is never a boxed argument); evaluate(t) for one-off reads.
const STEP = 2300, LINEAR = 2301; // three's InterpolateDiscrete, InterpolateLinear

export function trackSampler(track, rotation) {
  const interpolation = track.getInterpolation?.() ?? LINEAR;
  const one = new Float64Array(1);
  if (interpolation !== STEP && interpolation !== LINEAR) {
    const own = track.createInterpolant();
    return { sample: (input, at) => own.evaluate(input[at]), evaluate: (t) => own.evaluate(t) };
  }
  const times = track.times, values = track.values, size = values.length / times.length;
  const out = new Float32Array(size), last = times.length - 1;
  const copy = (index) => { for (let k = 0, o = index * size; k < size; k++) out[k] = values[o + k]; return out; };
  const sampler = { evaluate(t) { one[0] = t; return sampler.sample(one, 0); }, sample(input, at) {
    const t = input[at];
    if (!(t >= times[0])) return copy(0);
    if (t >= times[last]) return copy(last);
    let lo = 1, hi = last; // first key after t
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (t < times[mid]) hi = mid; else lo = mid + 1; }
    if (interpolation === STEP) return copy(lo - 1);
    const t0 = times[lo - 1], a = (t - t0) / (times[lo] - t0), o1 = lo * size, o0 = o1 - size;
    if (!rotation) {
      const b = 1 - a;
      for (let k = 0; k < size; k++) out[k] = values[o0 + k] * b + values[o1 + k] * a;
      return out;
    }
    // Quaternion.slerpFlat(out, 0, values, o0, values, o1, a).
    let x0 = values[o0], y0 = values[o0 + 1], z0 = values[o0 + 2], w0 = values[o0 + 3];
    let x1 = values[o1], y1 = values[o1 + 1], z1 = values[o1 + 2], w1 = values[o1 + 3];
    if (w0 !== w1 || x0 !== x1 || y0 !== y1 || z0 !== z1) {
      let dot = x0 * x1 + y0 * y1 + z0 * z1 + w0 * w1;
      if (dot < 0) { x1 = -x1; y1 = -y1; z1 = -z1; w1 = -w1; dot = -dot; }
      let s = 1 - a, u = a;
      if (dot < 0.9995) {
        const theta = Math.acos(dot), sin = Math.sin(theta);
        s = Math.sin(s * theta) / sin;
        u = Math.sin(u * theta) / sin;
        x0 = x0 * s + x1 * u; y0 = y0 * s + y1 * u; z0 = z0 * s + z1 * u; w0 = w0 * s + w1 * u;
      } else {
        x0 = x0 * s + x1 * u; y0 = y0 * s + y1 * u; z0 = z0 * s + z1 * u; w0 = w0 * s + w1 * u;
        const f = 1 / Math.sqrt(x0 * x0 + y0 * y0 + z0 * z0 + w0 * w0);
        x0 *= f; y0 *= f; z0 *= f; w0 *= f;
      }
    }
    out[0] = x0; out[1] = y0; out[2] = z0; out[3] = w0;
    return out;
  } };
  return sampler;
}
