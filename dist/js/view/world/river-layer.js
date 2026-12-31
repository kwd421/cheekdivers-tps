import * as THREE from "three";
import { fogSkyUniforms, SKY_COLOUR } from "../../engine/core/fog.js";
import { CLOUD_SKY_GLSL } from "../../engine/render/cloud-shadow.js";
import { SUN_EXPOSURE } from "../../engine/render/sun-shadow.js";
import { RIVER_PAINT } from "./river-paint.js";

// The two draws and the FFT looks agree on the true wet side of the
// bank. A cut bed also ends at the edge of the strip.
const BANK = /* glsl */ `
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

// The layer stores sunlight with the cloud shade, before the dynamic
// shadow map is ready. Its alpha is view depth, or zero at a fine mark.
// Recompute where the depth disagrees (a mark, an overlap or a boundary),
// and in live shadows. Never blend a pre-rendered actor into the water.
export const RIVER_SURFACE = /* glsl */ `
${SUN_EXPOSURE}
${CLOUD_SKY_GLSL}
${RIVER_PAINT}
${BANK}
uniform sampler2D riverBase;
uniform vec2 riverScreen;
vec4 riverSurface(vec2 at, float depth) {
  float footprint = length(fwidth(vRiverWorld.xz));
  float sunlight = sunExposure();
  vec4 broad = vec4(0.);
  float refine = 1.;
  if (riverScreen.x > 0. && sunlight >= .999) {
    broad = textureLod(riverBase,gl_FragCoord.xy * riverScreen,0.);
    refine = smoothstep(.008,.65,abs(1. - broad.a / vViewPosition.z));
    float vertical = (vRiverWorld.y - cameraPosition.y) / max(.001,length(vViewPosition));
    broad.a = riverOpacity(depth,riverAcross(vertical));
    if (refine == 0.) return broad;
  }
  float grade = riverGradient(at);
  vec4 sharp = paintRiver(vRiverWorld,depth,grade,stripShore(depth,grade),footprint,sunlight);
  return mix(broad,sharp,refine);
}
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
${CLOUD_SKY_GLSL}
${RIVER_PAINT}
${BANK}
void main() {
  vec2 at = (vRiverWorld.xz - uShoreOrigin) / uShoreSize;
  float depth = vRiverWorld.y - uShoreBase - texture2D(uShoreHeights,at).r;
  float grade = riverGradient(at);
  float shore = stripShore(depth,grade);
  gl_FragColor = paintRiver(vRiverWorld,depth,grade,shore,length(fwidth(vRiverWorld.xz)),1.);
  // Keep real depth even at narrow highlights. Only the full-opacity
  // part of the ramp can shield the bed. The high sea fades separately.
  bedCover = vec2(vViewPosition.z,step(riverFullDepth,depth) * step(cameraPosition.y,30.));
  gl_FragColor.a = riverSharp ? 0. : vViewPosition.z;
}
`;

export function riverLayer(uniforms) {
  return new THREE.ShaderMaterial({
    vertexShader, fragmentShader, toneMapped: false,
    uniforms: { ...fogSkyUniforms(), ...uniforms },
  });
}
