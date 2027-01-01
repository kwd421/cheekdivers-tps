import * as THREE from "three";
import { LINEAR_LUMA } from "../render/surface-light.js";

// The game-wide colour grade (one look for every map; a map's own mood,
// fog and mist stay in scene-look.js, applied after it). Without a post pass: three's tone-mapping step is the
// last thing every tone-mapped draw does, so the grade goes there (ACES, then
// lift / gain / saturation): every material, batch, effect and shader that
// includes <tonemapping_fragment> takes it, with no extra full-screen pass.
// The grade is compiled in (three caches programs by their parameters, not
// the chunk text): install it before the first draw and keep it for the page.
const LUMA = `vec3(${LINEAR_LUMA.join(", ")})`;
const v3 = (a) => `vec3(${a.map((x) => Number(x).toFixed(5)).join(", ")})`;
let installed = null;
// No grade given (the editor, tools): ACES alone.
const NONE = { lift: [0, 0, 0], gain: [1, 1, 1], saturation: 1 };

export function installColorGrade(renderer, grade = NONE) {
  renderer.toneMapping = THREE.CustomToneMapping;
  if (installed) return installed;
  const { lift, gain, saturation, toneMap = "aces" } = grade;
  const identity = toneMap === "aces" && saturation === 1 && gain.every((x) => x === 1) && lift.every((x) => x === 0);
  // "none": no curve, the light budget (grade.light) keeps a lit surface at its colour.
  const curve = toneMap === "none" ? "saturate( toneMappingExposure * color )" : "ACESFilmicToneMapping( color )";
  // Saturating past 1 can push a channel ACES left at 0 below 0 (NaN in
  // the sRGB encode on ANGLE): the result is clamped. The identity grade is
  // ACES itself, the same arithmetic as before.
  const body = identity ? "return ACESFilmicToneMapping( color );" : `color = ${curve};
  vec3 grey = vec3( dot( color, ${LUMA} ) );
  color = mix( grey, color, ${Number(saturation).toFixed(5)} );
  color = color * ${v3(gain)};
  return saturate( color + ${v3(lift)} * ( 1.0 - color ) );`;
  THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
    "vec3 CustomToneMapping( vec3 color ) { return color; }",
    `vec3 CustomToneMapping( vec3 color ) {
  ${body}
}`);
  installed = grade;
  return installed;
}
