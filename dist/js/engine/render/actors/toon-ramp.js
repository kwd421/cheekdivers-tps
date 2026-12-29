import * as THREE from "three";

// Diffuse ramps of the shared toon shader (nilo-toon.js), one row per kind of
// surface in one texture (ZZZ / Endfield: lit, a tinted band just before the
// terminator, shallow shadow, deep shadow). Across: u = N.L * 0.5 + 0.5, times
// the shadow map. Each stop multiplies the albedo by a linear tint after
// moving its saturation (1 = as painted): the shade is the surface's own
// colour, darker and a little more saturated, not one tint for every material.
// A material picks its row by name in data (`userData.toonRamp`; a GLB
// material's extras): "skin" gives skin the warmer, redder shade the
// references draw.
// Stops: [u, [r, g, b], saturation]; rows are filled linearly between them.
export const TOON_RAMP_ROWS = Object.freeze({
  // Two clear tones (user's pick, 2026-11-29, variant C): a warm, more
  // saturated shade up to u 0.58, a thin tinted band, then lit from 0.66.
  surface: [
    [0.00, [0.55, 0.46, 0.50], 1.3],
    [0.58, [0.58, 0.49, 0.52], 1.3],
    [0.62, [0.86, 0.74, 0.70], 1.2],
    [0.66, [1, 1, 1], 1],
    [1.00, [1, 1, 1], 1],
  ],
  skin: [
    [0.00, [0.78, 0.55, 0.53], 1.2],
    [0.20, [0.79, 0.56, 0.54], 1.2],
    [0.32, [0.90, 0.72, 0.68], 1.16],
    [0.40, [0.92, 0.75, 0.70], 1.16],
    [0.48, [0.98, 0.84, 0.78], 1.18],
    [0.53, [0.99, 0.88, 0.82], 1.1],
    [0.62, [1, 1, 1], 1],
    [1.00, [1, 1, 1], 1],
  ],
  // The skin row's steps without its colour: an unpainted body (the grey
  // common body; the skin row's red shade turned grey pink).
  plain: [
    [0.00, [0.66, 0.66, 0.68], 1],
    [0.20, [0.67, 0.67, 0.69], 1],
    [0.32, [0.80, 0.80, 0.81], 1],
    [0.40, [0.82, 0.82, 0.83], 1],
    [0.48, [0.90, 0.90, 0.91], 1],
    [0.53, [0.93, 0.93, 0.94], 1],
    [0.62, [1, 1, 1], 1],
    [1.00, [1, 1, 1], 1],
  ],
  // Pale industrial paint: broad cool fill in the shade, a narrower
  // sunlit transition. Chrome and glass keep their own specular lobe.
  coated: [
    [0.00, [.24,.31,.44], 1.03],
    [0.36, [.41,.50,.65], 1.06],
    [0.54, [.61,.69,.79], 1.04],
    [0.65, [.87,.88,.89], 1],
    [1.00, [1,1,1], 1],
  ],
});
const WIDTH = 128, NAMES = Object.keys(TOON_RAMP_ROWS);
// The v coordinate a material's `userData.toonRamp` (a row name) reads; an
// unknown name falls back to "surface" (development builds say so).
export function toonRampRow(name = "surface") {
  const row = NAMES.indexOf(name);
  if (row < 0 && globalThis.__REEDLINE_DEV_API__) console.warn(`toon ramp: no row "${name}", using "surface"`);
  return (Math.max(0, row) + 0.5) / NAMES.length;
}

function fillRow(data, row, stops) {
  for (let x = 0; x < WIDTH; x++) {
    const u = x / (WIDTH - 1);
    let i = 1;
    while (i < stops.length - 1 && stops[i][0] < u) i++;
    const [u0, c0, s0] = stops[i - 1], [u1, c1, s1] = stops[i], k = Math.min(1, Math.max(0, (u - u0) / Math.max(1e-6, u1 - u0)));
    const at = (row * WIDTH + x) * 4;
    for (let c = 0; c < 3; c++) data[at + c] = Math.round(255 * (c0[c] + (c1[c] - c0[c]) * k));
    data[at + 3] = Math.round(255 * (s0 + (s1 - s0) * k) / 2); // saturation 0..2
  }
}
const data = new Uint8Array(WIDTH * NAMES.length * 4);
NAMES.forEach((name, row) => fillRow(data, row, TOON_RAMP_ROWS[name]));
export const toonRamp = new THREE.DataTexture(data, WIDTH, NAMES.length, THREE.RGBAFormat);
toonRamp.minFilter = toonRamp.magFilter = THREE.LinearFilter;
toonRamp.wrapS = toonRamp.wrapT = THREE.ClampToEdgeWrapping;
toonRamp.generateMipmaps = false;
toonRamp.userData.shared = true;
toonRamp.needsUpdate = true;
