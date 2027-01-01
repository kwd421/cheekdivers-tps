import { FIELD } from "./cloud-noise.js";
import { glslValue } from "./shader-basics.js";

// Linear sRGB. The hex strings need decoding.
export const SKY_WASH = Object.freeze({
  under: [.362, .535, .858], body: [.732, .826, .965], paper: [1, .986, .916],
  night: [.009, .035, .153], sunset: [.45, .13, .008], blush: [.128, .018, .065],
});

export const PAPER = Object.freeze({
  zenith: "#5185e5", horizon: "#bbecff", sunset: "#ffbf85", evening: "#827bd1",
  tint: "#799fd9", night: "#172849", mist: "#485e79",
  zenithMix: .98, horizonMix: .86, eveningMix: .95, glow: [.08, .92, .55], haze: .129, rise: 1.02,
});

// Map data `cloudShadow` (false / absent: none):
//   scale    m across one tile of the billow (edge) noise
//   spread   m across one tile of the coverage noise (the clouds' layout)
//   speed    m/s; wind: [x, z] direction
//   cover    0..1 of the ground in cloud shadow (and of the sky overhead)
//   strength how much sunlight a cloud takes; soft: the shadow edge's width
//   height   m up of the drawn layer; reach: m out where it has faded away
//   light    the lit colour, on a rim `rim` m deep towards the sun
//   bend     horizon curvature (0: flat layer, larger: rounder distant billows)
//   shade    the colour of the rest (a cloud's underside)
export const CLOUD_SHADOW_DEFAULTS = Object.freeze({ scale: 160, spread: 900, speed: 3, wind: [0.8, 0.6], cover: 0.28, strength: 0.55,
  soft: 0.012, bend: 0, height: 160, reach: 1000, light: "#ffffff", rim: 8, shade: "#b4c1d6" });

// GLSL: the sky's linear colour in direction `dir` (unit, world).
export const SKY_RADIANCE = `uniform vec4 fogSky;
uniform vec3 fogHorizon, fogZenith, fogSunDir, fogSunGlow, fogTint;
vec3 reedlineSky(vec3 dir) {
  float h = clamp(dir.y / max(fogSky.y, 1e-3), 0.0, 1.0);
  return mix(fogHorizon, fogZenith, h * h * (3.0 - 2.0 * h)) + fogSunGlow * pow(max(dot(dir, fogSunDir), 0.0), fogSky.z);
}`;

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

const f = (v) => v.toFixed(5);
// Density at a world place: the coverage (red, turned and on the far larger
// tile) plus the billows (green), whose place the coverage bends.
export const DENSITY = `uniform sampler2D cloudShadowMap;
uniform vec4 cloudShadowShape, cloudShadowSlide;
uniform vec2 cloudShadowSpread;
uniform vec4 cloudSkyLayer;
float cloudRise( float y ) {
  return y + cloudSkyLayer.w * ( 1.0 - smoothstep( 0.0, 0.76, y ) );
}
// In a fragment branch only some neighbours run the texture lookup.
// Callers there can pass the footprint measured before the branch.
vec4 cloudSample( vec2 uv, float footprint, float scale ) {
  if ( footprint < 0. ) return texture2D( cloudShadowMap, uv );
  float texels = footprint * scale * float( textureSize( cloudShadowMap, 0 ).x );
  return textureLod( cloudShadowMap, uv, log2( max( 1., texels ) ) );
}
float cloudDensity( vec2 xz, float footprint ) {
  vec2 turned = vec2( xz.x * ${f(Math.cos(FIELD.turn))} - xz.y * ${f(Math.sin(FIELD.turn))}, xz.x * ${f(Math.sin(FIELD.turn))} + xz.y * ${f(Math.cos(FIELD.turn))} );
  float coverage = cloudSample( turned * cloudShadowSpread.x + cloudShadowSlide.zw, footprint, cloudShadowSpread.x ).r;
  vec2 at = xz * cloudShadowShape.y + cloudShadowSlide.xy + ( coverage - 0.5 ) * ${f(FIELD.warp)};
  float billow = cloudSample( at, footprint, cloudShadowShape.y ).g;
  return coverage + ( billow - 0.5 ) * ${f(FIELD.weight)};
}
float cloudDensity( vec2 xz ) {
  return cloudDensity( xz, -1. );
}`;

// GLSL for a sky shader: skyClouds(sky, dir) is the sky colour `sky` with the
// cloud the view direction `dir` (world, unit) meets laid over it: the
// density where the ray meets the layer (over the shadow's very place) and
// once more a rim towards the sun; each cut at the shadow's level, its edge
// one pixel wide (fwidth: crisp at any range). Faded out from 0.4 of reach.
export function cloudSky(styles, { declarations = "", resolve = "" } = {}) {
  return `${DENSITY}
${styles}
uniform vec2 skySunset;
uniform vec3 cloudSkyLight, cloudSkyShade, cloudSkySun;
${declarations}float cloudCut( float n ) {
  float w = max( fwidth( n ), 1e-4 );
  return smoothstep( cloudShadowShape.z - w, cloudShadowShape.z + w, n );
}
// A filtered reflection can reconstruct an edge from the cloud cover
// before the atmospheric fade. The ordinary dome still takes the RGB result.
vec3 skyClouds( vec3 sky, vec3 dir, out float cover ) {
  cover = 0.;
  ${resolve}if ( cloudShadowShape.x < 0.5 || dir.y < 0.01 ) return sky;
  // Keep the overhead shadow projection. Near the horizon, curve the
  // layer down gently: a cloud's round top no longer stretches into a line.
  float bend = cloudSkyLayer.w;
  if ( bend <= 0.0 ) {
    float dist = ( cloudSkyLayer.x - cameraPosition.y ) / dir.y;
    vec2 xz = cameraPosition.xz + dir.xz * dist;
    float cloud = cloudCut( cloudDensity( xz ) ) * ( 1.0 - smoothstep( cloudSkyLayer.z * 0.4, cloudSkyLayer.z, dist ) );
    vec2 toSun = cloudSkySun.xz / max( length( cloudSkySun.xz ), 1e-3 ) * cloudSkyLayer.y;
    float lit = 1.0 - cloudCut( cloudDensity( xz + toSun ) );
    cover = cloud;
    return mix( sky, mix( cloudSkyShade, cloudSkyLight, lit ), cloud );
  }
  float rise = cloudRise( dir.y );
  if (animeRealism || gouache) rise += .105 * (1. - smoothstep(.04,.65,dir.y));
  float dist = ( cloudSkyLayer.x - cameraPosition.y ) / rise;
  if ( dist > cloudSkyLayer.z ) return sky;
  vec3 sun = normalize( cloudSkySun );
  vec2 ground = cameraPosition.xz + dir.xz * dist - sun.xz * cloudSkyLayer.x / max( sun.y, 0.18 );
  // A lower deck with a sun-facing rim and brighter, wind-swept tops.
  float n = cloudDensity( ground );
  float west = cloudDensity( ground + sun.xz * cloudSkyLayer.y );
  float top = cloudDensity( ground + dir.xz * min( 80.0, 11.0 / rise ) );
  float mass = max( n, top - 0.055 );
  float cut = cloudShadowShape.z;
  // Smaller lobes share the large cloud's wind and break up the broad
  // painted shadow below its lit edge. No additional screen pass.
  float puff = texture2D( cloudShadowMap, (ground * cloudShadowShape.y + cloudShadowSlide.xy) * 3.0 ).g;
  float rim = mass - west + (puff - 0.5) * .16 + (top - cut) * .31;
  float cloud;
  vec3 light;
  float air = 1.0 - smoothstep( cloudSkyLayer.z * 0.15, cloudSkyLayer.z, dist );
  air *= smoothstep( 0.024, 0.17, dir.y );
  if (animeRealism || gouache) {
    // Bulging tops hang above the broad lower deck. Towards the sun
    // the shorter path through the edge of the cloud transmits more.
    vec2 uv = ground * cloudShadowShape.y + cloudShadowSlide.xy;
    // Red and green hold coherent cloud shapes. Blue is per-texel grit
    // for stone and soil, which sparkles along the moving silhouette.
    vec2 fine = texture2D(cloudShadowMap, uv * 6.2 + .047 * puff).gr - .5;
    float crown = top + .28 * (puff - .5) - .036;
    float lobes = max(n + .056 * (puff - .5), crown);
    float facing = max(dot(dir, sun), 0.);
    float edge = lobes - cut - .014 + .118 * fine.x + .042 * fine.y;
    // Separate the scalloped sunlit crest from the cooler recessed
    // billows. The same density field still casts the ground shadow.
    float side = .50 * (n - west) + .77 * (crown - n) + .35 * (puff - .5) + .24 * fine.x - .16 * fine.y;
    float volume = .54 * smoothstep(-.13,.20,side) + .31 * smoothstep(-.04,.012,side) + .15 * smoothstep(.066,.095,side);
    float silver = (1. - smoothstep(.0, .027, abs(edge))) * smoothstep(-.046,.046,side);
    vec3 bottom = mix(vec3(.22,.418,.845), cloudSkyShade, .2);
    vec3 bright = cloudSkyLight * vec3(1.035,1.007,.952);
    light = mix(bottom,bright,.036 + .93 * volume) + (.086 * fine.x + .22 * silver);
    light += vec3(.13,.092,.063) * pow(facing, 16.);
    if (gouache) {
      // Keep broad areas of paper white with cooler, broken lower edges.
      float bank = smoothstep(-.085,.018,side + .14 * fine.x);
      float rimLight = smoothstep(.042,.087,side) * .75 + silver * .25;
      vec3 cloudBase = mix(${glslValue(SKY_WASH.under)}, ${glslValue(SKY_WASH.body)}, bank);
      light = mix(cloudBase,${glslValue(SKY_WASH.paper)},rimLight) + .058 * fine.y;
    }
    float day = skySunset.x, twilight = 4. * day * (1. - day);
    light *= mix(${glslValue(SKY_WASH.night)},vec3(1.),day);
    light += twilight * ${glslValue(SKY_WASH.sunset)} * (volume * .68 + silver);
    if (gouache) light += twilight * ${glslValue(SKY_WASH.blush)};
    cloud = smoothstep(-.010,.008,edge);
    air = (.56 + .43 * air) * smoothstep(.015,.12,dir.y) * (1. - .83 * smoothstep(.958,.998,facing));
  } else {
    float softness = mix( 0.056, 0.024, smoothstep( 0.0, 0.18, bend ) );
    float scallop = mass + (puff - 0.5) * .075;
    cloud = smoothstep( cut - softness, cut + softness, scallop );
    float lit = .07 + .43 * smoothstep( -.107, -.012, rim ) + .52 * smoothstep( -.01, .089, rim );
    light = mix( cloudSkyShade, cloudSkyLight, lit );
    light += cloudSkyLight * pow( max( dot(dir, sun), 0.0 ), 12.0 ) * ( 0.46 - 0.3 * cloud );
  }
  cover = cloud;
  return mix( sky, light, cloud * air );
}
vec3 skyClouds( vec3 sky, vec3 dir ) {
  float cover;
  return skyClouds(sky,dir,cover);
}`;
}

export const SUN_DISC = `// Tangent coordinates about the same ray the world light uses.
// Low sunlight reveals the eyes and the open beak.
vec3 littleSun(vec3 sky, vec3 dir) {
  vec3 right = cross(fogSunDir, vec3(0.,1.,0.));
  right = dot(right,right) < .0001 ? vec3(1.,0.,0.) : normalize(right);
  vec3 up = cross(right, fogSunDir);
  float low = 1. - smoothstep(.33,.49,fogSunDir.y);
  vec2 q = vec2(dot(dir,right), dot(dir,up)) / (.073 + .018 * low);
  float d = length(q);
  if (skySunset.y > .5) return mix(sky + vec3(.02,.04,.13)*exp(-d),vec3(.80,.91,1.),1. - smoothstep(.55,.60,d));
  // Same silhouette at every elevation. The left cheek curves into the chin.
  float crown = length(vec2(q.x + .12 * q.y - .25, q.y - .06)) - .93;
  float jaw = length(vec2(q.x + .40 * q.y + .20, 1.24 * (q.y + .18))) - 1.02;
  const float softness = .065;
  float blend = max(0., softness - abs(crown - jaw));
  float edge = min(crown, jaw) - (.25 / softness) * blend * blend;
  // A small warm aureole, plus diffraction along two axes with a fainter
  // diagonal pair. Keep these behind world geometry and the cloud layer.
  vec2 axes = abs(q);
  float ray = exp(-13. * min(axes.x,axes.y)) + .5 * exp(-10. * abs(axes.x - axes.y));
  float fringe = .64 * exp(-7.7 * max(0.,edge)) + (.29 + .46 * ray) * exp(-.56 * d);
  vec3 gold = mix(vec3(1.,.92,.52), vec3(1.,.56,.16),low);
  vec3 face = mix(vec3(1.,.996,.91), vec3(1.,.948,.67),low);
  // The jaw slopes down to screen right by 24.5 degrees. Use its axes for the whole face.
  vec2 p = mat2(.910, .414, -.414, .910) * q;
  vec2 eye = vec2(abs(p.x - .07) - .36, p.y - .105);
  float eyes = length(vec2(eye.x, 1.56 * eye.y + .56 * eye.x)) - .058;
  float beak = abs(max(abs(p.x - .05) * .94 - .6 * p.y - .14, p.y + .06)) - .018;
  face = mix(face, vec3(1.,.65,.19), low * (1. - smoothstep(-.016,.016,min(eyes,beak))));
  return mix(sky + gold * fringe * .47, face, 1. - smoothstep(-.046,.081,edge));
}`;

export const SUN_LIGHT = `  float facing = max( dot( dir, fogSunDir ), 0.0 );
  vec3 sky = reedlineSky(dir);
  bool plainMoon = !animeRealism && skySunset.y > .5;
  if (plainMoon) sky += fogSunGlow * (1.2 * pow(facing, 100.0) + 3.0 * smoothstep(0.99965, 0.9998, facing));
  sky = skyClouds(sky, dir);
  if (!plainMoon && facing > .8 && fogSunGlow.r > .0) sky = littleSun(sky, dir);`;

// Colour records are plain linear {r,g,b}. Decode authored hex once,
// using the target's own sRGB conversion, before the first frame.
export function paperSwatches(decode, palette = PAPER) {
  const { r, g, b } = decode(palette.tint);
  return {
    day: decode(palette.zenith), night: decode(palette.night), evening: decode(palette.evening),
    horizon: decode(palette.horizon), mist: decode(palette.mist), sunset: decode(palette.sunset),
    tint: [r, g, b],
  };
}

function lerpColor(out, color, t) {
  out.r += (color.r - out.r) * t;
  out.g += (color.g - out.g) * t;
  out.b += (color.b - out.b) * t;
}

// Start from this frame's untinted map colours. Both are caller-owned.
export function paintAir(air, halo, colors, daylight, dusk, palette = PAPER) {
  lerpColor(air.zenith, colors.day, palette.zenithMix);
  lerpColor(air.zenith, colors.night, 1 - daylight);
  lerpColor(air.zenith, colors.evening, palette.eveningMix * dusk);
  lerpColor(air.horizon, colors.horizon, palette.horizonMix);
  lerpColor(air.horizon, colors.mist, 1 - daylight);
  lerpColor(air.horizon, colors.sunset, dusk);
  halo[0] = air.glow[0] * (palette.glow[0] + palette.glow[1] * daylight + palette.glow[2] * dusk);
  air.glow = halo;
  air.tint = colors.tint;
  air.haze = palette.haze * daylight;
  air.rise *= palette.rise;
}

export function cloudOcclusion(xz) {
  return `  if ( cloudShadowShape.x < 0.5 ) return 1.0;
  float n = cloudDensity( ${xz} );
  return 1.0 - cloudShadowShape.w * smoothstep( cloudShadowShape.z - cloudShadowSpread.y, cloudShadowShape.z + cloudShadowSpread.y, n );`;
}
