import * as THREE from "three";
import { PAINT_STYLE, REALISM_STYLE } from "../core/scene-look.js";
import { cloudField, levelFor, FIELD } from "./cloud-field.js";

// Clouds: their shadows sliding over the ground (the stylized games' way: a
// world-space sample of scrolling noise, with a soft penumbra, multiplied into
// the sun's light; research 2026-12-18-clouds-water-vs-engines.md) and, in a
// level camera's sky (horizon-sky.js, third person), the clouds themselves
// in the direction of the sun from their shadows. Both read one GLSL density, cloudDensity(xz)
// (the field: cloud-field.js, research 2026-12-18-toon-clouds.md): a large
// coverage noise lays out separate clouds, a billow noise gives them round,
// lumpy edges. Every toon material (nilo-toon.js) multiplies its sun shadow
// by it, so ground, grass, trees, props and actors pass under the clouds.
// One set of uniforms is shared by every program: a map turns it on and
// tunes it (setCloudShadow), the renderer moves it.
//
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

export const cloudShadowUniforms = {
  cloudShadowMap: { value: null },
  // x: on (0/1), y: 1/scale, z: the density a cloud starts at, w: strength.
  cloudShadowShape: { value: new THREE.Vector4(0, 1 / 160, 0.6, 0.55) },
  // xy: the billow noise's slide, zw: the coverage noise's (their tile units).
  cloudShadowSlide: { value: new THREE.Vector4() },
  // x: 1/spread, y: the shadow edge's half width.
  cloudShadowSpread: { value: new THREE.Vector2(1 / 900, 0.006) },
};
// The drawn clouds' own: x: height m, y: rim m, z: reach m, w: bend; the lit and the
// shaded colour; the sun's direction (the sky sets it from the scene's sun).
export const cloudSkyUniforms = {
  skySunset: { value: new THREE.Vector2(1, 0) }, // daylight and moon, shared with the sky in the water
  cloudSkyLayer: { value: new THREE.Vector4(160, 8, 1000, 0) },
  cloudSkyLight: { value: new THREE.Color(1, 1, 1) },
  cloudSkyShade: { value: new THREE.Color(0.7, 0.75, 0.84) },
  cloudSkySun: { value: new THREE.Vector3(0, 1, 0) },
};

const f = (v) => v.toFixed(5);
// Density at a world place: the coverage (red, turned and on the far larger
// tile) plus the billows (green), whose place the coverage bends.
const DENSITY = `uniform sampler2D cloudShadowMap;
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
export const CLOUD_SKY_GLSL = `${DENSITY}
${REALISM_STYLE}${PAINT_STYLE}
uniform vec2 skySunset;
uniform vec3 cloudSkyLight, cloudSkyShade, cloudSkySun;
float cloudCut( float n ) {
  float w = max( fwidth( n ), 1e-4 );
  return smoothstep( cloudShadowShape.z - w, cloudShadowShape.z + w, n );
}
// A filtered reflection can reconstruct an edge from the cloud cover
// before the atmospheric fade. The ordinary dome still takes the RGB result.
vec3 skyClouds( vec3 sky, vec3 dir, out float cover ) {
  cover = 0.;
  if ( cloudShadowShape.x < 0.5 || dir.y < 0.01 ) return sky;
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
      vec3 cloudBase = mix(vec3(.362,.535,.858), vec3(.732,.826,.965), bank);
      light = mix(cloudBase,vec3(1.,.986,.916),rimLight) + .058 * fine.y;
    }
    float day = skySunset.x, twilight = 4. * day * (1. - day);
    light *= mix(vec3(.009,.035,.153),vec3(1.),day);
    light += twilight * vec3(.45,.13,.008) * (volume * .68 + silver);
    if (gouache) light += twilight * vec3(.128,.018,.065);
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

const PARS = `${DENSITY}
varying vec2 vCloudShadowXZ;
float cloudShade() {
  if ( cloudShadowShape.x < 0.5 ) return 1.0;
  float n = cloudDensity( vCloudShadowXZ );
  return 1.0 - cloudShadowShape.w * smoothstep( cloudShadowShape.z - cloudShadowSpread.y, cloudShadowShape.z + cloudShadowSpread.y, n );
}`;
const VERTEX_PARS = "varying vec2 vCloudShadowXZ;";
// The vertex's world place, as three's worldpos_vertex finds it.
const VERTEX = `{
  vec4 cloudWorld = vec4( transformed, 1.0 );
  #ifdef USE_BATCHING
    cloudWorld = batchingMatrix * cloudWorld;
  #endif
  #ifdef USE_INSTANCING
    cloudWorld = instanceMatrix * cloudWorld;
  #endif
  vCloudShadowXZ = ( modelMatrix * cloudWorld ).xz;
}`;

// Adds the cloud shadow to a toon shader being compiled: `lightLine` is the
// line that sets the sun's shadow (niloShadow); the clouds multiply it.
export function shadeWithClouds(shader, lightLine) {
  Object.assign(shader.uniforms, cloudShadowUniforms);
  shader.uniforms.cloudSkyLayer = cloudSkyUniforms.cloudSkyLayer;
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", `#include <common>\n${VERTEX_PARS}`)
    .replace("#include <fog_vertex>", `#include <fog_vertex>\n${VERTEX}`);
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", `#include <common>\n${PARS}`)
    .replace(lightLine, `${lightLine}\n    niloShadow *= cloudShade();`);
}

let current = null;
// Turns the clouds on with a map's data, or off (false / undefined).
export function setCloudShadow(data) {
  current = data ? { ...CLOUD_SHADOW_DEFAULTS, ...data } : null;
  const { cloudShadowMap, cloudShadowShape, cloudShadowSpread } = cloudShadowUniforms;
  if (!current) { cloudShadowShape.value.x = 0; return; }
  cloudShadowMap.value = cloudField().texture;
  cloudShadowShape.value.set(1, 1 / current.scale, levelFor(current.cover, current.scale, current.spread), current.strength);
  cloudShadowSpread.value.set(1 / current.spread, current.soft / 2);
  cloudSkyUniforms.cloudSkyLayer.value.set(current.height, current.rim, current.reach, current.bend);
  cloudSkyUniforms.cloudSkyLight.value.set(current.light);
  cloudSkyUniforms.cloudSkyShade.value.set(current.shade);
}

// Moves the clouds to where they are `seconds` into the map: each noise by
// the wind's metres in its own tile units, kept within one tile.
export function slideCloudShadow(seconds) {
  if (!current) return;
  const [x, z] = current.wind, length = Math.hypot(x, z) || 1, along = current.speed * seconds;
  const dx = (x / length) * along, dz = (z / length) * along, c = Math.cos(FIELD.turn), s = Math.sin(FIELD.turn);
  cloudShadowUniforms.cloudShadowSlide.value.set(-((dx / current.scale) % 1), -((dz / current.scale) % 1),
    -(((dx * c - dz * s) / current.spread) % 1), -(((dx * s + dz * c) / current.spread) % 1));
}
