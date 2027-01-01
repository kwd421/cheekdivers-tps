import * as THREE from "three";
import { CLEARING } from "./sunbreak.js";
import { PAINT_STYLE, REALISM_STYLE, sunbreak } from "../core/scene-look.js";
import { cloudField, levelFor } from "./cloud-field.js";
import { cloudSlide } from "./cloud-noise.js";
import { CLOUD_SHADOW_DEFAULTS, DENSITY, cloudSky, cloudOcclusion } from "./sky-paint.js";
export { CLOUD_SHADOW_DEFAULTS };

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
  sunbreak,
  skySunset: { value: new THREE.Vector2(1, 0) }, // daylight and moon, shared with the sky in the water
  cloudSkyLayer: { value: new THREE.Vector4(160, 8, 1000, 0) },
  cloudSkyLight: { value: new THREE.Color(1, 1, 1) },
  cloudSkyShade: { value: new THREE.Color(0.7, 0.75, 0.84) },
  cloudSkySun: { value: new THREE.Vector3(0, 1, 0) },
};

export const CLOUD_SKY_GLSL = cloudSky(REALISM_STYLE + PAINT_STYLE, CLEARING);

const PARS = `${DENSITY}
varying vec2 vCloudShadowXZ;
float cloudShade() {
${cloudOcclusion("vCloudShadowXZ")}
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
  cloudSlide(cloudShadowUniforms.cloudShadowSlide.value, current, seconds);
}
