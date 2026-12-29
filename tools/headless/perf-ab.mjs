// Two builds' frame cost side by side, for small differences on a busy PC.
//   node build.mjs --dev-api            (each build, copied to its own folder)
//   node tools/headless/perf-ab.mjs <distA> <distB> [--seed 1] [--rounds 30] [--fire] [--out r.json]
// Both builds stay open, each with the same raid, seed and held clock, and take
// turns drawing short bursts (A B, B A, ...), so the machine's other load falls
// on both alike. The number to read is the paired difference B-A: the median
// over rounds of (B's burst - A's burst beside it), with its quartiles. If the
// quartiles straddle 0, the builds do not differ measurably. If they do not,
// run it again with the folders swapped: a real difference changes sign, and
// under ~20 rounds a chance one of 1 ms was seen. Compare a build with itself
// to see the noise.
// Scenes: no enemies, then 30 in view at several distances (third person) or at
// the play zoom, each with SMAA, and bloom on and SMAA off once; --fire: three
// ground fires, bloom and SMAA on and off.
import fs from "node:fs";
import { openGame } from "./harness.mjs";

const args = process.argv.slice(2), option = (name, fallback) => {
  const i = args.indexOf("--" + name);
  return i >= 0 ? args[i + 1] : fallback;
};
const [distA, distB] = args, seed = Number(option("seed", 1)), rounds = Number(option("rounds", 30));
const fire = args.includes("--fire"), out = option("out", null);
if (!distA || !distB || distA.startsWith("--") || distB.startsWith("--") || !(rounds > 0)) {
  console.error("usage: node tools/headless/perf-ab.mjs <distA> <distB> [--seed 1] [--rounds 30] [--fire] [--out r.json]");
  process.exit(1);
}
const ENEMIES = 30, BURST = 14, SETTLE = 2; // frames a burst, its first ones dropped

// In the page: window.__ab.scene sets a scene up, .burst(n) draws n frames and
// returns [CPU submit ms, ms until the GPU finished] for each.
function install(enemies) {
  const t = window.__reedlineRaid, { query, ai, player, render } = t, gl = render.renderer.getContext();
  const pixel = new Uint8Array(4), p = player.position, options = { bloom: false, smaa: true };
  const list = ai.enemies.filter(e => e.alive).slice(0, enemies);
  for (const e of ai.enemies) ai.freeze(e, true);
  render.bloomEnabled = () => options.bloom;
  render.postAntialias = () => options.smaa;
  let posed = false;
  window.__ab = {
    thirdPerson: Boolean(t.thirdPerson), enemies: list.length,
    async scene({ distance, bloom, smaa, fire }) {
      Object.assign(options, { bloom, smaa });
      for (const e of ai.enemies) reedline.enemy.park(e.id);
      if (t.thirdPerson) { t.aimFollowCamera.yaw = Math.PI; t.aimFollowCamera.pitch = 0.14; }
      if (distance) list.forEach((e, i) => {
        const x = p.x + (i - list.length / 2) * (t.thirdPerson ? distance * 0.03 : 0.5);
        const z = t.thirdPerson ? p.z + distance : p.z - 4 + (i % 5) * 2;
        e.place(x, query.floorHeightAt(x, z), z);
      });
      if (fire) for (const k of [-3, 0, 3])
        t.context.run(() => t.combat.grenades.fire.ignite({ x: p.x + k, y: p.y, z: p.z + (t.thirdPerson ? 7 : 2) }));
      if (distance || fire || !posed) await reedline.step(45);
      posed = true;
      for (const e of list) e.root.visible = Boolean(distance);
      this.burst(10);
      const { triangles, calls } = render.renderer.info.render;
      return { triangles, calls };
    },
    burst(frames) {
      const submit = [], finished = [];
      for (let i = 0; i < frames; i++) {
        const start = performance.now();
        render.render(p);
        submit.push(performance.now() - start);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); // waits for the GPU
        finished.push(performance.now() - start);
      }
      return [submit, finished];
    },
  };
  return { thirdPerson: window.__ab.thirdPerson, enemies: list.length };
}

const at = (values, share) => values.slice().sort((a, b) => a - b)[Math.floor(values.length * share)];
const round = (n) => Math.round(n * 100) / 100;
const games = [], results = [];
try {
  let info;
  for (const dist of [distA, distB]) {
    const game = games.length ? await games[0].openPeer(undefined, dist) : await openGame({ dist, width: 1920, height: 1200 });
    games.push(game);
    await game.openDeck({ seed: seed, flags: "mainthread" });
    await game.deploy();
    await game.sleep(5000);
    await game.evaluate("reedline.clock.manual(true)");
    info = await game.evaluate(`(${install})(${ENEMIES})`);
  }
  const look = (distance, bloom = false, smaa = true) => ({ distance, bloom, smaa, fire });
  const scenes = fire ? [look(0, true), look(0), look(0, true, false), look(0, false, false)]
    : info.thirdPerson ? [look(0), look(10), look(25), look(45), look(25, true), look(25, false, false)]
    : [look(0), look(1), look(1, true), look(1, false, false)];
  for (const [index, scene] of scenes.entries()) {
    // The fires lit for the first scene burn on (held clock).
    const drawn = [];
    for (const game of games) drawn.push(await game.evaluate(`__ab.scene(${JSON.stringify({ ...scene, fire: fire && !index })})`));
    const submit = [[], []], finished = [[], []], paired = [];
    for (let r = 0; r < rounds; r++) {
      const burst = [];
      for (const i of r % 2 ? [1, 0] : [0, 1]) {
        const [s, f] = (await games[i].evaluate(`__ab.burst(${BURST})`)).map(values => values.slice(SETTLE));
        submit[i].push(...s); finished[i].push(...f);
        burst[i] = at(f, 0.5);
      }
      paired.push(burst[1] - burst[0]);
    }
    const name = `${fire ? "fires" : !scene.distance ? "no enemies" : `${info.enemies} enemies ${info.thirdPerson ? `at ${scene.distance} m` : "at the play zoom"}`}, bloom ${scene.bloom ? "on" : "off"}, SMAA ${scene.smaa ? "on" : "off"}`;
    const row = { seed, scene: name, difference: { median: round(at(paired, 0.5)), quartiles: [round(at(paired, 0.25)), round(at(paired, 0.75))] },
      builds: [distA, distB].map((dist, i) => ({ dist, submit: round(at(submit[i], 0.5)), finished: round(at(finished[i], 0.5)), finishedP20: round(at(finished[i], 0.2)), ...drawn[i] })) };
    results.push(row);
    console.log(`seed ${seed}: ${name}`);
    for (const [i, b] of row.builds.entries())
      console.log(`  ${"AB"[i]}  submit ${b.submit.toFixed(2)} ms  with GPU ${b.finished.toFixed(2)} (p20 ${b.finishedP20.toFixed(2)})  ${b.triangles} triangles  ${b.calls} calls`);
    console.log(`  B-A paired ${row.difference.median.toFixed(2)} ms (quartiles ${row.difference.quartiles.map(q => q.toFixed(2)).join(" .. ")})`);
  }
  for (const [i, game] of games.entries()) if (game.errors.length) {
    console.log(`${"AB"[i]} errors:`, game.errors.slice(0, 3).join("\n").slice(0, 600));
    process.exitCode = 1;
  }
  if (out) fs.writeFileSync(out, JSON.stringify(results, null, 1));
} finally {
  for (const game of games.reverse()) await game.close();
}
