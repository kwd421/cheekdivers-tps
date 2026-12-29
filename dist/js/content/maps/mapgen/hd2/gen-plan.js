// The user's Helldivers-2-style map generator v10.1 (helldivers-mapgen-v10.1-for-claude.zip,
// web/src/gen.js (steps 1-3)), adapted for the field (docs/agents/features.md).
import { travelLegs } from "./sites10.js";
import { segmentDistance } from "../field-kit.js";
import { Delaunay } from "../../../../engine/lib/vendor/d3-delaunay.js";
import { N, CX, MISSION_R, radial, mulberry32, clamp, lerp, smoothstep, shuffle, makeNoise, MinHeap, edt, pointInPoly, polyCentroid, chaikin } from "./util.js";
import { planFeatures, computeCrossings, edgeObstruction, PARAMS as DPARAMS } from "./detour.js";
import { TEMPLATES, POI_VARIANTS, OUTPOST_VARIANTS, STAMP_CELL, SOLID, FLOOR, rotateRows } from "./stamps.js";
import { ROAD_HALF, idx, dist, naturalHeight } from "./gen-common.js";

// ---------------------------------------------------------------- step 1: points -> voronoi
function poisson(rnd, r, k = 30) {
  const cs = r / Math.SQRT2, gw = Math.ceil(N / cs);
  const grid = new Int32Array(gw * gw).fill(-1), pts = [], active = [];
  const add = p => { pts.push(p); active.push(pts.length - 1); grid[Math.floor(p[1] / cs) * gw + Math.floor(p[0] / cs)] = pts.length - 1; };
  add([rnd() * N, rnd() * N]);
  while (active.length) {
    const ai = Math.floor(rnd() * active.length), base = pts[active[ai]]; let found = false;
    for (let i = 0; i < k; i++) {
      const a = rnd() * Math.PI * 2, d = r * (1 + rnd());
      const p = [base[0] + Math.cos(a) * d, base[1] + Math.sin(a) * d];
      if (p[0] < 0 || p[0] >= N || p[1] < 0 || p[1] >= N) continue;
      const gx = Math.floor(p[0] / cs), gy = Math.floor(p[1] / cs); let ok = true;
      for (let yy = Math.max(0, gy - 2); yy <= Math.min(gw - 1, gy + 2) && ok; yy++)
        for (let xx = Math.max(0, gx - 2); xx <= Math.min(gw - 1, gx + 2); xx++) {
          const q = grid[yy * gw + xx]; if (q >= 0 && dist(pts[q], p) < r) { ok = false; break; }
        }
      if (ok) { add(p); found = true; break; }
    }
    if (!found) active.splice(ai, 1);
  }
  return pts;
}
function relax(pts, iters) {
  for (let it = 0; it < iters; it++) {
    const v = Delaunay.from(pts).voronoi([0, 0, N, N]);
    pts = pts.map((p, i) => { const poly = v.cellPolygon(i); return poly ? polyCentroid(poly.slice(0, -1)) : p; });
  }
  return pts;
}

export function step1(map, S) {
  const rnd = mulberry32(S ^ 0x1111);
  const raw = poisson(rnd, 52); // v5: bigger map (r 270 m) -> bigger Voronoi cells
  const pts = relax(raw, 2);
  const del = Delaunay.from(pts), vor = del.voronoi([0, 0, N, N]);
  const cells = pts.map((p, i) => {
    const poly = vor.cellPolygon(i).slice(0, -1);
    const c = polyCentroid(poly);
    return { id: i, site: p, poly, c, nb: [...vor.neighbors(i)], eligible: radial(c[0], c[1]) < MISSION_R - 30 };
  });
  const cellOf = new Int16Array(N * N); let last = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { last = del.find(x + 0.5, y + 0.5, last); cellOf[idx(x, y)] = last; }
  map.s1 = { rawPoints: raw, cells, cellOf }; map._del = del;
  map.cells = cells; map.cellOf = cellOf;
}

// ---------------------------------------------------------------- step 2: graph, special cells, roads
export function step2(map, S) {
  const rnd = mulberry32(S ^ 0x2222), cells = map.cells;
  const el = cells.filter(c => c.eligible);
  const edgeW = (u, v) => {
    const a = Math.min(u, v), b = Math.max(u, v);
    const j = mulberry32(S ^ (a * 4099 + b * 131))();
    let w = dist(cells[u].c, cells[v].c) * (0.85 + 0.7 * j);
    if (!cells[u].eligible || !cells[v].eligible) w *= 2.5;
    const kk = a * 4099 + b; let ob = obstructCache.get(kk); if (!ob) { ob = edgeObstruction(map, cells[a].c, cells[b].c); obstructCache.set(kk, ob); }
    w += ob.mass * 400 + Math.min(ob.cross, 4) * 14;
    if (map.terrain) { const dt = Math.abs(map.terrain.cellTier[u] - map.terrain.cellTier[v]); w += dt >= 2 ? 160 : dt * 12; } // prefer a gentle approach
    return w;
  };
  // Keep a long cross-field operation in the mix. Always maximizing
  // both distances pushed all three sites to the edge in every seed.
  const plan = mulberry32(S ^ 0xa17);
  const spread = plan(), crossing = spread > .75;
  const edgeish = el.filter(c => MISSION_R - radial(c.c[0], c.c[1]) < 62);
  const D = edgeish[Math.floor(rnd() * edgeish.length)];
  const separation = lerp(154, 440, spread / .75);
  const exits = el.filter(c => dist(c.c, D.c) > 120).map(c => {
    const gap = dist(c.c, D.c);
    return { cell: c, score: (crossing ? gap : -Math.abs(gap - separation)) + rnd() * 45 };
  });
  const E = exits.sort((a, b) => b.score - a.score)[0].cell;
  // Vary the relative lengths of the two legs without letting the
  // objective sit on the drop point or right next to extraction.
  const travel = lerp(475, 687, plan()), share = lerp(.35, .65, plan());
  const relays = el.filter(c => c !== D && c !== E).map(c => {
    const out = dist(c.c, D.c), back = dist(c.c, E.c);
    const fit = Math.abs(out - share * travel) + Math.abs(back - (1 - share) * travel);
    const score = crossing ? Math.min(out, back) : -fit - 4 * Math.max(0, 165 - Math.min(out, back));
    return { cell: c, score: score + rnd() * 30 };
  });
  const O = relays.sort((a, b) => b.score - a.score)[Math.floor(rnd() * 2)].cell;
  // hub cells (junctions)
  const hubs = [];
  for (const c of shuffle(el.slice(), rnd)) {
    if (hubs.length >= 4) break;
    if ([D, E, O].some(k => dist(k.c, c.c) < 42) || hubs.some(h => dist(h.c, c.c) < 55)) continue;
    hubs.push(c);
  }
  const keys = [D, E, O, ...hubs];
  // detour terrain (rock masses, ridges, ravines, rivers, lakes) is planned BEFORE the roads so the road graph routes around it
  map.D = D; map.E = E; map.O = O; map._hubs = hubs; const nat = naturalHeight(map, S);
  const keyPts = [[D.c[0], D.c[1], DPARAMS.keyClear], [E.c[0], E.c[1], DPARAMS.keyClear], [O.c[0], O.c[1], map.stronghold ? 47 : DPARAMS.keyClear], ...hubs.map(h => [h.c[0], h.c[1], 8]), ...(map.plots?.fort ? [[map.plots.fort.cx, map.plots.fort.cy, map.stronghold ? 69 : DPARAMS.keyClear]] : [])];
  planFeatures(map, S, nat.Hs, keyPts, map.featLevel);
  const obstructCache = new Map();
  // dijkstra from each key
  function dijkstra(src) {
    const d = new Float64Array(cells.length).fill(Infinity), par = new Int32Array(cells.length).fill(-1);
    d[src] = 0; const h = new MinHeap(); h.push(0, src);
    while (h.size) {
      const [dd, u] = h.pop(); if (dd > d[u]) continue;
      for (const v of cells[u].nb) { const nd = dd + edgeW(u, v); if (nd < d[v]) { d[v] = nd; par[v] = u; h.push(nd, v); } }
    }
    return { d, par };
  }
  const sp = keys.map(k => dijkstra(k.id));
  const pathOf = (i, j) => { const p = []; let u = keys[j].id; while (u !== -1) { p.push(u); u = sp[i].par[u]; } return p.reverse(); };
  const pairs = [];
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) pairs.push({ i, j, cost: sp[i].d[keys[j].id] });
  pairs.sort((a, b) => a.cost - b.cost);
  const uf = keys.map((_, i) => i); const find = a => (uf[a] === a ? a : (uf[a] = find(uf[a])));
  const chosen = [], mstSet = new Set();
  const take = (i, j, kind) => { chosen.push({ i, j, kind, path: pathOf(i, j) }); };
  const iD = 0, iE = 1, iO = 2;
  take(Math.min(iD, iO), Math.max(iD, iO), 'main'); uf[find(iD)] = find(iO); mstSet.add(`${Math.min(iD, iO)}-${Math.max(iD, iO)}`);
  take(Math.min(iO, iE), Math.max(iO, iE), 'main'); uf[find(iO)] = find(iE); mstSet.add(`${Math.min(iO, iE)}-${Math.max(iO, iE)}`);
  for (const p of pairs) { if (find(p.i) !== find(p.j)) { uf[find(p.i)] = find(p.j); take(p.i, p.j, 'mst'); mstSet.add(`${p.i}-${p.j}`); } }
  const used = new Set(); const ek = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  for (const c of chosen) for (let q = 0; q < c.path.length - 1; q++) used.add(ek(c.path[q], c.path[q + 1]));
  let loops = 0;
  for (const p of pairs) {
    if (loops >= 2) break; if (mstSet.has(`${p.i}-${p.j}`) || p.cost > 175) continue;
    const path = pathOf(p.i, p.j); let fresh = 0;
    for (let q = 0; q < path.length - 1; q++) if (!used.has(ek(path[q], path[q + 1]))) fresh++;
    if (fresh < 2) continue;
    chosen.push({ i: p.i, j: p.j, kind: 'loop', path }); loops++;
    for (let q = 0; q < path.length - 1; q++) used.add(ek(path[q], path[q + 1]));
  }
  // chains between junction nodes -> smoothed polylines
  const adj = new Map();
  for (const k of used) { const [a, b] = k.split('-').map(Number); (adj.get(a) || adj.set(a, []).get(a)).push(b); (adj.get(b) || adj.set(b, []).get(b)).push(a); }
  const seen = new Set(), chains = [];
  const walk = (start, next) => {
    const ch = [start]; let prev = start, cur = next; seen.add(ek(prev, cur));
    for (;;) {
      ch.push(cur); const nbs = adj.get(cur);
      if (nbs.length !== 2) break;
      const nx = nbs[0] === prev ? nbs[1] : nbs[0];
      if (seen.has(ek(cur, nx))) break;
      seen.add(ek(cur, nx)); prev = cur; cur = nx;
    }
    chains.push(ch);
  };
  for (const [n, nbs] of adj) if (nbs.length !== 2) for (const m of nbs) if (!seen.has(ek(n, m))) walk(n, m);
  for (const [n, nbs] of adj) for (const m of nbs) if (!seen.has(ek(n, m))) walk(n, m);
  const roads = chains.map(ch => ({ nodes: ch, raw: ch.map(i => cells[i].c), pts: chaikin(ch.map(i => cells[i].c), 3) }));
  // raster distance field
  const mask = new Uint8Array(N * N);
  for (const r of roads) for (let q = 0; q < r.pts.length - 1; q++) {
    const [x0, y0] = r.pts[q], [x1, y1] = r.pts[q + 1]; const L = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.ceil(L / 0.4));
    for (let s = 0; s <= n; s++) { const x = Math.floor(lerp(x0, x1, s / n)), y = Math.floor(lerp(y0, y1, s / n)); if (x >= 0 && y >= 0 && x < N && y < N) mask[idx(x, y)] = 1; }
  }
  const roadDist = edt(mask, N, N);
  map.D = D; map.E = E; map.O = O; map.hubs = hubs; map.keys = keys.map(k => k.id);
  map.roads = roads; map.roadUsed = [...used].map(k => k.split('-').map(Number));
  map.roadChosen = chosen.map(c => ({ kind: c.kind, from: keys[c.i].id, to: keys[c.j].id, path: c.path }));
  map.roadDist = roadDist; map.roadMask = mask;
  computeCrossings(map); // pass gaps / bridges / fords where roads meet blocking features
  map.s2 = { loops, keyCount: keys.length, edges: cells.reduce((a, c) => a + c.nb.length, 0) / 2 };
}

// ---------------------------------------------------------------- step 3: stamps
function transformStamp(tplId, cx, cy, quarter, mirror) {
  const tpl = TEMPLATES[tplId];
  if (!tpl.rows) return { ...tpl, type: tplId, cx, cy, quarter, mirror, grid: [], stores: [],
    x0: Math.round(cx - tpl.w), y0: Math.round(cy - tpl.h), R: Math.max(tpl.w, tpl.h) * STAMP_CELL * .54 };
  const grid = rotateRows(tpl.rows, quarter, mirror);
  const h = grid.length, w = grid[0].length;
  const x0 = Math.round(cx - w), y0 = Math.round(cy - h), stores = [];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (grid[j][i] === 'a')
    stores.push([x0 + (i + .5) * STAMP_CELL, y0 + (j + .5) * STAMP_CELL]);
  return {
    type: tplId, kind: tpl.kind, label: tpl.label, floor: tpl.floor, flat: tpl.flat,
    cx, cy, quarter, mirror, w, h, grid, shelf:tpl.shelf, tier:tpl.tier, rise: tpl.rise, keep: tpl.keep, wire: tpl.wire,
    lanes: mirror ? tpl.lanes?.map(lane=>lane.map(([x,z])=>[-x,z])) : tpl.lanes,
    x0, y0, stores,
    R: 0.5 * Math.max(w, h) * STAMP_CELL * 1.08,
  };
}
// v9 irregular coastline: per-angle bay depth (0..34 m into the mission circle), never cutting a route, key or hub
function buildCoast(map, S) {
  const nz = makeNoise(S ^ 0xc0a5), B = 360, dep = new Float32Array(B), lim = new Float32Array(B).fill(60);
  for (let a = 0; a < B; a++) { const th = a / B * 6.2832, c = Math.cos(th), s = Math.sin(th); const v = nz.fbm(c * 1.6 + 5, s * 1.6 - 3, 3) * 1.25 + 0.35 * nz.fbm(c * 6 + 1, s * 6, 2); dep[a] = 38 * smoothstep(-0.05, 0.45, v); }
  const bin = (x, y) => ((Math.round(Math.atan2(y - CX, x - CX) / 6.2832 * B) % B) + B) % B;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = idx(x, y); if (map.roadDist[i] < ROAD_HALF + 3) { const r = radial(x + .5, y + .5), b = bin(x, y); for (let db = -3; db <= 3; db++) { const bb = (b + db + B) % B; lim[bb] = Math.min(lim[bb], MISSION_R - r - 14); } } }
  for (const c of [map.D, map.E, map.O, ...(map._hubs || [])]) { const r = radial(c.c[0], c.c[1]), b = bin(c.c[0], c.c[1]); for (let db = -8; db <= 8; db++) { const bb = (b + db + B) % B; lim[bb] = Math.min(lim[bb], MISSION_R - r - 45); } }
  for (const q of (map.plots?.sites ?? [])) { const r = radial(q.cx, q.cy), b = bin(q.cx, q.cy); for (let db = -14; db <= 14; db++) { const bb = (b + db + B) % B; lim[bb] = Math.min(lim[bb], MISSION_R - r - q.clearance - 12); } } // keep bays clear of foundations
  for (let a = 0; a < B; a++) dep[a] = Math.max(0, Math.min(dep[a], lim[a]));
  const sm = new Float32Array(B); for (let a = 0; a < B; a++) { let s = 0, w = 0; for (let k = -4; k <= 4; k++) { const ww = 5 - Math.abs(k); s += Math.min(dep[(a + k + B) % B], lim[(a + k + B) % B] < 0 ? 0 : 99) * ww; w += ww; } sm[a] = Math.max(0, Math.min(s / w, Math.max(0, lim[a]))); }
  map.coast = sm; map.coastR = (x, y) => { const f = ((Math.atan2(y - CX, x - CX) / 6.2832 * B) % B + B) % B, a0 = Math.floor(f), t = f - a0; return MISSION_R - lerp(sm[a0 % B], sm[(a0 + 1) % B], t); };
}
// Fit the relay yard to the surrounding slopes before grading it. Its
// open edge faces downhill. On a level site keep the enclosed courtyard.
function relayYard(map) {
  const [x, y] = map.O.c, k = idx(Math.floor(x), Math.floor(y));
  const h = map._nat.Hb, run = 27;
  const sides = [N, -1, -N, 1].map(step => h[k + run * step]);
  const low = Math.min(...sides), range = Math.max(...sides) - low;
  const type = range < 2.4 ? 'objective' : range < 4.5 ? 'objective_yard' : 'objective_shelf';
  return { type, quarter: sides.indexOf(low) };
}

export function step3(map, S, objectiveStamp) {
  buildCoast(map, S);
  const rnd = mulberry32(S ^ 0x3333), cells = map.cells, d = map.difficulty;
  const stamps = [];
  const core = (cell, tpl, role, quarter = Math.floor(rnd() * 4), mirror = rnd() < .5) => {
    const s = transformStamp(tpl, cell.c[0], cell.c[1], quarter, mirror);
    s.role = role; s.cell = cell.id; stamps.push(s); return s;
  };
  const yard = relayYard(map);
  const sD = core(map.D, 'drop', 'drop'), sE = core(map.E, 'extract', 'extract');
  const sO = objectiveStamp ? core(map.O, objectiveStamp, 'objective', 0, map.stronghold && map.O.c[0] < map.D.c[0]) : core(map.O, yard.type, 'objective', yard.quarter);
  const special = new Set([map.D.id, map.E.id, map.O.id]);
  sE.site = map.plots?.sites[0]; sO.site = map.plots?.sites[1];
  const fort = map.plots?.fort;
  if (fort) {
    // The loading cut is downhill towards the other workplace. The
    // entrance and its full truck track change sides with the buildings.
    const sf = map.stronghold
      ? transformStamp('citadel', fort.cx, fort.cy, 0, map.O.c[0] < fort.cx)
      : transformStamp('outpost_fort', fort.cx, fort.cy, Math.floor(rnd()*4), rnd()<.5);
    sf.role = 'outpost';
    sf.site = fort;
    sf.cell = map.cellOf[idx(Math.floor(fort.cx), Math.floor(fort.cy))];
    stamps.push(sf);
  }
  // Space outposts and resource stops between the key sites.
  const nOut = 2 + Math.ceil(d / 4), nPoi = 4, nCrater = 3;
  const plan = [], available = [];
  const nextOutpost = () => {
    if (!available.length) available.push(...OUTPOST_VARIANTS);
    return available.splice(Math.floor(rnd() * available.length), 1)[0];
  };
  // The two-worksite operation has one vehicle shop, a second smaller
  // service or supply yard, a watch and two roadside crews. Compare the
  // through legs, not just the nearest unused polygon. Keep a lane clear.
  const legs=travelLegs(map);
  if (map.stronghold && fort) {
    const leg = (tpl, via, scout = false) => plan.push({kind:'outpost',tpl:()=>tpl,minD:70,
      minO:scout ? 56 : 68,minE:scout ? 44 : 57,near:true,via,scout});
    // Heavy traffic suits a long stretch. Rotate which road has the yard
    // without always making the first fight the same one.
    const routes=legs.slice(0,3).map(path=>({path,weight:dist(...path)*(.55+rnd())}))
      .sort((a,b)=>b.weight-a.weight);
    leg('motor_pool',routes[0].path);
    leg(['outpost_workshop','outpost_pump','outpost_depot'][Math.floor(rnd()*3)],routes[1].path);
    leg('outpost_watch',routes[2].path);
    leg('sentry',null,true);
    leg('weighbridge',null,true);
  } else for (let i = fort ? 1 : 0; i < nOut; i++) plan.push({ kind: 'outpost', tpl: nextOutpost, minD: 70, minO: 45, minE: 55, near: true });
  for (let i = 0; i < nPoi; i++) plan.push({ kind: 'poi', tpl: () => POI_VARIANTS[(i + (S >>> 0)) % POI_VARIANTS.length], minD: 45, minO: 35, minE: 35, near: false });
  for (let i = 0; i < nCrater; i++) plan.push({ kind: 'crater', tpl: () => 'crater', minD: 40, minO: 30, minE: 30, near: false });
  const rejects = [];
  for (const p of plan) {
    const tplId = p.tpl(); let placed = null;
    // Preserve a flank into each worksite. Two small crews on opposite
    // lips of one basin can inadvertently close both routes around it.
    const occupied = p.scout && [map.O.c, [fort.cx,fort.cy], map.E.c].filter(center =>
      stamps.some(s=>s.roadside && dist(center,[s.cx,s.cy]) < 90));
    if (p.scout) {
      // A checkpoint takes an unwatched stretch. Covering both routes
      // back to the pad matters more than adding a fourth yard to a road.
      const exposure = ([a,b]) => {
        let open = Math.min(240,dist(a,b));
        for (const s of stamps) if (s.role==='outpost' && !s.keep)
          open -= Math.max(0,s.R+38-segmentDistance(s.cx,s.cy,...a,...b))*6;
        return open+23*rnd();
      };
      p.via=legs.map(leg=>({leg,score:exposure(leg)})).sort((a,b)=>b.score-a.score)[0].leg;
    }
    const siteCost = (x,y) => occupied && occupied.some(center=>dist(center,[x,y])<90) ? 70 : 0;
    for (const relax of [1, 0.85, 0.7, 0.55]) {
      const cand = shuffle(cells.filter(c => c.eligible && !special.has(c.id) && !stamps.some(s => s.cell === c.id)), rnd);
      let best = null, viable = 0;
      const via = p.via?.flat();
      const offset = via && ((x,y) => segmentDistance(x,y,...via));
      if (via) cand.sort((a,b)=>offset(...a.c)+siteCost(...a.c)-offset(...b.c)-siteCost(...b.c));
      for (const c of cand) {
        if (dist(c.c, sD.cell !== undefined ? [sD.cx, sD.cy] : c.c) < p.minD * relax) continue;
        if (dist(c.c, [sO.cx, sO.cy]) < p.minO * relax || dist(c.c, [sE.cx, sE.cy]) < p.minE * relax) continue;
        const quarter = Math.floor(rnd() * 4), mirror = rnd() < 0.5;
        let found = false;
        for (let t = 0; t < 36; t++) {
          const x = t === 0 ? c.c[0] : lerp(c.c[0], c.poly[Math.floor(rnd() * c.poly.length)][0], rnd() * 0.9);
          const y = t === 0 ? c.c[1] : lerp(c.c[1], c.poly[Math.floor(rnd() * c.poly.length)][1], rnd() * 0.9);
          const R = Math.max(TEMPLATES[tplId].w,TEMPLATES[tplId].h) * STAMP_CELL * .54;
          if (via && dist([x,y],map.D.c)<Math.max(60,p.minD*relax)) continue;
          // A candidate may be offset well beyond its cell centre. Keep
          // the crew's initial beat outside the shuttle landing circle.
          if (via && dist([x,y],map.E.c)<R+36) continue;
          if (radial(x, y) > map.coastR(x, y) - R - 10) continue;
          if (map.feat.dist[idx(Math.floor(x), Math.floor(y))] < R * 1.2 + 11) continue; // leave enough run between a foundation and the bank
          if (map.terrain.edgeDist[idx(Math.floor(x), Math.floor(y))] < R + 4) continue; // v3: stamps sit on one tier, never across a cliff
          { let hh = map.terrain.hillH[idx(Math.floor(x), Math.floor(y))]; for (let a = 0; a < 8; a++) hh = Math.max(hh, map.terrain.hillH[idx(clamp(Math.floor(x + Math.cos(a * 0.785) * R), 0, N - 1), clamp(Math.floor(y + Math.sin(a * 0.785) * R), 0, N - 1))]); if (hh > 1.0) continue; } // v4: stamps never sit on a hill / ridge spine
          if (!pointInPoly(x, y, c.poly)) continue;
          if (stamps.some(o => dist([o.cx, o.cy], [x, y]) < o.R + R + (o.keep ? (p.scout ? 15 : 29) : 5))) continue;
          const rd = map.roadDist[idx(Math.floor(x), Math.floor(y))];
          if (rd < R * 0.85 + ROAD_HALF + 1) continue;
          // Gentle ground costs less cut and fill. Do not force every
          // outpost into the very lowest part of its Voronoi cell.
          const k = idx(Math.floor(x), Math.floor(y)), h = map._nat.Hs, r = Math.ceil(R);
          const relief = Math.hypot(h[k + r] - h[k - r], h[k + N*r] - h[k - N*r]);
          let score = rnd()*.75 - .23*relief, face=quarter;
          if (via) {
            // A little higher than the approach is useful. A ridge cutting
            // through the middle of a building is not.
            // Score the view from the actual gate, not just the centre.
            // A crew can see passing traffic from one verge, while the
            // opposite bank remains a way round.
            score -= siteCost(x,y)*.22;
            const gap=offset(x,y);
            score -= (p.scout ? .22 : .114)*Math.abs(gap-(p.scout ? R+6 : R+9));
            let mouth=-Infinity;
            for (let q=0;q<4;q++) {
              const dx=[0,-1,0,1][q], dy=[1,0,-1,0][q], g=R+(p.scout ? 5 : 7);
              const gx=x+g*dx, gy=y+g*dy, j=idx(Math.floor(gx),Math.floor(gy));
              const bank=map.feat.dist[j], flank=map.terrain.edgeDist[j];
              const approach=Math.min(1,Math.min(bank,flank)/7);
              // Keep the watch's firing lane clear of the larger yard's
              // approach. Guard the road without watching both detours.
              const overlap=tplId==='outpost_watch' && stamps.some(o=>o.role==='outpost' && !o.keep &&
                Math.hypot(o.cx-gx,o.cy-gy)<o.R+72);
              const sight=2*approach-(overlap ? 5 : 0)-.07*Math.min(26,map.roadDist[j])-.165*offset(gx,gy)
                -.8*Math.max(0,h[j]-h[k]-.5);
              if (sight>mouth) { mouth=sight; face=q; }
            }
            score+=mouth+(p.scout ? Math.min(1.25,Math.abs(h[k]-h[k+14*N])*.28) : 0);
            const side = Math.min(h[k + r], h[k-r], h[k+N*r], h[k-N*r]);
            score += .31*Math.min(3,h[k]-side);
            found = true;
          }
          if (p.near) score -= Math.min(40,Math.abs(rd-(R+9)))*(p.scout ? .039 : .056); else score += Math.min(rd, 60) * 0.02;
          if (!best || score > best.score) best = { s:transformStamp(tplId,x,y,face,mirror), score, cell:c };
        }
        if (best && (!via || (found && ++viable >= (p.scout ? 6 : 4)))) break;
      }
      if (best) { placed = best; if (relax < 1) rejects.push(`${p.kind}: relaxed distances to ${relax}`); break; }
    }
    if (placed) {
      let { s } = placed;
      if (p.near && !p.via) {
        // Face the worn entrance towards a nearby travel corridor. Reorient
        // about the centre, without changing its distance budget.
        const k = idx(Math.floor(s.cx), Math.floor(s.cy)), r = Math.round(s.R);
        const sides = [N, -1, -N, 1].map(step => map.roadDist[k + r * step]);
        s = transformStamp(tplId, s.cx, s.cy, sides.indexOf(Math.min(...sides)), s.mirror);
      }
      if (p.scout) s.roadside=true;
      s.cell = placed.cell.id; s.role = p.kind; stamps.push(s);
    }
    else rejects.push(`${p.kind}: no valid cell`);
  }
  stamps.forEach((s, i) => (s.id = i));
  // rasterise
  const stampId = new Int16Array(N * N).fill(-1), stampCode = new Uint8Array(N * N), stampCh = new Uint8Array(N * N);
  for (const s of stamps) {
    for (let j = 0; j < s.grid.length; j++) for (let i = 0; i < s.w; i++) {
      const ch = s.grid[j][i]; if (ch === ' ') continue;
      for (let dy = 0; dy < STAMP_CELL; dy++) for (let dx = 0; dx < STAMP_CELL; dx++) {
        const x = s.x0 + i * STAMP_CELL + dx, y = s.y0 + j * STAMP_CELL + dy; if (x < 0 || y < 0 || x >= N || y >= N) continue;
        const k = idx(x, y); stampId[k] = s.id; stampCh[k] = ch.charCodeAt(0);
        stampCode[k] = SOLID.has(ch) ? 2 : FLOOR.has(ch) ? 1 : 3; // 3 = rim/bowl (terrain shaping, walkable)
      }
    }
  }
  const fmask = new Uint8Array(N * N); for (let i = 0; i < N * N; i++) fmask[i] = stampCode[i] ? 1 : 0;
  map.stamps = stamps; map.stampId = stampId; map.stampCode = stampCode; map.stampCh = stampCh;
  map.stampDist = edt(fmask, N, N);
  map.s3 = { rejects };
}
