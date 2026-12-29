import * as THREE from "three";
import { setOcclusionStencil } from "../game/occlusion-stencil.js";

// A model's lights turned to a windup's colour (content/combat/windup-tells.js
// `lights`): the painted lights of its texture (the cyan glass: green and blue
// well over red) drawn in `color`, lit (`on`, glowing over its shading) or
// dark (`on` false, the colour in shadow). The same cel material as the
// model's own (its shader hooks kept), one more program per state; a copy per
// material, colour and state, made once and shared by every model. Only
// enemies show tells: a copy is an ordinary depth blocker over the own
// player (occlusion-stencil.js), as their own materials are made at load, so
// a lit drone that falls needs no blocker copy made mid-raid.
const made = new WeakMap();
// How much of a texel is light: its green-and-blue over its red.
const LIGHT = `float tellLight = clamp( ( min( diffuseColor.g, diffuseColor.b ) - diffuseColor.r - 0.12 ) * 5.0, 0.0, 1.0 );`;
export function tellLightMaterial(material, color, on) {
  let byKey = made.get(material);
  if (!byKey) made.set(material, byKey = new Map());
  const key = `${color}|${on}`;
  let copy = byKey.get(key);
  if (copy) return copy;
  copy = material.clone();
  const prior = material.onBeforeCompile, priorKey = material.customProgramCacheKey.bind(material);
  const tint = new THREE.Color(color), glow = on ? 1 : 0;
  copy.onBeforeCompile = (shader, renderer) => {
    prior.call(material, shader, renderer);
    shader.uniforms.tellColor = { value: tint };
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 tellColor;")
      .replace("#include <map_fragment>", `#include <map_fragment>\n${LIGHT}\ndiffuseColor.rgb = mix( diffuseColor.rgb, tellColor * ${on ? "1.0" : "0.25"}, tellLight );`)
      .replace("#include <tonemapping_fragment>", `gl_FragColor.rgb = mix( gl_FragColor.rgb, tellColor, tellLight * ${glow.toFixed(1)} );\n#include <tonemapping_fragment>`);
  };
  copy.customProgramCacheKey = () => `${priorKey()}-tell-${on ? "on" : "off"}`;
  copy.userData = { ...material.userData, shared: true, lookKey: `${material.userData.lookKey ?? ""}|tell-${on}` };
  setOcclusionStencil(copy, false);
  byKey.set(key, copy);
  return copy;
}
