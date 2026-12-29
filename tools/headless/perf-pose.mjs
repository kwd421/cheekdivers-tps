// Where "뷰: actor.pose" goes, from the in-game frame profiler: 30 enemies
// put in a ring 5.5-8.5 m round the player and kept on her (the Godot
// gunfire_test layout, as 2026-11-26 ring30), the player firing, strafing,
// reloading, rolling and swapping, real time (no manual clock),
// vsync off, 1920x1200 at DPR 1, shipped default settings. Prints the mean
// ms per frame of the event in total and of each part
// (view/actors/pose-sections.js), with the frame wall median/p95.
//   node build.mjs --dev-api
//   node tools/headless/perf-pose.mjs [--dist dist] [--seed 3] [--seconds 15] [--runs 2] [--worker]
// --worker: the simulation in its worker (?simworker; the enemies moved
// through the dev worker handles, the pose parts as the view replays them).
// After the run it also counts the scene's matrices (matrix and matrixWorld
// of every node, the camera's four) whose elements V8 holds as generic
// ("object") or holey arrays, not doubles or typed arrays: three's optimised
// matrix code then allocates on every multiply (2026-11-29: number arrays
// made generic by the view-event copy, the worker wire and the frame's
// matrices turned up to about 70% of them generic, 2-3 MB/s in
// multiplyMatrices). Any such matrix fails the run (exit code 1).
// A report tool (not in check.mjs).
import { openGame } from "./harness.mjs";

const argv = process.argv.slice(2);
const arg = (name, fallback) => { const i = argv.indexOf("--" + name); return i < 0 ? fallback : argv[i + 1]; };
const dist = arg("dist", process.env.TPS_DIST || "dist"), seed = Number(arg("seed", 3)), seconds = Number(arg("seconds", 15)), runs = Number(arg("runs", 2));
const worker = argv.includes("--worker");
const width = 1920, height = 1200, SQUAD = 30, POSE = "뷰: actor.pose";
// Page code with V8 natives (the browser runs with --allow-natives-syntax; Node cannot parse it here).
const KINDS_SCAN = `(() => {
  const raid = window.__reedlineRaid, out = { double: 0, typed: 0, object: 0, holey: 0, where: [] };
  const find = (o, test) => { if (!o) return null; if (test(o)) return o; for (const k of Object.keys(o)) { try { if (o[k] && typeof o[k] === "object" && test(o[k])) return o[k]; } catch {} } return null; };
  const scene = find(raid.render, (v) => v.isScene), camera = find(raid.render, (v) => v.isCamera);
  const count = (e, what) => {
    const kind = ArrayBuffer.isView(e) ? "typed" : %HasObjectElements(e) ? "object" : %HasHoleyElements(e) ? "holey" : "double";
    out[kind]++; if ((kind === "object" || kind === "holey") && out.where.length < 5) out.where.push(what + " " + kind);
  };
  scene.traverse((o) => { count(o.matrix.elements, o.name || o.type); count(o.matrixWorld.elements, o.name || o.type); });
  for (const m of [camera.matrixWorld, camera.matrixWorldInverse, camera.projectionMatrix, camera.projectionMatrixInverse]) count(m.elements, "camera");
  return out;
})()`;

async function drive(SQUAD, seconds, worker) {
  const raid = window.__reedlineRaid, prof = window.__reedlineProfiler, wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const r = window.reedline, timers = [];
  let squad = [], fighting = () => 0, tick = 0;
  if (!worker) {
    const { ai, query, player } = raid;
    timers.push(setInterval(() => { try { raid.combat.vitals.health = 99999; } catch { /* between frames */ } }, 50));
    const p0 = { ...player.position }, target = () => ({ x: player.position.x, y: player.position.y + 1, z: player.position.z });
    squad = ai.enemies.filter((e) => e.alive && !e.profile.inert)
      .sort((a, b) => Math.hypot(a.position.x - p0.x, a.position.z - p0.z) - Math.hypot(b.position.x - p0.x, b.position.z - p0.z)).slice(0, SQUAD);
    raid.context.run(() => squad.forEach((e, k) => {
      const angle = 2 * Math.PI * k / SQUAD, d = 5.5 + 3 * ((k % 3) / 2);
      const at = query.findStandable(p0.x + Math.sin(angle) * d, p0.z + Math.cos(angle) * d, 0.43);
      e.place(at.x, at.y, at.z); e.navigator?.stop(); e.noticeThreat(target(), "shared", false);
    }));
    timers.push(setInterval(() => raid.context.run(() => squad.forEach((e) => e.alive && e.noticeThreat(target(), "shared", false))), 1000));
    fighting = () => squad.filter((e) => e.alive && e.state === "combat").length;
    // The player in the fight (the same timeline every run): firing, strafing,
    // reloading, rolling, swapping guns (shots' holds cross the view events).
    timers.push(setInterval(() => {
      tick++;
      const e = squad[tick % squad.length]; if (e) r.aimAt(e.position.x, e.position.y + 1, e.position.z);
      if (tick % 2 === 0) r.fire();
      if (tick % 15 === 0) { r.release("KeyA"); r.hold("KeyD"); }
      if (tick % 15 === 7) { r.release("KeyD"); r.hold("KeyA"); }
      if (tick % 20 === 11) r.press("KeyR");
      if (tick % 17 === 5) r.press("Space");
      if (tick % 25 === 3) r.equip(tick % 50 === 3 ? 2 : 1);
    }, 200));
  } else {
    // The worker's state and input (dev handles): the same ring and timeline.
    const w = r.worker, p0 = w.state().player;
    squad = w.state().enemies.filter((e) => e.alive).sort((a, b) => Math.hypot(a.x - p0.x, a.z - p0.z) - Math.hypot(b.x - p0.x, b.z - p0.z)).slice(0, SQUAD);
    squad.forEach((e, k) => { const angle = 2 * Math.PI * k / SQUAD, d = 5.5 + 3 * ((k % 3) / 2); r.enemy.teleport(e.id, p0.x + Math.sin(angle) * d, p0.z + Math.cos(angle) * d); });
    timers.push(setInterval(() => { try { r.player.setHealth(99999); } catch { /* between frames */ } }, 100));
    fighting = () => w.state().enemies.filter((e) => e.alive).length;
    let tap = [];
    const press = (k) => { w.hold(k); tap.push(k); };
    timers.push(setInterval(() => {
      tick++;
      for (const k of tap) w.release(k);
      tap = [];
      const alive = w.state().enemies.filter((x) => x.alive), e = alive[tick % Math.max(1, alive.length)]; if (e) w.aimAt(e.x, e.y + 1, e.z);
      if (tick % 2 === 0) w.fire();
      if (tick % 15 === 0) { w.release("KeyA"); w.hold("KeyD"); }
      if (tick % 15 === 7) { w.release("KeyD"); w.hold("KeyA"); }
      if (tick % 20 === 11) press("KeyR");
      if (tick % 17 === 5) press("Space");
      if (tick % 25 === 3) press(tick % 50 === 3 ? "Digit2" : "Digit1");
    }, 200));
  }
  await wait(5000);
  prof.capacity = 20000;
  prof.setEnabled(true);
  prof.clear();
  await wait(seconds * 1000);
  const frames = prof.frames.filter((f) => f.wall !== null).map((f) => ({ wall: f.wall, cpu: f.cpu, cpuMs: f.cpuMs }));
  prof.setEnabled(false);
  for (const t of timers) clearInterval(t);
  (worker ? r.worker : r).release("KeyA"); (worker ? r.worker : r).release("KeyD");
  return { frames, fighting: fighting(), squad: squad.length };
}

const quantile = (list, q) => { const v = [...list].sort((a, b) => a - b); return v[Math.min(v.length - 1, Math.floor(v.length * q))] ?? 0; };
for (let run = 1; run <= runs; run++) {
  const game = await openGame({ dist, width, height, args: ["--disable-gpu-vsync", "--disable-frame-rate-limit", "--js-flags=--allow-natives-syntax"] });
  try {
    await game.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false, screenWidth: width, screenHeight: height });
    await game.openDeck({ seed: seed, flags: worker ? "simworker" : "mainthread" });
    await game.deploy();
    await game.sleep(1500);
    const result = await game.evaluate(`(${drive})(${SQUAD}, ${seconds}, ${worker})`);
    const n = result.frames.length, sums = new Map();
    for (const f of result.frames) for (const [label, ms] of Object.entries(f.cpu)) if (label.startsWith(POSE)) sums.set(label, (sums.get(label) || 0) + ms);
    const total = [...sums.values()].reduce((a, b) => a + b, 0);
    console.log(`run ${run} (TPS seed ${seed}${worker ? ", worker" : ""}, ${result.squad} placed, ${result.fighting} ${worker ? "alive" : "in combat"} at the end): ${n} frames, wall median ${quantile(result.frames.map((f) => f.wall), 0.5).toFixed(2)} p95 ${quantile(result.frames.map((f) => f.wall), 0.95).toFixed(2)} ms, CPU median ${quantile(result.frames.map((f) => f.cpuMs), 0.5).toFixed(2)} ms`);
    console.log(`  ${POSE} in total (event + parts): ${(total / n).toFixed(3)} ms/frame`);
    for (const [label, ms] of [...sums].sort((a, b) => b[1] - a[1]))
      console.log(`    ${(ms / n).toFixed(3).padStart(7)}  ${(100 * ms / total).toFixed(1).padStart(5)}%  ${label === POSE ? POSE + " (own: event copy, rate, view.pose)" : label}`);
    const kinds = await game.evaluate(KINDS_SCAN);
    console.log(`  scene matrices after ${5 + seconds} s of combat: ${kinds.double} double, ${kinds.typed} typed, ${kinds.object} object, ${kinds.holey} holey${kinds.where.length ? " (" + kinds.where.join(", ") + ")" : ""}`);
    if (kinds.object || kinds.holey) { console.error("  FAIL: matrices left V8's double arrays (generic or holey elements)"); process.exitCode = 1; }
    if (game.errors.length) console.error(game.errors.slice(0, 5).join("\n"));
  } finally { await game.close(); }
}
