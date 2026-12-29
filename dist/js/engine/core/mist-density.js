import * as THREE from "three";
import { lerp, random, smooth } from "../lib/math/scalar.js";

const SIZE = 128;
export const MIST_CYCLE_SECONDS = 19;

// Seamless value noise. Store two shapes sharing the same banks in the red
// and green channels, so a single filtered fetch can animate their density.
function noise(cells, rng) {
  const values = Array.from({ length: cells * cells }, rng);
  return (x, y) => {
    const ix = Math.floor(x * cells), iy = Math.floor(y * cells);
    const nextX = (ix + 1) % cells, nextY = (iy + 1) % cells;
    const u = smooth(0, 1, x * cells - ix), v = smooth(0, 1, y * cells - iy);
    return lerp(lerp(values[iy * cells + ix], values[iy * cells + nextX], u),
      lerp(values[nextY * cells + ix], values[nextY * cells + nextX], u), v);
  };
}

export function mistDensityTexture(coverage = 0) {
  const rng = random(4901);
  const banks = noise(6, rng), wisps = noise(18, rng);
  // Lower the onset and peak together to widen the existing banks.
  const bias = coverage * 0.25;
  const data = new Uint8Array(SIZE * SIZE * 2);
  for (let phase = 0; phase < 2; phase++) {
    const swell = noise(9, rng);
    for (let row = 0; row < SIZE; row++) {
      const v = row / SIZE;
      for (let col = 0; col < SIZE; col++) {
        const u = col / SIZE;
        const density = banks(u, v) * 0.68 + wisps(u, v) * 0.12 + swell(u, v) * 0.20;
        data[(row * SIZE + col) * 2 + phase] = Math.round(smooth(0.46 - bias, 0.72 - bias, density) * 255);
      }
    }
  }
  const texture = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
