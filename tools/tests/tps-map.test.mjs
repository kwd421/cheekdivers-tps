import test from "node:test";
import assert from "node:assert/strict";
import { simulationMap } from "../../dist/js/rules/simulation/worker-protocol.js";
import { createSimulation } from "../../dist/js/rules/simulation/create-simulation.js";
import { WorldQueryRules } from "../../dist/js/rules/game/world-query-rules.js";
import { RoundMap } from "../../dist/js/view/campaign/round-map.js";
import { WorkerViewState } from "../../dist/js/rules/simulation/worker-state.js";
import { raid, dt } from "./lib/field-raid.mjs";
import { SHOULDER } from "./lib/tps-unit.mjs";

test("a shoulder player's chart stays open between Tab taps and only that player moves or clears their pin", async t => {
  const sim = await raid(t, {id:SHOULDER, players:[{},{},{},{}]});
  const pin = (player, ...args) => ({ path:"player.ping", args, player });
  const taps = (i, code) => sim.commands[i].pressed.add(code);
  for (const input of sim.commands) input.active = true;
  taps(2, "Tab"); taps(3, "Tab");
  sim.step(dt);
  sim.step(dt, [], [pin(2, 12,-76),pin(3,-33,0),pin(0,4,4)]);
  const view = new WorkerViewState(sim, 1, true);
  const pins = () => view.fill().actors.slice(0,4).map(a=>[a.pinX,a.pinZ]);
  const none = [null,null];
  assert.deepEqual(pins(), [none, none,[12,-76],[-33,0]]);
  sim.step(dt, [], [pin(2,4000,-1),pin(3,null,null)]);
  assert.deepEqual(pins(), [none, none,[12,-76],none]);
  taps(2,"Tab");
  sim.step(dt);
  assert.equal(sim.playerStates[2].mission.mapOpen, false);
  assert.equal(sim.playerStates[3].mission.mapOpen, true);
  sim.step(dt, [], [pin(2,null,null)]);
  assert.deepEqual(pins(), [none, none,[12,-76],none]);
});

test("a guest can pin the full 600 m field sent to the host worker, but never outside the map", async t => {
  const map = { id: SHOULDER, spawn: {x:0,z:0}, width:600, depth:600, height: () => 0,
    minimap: {span:600}, patrols:[], loot:[], exits:[] };
  const sim = createSimulation({map: simulationMap(map), world: new WorldQueryRules(map), players:[{},{}], seed:42});
  t.after(() => sim.dispose());
  await sim.ready;
  sim.commands[1].active = true;
  sim.commands[1].pressed.add("Tab");
  sim.step(dt);
  const place = (x,z) => {
    sim.step(dt, [], [{path:"player.ping", player:1, args:[x,z]}]);
    return [sim.players[1].pinX,sim.players[1].pinZ];
  };
  assert.deepEqual(place(290,-290), [290,-290]);
  assert.deepEqual(place(301,-270), [290,-290]);
  assert.deepEqual(place(null,null), [null,null]);
});

test("Alt-click clears our whole pin on the paper, including its badge and clamped corners", () => {
  const map = Object.create(RoundMap.prototype), player = {}, pin = { actor: player };
  const el = { style: {}, classList: { toggle() {} } };
  const sent = [];
  Object.assign(map, { area: true, zoom: 2, span: 880, middle: {x:0,z:0}, pins: [{actor:{}, u:20, v:20}, pin],
    mode: { player, sendRuleCommand: (...args) => sent.push(args) } });
  for (const [x,z,u,v] of [
    [0,0,8,-25], [0,0,0,0], [212,212,198,198], [-278,234,-207,172],
    [-213,-116,-213,-116], [213,213,213,213], [-213,-213,-213,-213], [0,-210,7,-176],
  ]) {
    player.pinX=x; player.pinZ=z;
    map.place(el,x,z,0,pin);
    map.u=u; map.v=v; map.pin();
    assert.deepEqual(sent.pop(), ["player.ping", null, null]);
  }
  map.u=20; map.v=20; map.pin();
  assert.deepEqual(sent.pop(), ["player.ping",20,20], "a teammate’s marker is a valid new destination");
});

test("a fresh Shift press toggles running, keeping the key down or releasing it does not", async t => {
  const sim = await raid(t, {id:SHOULDER});
  const input = sim.commands[0];
  input.active = true;
  input.keys.add("KeyW");
  for (const run of [true, false]) {
    input.keys.add("ShiftLeft");
    input.pressed.add("ShiftLeft");
    sim.step(dt);sim.step(dt);
    assert.equal(sim.player.sprinting,run);
    input.keys.delete("ShiftLeft");
    sim.step(dt);
    assert.equal(sim.player.sprinting,run);
  }
});

test("stopping or starting a combat action clears sprint until the next Shift tap", async t => {
  const sim = await raid(t, {id:SHOULDER}), input = sim.commands[0];
  input.active = true;
  const run = () => {
    input.keys.add("KeyW");
    input.pressed.add("ShiftLeft");
    sim.step(dt);
    assert.equal(sim.player.sprinting, true);
  };
  run();
  input.keys.delete("KeyW");
  sim.step(dt);
  input.keys.add("KeyW");
  sim.step(dt);
  assert.equal(sim.player.sprinting, false);
  run();
  input.buttons.add(2);
  sim.step(dt);
  input.buttons.clear();
  sim.step(dt);
  assert.equal(sim.player.sprintToggle,false);
  run();
  input.buttons.add(0); input.clicks.push({button:0});
  sim.step(dt);
  input.buttons.clear();
  assert.equal(sim.player.sprinting, false);
  sim.step(dt);
  assert.equal(sim.player.sprintToggle,false);
  run();
  input.keys.add("KeyG");input.pressed.add("KeyG");
  sim.step(dt);
  assert.equal(sim.player.sprinting,false);
  assert.equal(sim.player.sprintToggle,false);
});

test("a between-frame interact tap starts the mission and releases sprint in that step", async t => {
  const sim = await raid(t, { id: SHOULDER, weapon: "carbine" });
  const { mission, input, player } = sim.playerStates[0];
  input.active = true;
  input.keys.add("KeyW");
  input.pressed.add("ShiftLeft");
  sim.step(dt);
  assert.ok(player.sprinting);
  const objective = { x: player.position.x, z: player.position.z };
  mission.mission = { transmit: true, seconds: 1, objective };
  mission.zoneArea("mission:transmit", objective, 2);
  input.pressed.add("KeyF");
  sim.step(dt);
  assert.ok(mission.channel, "the mission, not sprint handling, took the interaction");
  assert.equal(player.sprinting, false);
  assert.equal(player.sprintToggle, false);
  sim.step(dt);
  assert.equal(player.sprinting, false);
});

test("reload and sidearm taps take action in the step that ends a sprint", async t => {
  for (const code of ["KeyR", "Digit2"]) {
    const sim = await raid(t, { id: SHOULDER, weapon: "carbine" });
    const { input, player, combat } = sim.playerStates[0];
    input.active = true;
    input.keys.add("KeyW");
    for (let i = 0; i < 36; i++) sim.step(dt);
    combat.active.instance.rounds--;
    input.pressed.add("ShiftLeft");
    sim.step(dt);
    assert.ok(player.sprinting);
    input.pressed.add(code);
    sim.step(dt);
    assert.equal(player.sprinting, false, code);
    assert.equal(player.sprintToggle, false, code);
    if (code === "KeyR") assert.ok(combat.active.runtime.reloading);
    else assert.equal(combat.active.instance, sim.session.equipment.sidearm);
    sim.step(dt);
    assert.equal(player.sprinting, false, code);
  }
});

test("a guest pushing into a wall can back away on the first opposite input", async () => {
  const { MovementPrediction } = await import("../../dist/js/view/net/coop-prediction.js");
  const { PlayerInput } = await import("../../dist/js/rules/simulation/player-input.js");
  const predicted = new MovementPrediction(), input = new PlayerInput();
  const mode = {
    player: { stamina: 100, sprintToggle: true }, map: { id: SHOULDER }, render: { yaw: 0 },
    session: { weight: 10, carryLimit: 25 }, combat: { active: { instance: { kind: "carbine" } } },
    query: { resolveMove: (p, dx, dz) => ({ x: p.x + dx, y: 0, z: Math.max(-1, p.z + dz) }) },
  };
  input.active = true;
  input.keys.add("KeyW");
  for (let i = 0; i < 90; i++) predicted.advance(mode, input, i, dt);
  assert.equal(predicted.position.z, -1);
  input.keys.delete("KeyW");
  input.keys.add("KeyS");
  predicted.advance(mode, input, 90, dt);
  assert.ok(predicted.position.z > -1);
});

test("the Mac chart follows hip sensitivity in CSS pixels without turning the camera", async t => {
  const { TpsCamera } = await import("../../dist/js/view/game/tps-camera.js");
  const { ReadyStage } = await import("../../dist/js/view/game/ready-stage.js");
  const { InputState } = await import("../../dist/js/engine/game/input-state.js");
  const { settings, hipGain } = await import("../../dist/js/rules/settings/settings.js");
  const { general, controls } = settings;
  const old = { ...general }, direct = controls.tpsDirect;
  t.after(() => { Object.assign(general, old); controls.tpsDirect = direct; });
  for (const [key, value] of Object.entries({
    navigator: { userAgentData: { platform: "macOS" } }, innerWidth: 1600, innerHeight: 900, devicePixelRatio: 2,
  })) {
    const saved = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => saved ? Object.defineProperty(globalThis, key, saved) : delete globalThis[key]);
  }
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + " ≈ " + b);
  for (const raw of [false, true]) for (const sensitivity of [.5, 1, 2]) {
    controls.tpsDirect = raw;
    general.tpsSensitivity = general.directSensitivity = sensitivity;
    const camera = new TpsCamera({ yaw: 0, cameraDistance: 90 }), n = camera.n;
    assert.ok(camera.autoSmooth, "Mac look profile");
    const gain = hipGain(n);
    near(gain, (raw ? n.directRadiansPerUnit : n.radiansPerCount * n.sensitivity) * sensitivity);
    const stage = Object.assign(Object.create(ReadyStage.prototype), { orbitYaw: 0, pitch: 0 });
    stage.orbit(12, -6);
    near(stage.orbitYaw, -12 * gain);
    near(stage.pitch, -6 * gain);
    const chart = Object.assign(Object.create(RoundMap.prototype), {
      area: true, el: {}, cursor: { style: {} }, zoom: 1, u: 0, v: 0, factor: 1.5,
    });
    camera.dragMap = (dx, dy) => chart.drag(dx, dy);
    camera.mapHeld = true;
    camera.zoom.value = 1;
    camera.fov = 25;
    const input = Object.assign(new InputState(800, 450), { locked: true });
    input.moveLocked(12, -6, innerWidth, innerHeight);
    camera.look(null, input, false, true, dt);
    const scale = gain * Math.max(1 / n.radiansPerCount, 450 / Math.tan(general.tpsFov * Math.PI / 360));
    near(chart.u * chart.factor, 12 * scale);
    near(chart.v * chart.factor, -6 * scale);
    near(camera.yaw, 0);
    camera.mapHeld = false;
    camera.look(null, input, false, false, dt);
    near(camera.yaw, 0);
  }
});
