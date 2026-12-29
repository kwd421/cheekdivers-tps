// The user's Helldivers-2-style map generator v10.1 (helldivers-mapgen-v10.1-for-claude.zip,
// web/src/gen.js (shared part)), adapted for the field (docs/agents/features.md).
import { N, MISSION_R, radial, clamp, lerp, smoothstep, makeNoise, blur } from "./util.js";
import { buildTerrain } from "./terrain5.js";
export const ROAD_HALF = 2.5;
export const SLOPE_BLOCK_DEG = 32;
export const PLANETS = {
  temperate: { name: 'Temperate', ground0: [128, 150, 92], ground1: [74, 120, 70], rock: [140, 136, 126], road: '#cbb98a', roadEdge: '#6d6048', tree: [[48, 112, 66], [92, 156, 82]], rockCol: [[120, 120, 122], [160, 158, 152]], treeDensity: 0.9, sky: '#9fc3e0' },
  desert:    { name: 'Desert',    ground0: [214, 178, 118], ground1: [190, 140, 86], rock: [150, 104, 80], road: '#e9d6a6', roadEdge: '#7a5a38', tree: [[120, 108, 60], [168, 140, 80]], rockCol: [[140, 92, 72], [190, 130, 96]], treeDensity: 0.28, sky: '#e8c9a0' },
  frozen:    { name: 'Frozen',    ground0: [226, 235, 240], ground1: [190, 208, 222], rock: [120, 132, 150], road: '#9fb0be', roadEdge: '#4d5c69', tree: [[44, 88, 84], [110, 150, 140]], rockCol: [[96, 106, 122], [140, 150, 164]], treeDensity: 0.64, sky: '#c4d8ea' },
};

const idx = (x, y) => y * N + x;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// natural (feature-free) terrain. Cached on the map because step 2 needs it to route rivers / place lakes.
// The old "hills rise toward the border" ramp is gone: the mission boundary is now invisible (SRC: HD2 has no wall), and the band outside it is "mostly flat" (SRC blitzSeeds).
export function naturalHeight(map, S) {
  if (map._nat) return map._nat;
  const nz = makeNoise(S ^ 0x4444);
  const Hb = buildTerrain(map, S, nz);

  const Hflat = blur(Hb, N, N, 18, 2);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = idx(x, y), w = smoothstep(MISSION_R - 4, MISSION_R + 8, radial(x + 0.5, y + 0.5)); Hb[i] = lerp(Hb[i], Hflat[i], w * 0.6); /* v5: OOB band keeps some natural relief */ }
  return (map._nat = { nz, Hb, Hs: blur(Hb, N, N, 9, 2), Hroad: blur(Hb, N, N, 3, 2) });
}
export function sampleH(H, x, y) {
  const fx = clamp(x - 0.5, 0, N - 1.001), fy = clamp(y - 0.5, 0, N - 1.001), x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
  return lerp(lerp(H[idx(x0, y0)], H[idx(x0 + 1, y0)], tx), lerp(H[idx(x0, y0 + 1)], H[idx(x0 + 1, y0 + 1)], tx), ty);
}
export function computeSlope(H) {
  const s = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const gx = (H[idx(Math.min(N - 1, x + 1), y)] - H[idx(Math.max(0, x - 1), y)]) / 2, gy = (H[idx(x, Math.min(N - 1, y + 1))] - H[idx(x, Math.max(0, y - 1))]) / 2;
    s[idx(x, y)] = Math.hypot(gx, gy); // tan(angle)
  }
  return s;
}
export { idx, dist };
