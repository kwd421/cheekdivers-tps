// Headless in-game smoke test on the real GPU.
//   node tools/headless/smoke.mjs [--dist dist] [--seeds 3,79] [--seconds 6] [--out result.json] [--shots dir] [--bloom] [--alloc-baseline]
// Launches each TPS seed through the deck and records errors, scene size, enemy
// activity, HUD text, a pistol shot, a medkit use, a contact fight and (on
// maps that grant them) a grenade aim/throw. Two builds can be compared by
// diffing --out files.
// Allocation: the sampling heap profiler runs while each map plays; a map that
// allocates more than ALLOC_SLACK times its baseline (alloc-baseline.json,
// KB/s, this machine's: --alloc-baseline writes it) fails, with the functions
// that allocate the most. Steady garbage is GC pauses in play.
import fs from "node:fs";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fieldSeeds } from "./tps-controls.mjs";
import { openGame } from "./harness.mjs";

const arg = (name, fallback) => {
  const i = process.argv.indexOf("--" + name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const maps = fieldSeeds();
const seconds = Number(arg("seconds", 6));
const out = arg("out", null);
const ALLOC_SLACK = 1.5;
const baselinePath = fileURLToPath(new URL("alloc-baseline.json", import.meta.url));
const writeBaseline = process.argv.includes("--alloc-baseline");
const baseline = !writeBaseline && fs.existsSync(baselinePath) ? JSON.parse(fs.readFileSync(baselinePath, "utf8")) : {};
const allocKey = (map) => "shoulder-random:" + map + (process.argv.includes("--bloom") ? "+bloom" : "");
const game = await openGame({ dist: arg("dist", process.env.TPS_DIST || "dist") });
if (process.argv.includes("--bloom")) await game.send("Page.addScriptToEvaluateOnNewDocument", { source:
  `localStorage.setItem("reedline-settings", JSON.stringify({ graphics: { bloom: true } }));` });
const { evaluate, sleep, errors } = game;

const probe = (seconds) => `(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const frames = async (ms) => { let max = 0, n = 0, last = performance.now(); const t0 = last;
    while (performance.now() - t0 < ms) { await new Promise((r) => requestAnimationFrame(r));
      const now = performance.now(); max = Math.max(max, now - last); last = now; n++; }
    return { frames: n, worstMs: +max.toFixed(1) }; };
  for (let i = 0; i < 240 && !window.__reedlineRaid?.combat; i++) await wait(250);
  const t = window.__reedlineRaid;
  if (!t?.combat) return { loaded: false };
  await frames(1500);
  const c = t.combat, ai = t.ai, scene = c.view.render.scene;
  let meshes = 0, triangles = 0;
  scene.traverse((o) => { if (!o.isMesh) return; meshes++;
    const g = o.geometry; triangles += (g.index ? g.index.count : g.attributes.position?.count || 0) / 3 * (o.count || 1); });
  const clock0 = ai.enemies.map((e) => e.clock);
  const run = await frames(${seconds * 1000});
  const states = {};
  for (const e of ai.enemies) if (e.alive) states[e.state] = (states[e.state] || 0) + 1;
  const result = { loaded: true, meshes, triangles: Math.round(triangles), enemies: ai.enemies.length,
    enemiesThinking: ai.enemies.filter((e, i) => e.clock > clock0[i]).length, states, run,
    supplies: [...c.hudView.hud.querySelectorAll(".loadout-item .ui-count")].map(b => Number(b.textContent)),
    weaponButtons: [...c.hudView.hud.querySelectorAll("[data-weapon-slot]")].map((b) => b.getAttribute("aria-label")) };
  // Pistol: draw, fire once, check ammo, tracer and HUD.
  c.equipSlot("sidearm");
  await frames(600);
  const before = c.active?.instance.rounds;
  const fired = c.active?.runtime.fire();
  const tracers = c.tracers.effects.filter((e) => e.flight || e.line.visible).length;
  await frames(120);
  result.pistol = { kind: c.active?.instance.kind, before, fired, after: c.active?.instance.rounds,
    ammoHud: c.hudView.hud.querySelector("[data-weapon-slot=sidearm] .slot-ammo:not([hidden]) b")?.textContent, tracers };
  // Medkit: hurt, treat, wait for the treatment.
  c.vitals.health = c.vitals.maxHealth / 2;
  const treat = c.vitals.treat("marshmallowBite");
  await frames(3600);
  result.medkit = { started: treat !== false, health: Math.round(c.vitals.health),
    remaining: c.session.count("marshmallowBite"), vitalsHud: c.hudView.hud.querySelector(".loadout-care .ui-count")?.textContent };
  // Contact: stand near the closest enemy and let the fight play out.
  {
    const e = ai.enemies.filter((x) => x.alive).sort((a, b) =>
      a.root.position.distanceTo(c.player.root.position) - b.root.position.distanceTo(c.player.root.position))[0];
    const q = e.root.position, spot = t.query.findStandable(q.x + 4, q.z + 4, 0.43);
    c.player.place(spot.x, spot.y, spot.z);
    const hp0 = c.vitals.health;
    const seen = new Set();
    // Stop the live raid sample on death. Otherwise it can include rebuilding
    // the deck and compiling its shaders, then throw from a disposed raid.
    for (let i = 0; i < 16 && !c.vitals.dead; i++) {
      await frames(500);
      for (const x of ai.enemies) if (x.alive) seen.add(x.state);
    }
    result.contact = { states: [...seen].sort(), playerHurt: c.vitals.health < hp0 || c.vitals.dead, died: c.vitals.dead };
    if (c.vitals.dead) return result;
  }
  if (c.grenades && c.session.count("grenade")) {
    const g = c.grenades, kills0 = ai.enemies.filter((e) => !e.alive).length;
    const target = ai.enemies.filter((e) => e.alive).sort((a, b) =>
      a.root.position.distanceTo(c.player.root.position) - b.root.position.distanceTo(c.player.root.position))[0];
    const count0 = c.session.count("grenade");
    g.hold();
    const thrown = g.throw();
    g.cancel();
    const flight = await frames(3200);
    const p = target.root.position.clone(); p.x += 1.2; p.y += 0.3;
    g.explode(p);
    const blast = await frames(800);
    result.grenade = { thrown, count: [count0, c.session.count("grenade")], flightWorstMs: flight.worstMs,
      blastWorstMs: blast.worstMs, kills: ai.enemies.filter((e) => !e.alive).length - kills0, blastsLeft: g.view.blasts.length };
  }
  return result;
})()`;

// Grenade aim: take one out, aim with the right button held (the pointer
// 8 m ahead), check the arc/radius preview, screenshot it, then left-click
// to throw.
const frameTimer = `const frames = async (ms) => { let max = 0, last = performance.now(); const t0 = last;
    while (performance.now() - t0 < ms) { await new Promise((r) => requestAnimationFrame(r));
      const now = performance.now(); max = Math.max(max, now - last); last = now; }
    return +max.toFixed(1); };`;
const aimHold = `(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  ${frameTimer}
  // From play on: the loading screen's shader warm-up is not a grenade's.
  for (let i = 0; i < 240 && !(window.__reedlineRaid?.combat?.grenades?.ready && window.__reedlineRaid.preparing === false); i++) await wait(250);
  const c = window.__reedlineRaid?.combat;
  // Not ready (a preparation that stopped) is no grenade test; nor is the
  // simulation worker's mirror (no hold(): main-thread raids only).
  if (window.__reedlineRaid?.preparing !== false || !c?.grenades?.ready || !c.grenades.hold || !c.session.count("grenade")) return null;
  await wait(1200);
  const p = c.player.root.position, yaw = c.player.root.rotation.y;
  const target = p.clone(); target.x += Math.sin(yaw) * 8; target.z += Math.cos(yaw) * 8;
  const s = target.clone().project(c.view.render.camera);
  // The browser's input (the frame's command is captured from it each frame).
  const input = c.browserInput ?? c.input;
  Object.assign(input.pointer, { x: (s.x * 0.5 + 0.5) * innerWidth, y: (-s.y * 0.5 + 0.5) * innerHeight, inside: true });
  input.active = true;
  c.grenades.hold();
  input.buttons.add(2);
  const holdWorstMs = await frames(500);
  const g = c.grenades, aim = c.aim.sampleTarget(false);
  return { aiming: g.aiming, previewVisible: g.view.preview.visible, dots: g.view.dots.length,
    discToAim: +Math.hypot(g.view.disc.position.x - aim.x, g.view.disc.position.z - aim.z).toFixed(2),
    apexAboveHand: +(Math.max(...g.view.dots.map((d) => d.position.y)) - (p.y + 1.45)).toFixed(2),
    count: c.session.count("grenade"), live: g.live.length, holdWorstMs };
})()`;
const aimRelease = `(async () => {
  ${frameTimer}
  const c = window.__reedlineRaid.combat, g = c.grenades;
  const input = c.browserInput ?? c.input;
  // A left click with the right button still held: the aimed throw (with
  // it let go first, the same click is a quick throw).
  input.clicks.push({ button: 0, x: input.pointer.x, y: input.pointer.y });
  const throwWorstMs = await frames(300);
  input.buttons.delete(2);
  const result = { aiming: g.aiming, previewVisible: g.view.preview.visible, count: c.session.count("grenade"), live: g.live.length, throwWorstMs };
  const thrownAt = performance.now() - 300;
  let explodedAfter = null;
  const watch = (async () => { while (performance.now() - thrownAt < 3300) {
    await new Promise((r) => requestAnimationFrame(r));
    if (explodedAfter === null && !g.live.length) explodedAfter = +((performance.now() - thrownAt) / 1000).toFixed(2); } })();
  result.fuseWorstMs = await frames(3000);
  await watch;
  result.explodedAfterS = explodedAfter;
  return result;
})()`;
const shots = arg("shots", null);

// JS allocation while the map plays (the probe: idle, a shot, a medkit, a
// fight, a grenade), from the sampling heap profiler: KB a second in all and
// the functions that allocate the most themselves (game code first).
function allocation(profile, secs) {
  const self = new Map();
  // A built-in (replace, join: no script) is named with its caller.
  const name = (f) => `${f.functionName || "(anonymous)"}${f.url ? ":" + (f.lineNumber + 1) : ""}`;
  const walk = (node, caller) => {
    const f = node.callFrame;
    if (node.selfSize) {
      const key = f.url ? name(f) : `${name(f)} < ${caller}`;
      self.set(key, (self.get(key) || 0) + node.selfSize);
    }
    for (const child of node.children) walk(child, f.url ? name(f) : caller);
  };
  walk(profile.head, "");
  const kbs = (bytes) => Math.round(bytes / 1024 / secs);
  const total = [...self.values()].reduce((a, b) => a + b, 0);
  return { kbPerSec: kbs(total), top: [...self].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([site, bytes]) => `${kbs(bytes)} KB/s ${site}`) };
}

const results = {};
for (const map of maps) {
  await game.openDeck({ seed: map, flags: "mainthread&ai-log" });
  await game.deploy();
  let result;
  try {
    const hold = await evaluate(aimHold);
    let aim = null;
    if (hold) {
      if (shots) {
        await game.screenshot(path.join(shots, `${map}-grenade-aim.png`));
      }
      aim = { hold, release: await evaluate(aimRelease) };
      await sleep(500);
    }
    // Measured from a loaded raid's live frames: the raid object exists while
    // its preparation still compiles and builds (reedline.ready: the shield gone).
    await evaluate(`(async () => {
      for (let i = 0; i < 240 && !window.__reedlineRaid?.combat; i++) await new Promise((r) => setTimeout(r, 250));
      if (globalThis.reedline?.ready) await reedline.ready(120000);
      const t0 = performance.now();
      while (performance.now() - t0 < 1500) await new Promise((r) => requestAnimationFrame(r));
    })()`);
    await game.send("HeapProfiler.enable");
    await game.send("HeapProfiler.startSampling", { samplingInterval: 16384,
      includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
    const started = Date.now();
    result = await evaluate(probe(seconds));
    result.alloc = allocation((await game.send("HeapProfiler.stopSampling")).profile, (Date.now() - started) / 1000);
    assert.ok(aim?.hold.aiming && aim.hold.previewVisible && aim.hold.dots > 0, "TPS grenade preview");
    assert.equal(aim.release.count, aim.hold.count - 1, "one grenade thrown");
    assert.ok(aim.release.live > 0 && aim.release.explodedAfterS > 0, "thrown grenade exploded");
    assert.equal(result.pistol.after, result.pistol.before - 1, "pistol fired");
    assert.equal(Number(result.pistol.ammoHud), result.pistol.after, "sidearm ammo on HUD");
    assert.ok(result.medkit.started && result.medkit.health === 100, "TPS healing completed");
    assert.equal(Number(result.medkit.vitalsHud), result.medkit.remaining, "treatment count on HUD");
    result.aim = aim;
  }
  catch (error) { result = { loaded: false, probeError: String(error).slice(0, 300) }; }
  result.errors = [...errors];
  const budget = baseline[allocKey(map)];
  if (budget && result.alloc && result.alloc.kbPerSec > budget * ALLOC_SLACK)
    result.allocOver = `${result.alloc.kbPerSec} KB/s > ${ALLOC_SLACK} x baseline ${budget} KB/s`;
  results[map] = result;
  const ok = result.loaded && !result.errors.length && !result.allocOver;
  console.log(`${ok ? "ok  " : "FAIL"} ${map}`, JSON.stringify(result));
}
if (out) fs.writeFileSync(out, JSON.stringify(results, null, 1));
if (writeBaseline) {
  const kept = fs.existsSync(baselinePath) ? JSON.parse(fs.readFileSync(baselinePath, "utf8")) : {};
  for (const [map, r] of Object.entries(results)) if (r.alloc) kept[allocKey(map)] = r.alloc.kbPerSec;
  fs.writeFileSync(baselinePath, JSON.stringify(kept, null, 1) + "\n");
}
await game.close();
const failed = Object.values(results).some((r) => !r.loaded || r.errors.length || r.allocOver);
process.exit(failed ? 1 : 0);
