import * as THREE from "three";

// The clouds' field (cloud-shadow.js; research 2026-12-18-toon-clouds.md):
// one 256² tiling texture made once, two layers in the manner of Horizon
// Zero Dawn's clouds (a shape noise remapped by a coverage map):
//   green  shape: inverted Worley noise in three octaves (billows), the round,
//          lumpy (cauliflower) edges of cumulus
//   red    coverage: a smooth value noise read on a far larger period, turned
//          against the shape's grid; clouds only gather where it is high
// GLSL `cloudDensity(xz)` reads both (and bends the shape's place by the
// coverage: a domain warp), so neither tile's repeat shows.
const SIZE = 256;
// Shared by the shaders (cloud-shadow.js) and the cover measure below.
export const FIELD = Object.freeze({ turn: 0.65, warp: 0.35, weight: 0.6 });

function makeRandom(seed) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}
// Inverted Worley (1 - nearest point distance), tileable, `cells` a side.
function worley(cells, random) {
  const points = Float32Array.from({ length: cells * cells * 2 }, random), out = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const fx = (x / SIZE) * cells, fy = (y / SIZE) * cells, cx = Math.floor(fx), cy = Math.floor(fy);
    let best = 9;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const gx = cx + i, gy = cy + j, k = ((((gy % cells) + cells) % cells) * cells + (((gx % cells) + cells) % cells)) * 2;
      best = Math.min(best, Math.hypot(gx + points[k] - fx, gy + points[k + 1] - fy));
    }
    out[y * SIZE + x] = 1 - Math.min(best, 1);
  }
  return out;
}
// Smooth value noise, tileable.
function valueNoise(cells, random) {
  const grid = Float32Array.from({ length: cells * cells }, random), out = new Float32Array(SIZE * SIZE);
  const smooth = (t) => t * t * (3 - 2 * t), at = (i, j) => grid[(j % cells) * cells + (i % cells)];
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const fx = (x / SIZE) * cells, fy = (y / SIZE) * cells, x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = smooth(fx - x0), ty = smooth(fy - y0);
    const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx, bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx;
    out[y * SIZE + x] = top + (bottom - top) * ty;
  }
  return out;
}

let made = null;
export function cloudField() {
  if (made) return made;
  const random = makeRandom(11);
  const octaves = [[5, 0.6], [10, 0.28], [20, 0.12]].map(([cells, weight]) => [worley(cells, random), weight]);
  const covers = [[12, 0.72], [24, 0.28]].map(([cells, weight]) => [valueNoise(cells, random), weight]);
  // Independent fine grain for close surfaces in the two spare channels.
  // Keep the original density and all its mip levels in red and green.
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let p = 0; p < SIZE * SIZE; p++) {
    let shape = 0, cover = 0;
    for (const [o, w] of octaves) shape += o[p] * w;
    for (const [o, w] of covers) cover += o[p] * w;
    data[p * 4] = Math.round(cover * 255);
    data[p * 4 + 1] = Math.round(Math.min(1, shape) * 255);
    data[p * 4 + 2] = random() * 256;
    data[p * 4 + 3] = random() * 256;
  }
  const texture = new THREE.DataTexture(data, SIZE, SIZE);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  texture.userData.shared = true;
  made = { texture, data, levels: new Map() };
  return made;
}

// The density level that leaves `cover` (0..1) of the ground in cloud for a
// map with tiles of `scale` m and coverage of `spread` m: measured once on a
// 4 km square, as the GLSL reads it (nearest texel; close enough for a share).
export function levelFor(cover, scale, spread) {
  const field = cloudField(), key = `${cover} ${scale} ${spread}`;
  if (field.levels.has(key)) return field.levels.get(key);
  const { data } = field, c = Math.cos(FIELD.turn), s = Math.sin(FIELD.turn), values = [];
  const at = (u, v, channel) => data[((((Math.floor(v * SIZE) % SIZE) + SIZE) % SIZE) * SIZE + (((Math.floor(u * SIZE) % SIZE) + SIZE) % SIZE)) * 4 + channel] / 255;
  for (let z = 0; z < 4000; z += 16) for (let x = 0; x < 4000; x += 16) {
    const cu = (x * c - z * s) / spread, cv = (x * s + z * c) / spread, coverage = at(cu, cv, 0);
    const shape = at(x / scale + (coverage - 0.5) * FIELD.warp, z / scale + (coverage - 0.5) * FIELD.warp, 1);
    values.push(coverage + (shape - 0.5) * FIELD.weight);
  }
  values.sort((a, b) => a - b);
  const level = values[Math.min(values.length - 1, Math.floor((1 - cover) * values.length))];
  field.levels.set(key, level);
  return level;
}
