import * as THREE from "three";

// How a face takes light, as a piece any character shader can use (nilo-toon.js
// toonFace; a shader of its own may take it the same way). Every input is a
// parameter: the light's direction, the head's up, the head's centre in the
// world and, as a macro, the lookup of the live shadow map.
//
// FACE_LIT (either stage): soften the turn between the two tones. A
// narrow terminator cuts across the eyes as the head turns in side light.
//   float faceLit(vec3 normal, vec3 toLight, vec3 up)
// Light and normal are laid flat on the head's level plane, so the eye dent,
// the cheek and the chin draw no shading of their own. All three in one space.
export const FACE_LIT = `float faceLit( const in vec3 normal, const in vec3 toLight, const in vec3 up ) {
  vec3 l = toLight - up * dot( toLight, up ), n = normal - up * dot( normal, up );
  float u = length( l ) < 1e-3 || length( n ) < 1e-3 ? 1.0 : dot( normalize( n ), normalize( l ) ) * 0.5 + 0.5;
  return smoothstep( 0.27, 0.59, u );
}`;

// FACE_OPEN (meant for the vertex stage): how much of the head the sun reaches
// past the world, 0..1, one value for the whole face.
//   float faceOpen(vec3 centre, vec3 toLight)   (both in the world)
// A face takes no shadow from its own wearer (helmet, brim, hair, visor, arms,
// gun): the drawings show only the band under a brim, painted in the texture
// (user 2026-12-13). A roof, a tree or a wall shades it whole. Two reads:
// - the world's still casters alone (the static shadow cache, shadow-cache.js:
//   no actor is ever in it) from the head itself, so a wall at arm's length
//   counts;
// - the live shadow map (FACE_LIVE_SHADOW) from CLEAR m toward the sun, past
//   whatever the wearer wears or holds: doors, vehicles, other actors. A scene
//   without a static cache has this one alone.
// The reads are spread over a disc the size of the head, so the value runs
// from 1 to 0 while the head crosses a shade's edge instead of jumping.
// Define FACE_LIVE_SHADOW(at) before the piece (at: a world position; 1 = lit);
// without it only the still world shades the face.
const CLEAR = 1.2, SPREAD = 0.3, TAPS = 16;
// Still casters are read from the head's lit side: its own radius toward the
// sun, so a wall it leans on does not count. The depth slack is of the cache's
// 249 m range (about 5 cm).
const SIDE = 0.3, SLACK = 0.0002;
export const FACE_OPEN = `uniform highp sampler2D faceWorldDepth;
uniform highp mat4 faceWorldMatrix;
uniform float faceWorldOn;
#ifndef FACE_LIVE_SHADOW
  #define FACE_LIVE_SHADOW( at ) 1.0
#endif
#ifndef FACE_WEIGHT
  #define FACE_WEIGHT( at ) 1.0
#endif
// One point's part of it (the same two reads, no disc): the rest of a wearer's
// body and clothes take the sun so too (rig-shaders.js). The live read moves
// only along the light, so a shade's edge on it stays where it falls.
float wornSample( const in vec3 at, const in vec3 toLight ) {
  float lit = FACE_LIVE_SHADOW( ( at + toLight * ${CLEAR.toFixed(2)} ) );
  if ( faceWorldOn > 0.5 ) {
    vec3 k = ( faceWorldMatrix * vec4( at + toLight * ${SIDE.toFixed(2)}, 1.0 ) ).xyz * 0.5 + 0.5;
    if ( all( greaterThan( k, vec3( 0.0 ) ) ) && all( lessThan( k, vec3( 1.0 ) ) ) )
      lit = min( lit, step( k.z - ${SLACK.toFixed(5)}, textureLod( faceWorldDepth, k.xy, 0.0 ).r ) );
  }
  return lit;
}
// Fade both reads at the wearer, before any offset past their own gear.
float wornOpen( const in vec3 at, const in vec3 toLight ) {
  float weight = FACE_WEIGHT( at );
  return weight > 0.0 ? mix( 1.0, wornSample( at, toLight ), weight ) : 1.0;
}
float faceOpen( const in vec3 centre, const in vec3 toLight ) {
  float weight = FACE_WEIGHT( centre );
  if ( weight <= 0.0 ) return 1.0;
  vec3 side = normalize( abs( toLight.y ) < 0.99 ? cross( vec3( 0.0, 1.0, 0.0 ), toLight ) : vec3( 1.0, 0.0, 0.0 ) ), up = cross( toLight, side );
  float open = 0.0;
  for ( int i = 0; i < ${TAPS}; i ++ ) {
    float r = sqrt( ( float( i ) + 0.5 ) / ${TAPS.toFixed(1)} ) * ${SPREAD.toFixed(2)}, a = float( i ) * 2.399963;
    open += wornSample( centre + ( side * cos( a ) + up * sin( a ) ) * r, toLight );
  }
  return mix( 1.0, open / ${TAPS.toFixed(1)}, weight );
}`;;

// FACE_OPEN on three's own live shadow map, for a vertex stage that has
// <shadowmap_pars_vertex>: faceOpen() exists where USE_SHADOWMAP is defined and
// NUM_DIR_LIGHT_SHADOWS > 0. The sun is the first light with a shadow map;
// TO_SUN, the way to it, is the depth axis of its shadow matrix.
const LIVE_READ = `float toonLiveShadow( const in vec3 at ) {
    vec4 k = directionalShadowMatrix[ 0 ] * vec4( at, 1.0 );
    k.xyz /= k.w;
    k.z += directionalLightShadows[ 0 ].shadowBias;
    if ( k.x < 0.0 || k.x > 1.0 || k.y < 0.0 || k.y > 1.0 || k.z > 1.0 ) return 1.0;
    #ifdef SHADOWMAP_TYPE_PCF
      return texture( directionalShadowMap[ 0 ], k.xyz );
    #else
      return step( k.z, texture( directionalShadowMap[ 0 ], k.xy ).r );
    #endif
  }
  #define FACE_LIVE_SHADOW( at ) toonLiveShadow( at )
  #ifdef SUN_SHADOW_FADE
    #define FACE_WEIGHT( at ) sunShadowWeight( ( directionalShadowMatrix[ 0 ] * vec4( at, 1.0 ) ).xyz )
  #endif
  ${FACE_OPEN}`;
export const FACE_OPEN_LIVE = `#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  #ifdef SHADOWMAP_TYPE_PCF
    uniform sampler2DShadow directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];
  #else
    uniform sampler2D directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];
  #endif
  ${LIVE_READ}
#endif`;
// The same for a fragment stage that has <shadowmap_pars_fragment> (the map and the shadows' values are there).
export const FACE_OPEN_LIVE_FRAGMENT = `#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];
  ${LIVE_READ}
#endif`;
export const TO_SUN = "- normalize( vec3( directionalShadowMatrix[ 0 ][ 0 ].z, directionalShadowMatrix[ 0 ][ 1 ].z, directionalShadowMatrix[ 0 ][ 2 ].z ) )";

// The uniforms of FACE_OPEN, shared by every face: put these objects
// themselves into the shader's uniforms, so a new bake reaches all.
export const faceOpenUniforms = {
  faceWorldDepth: { value: null },
  faceWorldMatrix: { value: new THREE.Matrix4() },
  faceWorldOn: { value: 0 },
};
// The static shadow cache hands over its depth and view after each bake, and
// takes them back when it goes (shadow-cache.js).
export function setFaceWorldShade(depthTexture, viewProjection) {
  faceOpenUniforms.faceWorldDepth.value = depthTexture;
  faceOpenUniforms.faceWorldMatrix.value.copy(viewProjection);
  faceOpenUniforms.faceWorldOn.value = 1;
}
export function clearFaceWorldShade(depthTexture) {
  if (faceOpenUniforms.faceWorldDepth.value !== depthTexture) return;
  faceOpenUniforms.faceWorldDepth.value = null;
  faceOpenUniforms.faceWorldOn.value = 0;
}

// The middle of a mesh's face in its rest pose (the centre of its box): the
// point whose shade the whole face takes. `mark`: the vertex attribute that is
// 1 on the face; without it every vertex the mesh draws is the face.
export function faceCentre(geometry, mark = null) {
  const { position } = geometry.attributes, { index } = geometry, marks = mark ? geometry.attributes[mark] : null;
  const box = new THREE.Box3(), point = new THREE.Vector3();
  for (let i = 0, n = index ? index.count : position.count; i < n; i++) {
    const v = index ? index.getX(i) : i;
    if (!marks || marks.getX(v) > 0.5) box.expandByPoint(point.fromBufferAttribute(position, v));
  }
  return box.isEmpty() ? null : box.getCenter(new THREE.Vector3());
}
