import assert from "node:assert/strict";
import test from "node:test";
import { AngleRecoil } from "../../dist/js/rules/combat/angle-recoil.js";
import { TPS_RECOIL } from "../../dist/js/content/combat/tps-recoil.js";
import { SHOULDER_GAME } from "../../dist/js/content/games/shoulder.js";

const DEG = Math.PI / 180, still = () => 0.5;
const row = { pattern: [[1, 0], [2, 0.5]], loop: 1, jitter: 0, ads: 0.5, crouch: 0.8, follow: 0.1, reset: 0.3, recoveryDelay: 0.1, recovery: 10 };

test("angle recoil: the pattern, the gun leads and the camera eases after it", () => {
  const r = new AngleRecoil();
  r.shot(row, 1, still);
  assert.ok(Math.abs(r.lead.pitch - 1 * DEG) < 1e-9);
  const first = r.update(1 / 60).pitch;
  assert.ok(first > 0 && first < 1 * DEG / 2, "the camera takes a part of it per frame");
  r.shot(row, 1, still); r.shot(row, 1, still);
  // 1 + 2 + the looped last shot 2.
  assert.ok(Math.abs(r.kick.pitch - 5 * DEG) < 1e-9);
  assert.ok(Math.abs(r.kick.yaw - 1 * DEG) < 1e-9);
  let turned = first;
  for (let i = 0; i < 6; i++) turned += r.update(1 / 60).pitch;
  assert.ok(turned < r.kick.pitch, "the gun stays ahead of the camera");
});

test("angle recoil: pulling down pays it off; recovery returns what is still owed", () => {
  const r = new AngleRecoil();
  for (let i = 0; i < 4; i++) r.shot(row, 1, still);
  for (let i = 0; i < 30; i++) r.update(1 / 60);
  const owed = r.kick.pitch;
  r.update(1 / 60, -2 * DEG, 0);
  // Paid 2 degrees, and that frame's recovery (at most 10 degrees a second).
  assert.ok(r.kick.pitch <= owed - 2 * DEG + 1e-9 && r.kick.pitch >= owed - 2 * DEG - 10 * DEG / 60 - 1e-9);
  for (let i = 0; i < 120; i++) r.update(1 / 60);
  assert.ok(Math.abs(r.kick.pitch) < 1e-9 && Math.abs(r.taken.pitch) < 1e-3, "back to where the player held");
  r.shot(row, 1, still);
  assert.ok(Math.abs(r.kick.pitch - 1 * DEG) < 1e-9, "a pause starts the pattern over");
});

test("angle recoil: the third-person game reads it, mild; the top-down game has none", () => {
  assert.equal(SHOULDER_GAME.rules.angleRecoil, TPS_RECOIL);
  assert.equal(SHOULDER_GAME.rules.aimRoll, false);
  for (const [family, values] of Object.entries(TPS_RECOIL))
    for (const [up, right] of values.pattern) assert.ok(up > 0 && up <= 2.5 && Math.abs(right) <= 0.5, family);
});

test("a mounted burst settles between shots, then releases at both solo and co-op rates", () => {
  for (const hz of [40, 60, 120]) {
    const r = new AngleRecoil();
    let peak = 0;
    for (let tick = 0; tick < 4 * hz; tick++) {
      if (tick % (hz / 10) === 0) r.shot(TPS_RECOIL.mounted, 1, still);
      r.update(1 / hz);
      peak = Math.max(peak, r.taken.pitch / DEG);
    }
    assert.ok(peak > 1 && peak < 2.5);
    for (let tick = 0; tick < hz / 2; tick++) r.update(1 / hz);
    assert.ok(Math.hypot(r.taken.pitch, r.taken.yaw) < 1e-5);
  }
});

test("a single carbine shot reaches the mirror once, even with skipped and repeated frames", async t => {
  const { raid, dt, types } = await import("./lib/field-raid.mjs");
  const { WorkerViewState } = await import("../../dist/js/rules/simulation/worker-state.js");
  const { applyAimPointer } = await import("../../dist/js/view/game/player-input.js");
  const { createFrameInput } = await import("../../dist/js/rules/simulation/frame-input.js");
  const sim = await raid(t, { id: "shoulder-random", weapon: "carbine" });
  const command = sim.commands[0], state = new WorkerViewState(sim);
  command.active = command.locked = command.pointer.inside = true;
  command.frame = { ...createFrameInput(), thirdPerson: true };
  const camera = { pitch: 0, yaw: 0 };
  const mode = { commands: [{ pointer: {} }], localPlayerIndex: 0, replayInput: true, thirdPerson: true,
    aimFollowCamera: camera, combat: {}, input: { locked: true, active: true, pointer: {} } };
  let shots = 0, peak = 0;
  for (let tick = 1; tick <= 180; tick++) {
    command.pointer.x = command.frame.width / 2;
    command.pointer.y = command.frame.height / 2;
    if (tick === 60) command.buttons.add(0);
    if (tick === 61) command.buttons.clear();
    shots += types(sim.step(dt), "weapon.fire").length;
    if (tick % 3) continue;
    mode.combat.aim = state.fill().aim;
    applyAimPointer(mode);
    applyAimPointer(mode);
    const { taken } = sim.combat.aim.angle;
    assert.ok(Math.abs(camera.pitch + taken.pitch) < 1e-9);
    assert.ok(Math.abs(camera.yaw + taken.yaw) < 1e-9);
    peak = Math.max(peak, -camera.pitch);
  }
  assert.equal(shots, 1);
  assert.ok(peak > 0 && Math.abs(camera.pitch) < 1e-8);
});
