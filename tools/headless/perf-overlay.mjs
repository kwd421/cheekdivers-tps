// Combat overlay cost: how long the 2D overlay's draw takes each frame while
// she stands still, strafes, and fights, at the user's screen (2880x1800 @175%)
// with the shipped default graphics (no settings written).
//   node build.mjs --dev-api
//   node tools/headless/perf-overlay.mjs [--dist dist] [--seed 3] [--res 2880x1800] [--scale 1.75]
//     [--seconds 6] [--enemies 8] [--at -30,60] [--runs 2] [--json out.json]
// Report tool only (not part of check.mjs). Reads feedback.draw() timings in
// the page; layer counts come from feedback.layers.stats when the build has
// layered canvases; a Chrome trace gives each process thread's busy time.
import fs from "node:fs";
import path from "node:path";
import { openGame } from "./harness.mjs";

const argv = process.argv.slice(2);
const arg = (name, fallback) => { const i = argv.indexOf("--" + name); return i < 0 ? fallback : argv[i + 1]; };
const options = {
  dist: arg("dist", process.env.TPS_DIST || "dist"), seed: Number(arg("seed", 3)), res: arg("res", "2880x1800"),
  scale: Number(arg("scale", "1.75")), seconds: Number(arg("seconds", "6")), enemies: Number(arg("enemies", "8")),
  at: arg("at", "-30,60").split(",").map(Number), runs: Number(arg("runs", "2")), json: arg("json", null),
};
const [resW, resH] = options.res.split("x").map(Number);
const bundle = fs.readFileSync(path.join(options.dist, "game.js"), "utf8");
if (!/__reedlineRaid/.test(bundle)) throw new Error(`${options.dist}/game.js is not a development build: run \`node build.mjs --dev-api\` first`);

// Times every feedback.draw() and every animation frame from now on.
const INSTRUMENT = `(() => {
  const f = __reedlineRaid.combat.feedback, draw = f.__plainDraw ||= f.draw;
  const probe = window.__overlayProbe = { draws: [], frames: [], painted: 0, shown: 0, last: performance.now() };
  f.draw = function () { const t = performance.now(); draw.call(this); probe.draws.push(performance.now() - t);
    const s = this.layers?.stats; if (s) { probe.painted += s.painted; probe.shown += s.shown; } };
  (function tick(now) { probe.frames.push(now - probe.last); probe.last = now; if (window.__overlayProbe === probe) requestAnimationFrame(tick); })(performance.now());
})()`;
const READ = `(() => { const p = window.__overlayProbe; window.__overlayProbe = null; return { draws: p.draws, frames: p.frames.slice(1),
  painted: p.painted / Math.max(1, p.draws.length), shown: p.shown / Math.max(1, p.draws.length) }; })()`;

const quantile = (values, q) => { const s = [...values].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : NaN; };
const mean = (values) => values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
function summary(sample) {
  return { draws: sample.draws.length, drawMean: mean(sample.draws), drawMedian: quantile(sample.draws, 0.5), drawP95: quantile(sample.draws, 0.95),
    frameMedian: quantile(sample.frames, 0.5), fps: 1000 / mean(sample.frames), layersPainted: sample.painted, layersShown: sample.shown };
}

// Busy time of each Chrome thread over a trace (nested slices merged): the
// GPU process's main thread does the canvas raster and the compositing that
// the page's own timings cannot see.
const THREADS = { CrRendererMain: "page", CrGpuMain: "gpu", VizCompositorThread: "viz" };
// 2D raster in the GPU process (canvases and DOM tiles; the DOM is the same
// in both builds): its top-level steps, without their nested parts.
const RASTER = new Set(["RasterDecoderImpl::DoBeginRasterCHROMIUM", "RasterDecoderImpl::DoRasterCHROMIUM", "RasterDecoderImpl::DoEndRasterCHROMIUM"]);
function threadBusy(events) {
  const names = new Map(), spans = new Map();
  for (const e of events) if (e.ph === "M" && e.name === "thread_name" && THREADS[e.args?.name]) names.set(`${e.pid}:${e.tid}`, THREADS[e.args.name]);
  for (const e of events) {
    const key = names.get(`${e.pid}:${e.tid}`);
    if (!key || e.ph !== "X" || !e.dur) continue;
    (spans.get(key) ?? spans.set(key, []).get(key)).push([e.ts, e.ts + e.dur]);
  }
  const busy = {};
  for (const [key, list] of spans) {
    list.sort((a, b) => a[0] - b[0]);
    let total = 0, end = -Infinity;
    for (const [a, b] of list) { if (b <= end) continue; total += b - Math.max(a, end); end = b; }
    busy[key] = (busy[key] ?? 0) + total / 1000;
  }
  return busy;
}

async function capture() {
  const cssW = Math.round(resW / options.scale), cssH = Math.round(resH / options.scale);
  const game = await openGame({ dist: options.dist, width: cssW, height: cssH });
  try {
    await game.send("Emulation.setDeviceMetricsOverride", { width: cssW, height: cssH, deviceScaleFactor: options.scale,
      mobile: false, screenWidth: cssW, screenHeight: cssH });
    await game.openDeck({ seed: options.seed, flags: "mainthread&ai-log" });
    await game.deploy();
    await game.sleep(2000);
    const [x, z] = options.at;
    const setup = await game.evaluate(`(() => {
      reedline.player.teleport(${x}, ${z}); reedline.player.setHealth(99999);
      reedline.enemy.freezeAll(); reedline.aimAt(${x + 5}, 0.5, ${z + 1});
      const c = document.querySelector("canvas");
      return { buffer: [c.width, c.height], dpr: devicePixelRatio, settings: localStorage.getItem("reedline-settings") };
    })()`);
    const results = {};
    const events = [];
    game.on("Tracing.dataCollected", ({ value }) => events.push(...value));
    const measure = async (name, during) => {
      events.length = 0;
      const complete = new Promise((resolve) => game.on("Tracing.tracingComplete", resolve));
      await game.send("Tracing.start", { transferMode: "ReportEvents",
        traceConfig: { includedCategories: ["toplevel", "gpu", "viz", "cc", "disabled-by-default-gpu.service", "blink"] } });
      await game.evaluate(INSTRUMENT);
      await during();
      const sample = await game.evaluate(READ);
      await game.send("Tracing.end");
      await complete;
      const busy = threadBusy(events), frames = Math.max(1, sample.frames.length);
      const raster = events.reduce((sum, e) => RASTER.has(e.name) && e.ph === "X" ? sum + e.dur / 1000 : sum, 0);
      results[name] = { ...summary(sample), rasterPerFrame: raster / frames,
        busyPerFrame: Object.fromEntries(Object.entries(busy).map(([k, v]) => [k, v / frames])) };
    };
    await game.sleep(1000);
    await measure("idle", () => game.sleep(options.seconds * 1000));
    const strafe = async (fire) => {
      for (let i = 0; i < options.seconds * 4; i++) {
        const key = (i >> 2) % 2 ? "KeyA" : "KeyD";
        await game.evaluate(`reedline.release('KeyA'); reedline.release('KeyD'); reedline.hold('${key}');
          reedline.player.setHealth(99999); ${fire ? "reedline.fire();" : ""}`);
        await game.sleep(250);
      }
      await game.evaluate("reedline.release('KeyA'); reedline.release('KeyD')");
    };
    await measure("moving", () => strafe(false));
    // Enemies in a ring around her, awake, while she strafes and fires at the nearest.
    await game.evaluate(`(() => { const { player, enemies } = reedline.state(), P = [player.x, player.z];
      const es = enemies.filter((e) => e.alive).slice(0, ${options.enemies});
      es.forEach((e, i) => { const a = i / es.length * 6.283, r = 4 + (i % 3) * 2;
        reedline.enemy.teleport(e.id, P[0] + Math.cos(a) * r * 1.4, P[1] + Math.sin(a) * r * 0.9); });
      reedline.enemy.freezeAll([], false);
      const t = es[0]; if (t) reedline.aimAt(P[0] + Math.cos(0) * 5.6, 1, P[1]);
    })()`);
    await game.sleep(800);
    await measure("combat", () => strafe(true));
    if (game.errors.length) console.error(game.errors.slice(0, 5).join("\n"));
    return { setup, results };
  } finally { await game.close(); }
}

const runs = [];
for (let run = 0; run < options.runs; run++) {
  const { setup, results } = await capture();
  runs.push({ setup, results });
  console.log(`run ${run + 1}: TPS seed ${options.seed} ${resW}x${resH} @${options.scale} (buffer ${setup.buffer.join("x")}, dpr ${setup.dpr}) settings ${setup.settings}`);
  for (const [name, r] of Object.entries(results))
    console.log(`  ${name.padEnd(7)} draw mean ${r.drawMean.toFixed(3)} ms  median ${r.drawMedian.toFixed(3)}  p95 ${r.drawP95.toFixed(3)}`
      + `  (${r.draws} draws)  frame median ${r.frameMedian.toFixed(2)} ms  ${r.fps.toFixed(0)} FPS`
      + (r.layersShown ? `  layers painted/frame ${r.layersPainted.toFixed(2)} shown ${r.layersShown.toFixed(2)}` : "")
      + `
          2D raster (GPU process) ${r.rasterPerFrame.toFixed(3)} ms/frame;  busy ms/frame ${Object.entries(r.busyPerFrame).map(([k, v]) => `${k} ${v.toFixed(3)}`).join("  ")}`);
}
if (options.json) fs.writeFileSync(options.json, JSON.stringify(runs, null, 2));
