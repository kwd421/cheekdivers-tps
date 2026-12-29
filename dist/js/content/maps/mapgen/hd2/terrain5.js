// 1 m cells. Broad walkable relief is eroded independently of the hard
// bedrock. The latter has a narrow, steep face even at the edge of a grove.
// See docs/level-design/tps-field-reference.md for the gameplay references.
import { N, CX, MISSION_R, radial, mulberry32, clamp, lerp, smoothstep, edt, blur } from "./util.js";
import { reserveSites, travelLegs } from "./sites10.js";
const idx = (x, y) => y * N + x;
export const TIER_NAMES = ['Bottom_Flat', 'Low', 'Middle', 'High'];
export const TPARAMS = {
  macroAmp: 26, macroWave: 430, warpAmp: 45, warpWave: 260,
  ridgeAmp: 20, ridgeWave: 230, ridgeOct: 5,
  scarpAmp: [18, 22], scarpPeriod: [170, 230], scarpFace: [10, 24], scarpWarp: 95, scarpMaskWave: 260,
  // Foot-scale folds interrupt sight between plots. Grade and erode these
  // with the rest of the soil, before stamping ramps, water and roads.
  detailAmp: [7.8, 2.6, .40], detailWave: [66, 35, 16], damp: 5,
  drops: 0.16, dropLife: 32, inertia: 0.06, capacity: 5, minSlope: 0.01, erodeK: 0.28, depositK: 0.3, evap: 0.015, gravity: 4, brushR: 3,
  talusDeg: 52, thermalIters: 4,
  walkDeg: 32,
};
// Musgrave ridged multifractal (Texturing & Modeling, ch. 16 style): offset - |n|, squared, weighted by the previous octave
function ridged(nz, x, y, oct) {
  let sum = 0, f = 1, w = 1, amp = 1, norm = 0; const offset = 1.0, gain = 2.0;
  for (let i = 0; i < oct; i++) {
    let s = offset - Math.abs(nz.noise(x * f + i * 17.3, y * f - i * 9.1)); s *= s; s *= w;
    w = clamp(s * gain, 0, 1); sum += s * amp; norm += amp; amp *= 0.5; f *= 2.03;
  }
  return sum / norm;
}
function grid(fn) { const a = new Float32Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) a[idx(x, y)] = fn(x + 0.5, y + 0.5); return a; }
function gradAt(H, i) { const x = i % N, y = (i / N) | 0; return [(H[idx(Math.min(N - 1, x + 1), y)] - H[idx(Math.max(0, x - 1), y)]) / 2, (H[idx(x, Math.min(N - 1, y + 1))] - H[idx(x, Math.max(0, y - 1))]) / 2]; }
const gradMag = (H, i) => { const g = gradAt(H, i); return Math.hypot(g[0], g[1]); };

export function slopeFlood(H, x0, y0, rLim = MISSION_R) {
  const tl = Math.tan(TPARAMS.walkDeg * Math.PI / 180), seen = new Uint8Array(N * N), q = new Int32Array(N * N); let h = 0, t = 0;
  const s = idx(Math.floor(x0), Math.floor(y0)); seen[s] = 1; q[t++] = s;
  while (h < t) { const c = q[h++], x = c % N, y = (c / N) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; if (xx < 1 || yy < 1 || xx >= N - 1 || yy >= N - 1) continue; const k = idx(xx, yy);
      if (seen[k] || radial(xx + 0.5, yy + 0.5) >= rLim) continue; if (Math.abs(H[k] - H[c]) > tl) continue; seen[k] = 1; q[t++] = k; } }
  return seen;
}

// particle hydraulic erosion (Beyer 2015 algorithm, as popularised by S. Lague)
function erode(H, S, mask) {
  const P = TPARAMS, rnd = mulberry32(S ^ 0xe0e0), R = P.brushR, brush = [];
  let wsum = 0; for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) { const d = Math.hypot(dx, dy); if (d <= R) { const w = 1 - d / R; brush.push([dx, dy, w]); wsum += w; } }
  // Droplets stay at least R cells from the edge. Retain the exact order
  // and double precision of the brush, computing its offsets just once.
  const offsets = Int32Array.from(brush, ([dx, dy]) => dy * N + dx);
  const weights = Float64Array.from(brush, b => b[2] / wsum);
  const hg = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), u = x - xi, v = y - yi, i = idx(xi, yi);
    const a = H[i], b = H[i + 1], c = H[i + N], d = H[i + N + 1];
    return [a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v, (b - a) * (1 - v) + (d - c) * v, (c - a) * (1 - u) + (d - b) * u]; };
  const n = Math.floor(N * N * P.drops);
  for (let k = 0; k < n; k++) {
    let x = 4 + rnd() * (N - 9), y = 4 + rnd() * (N - 9); if (!mask[idx(Math.floor(x), Math.floor(y))]) continue;
    let dx = 0, dy = 0, sp = 1, water = 1, sed = 0;
    for (let life = 0; life < P.dropLife; life++) {
      const xi = Math.floor(x), yi = Math.floor(y), u = x - xi, v = y - yi; const [h0, gx, gy] = hg(x, y);
      dx = dx * P.inertia - gx * (1 - P.inertia); dy = dy * P.inertia - gy * (1 - P.inertia); const L = Math.hypot(dx, dy); if (L < 1e-9) break; dx /= L; dy /= L;
      const nx = x + dx, ny = y + dy; if (nx < R || ny < R || nx >= N - R - 1 || ny >= N - R - 1) break;
      const dh = hg(nx, ny)[0] - h0, cap = Math.max(-dh, P.minSlope) * sp * water * P.capacity;
      if (sed > cap || dh > 0) { // deposit (fill pits first)
        const amt = dh > 0 ? Math.min(dh, sed) : (sed - cap) * P.depositK; sed -= amt; const i = idx(xi, yi);
        H[i] += amt * (1 - u) * (1 - v); H[i + 1] += amt * u * (1 - v); H[i + N] += amt * (1 - u) * v; H[i + N + 1] += amt * u * v;
      } else { const amt = Math.min((cap - sed) * P.erodeK, -dh);
        const centre = idx(xi, yi);
        for (let b = 0; b < offsets.length; b++) {
          const j = centre + offsets[b], e = Math.min(amt * weights[b], H[j] + 1e3);
          H[j] -= e;
          sed += e;
        }
      }
      sp = Math.sqrt(Math.max(0, sp * sp + dh * P.gravity)); water *= 1 - P.evap; x = nx; y = ny;
    }
  }
}
// thermal weathering: material above the talus angle slides to the lowest neighbour (talus fans under scarps)
function thermal(H, mask) {
  const T = Math.tan(TPARAMS.talusDeg * Math.PI / 180); const d = new Float32Array(N * N);
  for (let it = 0; it < TPARAMS.thermalIters; it++) { d.fill(0);
    for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) { const i = idx(x, y); if (!mask[i]) continue; let best = -1, bd = 0;
      for (const k of [i + 1, i - 1, i + N, i - N]) { const dd = H[i] - H[k]; if (dd > bd) { bd = dd; best = k; } }
      if (bd > T) { const m = (bd - T) * 0.25; d[i] -= m; d[best] += m; } }
    for (let i = 0; i < N * N; i++) H[i] += d[i]; }
}

// The old geometric prototypes remain available by explicit override.
export const ARCHETYPES = ['cuesta', 'caldera', 'canyon', 'plateaus', 'rolling'];
export function pickArchetype(S, planet, override) {
  return ARCHETYPES.includes(override) ? override : 'massif';
}
// cap-rock + talus face profile: tt = 0 at the crest, 1 at the foot -> height fraction 1..0
const faceProf = tt => 1 - (0.72 * smoothstep(0.02, 0.42, tt) + 0.28 * smoothstep(0.3, 1, tt));
// noise sampled on a circle -> periodic in angle
const angN = (nz, a, k, off) => nz.fbm(Math.cos(a) * k + off, Math.sin(a) * k - off, 3);
const angDist = (a, b) => { let d = Math.abs(a - b) % (Math.PI * 2); return d > Math.PI ? Math.PI * 2 - d : d; };

export function buildTerrain(map, S, nz) {
  const P = TPARAMS, rnd = mulberry32(S ^ 0x5151), nz2 = { noise: (x, y) => nz.noise(x + 311.7, y - 177.3), fbm: (x, y, o) => nz.fbm(x + 311.7, y - 177.3, o) };
  const arch = pickArchetype(S, map.planet, map.archOverride || globalThis.__ARCH);
  const vr = mulberry32(S ^ 0x7a11); // per-seed variation (MINE bounds)
  const vary = { relief: lerp(0.85, 1.15, vr()), sharp: lerp(1.1, 1.8, vr()), veg: lerp(0.6, 1.4, vr()), boulder: lerp(0.80, 1.20, vr()) };
  const AW = { massif: { macro: 0.61, ridge: 0.20 }, cuesta: { macro: 1, ridge: 1 }, caldera: { macro: 0.4, ridge: 0.4 }, canyon: { macro: 0.45, ridge: 0.45 }, plateaus: { macro: 0.55, ridge: 0.35 }, rolling: { macro: 1.05, ridge: 0.35 } }[arch];
  // warped coordinates
  const WX = grid((x, y) => P.warpAmp * nz.fbm(x / P.warpWave + 5.2, y / P.warpWave + 1.3, 3)), WY = grid((x, y) => P.warpAmp * nz.fbm(x / P.warpWave - 3.7, y / P.warpWave + 8.1, 3));
  const macro = grid((x, y) => { const i = idx(Math.floor(x), Math.floor(y)); return P.macroAmp * AW.macro * vary.relief * nz.fbm((x + WX[i]) / P.macroWave + 20, (y + WY[i]) / P.macroWave, 4); });
  const high = grid((x, y) => smoothstep(-0.25, 0.35, nz2.fbm(x / 380 + 4, y / 380 - 2, 3)));
  const ridge = grid((x, y) => { const i = idx(Math.floor(x), Math.floor(y)); return ridged(nz2, (x + WX[i]) / P.ridgeWave, (y + WY[i]) / P.ridgeWave, P.ridgeOct); });
  const th = rnd() * Math.PI * 2, ux = Math.cos(th), uy = Math.sin(th), per = lerp(P.scarpPeriod[0], P.scarpPeriod[1], rnd()), amp = lerp(P.scarpAmp[0], P.scarpAmp[1], rnd()) * vary.relief, ph = rnd();
  const keys = [map.D, map.E, map.O];
  const archInfo = { name: arch };
  let struct;
  let massif = null;
  const peaks = [];
  if (arch === 'massif') {
    // v8 HD2-style blocker massifs: clusters of Voronoi cells (Blocker_General / blocker_mountain zones) carve the mission circle into
    // pockets, passes and flanking valleys. Cell clusters are grown per layout mode, the raster mask is blurred + noise-thresholded
    // so the outline is organic (never a cell polygon), then turned into steep crag walls, jagged tops and walkable shelves beside them.
    const mr = mulberry32(S ^ 0x3a55), cells = map.cells, inside = c => radial(c.c[0], c.c[1]) < MISSION_R - 6;
    const keyC = [map.D, map.E, map.O, ...(map._hubs || [])];
    map.plots = reserveSites(map, S, macro);
    const { sites } = map.plots;
    const banned = new Set(); for (const q of sites) for (const c of cells) if (Math.hypot(q.cx - c.c[0], q.cy - c.c[1]) < q.clearance + 20) banned.add(c.id); for (const c of cells) if (keyC.some((k, j) => Math.hypot(k.c[0] - c.c[0], k.c[1] - c.c[1]) < (j < 3 ? 78 : 50))) banned.add(c.id);
    const modes = ['central', 'islands', 'ridges', 'highland'], mode = modes[Math.floor(mr() * modes.length)];
    const pick = new Set(), can = c => inside(c) && !banned.has(c.id) && !pick.has(c.id);
    const area = cells.filter(inside).length;
    const target = Math.round(area * lerp(.038, .057, mr()) * (mode === 'islands' ? 1.25 : 1));
    const grow = (seed, n, dir) => { const fr = [seed]; pick.add(seed.id); let k = 1;
      while (k < n && fr.length) { const base = fr[Math.floor(mr() * fr.length)]; const opts = base.nb.map(j => cells[j]).filter(can); if (!opts.length) { fr.splice(fr.indexOf(base), 1); continue; }
        // Draw one jitter per neighbour. A random sort comparator changes
        // the world with the browser engine's choice of sort algorithm.
        let best = -Infinity, choice;
        for (const c of opts) {
          const alignment = dir ? Math.abs((c.c[0] - base.c[0]) * dir[0] + (c.c[1] - base.c[1]) * dir[1]) : 0;
          const score = alignment + mr() * 25;
          if (score > best) { best = score; choice = c; }
        }
        pick.add(choice.id); fr.push(choice); k++;
      }
      return k;
    };
    const freeCells = () => cells.filter(can);
    if (mode === 'central') { const cen = freeCells().filter(c => radial(c.c[0], c.c[1]) < 110); const a0 = mr() * 6.283; if (cen.length) grow(cen[Math.floor(mr() * cen.length)], Math.round(target * 0.7), [Math.cos(a0), Math.sin(a0)]);
      for (let s = 0; s < 3 && pick.size < target; s++) { const f = freeCells(); if (f.length) grow(f[Math.floor(mr() * f.length)], 2 + Math.floor(mr() * 2)); } }
    else if (mode === 'islands') { for (let s = 0; s < 14 && pick.size < target * 0.8; s++) { const f = freeCells().filter(c => !c.nb.some(j => pick.has(j))); if (!f.length) break; grow(f[Math.floor(mr() * f.length)], 1 + Math.floor(mr() * 3)); } }
    else if (mode === 'ridges') { for (let r = 0; r < 4 && pick.size < target; r++) { const f = freeCells().filter(c => radial(c.c[0], c.c[1]) > 60 && radial(c.c[0], c.c[1]) < 200); if (!f.length) break; let c = f[Math.floor(mr() * f.length)], hd = mr() * 6.283;
        for (let s = 0; s < 8 && c; s++) { if (mr() > 0.18 || s === 0) pick.add(c.id); hd += (mr() - 0.5) * 0.9; const nx = c.nb.map(j => cells[j]).filter(can).sort((a, b) => -((b.c[0] - c.c[0]) * Math.cos(hd) + (b.c[1] - c.c[1]) * Math.sin(hd)) + ((a.c[0] - c.c[0]) * Math.cos(hd) + (a.c[1] - c.c[1]) * Math.sin(hd))); c = nx[0]; } } }
    else { const a0 = mr() * 6.283; for (let r = 0; r < 3 && pick.size < target; r++) { const f = freeCells().filter(c => radial(c.c[0], c.c[1]) > 120); if (!f.length) break; grow(f[Math.floor(mr() * f.length)], Math.round(target / 3), [Math.cos(a0 + r * 2.1 + Math.PI / 2), Math.sin(a0 + r * 2.1 + Math.PI / 2)]); } }
    // A second, offset spur is allowed on long traverses. Each leaves
    // two exposed flanks and still passes the existing connectivity check.
    const spans=travelLegs(map), spurs=[];
    for (const [from, to] of spans) {
      const dx = to[0] - from[0], dy = to[1] - from[1];
      const length = Math.hypot(dx, dy);
      let best, score = 0;
      for (let s = 40; s < length - 40; s += 10) {
        const x = from[0] + dx * s / length, y = from[1] + dy * s / length;
        const c = cells[map.cellOf[idx(Math.floor(x), Math.floor(y))]];
        if (pick.has(c.id)) { best = null; break; }
        if (!can(c) || c.nb.some(j => pick.has(j))) continue;
        const room = Math.min(s, length - s) - Math.hypot(c.c[0] - x, c.c[1] - y);
        if (room > score) { score = room; best = c; }
      }
      if (best && score>33) spurs.push({cell:best,score});
    }
    const taken=[];
    for (const {cell} of spurs.sort((a,b)=>b.score-a.score)) {
      if (taken.some(p=>Math.hypot(cell.c[0]-p.c[0],cell.c[1]-p.c[1])<110)) continue;
      pick.add(cell.id); taken.push(cell);
      if (taken.length===(map.stronghold ? 3 : 1)) break;
    }
    // no enclosed pockets: every free cell inside the circle must connect to the drop cell over free cells
    for (let guard = 0; guard < 40; guard++) { const seen = new Set([map.D.id]), q = [map.D]; while (q.length) { const c = q.pop(); for (const j of c.nb) { const d = cells[j]; if (!seen.has(j) && inside(d) && !pick.has(j)) { seen.add(j); q.push(d); } } }
      const orphan = cells.find(c => inside(c) && !pick.has(c.id) && !seen.has(c.id)); if (!orphan) break; const nbm = orphan.nb.filter(j => pick.has(j)); if (!nbm.length) break; pick.delete(nbm[Math.floor(mr() * nbm.length)]); }
    // raster mask -> blurred + noise threshold -> organic outline
    const m0 = new Float32Array(N * N); for (let i = 0; i < N * N; i++) m0[i] = pick.has(map.cellOf[i]) ? 1 : 0;
    const mb = blur(m0, N, N, 13, 2), mask = new Uint8Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = idx(x, y); const v = mb[i] + 0.28 * nz.fbm(x / 46 + 17, y / 46 - 5, 3) + 0.12 * nz.fbm(x / 14 - 3, y / 14 + 9, 2); mask[i] = v > 0.52 && radial(x + .5, y + .5) < MISSION_R - 10 + 8 * nz.fbm(x / 30 + 4, y / 30, 2) ? 1 : 0; }
    for (const k of keyC) for (let y = Math.max(0, Math.floor(k.c[1] - 60)); y < Math.min(N, k.c[1] + 60); y++) for (let x = Math.max(0, Math.floor(k.c[0] - 60)); x < Math.min(N, k.c[0] + 60); x++) if (Math.hypot(x - k.c[0], y - k.c[1]) < 46) mask[idx(x, y)] = 0;
    for (const q of sites) for (let y = Math.max(0, Math.floor(q.cy - q.clearance - 14)); y < Math.min(N, q.cy + q.clearance + 14); y++) for (let x = Math.max(0, Math.floor(q.cx - q.clearance - 14)); x < Math.min(N, q.cx + q.clearance + 14); x++) if (Math.hypot(x - q.cx, y - q.cy) < q.clearance + 12) mask[idx(x, y)] = 0;
    const inv = new Uint8Array(N * N); for (let i = 0; i < N * N; i++) inv[i] = mask[i] ? 0 : 1;
    const dIn = edt(inv, N, N), dOut = edt(mask, N, N); // dIn: inside distance to the wall, dOut: outside distance
    // Several offset brows, with a long back slope and a shorter flank.
    // Take the maximum so two hills cannot add up into a needle.
    const hr = mulberry32(S ^ 0x9e11), count = hr() < .55 ? 5 : 7;
    // Face a long, climbable shoulder along one flank. Approaching from
    // the reverse slope trades speed for an overlook of the road below.
    for (const [a,b] of [...spans].sort(([a,b],[c,d])=>Math.hypot(c[0]-d[0],c[1]-d[1])-Math.hypot(a[0]-b[0],a[1]-b[1]))) {
      const dx=b[0]-a[0], dy=b[1]-a[1], length=Math.hypot(dx,dy);
      const first=hr()<.5 ? -1 : 1;
      for (const side of [first,-first]) {
        const cos=side*dx/length, sin=side*dy/length;
        const cx=(a[0]+b[0])/2-sin*26, cy=(a[1]+b[1])/2+cos*26;
        if (radial(cx,cy)>MISSION_R-54 || dOut[idx(Math.floor(cx),Math.floor(cy))]<26 ||
          keys.some(k=>Math.hypot(k.c[0]-cx,k.c[1]-cy)<69) ||
          sites.some(q=>Math.hypot(q.cx-cx,q.cy-cy)<q.clearance+33) ||
          peaks.some(q=>Math.hypot(q.cx-cx,q.cy-cy)<107)) continue;
        peaks.push({cx,cy,cos,sin,hp:lerp(9,14,hr()),ws:lerp(35,43,hr()),L:lerp(24,38,hr())});
        break;
      }
      if (peaks.length===3) break;
    }
    for (let attempt = 0; attempt < 140 && peaks.length < count; attempt++) {
      const [cx, cy] = cells[Math.floor(hr() * cells.length)].c;
      if (radial(cx, cy) > MISSION_R - 48 || dOut[idx(Math.floor(cx), Math.floor(cy))] < 24) continue;
      if (keys.some(k => Math.hypot(k.c[0] - cx, k.c[1] - cy) < 70)
        || sites.some(q => Math.hypot(q.cx - cx, q.cy - cy) < q.clearance + 35)
        || peaks.some(q => Math.hypot(q.cx - cx, q.cy - cy) < 88)) continue;
      const ra = th + lerp(-.9, .9, hr()) + (hr() < .5 ? 0 : Math.PI);
      peaks.push({ cx, cy, cos: Math.cos(ra), sin: Math.sin(ra), hp: lerp(8, 13, hr()),
        ws: lerp(30, 46, hr()), L: lerp(35, 57, hr()) });
    }
    archInfo.hills = peaks.length;
    const rim = blur(mask, N, N, 1, 1);
    const cap = new Float32Array(N * N), crown = lerp(11, 15, mr());
    struct = grid((x, y) => {
      const i = idx(Math.floor(x), Math.floor(y));
      let rise = 0;
      for (const p of peaks) {
        const dx = x - p.cx, dy = y - p.cy;
        const u = dx * p.cos + dy * p.sin;
        if (Math.abs(u) >= p.ws + p.L) continue;
        const v = dy * p.cos - dx * p.sin + 10 * Math.sin(u / 27) + WX[i] * .23;
        const across = v / (p.ws * (v > 0 ? .86 : 1.26));
        if (Math.abs(across) >= 1) continue;
        const edge = Math.sqrt((u / (p.ws + p.L)) ** 2 + across * across);
        rise = Math.max(rise, p.hp * (1 - smoothstep(0, 1, edge)));
      }
      const soil = 5.2 * nz.fbm(x / 125 + 31, y / 125 - 17, 3) + 1.65 * nz.fbm(x / 53 - 7, y / 53 + 3, 2);
      const talus = 2.1 * (1 - smoothstep(0, 13, dOut[i]));
      if (rim[i] > .1) {
        // Offset the upper brow and break its silhouette into terraces.
        // Even at a notch the lowest step remains an obvious rock face.
        const fold = nz.fbm(x / 55 + 9, y / 41 - 4, 3);
        const joint = nz.noise(x / 16 - 5, y / 23 + 21);
        const breakUp = nz.noise(x / 8 + 37, y / 11 + 3);
        const flank = smoothstep(-.36, .32, joint + .45 * fold);
        const lip = smoothstep(.2, .8, rim[i] + .18 * breakUp);
        const ledge = smoothstep(0, 2.7, dIn[i] - Math.max(.2, 1.4 + 1.8 * joint + 1.2 * breakUp));
        const face = 4.6 + 1.4 * fold + flank * 2.2;
        const brow = Math.max(0, crown - face + 4 * fold + 3.2 * joint);
        cap[i] = lip * face + ledge * (brow + 2.7 * smoothstep(1, 16, dIn[i]));
      }
      return soil + talus + rise * (1 - smoothstep(MISSION_R - 44, MISSION_R + 5, radial(x, y)));
    });
    massif = { mask, dIn, dOut, cap };
    archInfo.mode = mode; archInfo.cells = pick.size;
  } else if (arch === 'cuesta') {
    // v6 cuesta escarpments (two-scale warped strike, en-echelon offsets, swelling / dying spine, cap-rock + talus face)
    const scarpMask = grid((x, y) => smoothstep(-0.32, 0.1, nz.fbm(x / P.scarpMaskWave + 41, y / P.scarpMaskWave - 13, 3)));
    const bandAmp = Array.from({ length: 16 }, () => 0.75 + 0.25 * rnd());
    struct = grid((x, y) => {
      const sx = x + P.scarpWarp * nz.fbm(x / 260 - 9, y / 260 + 3, 3) + 16 * nz.fbm(x / 48 + 3, y / 48 - 8, 2), sy = y + P.scarpWarp * nz.fbm(x / 260 + 7, y / 260 - 6, 3) + 16 * nz.fbm(x / 48 - 5, y / 48 + 2, 2);
      const al0 = -x * uy + y * ux, stag = 38 * nz.fbm(al0 / 140 + 2.2, 7.7, 2);
      const sAll = (sx * ux + sy * uy + stag) / per + ph + 8, band = Math.floor(sAll), ss = sAll - band, along = -sx * uy + sy * ux;
      const fw = (P.scarpFace[0] + (P.scarpFace[1] - P.scarpFace[0]) * (0.5 + 0.5 * nz.fbm(along / 90 + band * 7.1, band * 3.3, 2))) / per;
      const ba = bandAmp[band & 15] * (0.12 + 0.88 * smoothstep(-0.25, 0.35, nz.fbm(along / 115 + band * 13.7, 5.5 + band, 2)));
      const m = scarpMask[idx(Math.floor(x), Math.floor(y))] * amp;
      if (ss < 1 - fw) { const u = ss / (1 - fw); return m * ba * Math.pow(u, 1.3) * (1 - 0.06 * smoothstep(0.82, 1, u)); }
      return m * ba * 0.94 * faceProf((ss - (1 - fw)) / fw);
    });
    archInfo.dirDeg = Math.round(th * 180 / Math.PI); archInfo.period = Math.round(per);
  } else if (arch === 'caldera') {
    // a warped ring of high ground around a sunken basin: steep inner scarp, long outer apron, 3-5 broad passes through the rim
    const cx0 = CX + (rnd() - 0.5) * 70, cy0 = CX + (rnd() - 0.5) * 70, R0 = lerp(150, 185, rnd()), Hr = lerp(20, 26, rnd()) * vary.relief;
    const nP = 3 + Math.floor(rnd() * 3), a0 = rnd() * 6.283, passes = Array.from({ length: nP }, (_, k) => a0 + k * 6.283 / nP + (rnd() - 0.5) * 0.7);
    struct = grid((x, y) => { const i = idx(Math.floor(x), Math.floor(y));
      const dx = x + WX[i] * 0.45 - cx0, dy = y + WY[i] * 0.45 - cy0, r = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
      const Ra = R0 * (1 + 0.1 * angN(nz, a, 1.1, 13) + 0.045 * angN(nz, a, 3.2, 29)), hR = Hr * (0.7 + 0.3 * smoothstep(-0.4, 0.4, angN(nz, a, 2.2, 47)));
      let notch = 0; for (const pa of passes) notch = Math.max(notch, 1 - smoothstep(0.08, 0.28, angDist(a, pa)));
      const crest = hR * (1 - 0.82 * notch), fwI = lerp(14 + 16 * (0.5 + 0.5 * angN(nz, a, 3, 61)), 95, notch), t2 = r - Ra;
      const floor = 0.1 * Hr * Math.pow(Math.min(1, r / Ra), 2);
      if (t2 < 0) { const tt = -t2 / fwI; return tt >= 1 ? floor : lerp(floor, crest, lerp(faceProf(tt), 1 - smoothstep(0, 1, tt), notch)); }
      return lerp(crest, 0.35 * Hr, smoothstep(0, 120, t2));
    });
    archInfo.center = [Math.round(cx0), Math.round(cy0)]; archInfo.R = Math.round(R0); archInfo.passes = nP;
  } else if (arch === 'canyon') {
    // a meandering valley across the map; high flanks face each other; 3 broad crossing slopes let you drop in / climb out
    const ph2 = rnd() * 6.283, Hf = lerp(20, 27, rnd()) * vary.relief, sideK = [1, lerp(0.7, 0.95, rnd())], cr0 = rnd() * 400, nC = 3 + Math.floor(rnd() * 2);
    struct = grid((x, y) => { const i = idx(Math.floor(x), Math.floor(y));
      const xx = x + WX[i] * 0.35 - CX, yy = y + WY[i] * 0.35 - CX, along = xx * ux + yy * uy, perp = -xx * uy + yy * ux;
      const mid = 48 * Math.sin(along / 105 + ph2) + 45 * nz.fbm(along / 120 + 3, 9, 2), dp = perp - mid, d = Math.abs(dp), side = dp > 0 ? 0 : 1;
      const W = 30 + 12 * nz.fbm(along / 120 - 4, 2 + side, 2);
      let cross = 0; for (let k = 0; k < nC; k++) { const ca = -260 + (k + 0.5) * 520 / nC + (nz.fbm(k * 3.1, side * 5 + 1, 1)) * 40; cross = Math.max(cross, 1 - smoothstep(18, 45, Math.abs(along - ca + (side ? 25 : -25)))); }
      const fw = lerp(12 + 12 * (0.5 + 0.5 * nz.fbm(along / 80 + side * 9, 4, 2)), 110, cross), top = Hf * sideK[side] * (0.85 + 0.15 * nz.fbm(along / 150, side * 7, 2));
      if (d < W) return 0.05 * Hf * nz.fbm(along / 60, perp / 60, 2);
      if (d < W + fw) { const tt = 1 - (d - W) / fw; return top * lerp(faceProf(tt), 1 - smoothstep(0, 1, tt), cross); }
      return top - 0.3 * top * smoothstep(0, 170, d - W - fw);
    });
    archInfo.dirDeg = Math.round(th * 180 / Math.PI); archInfo.crossings = nC;
  } else if (arch === 'plateaus') {
    // 2-3 irregular lobed tablelands: cliffs on part of the rim, broad walkable shoulders on the rest
    const nPl = 2 + (rnd() < 0.55 ? 1 : 0), pls = [];
    for (let tries = 0; tries < 200 && pls.length < nPl; tries++) {
      const a = rnd() * 6.283, rr = lerp(40, 165, Math.sqrt(rnd())), R = lerp(55, 85, rnd()), cx0 = CX + Math.cos(a) * rr, cy0 = CX + Math.sin(a) * rr;
      if (keys.some(k => Math.hypot(k.c[0] - cx0, k.c[1] - cy0) < R * 1.25 + 45)) continue;
      if (pls.some(q => Math.hypot(q.x - cx0, q.y - cy0) < (q.R + R) * 1.15 + 40)) continue;
      pls.push({ x: cx0, y: cy0, R, H: lerp(15, 23, rnd()) * vary.relief, off: rnd() * 100 }); }
    struct = grid((x, y) => { const i = idx(Math.floor(x), Math.floor(y)); let best = 0;
      for (const q of pls) { const dx = x + WX[i] * 0.6 + 14 * nz.fbm(x / 55 + q.off, y / 55, 2) - q.x, dy = y + WY[i] * 0.6 + 14 * nz.fbm(x / 55, y / 55 - q.off, 2) - q.y, r = Math.hypot(dx, dy); if (r > q.R * 2.6) continue;
        const a = Math.atan2(dy, dx), Ra = q.R * (1 + 0.26 * angN(nz, a, 1.5, q.off) + 0.06 * angN(nz, a, 3.2, q.off + 7)), ramp = smoothstep(-0.1, 0.35, angN(nz, a, 0.9, q.off + 21));
        const ew = lerp(13, 95, ramp), d = Ra - r; let v;
        if (d >= 0) v = q.H * (1 + 0.05 * nz.fbm(x / 40 + q.off, y / 40, 2) - 0.04 * smoothstep(0, q.R, d)); else { const tt = -d / ew; v = tt >= 1 ? 0 : q.H * lerp(faceProf(tt), 1 - smoothstep(0, 1, tt), ramp); }
        best = Math.max(best, v); }
      return best; });
    archInfo.plateaus = pls.map(q => ({ x: Math.round(q.x), y: Math.round(q.y), R: Math.round(q.R), H: +q.H.toFixed(1) }));
  } else { // rolling
    // long dune-like swells (gentle stoss, soft lee < 25 deg), broad sightline breakers; erosion adds gullies
    const lam = lerp(110, 160, rnd()), A = lerp(8, 11.5, rnd()) * vary.relief;
    struct = grid((x, y) => { const i = idx(Math.floor(x), Math.floor(y));
      const xx = x + WX[i] * 0.9, yy = y + WY[i] * 0.9, perp = (-xx * uy + yy * ux) / lam + 0.45 * nz.fbm(xx / 210 + 8, yy / 210, 2), along = xx * ux + yy * uy;
      const s = perp - Math.floor(perp), prof = s < 0.72 ? smoothstep(0, 0.72, s) : 1 - smoothstep(0.72, 1, s);
      return A * prof * (0.35 + 0.65 * smoothstep(-0.35, 0.35, nz.fbm(along / 160 + 2, perp * 0.7, 2))); });
    archInfo.wavelength = Math.round(lam);
  }
  const breach = new Float32Array(N * N).fill(1);
  const detail = new Float32Array(N * N);
  const compose = () => {
    const H = new Float32Array(N * N);
    for (let i = 0; i < N * N; i++) H[i] = macro[i] + P.ridgeAmp * AW.ridge * vary.relief * Math.pow(ridge[i], vary.sharp) * (0.3 + 0.7 * high[i]) + breach[i] * struct[i];
    // gradient-damped detail (steep flanks get less small-scale noise -> smooth eroded look)
    for (let o = 0; o < P.detailAmp.length; o++) {
      const w = P.detailWave[o], uplift = o === 0 ? .65 : o === 1 ? 1.25 : 0;
      for (let i = 0; i < N * N; i++) {
        const x = i % N, y = (i / N) | 0, g = gradAt(H, i);
        // Contour folds have a common strike within a valley. Preserve
        // flatter meadows and avoid adding bumps at wheel scale.
        const u = massif ? (x * ux + y * uy + WX[i] * .55) / (1.28 * w) : x / w;
        const v = massif ? (y * ux - x * uy + WY[i] * .55) / (.81 * w) : y / w;
        const strength = massif ? 1 + high[i] * uplift : 1;
        const d = nz.noise(u + o * 31, v - o * 17);
        detail[i] = P.detailAmp[o] * strength * d / (1 + P.damp * (g[0] * g[0] + g[1] * g[1]));
      }
      for (let i = 0; i < N * N; i++) H[i] += detail[i];
    }
    // Include cliffs in the connectivity pass but keep them out of the
    // erosion brush. Otherwise erosion builds a long, just-too-steep ramp.
    if (massif) for (let i = 0; i < H.length; i++) H[i] += massif.cap[i];
    return H;
  };
  let H = compose(), breaches = 0;
  // fix_unreachable_areas (terrain level): cut-off ground -> lower the scarp around the best crossing point (a natural saddle/notch)
  const tl = Math.tan(P.walkDeg * Math.PI / 180);
  for (let it = 0; it < 30; it++) {
    const seen = slopeFlood(H, map.D.c[0], map.D.c[1], MISSION_R - 6);
    const un = new Uint8Array(N * N); let n = 0; for (let i = 0; i < N * N; i++) if (!seen[i] && radial(i % N + .5, ((i / N) | 0) + .5) < MISSION_R - 20 && gradMag(H, i) < tl * 0.8 && !(massif && massif.dOut[i] < 3)) { un[i] = 1; n++; }
    if (n < 400) break;
    // largest unreached blob
    const lab = new Int32Array(N * N).fill(-1), q = new Int32Array(N * N); let best = -1, bs = 0, bl = [];
    for (let s0 = 0; s0 < N * N; s0++) { if (!un[s0] || lab[s0] >= 0) continue; let h = 0, t = 0; q[t++] = s0; lab[s0] = s0; const list = [];
      while (h < t) { const c = q[h++]; list.push(c); const x = c % N, y = (c / N) | 0; for (const k of [c + 1, c - 1, c + N, c - N]) if (k >= 0 && k < N * N && un[k] && lab[k] < 0) { lab[k] = s0; q[t++] = k; } }
      if (t > bs) { bs = t; best = s0; bl = list; } }
    if (bs < 300) break;
    // nearest reached pixel to the blob (smallest height difference within 14 m)
    let site = null; for (let j = 0; j < bl.length; j += 3) { const c = bl[j], x = c % N, y = (c / N) | 0;
      for (let dy = -14; dy <= 14; dy += 2) for (let dx = -14; dx <= 14; dx += 2) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= N || yy >= N) continue; const k = idx(xx, yy); if (!seen[k]) continue; const sc = Math.abs(H[k] - H[c]) + Math.hypot(dx, dy) * 0.15; if (!site || sc < site.sc) site = { sc, x: (x + xx) / 2, y: (y + yy) / 2 }; } }
    if (!site) break;
    for (let y = Math.max(0, Math.floor(site.y - 50)); y < Math.min(N, site.y + 50); y++) for (let x = Math.max(0, Math.floor(site.x - 50)); x < Math.min(N, site.x + 50); x++) { const w = smoothstep(16, 46, Math.hypot(x + .5 - site.x, y + .5 - site.y)); const i = idx(x, y); breach[i] = Math.min(breach[i], 0.15 + 0.85 * w); }
    // ridged spines can also wall things off: soften them in the same notch
    for (let y = Math.max(0, Math.floor(site.y - 40)); y < Math.min(N, site.y + 40); y++) for (let x = Math.max(0, Math.floor(site.x - 40)); x < Math.min(N, site.x + 40); x++) { const w = 1 - smoothstep(12, 38, Math.hypot(x + .5 - site.x, y + .5 - site.y)); const i = idx(x, y); ridge[i] = lerp(ridge[i], Math.min(ridge[i], 0.35), w * 0.8); }
    H = compose(); breaches++;
  }
  // erosion (inside the mission circle + a margin)
  const emask = new Uint8Array(N * N); for (let i = 0; i < N * N; i++) emask[i] = radial(i % N + .5, ((i / N) | 0) + .5) < MISSION_R + 20 ? 1 : 0;
  if (massif) for (let i = 0; i < H.length; i++) H[i] -= massif.cap[i];
  const t0 = Date.now(); if (!globalThis.__NOERODE) { erode(H, S, emask); thermal(H, emask); } const erodeMs = Date.now() - t0;
  if (massif) for (let i = 0; i < H.length; i++) H[i] += massif.cap[i];
  // derived fields kept for the rest of the pipeline (same names as v3/v4 so gen.js / detour.js keep working)
  const inside = []; for (let i = 0; i < N * N; i++) if (radial(i % N + .5, ((i / N) | 0) + .5) < MISSION_R) inside.push(H[i]);
  inside.sort((a, b) => a - b); const qv = [0.25, 0.5, 0.75].map(f => inside[Math.floor(f * (inside.length - 1))]);
  const tierPix = new Int8Array(N * N); for (let i = 0; i < N * N; i++) tierPix[i] = radial(i % N + .5, ((i / N) | 0) + .5) >= MISSION_R + 2 ? 1 : (H[i] < qv[0] ? 0 : H[i] < qv[1] ? 1 : H[i] < qv[2] ? 2 : 3);
  const steep = new Uint8Array(N * N); for (let i = 0; i < N * N; i++) steep[i] = gradMag(H, i) > tl ? 1 : 0;
  const edgeDist = edt(steep, N, N);
  const cellTier = map.cells.map(c => tierPix[idx(clamp(Math.floor(c.c[0]), 0, N - 1), clamp(Math.floor(c.c[1]), 0, N - 1))]);
  // eye-level shot helpers: steep cells (> 38 deg) with their downhill direction (the face looks toward +u)
  const faces = [], tf = Math.tan(38 * Math.PI / 180); for (let y = 6; y < N - 6; y += 6) for (let x = 6; x < N - 6; x += 6) { const i = idx(x, y); if (radial(x, y) > MISSION_R - 30) continue; const g = gradAt(H, i), gm = Math.hypot(g[0], g[1]); if (gm < tf) continue;
    const fx = -g[0] / gm, fy = -g[1] / gm, s0 = (xx, yy) => H[idx(clamp(Math.round(xx), 0, N - 1), clamp(Math.round(yy), 0, N - 1))]; faces.push({ x, y, ux: fx, uy: fy, hgt: +(s0(x - fx * 10, y - fy * 10) - s0(x + fx * 16, y + fy * 16)).toFixed(1) }); }
  // Keep the inaccessible interior out of the planner. On the playable
  // side the heightfield itself is the collider, with no extra invisible lip.
  const hillH = new Float32Array(N * N), blocker = new Uint8Array(N * N);
  if (massif) {
    let count = 0;
    for (let i = 0; i < H.length; i++) {
      if (massif.mask[i]) {
        count++;
        if (massif.dIn[i] >= 1.5) blocker[i] = 1;
      }
      hillH[i] = massif.mask[i] ? 2 : massif.dOut[i] < 7 ? 1.2 : 0;
    }
    archInfo.coverPct = +(count / inside.length * 100).toFixed(1);
  }
  map.terrain = { v: 11, peaks, blocker, crags: [], archetype: arch, arch: archInfo, vary,
    faces, tierPix, edgeDist, cellTier, hillH, cliffMask: massif?.mask,
    breaches, erodeMs };
  return H;
}
