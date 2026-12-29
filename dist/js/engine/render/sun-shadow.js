import * as THREE from "three";

// An orthographic sun gives us three perpendicular axes in shadow UVZ.
// Scale depth to the same world units as XY: the fade stays round even at
// sunset. The cached depth blit can slide the camera along the light, so
// use the live matrix for the focus depth, not the middle of the Z range.
// Three shares a plain-object uniform across its material clones (fog.js).
const reach = { x: 0, y: 0, z: 0 };
export function setSunShadowFade(shadow, focus) {
  if (!shadow) { reach.x = reach.y = 0; return; }
  const { camera, matrix: { elements: m } } = shadow;
  reach.x = 2;
  reach.y = (camera.far - camera.near) / camera.right;
  reach.z = m[2] * focus.x + m[6] * focus.y + m[10] * focus.z + m[14];
}

// Fade the occlusion, before lighting and tone mapping. Leave room at the
// edge for PCF taps and the normal bias even on the smallest shadow map.
const WEIGHT = `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  #define SUN_SHADOW_FADE
  uniform vec3 sunShadowReach;
  float sunShadowWeight( vec3 uvz ) {
    vec3 d = vec3( ( uvz.xy - 0.5 ) * sunShadowReach.x, ( uvz.z - sunShadowReach.z ) * sunShadowReach.y );
    return 1.0 - smoothstep( 0.61 * 0.61, 0.98 * 0.98, dot( d, d ) );
  }
#endif
`;

// Nilo toon also keeps its own copy of the directional light loop.
export function fadeSunLight(source) {
  if (!THREE.UniformsLib.lights.sunShadowReach) return source;
  return source.replace(/(directionalLight(?:Shadow)?\.shadowIntensity),/,
    "$1 * sunShadowWeight( vDirectionalShadowCoord[ i ].xyz ),");
}

export function installSunShadowFade() {
  if (THREE.UniformsLib.lights.sunShadowReach) return;
  for (const uniforms of [THREE.UniformsLib.lights, ...Object.values(THREE.ShaderLib).map(s => s.uniforms)])
    if (uniforms?.directionalShadowMatrix) uniforms.sunShadowReach = { value: reach };
  const chunks = THREE.ShaderChunk;
  chunks.shadowmap_pars_vertex += WEIGHT;
  // Skip the PCF kernel entirely outside the feather, including the corners.
  chunks.shadowmap_pars_fragment = chunks.shadowmap_pars_fragment.replaceAll(
    "bool frustumTest = inFrustum &&", "bool frustumTest = shadowIntensity > 0.0 && inFrustum &&") + WEIGHT;
  chunks.lights_fragment_begin = fadeSunLight(chunks.lights_fragment_begin);
  chunks.shadowmask_pars_fragment = fadeSunLight(chunks.shadowmask_pars_fragment);
}
