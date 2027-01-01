// Three things every shader gets right in one place:
//
// 1. Hash. One integer hash (PCG, Jarzynski & Olano 2020, "Hash Functions for
//    GPU Rendering"), fed a float's bits. `fract(sin(x) * 43758.5453)` loses
//    its low bits once x is large (big UVs, screen pixels, seeds) and differs
//    between GPUs; an integer hash is exact and the same everywhere.
// 2. Time. Shaders never get the unbounded seconds since the page opened: a
//    float32 keeps 2 ms steps after 4.5 hours, 8 ms after 18, and the motion
//    stutters. `shaderTime` is the engine's one clock; its uniform wraps at
//    SHADER_TIME_PERIOD, a common multiple of the effects' own loops, so
//    anything repeating within that loop never jumps. An effect whose loop
//    depends on its data (a scroll speed, a tile size) reads
//    `shaderTimePhase(period)` instead: its own loop, cut from the unwrapped
//    seconds in double precision on the CPU.
// 3. Safe normalize / divide: a zero vector or divisor gives a chosen fallback,
//    not NaN (a NaN vertex vanishes or streaks across the screen).
//
// GLSL: prepend SHADER_BASICS to a shader (ShaderMaterial, or after
// `#include <common>` in onBeforeCompile). It is guarded, so twice is harmless.
// WebGL2 only (uint, floatBitsToUint): three always compiles GLSL ES 3.00
// except for a RawShaderMaterial without glslVersion.

export const SHADER_BASICS = /* glsl */ `
#ifndef REED_SHADER_BASICS
#define REED_SHADER_BASICS
uint reedPcg(uint v) {
  uint s = v * 747796405u + 2891336453u;
  uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
uvec3 reedPcg3(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
// [0, 1): the top 24 bits, so a float holds every value exactly.
float reedUnit(uint v) { return float(v >> 8u) * (1.0 / 16777216.0); }
vec3 reedUnit(uvec3 v) { return vec3(v >> 8u) * (1.0 / 16777216.0); }
// Hash of a float, vec2 or vec3 (any value: lattice cells, pixels, seeds).
float reedHash(float x) { return reedUnit(reedPcg(floatBitsToUint(x))); }
float reedHash(vec2 p) { return reedUnit(reedPcg(floatBitsToUint(p.x) ^ reedPcg(floatBitsToUint(p.y)))); }
float reedHash(vec3 p) { return reedUnit(reedPcg3(floatBitsToUint(p)).x); }
vec3 reedHash3(vec2 p) { return reedUnit(reedPcg3(uvec3(floatBitsToUint(p), 0u))); }
vec3 reedHash3(vec3 p) { return reedUnit(reedPcg3(floatBitsToUint(p))); }
// Normalized, or the fallback (unit) where v has no length.
vec2 reedSafeNormalize(vec2 v, vec2 fallback) { float l = dot(v, v); return l > 1e-12 ? v * inversesqrt(l) : fallback; }
vec3 reedSafeNormalize(vec3 v, vec3 fallback) { float l = dot(v, v); return l > 1e-12 ? v * inversesqrt(l) : fallback; }
// a / b, or the fallback where |b| is (nearly) zero.
float reedSafeDivide(float a, float b, float fallback) { return abs(b) > 1e-8 ? a / b : fallback; }
#endif
`;

// A common multiple of the fixed loops: the ocean sim's 300 s, the line boil's
// 0.5 s (4 drawings at 8 a second). A shader reading `shaderTime` must loop
// in a divisor of it; a float32 at 3600 still steps 0.24 ms.
export const SHADER_TIME_PERIOD = 3600;
// The uniform: share it into a material's uniforms ({ shaderTime }).
export const shaderTime = { value: 0 };
let seconds = 0, wallLast = null, driven = false;
const set = (s) => { seconds = s; shaderTime.value = s % SHADER_TIME_PERIOD; };

// The game's frame loop moves it by the frame's dt: effects keep game time
// (they stop when the game pauses, and a manual clock steps them exactly).
export function advanceShaderTime(dt) {
  driven = true;
  set(seconds + dt);
}
// The renderer calls this each frame with the page clock (seconds). On a page
// without a frame loop (editors, previews) the page clock moves it.
export function tickShaderTime(nowSeconds) {
  if (!driven && wallLast !== null) set(seconds + Math.max(0, nowSeconds - wallLast));
  wallLast = nowSeconds;
}
// Seconds since the clock started, unwrapped (double: for the CPU only).
export const shaderSeconds = () => seconds;
// Where in its own `period` (seconds) an effect is: in [0, period), exact.
export const shaderTimePhase = (period) => (period > 0 ? seconds % period : 0);
// Tests and the dev API: moves the clock on (e.g. hours) without waiting.
export const skipShaderTime = (by) => set(seconds + by);

// Finite JSON values become float literals at module load time. No extra
// uniforms or per-draw string work. Preserve the compact shader notation.
export function glslValue(value) {
  if (Array.isArray(value) && value.length >= 2 && value.length <= 4)
    return `vec${value.length}(${value.map(glslValue).join(",")})`;
  if (!Number.isFinite(value)) throw new TypeError("Expected a finite shader value");
  const number = String(value);
  return number.includes(".") || number.includes("e") ? number.replace(/^(-?)0\./, "$1.") : number + ".";
}
