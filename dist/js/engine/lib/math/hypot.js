// Math.hypot without garbage. V8 does not inline Math.hypot: every call boxes
// its number arguments and its result (a 3-number hypot in a hot loop was
// ~5x slower and a large share of a fight's per-frame garbage). build.mjs
// injects this function for every `Math.hypot` in the bundles, so game code
// keeps writing Math.hypot. Up to four arguments it is a square root of the
// sum of squares (TurboFan inlines it). The argument count is read from
// which arguments are given, not from `arguments`: a function that reads
// `arguments` makes that object on every call it is not inlined into (13 MB
// in a 30-enemy fight). The bundles hold no call with more than four, nor
// one passing undefined on purpose. The native one guards against overflow
// past 1e154 and gives Infinity for an infinite argument beside a NaN:
// neither matters for game distances.
export function hypot(a, b, c, d) {
  if (d !== undefined) return Math.sqrt(a * a + b * b + c * c + d * d);
  if (c !== undefined) return Math.sqrt(a * a + b * b + c * c);
  if (b !== undefined) return Math.sqrt(a * a + b * b);
  return a === undefined ? 0 : Math.abs(a);
}

export { hypot as "Math.hypot" };
