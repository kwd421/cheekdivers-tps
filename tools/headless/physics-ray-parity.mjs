// Physics ray parity: each seeded field is built in the real game (dev build); a
// PhysicsWorld with ray queries is made from its WorldQuery (records, moving
// records, roofs, terrain) and random segments are traced both ways:
//   sight  : SightRules.clear (vision)         vs physics.ray("sight") === null
//   sound  : SightRules.trace(all, sound) count vs physics.rayAll("sound") count
//   bullet : SightRules.traceSolid nearest      vs physics.ray("bullet")
// Prints mismatch rates and microseconds per ray for both sides. The Jolt
// world uses its own terrain heightfield (1 m samples) and real cylinders,
// so a few edge rays differ; DECISIONS 11-29: the physics answer need not
// copy the old one, the rates show where they part.
//   node build.mjs --dev-api && node tools/headless/physics-ray-parity.mjs [--seeds 3,7] [--rays n]
import { fieldSeeds } from "./tps-controls.mjs";
import { openGame } from "./harness.mjs";

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const RAYS = Number(arg("--rays", 4000));
const STEP = Number(arg("--step", 1));

async function probe(js, RAYS, STEP) {
  const { SightRules } = await import(js + "rules/game/sight-rules.js");
  const raid = window.__reedlineRaid, world = raid.query;
  const grenades = raid.combat?.grenades ?? raid.mode?.combat?.grenades;
  for (let i = 0; i < 300 && !grenades?.physics; i++) await new Promise(r => setTimeout(r, 100));
  const PhysicsWorld = grenades?.physics?.constructor;
  if (!PhysicsWorld) return { error: "no PhysicsWorld in the raid (grenades.physics)" };
  // The raid's own ray queries (rules/game/raid-physics.js RAY_QUERIES).
  const queries = grenades.physics.queries;
  const t0 = performance.now();
  const physics = new PhysicsWorld({ records: world.records, moving: world.dynamic, roofs: world.space.roofs || [],
    map: { width: raid.map?.width ?? world.space.width, depth: raid.map?.depth ?? world.space.depth, height: (x, z) => world.space.height(x, z) } },
  { queries, gravity: 0, terrainStep: STEP });
  const buildMs = performance.now() - t0;
  const sight = new SightRules({ nearbyCells: (...a) => world.nearbyCells(...a), height: (x, z) => world.space.height(x, z),
    dynamic: world.dynamic, cellSize: world.cellSize, cells: world.cells },
  (...a) => world.roofHits(...a));
  // Segments between standing points: eye 1.6 m above a random point to 0.2-2.6 m above another within 40 m.
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const W = world.space.width ?? raid.map.width, D = world.space.depth ?? raid.map.depth;
  const rays = [];
  while (rays.length < RAYS) {
    const ax = (rnd() - 0.5) * W * 0.9, az = (rnd() - 0.5) * D * 0.9;
    const ang = rnd() * Math.PI * 2, len = 2 + rnd() * 38;
    const bx = ax + Math.cos(ang) * len, bz = az + Math.sin(ang) * len;
    if (Math.abs(bx) > W * 0.45 || Math.abs(bz) > D * 0.45) continue;
    const a = { x: ax, y: world.floorHeightAt(ax, az) + 1.6, z: az };
    const b = { x: bx, y: world.floorHeightAt(bx, bz) + 0.2 + rnd() * 2.4, z: bz };
    rays.push([a, b]);
  }
  const out = {}, hits = [], first = [];
  const time = (fn) => { const s = performance.now(); for (const [a, b] of rays) fn(a, b); return (performance.now() - s) * 1000 / rays.length; };
  const kinds = {
    sight: [(a, b) => sight.clear(a, b), (a, b) => physics.ray("sight", a, b, null, 0.998) === null, (x, y) => x === y],
    sound: [(a, b) => sight.trace(a, b, { all: true, sound: true }).length, (a, b) => physics.rayAll("sound", a, b, hits, 0.998).length, (x, y) => x === y],
    bullet: [(a, b) => sight.traceSolid(a, b)?.t ?? null, (a, b) => physics.ray("bullet", a, b)?.t ?? null,
      (x, y) => (x === null) === (y === null) && (x === null || Math.abs(x - y) * 40 < 0.15)],
  };
  for (const [kind, [old, now, same]] of Object.entries(kinds)) {
    let mismatch = 0, ground = 0, blockedOld = 0, blockedNow = 0;
    for (const [a, b] of rays) {
      const x = old(a, b), y = now(a, b);
      if (x !== null && x !== true && x !== 0) blockedOld++;
      if (y !== null && y !== true && y !== 0) blockedNow++;
      if (!same(x, y)) {
        mismatch++;
        // Mismatches that only involve the ground (old 0.8 m samples + 5 cm margin vs a 1 m heightfield) are counted apart.
        const near = kind === "sound" ? null : (kind === "sight" ? sight.trace(a, b) : sight.traceSolid(a, b));
        const nearNow = kind === "sound" ? null : physics.ray(kind, a, b);
        if (kind !== "sound" && (near?.record?.kind ?? "terrain") === "terrain" && (nearNow?.record?.kind ?? "terrain") === "terrain") { ground++; continue; }
        if (first.filter(f => f.kind === kind).length < 6) {
          const name = r => r && (r.kind + (r.name ? ":" + r.name : "") + (r.shape ? "/" + r.shape : ""));
          const o = kind === "sound" ? sight.trace(a, b, { all: true, sound: true }).map(h => name(h.record) + "@" + h.t.toFixed(3))
            : (kind === "sight" ? sight.trace(a, b) : sight.traceSolid(a, b));
          const n = kind === "sound" ? physics.rayAll("sound", a, b, [], 0.998).map(h => name(h.record) + "@" + h.t.toFixed(3))
            : physics.ray(kind, a, b);
          // Lowest clearance of the segment over the ground (fine 5 cm steps), to tell a margin case from a missed hill.
          let low = Infinity, lowT = 0;
          for (let t = 0; t <= 1; t += 0.05 / Math.hypot(b.x - a.x, b.z - a.z)) {
            const c = a.y + (b.y - a.y) * t - world.space.height(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
            if (c < low) { low = c; lowT = t; }
          }
          first.push({ kind, low: +low.toFixed(3), lowT: +lowT.toFixed(3), old: Array.isArray(o) ? o : o && name(o.record) + "@" + o.t.toFixed(3),
            jolt: Array.isArray(n) ? n : n && name(n.record) + "@" + n.t.toFixed(3) });
        }
      }
    }
    out[kind] = { mismatch, ground, rate: +(mismatch / rays.length * 100).toFixed(2), blockedOld, blockedNow,
      usOld: +time(old).toFixed(2), usNow: +time(now).toFixed(2) };
  }
  physics.dispose();
  return { records: world.records.length, moving: world.dynamic.length, roofs: (world.space.roofs || []).length,
    buildMs: +buildMs.toFixed(1), out, first };
}

const game = await openGame({ width: 960, height: 540 });
try {
  await game.setGraphics();
  for (const map of fieldSeeds()) {
    await game.openDeck({ seed: map, flags: "manual-clock" });
    await game.deploy({ waitForLanding: false });
    await game.evaluate(`(async () => { for (let i = 0; i < 900 && !window.__reedlineRaid?.query; i++) await new Promise((r) => setTimeout(r, 100)); })()`);
    let r;
    try { r = await game.evaluate(`(${probe})(${JSON.stringify(game.base + "js/")}, ${RAYS}, ${STEP})`); }
    catch (error) { r = { error: String(error.message || error) }; }
    if (r.error) { process.exitCode = 1; console.error(`FAIL ${map}: ${r.error}`); continue; }
    console.log(`${map}: ${r.records} records, ${r.moving} moving, ${r.roofs} roofs, built in ${r.buildMs} ms`);
    for (const [k, v] of Object.entries(r.out))
      console.log(`  ${k.padEnd(6)} differ ${v.rate}% (${v.mismatch}, ground only ${v.ground}) | blocked old ${v.blockedOld} jolt ${v.blockedNow} | µs/ray old ${v.usOld} jolt ${v.usNow}`);
    for (const f of r.first) console.log("    " + JSON.stringify(f));
  }
} finally { await game.close(); }
