export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export function random(seed = 1) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function segmentDistance(px, pz, ax, az, bx, bz) {
  const dx = bx - ax,
    dz = bz - az,
    l = dx * dx + dz * dz,
    t = l ? clamp(((px - ax) * dx + (pz - az) * dz) / l, 0, 1) : 0;
  return Math.hypot(px - ax - t * dx, pz - az - t * dz);
}
export function angleDelta(a, b) {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}
// A scale (x, y, z) that is the same on all three axes and positive, to a
// relative 1e-4 (exported models carry float noise such as 1.0000135): the
// pose math that treats a rig's lengths as Euclidean accepts it.
export const uniformScale = (x, y, z) => x > 0 && Math.abs(x - y) <= x * 1e-4 && Math.abs(x - z) <= x * 1e-4;
// A critically damped spring's step (Unity's SmoothDamp): `spring` { value,
// rate } goes toward `target`, `time` s its smoothTime (about 5% of the way
// left after 2.4 times it); it starts and stops without a jump in speed.
export function smoothDamp(spring, target, time, dt) {
  if (!(dt > 0)) return spring.value;
  if (!(time > 0)) { spring.rate = 0; return spring.value = target; }
  const omega = 2 / time, x = omega * dt, decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x),
    off = spring.value - target, step = (spring.rate + omega * off) * dt, value = target + (off + step) * decay;
  spring.rate = (spring.rate - omega * step) * decay;
  // Past the goal (a long frame): there, stopped.
  if ((target - spring.value > 0) === (value > target)) { spring.rate = 0; return spring.value = target; }
  return spring.value = value;
}
// An underdamped spring's step, exact for any dt (the closed form, so a long
// frame lands where many short ones would): the value at `values[i]` and its
// rate at `values[i + 1]` (a packed row of several springs) go toward 0,
// `frequency` its undamped cycles a second, `damping` its ratio (0 < damping
// < 1: it overshoots and swings back, less the nearer to 1).
export function springStep(values, i, frequency, damping, dt) {
  const x = values[i], v = values[i + 1];
  if (!(dt > 0) || (x === 0 && v === 0)) return x;
  const omega = 2 * Math.PI * frequency, a = damping * omega, wd = omega * Math.sqrt(1 - damping * damping),
    decay = Math.exp(-a * dt), c = Math.cos(wd * dt), s = Math.sin(wd * dt), b = (v + a * x) / wd;
  values[i] = decay * (x * c + b * s);
  values[i + 1] = decay * (v * c - s * (a * b + x * wd));
  return values[i];
}
