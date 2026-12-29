// Thirty enemies falling at once into their ragdolls (view/actors/ragdolls.js).
// The field's enemies are set out on open ground before the player, frozen,
// and all felled in one frame by a blast-like hit (content/combat/fall-push.js
// blast); manual clock, one drawn frame per 1/60 s step. Shipped default
// graphics at the user's display (2880x1800 @175%).
//   node build.mjs --dev-api
//   node tools/headless/perf-ragdoll.mjs [--dist dist] [--before 120] [--after 240] [--runs 1] [--json out.json] [--shot out.png]
//     [--no-ragdoll]  (A/B: the pools emptied first, every body plays its fall clip)
// Reports median/p95/max frame CPU (simulation + render submit), the ragdolls'
// fixed steps and per-frame posing, GPU time, draw calls and triangles,
// before and after the fall, how many ragdolls were out, and the Jolt heap
// (JoltInterface sGetTotalMemory/sGetFreeMemory). Report tool only (not part of check.mjs).
import fs from "node:fs";
import path from "node:path";
import { openGame } from "./harness.mjs";

const argv = process.argv.slice(2);
const arg = (name, fallback) => { const i = argv.indexOf("--" + name); return i < 0 ? fallback : argv[i + 1]; };
const options = { dist: arg("dist", process.env.TPS_DIST || "dist"), before: Number(arg("before", "120")), after: Number(arg("after", "240")),
  runs: Number(arg("runs", "1")), json: arg("json", null), shot: arg("shot", null), noRagdoll: argv.includes("--no-ragdoll") };
const bundle = fs.readFileSync(path.join(options.dist, "game.js"), "utf8");
if (!/__reedlineRaid/.test(bundle)) throw new Error(`${options.dist}/game.js is not a development build`);

async function scene({ before, after, noRagdoll }) {
  const raid = window.__reedlineRaid, { render, ai, query, player, ragdolls } = raid;
  const { renderer } = render, { info } = renderer, gl = renderer.getContext();
  const ext = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  render.gpuTimer?.dispose(); render.gpuTimer = null;
  const restores = [], rows = [], pending = [];
  let row = null, disjoint = false;
  const wrap = (owner, key, callback) => {
    const original = owner[key];
    owner[key] = function (...args) { return callback(this, original, args); };
    restores.push(() => { owner[key] = original; });
  };
  const timed = (owner, key, column) => wrap(owner, key, (self, original, args) => {
    if (!row) return original.apply(self, args);
    const start = performance.now();
    try { return original.apply(self, args); } finally { row[column] += performance.now() - start; }
  });
  const jolt = ragdolls.physics.jolt;
  const memory = () => ({ total: jolt.sGetTotalMemory(), free: jolt.sGetFreeMemory() });
  const memoryAtLoad = memory();
  // The enemies in a block before the player, where the camera sees them.
  const enemies = ai.enemies.filter(e => e.alive).slice(0, 30);
  reedline.enemy.freezeAll();
  const p = player.position, spots = [];
  for (let row = 0; spots.length < enemies.length && row < 12; row++) for (let col = -4; col <= 4 && spots.length < enemies.length; col++) {
    const x = p.x + col * 1.3, z = p.z - 2 - row * 1.3;
    if (query.canStand(x, z, .43)) spots.push([x, z]);
  }
  enemies.forEach((e, i) => reedline.enemy.teleport(e.id, spots[i][0], spots[i][1]));
  wrap(raid, "update", (self, original, args) => {
    if (!row) return original.apply(self, args);
    const start = performance.now();
    try { return original.apply(self, args); } finally { row.sim += performance.now() - start; }
  });
  timed(ragdolls, "fixedUpdate", "ragdollSteps");
  timed(ragdolls, "update", "ragdollPose");
  wrap(render, "render", (self, original, args) => {
    if (!row) return original.apply(self, args);
    const id = ext && !disjoint ? gl.createQuery() : null;
    if (id) gl.beginQuery(ext.TIME_ELAPSED_EXT, id);
    const start = performance.now();
    try { return original.apply(self, args); } finally {
      row.submit = performance.now() - start;
      if (id) { gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push([id, row]); }
      row.calls = info.render.calls; row.triangles = info.render.triangles;
      if (ext && gl.getParameter(ext.GPU_DISJOINT_EXT)) disjoint = true;
      while (pending.length && gl.getQueryParameter(pending[0][0], gl.QUERY_RESULT_AVAILABLE)) {
        const [q, r] = pending.shift(); r.gpu = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; gl.deleteQuery(q);
      }
    }
  });
  reedline.clock.drawEach(true);
  for (let i = 0; i < 60; i++) { reedline.player.setHealth(99999); await reedline.step(1); }
  const sample = async (frames, phase, first) => {
    for (let i = 0; i < frames; i++) {
      reedline.player.setHealth(99999);
      row = { phase, sim: 0, submit: 0, ragdollSteps: 0, ragdollPose: 0, live: 0 };
      if (i === 0) first?.();
      await reedline.step(1);
      row.live = ragdolls.live.length;
      rows.push(row);
      row = null;
    }
  };
  await sample(before, "before");
  if (noRagdoll) ragdolls.pools.clear();
  const stepsBefore = ragdolls.steps;
  const seen = enemies.filter(e => e.root.visible).length;
  let felled = 0;
  await sample(after, "after", () => raid.context.run(() => {
    const blast = { x: p.x, z: p.z - 2 - 2 * 1.3 };
    for (const e of enemies) {
      const dx = e.position.x - blast.x, dz = e.position.z - blast.z, l = Math.hypot(dx, dz) || 1;
      raid.combat.damage.deal({ target: e, raw: 9999, source: player, sourceId: "player", from: { x: blast.x, y: 0.5, z: blast.z },
        direction: { x: dx / l, y: 0, z: dz / l }, push: { speed: 8, lift: 0.6, where: "all", tip: 0.5 }, pushScale: 0.6 });
      felled += e.alive ? 0 : 1;
    }
  }));
  for (let i = 0; pending.length && i < 30; i++) {
    await new Promise(r => requestAnimationFrame(r));
    while (pending.length && gl.getQueryParameter(pending[0][0], gl.QUERY_RESULT_AVAILABLE)) {
      const [q, r] = pending.shift(); r.gpu = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; gl.deleteQuery(q);
    }
  }
  const memoryAfter = memory();
  for (const restore of restores.reverse()) restore();
  return { rows, disjoint, seen, felled, buffer: [renderer.domElement.width, renderer.domElement.height],
    pools: ragdolls.pools.size, steps: ragdolls.steps - stepsBefore, memoryAtLoad, memoryAfter,
    gpuName: gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info").UNMASKED_RENDERER_WEBGL) };
}

const quantile = (values, q) => {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  return v.length ? v[Math.min(v.length - 1, Math.floor(q * v.length))] : null;
};
const stat = (values) => ({ median: Number(quantile(values, .5)?.toFixed(2)), p95: Number(quantile(values, .95)?.toFixed(2)),
  max: Number(Math.max(...values.filter(Number.isFinite)).toFixed(2)) });
const mb = (bytes) => Number((bytes / 1048576).toFixed(1));
function summarize(result) {
  const phase = (name) => {
    const rows = result.rows.filter(r => r.phase === name);
    return { frames: rows.length, cpu: stat(rows.map(r => r.sim + r.submit)), sim: stat(rows.map(r => r.sim)), submit: stat(rows.map(r => r.submit)),
      ragdollSteps: stat(rows.map(r => r.ragdollSteps)), ragdollPose: stat(rows.map(r => r.ragdollPose)),
      gpuMs: result.disjoint ? "disjoint" : stat(rows.map(r => r.gpu)), calls: stat(rows.map(r => r.calls)), triangles: stat(rows.map(r => r.triangles)),
      liveMax: Math.max(...rows.map(r => r.live)), liveFramesOut: rows.filter(r => r.live > 0).length };
  };
  const { memoryAtLoad: a, memoryAfter: b } = result;
  return { gpu: result.gpuName, buffer: result.buffer.join("x"), seen: result.seen, felled: result.felled, pools: result.pools, ragdollSteps: result.steps,
    joltHeapMB: { total: mb(a.total), usedAtLoad: mb(a.total - a.free), usedAfter: mb(b.total - b.free) },
    before: phase("before"), after: phase("after") };
}

const results = [];
for (let run = 0; run < options.runs; run++) {
  const width = 1646, height = 1029, scale = 1.75;
  const game = await openGame({ dist: options.dist, width, height });
  try {
    await game.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: false, screenWidth: width, screenHeight: height });
    await game.send("Page.addScriptToEvaluateOnNewDocument", { source:
      `localStorage.setItem("reedline-settings", JSON.stringify({ general: { cameraShake: false } }));` });
    await game.openDeck({ flags: "manual-clock" });
    await game.deploy();
    const summary = summarize(await game.evaluate(`(${scene})(${JSON.stringify(options)})`));
    if (options.shot) await game.screenshot(options.shot);
    if (game.errors.length) summary.errors = game.errors.slice(0, 5);
    results.push(summary);
    console.log(JSON.stringify(summary, null, 1));
  } finally { await game.close(); }
}
if (options.json) fs.writeFileSync(options.json, JSON.stringify(results, null, 2) + "\n");
