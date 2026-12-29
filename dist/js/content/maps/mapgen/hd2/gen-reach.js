// The user's Helldivers-2-style map generator v10.1 (helldivers-mapgen-v10.1-for-claude.zip,
// web/src/gen.js (step 5)), adapted for the field (docs/agents/features.md).
import { N, MISSION_R, radial, mulberry32, clamp, lerp, smoothstep, MinHeap } from "./util.js";
import { finalizeCrossings, PARAMS as DPARAMS } from "./detour.js";
import { ROAD_HALF, SLOPE_BLOCK_DEG, idx, sampleH, computeSlope } from "./gen-common.js";

// ---------------------------------------------------------------- step 5: cellular automata + reachability
const NB4 = [[1, 0], [-1, 0], [0, 1], [0, -1]], DIAGONAL = Math.hypot(1, 1);
// The centre and the eight neighbours have to fit. The outer row and
// column stay closed, so floods can use direct offsets without wrapping.
const ADJACENT = [1, -1, N, -N];
const EIGHT = [-N - 1, -N, -N + 1, -1, 1, N - 1, N, N + 1];
function neighbours(v, k) {
  return v[k-N-1] + v[k-N] + v[k-N+1] + v[k-1] + v[k+1] + v[k+N-1] + v[k+N] + v[k+N+1];
}
function passableOf(blocked) {
  const p = new Uint8Array(N * N);
  for (let y = 1; y < N - 1; y++) for (let k = y * N + 1; k < (y + 1) * N - 1; k++)
    p[k] = !(blocked[k] || neighbours(blocked, k));
  return p;
}
// A queue shared by all components. Optional distances are for the preview.
function fill(passable, start, q, lab, id, distances) {
  let t = 1;
  q[0] = start;
  lab[start] = id;
  if (distances) distances[start] = 0;
  for (let h = 0; h < t; h++) {
    const c = q[h];
    for (let j = 0; j < 4; j++) {
      const k = c + ADJACENT[j];
      if (!passable[k] || lab[k] !== -1) continue;
      lab[k] = id;
      if (distances) distances[k] = distances[c] + 1;
      q[t++] = k;
    }
  }
  return t;
}
function label(passable, q) {
  const lab = new Int32Array(N * N).fill(-1), sizes = [];
  for (let s = 0; s < N * N; s++) {
    if (!passable[s] || lab[s] !== -1) continue;
    sizes.push(fill(passable, s, q, lab, sizes.length));
  }
  return { lab, sizes };
}
export function nearestPassable(passable, x, y) {
  for (let r = 0; r < 20; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const xx = Math.floor(x) + dx, yy = Math.floor(y) + dy; if (xx >= 0 && yy >= 0 && xx < N && yy < N && passable[idx(xx, yy)]) return idx(xx, yy);
  }
  return -1;
}
// Short fans of scree on the gentler ground below exposed rock. Sample
// after the last corridor cut so chips cannot hang on a vertical face.
function cliffScree(map, H) {
  const rnd = mulberry32(map.seed ^ 0xbedd), chips = [];
  for (let y = 8; y < N - 8; y++) for (let x = 8; x < N - 8; x++) {
    const k = idx(x, y);
    if (map.terrain.hillH[k] < 1 || map.slope5[k] < 2 || rnd() > .019) continue;
    const dx = H[k - 1] - H[k + 1], dy = H[k - N] - H[k + N], len = Math.hypot(dx, dy);
    const nx = dx / len, ny = dy / len;
    const run = 2.3 + rnd() * 1.5;
    const count = 2 + Math.floor(rnd() * 3);
    for (let j = 0; j < count; j++) {
      const t = (rnd() - .5) * (1.2 + j), distance = run + j * .48;
      const u = x + .5 + nx * distance - ny * t, v = y + .5 + ny * distance + nx * t;
      const i = idx(Math.floor(u), Math.floor(v));
      if (map.slope5[i] > .43 || map.waterD[i] || map.cross[i] ||
          map.stampDist[i] < 4 || map.roadDist[i] < 4 || radial(u, v) > map.coastR(u, v) - 3) continue;
      const size = (.39 + .35 * rnd()) / (1 + j * .6);
      chips.push({ x: u, y: v, z: sampleH(H, u, v) - size * .49, size, rot: rnd() * Math.PI * 2 });
    }
  }
  return chips;
}

export function step5(map, preview = true) {
  const tanLim = Math.tan((SLOPE_BLOCK_DEG * Math.PI) / 180);
  const locked = new Uint8Array(N * N), border = new Uint8Array(N * N), cliff = new Uint8Array(N * N), propB = new Uint8Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const k = idx(x, y);
    if (radial(x + 0.5, y + 0.5) >= map.coastR(x + 0.5, y + 0.5)) border[k] = 1;                       // outside the mission circle: out-of-bounds band + world edge
    if (map.stampCode[k] === 2) locked[k] = 1;
    // detour features are LOCKED: the corridor carver can never cut through them. Crossings (gap/bridge/ford) were removed from map.feat.block in step 2.
    if (map.feat.block[k] || (map.waterD[k] > DPARAMS.deepWaterM && !map.cross[k])) locked[k] = 1;
    if (map.terrain.blocker && map.terrain.blocker[k]) locked[k] = 1; // v8: blocker massif rock is impassable (HD2 Blocker_General)
    if (map.slope[k] > tanLim && !map.stampCode[k] && !map.cross[k]) cliff[k] = 1;
  }
  for (const p of map.props) if (p.blocker) {
    const R = Math.ceil(p.r + 0.6);
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const x = Math.floor(p.x) + dx, y = Math.floor(p.y) + dy; if (x < 0 || y < 0 || x >= N || y >= N) continue;
      if (Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y) <= p.r + 0.55) propB[idx(x, y)] = 1;
    }
  }
  // roads are kept clear
  for (let i = 0; i < N * N; i++) if (map.roadDist[i] < ROAD_HALF) { cliff[i] = 0; propB[i] = 0; }
  const raw = new Uint8Array(N * N); for (let i = 0; i < N * N; i++) raw[i] = locked[i] | border[i] | cliff[i] | propB[i];
  const ca = [raw]; let cur = raw;
  for (let it = 0; it < 3; it++) {
    const nx = new Uint8Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const k = idx(x, y); if (locked[k] || border[k]) { nx[k] = 1; continue; }
      // The coast (at most MISSION_R) has already closed every edge.
      const c = neighbours(cur, k);
      nx[k] = c >= 5 ? 1 : c <= 2 ? 0 : cur[k];
    }
    ca.push(nx); cur = nx;
  }
  const blocked = Uint8Array.from(cur);
  // The grid can reject a narrow gap for routing. Do not plug its
  // remaining walkable ground with a new solid boulder.
  let thinned = 0;
  for (const p of map.props) if (p.blocker && !blocked[idx(Math.floor(p.x), Math.floor(p.y))]) { p.alive = false; p.why = 'thin'; thinned++; }
  const H = Float32Array.from(map.H4);
  let passable = passableOf(blocked);
  const startCell = [map.stamps[0].cx, map.stamps[0].cy];
  let startK = nearestPassable(passable, startCell[0], startCell[1]);
  const queue = new Int32Array(N * N);
  let maxFlood = 0, flood;
  if (preview && startK >= 0) {
    flood = new Uint16Array(N * N).fill(65535);
    const count = fill(passable, startK, queue, new Int8Array(N * N).fill(-1), 0, flood);
    maxFlood = flood[queue[count - 1]];
  }
  const before = label(passable, queue), mainBefore = before.lab[startK];
  // design check: are drop / objective / extraction connected BEFORE any corridor is carved? (features must not rely on carving)
  const okBefore = map.stamps.slice(0, 3).every(s => { const k = nearestPassable(passable, s.cx, s.cy); return k >= 0 && before.lab[k] === mainBefore; });
  // the guarantee that matters for the detour features: with ONLY the mission boundary + features (rock masses, ravines, deep water) as obstacles,
  // are drop / objective / extraction connected? (crossings = gap / bridge / ford count as open). Carving cannot fix a feature split because features are locked.
  const okFeatOnly = (() => {
    const open = new Uint8Array(N * N);
    for (let i = 0; i < N * N; i++) open[i] = !(border[i] || map.feat.block[i] || (map.waterD[i] > DPARAMS.deepWaterM && !map.cross[i]));
    const s0 = nearestPassable(open, map.stamps[0].cx, map.stamps[0].cy);
    if (s0 < 0) return false;
    const seen = new Int8Array(N * N).fill(-1);
    fill(open, s0, queue, seen, 1);
    return map.stamps.slice(1, 3).every(s => seen[nearestPassable(open, s.cx, s.cy)] === 1);
  })();
  const unreachBefore = new Uint8Array(N * N); let unreachCells = 0, unreachComps = 0;
  for (let i = 0; i < N * N; i++) if (passable[i] && before.lab[i] !== mainBefore) { unreachBefore[i] = 1; unreachCells++; }
  before.sizes.forEach((s, i) => { if (i !== mainBefore) unreachComps++; });
  // fix unreachable areas: tiny pockets are filled, real areas get a carved corridor
  const fixed = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) fixed[i] = locked[i] | border[i];
  const flexible = passableOf(fixed);
  const MIN_AREA = 20, carved = new Int32Array(N * N).fill(-1), carves = []; const filled = []; let carveN = 0; const pocketFix = new Int16Array(N * N).fill(-1);
  let fin = null;
  for (let iter = 0; iter < 40; iter++) {
    const L = iter === 0 ? before : label(passable, queue); const main = L.lab[startK]; let target = -1, tsize = 0;
    L.sizes.forEach((s, i) => { if (i !== main && s > tsize) { tsize = s; target = i; } });
    if (target < 0) { fin = L; break; }
    if (tsize < MIN_AREA) { // fill every remaining tiny pocket
      for (let i = 0; i < N * N; i++) if (passable[i] && L.lab[i] !== main) { blocked[i] = 1; filled.push(i); }
      passable = passableOf(blocked); continue;
    }
    for (let i = 0; i < N * N; i++) if (L.lab[i] === target) pocketFix[i] = carveN;
    // multi-source dijkstra from the pocket to the main region through carvable cells
    const d = new Float64Array(N * N).fill(Infinity), par = new Int32Array(N * N).fill(-1), hp = new MinHeap();
    for (let i = 0; i < N * N; i++) if (L.lab[i] === target) { d[i] = 0; hp.push(0, i); }
    let hit = -1;
    while (hp.size) {
      const [dd, c] = hp.pop(); if (dd > d[c]) continue;
      if (L.lab[c] === main) { hit = c; break; }
      const cx = c % N, cy = (c / N) | 0;
      for (const [dx, dy] of NB4) {
        const x = cx + dx, y = cy + dy; if (x < 2 || y < 2 || x >= N - 2 || y >= N - 2) continue; const k = idx(x, y);
        if (locked[k] || border[k]) continue;
        if (!passable[k] && !flexible[k]) continue;
        const cost = passable[k] ? 1 : 3 + 7 * smoothstep(0.3, 1.0, map.slope[k]);
        const nd = dd + cost; if (nd < d[k]) { d[k] = nd; par[k] = c; hp.push(nd, k); }
      }
    }
    if (hit < 0) { for (let i = 0; i < N * N; i++) if (L.lab[i] === target) { blocked[i] = 1; filled.push(i); } passable = passableOf(blocked); continue; }
    const path = []; for (let c = hit; c !== -1; c = par[c]) path.push(c); path.reverse(); // main -> pocket
    path.reverse(); // pocket -> main
    // widen to 3 m by clearing blocked cells around the path
    for (const c of path) { const cx = c % N, cy = (c / N) | 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const k = idx(cx + dx, cy + dy); if (!locked[k] && !border[k] && blocked[k]) { blocked[k] = 0; if (carved[k] < 0) carved[k] = carveN; } } if (carved[c] < 0) carved[c] = carveN; }
    // ramp the terrain along the corridor so it is really walkable in 3D
    const ph = path.map(c => H[c]); const ps = ph.map((_, i) => { let s = 0, n = 0; for (let j = Math.max(0, i - 8); j <= Math.min(ph.length - 1, i + 8); j++) { s += lerp(ph[0], ph[ph.length - 1], j / Math.max(1, ph.length - 1)); n++; } return s / n; });
    const W = new Float32Array(N * N), T = new Float32Array(N * N);
    path.forEach((c, i) => { const cx = c % N, cy = (c / N) | 0; for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) { const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= N || y >= N) continue; const w = 1 - smoothstep(1.8, 5.2, Math.hypot(dx, dy)); const k = idx(x, y); if (w > W[k]) { W[k] = w; T[k] = ps[i]; } } });
    for (let i = 0; i < N * N; i++) if (W[i] > 0 && !map.stampCode[i]) H[i] = lerp(H[i], T[i], W[i]);
    carves.push({ id: carveN, path: path.map(c => [c % N, (c / N) | 0]), size: tsize }); carveN++;
    passable = passableOf(blocked);
  }
  // final reachability
  fin ??= label(passable, queue);
  const mainFin = fin.lab[startK];
  const reach = (x, y) => { const k = nearestPassable(passable, x, y); return k >= 0 && fin.lab[k] === mainFin; };
  const okO = reach(map.stamps[2].cx, map.stamps[2].cy), okE = reach(map.stamps[1].cx, map.stamps[1].cy);
  let remaining = 0; fin.sizes.forEach((s, i) => { if (i !== mainFin) remaining += s; });
  const slopeFix = fixSlopeReach(map, H, passable, blocked, startK, queue); // v4: every passable area must be reachable on REAL slopes (<= 32 deg), not only on the passable grid
  // clear props that sit in carved corridors, refresh heights
  for (const p of map.props) { if (p.alive && carved[idx(Math.floor(p.x), Math.floor(p.y))] >= 0) { p.alive = false; p.why = 'carve'; } if (p.kind !== 'form') p.z = sampleH(H, p.x, p.y); }
  { const Wl = map.Wl; for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) { const i = idx(x, y); if (Wl[i] > -9000) continue; const lv = Math.max(Wl[i + 1], Wl[i - 1], Wl[i + N], Wl[i - N]); if (lv > -9000 && H[i] < lv + 0.05) H[i] = lv + 0.05; } } // v7: corridor / ramp carving must never cut a bank below the water surface
  map.H = H; map.slope5 = computeSlope(H);
  for (let i = 0; i < N * N; i++) if (map.cross[i]) map.slope5[i] = 0; // bridge decks / fords / gaps cost like flat ground in A*
  finalizeCrossings(map, H);
  map.terrain.crags = cliffScree(map, H);
  map.ca = ca; map.blocked = blocked; map.passable = passable; map.locked = locked; map.border = border; map.cliff = cliff; map.propBlock = propB;
  map.pocketFix = pocketFix; map.flood = flood; map.maxFlood = maxFlood; map.unreachBefore = unreachBefore; map.carved = carved; map.carves = carves; map.filled = filled; map.startK = startK;
  map.s5 = { slopeFix, unreachComps, unreachCells, carves: carves.length, filled: filled.length, okO, okE, okBefore, okFeatOnly, remaining, thinned, caBlocked: preview ? ca.map(a => a.reduce((s, v) => s + v, 0)) : undefined };
}


// v4 fix_unreachable_areas on real slopes: flood from the drop zone with the walk rule (8-neighbour, height step <= tan(32 deg) per metre).
// Any passable pocket the flood misses gets a graded ramp (<= ~22 deg) carved along the cheapest passable path to the reached area. No cap on the number of ramps.
function slopeFlood8(H, passable, cross, s0, q) {
  const tl = Math.tan((SLOPE_BLOCK_DEG * Math.PI) / 180), seen = new Uint8Array(N * N);
  let t = 1;
  q[0] = s0;
  seen[s0] = 1;
  for (let h = 0; h < t; h++) {
    const c = q[h];
    for (let j = 0; j < 8; j++) {
      const k = c + EIGHT[j];
      if (seen[k] || !passable[k]) continue;
      const diagonal = j === 0 || j === 2 || j === 5 || j === 7;
      if (Math.abs(H[k] - H[c]) / (diagonal ? DIAGONAL : 1) > tl && !cross[k]) continue;
      seen[k] = 1;
      q[t++] = k;
    }
  }
  return seen;
}
function fixSlopeReach(map, H, passable, blocked, s0, queue) {
  const cross = map.cross, MAXG = Math.tan((22 * Math.PI) / 180); let ramps = 0, dropped = 0;
  const inC = i => radial((i % N) + 0.5, ((i / N) | 0) + 0.5) < MISSION_R;
  for (let it = 0; it < 80; it++) {
    const seen = slopeFlood8(H, passable, cross, s0, queue);
    const un = new Uint8Array(N * N); let any = 0; for (let i = 0; i < N * N; i++) if (passable[i] && !seen[i] && inC(i)) { un[i] = 1; any++; }
    if (!any) break;
    const L = label(un, queue); let big = -1, bs = 0; L.sizes.forEach((s, i) => { if (s > bs) { bs = s; big = i; } });
    // specks (< 30 px) are filled instead of ramped
    let filledNow = 0; for (let i = 0; i < N * N; i++) if (un[i] && L.sizes[L.lab[i]] < 30) { blocked[i] = 1; passable[i] = 0; filledNow++; } // same results as the original, less work (REEDLINE): one pass, not one per speck
    dropped += filledNow; if (bs < 30) break; // Only unseen cells changed, and none remain inside the circle.
    // dijkstra: from the pocket through passable cells to the nearest reached cell, cost favours gentle height changes
    const d = new Float64Array(N * N).fill(Infinity), par = new Int32Array(N * N).fill(-1), hp = new MinHeap();
    for (let i = 0; i < N * N; i++) if (L.lab[i] === big && un[i]) { d[i] = 0; hp.push(0, i); }
    let hit = -1;
    while (hp.size) { const [dd, c] = hp.pop(); if (dd > d[c]) continue; if (seen[c]) { hit = c; break; } const cx = c % N, cy = (c / N) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const x = cx + dx, y = cy + dy; if (x < 2 || y < 2 || x >= N - 2 || y >= N - 2) continue; const k = idx(x, y); if (!passable[k]) continue;
        const len = Math.hypot(dx, dy), g = Math.abs(H[k] - H[c]) / len, nd = dd + len * (1 + 14 * Math.max(0, g - 0.35)) + (map.stampCode[k] === 1 ? 0 : 0.2); if (nd < d[k]) { d[k] = nd; par[k] = c; hp.push(nd, k); } } }
    if (hit < 0) { for (let i = 0; i < N * N; i++) if (L.lab[i] === big && un[i]) { blocked[i] = 1; passable[i] = 0; dropped++; } continue; }
    const path = []; for (let c = hit; c !== -1; c = par[c]) path.push(c); // reached ... pocket
    const n = path.length, h0 = path.map(c => H[c]), g = h0.slice(), seg = i => Math.hypot((path[i] % N) - (path[i - 1] % N), ((path[i] / N) | 0) - ((path[i - 1] / N) | 0));
    // grade-limit the profile: anchor the reached end, clamp forward; then anchor the pocket end, clamp backward (average of both so both ends stay close to their surroundings)
    const f = h0.slice(), b = h0.slice();
    for (let i = 1; i < n; i++) { const s = MAXG * seg(i); f[i] = clamp(f[i], f[i - 1] - s, f[i - 1] + s); }
    for (let i = n - 2; i >= 0; i--) { const s = MAXG * seg(i + 1); b[i] = clamp(b[i], b[i + 1] - s, b[i + 1] + s); }
    for (let i = 0; i < n; i++) g[i] = i < n * 0.5 ? lerp(f[i], b[i], i / (n * 0.5)) : b[i];
    for (let i = 1; i < n; i++) { const s = (MAXG + 0.03) * seg(i); g[i] = clamp(g[i], g[i - 1] - s, g[i - 1] + s); }
    const W = new Float32Array(N * N), T = new Float32Array(N * N);
    path.forEach((c, i) => { const cx = c % N, cy = (c / N) | 0; for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) { const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= N || y >= N) continue; const w = 1 - smoothstep(2.2, 5.4, Math.hypot(dx, dy)), k = idx(x, y); if (w > W[k]) { W[k] = w; T[k] = g[i]; } } });
    for (let i = 0; i < N * N; i++) if (W[i] > 0 && !map.stampCode[i]) H[i] = lerp(H[i], T[i], W[i]);
    ramps++;
  }
  return { ramps, dropped };
}
