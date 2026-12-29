// Walking parity: each seeded field is built in the real game (dev build) and walking
// bodies ask the raid's physics world (WorldQueryRules.physics, "move"
// query) or the old cell loop (physics set aside). Random spots, half of them
// against a collider, are compared both ways:
//   stand : canStand(x, z) the same
//   move  : resolveMove(p, dx, dz) ends within 2 cm
// Prints mismatch rates and microseconds per call for both sides.
//   node build.mjs --dev-api && node tools/headless/physics-move-parity.mjs [--seeds 3,7] [--n 3000]
import { fieldSeeds } from "./tps-controls.mjs";
import { openGame } from "./harness.mjs";

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const N = Number(arg("--n", 3000));

async function probe(N) {
  const raid = window.__reedlineRaid, world = raid.query;
  for (let i = 0; i < 300 && !world.physics?.physics; i++) await new Promise(r => setTimeout(r, 100));
  const physics = world.physics;
  if (!physics?.physics) return { error: "no physics on the WorldQuery" };
  let seed = 4242;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const W = world.space.width, D = world.space.depth, solid = world.records.filter(r => !r.disabled && !r.trigger);
  const spots = [];
  while (spots.length < N) {
    let x, z;
    if (spots.length % 2 && solid.length) {
      const r = solid[Math.floor(rnd() * solid.length)], a = rnd() * Math.PI * 2, d = Math.max(r.w, r.d) / 2 * rnd() + 0.2;
      x = r.x + Math.cos(a) * d; z = r.z + Math.sin(a) * d;
    } else { x = (rnd() - 0.5) * W * 0.9; z = (rnd() - 0.5) * D * 0.9; }
    const a = rnd() * Math.PI * 2, len = 0.05 + rnd() * 0.6;
    const y = world.floorAt(x, z).y;
    // Only where a body can be: the old answer says it can stand there.
    world.physics = null; const ok = world.canStand(x, z, 0.42, 1.91); world.physics = physics;
    if (ok || spots.length % 4 === 3) spots.push({ x, z, y, dx: Math.cos(a) * len, dz: Math.sin(a) * len, ok });
  }
  const run = (on, fn) => { world.physics = on ? physics : null; try { return spots.map(fn); } finally { world.physics = physics; } };
  const time = (on, fn) => { world.physics = on ? physics : null; const s = performance.now(); for (const p of spots) fn(p); const us = (performance.now() - s) * 1000 / spots.length; world.physics = physics; return +us.toFixed(2); };
  const stand = p => world.canStand(p.x, p.z, 0.42, 1.91);
  const move = p => world.resolveMove(p, p.dx, p.dz, 0.42, 1.91);
  const out = {}, first = [];
  const sOld = run(false, stand), sNew = run(true, stand);
  let ds = 0;
  sOld.forEach((v, i) => { if (v !== sNew[i]) { ds++; if (first.length < 5) first.push({ stand: [v, sNew[i]], p: spots[i] }); } });
  const valid = spots.filter(p => p.ok).length;
  const mOld = run(false, move), mNew = run(true, move);
  let dm = 0, worstValid = 0, worstAnyStart = 0;
  mOld.forEach((v, i) => {
    const e = Math.hypot(v.x - mNew[i].x, v.z - mNew[i].z);
    worstAnyStart = Math.max(worstAnyStart, e);
    if (!spots[i].ok) return;
    worstValid = Math.max(worstValid, e);
    if (e <= .02) return;
    dm++;
    if (first.length < 10) first.push({ move: [v, mNew[i]], p: spots[i] });
  });
  out.stand = { differ: +(ds / N * 100).toFixed(2), usOld: time(false, stand), usNow: time(true, stand) };
  out.move = { valid, differ: +(dm / valid * 100).toFixed(2), worst: +worstAnyStart.toFixed(3), worstValid: +worstValid.toFixed(3), usOld: time(false, move), usNow: time(true, move) };
  return { records: world.records.length, out, first };
}

const game = await openGame({ width: 960, height: 540 });
try {
  await game.setGraphics();
  for (const map of fieldSeeds()) {
    await game.openDeck({ seed: map, flags: "manual-clock" });
    await game.deploy({ waitForLanding: false });
    await game.evaluate(`(async () => { for (let i = 0; i < 900 && !window.__reedlineRaid?.query; i++) await new Promise((r) => setTimeout(r, 100)); })()`);
    let r;
    try { r = await game.evaluate(`(${probe})(${N})`); } catch (error) { r = { error: String(error.message || error) }; }
    if (r.error) { process.exitCode = 1; console.error(`FAIL ${map}: ${r.error}`); continue; }
    console.log(`${map}: ${r.records} records`);
    for (const [k, v] of Object.entries(r.out)) console.log(`  ${k.padEnd(5)} ${JSON.stringify(v)}`);
    for (const f of r.first) console.log("    " + JSON.stringify(f));
  }
} finally { await game.close(); }
