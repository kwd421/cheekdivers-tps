// What a field layout must pass, measured with the game's own numbers
// (docs/level-design/game-metrics.md): reach, second routes, where enemies
// stand, how bare the ground is, how far each site is on foot.
import { shapeOverlaps } from "../../../engine/areas.js";
import { walkGrid, distances, wayBack, secondRoute, coverDistance } from "./field-kit.js";

const WALK = 3.25; // m/s
export const SIGHT = { scav: 15, guard: 15, foreman: 16, signalChief: 16, boss: 16, marksman: 42 };
const NOISE = 29; // a carbine shot: groups closer than this answer each other

// The cells of a way as metres walked (a diagonal step is 1.41 m).
const metres = (grid, cells) => cells.reduce((sum, k, i) => sum + (i && Math.abs(k - cells[i - 1]) !== 1 && Math.abs(k - cells[i - 1]) !== grid.W ? Math.SQRT2 : 1), 0);

// Patrol points that ended up inside something (cover is placed after the
// garrisons) move to the nearest standable spot; the spawn follows the first.
export function settle(field, grid = walkGrid(field), { reserve = false } = {}) {
  const buildings = field.of("building"), occupied = [];
  const indoors = (x, z) => buildings.some((b) => Math.hypot(x - b.x, z - b.z) < Math.max(b.w, b.d) / 2);
  const drop = reserve && { shape: "round", ...field.settings.spawn, radius: 36 };
  let moved = 0;
  for (const e of field.of("enemySpawn")) {
    for (const p of e.patrol) {
      const first = p === e.patrol[0];
      const valid = q => clear(grid, q.x, q.z) && (!reserve ||
        (!shapeOverlaps(drop, q) && (!e.patrolArea || shapeOverlaps(e.patrolArea, q)) &&
          (!first || !occupied.some(area => shapeOverlaps(area, q)))));
      if (indoors(p.x, p.z) || valid(p)) continue;
      const spot = nearestClear(p, valid, reserve);
      if (spot) { p.x = spot.x; p.z = spot.z; moved++; }
      else if (reserve) return null;
    }
    e.x = e.patrol[0].x; e.z = e.patrol[0].z;
    if (reserve) occupied.push({ shape: "round", x: e.x, z: e.z, radius: 1.2 });
  }
  return moved;
}
const nearestClear = (p, valid, reserve) => {
  for (let r = 1; r <= (reserve ? 15 : 6); r += 0.5) for (let a = 0; a < 12; a++) {
    const x = p.x + Math.cos(a / 12 * Math.PI * 2) * r, z = p.z + Math.sin(a / 12 * Math.PI * 2) * r;
    const point = { x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10 };
    if (valid(reserve ? point : { x, z })) return point;
  }
  return null;
};
// Standable with half a metre to spare all round.
export const clear = (grid, x, z) => [[0, 0], [0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]].every(([dx, dz]) => grid.open[grid.cell(x + dx, z + dz)]);

// A site's centre may hold cover or a tower. Check the nearest open cell.
export function near(grid, [x, z]) {
  for (let r = 0; r < 9; r++) for (let a = 0; a < 8; a++) {
    const p = [x + Math.cos(a) * r, z + Math.sin(a) * r];
    if (grid.open[grid.cell(...p)]) return p;
  }
  return [x, z];
}

function reached(grid, [x, z], targets) {
  if (!clear(grid, x, z)) return null;
  // A corner shared by two cells is not a passage.
  const dist = distances(grid, x, z, null, { diagonal: false });
  return targets.every(k => grid.open[k] && dist[k] >= 0) ? dist : null;
}

export function fieldReachable({ field, starts, goals, exits }, grid = walkGrid(field)) {
  const targets = [...goals.map(goal => near(grid, goal)), ...exits].map(p => grid.cell(...p));
  return starts.every(start => reached(grid, start, targets));
}

// One continuous floor from the drop zone, without leaving the mission.
// Keep that same grid for settling guards and save one bit per metre for
// later patrols and drops (spawn-placement.js), including in the worker.
export function patrolGround({ field, starts, goals, exits, panel }, grid) {
  const { W, D, open } = grid, area = { shape: "round", ...field.settings.missionArea };
  const point = { x: 0, z: 0 };
  for (let j = 0; j < D; j++) {
    point.z = j + 0.5 - D / 2;
    for (let i = 0; i < W; i++) {
      point.x = i + 0.5 - W / 2;
      if (!shapeOverlaps(area, point)) open[j * W + i] = 0;
    }
  }
  if (!clear(grid, panel.x, panel.z)) return null;
  const targets = [...goals.map(goal => near(grid, goal)), ...exits, [panel.x, panel.z]];
  const dist = reached(grid, starts[0], targets.map(p => grid.cell(...p)));
  if (!dist) return null;
  const bytes = new Uint8Array(Math.ceil(open.length / 8));
  for (let k = 0; k < open.length; k++) {
    if (dist[k] < 0) open[k] = 0;
    else bytes[k >> 3] |= 1 << (k & 7);
  }
  const walk = { width: W, depth: D, bits: pack(bytes) };
  const [x, z] = exits[0];
  const fromEnd = distances(grid, x, z, null, { diagonal: false });
  walk.approach = approach(grid, x, z, fromEnd);
  return { dist, fromEnd, walk };
}

function pack(bytes) {
  let bits = "";
  for (let i = 0; i < bytes.length; i += 8192) bits += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(bits);
}

// A team sent to defend a pad must arrive during the defence. Keep a
// local mask of short routes to that pad (including the squad's spread).
// Grid steps are cardinal, so a straight diagonal costs up to sqrt(2).
// Leave room to walk round a post, but not a cliff. This is not a sight test.
function approach(grid, x, z, steps) {
  const radius = 48, size = 2 * radius + 1, bytes = new Uint8Array(Math.ceil(size * size / 8));
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const u = Math.floor(x) + i - radius + .5, v = Math.floor(z) + j - radius + .5;
    const cost = steps[grid.cell(u, v)], k = j * size + i;
    if (cost >= 0 && cost <= 1.55 * Math.hypot(u - x, v - z) + 3) bytes[k >> 3] |= 1 << (k & 7);
  }
  return { x, z, radius, bits: pack(bytes) };
}

// Read the final checked walk grid, with the same no-corner-cut rule as reachability.
export function requiredRoutes(grid, start, objective, exits) {
  const depot = near(grid, objective), options = { diagonal: false };
  const fromStart = distances(grid, ...start, null, options), fromDepot = distances(grid, ...depot, null, options);
  const center = k => [k % grid.W - grid.W / 2 + 0.5, Math.floor(k / grid.W) - grid.D / 2 + 0.5];
  const path = (from, dist, to) => {
    if (dist[grid.cell(...to)] < 0) return [];
    return [center(grid.cell(...from)), ...wayBack(grid, dist, ...to, options).reverse().map(center)];
  };
  return [path(start, fromStart, depot), ...exits.map(exit => path(depot, fromDepot, exit))];
}

// A generated trail must stay open through its bends after scatter and edge
// terrain. At a diagonal cell crossing, both neighboring cells must be open.
export function walkableTrail(grid, points) {
  let last = grid.cell(...points[0]);
  if (!grid.open[last]) return false;
  for (let i = 1; i < points.length; i++) {
    const [x, z] = points[i - 1], [endX, endZ] = points[i], dx = endX - x, dz = endZ - z;
    const count = Math.ceil((Math.abs(dx) + Math.abs(dz)) * 4);
    for (let j = 1; j <= count; j++) {
      const next = grid.cell(x + dx * j / count, z + dz * j / count);
      if (!grid.open[next]) return false;
      const column = next % grid.W - last % grid.W, row = next - last - column;
      if (column && row && !(grid.open[last + column] && grid.open[last + row])) return false;
      last = next;
    }
  }
  return true;
}

export function check({ field, starts, goals, exits, pieces }, { log = console.log, grid = walkGrid(field) } = {}) {
  const problems = [], notes = [];
  const cover = coverDistance(field, grid), enemies = field.of("enemySpawn"), buildings = field.of("building");
  // Inside a house: its rooms and doors are the builder's, not this grid's.
  const indoors = (x, z) => buildings.some((b) => { const c = Math.cos(b.rotation || 0), s = Math.sin(b.rotation || 0), dx = x - b.x, dz = z - b.z; return Math.abs(c * dx - s * dz) < b.w / 2 && Math.abs(s * dx + c * dz) < b.d / 2; });
  // Reach, time on foot, the barest stretch on each way.
  const times = [];
  const components = [];
  let fromStart;
  for (const start of starts) {
    const at = near(grid, start), dist = distances(grid, ...at);
    fromStart ??= dist;
    if (grid.open[grid.cell(...at)]) components.push(dist);
    for (const goal of [...goals, ...exits]) {
      const g = near(grid, goal);
      if (dist[grid.cell(...g)] < 0) { problems.push(`no way from ${start} to ${goal}`); continue; }
      if (!log) continue;
      const way = wayBack(grid, dist, ...g);
      let bare = 0, worst = 0;
      for (const k of way) { const x = k % grid.W - grid.W / 2 + 0.5, z = Math.floor(k / grid.W) - grid.D / 2 + 0.5; bare = cover[k] > 7 && !field.open(x, z) ? bare + 1 : 0; worst = Math.max(worst, bare); }
      times.push(metres(grid, way) / WALK);
      if (worst > 16) notes.push(`${worst} m with no cover within 7 m on the way ${start} -> ${goal}`);
    }
    for (const exit of exits) {
      const [x, z] = near(grid, exit);
      if (!secondRoute(grid, { x: at[0], z: at[1] }, { x, z })) problems.push(`one route only from ${start} to exit ${exit}`);
    }
    for (const e of enemies) for (const p of e.patrol) if (Math.hypot(p.x - start[0], p.z - start[1]) < 36) problems.push(`enemy ${e.id} (${e.role}) walks within 36 m of spawn ${start}`);
    for (const exit of exits) if (Math.hypot(exit[0] - start[0], exit[1] - start[1]) < 60) notes.push(`exit ${exit} is ${Math.hypot(exit[0] - start[0], exit[1] - start[1]).toFixed(0)} m from spawn ${start}`);
  }
  // Every patrol point must be standable and reachable from the patrol's first.
  for (const e of enemies) {
    const at = near(grid, [e.patrol[0].x, e.patrol[0].z]), origin = grid.cell(...at);
    let dist = grid.open[origin] && components.find(route => route[origin] >= 0);
    if (!dist) {
      dist = distances(grid, ...at);
      if (grid.open[origin]) components.push(dist);
    }
    for (const p of e.patrol) { const k = grid.cell(p.x, p.z); if (indoors(p.x, p.z)) continue; if (!grid.open[k]) problems.push(`${e.id} patrol point ${p.x},${p.z} is not standable`); else if (dist[k] < 0) problems.push(`${e.id} cannot walk to ${p.x},${p.z}`); }
  }
  // Loot must be reachable to within arm's length.
  for (const l of field.of("loot")) if (fromStart[grid.cell(...near(grid, [l.x, l.z]))] < 0) problems.push(`loot ${l.id} cannot be reached`);
  // Bare ground: walkable cells over 10 m from anything that hides or shields, outside the killing grounds.
  let walk = 0, bare = 0, reached = 0;
  for (let k = 0; k < grid.W * grid.D; k++) {
    if (!grid.open[k]) continue;
    walk++; reached += fromStart[k] >= 0;
    const x = k % grid.W - grid.W / 2 + 0.5, z = Math.floor(k / grid.W) - grid.D / 2 + 0.5;
    if (cover[k] > 10 && !field.open(x, z) && Math.abs(x) < grid.W / 2 - 10 && Math.abs(z) < grid.D / 2 - 10) bare++;
  }
  if (bare / walk > 0.12) problems.push(`bare ground: ${(bare / walk * 100).toFixed(1)}% of it is over 10 m from cover`);
  if (!log) return problems.length;
  if (reached / walk < 0.97) notes.push(`${((1 - reached / walk) * 100).toFixed(1)}% of the walkable ground cannot be reached`);
  // Enemy groups (posts within 12 m of each other) and which answer each other's shots.
  const groups = [];
  for (const e of enemies) {
    const at = e.patrol.reduce((a, p) => [a[0] + p.x / e.patrol.length, a[1] + p.z / e.patrol.length], [0, 0]);
    const g = groups.find((g) => Math.hypot(g.x - at[0], g.z - at[1]) < 14);
    if (g) { g.x = (g.x * g.n + at[0]) / (g.n + 1); g.z = (g.z * g.n + at[1]) / (g.n + 1); g.n++; } else groups.push({ x: at[0], z: at[1], n: 1 });
  }
  let chains = 0;
  for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) if (Math.hypot(groups[i].x - groups[j].x, groups[i].z - groups[j].z) < NOISE) chains++;
  // Ground a marksman can see from his walk.
  const marks = enemies.filter((e) => e.role === "marksman").flatMap((e) => e.patrol);
  let watched = 0;
  if (marks.length) for (let k = 0; k < grid.W * grid.D; k += 3) {
    if (!grid.open[k]) continue;
    const x = k % grid.W - grid.W / 2 + 0.5, z = Math.floor(k / grid.W) - grid.D / 2 + 0.5;
    if (marks.some((m) => { const d = Math.hypot(m.x - x, m.z - z); if (d > SIGHT.marksman || Math.abs(field.h(m.x, m.z) - field.h(x, z)) > 4) return false; const eye = field.h(m.x, m.z) + 1.58; for (let t = 1; t < d; t++) { const px = m.x + (x - m.x) * t / d, pz = m.z + (z - m.z) * t / d; if (grid.tall[grid.cell(px, pz)] || field.h(px, pz) > eye + (field.h(x, z) + 1.5 - eye) * t / d) return false; } return true; })) watched += 3;
  }
  const roles = enemies.reduce((m, e) => ({ ...m, [e.role]: (m[e.role] || 0) + 1 }), {});
  times.sort((a, b) => a - b);
  log(`${field.settings.id} "${field.settings.name}": ${Object.entries(field.counts).map(([k, n]) => `${k} ${n}`).join(", ")}`);
  log(`  enemies ${enemies.length} (${Object.entries(roles).map(([k, n]) => `${k} ${n}`).join(", ")}) in ${groups.length} groups, ${chains} pairs within a carbine shot's ${NOISE} m`);
  log(`  cover islands from the seed ${pieces}; bare ground ${(bare / walk * 100).toFixed(1)}%; a marksman watches ${(watched / walk * 100).toFixed(1)}% of the ground`);
  log(`  on foot from a spawn: nearest goal ${times[0]?.toFixed(0)} s, median ${times[times.length >> 1]?.toFixed(0)} s, farthest ${times.at(-1)?.toFixed(0)} s`);
  for (const n of notes) log(`  note ${n}`);
  for (const p of problems) log(`  PROBLEM ${p}`);
  return problems.length;
}
