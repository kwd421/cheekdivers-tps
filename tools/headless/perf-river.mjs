// Use a --dev-api build. No settings, simulation clock or frame cap changes.
// node tools/headless/perf-river.mjs --dist dist --out river.json [--uncapped] [--isolate]
// Add --fight to exchange fire across the river with 14 opponents. --wading starts in the shallows.
// Repeat with the other build. Check the reported GPU, buffer and camera before comparing.
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseArgs } from "node:util";
import { openGame } from "./harness.mjs";

const { values } = parseArgs({ options: {
  fight: { type: "boolean" }, wading: { type: "boolean" },
  dist: { type: "string" }, out: { type: "string" }, uncapped: { type: "boolean" }, isolate: { type: "boolean" },
  width: { type: "string", default: "3744" }, height: { type: "string", default: "1890" },
} });
const width = Number(values.width), height = Number(values.height);
if (values.wading && !values.fight) throw new Error("--wading requires --fight");
if (values.fight && values.isolate) throw new Error("Run --fight and --isolate separately");
const game = await openGame({ dist: values.dist, width, height,
  args: values.uncapped ? ["--disable-gpu-vsync", "--disable-frame-rate-limit"] : [] });
try {
  await game.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1,
    mobile: false, screenWidth: width, screenHeight: height });
  // Tag the RAF callback that actually draws, before AI and pose work.
  await game.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = cb => raf(t => { window.riverFrameStart = performance.now(); return cb(t); });
  })()` });
  await game.openDeck({ seed: 45, flags: values.fight ? "mainthread&raid-handles" : "mainthread&ai-log" });
  const field = await game.deploy();
  const report = await game.evaluate(`(${measure})(${!!values.isolate}, ${!!values.fight}, ${!!values.wading})`);
  assert.deepEqual(game.errors, []);
  assert.equal(report.missed, 0);
  assert.equal(report.glError, 0, "WebGL reported an error during play");
  assert.deepEqual(report.size, [width, height]);
  assert.doesNotMatch(report.gpu, /swiftshader|llvmpipe|software/i);
  console.log(report.gpu, report.size, values.uncapped ? "uncapped" : "normal");
  for (const [name, { samples, ...stats }] of Object.entries(report.scenes)) console.log(name, stats);
  if (report.combat) {
    const { rows, events, spots, ...summary } = report.combat;
    console.log("Combat", summary, events);
  }
  if (report.isolation) {
    console.log("Canvas pixels changed by water", report.isolation.changed, "reflection grid", report.isolation.grid);
    console.log("Additional water draws, ms", report.isolation.ms, "net with bed, ms", report.isolation.singleMs);
  }
  if (values.out) fs.writeFileSync(values.out, JSON.stringify({ field, uncapped: !!values.uncapped, ...report }, null, 2));
} finally {
  await game.close();
}

// Runs in the game tab. Finish frame sampling before
// the browser probe that deliberately drains the GPU queue.
async function measure(isolate, fight, wading) {
  const { render, player, map, session } = window.__reedlineRaid, api = window.reedline;
  const renderer = render.renderer, gl = renderer.getContext(), info = renderer.info.render;
  const startupError = gl.getError();
  if (startupError) throw new Error("WebGL error at landing " + startupError);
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
      starts.push(window.riverFrameStart);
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
  if (fight) {
    await sample(null, null, 180, 5, 145);
    const calm = wading ? await sample(117.3, 176.9, 244, 36, 325) : await sample(120.2, 163.1, 237, 14, 325);
    api.turnCamera(wading ? 244 : 237, wading ? 26 : 14);
    for (let i = 0; i < 55; i++) await wait();
    const combat = await encounter();
    return { gpu, glError: gl.getError(), size: size(), scenes: { calm }, combat, missed: api.creations().missed };
  }
  const scenes = {
    slope: await sample(null, null, 180, 5, 150),
    bank: await sample(142.1, 177.5, 92, 10, 360),
    bridge: await sample(138.16, 160.59, 40, 25, 150),
    water: await sample(117.3, 176.9, 244, 36, 540),
  };
  const isolation = isolate ? batchCost() : null;
  return { gpu, glError: gl.getError(), size: size(), scenes, isolation, missed: api.creations().missed };

  // One repeatable stress case. Let hits, knockbacks, deaths, reloads
  // and AI navigation run on the live clock. The opening layout and
  // controls repeat, but a different frame schedule can change the fight.
  async function encounter() {
    const raid = window.__reedlineRaid, { ai, combat, input, query } = raid;
    // Same dry bank and ford marks on builds that predate the fishing
    // surface query. Fail on a changed field instead of moving the targets.
    const marks = wading ? [
      [121.263159, 187.59212], [119.829161, 187.951269], [123.021931, 186.846043], [124.917811, 185.814188],
      [126.227235, 184.908823], [127.376894, 183.988411], [128.670273, 182.650861], [130.376771, 180.777962],
      [131.681806, 179.578263], [120.558084, 172.076261], [121.837512, 171.045152], [133.307703, 177.161071],
      [122.432718, 169.739881], [123.470443, 168.32104],
    ] : [
      [129.973866, 183.984941], [131.722827, 184.49637], [134.143388, 185.752637], [134.01263, 179.814934],
      [136.400068, 180.535532], [140.133863, 180.712527], [137.227898, 175.390268], [140.774067, 175.064437],
      [144.397677, 174.14683], [140.993596, 170.49573], [143.365951, 168.556988], [146.5655, 166.624261],
      [144.068949, 167.147979], [147.360217, 163.366042],
    ];
    const count = marks.length, enemies = ai.enemies.filter(e => e.alive).slice(0, count);
    const { x, y, z } = player.position, heading = wading ? 244 : 237, spots = [];
    const events = [], rows = [], weapon = combat.active.instance;
    const startHealth = combat.vitals.health;
    let rounds = weapon.rounds, fired = 0, reloaded = false, hits = 0, previousHealth = startHealth;
    const savedRandom = Math.random;
    let seed = 13277223;
    Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const trigger = on => {
      if (on && !input.buttons.has(0)) {
        input.clicks.push({ x: input.pointer.x, y: input.pointer.y, button: 0 });
        input.buttons.add(0);
      } else if (!on) input.buttons.delete(0);
    };
    const strafe = (code, active) => active ? api.hold(code) : api.release(code);
    function position(i) {
      const [u, v] = marks[i];
      if (!query.canStand(u, v, .43) || (!wading && raid.map.waterAt.surfaceAt?.(u, v, .09) != null))
        throw new Error("Invalid firing position for " + i);
      return query.findStandable(u, v, .43);
    }
    try {
      raid.context.run(() => {
        for (const [i, enemy] of enemies.entries()) {
          const p = position(i);
          spots.push({ id: enemy.id, x: p.x, y: p.y, z: p.z });
          enemy.place(p.x, p.y, p.z);
          enemy.navigator?.stop();
          enemy.noticeThreat({ x, y: y + 1, z }, "shared", false);
          ai.freeze(enemy, false);
        }
        raid.snapshot.fill();
      });
      api.look(0, 0);
      render.render = function (...args) {
        const start = window.riverFrameStart, ms = start - (rows[0]?.start ?? start);
        const ready = performance.now();
        const result = original.apply(this, args);
        const submitted = performance.now();
        if (weapon.rounds < rounds) fired += rounds - weapon.rounds;
        if (weapon.rounds > rounds) events.push({ ms, event: "loaded" });
        if (combat.vitals.health < previousHealth) hits++;
        rounds = weapon.rounds;
        previousHealth = combat.vitals.health;
        rows.push({ start, ms, beforeDraw: ready - start, draw: submitted - ready,
          fired, hits, rounds, health: previousHealth, aiming: player.aiming,
          calls: info.calls, triangles: info.triangles, x: player.position.x, z: player.position.z });
        trigger(ms > 330 && ms < 4650 && ms % 850 < 595 || ms > 6650 && ms < 8120);
        api.ads(ms > 240 && ms < 3900 || ms > 6520 && ms < 7890);
        if (ms > 4550 && !reloaded) { api.press("KeyR"); reloaded = true; }
        if (ms > 120 && ms < 8170)
          api.turnCamera(heading + 16 * Math.sin((ms - 130) / 730), 5 + 3 * Math.cos(ms / 710));
        strafe("KeyD", ms > 2030 && ms < 2870);
        strafe("KeyA", ms > 4900 && ms < 5800);
        return result;
      };
      while (!rows.length || rows.at(-1).ms < 8350) await wait();
    } finally {
      render.render = original;
      trigger(false);
      api.ads(false);
      api.release("KeyD");
      api.release("KeyA");
      Math.random = savedRandom;
    }
    if (enemies.length !== count || !fired || !hits || !rows.some(r => r.aiming) || !events.length)
      throw new Error("Missing live opponents, incoming damage, ADS, shots or reload");
    const stats = (from, to) => {
      const selected = rows.slice(0, -1).filter(r => r.ms >= from && r.ms < to);
      const dt = selected.map(r => r.dt);
      if (!dt.length || dt.some(d => !(d > 0))) throw new Error("Invalid frame starts");
      return { fps: 1000 * dt.length / dt.reduce((sum, n) => sum + n, 0), frames: dt.length,
        p50: percentile(dt, .5), p95: percentile(dt, .95), p99: percentile(dt, .99), peak: Math.max(...dt),
        over20: dt.filter(n => n >= 20).length, over25: dt.filter(n => n >= 25).length,
        calls: percentile(selected.map(r => r.calls), .5), peakCalls: Math.max(...selected.map(r => r.calls)),
        triangles: percentile(selected.map(r => r.triangles), .5),
        peakTriangles: Math.max(...selected.map(r => r.triangles)) };
    };
    // Charge a shot to the interval starting with the frame that draws it.
    for (let i = 0; i + 1 < rows.length; i++) rows[i].dt = rows[i + 1].start - rows[i].start;
    const first = rows.find(r => r.fired).ms;
    return { location: wading ? "ford" : "bank", weapon: weapon.kind, fired, hits, damage: startHealth - previousHealth, enemies: enemies.length,
      alive: enemies.filter(e => e.alive).length, start: [x, y, z], spots, events, rows,
      firstSecond: stats(0, 1000), opening: stats(first, first + 500), exchange: stats(900, 4600), fight: stats(0, Infinity) };
  }

  // Estimate another set of water draws (including any auxiliary passes).
  // 8 vs 1 keeps the same bed shading. 1 vs 0 includes changes to the bed.
  // The simulation clock is stopped during this probe. Never infer FPS from it.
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
      if (!times) map.riverReflection.cover?.riverScreen.value.set(0, 0);
      for (let i = 0; i < times; ++i) { prepare(warmup); captures++; }
    }
    if (prepare) {
      if (!passes.delete(prepare)) throw new Error("No reflection pass registered");
      passes.add(repeat);
    }
    renderer.renderBufferDirect = function (...args) {
      const material = args[3], object = args[4];
      const uniforms = object.userData.water && renderer.properties.get(material).uniforms;
      if (!uniforms?.uShoreHeights?.value || !uniforms.uRiverScroll)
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
    const one = median(groups[1]);
    return { changed, grid, groups, ms: (median(groups[8]) - one) / 7, singleMs: one - median(groups[0]) };
  }
}
