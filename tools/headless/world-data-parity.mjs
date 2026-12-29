// World data parity (card W5): each seeded field is built in the real game (dev build),
// its WorldQuery is serialized (rules/simulation/world-data.js), passed through
// structuredClone with its buffers transferred, and loaded back without Three
// (rules/simulation/world-load.js). On a grid of samples the copy must answer
// as the original: floorAt / floorHeightAt / canStand / findStandable /
// resolveMove / nearby, Collision overlap and circlecast, SightRules segment
// traces (traceSolid, vision trace, sound) and Navigation paths. Numbers to
// 1e-5, everything else equal. Roof meshes are not world data yet (card W3):
// both sides trace without roofs. Prints the data size per map.
//   node build.mjs --dev-api && node tools/headless/world-data-parity.mjs [--seeds 3,7]
import { fieldSeeds } from "./tps-controls.mjs";
import { openGame } from "./harness.mjs";

const TOLERANCE = 1e-5;

// Runs in the page: serialize the live world, load the copy, compare.
async function probe(js, TOLERANCE) {
  const load = (file) => import(js + file);
  const [{ serializeWorld, worldDataSize }, { loadWorld }, { WORLD_RECIPES }, { SightRules }, { Navigation }, { Collision }] =
    await Promise.all(["rules/simulation/world-data.js", "rules/simulation/world-load.js", "content/maps/world-recipes.js",
      "rules/game/sight-rules.js", "engine/game/navigation.js", "engine/collision.js"].map(load));
  const { attachVehicles } = await load("rules/game/vehicle-body.js");
  const owner = window.__reedlineRaid, live = owner.query;
  // Serialize, transfer and load in one synchronous stretch: no frame moves a door in between.
  const data = serializeWorld(live, live.map);
  const size = worldDataSize(data);
  const copy = loadWorld(structuredClone({ header: data.header, buffers: data.buffers }, { transfer: data.transfer }), WORLD_RECIPES);
  // Compare the same movement queries. A live raid uses Jolt; a bare
  // WorldQueryRules would use the approximate 2D fallback. Rebuild an
  // independent world from the transferred records like the worker does.
  try {
    if (live.physics?.physics) {
      copy.physics = new live.physics.constructor(copy.space, copy);
      await copy.physics.prepared;
      attachVehicles(copy.vehicles, copy.physics.physics);
    }
    return compareQueries();
  } finally { copy.physics?.onDestroy(); }

  function compareQueries() {
    const noRoofs = () => [];
    const sides = [live, copy].map((world) => {
      const ids = new Map();
      world.records.forEach((r, i) => ids.set(r, "r" + i));
      world.dynamic.forEach((r, i) => ids.set(r, "d" + i));
      world.doors.forEach((d, i) => ids.set(d.entryRecord, "e" + i));
      world.surfaces.forEach((s, i) => ids.set(s, "s" + i));
      const sight = new SightRules({ nearbyCells: (...a) => world.nearbyCells(...a), height: (x, z) => world.space.height(x, z),
        dynamic: world.dynamic, cellSize: world.cellSize, cells: world.cells }, noRoofs);
      // A clock that never runs out: each path search finishes in one step().
      return { world, ids, sight, collision: new Collision(world, sight), nav: new Navigation(world, { now: () => 0 }),
        doorNav: new Navigation(world, { now: () => 0, canOpenDoors: true }) };
    });
    const stats = { samples: 0, numbers: 0, maxError: 0, mismatches: 0, first: [] };
    const id = (side, r) => (r === null || r === undefined ? null : side.ids.get(r) ?? r.kind ?? "?");
    const miss = (what) => { stats.mismatches++; if (stats.first.length < 8) stats.first.push(what); };
    const num = (what, a, b) => {
      stats.numbers++;
      const e = a === b ? 0 : Math.abs(a - b);
      if (!(e <= TOLERANCE)) miss(`${what}: ${a} vs ${b}`);
      else stats.maxError = Math.max(stats.maxError, e);
    };
    const same = (what, a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) miss(`${what}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`); };
    const compare = (what, run) => {
      stats.samples++;
      const [a, b] = sides.map(run);
      const walk = (path, x, y) => {
        if (typeof x === "number" && typeof y === "number") return num(path, x, y);
        if (x && y && typeof x === "object" && typeof y === "object") {
          const keys = [...new Set([...Object.keys(x), ...Object.keys(y)])];
          for (const k of keys) walk(path + "." + k, x[k], y[k]);
          return;
        }
        same(path, x, y);
      };
      walk(what, a, b);
      return a;
    };
    let seed = 12345;
    const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const W = live.space.width, D = live.space.depth, N = 48, step = Math.max(W, D) / N;
    const points = [];
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
      const x = -W / 2 + i * step + 0.37 * step, z = -D / 2 + j * step + 0.61 * step;
      if (Math.abs(x) < W / 2 && Math.abs(z) < D / 2) points.push({ x, z });
    }
    for (const a of live.space.interiors || [])
      for (let k = 0; k < 64; k++) points.push({ x: a.x + (random() - 0.5) * a.w, z: a.z + (random() - 0.5) * a.d });
    for (const surface of live.surfaces) if (Number.isFinite(surface.x) && Number.isFinite(surface.z))
      points.push({ x: surface.x, z: surface.z });
    const seen = { standing: 0, blocked: 0, paths: 0, found: 0 };
    points.forEach(({ x, z }, n) => {
      compare(`floorAt(${x},${z})`, (s) => { const f = s.world.floorAt(x, z); return { y: f.y, walkable: f.walkable, surface: id(s, f.surface) }; });
      compare(`floorHeightAt(${x},${z})`, (s) => s.world.floorHeightAt(x, z));
      if (compare(`canStand(${x},${z})`, (s) => [s.world.canStand(x, z), s.world.canStand(x, z, 0.46, 1.79, { canOpenDoors: true })])[0]) seen.standing++;
      compare(`resolveMove(${x},${z})`, (s) => s.world.resolveMove({ x, z }, 1.3, -0.7));
      compare(`nearby(${x},${z})`, (s) => [...s.world.nearby(x, z, 2.2)].map((r) => id(s, r)));
      compare(`overlapCircle(${x},${z})`, (s) => s.collision.overlapCircle(x, z, 0.6).map((r) => id(s, r)));
      const y = live.floorAt(x, z).y, angle = random() * Math.PI * 2, length = 4 + random() * 30;
      const from = { x, y: y + 1.2 + random(), z }, to = { x: x + Math.cos(angle) * length, y: y + random() * 2.5, z: z + Math.sin(angle) * length };
      if (compare(`traceSolid(${x},${z})`, (s) => { const h = s.sight.traceSolid(from, to); return h && { t: h.t, record: id(s, h.record) }; })) seen.blocked++;
      compare(`trace(${x},${z})`, (s) => s.sight.trace(from, to, { all: true }).map((h) => ({ t: h.t, record: id(s, h.record) })));
      compare(`sound(${x},${z})`, (s) => s.sight.soundTransmission(from, to));
      compare(`circlecast(${x},${z})`, (s) => { const c = s.collision.circlecast(from, to, 0.42, { minY: y, maxY: y + 1.8 });
        return c && { t: c.t, point: c.point, normal: c.normal, record: id(s, c.record) }; });
      if (n % 24 === 0) compare(`findStandable(${x},${z})`, (s) => s.world.findStandable(x, z));
    });
    // Paths between standable points; every other one may open doors (as enemies do).
    const stand = points.filter(({ x, z }) => live.canStand(x, z, 0.46));
    for (let k = 0; k < 24 && stand.length > 1; k++) {
      const start = stand[Math.floor(random() * stand.length)], goal = stand[Math.floor(random() * stand.length)];
      seen.paths++;
      if (compare(`path ${k}`, (s) => {
        const request = (k % 2 ? s.doorNav : s.nav).request(start, goal);
        while (request.status === "searching") request.step(1e9);
        return { status: request.status, expanded: request.expanded, path: request.path, reason: request.failureReason ?? null };
      }).status === "ready") seen.found++;
    }
    return { size, seen, counts: { records: live.records.length, dynamic: live.dynamic.length, surfaces: live.surfaces.length,
      doors: live.doors.length, points: points.length }, stats, dropped: Object.fromEntries(Object.entries(data.header.blocks)
      .filter(([, b]) => b.dropped).map(([k, b]) => [k, b.dropped])) };
  }
}

const game = await openGame({ width: 960, height: 540 });
let failed = 0;
const rows = [];
try {
  await game.setGraphics();
  for (const map of fieldSeeds([3, 79])) {
    await game.openDeck({ seed: map, flags: "manual-clock", job: map === 79 ? "mill" : "statue" });
    await game.deploy({ waitForLanding: false });
    let result;
    try { result = await game.evaluate(`(${probe})(${JSON.stringify(game.base + "js/")}, ${TOLERANCE})`); }
    catch (error) { result = { error: String(error.message || error) }; }
    if (!result || result.error || result.stats?.mismatches || game.errors.length) failed++;
    rows.push({ map, result, errors: [...game.errors] });
    if (!result || result.error) { console.log(`FAIL ${map}: ${result?.error ?? "no result"}`); continue; }
    if (map === 79 && !result.counts.surfaces) throw new Error("No bridge walk surface in the mill fixture");
    const { size, counts, stats } = result, kb = (n) => (n / 1024).toFixed(1) + " KB";
    console.log(`${stats.mismatches ? "FAIL" : "same"} ${map}: ${counts.records} records, ${counts.dynamic} dynamic, ${counts.surfaces} surfaces, ` +
      `${counts.doors} doors | arrays ${kb(size.arrays)}, header ${kb(size.header)} | ${stats.samples} queries over ${counts.points} points, ` +
      `${result.seen.paths} paths (${result.seen.found} found), ${result.seen.standing} standable, ${result.seen.blocked} traces blocked, ${stats.numbers} numbers, max error ${stats.maxError.toExponential(2)}` +
      (Object.keys(result.dropped).length ? ` | scene refs left out ${JSON.stringify(result.dropped)}` : ""));
    for (const line of stats.first) console.log("    " + line);
    for (const line of game.errors.slice(0, 3)) console.log("    page " + line);
  }
} finally { await game.close(); }
console.log(failed ? `${failed} map(s) differ` : "world data parity: each seeded field's loaded copy answers as the original");
process.exitCode = failed ? 1 : 0;
