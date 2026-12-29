// Compare procedural field revisions on the same GPU and viewport.
// node build.mjs --dev-api
// node tools/headless/perf-field.mjs [--dist dist] [--shadows medium] [--runs 3]
// node tools/headless/perf-field.mjs --spikes [--out path.json] [--trials 2880-on,2880-off,3840-on]
// node tools/headless/perf-field.mjs --support [--foes 14] [--worker] [--retina] [--uncapped] [--runs 2]
import { openGame } from "./harness.mjs";
import { measureFieldSpikes } from "./field-spikes.mjs";

const args = process.argv.slice(2);
const width = 1872, height = 945, scale = 2;
const option = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
if (args.includes("--support")) {
  for (let i = 0; i < Number(option("--runs", 1)); i++) await measureSupport();
  process.exit(0);
}
if (args.includes("--spikes")) {
  await measureFieldSpikes({ dist: option("--dist"), out: option("--out"), trials: option("--trials") });
  process.exit(0);
}
const graphics = { resolution: "native", antialias: false, shadowQuality: option("--shadows", "off"),
  autoQuality: false, ambient: false, bloom: false, grass: 0.5, fpsCap: 240 };

for (let i = 0; i < Number(option("--runs", 1)); i++) {
  const game = await openGame({ dist: option("--dist"), width, height });
  try {
    await game.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale,
      mobile: false, screenWidth: width, screenHeight: height });
    await game.send("Page.addScriptToEvaluateOnNewDocument", { source:
      `localStorage.setItem("reedline-settings", JSON.stringify({graphics: ${JSON.stringify(graphics)}}));` });
    await game.openDeck({ flags: "mainthread&ai-log" });
    await game.deploy();
    const result = await game.evaluate(`(async () => {
      const loadMs = performance.now(), t = window.__reedlineRaid, { render, map } = t;
      const canvas = render.renderer.domElement, gl = render.renderer.getContext();
      const gpu = gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info").UNMASKED_RENDERER_WEBGL);
      const classify = () => {
        const renderer = render.renderer, original = renderer.renderBufferDirect,
          shadowMap = renderer.shadowMap, originalShadow = shadowMap.render, draws = {};
        let inShadow = false;
        shadowMap.render = function (...args) {
          inShadow = true;
          try { return originalShadow.apply(this, args); }
          finally { inShadow = false; }
        };
        renderer.renderBufferDirect = function (...args) {
          const [, , , , object] = args, data = object.userData;
          let owner = object;
          while (owner && !owner.userData.modelPropId) owner = owner.parent;
          const category = data.grass ? "grass" : (data.foliage || data.trunkCut || object.parent?.userData.trunkCut) ? "trees"
            : data.groundPaint ? "paint" : data.visionTerrain ? "terrain" : owner ? "props"
            : data.outline ? "outlines" : "other";
          const key = inShadow ? "shadow/" + category : category;
          const info = renderer.info.render, before = [info.calls, info.triangles];
          const result = original.apply(this, args);
          const counts = draws[key] ||= [0, 0];
          counts[0] += info.calls - before[0];
          counts[1] += info.triangles - before[1];
          return result;
        };
        try { render.render(); } finally {
          renderer.renderBufferDirect = original;
          shadowMap.render = originalShadow;
        }
        return { cameraDistance: render.cameraDistance, draws };
      };
      const frames = async (duration) => {
        const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
        const info = render.renderer.info.render;
        const start = await frame();
        let now = start, calls = 0, triangles = 0, n = 0, last = info.frame;
        while (now - start < duration) {
          now = await frame();
          if (info.frame === last) continue;
          last = info.frame;
          calls += info.calls;
          triangles += info.triangles;
          n++;
        }
        return { frames: n, ms: (now - start) / n, calls: calls / n, triangles: triangles / n };
      };
      reedline.player.setHealth(99999);
      await frames(2000);
      const start = { ...await frames(5000), ...classify() };
      const depot = map.landmarks.find(p => p.kind === "objective" && p.name === "사료 야적장");
      if (!depot) throw new Error("Missing depot");
      reedline.player.teleport(depot.x, depot.z);
      await frames(2000);
      const at = reedline.state().player;
      const water = map.animated.filter(a => a.type === "water");
      return { gpu, buffer: [canvas.width, canvas.height], seed: map.subtitle,
        width: map.width, enemies: t.ai.enemies.length, waterStrips: water.length,
        waveSimulations: new Set(water.map(a => a.step)).size, loadMs, start,
        depot: { x: at.x, z: at.z, ...await frames(5000), ...classify() } };
    })()`);
    if (result.buffer.join("x") !== "3744x1890") throw new Error(`Unexpected buffer: ${result.buffer}`);
    if (game.errors.length) throw new Error(game.errors.join("\n"));
    const profile = game.logs.filter(line => /REEDLINE (RAID START|VISION SETUP|FRAME\])/.test(line));
    console.log(JSON.stringify({ ...result, profile }));
  } finally { await game.close(); }
}

// Real-time TPS. Default graphics, or native resolution on a 2× screen. Select the
// calls before readying so loading, pools and warmup include the right kit.
async function measureSupport() {
  const worker = args.includes("--worker"), uncapped = args.includes("--uncapped");
  const foes = Number(option("--foes", 0));
  if (!Number.isSafeInteger(foes) || foes < 0) throw new Error("Use --foes with a non-negative integer");
  const retina = args.includes("--retina");
  const game = await openGame({ dist: option("--dist"), width: retina ? width : 2048, height: retina ? height : 1416, seed: 3,
    args: uncapped ? ["--disable-gpu-vsync", "--disable-frame-rate-limit"] : [] });
  try {
    if (retina) {
      await game.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale,
        mobile: false, screenWidth: width, screenHeight: height });
      await game.send("Page.addScriptToEvaluateOnNewDocument", { source:
        'localStorage.setItem("reedline-settings", JSON.stringify({graphics:{resolution:"native"}}));' });
    }
    await game.openDeck({ flags: worker ? "simworker" : "mainthread" });
    const kinds = ["eagleStrafe", "sionFleet"], fixture = JSON.stringify(kinds);
    await game.equipCalls(kinds);
    await game.deploy();
    const run = await game.evaluate(`(${recordStrikes})(${fixture}, ${worker}, ${foes})`);
    console.log(JSON.stringify({ worker, uncapped, retina, foes, ...run, errors: game.errors }));
    if (game.errors.length || run.seal.missed) throw new Error("Support run had browser or creation errors");
  } finally { await game.close(); }
}

async function recordStrikes(kinds, worker, foes) {
  const raid = window.__reedlineRaid, { query, player, render, input, aimFollowCamera: camera } = raid;
  const { CALLS } = await import("/js/content/calls.js");
  const { configureWorkerScenario } = await import("/js/tools/dev/worker-scenario.js");
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const key = (type, code, ctrlKey = true) => window.dispatchEvent(new KeyboardEvent(type, { code, ctrlKey }));
  if (!!raid.worker !== worker) throw new Error("Unexpected simulation owner");
  const { x, z } = player.position;
  const lane = { at: [x, z], enemies: foes };
  for (let d = 0; d < 14; d++) if (!query.canStand(x, z + d, .65)) throw new Error("Throw lane obstructed");
  if (worker) await raid.worker.configure(lane);
  else raid.context.run(() => configureWorkerScenario({ ai: raid.ai, query, snapshot: raid.snapshot, playerStates: [raid] }, lane));
  camera.yaw = Math.PI; camera.pitch = .155;
  const gl = render.renderer.getContext(), gpu = gl.getExtension("WEBGL_debug_renderer_info");
  const data = { buffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
    gpu: gpu && gl.getParameter(gpu.UNMASKED_RENDERER_WEBGL), at: lane.at, strikes: {} };
  await wait(2500);
  const frames = [], profiler = window.__reedlineHitches.profiler;
  // In a firefight, enemy explosions also pass through the same view event.
  // Match the chosen payload on the display side, including worker snapshots
  // whose blast objects have crossed a structured-clone boundary.
  const view = raid.combat.grenades.view, explode = view.explode;
  let payloads, impacts = 0;
  if (foes) view.explode = function(center, floor, blast) {
    if (blast && payloads?.some(b => b.look === blast.look && b.radius === blast.radius &&
      b.damage === blast.damage && b.sound === blast.sound)) impacts++;
    return explode.call(this, center, floor, blast);
  };
  // Retain only these counters. The uncapped warm-up can run for thousands of frames.
  const stop = profiler.onFrame(f => {
    if (!f || !Number.isFinite(f.wall)) return;
    const { t, wall, cpuMs, gl, events } = f;
    frames.push({ t, wall, cpuMs, hits: foes ? impacts : events["grenade.explode"] || 0,
      playerHits: events["damage.player"] || 0, calls: gl.calls, triangles: gl.triangles,
      programs: gl.newPrograms, geometry: gl.newGeometries, textures: gl.newTextures });
    impacts = 0;
  });
  try {
    for (const id of kinds) {
      const call = CALLS[id], count = call.run?.count ?? call.marks.count + 1;
      payloads = [call.run?.blast, call.blasts?.blast, call.flagship?.blast].filter(Boolean);
      impacts = 0;
      frames.length = 0;
      camera.pitch = .43;
      key("keydown", "ControlLeft");
      await wait(170);
      const row = document.querySelector(`.call-menu [data-kind="${id}"]`);
      if (!row || row.closest(".call-menu").hidden) throw new Error("Missing call " + id);
      for (const dir of call.code) {
        const code = "Arrow" + dir[0].toUpperCase() + dir.slice(1);
        key("keydown", code); key("keyup", code);
      }
      await wait(120);
      key("keyup", "ControlLeft", false);
      input.buttons.add(2);
      await wait(120);
      input.click(0);
      await wait(100);
      input.buttons.clear();
      await wait(250);
      camera.pitch = .155;
      // Wait for the actual impacts including the final burst, then include its decay.
      const end = performance.now() + 38000;
      let hits = 0, i = 0, first = -1, last;
      do {
        await wait(100);
        for (; i < frames.length; i++) {
          const n = frames[i].hits;
          if (!n) continue;
          if (!hits) first = i;
          hits += n; last = frames[i].t;
        }
      } while (performance.now() < end && (hits < count || frames.at(-1).t < last + 650));
      if (hits !== count) throw new Error(`${id} had ${hits} impacts instead of ${count}`);
      const burst = frames.slice(first).filter(f => f.t <= last + 650);
      const sum = (rows, key) => rows.reduce((n, f) => n + f[key], 0);
      const mean = key => Math.round(sum(burst, key) / burst.length);
      const times = (key, rows = burst) => {
        const sorted = rows.map(f => f[key]).sort((a, b) => a - b);
        const ms = q => +sorted[Math.floor((sorted.length - 1) * q)].toFixed(2);
        return { first: +rows[0][key].toFixed(2), median: ms(.5), p95: ms(.95), p99: ms(.99), max: ms(1) };
      };
      const lead = frames.slice(0, first);
      data.strikes[id] = { hits, playerHits: sum(frames, "playerHits"),
        frames: burst.length, wallMs: times("wall"), cpuMs: times("cpuMs"),
        lead: lead.length ? { frames: lead.length, wallMs: times("wall", lead), cpuMs: times("cpuMs", lead),
          over25ms: lead.filter(f => f.wall > 25).length } : null,
        triangles: mean("triangles"), calls: mean("calls"), over25ms: burst.filter(f => f.wall > 25).length,
        newPrograms: sum(frames, "programs"), newGeometry: sum(frames, "geometry"), newTextures: sum(frames, "textures") };
    }
  } finally {
    stop();
    if (foes) view.explode = explode;
  }
  return { ...data, seal: reedline.creations() };
}
