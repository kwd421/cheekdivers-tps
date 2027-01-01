// These snippets know only GLSL inputs and outputs. The host sets up
// attachments, provides the dynamic shadow and chooses the pixel origin.
import { CURRENT, RIVER_PASSES, STREAM } from "../../content/look/paint.js";
import { glslValue } from "../../engine/render/shader-basics.js";

// Double-precision game seconds. Negative flow reverses only the
// longitudinal texture coordinate. Both values stop while paused.
export function riverPhase(seconds) {
  return seconds % CURRENT.period / CURRENT.period;
}
export function riverScroll(seconds, flow) {
  return flow ? seconds % (CURRENT.scroll / Math.abs(flow)) * flow : 0;
}

// Column-major perspective projection. Lens coordinates are bottom-up.
export function riverLens(out, p) {
  const border = RIVER_PASSES.border;
  out.x = p[0] * border * .5;
  out.y = p[5] * border * .5;
  out.z = .5 - p[8] * border * .5;
  out.w = .5 - p[9] * border * .5;
  return out;
}

export function riverEdgeFade(depth) {
  return `smoothstep(-${STREAM.edgeFade}, ${STREAM.edgeFade}, ${depth})`;
}

// The two draws and the FFT looks agree on the true wet side of the
// bank. A cut bed also ends at the edge of the strip.
export const BANK = /* glsl */ `
float riverGradient(vec2 at) {
  vec2 stepUV = 1. / vec2(textureSize(uShoreHeights,0));
  vec2 dx = vec2(stepUV.x,0.), dz = vec2(0.,stepUV.y);
  vec2 slope = vec2(
    textureLod(uShoreHeights,at + dx,0.).r - textureLod(uShoreHeights,at - dx,0.).r,
    textureLod(uShoreHeights,at + dz,0.).r - textureLod(uShoreHeights,at - dz,0.).r);
  return max(.05,length(slope / (2. * stepUV * uShoreSize)));
}
float stripShore(float depth, float grade) {
  return min(max(depth,0.) / grade,min(vRiverUv.x,1. - vRiverUv.x) * uWidth);
}
`;

export const MIRROR = /* glsl */ `// Intersect the upward reflection with a coarse, two-layer representation
// of the opposite bank. A feathered hit fades first between distant trees.
// The empty part of the profile lets a ray skip open water without stepping
// past the narrow trunks at its far edge.
vec4 oppositeBank(vec3 eye, vec3 ray, float dusk, float day) {
  if (riverGrid.x <= 0. || ray.y > .81) return vec4(0.);
  float land = 0., cover = 0., timber = 0., rise = 0.;
  // Allocate samples where the trunks meet the water. Fade high crests
  // into the sky so a steep ray is finished after the first few steps.
  float dist = .64;
  float stepSize = uRiverDetail ? .78 : 1.4;
  for (int i = 0; i < 17; ++i) {
    vec3 q = eye + ray * dist;
    vec2 uv = q.xz * riverGrid + .5;
    if (dist * ray.y > 12. || any(greaterThan(abs(uv - .5), vec2(.499)))) break;
    vec4 heights = textureLod(riverLand, uv, 0.);
    float softness = .12 + .019 * dist;
    float near = (1. - smoothstep(24., 52., dist)) * (1. - smoothstep(8.,12.,dist * ray.y));
    float soil = smoothstep(-softness,softness,heights.r - q.y);
    float leaves = smoothstep(-softness,softness,min(q.y - heights.g, heights.b - q.y));
    float crown = smoothstep(.035,.42,abs(heights.a)) * leaves;
    float open = max(0.,1. - land - cover);
    cover += near * open * crown;
    timber += near * open * crown * clamp(heights.a, 0., 1.);
    rise += near * open * soil * (1. - crown) * smoothstep(.56,3.7,q.y - eye.y);
    land += near * open * soil * (1. - crown);
    if (land + cover > .995) break;
    // Never jump more than a few metres over the continuous ground.
    float clear = min(heights.r - heights.g,3.6 + .066 * dist);
    dist += max(stepSize + dist * .041,clear);
    if (dist > 52.) break;
  }
  vec3 bank = mix(${glslValue(STREAM.bank)},${glslValue(STREAM.slope)},rise);
  bank = mix(bank,${glslValue(STREAM.duskBank)},dusk);
  vec3 trees = mix(${glslValue(STREAM.shadow)},${glslValue(STREAM.timber)},timber);
  trees = mix(trees,${glslValue(STREAM.duskTrees)},dusk);
  float strength = 1. - smoothstep(.59,.81,ray.y);
  vec3 pigment = land * bank * (.08 + .92 * day) + cover * trees * (.12 + .88 * day);
  return vec4(pigment,land + cover) * strength;
}`;

export function captureMirror(bank, clouds) {
  return /* glsl */ `  vec3 ray = normalize(surface - cameraPosition);
  ray.y = max(.008,-ray.y);
  vec3 sky = reedlineSky(ray);
  float cover = 0.;
  vec3 light = uRiverDetail ? skyClouds(sky,ray,cover) : sky;
  float day = skySunset.x;
  // Store the change to clear sky, with unattenuated cloud coverage.
  // Outside the ribbon a clear texel contributes neither cloud nor bank.
  ${clouds} = vec4(light - sky,cover);
  ${bank} = oppositeBank(surface,ray,4. * day * (1. - day),day);`;
}

export function captureLayer(paint, cover) {
  return /* glsl */ `  vec2 at = (vRiverWorld.xz - uShoreOrigin) / uShoreSize;
  float depth = vRiverWorld.y - uShoreBase - texture2D(uShoreHeights,at).r;
  float grade = riverGradient(at);
  float shore = stripShore(depth,grade);
  ${paint} = paintRiver(vRiverWorld,depth,grade,shore,length(fwidth(vRiverWorld.xz)),1.);
  // Keep real depth even at narrow highlights. Only the full-opacity
  // part of the ramp can shield the bed. The high sea fades separately.
  ${cover} = vec2(vViewPosition.z,step(riverFullDepth,depth) * step(cameraPosition.y,30.));
  ${paint}.a = riverSharp ? 0. : vViewPosition.z;`;
}

// The layer stores sunlight with the cloud shade, before the dynamic
// shadow map is ready. Its alpha is view depth, or zero at a fine mark.
// Recompute where the depth disagrees (a mark, an overlap or a boundary),
// and in live shadows. Never blend a pre-rendered actor into the water.
export function surfaceDetail(sun, pixel, parameters = "") {
  return /* glsl */ `uniform sampler2D riverBase;
uniform vec2 riverScreen;
vec4 riverSurface(vec2 at, float depth${parameters}) {
  float footprint = length(fwidth(vRiverWorld.xz));
  float sunlight = ${sun};
  vec4 broad = vec4(0.);
  float refine = 1.;
  if (riverScreen.x > 0. && sunlight >= .999) {
    broad = textureLod(riverBase,${pixel} * riverScreen,0.);
    refine = smoothstep(.008,.65,abs(1. - broad.a / vViewPosition.z));
    float vertical = (vRiverWorld.y - cameraPosition.y) / max(.001,length(vViewPosition));
    broad.a = riverOpacity(depth,riverAcross(vertical));
    if (refine == 0.) return broad;
  }
  float grade = riverGradient(at);
  vec4 sharp = paintRiver(vRiverWorld,depth,grade,stripShore(depth,grade),footprint,sunlight);
  return mix(broad,sharp,refine);
}`;
}
