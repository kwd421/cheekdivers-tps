// Crowd CPU profile: 30 enemies fight around the player on screen while she
// strafes; a V8 sampling profile of the main thread is reduced to the share
// of time in each frame part (render, AI, combat, 2D overlay, GC...).
// Shares, not milliseconds: frame time on the same build swings 9-16 ms.
//   node build.mjs --dev-api
//   node tools/headless/perf-crowd.mjs [--seed 3] [--res 2880x1800] [--scale 1.75]
//     [--seconds 8] [--enemies 30] [--at -30,60] [--runs 1] [--profile out.cpuprofile] [--top 40] [--json out.json]
// Report tool only (not part of check.mjs). Samples are named by function and
// source module (tools/headless/perf-profile.mjs), so rebuilds do not shift them.
import fs from "node:fs";
import path from "node:path";
import { openGame } from "./harness.mjs";
import { bundleModules, reduceProfile, ITEMS, topFunctions } from "./perf-profile.mjs";

const argv = process.argv.slice(2);
const arg = (name, fallback) => { const i = argv.indexOf("--" + name); return i < 0 ? fallback : argv[i + 1]; };
const options = {
  worker: argv.includes('--worker'),
  dist: arg("dist", process.env.TPS_DIST || "dist"), seed: Number(arg("seed", 3)),
  res: arg("res", "2880x1800"), scale: Number(arg("scale", "1.75")),
  seconds: Number(arg("seconds", "8")), enemies: Number(arg("enemies", "30")), runs: Number(arg("runs", "1")),
  at: arg("at", "-30,60"), // A fixed field coordinate; "spawn" stays where the raid starts.
  profile: arg("profile", null), top: Number(arg("top", "0")), json: arg("json", null),
};
const [resW, resH] = options.res.split("x").map(Number);
// The user's graphics settings (2026-11-17 measurement).
const GRAPHICS = { resolution: "native", antialias: false, shadowQuality: "off", ambient: false, bloom: false, grass: 0.5, fpsCap: 240 };

const bundle = fs.readFileSync(path.join(options.dist, "game.js"), "utf8");
if (!bundle.includes("\n  // dist/js/main.js\n") || !/__reedlineRaid/.test(bundle))
  throw new Error(`${options.dist}/game.js is not a development build: run \`node build.mjs --dev-api\` first`);
const modules = bundleModules(bundle);

async function capture() {
  const cssW = Math.round(resW / options.scale), cssH = Math.round(resH / options.scale);
  const game = await openGame({ dist: options.dist, width: cssW, height: cssH });
  try {
    await game.send("Emulation.setDeviceMetricsOverride", { width: cssW, height: cssH, deviceScaleFactor: options.scale,
      mobile: false, screenWidth: cssW, screenHeight: cssH });
    await game.setGraphics(GRAPHICS);
    await game.openDeck({ seed: options.seed, flags: options.worker ? "simworker" : "mainthread" });
    await game.deploy();
    await game.sleep(2000);
    // Only the dev API (?dev): ?ai-log would add its own per-frame diagnostics to the profile.
    if (options.worker) await game.evaluate(`reedline.worker.configure(${JSON.stringify({
      at: options.at === 'spawn' ? null : options.at.split(',').map(Number), enemies: options.enemies })})`);
    const scene = await game.evaluate(`(() => {
      const at = ${JSON.stringify(options.at === "spawn" ? null : options.at.split(",").map(Number))};
      if (at && !${options.worker}) reedline.player.teleport(at[0], at[1]);
      const { player, enemies } = ${options.worker ? 'reedline.worker.state()' : 'reedline.state()'}, P = [player.x, player.z];
      const es = enemies.filter((e) => e.alive).slice(0, ${options.enemies});
      if (!${options.worker}) es.forEach((e, i) => { const a = i / es.length * 6.283, r = 3.5 + (i % 3) * 2.2;
        reedline.enemy.teleport(e.id, P[0] + Math.cos(a) * r * 1.5, P[1] + Math.sin(a) * r * 0.9); });
      if (!${options.worker}) { reedline.player.setHealth(99999); reedline.enemy.freezeAll([], false); }
      const canvas = document.querySelector("canvas");
      return { P, enemies: es.length, buffer: [canvas.width, canvas.height] };
    })()`);
    const [x, z] = scene.P;
    const strafe = async (half) => { for (let i = 0; i < half; i++) {
      const key = (i >> 1) % 2 ? "KeyA" : "KeyD";
      const api = options.worker ? 'reedline.worker' : 'reedline';
      await game.evaluate(`${api}.release('KeyA'); ${api}.release('KeyD'); ${api}.hold('${key}');
        ${options.worker ? '' : 'reedline.player.setHealth(99999);'} ${api}.aimAt(${x + 5}, 0.5, ${z})`);
      await game.sleep(500);
    } };
    await strafe(3); // Settle into the fight before sampling.
    const workerBefore = options.worker && await game.evaluate('(reedline.worker.metrics.maxLatencyFrames = 0, {...reedline.worker.metrics, start: performance.now()})');
    await game.send("Profiler.enable");
    await game.send("Profiler.setSamplingInterval", { interval: 200 });
    await game.send("Profiler.start");
    // Frame rate while sampling: a low one beside a normal run means another process took the CPU or GPU.
    await game.evaluate("window.__perfCrowd = { frames: 0, start: performance.now() }; (function count() { __perfCrowd.frames++; requestAnimationFrame(count); })()");
    await strafe(Math.max(2, Math.round(options.seconds * 2)));
    scene.fps = await game.evaluate("__perfCrowd.frames * 1000 / (performance.now() - __perfCrowd.start)");
    const { profile } = await game.send("Profiler.stop");
    const api = options.worker ? 'reedline.worker' : 'reedline';
    await game.evaluate(`${api}.release('KeyA'); ${api}.release('KeyD')`);
    if (options.worker) {
      const after = await game.evaluate('({...reedline.worker.metrics, end: performance.now()})'), n = after.frames - workerBefore.frames;
      scene.rafFps = scene.fps; scene.fps = n * 1000 / (after.end - workerBefore.start);
      scene.worker = { frames: n, stepMs: (after.stepMs - workerBefore.stepMs) / n,
        transferMs: (after.transferMs - workerBefore.transferMs) / n,
        dispatchMs: (after.dispatchMs - workerBefore.dispatchMs) / n,
        inputLatencyFrames: (after.latencyFrames - workerBefore.latencyFrames) / n,
        maxInputLatencyFrames: after.maxLatencyFrames };
    }
    // Standing enemies within 12 m of her when sampling ended (the scene stays on screen).
    Object.assign(scene, await game.evaluate(`(() => { const { player: p, enemies } = ${api}.state(), up = enemies.filter((e) => e.alive);
      return { alive: up.length, near: up.filter((e) => Math.hypot(e.x - p.x, e.z - p.z) < 12).length }; })()`));
    if (game.errors.length) console.error(game.errors.slice(0, 5).join("\n"));
    return { profile, scene };
  } finally { await game.close(); }
}

const pct = (v) => (v * 100).toFixed(1).padStart(5) + "%";
const results = [];
for (let run = 0; run < options.runs; run++) {
  const { profile, scene } = await capture();
  if (options.profile) fs.writeFileSync(options.runs > 1 ? options.profile.replace(/(\.\w+)?$/, `-${run + 1}$1`) : options.profile, JSON.stringify(profile));
  const shares = reduceProfile(profile, modules);
  if (scene.worker) console.log('worker ' + JSON.stringify(scene.worker));
  results.push({ scene, shares });
  console.log(`run ${run + 1}: TPS seed ${options.seed} ${resW}x${resH} (buffer ${scene.buffer.join("x")}) enemies ${scene.enemies}`
    + ` standing ${scene.alive} (${scene.near} within 12 m), ${scene.fps.toFixed(0)} FPS, ${shares.samples} samples over ${(shares.spanMs / 1000).toFixed(1)} s`);
  if (options.top) for (const [key, share] of topFunctions(profile, modules, options.top)) console.log(`  ${pct(share)}  ${key}`);
}
console.log("\nshare of busy (non-idle) main-thread time; idle is a share of wall time");
console.log("".padEnd(30) + results.map((_, i) => `run ${i + 1}`.padStart(8)).join("") + (results.length > 1 ? "  spread" : ""));
for (const item of ITEMS) {
  const values = results.map((r) => r.shares.items[item.id]);
  const spread = values.length > 1 ? `  ${((Math.max(...values) - Math.min(...values)) * 100).toFixed(1).padStart(4)}pp` : "";
  console.log(`${("  ".repeat(item.depth) + item.label).padEnd(30)}${values.map((v) => pct(v).padStart(8)).join("")}${spread}`);
}
const unmatched = results.flatMap((r) => r.shares.missing);
if (unmatched.length) console.log(`\nno samples matched: ${[...new Set(unmatched)].join(", ")} (renamed or moved? see perf-profile.mjs)`);
if (options.json) fs.writeFileSync(options.json, JSON.stringify(results, null, 2));
