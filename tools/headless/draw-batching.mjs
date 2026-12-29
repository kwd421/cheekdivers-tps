import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openGame } from "./harness.mjs";

const graphics = { resolution: "native", antialias: false, shadowQuality: "medium",
  autoQuality: false, ambient: true, bloom: false, grass: 0.5, fpsCap: 240, simworker: false };
const light = process.argv.includes("--light");
const width = light ? 960 : 1872, height = light ? 540 : 945;
const seed = 3;
// Native 3744×1890, medium shadows, seed 3, Apple M5. Two TPS runs on
// 2026-12-29 peaked at [481,235,413,431] and [480,235,413,431] with
// 4 patrol actors, 6 reinforcements and 3 drones. Allow 3% headroom,
// rounded up. Each run created zero Object3Ds after warmup.
const budgets = { "field-start": 496, "field-site": 243, fight: 426, blast: 444 };

async function measure(shots) {
  const raid = window.__reedlineRaid, { render, map, ai, query } = raid;
  const { renderer } = render, canvas = renderer.domElement, gl = renderer.getContext();
  const gpu = gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info").UNMASKED_RENDERER_WEBGL);
  const req = (value, detail) => { if (!value) throw new Error(detail); return value; };
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  const now = () => performance.now();
  const serial = () => new raid.player.root.constructor().id;
  const labels = new Map(), objects = new Map(), samples = {};
  // Cosmetics share Math.random. Reset after the variable title/load draw
  // count so that screenshots replay the same spins and particles.
  let random = 0x6754ef31;
  Math.random = () => {
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
    return random / 4294967296;
  };
  const label = texture => {
    if (!labels.has(texture)) {
      const image = texture.image, file = image?.currentSrc || image?.src;
      const named = texture.name || (file && !file.startsWith("data:") ? file.split("/").at(-1) : "");
      labels.set(texture, `${named || texture.constructor.name}[${image?.width ?? "?"}×${image?.height ?? "?"}]#${labels.size + 1}`);
    }
    return labels.get(texture);
  };
  const ownerOf = object => {
    let named = "", ancestry = object;
    while (ancestry && ancestry !== render.scene) {
      const d = ancestry.userData;
      if (!named) named = ancestry.name;
      if (d.grass) return "grass";
      if (d.foliage || d.trunkCut) return "trees";
      if (d.groundPaint) return "ground paint";
      if (d.visionTerrain) return "terrain";
      if (d.modelPropId) return `model prop/${d.modelPropId}`;
      if (render.actorRoots.has(ancestry)) return `actor/${object.isSprite ? "label" : (named || object.type)}`;
      if (ancestry === map.root) return `scenery/${named || object.type}`;
      ancestry = ancestry.parent;
    }
    return named || object.type;
  };
  function trace(mapRows) {
    const draw = renderer.renderBufferDirect, shadow = renderer.shadowMap.render;
    let inShadow = false, counted = 0;
    renderer.shadowMap.render = function (...args) {
      inShadow = true;
      try { return shadow.apply(this, args); } finally { inShadow = false; }
    };
    renderer.renderBufferDirect = function (...args) {
      const [camera, , , material, object] = args, info = renderer.info.render;
      const before = info.calls;
      const value = draw.apply(this, args), calls = info.calls - before;
      if (!calls) return value;
      const target = renderer.getRenderTarget(), projection = render.groundProjection;
      const pass = inShadow ? "shadow" : target === projection.view ? "decal receiver depth"
        : target === projection.art ? "projected decals" : target === projection.lightArt ? "decal light"
        : target === projection.glowArt ? "decal bloom" : camera === render.camera && (!target || target === render.frames?.target) ? "camera" : "aux";
      if (!objects.has(object)) objects.set(object, ownerOf(object));
      const textures = Object.entries(material)
        .filter(([, v]) => v?.isTexture).map(([slot, v]) => `${slot}=${label(v)}`);
      for (const [slot, uniform] of Object.entries(material.uniforms ?? {})) {
        if (uniform.value?.isTexture) textures.push(`${slot}=${label(uniform.value)}`);
      }
      const shader = material.type === "ShaderMaterial" && material.vertexShader.includes("shellGap")
        ? " / Holtzman shell" : "";
      const key = JSON.stringify([pass, objects.get(object), (material.name || material.type) + shader, textures.join(", ")]);
      mapRows.set(key, (mapRows.get(key) || 0) + calls);
      counted += calls;
      return value;
    };
    return () => {
      renderer.renderBufferDirect = draw;
      renderer.shadowMap.render = shadow;
      return counted;
    };
  }
  function tracedDraw() {
    const rows = new Map(), restore = trace(rows);
    let counted;
    try { render.render(raid.player.root.position); } finally { counted = restore(); }
    const total = renderer.info.render.calls;
    if (total > counted) rows.set(JSON.stringify(["aux", "unattributed", "", ""]), total - counted);
    const result = { total, rows: [...rows].map(([key, calls]) => [...JSON.parse(key), calls]).sort((a, b) => b[4] - a[4]) };
    if (shots) {
      const capture = document.createElement("canvas");
      capture.width = 1248;
      capture.height = 630;
      capture.getContext("2d").drawImage(canvas, 0, 0, capture.width, capture.height);
      result.shot = capture.toDataURL().split(",", 2)[1];
    }
    return result;
  }
  async function windowOf(name, frames, advance, before = serial()) {
    const times = [], renderTimes = [], calls = [];
    const original = render.render, player = raid.player;
    let previous, peak = 0, peakState;
    render.render = function (...args) {
      const at = now();
      const value = original.apply(this, args);
      if (previous !== undefined) times.push(at - previous);
      previous = at;
      renderTimes.push(now() - at);
      const count = renderer.info.render.calls;
      calls.push(count);
      if (count > peak) {
        peak = count;
        peakState = { frame: calls.length, liveGrenades: raid.combat.grenades.live.length };
      }
      return value;
    };
    try {
      if (advance) {
        reedline.clock.drawEach(true);
        await reedline.step(frames);
      } else {
        // Keep grabbing the actual frame-loop draw with a fixed simulation state.
        for (let i = 0; i < frames; i++) await frame();
      }
    } finally { render.render = original; }
    const created = serial() - before - 1;
    const quantile = (values, ratio) => values.toSorted((a, b) => a - b)[Math.ceil(values.length * ratio) - 1];
    req(calls.length >= frames - 1 && times.length, `Too few rendered frames in ${name}`);
    samples[name] = { frames: calls.length, medianCalls: quantile(calls, .5), peakCalls: peak,
      frameMs: quantile(times, .5), p95FrameMs: quantile(times, .95), renderCpuMs: quantile(renderTimes, .5),
      created, peakState, traced: tracedDraw(),
      at: [player.position.x, player.position.z], alive: ai.enemies.filter(e => e.alive).length };
  }
  async function fight() {
    const waves = ai.patrolWaves;
    let lane;
    const directions = [[1, 0], [0, 1], [-1, 0], [0, -1]];
    for (let x = -55; x <= 55 && !lane; x += 5)
      for (let z = -55; z <= 55 && !lane; z += 5)
        for (const [dx, dz] of directions) {
          const floor = query.floorHeightAt(x, z);
          if (Array.from({ length: 13 }, (_, i) => i - 2).every(d =>
            query.canStand(x + dx * d, z + dz * d, .65) &&
            Math.abs(query.floorHeightAt(x + dx * d, z + dz * d) - floor) < .3)) {
            lane = { at: [x, z], dx, dz };
            break;
          }
        }
    req(lane, "No clear combat lane");
    const before = serial();
    const { at: [x, z], dx, dz } = lane;
    raid.context.run(() => {
      const player = raid.player;
      player.place(x, query.floorHeightAt(x, z), z);
      player.cancelPath();
      for (const enemy of ai.enemies) ai.freeze(enemy, true);
      // Pin four patrol slots and three drone slots from this field's roster.
      // Path selection is covered separately. Keep the same actors in the
      // camera even when the map's normal spawn distance changes.
      const squad = (pool, count, range) => {
        const records = pool.config.members.slice(0, count).map(({ role, weapon, profile }) => ({
          role, profile: { ...profile, ...(weapon && { weapon }) }, once: true,
          points: [[x + dx * range, z + dz * range], [x, z]],
        }));
        req(pool.send(records), "No room for draw fixture");
        return pool.squads.at(-1);
      };
      const patrol = squad(waves, 4, 4);
      const target = { x, y: player.position.y + 1, z };
      waves.land({ x: x + dx * 6, z: z + dz * 6 }, target, player);
      const reinforcement = req(waves.arrivals.at(-1), "No reinforcement squad");
      const drones = squad(waves.opposite, 3, 8);
      samples.fightSetup = { patrol: patrol.actors.length,
        reinforcements: reinforcement.actors.length, drones: drones.actors.length };
      const groups = [patrol.actors, reinforcement.actors, drones.actors];
      groups.forEach((actors, row) => actors.forEach((actor, column) => {
        const distance = 4 + row * 2, across = (column - (actors.length - 1) / 2) * 1.25;
        const p = query.findStandable(x + dx * distance - dz * across, z + dz * distance + dx * across, .43);
        actor.place(p.x, p.y, p.z);
        actor.noticeThreat(target, "shared", false);
        ai.freeze(actor, false);
      }));
      player.face(Math.atan2(dx, dz));
      raid.snapshot.fill();
    });
    await reedline.step(3);
    reedline.turnCamera(Math.atan2(-dx, -dz) * 180 / Math.PI, 7);
    await reedline.step(2);
    req(reedline.throwGrenadeAt(x + dx * 4, z + dz * 4), "Player grenade did not launch");
    req(raid.combat.grenades.live.length > 0, "Grenade simulation missing");
    await windowOf("fight", 36, true, before);
    const beforeBlast = serial();
    reedline.explodeAt(x + dx * 4, z + dz * 4);
    await windowOf("blast", 24, true, beforeBlast);
  }
  reedline.player.setHealth(99999);
  const beforeStart = serial();
  await reedline.step(12);
  await windowOf("field-start", 36, false, beforeStart);
  const site = req(map.landmarks.find(place => place.kind === "objective"), "Missing field site");
  const beforeSite = serial();
  reedline.player.teleport(site.x, site.z);
  await reedline.step(24);
  await windowOf("field-site", 36, false, beforeSite);
  await fight();
  return { gpu, buffer: [canvas.width, canvas.height], multiDraw: !!gl.getExtension("WEBGL_multi_draw"),
    seed: Number(map.subtitle.split(" / ").at(-1)), samples };
}

const option = (key, fallback) => process.argv.includes(key) ? process.argv[process.argv.indexOf(key) + 1] : fallback;
const out = option("--out"), shots = option("--shots");
const guard = process.argv.includes("--guard");
if (guard && light) throw new Error("Run --guard at the pinned render size");
const result = { graphics, budgets, maps: {} };
const regressions = [];
const game = await openGame({ width, height, dist: option("--dist") });
try {
  await game.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: light ? 1 : 2,
    mobile: false, screenWidth: width, screenHeight: height });
  await game.setGraphics(graphics);
  await game.openDeck({ seed, flags: "manual-clock&ai-log" });
  const { id: map } = await game.deploy();
  const data = await game.evaluate(`(${measure})(${Boolean(shots)})`);
  assert.equal(data.seed, seed);
  // A drop is whole pool groups until three (patrol-squads.js nextDrop): three or more.
  const { reinforcements, ...squads } = data.samples.fightSetup;
  assert.deepEqual(squads, { patrol: 4, drones: 3 });
  assert.ok(reinforcements >= 3);
  assert.ok(data.samples.fight.peakState.liveGrenades > 0);
  assert.deepEqual(data.buffer, light ? [width, height] : [3744, 1890]);
  assert.doesNotMatch(data.gpu, /SwiftShader|Basic Render|llvmpipe/i);
  assert.deepEqual(game.errors, []);
  result.maps[map] = data;
  if (shots) fs.mkdirSync(shots, { recursive: true });
  for (const [scene, value] of Object.entries(data.samples)) if (value.frames) {
    if (shots) {
      fs.writeFileSync(path.join(shots, scene + ".png"), Buffer.from(value.traced.shot, "base64"));
      delete value.traced.shot;
    }
    console.log(`${scene}: draws ${value.medianCalls}/${value.peakCalls}, frame ${value.frameMs.toFixed(1)} ms, created ${value.created}`);
    if (guard) {
      const budget = budgets[scene];
      if (value.peakCalls > budget) regressions.push(`${scene} drew ${value.peakCalls} times (budget ${budget})`);
      if (value.created !== 0) regressions.push(`${scene} allocated ${value.created} runtime Object3D instances (budget 0)`);
    }
  }
  assert.deepEqual(regressions, []);
  if (guard) console.log("draw-call and Object3D budgets passed in the selected views");
} finally {
  if (out) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(result, null, 2) + "\n");
  }
  await game.close();
}
