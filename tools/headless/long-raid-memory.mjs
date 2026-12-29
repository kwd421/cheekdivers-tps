// One long raid in real time: the player fights (shots at the nearest enemy,
// a grenade every few seconds, health topped up) and every sample (after GC)
// records the JS heap, the physics heap (Jolt's free memory of its fixed
// wasm heap), renderer geometries/textures/programs, scene children and the
// raid's records. A leak is a column that keeps climbing. The main thread's
// raid only (with the simulation worker on, joltFreeMB is null).
// Needs a dev build.   node tools/headless/long-raid-memory.mjs [seed] [minutes] [sampleSeconds]
//   node build.mjs --dev-api && node tools/headless/long-raid-memory.mjs 3 10 30
import { openGame } from "./harness.mjs";

const map = Number(process.argv[2] || 3), minutes = Number(process.argv[3] || 10), every = Number(process.argv[4] || 30);
const g = await openGame({ width: 1280, height: 800 });
try {
await g.openDeck({ seed: map, flags: "mainthread&ai-log" });
await g.deploy();

const sample = async (t) => {
  await g.send("HeapProfiler.enable");
  await g.send("HeapProfiler.collectGarbage");
  await g.send("HeapProfiler.collectGarbage");
  const heap = await g.send("Runtime.getHeapUsage");
  const info = await g.evaluate(`(() => {
    const raid = window.__reedlineRaid, r = raid.render.renderer.info, physics = raid.query.physics?.physics;
    const jolt = physics?.jolt;
    return { geo: r.memory.geometries, tex: r.memory.textures, prog: r.programs.length,
      scene: raid.render.scene.children.length, records: raid.query.records.length, moving: raid.query.dynamic.length,
      joltFreeMB: jolt ? +(jolt.sGetFreeMemory() / 1048576).toFixed(2) : null,
      balls: physics?.liveBalls ?? null, bodies: physics?.bodies.size ?? null,
      enemies: reedline.state().enemies.filter(e => e.alive).length, frames: raid.frame ?? null };
  })()`);
  return { t, heapMB: +((heap.result?.usedSize ?? heap.usedSize) / 1048576).toFixed(1), ...info };
};

const rows = [await sample(0)];
console.log(JSON.stringify(rows[0]));
const end = Date.now() + minutes * 60000;
let next = Date.now() + every * 1000;
while (Date.now() < end) {
  // A few seconds of fighting, in real time.
  await g.evaluate(`(async () => {
    const s = reedline.state(), p = s.player;
    reedline.player.setHealth(9999);
    reedline.give("grenade", 1);
    const near = s.enemies.filter(e => e.alive).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
    if (near) { reedline.aimAt(near.x, near.y + 1, near.z); reedline.fire(); }
    const a = Math.random() * Math.PI * 2;
    reedline.throwGrenadeAt(p.x + Math.cos(a) * 8, p.z + Math.sin(a) * 8);
    await new Promise(r => setTimeout(r, 3000));
  })()`);
  if (Date.now() >= next) {
    const row = await sample(Math.round((Date.now() - end + minutes * 60000) / 1000));
    rows.push(row); console.log(JSON.stringify(row));
    next += every * 1000;
  }
}
const first = rows[1] ?? rows[0], last = rows.at(-1);
console.log("drift from first sample:", JSON.stringify(Object.fromEntries(Object.keys(last)
  .filter(k => typeof last[k] === "number" && typeof first[k] === "number").map(k => [k, +(last[k] - first[k]).toFixed(2)]))));
console.log("errors", JSON.stringify(g.errors));
} finally { await g.close(); }
