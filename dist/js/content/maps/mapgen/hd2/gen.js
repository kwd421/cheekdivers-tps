// The user's Helldivers-2-style map generator v10.1 (helldivers-mapgen-v10.1-for-claude.zip,
// web/src/gen.js (step 6 and the entry)), adapted for the field (docs/agents/features.md).
import { N, BORDER, CX, MISSION_R, OOB_R, OOB_BAND, radial, hashStr, MinHeap, edt } from "./util.js";
import { OOB_MODEL, DETOUR_RULES, PARAMS as DPARAMS, KIND as DKIND } from "./detour.js";
import { TPARAMS, TIER_NAMES } from "./terrain5.js";
import { ROAD_HALF, SLOPE_BLOCK_DEG, PLANETS, idx, sampleH } from "./gen-common.js";
import { step1, step2, step3 } from "./gen-plan.js";
import { step4 } from "./gen-ground.js";
import { step5, nearestPassable } from "./gen-reach.js";

export { N, BORDER, MISSION_R, OOB_R, OOB_BAND, CX };
export { OOB_MODEL, DETOUR_RULES, DKIND, DPARAMS, TPARAMS, TIER_NAMES };
export { ROAD_HALF, SLOPE_BLOCK_DEG, PLANETS, sampleH };

// ---------------------------------------------------------------- step 6: nav grid, quadtree "navmesh preview", A* paths
function astar(map, a, b, { g, par }) {
  if (a < 0 || b < 0) return null;
  g.fill(Infinity);
  par.fill(-1);
  const hp = new MinHeap();
  const pass = map.passable, ax = a % N, ay = (a / N) | 0, bx = b % N, by = (b / N) | 0;
  const hfn = (x, y) => { const dx = Math.abs(x - bx), dy = Math.abs(y - by); return (dx + dy) + (Math.SQRT2 - 2) * Math.min(dx, dy); };
  g[a] = 0; hp.push(hfn(ax, ay), a);
  while (hp.size) {
    const [priority, c] = hp.pop(); if (c === b) break;
    const cx = c % N, cy = (c / N) | 0, gc = g[c];
    if (priority > gc + hfn(cx, cy)) continue; // Already expanded at a lower cost.
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue; const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= N || y >= N) continue; const k = idx(x, y); if (!pass[k]) continue;
      if (dx && dy && (!pass[idx(cx + dx, cy)] || !pass[idx(cx, cy + dy)])) continue;
      const step = (dx && dy ? Math.SQRT2 : 1) * (1 + 3 * map.slope5[k]) * (map.roadDist[k] < ROAD_HALF ? 0.7 : 1);
      const ng = gc + step; if (ng < g[k]) { g[k] = ng; par[k] = c; hp.push(ng + hfn(x, y), k); }
    }
  }
  if (par[b] === -1 && a !== b) return null;
  const path = []; for (let c = b; c !== -1; c = par[c]) path.push([c % N + 0.5, ((c / N) | 0) + 0.5]); path.reverse();
  let len = 0; for (let i = 1; i < path.length; i++) len += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
  return { pts: path, len };
}
function step6(map, preview) {
  const pass = map.passable;
  // The viewer's quadtree of walkable cells (its "navmesh preview", map.nav.leaves) is left out: nothing here reads it.
  const kOf = s => nearestPassable(pass, s.cx, s.cy);
  const [sD, sE, sO] = map.stamps; const kD = kOf(sD), kE = kOf(sE), kO = kOf(sO);
  const scratch = { g: new Float64Array(N * N), par: new Int32Array(N * N) };
  const paths = { DO: astar(map, kD, kO, scratch), OE: astar(map, kO, kE, scratch), DE: astar(map, kD, kE, scratch) };
  let walk = 0; for (let i = 0; i < N * N; i++) walk += pass[i];
  const clearance = preview ? edt(map.blocked, N, N) : undefined;
  map.nav = { paths, clearance, walkable: walk };
  map.s6 = { walkable: walk, walkPct: walk / (N * N), lenDO: paths.DO && paths.DO.len, lenOE: paths.OE && paths.OE.len, lenDE: paths.DE && paths.DE.len };
}

export function generate({ seed = 1, planet = 'temperate', difficulty = 5, detour = 3, fallback = true, archetype = null, preview = true, objectiveStamp } = {}) {
  const t0 = (typeof performance !== 'undefined' ? performance : Date).now();
  const S = hashStr(seed) ^ 0x9e3779b9;
  let map, attempts = 0; const tries = [];
  // detour level 3 = all features, 2 = no linear ones (ridge/ravine/river), 1 = only rock masses, 0 = none. If a map ever fails the route check we retry with fewer features.
  for (let level = detour; level >= 0; level--) {
    attempts++;
    map = { seed, planet, difficulty, N, BORDER, MISSION_R, OOB_R, pal: PLANETS[planet] || PLANETS.temperate, featLevel: level, archOverride: archetype, stronghold: objectiveStamp === 'compound' };
    step1(map, S); step2(map, S); step3(map, S, objectiveStamp); step4(map, S, preview); step5(map, preview); step6(map, preview);
    const p = map.nav.paths, s5 = map.s5;
    const inBounds = p.DO && p.OE && p.DE && [p.DO, p.OE, p.DE].every(q => q.pts.every(([x, y]) => radial(x, y) < MISSION_R));
    map.routeOk = !!(inBounds && s5.okO && s5.okE && s5.okFeatOnly); map.routeWhy = { inBounds: !!inBounds, okO: s5.okO, okE: s5.okE, okFeatOnly: s5.okFeatOnly, level };
    tries.push(map.routeWhy);
    if (map.routeOk || !fallback) break;
  }
  map.detourLevel = map.featLevel; map.attempts = attempts; map.tries = tries;
  map.genMs = (typeof performance !== 'undefined' ? performance : Date).now() - t0;
  return map;
}

export function exportMap(map) {
  const rle = []; let v = map.passable[0], c = 0; for (let i = 0; i < N * N; i++) { if (map.passable[i] === v) c++; else { rle.push(c); c = 1; v = map.passable[i]; } } rle.push(c);
  return {
    generator: 'helldivers-mapgen (approximation of publicly described approach; not Arrowhead code)',
    params: { seed: map.seed, planet: map.planet, difficulty: map.difficulty }, size: N,
    cells: map.cells.map(c => ({ id: c.id, site: c.site.map(n => +n.toFixed(1)), center: c.c.map(n => +n.toFixed(1)), neighbors: c.nb })),
    special: { drop: map.D.id, extraction: map.E.id, objective: map.O.id },
    roads: map.roads.map(r => r.pts.map(p => p.map(n => +n.toFixed(1)))),
    stamps: map.stamps.map(s => ({ id: s.id, type: s.type, role: s.role, cell: s.cell, center: [+s.cx.toFixed(1), +s.cy.toFixed(1)], quarterTurns: s.quarter, mirror: s.mirror, origin: [s.x0, s.y0], cells: [s.w, s.h], rows: s.grid.map(r => r.join('')) })),
    props: map.props.filter(p => p.alive).map(p => [p.kind[0], +p.x.toFixed(1), +p.y.toFixed(1), +p.s.toFixed(2)]),
    nav: { gridSize: N, startWalkable: map.passable[0], rleWalkable: rle, paths: Object.fromEntries(Object.entries(map.nav.paths).map(([k, p]) => [k, p ? { length: +p.len.toFixed(1) } : null])) },
    stats: { s2: map.s2, s3: map.s3, s4: map.s4, s5: map.s5, s6: map.s6 },
    oob: { ...map.oob, bandCells: undefined },
    detour: { level: map.detourLevel, attempts: map.attempts, routeOk: map.routeOk, features: map.feat.list.map(f => ({ kind: f.kind, halfWidthM: +f.r0.toFixed(1), heightM: +f.hm.toFixed(1), pts: f.pts.filter((_, i) => i % 4 === 0).map(p => p.map(n => +n.toFixed(1))) })), crossings: map.crossings.map(c => ({ type: c.type, at: [+c.cx.toFixed(1), +c.cy.toFixed(1)], lengthM: +c.len.toFixed(1) })), log: map.feat.log },
  };
}
