// Use a --dev-api build. No settings, simulation clock or frame cap changes.
// node tools/headless/perf-river.mjs --dist dist --out river.json [--uncapped] [--isolate]
// Repeat with the other build. Check the reported GPU, buffer and camera before comparing.
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseArgs } from "node:util";
import { openGame } from "./harness.mjs";

const { values } = parseArgs({ options: {
  dist: { type: "string" }, out: { type: "string" }, uncapped: { type: "boolean" }, isolate: { type: "boolean" },
  width: { type: "string", default: "3744" }, height: { type: "string", default: "1890" },
} });
const width = Number(values.width), height = Number(values.height);
const game = await openGame({ dist: values.dist, width, height,
  args: values.uncapped ? ["--disable-gpu-vsync", "--disable-frame-rate-limit"] : [] });
try {
  await game.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1,
    mobile: false, screenWidth: width, screenHeight: height });
  await game.openDeck({ seed: 45, flags: "mainthread&ai-log" });
  const field = await game.deploy();
  const report = await game.evaluate(`(${measure})(${!!values.isolate})`);
  assert.deepEqual(game.errors, []);
  assert.equal(report.missed, 0);
  assert.doesNotMatch(report.gpu, /swiftshader|llvmpipe|software/i);
  console.log(report.gpu, report.size, values.uncapped ? "uncapped" : "normal");
  for (const [name, { samples, ...stats }] of Object.entries(report.scenes)) console.log(name, stats);
  if (report.isolation) {
    console.log("Canvas pixels changed by water", report.isolation.changed, "reflection grid", report.isolation.grid);
    console.log("Additional water time per frame, ms", report.isolation.ms);
  }
  if (values.out) fs.writeFileSync(values.out, JSON.stringify({ field, uncapped: !!values.uncapped, ...report }, null, 2));
} finally {
  await game.close();
}

// Runs in the game tab. Record intervals on entry to the actual draw, before
// the browser probe that deliberately drains the GPU queue.
async function measure(isolate) {
  const { render, player, map, session } = window.__reedlineRaid, api = window.reedline;
  const renderer = render.renderer, gl = renderer.getContext(), info = renderer.info.render;
  const debug = gl.getExtension("WEBGL_debug_renderer_info");
  if (!debug) throw new Error("Cannot verify the active GPU");
  const gpu = gl.getParameter(debug.UNMASKED_RENDERER_WEBGL);
  const size = () => [gl.drawingBufferWidth, gl.drawingBufferHeight];
  const wait = () => new Promise(resolve => requestAnimationFrame(resolve));
  const percentile = (list, p) => list.toSorted((a, b) => a - b)[Math.ceil(list.length * p) - 1];
  const original = render.render;
  session.raid.fixedHour = 12.5;
  api.enemy.freezeAll();
  api.player.setHealth(99999);
  async function sample(x, z, yaw, pitch, frames) {
    const starts = [], calls = [], triangles = [];
    render.render = function (...args) {
      starts.push(performance.now());
      const result = original.apply(this, args);
      calls.push(info.calls);
      triangles.push(info.triangles);
      return result;
    };
    try {
      if (x !== null) api.player.teleport(x, z);
      api.turnCamera(yaw, pitch);
      while (starts.length < frames) await wait();
    } finally { render.render = original; }
    const samples = starts.slice(1).map((time, i) => time - starts[i]), steady = samples.slice(120);
    return {
      camera: render.camera.position.toArray(), player: [player.position.x, player.position.y, player.position.z], size: size(),
      fps: 1000 * steady.length / steady.reduce((a, b) => a + b, 0),
      p50: percentile(steady, .5), p95: percentile(steady, .95), p99: percentile(steady, .99),
      firstPeak: Math.max(...samples.slice(0, 20)), peak: Math.max(...samples),
      calls: percentile(calls, .5), peakCalls: Math.max(...calls),
      triangles: percentile(triangles, .5), peakTriangles: Math.max(...triangles), samples,
    };
  }
  const scenes = {
    slope: await sample(null, null, 180, 5, 150),
    bank: await sample(142.1, 177.5, 92, 10, 360),
    bridge: await sample(138.16, 160.59, 40, 25, 150),
    water: await sample(117.3, 176.9, 244, 36, 540),
  };
  const isolation = isolate ? batchCost() : null;
  return { gpu, size: size(), scenes, isolation, missed: api.creations().missed };

  // Approximate marginal cost of a full set of water draws, including BOTH
  // auxiliary passes. This is a throughput test. Never infer FPS from it.
  function batchCost() {
    const passes = render.presentationPasses, prepare = map.riverReflection?.prepare;
    const direct = renderer.renderBufferDirect, pixel = new Uint8Array(4);
    const flush = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    const draw = () => render.render(player.root.position);
    let times = 1, ribbons = 0, captures = 0;
    // A single, untimed colour probe. Count distinct pixels, even on
    // overlapping ribbons. Neither this nor grid size counts invocations.
    const [w, h] = size(), covered = new Uint8Array(w * h);
    const before = new Uint8Array(4 * w * h), after = new Uint8Array(before.length);
    const colour = dest => gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, dest);
    let probe = true, changed = 0;
    const mirror = map.riverReflection?.target;
    const grid = mirror ? [mirror.width, mirror.height] : null;
    function repeat(warmup) {
      for (let i = 0; i < times; ++i) { prepare(warmup); captures++; }
    }
    if (prepare) {
      if (!passes.delete(prepare)) throw new Error("No reflection pass registered");
      passes.add(repeat);
    }
    renderer.renderBufferDirect = function (...args) {
      const material = args[3], object = args[4];
      if (!object.userData.water || !renderer.properties.get(material).uniforms?.riverPhase)
        return direct.apply(this, args);
      if (probe) colour(before);
      for (let i = 0; i < times; ++i) { direct.apply(this, args); ribbons++; }
      if (probe) {
        colour(after);
        for (let j = 0; j < covered.length; j++) {
          const i = 4 * j;
          if (!covered[j] && (before[i] !== after[i] || before[i+1] !== after[i+1] || before[i+2] !== after[i+2])) {
            covered[j] = 1;
            changed++;
          }
        }
      }
    };
    const groups = { 0: [], 1: [], 8: [] };
    try {
      draw();
      probe = false;
      if (gl.getError() !== gl.NO_ERROR || !changed) throw new Error("No visible water in the colour probe");
      const centre = render.camera.position.clone(), strips = ribbons;
      for (const k of [1,0,8, 8,0,1, 0,1,8, 8,1,0, 0,8,1, 1,8,0]) {
        times = k;
        captures = ribbons = 0;
        draw();
        flush();
        const start = performance.now();
        for (let frame = 0; frame < 6; ++frame) draw();
        flush();
        groups[k].push((performance.now() - start) / 6);
        if (gl.getError() !== gl.NO_ERROR || ribbons !== k * 7 * strips || (prepare && captures !== k * 7))
          throw new Error("Invalid water sample");
        if (w !== gl.drawingBufferWidth || h !== gl.drawingBufferHeight || centre.distanceTo(render.camera.position) > 1e-5)
          throw new Error("View moved during the water probe");
      }
    } finally {
      if (prepare) { passes.delete(repeat); passes.add(prepare); }
      renderer.renderBufferDirect = direct;
    }
    const median = list => {
      const a = list.toSorted((x, y) => x - y);
      return (a[2] + a[3]) / 2;
    };
    const off = median(groups[0]);
    return { changed, grid, groups, ms: (median(groups[8]) - off) / 8, singleMs: median(groups[1]) - off };
  }
}
