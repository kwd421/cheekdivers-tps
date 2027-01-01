// Linear sRGB chromaticities. The host supplies a primary light, its
// visibility, indirect irradiance and a linear colour before output encoding.
export const LINEAR_LUMA = [0.2126, 0.7152, 0.0722];
export const GROUND_WRAP = `    float lit = (0.19 + 0.48 * smoothstep( -0.52, 0.55, facing )
      + 0.32 * smoothstep( 0.27, 0.40, facing ) + 0.17 * smoothstep( 0.71, 0.88, facing )) * niloShadow;`;
export const GROUND_BOUNCE = `    bounce = mix(bounce, vec3(luminance(bounce)), .18);`;

export const lookTint = `  float luma = dot(rgb, vec3(${LINEAR_LUMA.join(", ")}));
  float headroom = min(luma, 1.0 - luma);
  float tone = 2.0 * luma - 1.0;
  vec3 tint = sceneLookMid + max(-tone, 0.0) * sceneLookShadows + max(tone, 0.0) * sceneLookHighlights;
  // The hue offsets have zero luminance and are bounded by headroom.
  // Mixing these colors therefore preserves luminance without channel clipping.
  vec3 graded = mix(vec3(luma), rgb, sceneLookSaturation) + headroom * tint;`;

export function skyLift(output) {
  return `
  float shade = 1.0 - smoothstep(0.0, 0.18, luma);
  float gain = 1.0 + sceneLookCurve.w * (1.0 - luma);
  #ifdef TOON_REALISM
    // The additive sky already fills the darks. Retain the occlusion at
    // roots and under overhangs, with room for reflected sun on metal.
    if (animeRealism) { shade *= .21; gain = 1.; }
  #endif
  ${output} = clamp(graded * gain + sceneLookCurve.rgb * shade, 0.0, 1.0);
`;
}
