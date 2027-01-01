import * as THREE from "three";
import { RAMP_WIDTH, TOON_RAMP_ROWS, rampBytes } from "./toon-tints.js";
export { TOON_RAMP_ROWS };

const NAMES = Object.keys(TOON_RAMP_ROWS);
// The v coordinate a material's `userData.toonRamp` (a row name) reads; an
// unknown name falls back to "surface" (development builds say so).
export function toonRampRow(name = "surface") {
  const row = NAMES.indexOf(name);
  if (row < 0 && globalThis.__REEDLINE_DEV_API__) console.warn(`toon ramp: no row "${name}", using "surface"`);
  return (Math.max(0, row) + 0.5) / NAMES.length;
}

export const toonRamp = new THREE.DataTexture(rampBytes(), RAMP_WIDTH, NAMES.length, THREE.RGBAFormat);
toonRamp.minFilter = toonRamp.magFilter = THREE.LinearFilter;
toonRamp.wrapS = toonRamp.wrapT = THREE.ClampToEdgeWrapping;
toonRamp.generateMipmaps = false;
toonRamp.userData.shared = true;
toonRamp.needsUpdate = true;
