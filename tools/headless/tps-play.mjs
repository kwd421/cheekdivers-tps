// A fresh local deployment. CDP supplies physical keys and a real Alt-click.
// The development handles only read what the field and HUD received.
//   node tools/headless/tps-play.mjs [--seed 3] [--mainthread] [--shots dir]
import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import path from "node:path";
import { openGame } from "./harness.mjs";
import { FIELD_SEED } from "./tps-controls.mjs";

const { values } = parseArgs({ options: {
  dist: { type: "string", default: process.env.TPS_DIST || "dist" }, shots: { type: "string" },
  seed: { type: "string", default: String(FIELD_SEED) }, mainthread: { type: "boolean" },
} });
const seed = Number(values.seed);
const game = await openGame({ dist: values.dist, width: 1104, height: 708 });
const { evaluate, key, tap, until } = game;
const shot = name => values.shots && game.screenshot(path.join(values.shots, seed + "-" + name + ".jpg"));
const position = () => evaluate("({ x: __reedlineRaid.player.position.x, z: __reedlineRaid.player.position.z })");
const stopped = "!__reedlineRaid.player.sprinting && !__reedlineRaid.player.sprintToggle";
const chart = '!!document.querySelector(".round-map:not([hidden])")';
const controls = {};

async function move(code, run = false) {
  const p = await position();
  const dist = `Math.hypot(__reedlineRaid.player.position.x - (${p.x}), __reedlineRaid.player.position.z - (${p.z}))`;
  await key(code, true);
  try {
    await until(dist + " > .35", code + " walking", 5000);
    assert.ok(await evaluate(stopped), code + " starts at a walk");
    if (run) {
      await tap("ShiftLeft");
      await until("__reedlineRaid.player.sprinting && __reedlineRaid.player.sprintToggle", "Shift toggled on", 3000);
      await until(dist + " > 1.5", "running after releasing Shift", 4000);
      assert.ok(await evaluate("__reedlineRaid.player.sprinting"));
      await shot("sprint");
    }
    const next = await position();
    controls[code] = [next.x - p.x, next.z - p.z];
  } finally { await key(code, false); }
  await until(stopped, "stopping resets the sprint latch", 3000);
  await game.sleep(360); // released momentum dies away before testing the next direction
}

try {
  await game.setGraphics();
  await game.openDeck({ seed, flags: values.mainthread ? "mainthread" : "simworker" });
  await shot("deck");
  await tap("Digit1");
  await until('!!document.querySelector(".ready-room[data-view=gear] .rr-choice[data-kind=smg]")', "armory");
  await evaluate('document.querySelector(".rr-choice[data-kind=smg]").click()');
  await game.visit("launch");
  await shot("ready");
  const field = await game.deploy();
  assert.equal(await evaluate("!!__reedlineRaid.worker"), !values.mainthread, "simulation route");
  assert.equal(await evaluate("__reedlineRaid.combat.session.equipment.primary.kind"), "smg");
  await shot("field");
  // Touchdown accepts input while the last part of the exit animation plays.
  await game.sleep(600);
  await move("KeyW", true);
  for (const code of ["KeyS", "KeyD", "KeyA"]) await move(code);
  for (const [a, b] of [["KeyW", "KeyS"], ["KeyD", "KeyA"]]) {
    const [x, z] = controls[a], [dx, dz] = controls[b];
    assert.ok(x * dx + z * dz < 0, a + " and " + b + " moved in opposite directions");
  }
  await tap("Tab");
  await until(chart + " && __reedlineRaid.mission.mapOpen", "map open");
  await game.mapPin();
  await until('__reedlineRaid.player.pinX != null && !!document.querySelector(".round-map-pin:not([hidden])")', "visible pin");
  const pin = await evaluate("[__reedlineRaid.player.pinX, __reedlineRaid.player.pinZ]");
  assert.ok(pin.every(Number.isFinite));
  assert.ok(await evaluate(`(() => {
    const r = document.querySelector(".round-map-pin:not([hidden]) b").getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
  })()`), "numbered pin inside viewport");
  await shot("pin");
  await game.mapPin();
  await until('__reedlineRaid.player.pinX == null && !document.querySelector(".round-map-pin:not([hidden])")', "cleared pin");
  await tap("Tab");
  await until("!(" + chart + ") && !__reedlineRaid.mission.mapOpen", "map closed");
  assert.deepEqual(game.errors, []);
  console.log("TPS deck, field controls and map passed", JSON.stringify({ requested: seed, field, controls, pin }));
} catch (error) {
  await shot("failure");
  throw error;
} finally { await game.close(); }
