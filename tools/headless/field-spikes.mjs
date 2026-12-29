import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { openGame } from "./harness.mjs";

// Pin the seed independently of the title screen's variable RAF count.
const seed = 813988528;
const modes = {
  "2880-on": [1646, 1029, 1.75, true, 2880, 1800],
  "2880-off": [1646, 1029, 1.75, false, 2880, 1800],
  "3840-on": [2560, 1440, 1.5, true, 3840, 2160],
};

async function replay() {
  const raid = window.__reedlineRaid;
  const { render, ai, map, combat, query, player } = raid;
  const { renderer } = render, { domElement: canvas, info } = renderer, gl = renderer.getContext();
  const ext = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  render.gpuTimer?.dispose();
  render.gpuTimer = null;
  const gpu = gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info").UNMASKED_RENDERER_WEBGL);
  const pending = [], rows = {}, restores = [], lightCounts = {};
  let collecting = null, current = null, previous, action, gpuDisjoint = false, inShadow = false, serialFrame = 0;
  const require = (value, message) => { if (!value) throw new Error(message); return value; };
  const run = action => raid.context.run(action);
  // Use the production frame loop. Back-to-back simulation outside sampled
  // windows skips waiting out the beacons, reloads and fuse animations.
  async function advance(frames, capture = false) {
    reedline.clock.drawEach(capture);
    await reedline.step(frames);
  }
  function wrap(owner, key, callback) {
    const original = owner[key];
    owner[key] = function (...args) { return callback(this, original, args); };
    restores.push(() => { owner[key] = original; });
  }
  function gpuPoll() {
    if (!ext || !pending.length) return;
    if (gl.getParameter(ext.GPU_DISJOINT_EXT)) gpuDisjoint = true;
    if (gpuDisjoint) return;
    while (pending.length && gl.getQueryParameter(pending[0][0], gl.QUERY_RESULT_AVAILABLE)) {
      const [id, row] = pending.shift();
      row.gpu = gl.getQueryParameter(id, gl.QUERY_RESULT) / 1e6;
      gl.deleteQuery(id);
    }
  }
  raid.frameProfile = { vision: 0, ai: 0, combat: 0, movedDistance: 0 };
  // Object3D ids are monotonic, including short-lived and detached nodes.
  const serial = () => new player.root.constructor().id;
  const interesting = new Set(["ai.add", "ai.signalFlare", "tracer.begin", "tracer.end", "grenade.create",
    "grenade.explode", "cover.place", "cover.aim", "damage.player", "damage.enemy"]);
  wrap(raid.events, "clear", (self, original, args) => {
    if (current) for (const { type, values } of self.records) {
      if (!interesting.has(type)) continue;
      const suffix = type === "grenade.create" ? "/" + values.b : type === "grenade.explode" ? "/" + values.c.damage : "";
      const key = type + suffix;
      current.events[key] = (current.events[key] || 0) + 1;
    }
    return original.apply(self, args);
  });
  wrap(raid, "update", (self, original, args) => {
    if (!collecting || !args[0]) return original.apply(self, args);
    current = { index: serialFrame++, t: performance.now(), events: {}, passes: {} };
    console.timeStamp("reedline/" + current.index);
    current.id = serial();
    const start = performance.now();
    if (action) { action(); action = null; }
    original.apply(self, args);
    current.sim = performance.now() - start;
    for (const key of ["ai", "combat", "vision"]) current[key] = self.frameProfile[key];
    Object.assign(current, { aiActors: ai.frameWork?.actors, aiSeparation: ai.frameWork?.separation });
  });
  for (const method of ["createBuffer", "createTexture", "compileShader", "linkProgram", "getActiveUniform"]) {
    wrap(gl, method, (self, original, args) => {
      if (current) current[method] = (current[method] || 0) + 1;
      return original.apply(self, args);
    });
  }
  // Cache the actual shader objects already used during loading. A getUniforms
  // call is the point at which Three reflects and can wait on a linked program.
  const known = new Set(info.programs);
  const materials = new WeakSet(), geometries = new WeakSet(), textures = new WeakSet();
  const seenMaterials = new WeakSet();
  render.scene.traverse(object => {
    if (object.geometry) geometries.add(object.geometry);
    for (const material of [].concat(object.material || [])) materials.add(material);
    if (object.isLight) lightCounts[object.type] = (lightCounts[object.type] || 0) + 1;
  });
  wrap(renderer.shadowMap, "render", (self, original, args) => {
    inShadow = true;
    try { return original.apply(self, args); } finally { inShadow = false; }
  });
  wrap(renderer, "renderBufferDirect", (self, original, args) => {
    let counts, draws, triangles;
    if (current) {
      // renderBufferDirect(camera, scene, geometry, material, ...): main is the view
      // camera onto the canvas or the frame target (SMAA blend, bloom quads: aux).
      const [camera, , geometry, material] = args, target = renderer.getRenderTarget(), projection = render.groundProjection;
      const pass = inShadow ? "shadow" : target === projection.view ? "receiver"
        : target === projection.art || target === projection.lightArt || target === projection.glowArt
          ? "decals" : camera === render.camera && (!target || target === render.frames?.target) ? "main" : "aux";
      counts = current.passes[pass] ||= [0, 0];
      ({ calls: draws, triangles } = info.render);
      if (!geometries.has(geometry)) {
        geometries.add(geometry);
        current.newDrawGeometries = (current.newDrawGeometries || 0) + 1;
      }
      if (!materials.has(material)) {
        materials.add(material);
        current.newDrawMaterials = (current.newDrawMaterials || 0) + 1;
      }
      if (!seenMaterials.has(material)) {
        seenMaterials.add(material);
        for (const value of Object.values(material)) if (value?.isTexture && !textures.has(value)) {
          textures.add(value);
          current.firstDrawTextures = (current.firstDrawTextures || 0) + 1;
        }
      }
    }
    const value = original.apply(self, args);
    if (counts) {
      counts[0] += info.render.calls - draws;
      counts[1] += info.render.triangles - triangles;
    }
    return value;
  });
  wrap(render, "render", (self, original, args) => {
    if (!current) return original.apply(self, args);
    const row = current, start = performance.now();
    const id = ext && !gpuDisjoint ? gl.createQuery() : null;
    if (id) gl.beginQuery(ext.TIME_ELAPSED_EXT, id);
    try { original.apply(self, args); }
    finally { if (id) gl.endQuery(ext.TIME_ELAPSED_EXT); }
    row.submit = performance.now() - start;
    row.matrices = self.frameWork?.sceneWorldUpdate;
    if (id) pending.push([id, row]);
    row.objects = serial() - row.id - 1;
    delete row.id;
    row.draws = info.render.calls;
    row.triangles = info.render.triangles;
    if (previous) previous.frame = row.t - previous.t;
    row.newPrograms = [];
    for (const program of info.programs) if (!known.has(program)) {
      known.add(program);
      row.newPrograms.push({ name: program.name, type: program.type, key: program.cacheKey });
    }
    collecting.push(row);
    previous = row;
    current = null;
    gpuPoll();
  });
  async function sample(name, frames, setup) {
    collecting = rows[name] = [];
    previous = undefined;
    action = setup;
    await advance(frames, true);
    collecting = null;
    require(rows[name].length === frames, name + " samples: " + rows[name].length);
  }
  const has = (name, event) => require(rows[name].some(row => row.events[event]), name + " missing " + event);
  reedline.player.setHealth(99999);
  const depot = require(map.landmarks.find(p => p.kind === "objective"), "Missing objective");
  const approach = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  let lane;
  for (let r = 0; r <= 55 && !lane; r += 5)
    for (let ox = -r; ox <= r && !lane; ox += 5)
      for (let oz = -r; oz <= r && !lane; oz += 5) {
        const x = depot.x + ox, z = depot.z + oz, floor = query.floorHeightAt(x, z);
        for (const [dx, dz] of approach) {
          if (!Array.from({ length: 25 }, (_, i) => i - 10).every(d =>
            query.canStand(x + dx * d, z + dz * d, .65) &&
            Math.abs(query.floorHeightAt(x + dx * d, z + dz * d) - floor) < .3)) continue;
          lane = { at: [x, z], dx, dz };
          break;
        }
      }
  require(lane, "No clear lane near the objective");
  const { at: [x, z], dx, dz } = lane;
  const waves = ai.patrolWaves;
  const point = d => ({ x: x + dx * d, z: z + dz * d });
  const set = phase => run(() => {
    for (const enemy of ai.enemies) if (enemy.alive) ai.freeze(enemy, true);
    player.place(x, query.floorHeightAt(x, z), z);
    player.cancelPath();
    combat.vitals.health = 99999;
    reedline.turnCamera(Math.atan2(-dx, -dz) * 180 / Math.PI, 7);
    if (phase === "patrol") {
      const records = waves.config.members.slice(0, 4).map(({ role, profile, weapon }) => ({
        role, profile: { ...profile, ...(weapon && { weapon }) }, points: [[x + dx * 5, z + dz * 5], [x, z]], once: true,
      }));
      require(waves.send(records), "No available patrol slot");
    } else if (phase === "cannon") {
      const gunner = require(ai.enemies.find(enemy => enemy.alive && enemy.profile.rangeAttack?.blast?.damage === 50),
        "Missing TPS cannon");
      const goal = point(7);
      gunner.place(goal.x, query.floorHeightAt(goal.x, goal.z), goal.z);
      gunner.navigator?.stop();
      gunner.face(Math.atan2(-dx, -dz));
      gunner.thinkDelay = 0;
      ai.freeze(gunner, false);
    }
    raid.snapshot.fill();
  });
  const cast = (kind, d) => require(run(() => combat.supportCalls.cast(kind, point(d))) !== false, kind + " not cast");
  try {
    set("resupply");
    await advance(24);
    await sample("quiet", 20);

    // Stage both squads just outside visual engagement, heading towards the player.
    await sample("fight", 100, () => {
      set("patrol");
      run(() => {
        const patrol = waves.squads.at(-1);
        const target = { x, y: player.position.y + 1, z };
        waves.land(point(7), target, player);
        const arrivals = require(waves.arrivals.at(-1), "No reinforcement squad");
        for (const [row, actors] of [patrol.actors, arrivals.actors].entries()) {
          for (const [column, actor] of actors.entries()) {
            const d = 5 + row * 2, side = (column - (actors.length - 1) / 2) * 1.35;
            const at = query.findStandable(x + dx * d - dz * side, z + dz * d + dx * side, .43);
            actor.place(at.x, at.y, at.z);
            actor.noticeThreat(target, "shared", false);
            ai.freeze(actor, false);
          }
        }
        raid.snapshot.fill();
      });
    });
    has("fight", "tracer.begin");

    set("resupply");
    await advance(215);
    set("cannon");
    await advance(25);
    await sample("cannon", 75);
    has("cannon", "grenade.explode/50");

    set("resupply");
    const { x: gx, z: gz } = point(4);
    require(reedline.throwGrenadeAt(gx, gz), "Grenade was not thrown");
    await advance(142);
    await sample("grenade", 52);
    require(rows.grenade.some(row => Object.keys(row.events).some(key => key.startsWith("grenade.explode/"))),
      "Grenade did not explode during capture");

    await advance(165);
    const { shapeOverlaps } = await import("/js/engine/areas.js");
    const mortarAt = point(-6), scan = { shape: "round", ...mortarAt, radius: 14 };
    const target = require(ai.enemies.find(enemy => enemy.alive && enemy.profile.rangeAttack?.blast?.damage === 50), "No mortar target");
    for (const [i, enemy] of ai.enemies.entries()) {
      if (enemy === target || !enemy.alive || !shapeOverlaps(scan, enemy.position)) continue;
      const at = query.findStandable(x + dz * (35 + i), z - dx * (35 + i), .43);
      enemy.place(at.x, at.y, at.z);
    }
    const targetAt = point(7);
    target.place(targetAt.x, query.floorHeightAt(targetAt.x, targetAt.z), targetAt.z);
    await sample("mortar", 130, () => cast("carrotMortar", -6));
    has("mortar", "cover.place");
    has("mortar", "grenade.create/carrotShell");
    require(rows.mortar.some(row => Object.keys(row.events).some(key => key.startsWith("grenade.explode/"))),
      "Mortar shell did not explode during capture");

    set("resupply");
    run(() => combat.cover.disable(query.dynamic.find(record => record.deployLook && !record.disabled)));
    await advance(340);
    await sample("resupply", 120, () => cast("resupply", 6));
    has("resupply", "grenade.explode/2800");
    require(combat.supportCalls.view.deliveries.slots.some(slot => slot.group.visible && slot.packs.every(pack => pack.visible)),
      "Pod did not expose packs");
    for (let i = 0; pending.length && !gpuDisjoint && i < 30; i++) {
      await new Promise(resolve => requestAnimationFrame(resolve));
      gpuPoll();
    }
  } finally {
    for (const [id] of pending) gl.deleteQuery(id);
    for (const restore of restores.reverse()) restore();
  }
  if (gpuDisjoint) for (const scene of Object.values(rows)) for (const row of scene) delete row.gpu;
  return { gpu, gpuTimer: gpuDisjoint ? "disjoint" : ext ? "supported" : "unsupported", lightCounts,
    buffer: [canvas.width, canvas.height], camera: [render.size, render.yaw, render.elevation], lane,
    seed: Number(map.subtitle.split(" / ").at(-1)), rows };
}

function summarize(rows) {
  const result = {};
  for (const key of ["frame", "sim", "ai", "aiActors", "aiSeparation", "combat", "vision", "matrices",
    "submit", "gpu", "draws", "triangles", "gc"]) {
    const values = rows.map(row => row[key]).filter(value => Number.isFinite(value)).sort((a, b) => a - b);
    result[key] = values.length ? [values[Math.ceil(values.length * .95) - 1], values.at(-1)]
      .map(value => Number(value.toFixed(3))) : null;
  }
  for (const key of ["objects", "linkProgram", "compileShader", "getActiveUniform", "createBuffer", "createTexture"])
    result[key] = rows.reduce((total, row) => total + (row[key] || 0), 0);
  return result;
}

async function traceGC(game, replay) {
  const stamps = new Map(), pauses = [];
  let finish;
  const complete = new Promise(resolve => { finish = resolve; });
  game.on("Tracing.tracingComplete", finish);
  game.on("Tracing.dataCollected", ({ value }) => {
    for (const event of value) {
      const stamp = event.name === "TimeStamp" && /^reedline\/(\d+)$/.exec(event.args?.data?.message);
      if (stamp) stamps.set(Number(stamp[1]), event);
      else if (event.ph === "X" && (event.name === "MinorGC" || event.name === "MajorGC")) pauses.push(event);
    }
  });
  await game.send("Tracing.start", { traceConfig: { includedCategories: ["devtools.timeline"] } });
  let result;
  try { result = await replay(); }
  finally { await game.send("Tracing.end"); await complete; }
  for (const rows of Object.values(result.rows)) for (const row of rows) {
    const stamp = stamps.get(row.index);
    if (!stamp) continue;
    const elapsed = (row.frame ?? row.sim + row.submit) * 1000;
    row.gc = pauses.filter(gc => gc.pid === stamp.pid && gc.tid === stamp.tid)
      .reduce((ms, gc) => ms + Math.max(0, Math.min(gc.ts + gc.dur, stamp.ts + elapsed) - Math.max(gc.ts, stamp.ts)) / 1000, 0);
  }
  result.gcTrace = { matchedFrames: stamps.size };
  return result;
}

export async function measureFieldSpikes({ dist, out, trials }) {
  const game = await openGame({ dist, width: 1646, height: 1029 });
  const results = {};
  try {
    for (const trial of trials ? trials.split(",") : Object.keys(modes)) {
      const [width, height, deviceScaleFactor, greybox, bufferWidth, bufferHeight] = modes[trial];
      await game.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor,
        mobile: false, screenWidth: width, screenHeight: height });
      const graphics = { resolution: "native", autoQuality: false, simworker: false,
        antialias: true, shadowQuality: "medium", ambient: true, bloom: false, grass: 1,
        greybox, fpsCap: 240 };
      const { identifier } = await game.send("Page.addScriptToEvaluateOnNewDocument", { source:
        `localStorage.setItem("reedline-settings", JSON.stringify({ graphics: ${JSON.stringify(graphics)},
          general: { cameraShake: false } }));
        ` });
      await game.openDeck({ seed, flags: "manual-clock&ai-log" });
      await game.equipCalls(["carrotMortar"]);
      await game.deploy();
      const result = await traceGC(game, () => game.evaluate(`(${replay})()`));
      await game.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
      assert.equal(result.seed, seed);
      assert.deepEqual(result.buffer, [bufferWidth, bufferHeight]);
      assert.doesNotMatch(result.gpu, /SwiftShader|Basic Render|llvmpipe/i);
      assert.deepEqual(game.errors, []);
      const summary = Object.fromEntries(Object.entries(result.rows).map(([name, rows]) => [name, summarize(rows)]));
      results[trial] = { graphics, ...result, summary };
      if (out) writeFileSync(out, JSON.stringify(results, null, 2) + "\n");
      console.log(JSON.stringify({ trial, gpu: result.gpu, gpuTimer: result.gpuTimer, summary }));
    }
  } finally {
    await game.close();
  }
}
