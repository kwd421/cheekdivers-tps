// The user's Helldivers-2-style map generator v10.1 (helldivers-mapgen-v10.1-for-claude.zip,
// web/src/detour.js), adapted for the field (docs/agents/features.md).
// Out-of-bounds model + "detour" terrain (features you must walk around / bridge / ford).
// Every rule below is tagged SRC (backed by a source in SOURCES) or MINE (my own parameter choice, because no source gives a number).
// NOT Arrowhead's code. Pure JS, no DOM.
import { N, CX, MISSION_R, OOB_R, OOB_BAND, radial, mulberry32, clamp, lerp, smoothstep, makeNoise, edt } from "./util.js";

const idx = (x, y) => y * N + x;
export const ROAD_HALF_D = 2.5; // keep in sync with gen.js ROAD_HALF

// ------------------------------------------------------------------------------------------------ sources
export const SOURCES = {
  wikiDifficulty: 'https://helldivers.wiki.gg/wiki/Difficulty',
  wikiMissionControl: 'https://helldivers.wiki.gg/wiki/Mission_Control',
  wikiSuperDestroyer: 'https://helldivers.wiki.gg/wiki/Super_Destroyer',
  wikiWater: 'https://helldivers.wiki.gg/wiki/Water',
  wikiLava: 'https://helldivers.wiki.gg/wiki/Lava',
  wikiBiomes: 'https://helldivers.wiki.gg/wiki/Biomes',
  wikiIcy: 'https://helldivers.wiki.gg/wiki/Icy_Glaciers',
  wikiPlains: 'https://helldivers.wiki.gg/wiki/Plains',
  wikiSwamp: 'https://helldivers.wiki.gg/wiki/Basic_Swamp',
  wikiDunes: 'https://helldivers.wiki.gg/wiki/Desert_Dunes',
  wikiCanyons: 'https://helldivers.wiki.gg/wiki/Rocky_Canyons',
  wikiHive: 'https://helldivers.wiki.gg/wiki/Hive_World',
  destructoid: 'https://www.destructoid.com/helldivers-2-how-to-become-a-traitor-to-super-earth/',
  segmentnext: 'https://segmentnext.com/helldivers-2-leave-combat-zone/',
  steamTraitor: 'https://steamcommunity.com/app/553850/discussions/0/685237821971206074/',
  blitzSeeds: 'https://wiki.blitzdivers.org/en/strategy/map-seeds',
  redditWalled: 'https://www.reddit.com/r/helldivers2/comments/1c6rqu4/half_the_map_walled_off_bottom_left_corner/',
  datamine: 'https://zushinzackery2-ship-it.github.io/blog/posts/42-helldivers2-map-generation-pipeline/',
  fandomBiomes: 'https://helldivers.fandom.com/wiki/Biomes',
  redditWall2024: 'https://www.reddit.com/r/Helldivers/comments/1cssf1k/entire_map_divided_by_a_great_wall/',
  redditLand2024: 'https://www.reddit.com/r/Helldivers/comments/1c0tt5z/i_love_map_generation_but_sometimes_just/',
  redditLayout2025: 'https://www.reddit.com/r/Helldivers/comments/1nwisjb/can_a_map_layout_get_any_more_annoying_than_this/',
  redditOdd2024: 'https://www.reddit.com/r/Helldivers/comments/1d3obls/odd_map_layout/',
};

// v2: what the sources say about LENGTH / continuity of cliffs, ravines, rock walls and rivers (drives KIND.len below)
export const LENGTH_EVIDENCE = [
  { fact: 'Grassland/Plains: "Deep, but short, chasms/ravines can occasionally be littered across the landscape" -> a detour, not a wall', url: SOURCES.fandomBiomes, conf: 'confirmed (community wiki)' },
  { fact: 'Plains: tall jagged cliffs line the EDGE of the mission area (not the interior)', url: SOURCES.wikiPlains, conf: 'confirmed (wiki)' },
  { fact: 'Desert Dunes: "rocky mesas are the sole interruptions to the endless sea of dunes" -> isolated mesas; Plateau Desert: "clusters" of plateaus; Rocky Canyons: mega rocks "taller than most buildings"', url: SOURCES.wikiDunes + ' | ' + SOURCES.fandomBiomes, conf: 'confirmed (wiki)' },
  { fact: 'Megafactory exterior (Arctic): only "small ravines"; Icy Glaciers: ravines "rarely"', url: SOURCES.wikiIcy, conf: 'confirmed (wiki)' },
  { fact: 'Long deep rivers dividing the mission area are a SWAMP/Primordial thing; Forest has a long ANKLE-height creek (walkable); Arctic fjords: big rivers with "a handful of small crossings"', url: SOURCES.wikiWater + ' | ' + SOURCES.fandomBiomes, conf: 'confirmed (wiki)' },
  { fact: 'Map-spanning rock/cliff walls DO happen but players call them an annoying outlier ("first time in 300h", "map wall days" = in the past, "there\'s always been a pass through somewhere else", hidden cave passages exist)', url: SOURCES.redditWall2024 + ' | ' + SOURCES.redditLand2024 + ' | ' + SOURCES.redditLayout2025, conf: 'community anecdotes, not rules' },
  { fact: 'No source gives a cliff/ravine length in metres', url: '-', conf: 'unknown -> lengths below are MY choice, picked short (<~1/4 of the mission diameter) with walkable gaps' },
];

// ------------------------------------------------------------------------------------------------ out-of-bounds model (data)
export const OOB_MODEL = {
  shape: 'circle',                                   // SRC blitzSeeds ("circular zone"); confirmed-ish (community wiki, not Arrowhead)
  centre: [CX, CX],
  missionRadiusM: MISSION_R,                         // MINE (demo scale, same area as the old 256x256 map)
  outerPlayableBandM: OOB_BAND,                      // MINE (no source gives the band width). SRC: a "mostly flat out of bounds area" exists beyond the map (blitzSeeds)
  worldEdge: { sea: 'bottomless ocean beyond the flat OOB area (blitzSeeds, SRC); on Moor/Arctic biomes seas ring the map (wikiWater, SRC)', void: 'sandy biomes have no water (wikiWater) -> modelled as a cliff drop, MINE' },
  hardWall: false,                                   // SRC steam thread: "instead of invisible walls"; you can walk out
  desertion: {
    warnVoiceLines: ['Warning: you are leaving the mission area.', 'Helldiver, you are moving outside the mission area.'], // SRC wikiMissionControl
    hudText: 'RETURN TO THE COMBAT ZONE',            // SRC destructoid
    countdownSec: 10,                                // SRC destructoid, segmentnext, steamTraitor (Nel remembered 5 s; every source found says 10 s)
    onExpire: 'Traitor Detected -> Super Destroyer 380mm bombardment until dead; then respawn inside the mission area', // SRC wikiSuperDestroyer, destructoid
    barrageBehaviour: 'community-reported: used to be a long random barrage, since ~Nov 2025 reported as ~one instant shell (steamTraitor, reddit 1qb7a1u) - UNVERIFIED by Arrowhead',
    stillTraitorIfYouReturn: true,                   // SRC steamTraitor (community post)
    samplesLostOnDeathOutside: true,                 // SRC segmentnext
    minimapHiddenOutside: true,                      // SRC segmentnext
    vehicles: 'community: the countdown applies per Helldiver; passengers who bail out of an FRV outside the zone still get the timer (steam 803470629752916520)',
  },
  // real mission radius by difficulty (SRC wikiDifficulty). The demo runs at MISSION_R regardless; kept as data.
  hd2RadiusByDifficulty: { 1: 250, 2: 300, 3: 350, 4: 400 }, // 5..10: no further increase ("once maximum map-size has been achieved")
};
export const hd2RadiusFor = d => OOB_MODEL.hd2RadiusByDifficulty[Math.min(4, Math.max(1, d | 0))];

// ------------------------------------------------------------------------------------------------ detour rules per planet
// SRC mapping (wiki biome pages): Sandy = no water, mesas + mega rock formations "taller than most buildings", canyons;
// Moor/Plains = pillars, boulders, large rock formations, highlands with cliffs, lakes + seas at the edge; Swamp = deep rivers/lakes dividing mission areas;
// Arctic/Icy = glacial mountains, large ice rocks, rare ravines, deep lakes + crevasses. temperate/desert/frozen here are the generator's 3 palettes -> MINE mapping.
// Counts / sizes / heights are MINE unless a comment says SRC.
// v5: the man-made-looking 'ridge' rock walls are no longer planned; natural escarpments/ridges come from terrain5.js
export const DETOUR_RULES = {
  temperate: { analog: 'Moor/Plains + Swamp rivers', edge: 'sea',
    plan: [['river', 0.88], ['lake', 0.6], ['lake', 0.3], ['megarock', 1], ['megarock', 0.8], ['megarock', 0.5]] },
  desert: { analog: 'Sandy (Dunes mesas, Rocky Canyons mega rocks), no water (SRC wikiWater)', edge: 'void',
    plan: [['mesa', 1], ['mesa', 0.5], ['megarock', 1], ['megarock', 1], ['megarock', 0.7], ['megarock', 0.4], ['ravine', 0.45]] },
  frozen: { analog: 'Arctic Icy Glaciers (rare ravines, deep lakes, glacial mountains, large ice rocks)', edge: 'sea',
    plan: [['ravine', 0.6], ['lake', 0.8], ['lake', 0.4], ['megarock', 1], ['megarock', 0.8], ['megarock', 0.4]] },
};
// geometry per kind (ALL MINE). r = half width m, hm = height m, len = polyline length m, noise = edge wobble amplitude m
export const KIND = {
  megarock: { cls: 'mass', r: [10, 18], hm: [15, 21], len: [0, 0], noise: 3.4, nf: 0.085, minFrac: 1, label: 'Mega rock formation' },
  mesa:     { cls: 'mass', r: [22, 30], hm: [19, 25], len: [0, 22], noise: 4.0, nf: 0.06, minFrac: 1, label: 'Mesa (plateau, cliff walls)' },
  ridge:    { cls: 'mass', r: [8, 11], hm: [16, 22], len: [24, 44], noise: 2.6, nf: 0.08, minFrac: 0.55, label: 'Ridge / mountain wall' },
  ravine:   { cls: 'ravine', r: [5, 7.5], hm: [16, 16], len: [26, 46], noise: 1.3, nf: 0.1, minFrac: 0.15, label: 'Ravine / chasm' },
  river:    { cls: 'water', r: [6, 9], hm: [0, 0], len: [40, 72], noise: 1.6, nf: 0.07, minFrac: 1, label: 'River (deep water)' },
  lake:     { cls: 'water', r: [15, 24], hm: [0, 0], len: [0, 10], noise: 3.0, nf: 0.06, minFrac: 1, label: 'Lake (deep water)' },
};
export const PARAMS = {
  blockMass: 3.0, blockRavine: 3.5, blockWater: 1.5, // plan-time block margin (m) from the feature edge
  deepWaterM: 1.3,    // MINE: depth above which a cell blocks walking. SRC wikiWater only says "deeper than chest height" drowns
  bedDepthM: 2.2, rimMarginM: 0.6, fordDepthM: 0.55, bankAboveM: 0.6, apronM: 12,
  keyClear: 34,       // m between a feature edge and drop/extract/objective centres
  maxBlockFrac: 0.2, // max share of the mission circle covered by blocking features
  maxRoadInFeature: 60, // m of road centreline allowed inside one blocking feature
  bridgeDeckWidthM: 5,
  ridgeGapPoly: [26, 36], // MINE v2: polyline gap between two ridge segments (~16-26 m clear after the tapered ends)
  riverLakeR: [12, 18],   // MINE v2: head/tail lake radius of a river
};

// ------------------------------------------------------------------------------------------------ geometry helpers
function resample(pts, step) {
  const out = [pts[0]]; let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    let [x0, y0] = pts[i - 1]; const [x1, y1] = pts[i]; let L = Math.hypot(x1 - x0, y1 - y0);
    while (acc + L >= step) { const t = (step - acc) / L; x0 += (x1 - x0) * t; y0 += (y1 - y0) * t; out.push([x0, y0]); L = Math.hypot(x1 - x0, y1 - y0); acc = 0; }
    acc += L;
  }
  if (Math.hypot(out[out.length - 1][0] - pts[pts.length - 1][0], out[out.length - 1][1] - pts[pts.length - 1][1]) > step * 0.4) out.push(pts[pts.length - 1]);
  return out;
}
function walk(rnd, p0, heading, len, step = 4, wig = 0.7) {
  const pts = [p0.slice()]; const a1 = (rnd() - 0.5) * wig, a2 = (rnd() - 0.5) * wig * 0.6, f1 = 0.05 + rnd() * 0.04, f2 = 0.13 + rnd() * 0.05, p1 = rnd() * 6.28, p2 = rnd() * 6.28;
  let [x, y] = p0; const n = Math.round(len / step);
  for (let i = 0; i < n; i++) { const h = heading + a1 * Math.sin(i * step * f1 + p1) + a2 * Math.sin(i * step * f2 + p2); x += Math.cos(h) * step; y += Math.sin(h) * step; pts.push([x, y]); }
  return pts;
}
const pick = (rnd, [a, b]) => lerp(a, b, rnd());

// signed distance field of a capsule-polyline with tapering radius + edge noise. sd<0 inside. Stored on a bbox.
function buildSDF(f, nz) {
  const K = KIND[f.kind]; const pts = f.pts; const segs = [], cum = [0];
  for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); cum.push(cum[i - 1] + l); }
  const total = Math.max(1e-6, cum[cum.length - 1]);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const pad = f.r0 + PARAMS.keyClear + 6 + K.noise;
  // pad > key clearance so 'outside bbox' really means far from the feature
  x0 = Math.max(0, Math.floor(x0 - pad)); y0 = Math.max(0, Math.floor(y0 - pad)); x1 = Math.min(N, Math.ceil(x1 + pad)); y1 = Math.min(N, Math.ceil(y1 + pad));
  const w = x1 - x0, h = y1 - y0; if (w <= 0 || h <= 0) return false;
  const sd = new Float32Array(w * h).fill(999), par = new Float32Array(w * h);
  const tp = 0.25, tf = s => lerp(K.minFrac, 1, smoothstep(0, tp, s) * smoothstep(0, tp, 1 - s));
  for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
    const px = x0 + xx + 0.5, py = y0 + yy + 0.5; let bd = 1e9, bs = 0;
    if (pts.length === 2 && total < 1e-3) { bd = Math.hypot(px - pts[0][0], py - pts[0][1]); bs = 0.5; }
    else for (let i = 1; i < pts.length; i++) {
      const ax = pts[i - 1][0], ay = pts[i - 1][1], bx = pts[i][0], by = pts[i][1], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
      const t = L2 > 0 ? clamp(((px - ax) * dx + (py - ay) * dy) / L2, 0, 1) : 0; const d = Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
      if (d < bd) { bd = d; bs = (cum[i - 1] + (cum[i] - cum[i - 1]) * t) / total; }
    }
    const rr = f.r0 * tf(bs); const o = yy * w + xx;
    sd[o] = bd - rr + K.noise * nz.fbm(px * K.nf + f.seedOff, py * K.nf, 2); par[o] = bs;
  }
  f.bb = { x0, y0, w, h }; f.sd = sd; f.par = par; f.total = total;
  return true;
}
const sdAt = (f, x, y) => { const b = f.bb; const xx = Math.floor(x - b.x0), yy = Math.floor(y - b.y0); if (xx < 0 || yy < 0 || xx >= b.w || yy >= b.h) return 999; return f.sd[yy * b.w + xx]; };

// ------------------------------------------------------------------------------------------------ planning
export function planFeatures(map, S, Hs, keyPts, level = 3) {
  const rnd = mulberry32(S ^ 0x7d37), nz = makeNoise(S ^ 0x7e57), rule = DETOUR_RULES[map.planet] || DETOUR_RULES.temperate;
  const feats = [], log = { tried: 0, placed: 0, rejected: {} };
  const kind = new Uint8Array(N * N), block = new Uint8Array(N * N), massBlock = new Uint8Array(N * N);
  const KC = { megarock: 1, ridge: 1, mesa: 2, ravine: 3, river: 4, lake: 4 };
  const BM = { mass: PARAMS.blockMass, ravine: PARAMS.blockRavine, water: PARAMS.blockWater };
  const area = Math.PI * MISSION_R * MISSION_R; let blockedArea = 0;
  const rej = r => { log.rejected[r] = (log.rejected[r] || 0) + 1; return false; };
  const hsAt = (x, y) => Hs[idx(clamp(Math.floor(x), 0, N - 1), clamp(Math.floor(y), 0, N - 1))];
  const LINEAR = new Set(['ridge', 'ravine', 'river']);
  const allowed = k => (level >= 3) || (level === 2 && !LINEAR.has(k)) || (level === 1 && (k === 'megarock' || k === 'mesa'));

  function geometry(k, cont) {
    const K = KIND[k]; const r0 = pick(rnd, K.r); let pts;
    const ang = rnd() * 6.283, inR = () => { const a = rnd() * 6.283, rad = Math.sqrt(rnd()) * (MISSION_R - 40 - r0); return [CX + Math.cos(a) * rad, CX + Math.sin(a) * rad]; };
    if (k === 'megarock') { const c = inR(); pts = [c, [c[0] + 1e-4, c[1]]]; }
    else if (k === 'lake') { const c = inR(); const L = pick(rnd, K.len), h = rnd() * 6.283; pts = L < 1 ? [c, [c[0] + 1e-4, c[1]]] : [c, [c[0] + Math.cos(h) * L, c[1] + Math.sin(h) * L]]; }
    else if (k === 'mesa') { const c = inR(); const L = pick(rnd, K.len), h = rnd() * 6.283; pts = [[c[0], c[1]], [c[0] + Math.cos(h) * L, c[1] + Math.sin(h) * L]]; }
    else if (k === 'ridge') {
      const len = pick(rnd, K.len);
      if (cont) { pts = resample(walk(rnd, cont.p0, cont.hd, len), 4); f_touch = false; }
      else {
        const touch = rnd() < 0.3; // v2: fewer edge-hugging ridges (SRC wikiPlains: cliffs line the edge) and they are short
        let p0, hd; if (touch) { p0 = [CX + Math.cos(ang) * (MISSION_R + 4), CX + Math.sin(ang) * (MISSION_R + 4)]; hd = ang + Math.PI + (rnd() - 0.5) * 1.6; } else { p0 = inR(); hd = rnd() * 6.283; }
        pts = resample(walk(rnd, p0, hd, len), 4); f_touch = touch;
      }
    } else if (k === 'ravine') {
      const len = pick(rnd, K.len), touch = rnd() < 0.25; // v2: short, mostly free-standing ("deep but short", SRC fandomBiomes)
      let p0, hd; if (touch) { p0 = [CX + Math.cos(ang) * (MISSION_R + 14), CX + Math.sin(ang) * (MISSION_R + 14)]; hd = ang + Math.PI + (rnd() - 0.5) * 1.2; } else { p0 = inR(); hd = rnd() * 6.283; }
      pts = resample(walk(rnd, p0, hd, len, 4, 0.9), 4); f_touch = touch;
    } else { // river (v2): a short deep stream that starts in one lake and ends in another, entirely inside the mission circle
      const p0 = inR(), hd = rnd() * 6.283, len = pick(rnd, K.len);
      pts = resample(walk(rnd, p0, hd, len, 4, 1.1), 4);
      // flow downhill: the lower end is the outlet
      const hA = hsAt(pts[0][0], pts[0][1]), hB = hsAt(pts[pts.length - 1][0], pts[pts.length - 1][1]); if (hA < hB) pts.reverse();
      f_touch = false; f_lakeEnd = true;
    }
    return { r0, pts, hm: pick(rnd, K.hm) };
  }
  let f_touch = false, f_lakeEnd = false, f_lakeAt = null;

  function place(k, cont) {
    const K = KIND[k];
    for (let attempt = 0; attempt < (k==='river' ? 82 : 45); attempt++) {
      log.tried++; f_touch = false; f_lakeEnd = false; f_lakeAt = null;
      const g = geometry(k, cont); const f = { id: feats.length, kind: k, cls: K.cls, pts: g.pts, r0: g.r0, hm: g.hm, seedOff: rnd() * 100, touch: f_touch, lakeEnd: f_lakeEnd };
      if (!buildSDF(f, nz)) { rej('bbox'); continue; }
      const b = f.bb, bm = BM[K.cls];
      // 1. inside mission circle (blobs/ridges fully inside unless they deliberately touch the boundary)
      let ok = true, nBlock = 0; const cells = [];
      for (let yy = 0; yy < b.h && ok; yy++) for (let xx = 0; xx < b.w; xx++) {
        const s = f.sd[yy * b.w + xx]; if (s > bm) continue; const x = b.x0 + xx, y = b.y0 + yy, r = Math.hypot(x + 0.5 - CX, y + 0.5 - CX);
        if (!f.touch && r > MISSION_R - 14) { ok = rej('outside'); break; }
        if (r < MISSION_R) { nBlock++; }
        if (block[idx(x, y)]) { ok = rej('overlap'); break; }
        if (map.terrain) { const i3 = idx(x, y), tr = map.terrain; // v3 terrain rules
          if (K.cls === 'water' && (tr.tierPix[i3] > (k==='river' ? 2 : 1) || tr.edgeDist[i3] < 6 || tr.hillH[i3] > 0.6)) { ok = rej('water-not-in-basin'); break; } } // water only in Bottom_Flat/Low basins, away from cliffs
        cells.push(idx(x, y));
      }
      if (!ok) continue;
      // 2. keep clear of drop / extract / objective (+hubs)
      for (const [kx, ky, clear] of keyPts) { if (sdAt(f, kx, ky) < clear + (K.cls === 'water' ? -6 : 0)) { ok = rej('near-key'); break; } }
      if (!ok) continue;
      // 3. area budget
      if ((blockedArea + nBlock) / area > PARAMS.maxBlockFrac) { rej('budget'); continue; }
      // 4. quick connectivity of key points when only solid (mass) features block; water/ravine get fords/bridges where roads cross
      if (K.cls === 'mass') {
        const tmp = massBlock.slice(); for (const c of cells) tmp[c] = 1;
        if (!keysConnected(map, tmp, keyPts)) { rej('splits-keys'); continue; }
      }
      // commit
      if (K.cls === 'water') {
        // water level (m, natural-height frame): rivers follow the terrain downhill, lakes are flat
        const n = f.pts.length; const Lv = f.pts.map(p => hsAt(p[0], p[1]) - 0.9);
        const sm = Lv.map((_, i) => { let s = 0, c = 0; for (let j = Math.max(0, i - 4); j <= Math.min(n - 1, i + 4); j++) { s += Lv[j]; c++; } return s / c; });
        const rim = rimMin(f, Hs); // v6: water never sits above its lowest bank (no floating / spilling water on natural slopes)
        if (k === 'river') { for (let i = 0; i < n; i++) if (rim.bins[i] < 1e8) sm[i] = Math.min(sm[i], rim.bins[i] - PARAMS.rimMarginM);
          if (sm[0] >= sm[n - 1]) { for (let i = 1; i < n; i++) sm[i] = Math.min(sm[i], sm[i - 1]); } else { for (let i = n - 2; i >= 0; i--) sm[i] = Math.min(sm[i], sm[i + 1]); } f.Lv = sm; }
        else { let s = 0, c = 0; const r = f.r0 * 0.7; for (let a = 0; a < 12; a++) { s += hsAt(f.pts[0][0] + Math.cos(a / 12 * 6.28) * r, f.pts[0][1] + Math.sin(a / 12 * 6.28) * r); c++; } s += hsAt(f.pts[0][0], f.pts[0][1]); c++; f.Lflat = Math.min(s / c - 0.8, rim.all - PARAMS.rimMarginM); }
      }
      for (let yy = 0; yy < b.h; yy++) for (let xx = 0; xx < b.w; xx++) { const s = f.sd[yy * b.w + xx]; if (s <= bm) { const i2 = idx(b.x0 + xx, b.y0 + yy); block[i2] = 1; kind[i2] = KC[k]; if (K.cls === 'mass') massBlock[i2] = 1; } }
      blockedArea += nBlock; feats.push(f); log.placed++;
      return f;
    }
    return null;
  }
  const massifOn = !map.archOverride || map.archOverride === 'massif'; // v8: organic massifs replace round mesas / most mega-rock blobs
  for (const [k, p0] of rule.plan) { const p = massifOn && k === 'megarock' ? p0 * 0.35 : p0;
    if (!allowed(k)) continue; if (massifOn && (k === 'mesa' || k === 'megarock')) continue; if (p < 1 && rnd() > p) continue;
    const f0 = place(k);
    // v2: a ridge may continue as a second, separate segment after a walkable gap (broken range, never one long wall)
    if (f0 && k === 'ridge' && rnd() < 0.4) {
      const n = f0.pts.length, [ex, ey] = f0.pts[n - 1], [bx, by] = f0.pts[n - 3 >= 0 ? n - 3 : 0], hd0 = Math.atan2(ey - by, ex - bx);
      const gap = pick(rnd, PARAMS.ridgeGapPoly), hd = hd0 + (rnd() - 0.5) * 0.7;
      place(k, { p0: [ex + Math.cos(hd) * gap, ey + Math.sin(hd) * gap], hd });
    }
  }
  // each river starts in a lake (head) and ends in a lake (tail); both lakes are part of the water body
  for (const f of feats.filter(q => q.kind === 'river' && q.lakeEnd)) {
    for (const end of ['tail', 'head']) {
      const at = end === 'tail' ? f.pts[f.pts.length - 1] : f.pts[0];
      const lk = { id: feats.length, kind: 'lake', cls: 'water', pts: [at, [at[0] + 1e-4, at[1]]], r0: pick(rnd, PARAMS.riverLakeR), hm: 0, seedOff: rnd() * 100, touch: false };
      if (!buildSDF(lk, nz)) continue;
      let s = 0; for (let a = 0; a < 12; a++) s += hsAt(at[0] + Math.cos(a / 12 * 6.28) * lk.r0 * 0.7, at[1] + Math.sin(a / 12 * 6.28) * lk.r0 * 0.7);
      lk.Lflat = end === 'tail' ? Math.min(s / 12 - 0.8, Math.min(...f.Lv)) : Math.max(...f.Lv); // flow runs head lake -> river -> tail lake
      lk.Lflat = Math.min(lk.Lflat, rimMin(lk, Hs).all - PARAMS.rimMarginM); // v6: never above its own lowest bank
      const b = lk.bb; let clash = false; const mine = [];
      for (let yy = 0; yy < b.h; yy++) for (let xx = 0; xx < b.w; xx++) { const sd = lk.sd[yy * b.w + xx]; if (sd <= PARAMS.blockWater) { const i2 = idx(b.x0 + xx, b.y0 + yy); if ((block[i2] && kind[i2] !== 4) || radial(b.x0 + xx + .5, b.y0 + yy + .5) > MISSION_R - 12 || (map.terrain && (map.terrain.tierPix[i2] > 1 || map.terrain.hillH[i2] > 0.6 || map.terrain.edgeDist[i2] < 6))) clash = true; mine.push(i2); } }
      const keyHit = keyPts.some(([kx, ky, c]) => sdAt(lk, kx, ky) < c - 6);
      if (!clash && !keyHit) { for (const i2 of mine) { block[i2] = 1; kind[i2] = 4; } feats.push(lk); f[end + 'Lake'] = lk.id; }
    }
  }
  joinBasins(feats);
  map.feat = { list: feats, kind, block, log, rule };
  map.feat.dist = edt(block, N, N);
  return feats;
}

// Cover the widest scallop in the bank and one metre of dry shore.
export const waterRadius = f => f.r0 + KIND[f.kind].noise + 1;

// A short channel and the ponds it connects form one pool. Use the lowest
// safe surface for the whole pool, including any touching independent ponds.
// Otherwise the nearest bank and the last rendered sheet can disagree by
// several metres at a junction. Isolated streams keep their downhill grade.
function joinBasins(feats) {
  const left = new Set(feats.filter(f => f.cls === "water"));
  for (const first of left) {
    left.delete(first);
    const pool = [first];
    for (const a of pool) for (const b of left) {
      const reach = waterRadius(a) + waterRadius(b);
      if (!a.pts.some(([x, y]) => b.pts.some(([u, v]) => (x - u) ** 2 + (y - v) ** 2 <= reach ** 2))) continue;
      pool.push(b);
      left.delete(b);
    }
    if (pool.length === 1) continue;
    const level = Math.min(...pool.map(f => f.Lflat ?? Math.min(...f.Lv)));
    for (const f of pool) {
      if (f.Lv) f.Lv.fill(level);
      else f.Lflat = level;
    }
  }
}

// coarse 4 m flood: are drop / extract / objective connected when `blockMask` is treated as impassable inside the mission circle?
function keysConnected(map, blockMask, keyPts) {
  const G = Math.floor(N / 4), seen = new Uint8Array(G * G), ok = (gx, gy) => gx >= 0 && gy >= 0 && gx < G && gy < G;
  const free = (gx, gy) => { const x = gx * 4 + 2, y = gy * 4 + 2; return radial(x, y) < MISSION_R - 2 && !blockMask[idx(x, y)]; };
  const [a, ...rest] = keyPts.slice(0, 3); const q = [[Math.floor(a[0] / 4), Math.floor(a[1] / 4)]]; seen[q[0][1] * G + q[0][0]] = 1;
  while (q.length) { const [gx, gy] = q.pop(); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = gx + dx, y = gy + dy; if (!ok(x, y) || seen[y * G + x] || !free(x, y)) continue; seen[y * G + x] = 1; q.push([x, y]); } }
  const near = (p) => { const gx = Math.floor(p[0] / 4), gy = Math.floor(p[1] / 4); for (let r = 0; r < 4; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (ok(gx + dx, gy + dy) && seen[(gy + dy) * G + gx + dx]) return true; return false; };
  return rest.every(near);
}

// how much a straight cell-centre edge u->v is obstructed (used to bias road routing)
export function edgeObstruction(map, a, b) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(2, Math.ceil(L / 5)); let mass = 0, cross = 0;
  for (let i = 0; i <= n; i++) {
    const x = Math.floor(lerp(a[0], b[0], i / n)), y = Math.floor(lerp(a[1], b[1], i / n)); if (x < 0 || y < 0 || x >= N || y >= N) continue;
    const k = map.feat.kind[idx(x, y)], near = map.feat.dist[idx(x, y)];
    if (map.feat.block[idx(x, y)]) { if (k === 1 || k === 2) mass += 2; else cross++; } else if (near < 6) { /* grazing: keep roads ~6 m off rock walls */ const kk = nearestKind(map, x, y); if (kk === 1 || kk === 2) mass++; }
  }
  return { mass, cross };
}

function nearestKind(map, x, y) { for (let r = 1; r <= 6; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= N || yy >= N) continue; if (map.feat.block[idx(xx, yy)]) return map.feat.kind[idx(xx, yy)]; } return 0; }
// crossings: wherever a road meets a blocking feature the road gets a pass gap (rock), a bridge (ravine) or a ford (water)
export function computeCrossings(map) {
  const { kind, block } = map.feat; const cross = new Uint8Array(N * N); let n = [0, 0, 0, 0];
  for (let i = 0; i < N * N; i++) {
    if (!block[i]) continue; const rd = map.roadDist[i]; if (rd >= ROAD_HALF_D + 1.0) continue;
    const k = kind[i]; const t = (k === 1 || k === 2) ? 1 : k === 3 ? 2 : 3; cross[i] = t; n[t]++; block[i] = 0;
  }
  map.cross = cross; map.feat.crossCells = n;
  map.feat.dist = edt(block, N, N);
}

// ------------------------------------------------------------------------------------------------ terrain shaping (called from step4, on the final-ish height H)
export function shapeHeights(map, H, Hs, nz) {
  const { list } = map.feat; const dc = map.feat.crossCells.slice(1).some(v => v > 0) ? edt(Uint8Array.from(map.cross, v => (v ? 1 : 0)), N, N) : null;
  const Wl = new Float32Array(N * N).fill(-9999), wBestD = new Float32Array(N * N).fill(1e9), wBestL = new Float32Array(N * N);
  for (const f of list) {
    const K = KIND[f.kind], b = f.bb, n = f.pts.length;
    for (let yy = 0; yy < b.h; yy++) for (let xx = 0; xx < b.w; xx++) {
      const o = yy * b.w + xx, d = f.sd[o], x = b.x0 + xx, y = b.y0 + yy, i = idx(x, y);
      if (d > (K.cls === 'water' ? PARAMS.apronM : 8)) continue;
      const gapF = dc ? smoothstep(1.5, 7, dc[i]) : 1;
      if (K.cls === 'mass') {
        const wall = smoothstep(1.6, -2.4, d); if (wall <= 0) continue;
        const rough = 1 + 0.28 * nz.fbm(x * 0.17 + f.seedOff, y * 0.17, 2);
        if (f.kind === 'mesa' && f.topY === undefined) f.topY = Hs[idx(clamp(Math.floor((f.pts[0][0] + f.pts[f.pts.length - 1][0]) / 2), 0, N - 1), clamp(Math.floor((f.pts[0][1] + f.pts[f.pts.length - 1][1]) / 2), 0, N - 1))] + f.hm;
        if (f.kind === 'mesa') { const top = f.topY + 0.5 * nz.fbm(x * 0.12, y * 0.12, 2); H[i] = lerp(H[i], Math.max(H[i], top), wall * gapF); }
        else H[i] += f.hm * (0.62 + 0.38 * smoothstep(0, -14, d)) * rough * wall * gapF;
      } else if (K.cls === 'ravine') {
        const prof = 1 - smoothstep(-4.5, 3.5, d); if (prof <= 0) continue; // v6: ~60 deg crevasse walls (was vertical -> stair-stepped mesh)
        H[i] -= f.hm * prof * (0.92 + 0.16 * nz.fbm(x * 0.2 + f.seedOff, y * 0.2, 2));
      } else { // water
        const L = f.kind === 'river' ? lerpArr(f.Lv, f.par[o] * (n - 1)) : f.Lflat;
        if (d < wBestD[i]) { wBestD[i] = d; wBestL[i] = L; } // v6: each cell is shaped by its NEAREST water body only (a lake bed no longer digs into a river bank)
      }
    }
  }
  for (let i = 0; i < N * N; i++) { const d = wBestD[i]; if (d > 1e8) continue; const L = wBestL[i];
    const prof = smoothstep(2.5, -4.5, d), target = lerp(L + PARAMS.bankAboveM, L - PARAMS.bedDepthM, prof), wA = 1 - smoothstep(3, PARAMS.apronM, d);
    H[i] = lerp(H[i], target, wA);
    if (d > 1.0) H[i] = Math.max(H[i], lerp(L + PARAMS.bankAboveM, H[i], smoothstep(2.5, PARAMS.apronM, d))); // bank never below the surface near the shore
    if (d <= 1.0) Wl[i] = L; }
  for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) { const i = idx(x, y); if (Wl[i] > -9000 || wBestD[i] > 1e8) continue; let lv = -9999; for (const k of [i + 1, i - 1, i + N, i - N]) lv = Math.max(lv, Wl[k]); if (lv > -9000) H[i] = Math.max(H[i], lv + 0.1); } // shoreline cell between two water bodies with different levels
  // fords: shallow bed under the road where it crosses water; the water surface stays at L
  for (let i = 0; i < N * N; i++) {
    if (map.cross[i] !== 3) continue;
    if (Wl[i] > -9000) H[i] = Wl[i] - PARAMS.fordDepthM; // shallow ford bed under the road
  }
  if (dc) for (let i = 0; i < N * N; i++) { if (Wl[i] > -9000 && map.cross[i] === 0 && dc[i] < 2.2 && dc[i] > 0) { const w = 1 - smoothstep(0.5, 2.2, dc[i]); const fb = Wl[i] - PARAMS.fordDepthM; if (H[i] < fb) H[i] = lerp(H[i], fb, w); } }
  return Wl;
}
// v6: lowest natural ground on the bank ring of a water feature (overall + per polyline point for rivers)
function rimMin(f, Hs) {
  const b = f.bb, n = f.pts.length, bins = new Array(n).fill(1e9); let all = 1e9;
  for (let yy = 0; yy < b.h; yy++) for (let xx = 0; xx < b.w; xx++) { const o = yy * b.w + xx, d = f.sd[o]; if (d <= 0.5 || d > PARAMS.apronM) continue;
    const v = Hs[idx(b.x0 + xx, b.y0 + yy)]; if (v < all) all = v; const j = clamp(Math.round(f.par[o] * (n - 1)), 0, n - 1); if (v < bins[j]) bins[j] = v; }
  return { all, bins };
}
function lerpArr(a, t) { const i = clamp(Math.floor(t), 0, a.length - 2), f = clamp(t - i, 0, 1); return a[i] * (1 - f) + a[i + 1] * f; }

// bridge / ford / gap objects (position, direction, deck height) for renderers
export function finalizeCrossings(map, H) {
  const lab = new Int32Array(N * N).fill(-1), out = []; const q = new Int32Array(N * N);
  for (let s = 0; s < N * N; s++) {
    if (!map.cross[s] || lab[s] >= 0) continue; const t = map.cross[s]; let h = 0, tl = 0; q[tl++] = s; lab[s] = out.length; const cells = [];
    while (h < tl) { const c = q[h++]; cells.push(c); const cx = c % N, cy = (c / N) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= N || y >= N) continue; const k = idx(x, y); if (map.cross[k] === t && lab[k] < 0) { lab[k] = out.length; q[tl++] = k; } } }
    if (cells.length < 8) continue;
    let mx = 0, my = 0; for (const c of cells) { mx += (c % N) + 0.5; my += ((c / N) | 0) + 0.5; } mx /= cells.length; my /= cells.length;
    let sxx = 0, sxy = 0, syy = 0; for (const c of cells) { const dx = (c % N) + 0.5 - mx, dy = ((c / N) | 0) + 0.5 - my; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; }
    const th = 0.5 * Math.atan2(2 * sxy, sxx - syy), ux = Math.cos(th), uy = Math.sin(th);
    let lo = 1e9, hi = -1e9; for (const c of cells) { const p = ((c % N) + 0.5 - mx) * ux + (((c / N) | 0) + 0.5 - my) * uy; lo = Math.min(lo, p); hi = Math.max(hi, p); }
    const ends = [lo - 3, hi + 3].map(p => [mx + ux * p, my + uy * p]);
    const deckY = (H[idx(clamp(Math.floor(ends[0][0]), 0, N - 1), clamp(Math.floor(ends[0][1]), 0, N - 1))] + H[idx(clamp(Math.floor(ends[1][0]), 0, N - 1), clamp(Math.floor(ends[1][1]), 0, N - 1))]) / 2;
    out.push({ type: t === 1 ? 'gap' : t === 2 ? 'bridge' : 'ford', cx: mx, cy: my, dx: ux, dy: uy, len: hi - lo + 1, width: PARAMS.bridgeDeckWidthM, deckY, cells: cells.length });
  }
  map.crossings = out;
}

// ------------------------------------------------------------------------------------------------ out-of-bounds classification
// 0 mission area, 1 outer playable band (walkable, desertion countdown runs), 2 band cell blocked by a feature, 3 beyond the world edge (sea / void)
export function classifyOOB(map) {
  const cls = new Uint8Array(N * N), lim = Math.tan(32 * Math.PI / 180);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = idx(x, y), r = radial(x + 0.5, y + 0.5);
    if (r < MISSION_R) cls[i] = 0;
    else if (r >= OOB_R - 3) cls[i] = 3;
    else cls[i] = (map.feat.block[i] || map.waterD[i] > PARAMS.deepWaterM || map.slope[i] > lim) ? 2 : 1;
  }
  map.oobCls = cls;
  let band = 0, bandWalk = 0; for (let i = 0; i < N * N; i++) { if (cls[i] === 1) bandWalk++; if (cls[i] === 1 || cls[i] === 2) band++; }
  map.oob = { ...OOB_MODEL, edgeStyle: map.edgeStyle, bandCells: band, bandWalkableCells: bandWalk };
}
export const oobState = (x, y) => { const r = radial(x, y); return r < MISSION_R ? 'in' : r < OOB_R - 3 ? 'desertion' : 'edge'; };
// simulate a walker (points in metres, constant speed m/s): returns { leftAt, executedAt } in seconds or null
export function simulateDesertion(path, speed, dtMax = 0.25) {
  let t = 0, outSince = null, left = null; const cd = OOB_MODEL.desertion.countdownSec;
  for (let i = 1; i < path.length; i++) {
    const L = Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]), n = Math.max(1, Math.ceil(L / (speed * dtMax)));
    for (let s = 1; s <= n; s++) {
      const x = lerp(path[i - 1][0], path[i][0], s / n), y = lerp(path[i - 1][1], path[i][1], s / n); t += L / n / speed;
      if (oobState(x, y) !== 'in') { if (outSince === null) { outSince = t; if (left === null) left = t; } if (t - outSince >= cd) return { leftAt: left, executedAt: t }; }
      else outSince = null;
    }
  }
  return left === null ? null : { leftAt: left, executedAt: null };
}
