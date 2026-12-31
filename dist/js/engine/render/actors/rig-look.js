import * as THREE from "three";
import { animeRealism } from "../../core/scene-look.js";

// How the scene's light and air dress a rig actor (rig-shaders.js). Its own
// toon steps (the light's direction, lit and shade tones) are its own; the
// scene gives what every other material takes from it:
// - the light's strength, and its colour (`sceneHue`; without it the
//   strength alone, so white stays white): its tones (colours as shown) are
//   lit as the shared toon shader lights a colour (nilo-toon.js: the brighter
//   of the direct lights and the sky, ambient and hemisphere, divided by pi),
//   then tone-mapped and written as every lit material is (the game's grade,
//   engine/core/color-grade.js), so a white sun of pi leaves them as drawn;
// - the scene's fog, as three lays it on its own materials (over the colour as
//   shown).
// `sceneK` (0..1) is how much of the scene it takes; a CinematicAtmosphere
// (engine/render/cinematic-atmosphere.js) lowers it while its shot dresses the
// actor itself: a tint on its colours, a rim of the sun's colour along the
// edges that face the sun (a backlit figure), and the haze (by distance from
// the camera).
// How much of the scene's light it takes in play, the one switch (compared side by side 2026-12-19):
//   "colour": the light's colour and strength, and the fog; "strength": its strength and the fog, colour
//   neutral; "none": its own colours as drawn, no fog.
export const RIG_SCENE_LIGHT = "colour"; // user 2026-12-19: "colour" for now; "strength" (whites stay white) kept to try
export const RIG_SCENE = Object.freeze({ colour: { take: 1, hue: 1 }, strength: { take: 1, hue: 0 }, none: { take: 0, hue: 0 } }[RIG_SCENE_LIGHT]);
export const RIG_LOOK = {
  uniforms: {
    animeRealism,
    lookTint: { value: new THREE.Vector3(1, 1, 1) },
    rimC: { value: new THREE.Vector3(1, 1, 1) },
    sunV: { value: new THREE.Vector3(0, .3, -1) },
    rimK: { value: 0 },
    hazeC: { value: new THREE.Vector3(1, 1, 1) },
    hazeK: { value: 0 },
    hazeNear: { value: 0 },
    hazeFar: { value: 1 },
    glowK: { value: 0 }, // how much the glowing parts shine (rig-glow.js)
    sceneK: { value: RIG_SCENE.take },
    sceneHue: { value: RIG_SCENE.hue },
    rigHighlights: { value: 0 },
  },
};
export const LOOK_VERTEX_VARYING = "\n#include <fog_pars_vertex>\nvarying vec3 W;";
// Local soft shade carried by a bone. The rig already supplies its pose
// matrix once per frame, including when the actor turns or tumbles.
export function contactShade(data) {
  const spec = data.contactShade;
  if (!spec) return null;
  const bone = data.bones.findIndex(b => b.n === spec.bone);
  if (bone < 0) return null;
  const point = { value: new THREE.Vector3() };
  return {
    pose(matrices) { point.value.fromArray(spec.at).applyMatrix4(matrices[bone]); },
    apply(part, uniforms) {
      // Only bent surfaces are already in rig space at placed().
      if (!uniforms.bendPalette || !spec.parts.includes(part.k)) return null;
      uniforms.rigShadeAt = point;
      return spec;
    },
  };
}
// The fragment piece; before it: <common>, <lights_pars_begin> (the material has `lights: true` and `fog: true`).
// lookLit(c, n): the colour `c` (as shown) under the scene's light, the world normal `n`; lookHaze(c): in the air.
export const LOOK_FRAGMENT = "uniform bool animeRealism;uniform vec3 lookTint,rimC,sunV,hazeC;uniform float rimK,hazeK,hazeNear,hazeFar,sceneK,sceneHue,rigHighlights;varying vec3 W;" +
  "\n#include <fog_pars_fragment>\n" +
  "float rigSun=1.;vec3 lookLit(vec3 c,vec3 n){vec3 v=normalize((viewMatrix*vec4(n,0.)).xyz),d=vec3(0.),a=ambientLightColor;" +
  "\n#ifdef USE_LIGHT_PROBES\na+=getLightProbeIrradiance(lightProbe,v);\n#endif\n" +
  "\n#if NUM_DIR_LIGHTS>0\nfor(int i=0;i<NUM_DIR_LIGHTS;i++)d+=directionalLights[i].color;\n#endif\n" +
  "\n#if NUM_HEMI_LIGHTS>0\nfor(int i=0;i<NUM_HEMI_LIGHTS;i++)a+=getHemisphereLightIrradiance(hemisphereLights[i],v);\n#endif\n" +
  // Clothing and hair already sample the world shadow for their cel step.
  // Give the sky more weight in that same shade. Leave the face, eyes and
  // non-field shots on their illustrated light (rigHighlights = 0).
  `
  #if NUM_DIR_LIGHTS > 0
    float facing = smoothstep(-.32,.56,dot(v,directionalLights[0].direction));
    d = mix(d, a, rigHighlights * mix(.43, .25 * (1. - facing), rigSun));
  #endif
  vec3 k=max(d,a)*RECIPROCAL_PI;
  vec3 l=sRGBTransferEOTF(vec4(c,1.)).rgb*mix(vec3(max(k.r,max(k.g,k.b))),k,sceneHue);
  vec3 excess = max(l - .68, vec3(0.));
  l -= rigHighlights * excess * excess / (.42 + excess);` +
  "\n#ifdef TONE_MAPPING\nl=toneMapping(l);\n#endif\n" +
  "return mix(c,linearToOutputTexel(vec4(l,1.)).rgb,sceneK);}" +
  "vec3 lookHaze(vec3 c){" +
  // Let the same fog chunk dress the rig and its surroundings. A cinematic
  // can still fade out the scene's air before it supplies its own haze.
  "\n#ifdef USE_FOG\ngl_FragColor.rgb=c;\n#include <fog_fragment>\nc=mix(c,gl_FragColor.rgb,sceneK);\n#endif\n" +
  "return mix(c,hazeC,hazeK*smoothstep(hazeNear,hazeFar,distance(cameraPosition,W)));}" +
  // One brief, local warm light per actor. Keep the response on the rim
  // facing it, with no new scene light or transparent pass.
  `
  #ifdef REED_RIG
    varying vec4 flashAt;
  #else
    uniform vec4 flashAt;
  #endif
  vec3 lookC(vec3 c,vec3 n){
    vec3 v=normalize(cameraPosition-W);
    float f=pow(1.-clamp(abs(dot(n,v)),0.,1.),1.6);
    c=lookLit(c,n)*lookTint+rimC*rimK*f*smoothstep(-.35,.45,dot(n,sunV));
    if(flashAt.w>0.){
      vec3 delta=flashAt.xyz-W;
      float d2=dot(delta,delta);
      float z=dot(v,delta);
      float spot=smoothstep(-.86,.22,dot(n,delta)*inversesqrt(max(d2,.001)));
      float back=(1.-smoothstep(.008,.10,d2-z*z))*smoothstep(.12,.43,-z);
      // When the flame is already in view, keep skin and cloth readable.
      spot*=1.-.64*smoothstep(-.24,.26,z);
      float k=flashAt.w*(1.-smoothstep(.44,2.4,d2))*(spot*(.22+1.85*f)+.47*back);
      vec3 warm=c*vec3(.84,.60,.39)+vec3(.55,.34,.085);
      c=mix(c,warm,min(1.,k));
    }
    return lookHaze(c);
  }`;
