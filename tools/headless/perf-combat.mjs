// Reproducible TPS fight for render/simulation A/B in one session.
// The field seed is pinned, the clock is manual (fixed 1/60 s steps, one drawn
// frame per step) and a fixed number of enemies is placed in an arc in front
// of the player and set on her. Shipped default graphics (MSAA, medium
// shadows) at the user's display (2880x1800 @175% -> 1920x1200 buffer).
//   node build.mjs --dev-api
//   node tools/headless/perf-combat.mjs [--dist dist] [--enemies 14] [--frames 600] [--runs 1]
//     [--profile] [--top 25] [--json out.json] [--seed n (a generated map's seed)]
//     [--bloom (the bloom option on)] [--call sionFleet (a support call thrown
//     after 2 s and played out: a summary per phase of it)] [--shots dir]
// Reports median/p95 frame CPU (simulation + render submit), GPU (timer query
// around the draw), draw calls and useProgram calls by pass, draws by actor
// type, the physics queries (rays and overlaps: ms and calls a frame) and,
// with --profile, the heaviest functions by self time.
// receiverIndex totals separate full resets from local refits after warmup.
// Report tool only (not part of check.mjs).
import fs from "node:fs";
import path from "node:path";
import { openGame } from "./harness.mjs";
import { bundleModules, selfFunctions } from "./perf-profile.mjs";

const argv = process.argv.slice(2);
const arg = (name, fallback) => { const i = argv.indexOf("--" + name); return i < 0 ? fallback : argv[i + 1]; };
const options = { dist: arg("dist", process.env.TPS_DIST || "dist"), enemies: Number(arg("enemies", "14")), frames: Number(arg("frames", "600")),
  runs: Number(arg("runs", "1")), call: arg("call", null), shots: arg("shots", null), profile: argv.includes("--profile"), top: Number(arg("top", "25")), json: arg("json", null), shot: arg("shot", null), seed: arg("seed", null) };
const SEED = 813988528; // field-spikes.mjs
const bundle = fs.readFileSync(path.join(options.dist, "game.js"), "utf8");
if (!/__reedlineRaid/.test(bundle)) throw new Error(`${options.dist}/game.js is not a development build`);

async function scene({ enemies, frames, call, shots }) {
  const raid = window.__reedlineRaid, { render, ai, map, query, player } = raid;
  const { renderer } = render, { info } = renderer, gl = renderer.getContext();
  const ext = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  render.gpuTimer?.dispose(); render.gpuTimer = null;
  const restores = [], rows = [], pending = [];
  const pixel = new Uint8Array(4);
  let row = null, pass = "main", disjoint = false;
  const wrap = (owner, key, callback) => {
    const original = owner[key];
    owner[key] = function (...args) { return callback(this, original, args); };
    restores.push(() => { owner[key] = original; });
  };
  const actorType = new Map();
  const typeOf = (object) => {
    for (let o = object; o; o = o.parent) if (actorType.has(o)) return actorType.get(o);
    return null;
  };
  // The same lane near the map's mission every run.
  const depot = map.landmarks?.find(p => p.kind === "objective") ??
    { x: player.position.x, z: player.position.z };
  let at = null;
  for (let r = 0; r <= 55 && !at; r += 5) for (let ox = -r; ox <= r && !at; ox += 5) for (let oz = -r; oz <= r && !at; oz += 5) {
    const x = depot.x + ox, z = depot.z + oz, y = query.floorHeightAt(x, z);
    let open = true;
    for (let d = -6; d <= 14 && open; d++)
      open = query.canStand(x, z + d, .65) && Math.abs(query.floorHeightAt(x, z + d) - y) < .3;
    if (open) at = [x, z];
  }
  if (!at) throw new Error("no open ground by the depot (or the start)");
  reedline.enemy.freezeAll();
  reedline.player.teleport(...at);
  const alive = ai.enemies.filter(e => e.alive).slice(0, enemies);
  raid.context.run(() => {
    const target = { x: at[0], y: player.position.y + 1, z: at[1] };
    alive.forEach((e, i) => {
      const a = (i / Math.max(1, alive.length - 1) - .5) * 2.4, r = 8 + (i % 3) * 2;
      const p = query.findStandable(at[0] + Math.sin(a) * r, at[1] + Math.cos(a) * r, .43);
      e.place(p.x, p.y, p.z); e.navigator?.stop();
      e.noticeThreat(target, "shared", false);
      ai.freeze(e, false);
    });
    raid.snapshot.fill();
  });
  // Third person: look down the lane at the enemies (+z).
  if (raid.thirdPerson) raid.aimFollowCamera.yaw = Math.PI;
  for (const e of ai.enemies) actorType.set(e.root, `${e.profile.appearance || "enemy"}/${e.route?.role || "-"}`);
  actorType.set(player.root, "player");
  wrap(raid, "update", (self, original, args) => {
    if (!row) return original.apply(self, args);
    const start = performance.now();
    const value = original.apply(self, args);
    row.sim += performance.now() - start;
    // The current TPS pipeline can run without subsystem diagnostics.
    if (self.frameProfile) {
      row.ai = (row.ai ?? 0) + self.frameProfile.ai;
      row.combat = (row.combat ?? 0) + self.frameProfile.combat;
    }
    return value;
  });
  wrap(renderer.shadowMap, "render", (self, original, args) => {
    const was = pass; pass = "shadow";
    try { return original.apply(self, args); } finally { pass = was; }
  });
  wrap(gl, "useProgram", (self, original, args) => {
    if (row) row.programs[pass] = (row.programs[pass] || 0) + 1;
    return original.apply(self, args);
  });
  const projection = render.groundProjection;
  // The draw count stays constant even when a moving prop makes every
  // mark rebuild the map index. Count changes without wrapping a hot walk.
  for (const key of ["reset", "refit"]) if (projection.branches[key])
    wrap(projection.branches, key, (self, original, args) => {
      if (row) row[key] = (row[key] || 0) + 1;
      return original.apply(self, args);
    });
  // Triangles one draw submits (index or vertices, the group's range, the instances).
  const trianglesOf = (geometry, object, group) => {
    const index = geometry.index, total = index ? index.count : geometry.attributes.position?.count ?? 0;
    const count = Math.min(total, group ? group.count : geometry.drawRange.count);
    return Math.floor(count / 3) * (object.isInstancedMesh ? object.count : geometry.isInstancedBufferGeometry ? geometry.instanceCount : 1);
  };
  const addTriangles = (label, args) => { row.tris[label] = (row.tris[label] || 0) + trianglesOf(args[2], args[4], args[5]); };
  wrap(renderer, "renderBufferDirect", (self, original, args) => {
    if (!row || pass === "shadow") {
      if (row) {
        row.draws.shadow = (row.draws.shadow || 0) + 1;
        const o = args[4];
        addTriangles(`shadow | ${[o, o.parent].map(x => x?.name || x?.type || "").join("<")}`, args);
      }
      return original.apply(self, args);
    }
    // renderBufferDirect(camera, scene, geometry, material, object, group): main is
    // the view camera onto the canvas or the frame target; SMAA's blend and
    // bloom's addition (screen quads) and bloom's effect pass (glow buffer) are aux.
    const target = renderer.getRenderTarget(), camera = args[0], object = args[4];
    const kind = target === projection.view ? "projectionDepth" : target === projection.art || target === projection.lightArt
      || target === projection.glowArt ? "projectionArt"
      : camera === render.camera && (!target || target === render.frames?.target) ? "main" : "aux";
    const was = pass; pass = kind;
    row.draws[kind] = (row.draws[kind] || 0) + 1;
    if (kind === "projectionDepth") {
      const m = args[3], label = `depth | ${typeOf(object) || "-"} | ${[object, object.parent, object.parent?.parent].map(o => o?.name || o?.type || "").join("<")} | ${m.name || m.type}`;
      row.list[label] = (row.list[label] || 0) + 1;
    }
    if (kind === "main") {
      const type = typeOf(object);
      const m = args[3], label = `${type || "-"} | ${[object, object.parent, object.parent?.parent].map(o => o?.name || o?.type || "").join("<")} | ${m.name || m.type}${m.transparent ? " T" : ""}${m.side === 2 ? " DS" : ""}`;
      row.list[label] = (row.list[label] || 0) + 1;
      addTriangles(label, args);
      if (type) row.actors[type] = (row.actors[type] || 0) + 1;
      else if (object.isInstancedMesh && /^Live instances/.test(object.name)) row.actors["(live instances)"] = (row.actors["(live instances)"] || 0) + 1;
    }
    try { return original.apply(self, args); } finally { pass = was; }
  });
  wrap(render, "render", (self, original, args) => {
    if (!row) return original.apply(self, args);
    const id = ext && !disjoint ? gl.createQuery() : null;
    if (id) gl.beginQuery(ext.TIME_ELAPSED_EXT, id);
    const start = performance.now();
    try { return original.apply(self, args); } finally {
      row.submit = performance.now() - start;
      // --finish: wait for the GPU too by reading a pixel back (the timer query
      // reads ~0 under ANGLE D3D11 headless, gl.finish returns at once): submit + GPU work, the frame's draw as the user waits it.
      if (globalThis.__perfFinish) { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); row.finish = performance.now() - start; }
      row.matrices = self.frameWork?.sceneWorldUpdate ?? null;
      if (id) { gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push([id, row]); }
      row.calls = info.render.calls; row.triangles = info.render.triangles;
      row.marked = projection.counts.sources > 0;
      rows.push(row); row = null;
      if (ext && gl.getParameter(ext.GPU_DISJOINT_EXT)) disjoint = true;
      while (pending.length && gl.getQueryParameter(pending[0][0], gl.QUERY_RESULT_AVAILABLE)) {
        const [q, r] = pending.shift(); r.gpu = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; gl.deleteQuery(q);
      }
    }
  });
  for (const [owner, key, column] of [[projection, "prepare", "projection"], [render.liveInstances, "begin", "live"],
    [render.spatialInstances, "begin", "spatial"], [renderer.shadowMap, "render", "shadowMs"]])
    wrap(owner, key, (self, original, args) => {
      if (!row) return original.apply(self, args);
      const start = performance.now();
      try { return original.apply(self, args); } finally { row[column] = (row[column] || 0) + performance.now() - start; }
    });
  // The raid's physics queries (rays and upright overlaps): ms and calls a frame.
  const bodies = raid.physics?.physics;
  if (bodies) for (const key of ["ray", "rayAll", "overlapUpright"])
    wrap(bodies, key, (self, original, args) => {
      if (!row) return original.apply(self, args);
      const start = performance.now();
      try { return original.apply(self, args); } finally { row.physics = (row.physics || 0) + performance.now() - start; row.queries = (row.queries || 0) + 1; }
    });
  // Shader programs three chose again in full (creation-seal.js onReselect).
  if (renderer.programReselect) wrap(renderer, "programReselect", (self, original, args) => {
    if (row) row.reselects++;
    return original.apply(self, args);
  });
  const fresh = () => ({ list: {}, tris: {}, sim: 0, submit: 0, draws: {}, programs: {}, actors: {}, reselects: 0 });
  reedline.clock.drawEach(true);
  // Warm up 2 s into the fight, then sample one row per drawn frame.
  for (let i = 0; i < 120; i++) { reedline.player.setHealth(99999); await reedline.step(1); }
  const marks = () => [...projection.objects.artwork].filter(o => o.visible && o.count !== 0).length;
  const sampled = { marksAtStart: marks() };
  const pictures = {};
  const sample = async (phase) => {
    reedline.player.setHealth(99999);
    row = fresh(); row.phase = phase;
    await reedline.step(1);
    row = null;
  };
  if (!call) for (let i = 0; i < frames; i++) await sample("fight");
  else {
    // --call: the fight for 2 s, then the call's beacon thrown and played
    // out (a salvo's fleet warps in, fires and warps out), then 2 s more.
    // Rows carry the phase; --shots keeps the canvas at fixed frames of it.
    const { combat } = raid, support = combat.supportCalls, wanted = new Set(shots ? [60, 420, 600, 660, 700, 740, 780, 900, 1000, 1100, 1200, 1300, 1400] : []);
    for (let i = 0; i < 120; i++) await sample("before");
    raid.context.run(() => { combat.freeFire = true; combat.grenades.hold(call, "call"); combat.grenades.throw(); });
    let after = 0, seen = false;
    for (let i = 0; i < 2400 && after < 120; i++) {
      const fleet = support.fleets.find(f => f.kind === call), cast = support.casts.find(c => c.kind === call);
      const busy = fleet || cast || combat.grenades.live.some(g => g.call === call) || combat.grenades.held === call;
      seen ||= Boolean(fleet || cast);
      if (!busy && seen) after++;
      await sample(!busy && seen ? "after" : cast ? (cast.fired ? "out" : cast.age < cast.call.fire ? "cutIn" : cast.age < (cast.call.blasts?.start ?? 0) ? "marks" : "blasts")
        : fleet ? (fleet.age < fleet.call.warps[0] - .5 ? "beam" : "warpIn") : seen ? "tail" : "beacon");
      if (wanted.has(i)) pictures[String(i).padStart(4, "0") + "-" + rows.at(-1).phase] = renderer.domElement.toDataURL("image/png");
    }
  }
  for (let i = 0; pending.length && i < 30; i++) {
    await new Promise(r => requestAnimationFrame(r));
    while (pending.length && gl.getQueryParameter(pending[0][0], gl.QUERY_RESULT_AVAILABLE)) {
      const [q, r] = pending.shift(); r.gpu = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; gl.deleteQuery(q);
    }
  }
  for (const restore of restores.reverse()) restore();
  const standing = ai.enemies.filter(e => e.alive);
  return { ...sampled, rows, disjoint, pictures, buffer: [renderer.domElement.width, renderer.domElement.height],
    gpuName: gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info").UNMASKED_RENDERER_WEBGL),
    roles: alive.map(e => actorType.get(e.root)).join(","), seed: map.subtitle, standing: standing.length, engaged: standing.filter(e => e.canSee).length };
}

const quantile = (values, q) => {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  return v.length ? v[Math.min(v.length - 1, Math.floor(q * v.length))] : null;
};
const mean = (values) => values.reduce((a, b) => a + b, 0) / values.length;
const sumKeys = (rows, key) => {
  const out = {};
  for (const r of rows) for (const [k, v] of Object.entries(r[key])) out[k] = (out[k] || 0) + v;
  for (const k in out) out[k] = Number((out[k] / rows.length).toFixed(1));
  return out;
};
function summarize(result, rows = result.rows) {
  const cpu = rows.map(r => r.sim + r.submit);
  const stat = (values) => ({ median: Number(quantile(values, .5)?.toFixed(2)), p95: Number(quantile(values, .95)?.toFixed(2)) });
  return { seed: result.seed, gpu: result.gpuName, buffer: result.buffer.join("x"), frames: rows.length,
    roles: result.roles, standing: result.standing, engaged: result.engaged, marksAtStart: result.marksAtStart,
    receiverIndex: { markedFrames: rows.filter(r => r.marked).length,
      resets: rows.reduce((n, r) => n + (r.reset || 0), 0), refits: rows.reduce((n, r) => n + (r.refit || 0), 0) },
    cpu: stat(cpu), sim: stat(rows.map(r => r.sim)),
    ...(rows.some(r => r.ai != null) && { ai: stat(rows.map(r => r.ai)), combat: stat(rows.map(r => r.combat)) }),
    submit: stat(rows.map(r => r.submit)),
    ...Object.fromEntries(["projection", "live", "spatial", "shadowMs", "physics"].map(k => [k, stat(rows.map(r => r[k] || 0))])), matrices: stat(rows.map(r => r.matrices)),
    gpuMs: result.disjoint ? "disjoint" : stat(rows.map(r => r.gpu)),
    ...(rows[0]?.finish !== undefined && { finishMs: stat(rows.map(r => r.finish)) }),
    physicsQueries: Number(mean(rows.map(r => r.queries || 0)).toFixed(1)),
    reselects: Number(mean(rows.map(r => r.reselects)).toFixed(1)),
    calls: Number(mean(rows.map(r => r.calls)).toFixed(1)), triangles: Math.round(mean(rows.map(r => r.triangles))),
    draws: sumKeys(rows, "draws"), list: Object.fromEntries(Object.entries(sumKeys(rows, "list")).sort((a, b) => b[1] - a[1])),
    // Mean triangles a frame per draw label (main and shadow passes), the 25 largest.
    tris: Object.fromEntries(Object.entries(sumKeys(rows, "tris")).sort((a, b) => b[1] - a[1]).slice(0, 25)), programs: sumKeys(rows, "programs"), actors: sumKeys(rows, "actors") };
}

const modules = bundleModules(bundle), results = [];
for (let run = 0; run < options.runs; run++) {
  const width = 1646, height = 1029, scale = 1.75;
  const game = await openGame({ dist: options.dist, width, height });
  try {
    await game.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: false, screenWidth: width, screenHeight: height });
    await game.send("Page.addScriptToEvaluateOnNewDocument", { source: `
      globalThis.__perfFinish = ${argv.includes("--finish")};
      localStorage.setItem("reedline-settings", JSON.stringify({ general: { cameraShake: false }${argv.includes("--bloom") ? ", graphics: { bloom: true }" : ""} }));
    ` });
    await game.openDeck({ seed: Number(options.seed ?? SEED), flags: "manual-clock&ai-log" });
    if (options.call && !["resupply", "reinforce"].includes(options.call)) await game.equipCalls([options.call]);
    await game.deploy();
    if (options.profile) {
      await game.send("Profiler.enable");
      await game.send("Profiler.setSamplingInterval", { interval: 100 });
      await game.send("Profiler.start");
    }
    const result = await game.evaluate(`(${scene})(${JSON.stringify(options)})`);
    let summary = summarize(result);
    if (options.profile) {
      const { profile } = await game.send("Profiler.stop");
      const steps = 120 + result.rows.length; // ms per simulated frame (warm-up included)
      const top = (within) => selfFunctions(profile, modules, options.top, within).map(([k, ms]) => [k, Number((ms / steps).toFixed(3))]);
      summary.selfTop = top(null);
      // Simulation parts (frame-profile.js names): AI, combat, view events.
      for (const [name, within] of [["ai", "update@rules/ai/system.js"], ["combat", "update@rules/combat/combat-system.js"],
        ["viewEvents", "applyViewEvent@view/game/view-events.js"], ["simulation", "simulate@"], ["render", "render@engine/core/renderer.js"]]) {
        summary["selfTop_" + name] = top(within);
        summary["total_" + name] = Number((selfFunctions(profile, modules, Infinity, within).reduce((t, [, ms]) => t + ms, 0) / steps).toFixed(3));
      }
    }
    if (options.call) {
      // One short row per phase of the call, then the lists of its heaviest.
      const phases = [...new Set(result.rows.map(r => r.phase))], by = {};
      for (const phase of phases) {
        const { frames, cpu, sim, submit, projection, receiverIndex, finishMs, reselects, calls, triangles, draws, programs } = summarize(result, result.rows.filter(r => r.phase === phase));
        by[phase] = { frames, cpu, sim, submit, projection, receiverIndex, ...(finishMs && { finishMs }), reselects, calls, triangles, draws, programs };
      }
      const worst = phases.reduce((a, b) => (by[a].finishMs ?? by[a].cpu).median >= (by[b].finishMs ?? by[b].cpu).median ? a : b);
      summary = { call: options.call, gpu: summary.gpu, buffer: summary.buffer, phases: by, worst, errors: summary.errors,
        selfTop: summary.selfTop, selfTop_render: summary.selfTop_render, total_render: summary.total_render, total_simulation: summary.total_simulation,
        series: result.rows.map(r => [r.phase, Number((r.finish ?? r.sim + r.submit).toFixed(1)), Number(r.submit.toFixed(1)), Number(r.sim.toFixed(1))]),
        worstList: Object.fromEntries(Object.entries(summarize(result, result.rows.filter(r => r.phase === worst)).list).slice(0, 60)) };
      if (options.shots) {
        fs.mkdirSync(options.shots, { recursive: true });
        for (const [name, url] of Object.entries(result.pictures)) fs.writeFileSync(path.join(options.shots, name + ".png"), Buffer.from(url.split(",")[1], "base64"));
      }
    }
    if (options.shot) await game.screenshot(options.shot);
    if (game.errors.length) summary.errors = game.errors.slice(0, 5);
    results.push(summary);
    console.log(JSON.stringify({ ...summary, series: undefined }, null, 1));
  } finally { await game.close(); }
}
if (options.json) fs.writeFileSync(options.json, JSON.stringify(results, null, 2) + "\n");
