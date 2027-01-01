import * as THREE from "three";
import { fogSkyUniforms, SKY_COLOUR } from "../../engine/core/fog.js";
import { CLOUD_SKY_GLSL } from "../../engine/render/cloud-shadow.js";
import { DENSITY } from "../../engine/render/sky-paint.js";
import { SUN_EXPOSURE } from "../../engine/render/sun-shadow.js";
import { RAIN_WATER } from "../../engine/render/sunbreak.js";
import { riverPaint } from "./river-paint.js";
import { BANK, captureLayer, surfaceDetail } from "./river-passes.js";

const RIVER_PAINT = riverPaint(RAIN_WATER);
export const RIVER_SURFACE = /* glsl */ `
${SUN_EXPOSURE}
${CLOUD_SKY_GLSL}
${RIVER_PAINT}
${BANK}
${surfaceDetail("sunExposure()", "gl_FragCoord.xy")}
`;

const vertexShader = /* glsl */ `
varying vec3 vRiverWorld, vViewPosition;
varying vec2 vRiverUv;
void main() {
  vec4 p = modelMatrix * vec4(position,1.);
  vec4 view = modelViewMatrix * vec4(position,1.);
  vRiverWorld = p.xyz;
  vRiverUv = uv;
  vViewPosition = -view.xyz;
  gl_Position = projectionMatrix * view;
}
`;

const fragmentShader = /* glsl */ `
#define USE_FOG
#define RIVER_LAYER
layout(location = 1) out vec2 bedCover;
varying vec3 vRiverWorld, vViewPosition;
varying vec2 vRiverUv;
uniform sampler2D uShoreHeights;
uniform vec2 uShoreOrigin, uShoreSize;
uniform float uShoreBase, uWidth, uRiverScroll;
uniform bool uRiverDetail;
uniform vec3 uSky;
${SKY_COLOUR}
// RiverReflection prepares both mirror attachments before this draw.
#define RIVER_MIRRORED
uniform bool sunbreak;
uniform vec2 skySunset;
${DENSITY}
${RIVER_PAINT}
${BANK}
void main() {
${captureLayer("gl_FragColor", "bedCover")}
}
`;

export function riverLayer(uniforms) {
  return new THREE.ShaderMaterial({
    vertexShader, fragmentShader, toneMapped: false,
    uniforms: { ...fogSkyUniforms(), ...uniforms },
  });
}
