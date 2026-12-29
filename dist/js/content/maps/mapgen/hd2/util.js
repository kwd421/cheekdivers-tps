// The user's Helldivers-2-style map generator v10.1 (helldivers-mapgen-v10.1-for-claude.zip,
// web/src/util.js), carried over: rules, numbers and the maps it makes unchanged (docs/agents/features.md).
// Small shared helpers: seeded RNG, noise, heap, distance transform, blur.
export const N = 600;            // world grid is N x N metres, 1 m cells (was 256; see detour.js for the mission-area / out-of-bounds model)
export const BORDER = 8;         // legacy constant (kept for importers); the old 8 m border is now the circular out-of-bounds model below
// --- mission area model (sourced facts and my own choices are documented in detour.js) ---
export const CX = N / 2;                         // centre of the circular mission area
export const MISSION_R = 270;                    // MY CHOICE: radius of the playable mission circle, m. pi*144^2 = 65.2k m2 ~ the old 256x256 map (65.5k m2)
export const OOB_BAND = 30;                      // MY CHOICE: width of the walkable out-of-bounds band outside the mission circle, m
export const OOB_R = MISSION_R + OOB_BAND;       // radius where the world ends (sea / void). 168 = N/2 -> corners of the square are beyond the world edge
export const radial = (x, y) => Math.hypot(x - CX, y - CX);

export function hashStr(s) {
  s = String(s); let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export function shuffle(arr, rnd) {
  for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
  return arr;
}

// Gradient noise (Perlin-style), ~[-1,1]
export function makeNoise(seedInt) {
  const rnd = mulberry32(seedInt);
  const p = new Uint8Array(256); for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = p[i]; p[i] = p[j]; p[j] = t; }
  const perm = new Uint8Array(512); for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const gx = new Float32Array(256), gy = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const a = rnd() * Math.PI * 2; gx[i] = Math.cos(a); gy[i] = Math.sin(a); }
  const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
  function noise(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const X = xi & 255, Y = yi & 255;
    const h00 = perm[perm[X] + Y], h10 = perm[perm[X + 1] + Y], h01 = perm[perm[X] + Y + 1], h11 = perm[perm[X + 1] + Y + 1];
    const n00 = gx[h00] * xf + gy[h00] * yf, n10 = gx[h10] * (xf - 1) + gy[h10] * yf;
    const n01 = gx[h01] * xf + gy[h01] * (yf - 1), n11 = gx[h11] * (xf - 1) + gy[h11] * (yf - 1);
    const u = fade(xf), v = fade(yf);
    return (n00 + (n10 - n00) * u + (n01 + (n11 - n01) * u - (n00 + (n10 - n00) * u)) * v) * 1.41;
  }
  function fbm(x, y, oct = 4, lac = 2, gain = 0.5) {
    let a = 1, f = 1, s = 0, n = 0;
    for (let i = 0; i < oct; i++) { s += a * noise(x * f, y * f); n += a; a *= gain; f *= lac; }
    return s / n;
  }
  return { noise, fbm };
}

export class MinHeap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v; const rk = k[0], rv = v[0]; const lk = k.pop(), lv = v.pop();
    const n = k.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1; if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= lk) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = lk; v[i] = lv;
    }
    return [rk, rv];
  }
}

// Euclidean distance transform (Felzenszwalb). mask: 1 = feature. returns distance in cells.
export function edt(mask, w, h) {
  const INF = 1e20, n = Math.max(w, h);
  const f = new Float64Array(w * h), d = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) f[i] = mask[i] ? 0 : INF;
  const v = new Int32Array(n), z = new Float64Array(n + 1), col = new Float64Array(n), out = new Float64Array(n);
  function dt1(src, len) {
    let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < len; q++) {
      let s = ((src[q] + q * q) - (src[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) { k--; s = ((src[q] + q * q) - (src[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
      k++; v[k] = q; z[k] = s; z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; out[q] = (q - v[k]) * (q - v[k]) + src[v[k]]; }
  }
  for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) col[y] = f[y * w + x]; dt1(col, h); for (let y = 0; y < h; y++) d[y * w + x] = out[y]; }
  const row = new Float64Array(n);
  for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) row[x] = d[y * w + x]; dt1(row, w); for (let x = 0; x < w; x++) d[y * w + x] = Math.sqrt(out[x]); }
  const res = new Float32Array(w * h); for (let i = 0; i < w * h; i++) res[i] = d[i] > 1e9 ? 9999 : d[i];
  return res;
}

// separable box blur (in place-ish), edge clamped
export function blur(src, w, h, r, passes = 1) {
  let a = Float32Array.from(src), b = new Float32Array(w * h);
  const win = 2 * r + 1;
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) {
      let s = 0; const o = y * w;
      for (let i = -r; i <= r; i++) s += a[o + clamp(i, 0, w - 1)];
      for (let x = 0; x < w; x++) { b[o + x] = s / win; s += a[o + clamp(x + r + 1, 0, w - 1)] - a[o + clamp(x - r, 0, w - 1)]; }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) s += b[clamp(i, 0, h - 1) * w + x];
      for (let y = 0; y < h; y++) { a[y * w + x] = s / win; s += b[clamp(y + r + 1, 0, h - 1) * w + x] - b[clamp(y - r, 0, h - 1) * w + x]; }
    }
  }
  return a;
}

export function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function polyCentroid(poly) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [x0, y0] = poly[j], [x1, y1] = poly[i]; const c = x0 * y1 - x1 * y0; a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c;
  }
  a *= 0.5; if (Math.abs(a) < 1e-9) return [poly[0][0], poly[0][1]];
  return [cx / (6 * a), cy / (6 * a)];
}
export function chaikin(pts, iters = 3) {
  for (let it = 0; it < iters; it++) {
    const out = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
      out.push([x0 * 0.75 + x1 * 0.25, y0 * 0.75 + y1 * 0.25], [x0 * 0.25 + x1 * 0.75, y0 * 0.25 + y1 * 0.75]);
    }
    out.push(pts[pts.length - 1]); pts = out;
  }
  return pts;
}
