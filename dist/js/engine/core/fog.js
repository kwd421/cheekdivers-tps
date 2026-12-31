import * as THREE from "three";

// The engine's fog: one model for every material and for the ground marks.
//
// Distance: by the distance from the eye (not three's depth along the view:
// turning the camera leaves a far thing's fog as it was, and a wide view's
// edges fog as its centre does).
//
// Height: a point `start` m above the eye or higher fogs as if nearer by
// exp(-height * falloff), one lower as if farther (up to twice). Basin
// mist adds only the part of the sight line below its top, beyond near.
//
// Amount: exponential, 1 - exp(-r²) with r = (distance - near) * K / (far - near).
// The data stays a linear [near, far] pair (THREE.Fog's near/far, the camera's
// `air.fog`); K = sqrt(ln 2) * 2 puts half the fog at (near + far) / 2, where
// three's linear (smoothstep) fog had it too. At far it is 94% (was 100%),
// at near + 1.5 * (far - near) 99.8%: a far thing fades out instead of
// meeting a wall, and the height term only moves a point along the same curve
// (no seam between the two).
//
// One height pair for every material: three copies a uniform's plain-object
// value by reference (it clones only its own vectors and colours), so the fog
// materials all read this one; one built without it reads 0, 0 (no height term).
const shared = { x: 0, y: 0, z: 0 };
// A bank of mist stays at the elevation of a basin as the eye climbs.
// Shared by meshes and projected ground marks. Off unless the map sets it.
const basin = { x: 0, y: 0, z: 0 };

// The fog's colour from the sky (aerial perspective), on while a sky dome
// is up (render/horizon-sky.js: a camera that looks level): a fogged point
// takes the sky's colour in its own direction (the dome's horizon-to-zenith
// gradient and sun glow, reedlineSky, the same function the dome draws), so
// a far hill fades into the sky behind it, not into one grey; nearer, the
// haze is the map's fog colour times `tint` (deeper, bluer air close by),
// moving to the sky's colour as the fog thickens. Off (no dome, a camera
// looking down): the map's fog colour, as three draws it. Colours here are
// linear; the fog puts them out as the dome does (linearToOutputTexel).
const sky = {
  state: { x: 0, y: 0.5, z: 8, w: 0 }, // on, rise, sun glow power, low-altitude haze
  horizon: { r: 0, g: 0, b: 0 }, zenith: { r: 0, g: 0, b: 0 },
  sunDir: { x: 0, y: 1, z: 0 }, sunGlow: { r: 0, g: 0, b: 0 }, tint: { r: 1, g: 1, b: 1 },
};
const SKY_UNIFORMS = { fogSky: "state", fogHorizon: "horizon", fogZenith: "zenith", fogSunDir: "sunDir", fogSunGlow: "sunGlow", fogTint: "tint" };
// GLSL: the sky's linear colour in direction `dir` (unit, world).
export const SKY_COLOUR = `uniform vec4 fogSky;
uniform vec3 fogHorizon, fogZenith, fogSunDir, fogSunGlow, fogTint;
vec3 reedlineSky(vec3 dir) {
  float h = clamp(dir.y / max(fogSky.y, 1e-3), 0.0, 1.0);
  return mix(fogHorizon, fogZenith, h * h * (3.0 - 2.0 * h)) + fogSunGlow * pow(max(dot(dir, fogSunDir), 0.0), fogSky.z);
}
// The fog's colour (output space) toward a point \`toPoint\` from the eye, at fog amount \`amount\`.
vec3 reedlineFogColour(vec3 fogColour, vec3 toPoint, float amount) {
  if (fogSky.x < 0.5 || amount <= 0.) return fogColour;
  vec3 c = mix(fogHorizon * fogTint, reedlineSky(normalize(toPoint)), amount);
  return linearToOutputTexel(vec4(c, 1.0)).rgb;
}`;
// The sky uniforms, shared by reference (see `shared` below).
export function fogSkyUniforms() {
  const uniforms = Object.fromEntries(Object.entries(SKY_UNIFORMS).map(([name, key]) => [name, { value: sky[key] }]));
  uniforms.fogBasin = { value: basin };
  return uniforms;
}
// The sky's colours for the fog and the dome (null: off). horizon, zenith,
// sunColour: THREE.Color (linear); sunDir: a vector toward the sun.
export function setFogSky(air) {
  sky.state.x = air ? 1 : 0;
  sky.state.w = air?.haze ?? 0;
  if (!air) return;
  const { horizon, zenith, rise = 0.5, sunDir, sunColour, glow = [0, 8], tint = [1, 1, 1] } = air;
  Object.assign(sky.horizon, { r: horizon.r, g: horizon.g, b: horizon.b });
  Object.assign(sky.zenith, { r: zenith.r, g: zenith.g, b: zenith.b });
  const l = Math.hypot(sunDir.x, sunDir.y, sunDir.z) || 1;
  Object.assign(sky.sunDir, { x: sunDir.x / l, y: sunDir.y / l, z: sunDir.z / l });
  Object.assign(sky.sunGlow, { r: sunColour.r * glow[0], g: sunColour.g * glow[0], b: sunColour.b * glow[0] });
  Object.assign(sky.tint, { r: tint[0], g: tint[1], b: tint[2] });
  sky.state.y = rise;
  sky.state.z = glow[1];
}

export const FOG_K = 2 * Math.sqrt(Math.LN2);

// GLSL: the fog amount 0..1 at a distance already scaled by the height term.
export const FOG_AMOUNT = `float reedlineFog(float depth, float near, float far, float haze) {
  float r = max(depth - near, 0.0) * ${FOG_K.toFixed(6)} / max(far - near, 1e-4);
  return 1.0 - exp(-r * (r + haze));
}`;
// Two Gauss points integrate the cubic density exactly inside the ramp.
// Crossing its edges is approximate. No texture fetch or march per pixel.
export const FOG_HEIGHT = `float reedlineFogDepth(float depth, float fogRise) {
  float air = depth * clamp(exp((fogHeight.x - fogRise) * fogHeight.y), fogHeight.z, 2.0);
  if (fogBasin.z <= 0. || depth <= fogNear) return air;
  vec2 h = (fogBasin.x - cameraPosition.y - fogRise * vec2(.211325, .788675)) * fogBasin.y;
  vec2 mist = smoothstep(0., 1., h);
  return air + (depth - fogNear) * (.5 * fogBasin.z) * (mist.x + mist.y);
}`;

// The fog amount on the CPU (the same curve), for tests and tools.
export function fogAmount(depth, near, far, haze = 0) {
  const r = (Math.max(depth - near, 0) * FOG_K) / Math.max(far - near, 1e-4);
  return 1 - Math.exp(-r * (r + haze));
}

// A colour term that darkens or tints a surface (ambient occlusion, the
// view's sight shading) goes in before the fog: the fog is a built-in
// material's last colour term, so a far surface fades whatever its shading.
// After it (the dithering hook) a far wall's dark corner stayed full dark
// through 90% fog, a dark scrap in the sky over a far hill.
export function beforeFog(fragmentShader, code) {
  return fragmentShader.replace("#include <fog_fragment>", `${code}\n#include <fog_fragment>`);
}

export function fogHeightUniform() {
  return { value: shared };
}

export function installFog() {
  for (const uniforms of [THREE.UniformsLib.fog, ...Object.values(THREE.ShaderLib).map((s) => s.uniforms)])
    if (uniforms?.fogNear && !uniforms.fogHeight) Object.assign(uniforms, { fogHeight: fogHeightUniform() }, fogSkyUniforms());
  if (THREE.ShaderChunk.fog_pars_vertex.includes("fogHeight")) return;
  THREE.ShaderChunk.fog_pars_vertex = THREE.ShaderChunk.fog_pars_vertex.replace("varying float vFogDepth;",
    `varying float vFogDepth;\n\tvarying vec3 vFogDir;\n\tuniform vec3 fogHeight, fogBasin;\n\tuniform float fogNear;\n${FOG_HEIGHT}`);
  // (viewMatrix^T * mvPosition).y: the point's height over the eye.
  THREE.ShaderChunk.fog_vertex = THREE.ShaderChunk.fog_vertex.replace("vFogDepth = - mvPosition.z;",
    `vFogDir = transpose( mat3( viewMatrix ) ) * mvPosition.xyz;\n\tvFogDepth = reedlineFogDepth(length(mvPosition.xyz), vFogDir.y);`);
  THREE.ShaderChunk.fog_pars_fragment = THREE.ShaderChunk.fog_pars_fragment.replace("uniform float fogFar;",
    `uniform float fogFar;\n\t${FOG_AMOUNT}`).replace("varying float vFogDepth;", `varying float vFogDepth;\n\tvarying vec3 vFogDir;\n${SKY_COLOUR}`);
  THREE.ShaderChunk.fog_fragment = THREE.ShaderChunk.fog_fragment.replace("smoothstep( fogNear, fogFar, vFogDepth )",
    "vFogDepth > fogNear ? reedlineFog( vFogDepth, fogNear, fogFar, fogSky.w ) : 0.0")
    .replace("gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor )",
      "if (fogFactor > 0.) gl_FragColor.rgb = mix( gl_FragColor.rgb, reedlineFogColour( fogColor, vFogDir, fogFactor ), fogFactor )");
}

// [start (m over the eye), falloff (per m), floor]; none: no height term.
// floor: the least the height term thins the fog (0: none), so a tall thing
// far off still pales with its distance (a farther ring of far hills paler
// than a nearer one, not clearer for standing taller).
// mist: [top in world metres, thickness in metres, extra optical depth].
export function setHeightFog([start, falloff, floor] = [0, 0, 0], mist) {
  basin.x = mist?.[0] ?? 0;
  basin.y = mist ? 1 / mist[1] : 0;
  basin.z = mist?.[2] ?? 0;
  shared.x = start;
  shared.y = falloff;
  shared.z = floor ?? 0;
}
