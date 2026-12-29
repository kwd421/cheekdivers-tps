// Launch the TPS car, board it, exercise both pedals and the handbrake,
// leave it and destroy the unattended car. Uses the actual field physics.
//   node tools/headless/vehicle-behavior.mjs [--shots folder]
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import { openGame } from "./harness.mjs";

const shotsAt = process.argv.indexOf("--shots");
const shots = shotsAt < 0 ? null : process.argv[shotsAt + 1];
const game = await openGame({ width: 1104, height: 708 });
const results = {};
const shot = name => shots && game.screenshot(path.join(shots, name + ".png"));

async function board() {
  const t = window.__reedlineRaid, r = reedline, { player, query, combat } = t;
  const v = query.vehicles.find(car => car.deployCall === "grandeurDrop");
  if (!v?.stowed || !v.spec.arcade) throw Error("Missing arcade call vehicle");
  r.enemy.freezeAll();
  // Pick a clear stretch long enough to test the tyres before hitting walls.
  let lane;
  for (let x = -150; x <= 150 && !lane; x += 3) {
    for (let z = -150; z <= 150 && !lane; z += 3) {
      const floor = query.floorHeightAt(x, z);
      if (Array.from({ length: 14 }, (_, i) => 2 * i - 13).every(d => query.canStand(x, z + d, 1.7) &&
          Math.abs(query.floorHeightAt(x, z + d) - floor) < 1.2)) lane = { x, z };
    }
  }
  if (!lane) throw Error("No unobstructed lane on this seed");
  r.player.teleport(lane.x, lane.z - 12);
  const eta = t.context.run(() => combat.supportCalls.cast("grandeurDrop", lane, { x: lane.x, z: lane.z - 12 }));
  if (eta === false) throw Error("Vehicle call was rejected");
  await r.step(960);
  if (v.carried || v.stowed || v.collider.disabled || !v.collider.hp) throw Error("Vehicle did not land");
  r.player.teleport(v.x + 1.6 * Math.cos(v.yaw), v.z - 1.6 * Math.sin(v.yaw));
  r.press("KeyF");
  await r.step(120);
  if (player.vehicle !== v || player.damageBody !== v.collider || !v.engineOn) throw Error("Boarding failed");
  window.vehicleCheck = { t, r, v };
  return { lane, hp: v.collider.hp, driver: player.vehicleSeat, yaw: v.yaw };
}

async function drive() {
  const { t, r, v } = vehicleCheck, p = t.player, at = { x: v.x, z: v.z };
  p.stamina = 10;
  p.recoveryDelay = .45;
  r.hold("KeyW");
  r.hold("ShiftLeft");
  await r.step(65);
  const moved = Math.hypot(v.x - at.x, v.z - at.z), speed = v.speed;
  if (!(moved > 1 && speed > v.spec.arcade.driftFrom && p.stamina > 10) || p.sprinting || v.handbrake)
    throw Error("Acceleration or driver recovery failed " + JSON.stringify({ moved, speed, stamina: p.stamina }));
  r.hold("KeyA");
  await r.step(4);
  if (v.drift || v.handbrake) throw Error("Shift engaged the handbrake");
  r.release("ShiftLeft");
  r.hold("Space");
  await r.step(4);
  const drift = v.drift;
  if (!v.handbrake || !drift) throw Error("Space and steering failed to drift");
  r.release("KeyA");
  r.release("KeyW");
  await r.step(180);
  r.release("Space");
  if (Math.abs(v.speed) >= 1 || p.sprinting) throw Error("Straight handbraking failed");
  return { moved, speed, drift, stopped: v.speed, stamina: p.stamina };
}

async function leave() {
  const { t, r, v } = vehicleCheck;
  r.press("KeyF");
  await r.step(120);
  if (t.player.vehicle || t.player.damageBody || v.engineOn) throw Error("Driver failed to leave the car");
  r.player.teleport(v.x + 12, v.z);
  v.collider.hp = 1;
  r.explodeAt(v.x, v.z);
  await r.step(3);
  if (!v.broken || v.engineOn || v.collider.disabled || v.collider.trigger) throw Error("Wreck lost its solid body");
  return { hp: v.collider.hp, broken: v.broken, engine: v.engineOn };
}

try {
  await game.setGraphics();
  await game.openDeck({ flags: "manual-clock&ai-log" });
  await game.equipCalls(["grandeurDrop"]);
  await game.deploy();
  for (const action of [board, drive, leave]) {
    results[action.name] = await game.evaluate(`(${action})()`);
    await shot(action.name);
  }
  assert.deepEqual(game.errors, []);
  console.log("vehicle integration passed", JSON.stringify(results));
} finally {
  if (shots) {
    fs.mkdirSync(shots, { recursive: true });
    fs.writeFileSync(path.join(shots, "vehicle-results.json"), JSON.stringify({ ...results, errors: game.errors }, null, 2));
  }
  await game.close();
}
