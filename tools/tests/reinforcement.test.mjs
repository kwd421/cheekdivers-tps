import assert from "node:assert/strict";
import test from "node:test";
import "./register-assets.mjs";
import * as THREE from "three";
import { CALLS } from "../../dist/js/content/calls.js";
import { SHOULDER_GAME } from "../../dist/js/content/games/shoulder.js";
import { WorldQueryRules } from "../../dist/js/rules/game/world-query-rules.js";
import { createSimulation } from "../../dist/js/rules/simulation/create-simulation.js";
import { createContext } from "../../dist/js/rules/simulation/context.js";
import { CoopFrames, PartyEffects } from "../../dist/js/rules/simulation/coop-frames.js";
import { GameSession } from "../../dist/js/rules/inventory/session.js";
import { ReinforceCamera, reinforceCameraSpec } from "../../dist/js/view/combat/reinforce-camera.js";
import { CombatFeedback } from "../../dist/js/ui/combat/combat-feedback.js";
import { playerDeathViewMethods } from "../../dist/js/view/combat/player-death.js";
import { aimAt } from "./lib/field-raid.mjs";
import { still } from "./lib/tps-shot.mjs";
import { unitRow } from "./lib/tps-unit.mjs";
const dive = SHOULDER_GAME.rules.callChanges.reinforce.reinforce;
const call = CALLS.reinforce, rule = call.reinforce, delay = SHOULDER_GAME.rules.reinforceDelay, dt = 1 / 60;
const frames = s => Math.ceil(s / dt), returned = frames(call.castSeconds + rule.emergeAt) + 3;
const emerged = frames(dive.descentSeconds + dive.emergeAt) + 3;
async function raid(t, count, supportCalls = ["reinforce"], options = {}) {
  const map = { id: "fixture", width: 80, depth: 80, height: () => 0, spawn: { x: 0, z: 0 },
    supportCalls, unlimitedSupport: false, ...options };
  const world = new WorldQueryRules(map), session = new GameSession({ ephemeral: true });
  assert.equal(session.startRaid(map.id), "");
  const sim = createSimulation({ map, world, session, players: Array.from({ length: count }, () => ({})) });
  t.after(() => sim.dispose());
  await sim.ready;
  for (const { player, index } of sim.playerStates) player.place(index * 5, 0, 0);
  return sim;
}
function step(sim, frames) { for (let i = 0; i < frames; i++) sim.step(dt); }
function down(sim, ...indices) {
  for (const i of indices) sim.playerStates[i].combat.vitals.health = 0;
  sim.step(dt);
}
test("one beacon brings back the waiting riders by the caller, once, even on simultaneous throws", async t => {
  const sim = await raid(t, 4), party = sim.playerStates;
  const [first] = party, bag = first.session.bag.entries.length, calls = party.map(s => s.combat.supportCalls);
  assert.ok(calls.every(c => c.usesLeft("reinforce") === 20 && !c.ready("reinforce")));
  down(sim, 0, 3);
  assert.equal(calls[1].rows().find(row => row.call.reinforce).waiting, 2);
  step(sim, 160);
  assert.equal(sim.deliveries.active.length, 0, "wait for a living player to call");
  assert.equal(first.session.dead ?? false, false);
  for (const input of sim.commands.slice(1, 3)) {
    input.callHeld = true;
    input.callKeys.push(...call.code);
  }
  sim.step(dt);
  for (const i of [1,2]) {
    assert.equal(party[i].combat.grenades.held, "reinforce");
    const input = sim.commands[i];
    input.callHeld = false;
    aimAt(input, 6, 0, 8);
    input.buttons.add(2);
    input.clicks.push({ button: 0 });
  }
  sim.step(dt);
  for (const input of sim.commands) input.buttons.clear();
  for (let i = 0; i < 240 && !sim.deliveries.active.length; i++) sim.step(dt);
  const pods = sim.deliveries.active;
  assert.equal(pods.length, 2);
  assert.ok(pods.every(p => p.at.z > 4));
  assert.ok(calls.every(c => c.usesLeft("reinforce") === 18));
  assert.equal(calls[2].cast("reinforce", { x: 7, z: -5 }), false);
  const menus = new PartyEffects().collect(sim.step(dt).events).filter(e => e.type === "support.update");
  assert.equal(menus.length, 4);
  for (const { actor, values } of menus) {
    const index = Number(actor.split(":")[1] || 0), local = values.b.deliveries.filter(p => p.mine);
    assert.deepEqual(local.map(p => p.slot), pods.filter(p => p.owner === index).map(p => p.slot));
    assert.equal(local.length, index === 0 || index === 3 ? 1 : 0);
  }
  step(sim, frames(call.castSeconds) - 5);
  assert.ok(pods.every(p => p.descent > 0 && p.descent < .02));
  step(sim, 6);
  assert.ok(first.combat.reinforcing.boarded);
  assert.equal(pods.length, 2);
  assert.ok(pods.every(p => p.stood < rule.emergeAt));
  step(sim, frames(rule.emergeAt));
  assert.ok(party.every(s => !s.player.dead && s.combat.supportCalls.usesLeft("reinforce") === 18));
  assert.equal(first.combat.vitals.health, first.combat.vitals.maxHealth);
  assert.ok(first.player.forced && !first.player.forced.down);
  for (const { owner, at, yaw } of pods) {
    const { x, z } = party[owner].player.position;
    const out = (x - at.x) * Math.sin(yaw) + (z - at.z) * Math.cos(yaw);
    assert.ok(out >= rule.threshold - .001, "on reveal both riders clear the door on its open side");
  }
  assert.equal(first.session.bag.entries.length, bag);
});

test("TPS dives crush a tank on contact, including along its turned hull, but spare a near miss", async t => {
  const sim = await raid(t, 4, ["reinforce", "cannaCannon", "resupply"], { id: "shoulder-random" });
  const { supportCalls } = sim.combat, tank = { role: "guard", profile: unitRow("carrier") };
  const [supply, under, nose, beside] = [-10, 0, 10, 20].map(x => still(sim, tank, x, 12));
  nose.face(Math.PI / 2);
  beside.face(0);
  assert.equal(under.health, 1600);
  down(sim, 1);
  assert.ok(supportCalls.cast("reinforce", { x: 0, z: 12 }));
  assert.ok(supportCalls.cast("cannaCannon", { x: 11.5, z: 12 }));
  assert.ok(sim.playerStates[2].combat.supportCalls.cast("cannaCannon", { x: 21.25, z: 12 }));
  assert.ok(supportCalls.cast("resupply", { x: -10, z: 12 }));
  step(sim, frames(CALLS.cannaCannon.castSeconds) + 2);
  assert.equal(under.health, 1600, "the incoming player is still aloft");
  assert.equal(supply.alive, false, "called supplies hit in a pod");
  assert.equal(beside.health, 1600, "outside the side of the hull");
  assert.equal(nose.alive, false, "1.5 m along the turned hull");
  step(sim, emerged + frames(delay));
  assert.equal(under.alive, false, "one direct landing");
  assert.ok(sim.playerStates.every(s => !s.player.dead));
});

test("a live teammate under overlapping TPS dives falls, both riders return safely", async t => {
  const sim = await raid(t, 4, ["reinforce"], { id: "shoulder-random" });
  const at = { x: 15, z: 0 };
  down(sim, 1);
  assert.equal(sim.combat.supportCalls.cast("reinforce", at), delay + dive.descentSeconds);
  assert.equal(sim.playerStates[3].combat.supportCalls.cast("reinforce", at), false);
  // A second beacon lands on the same spot as the first rider climbs free.
  step(sim, frames(dive.emergeAt));
  down(sim, 2);
  assert.ok(sim.playerStates[3].combat.supportCalls.cast("reinforce", at));
  assert.deepEqual(sim.deliveries.active.map(c => c.at.x), [15, 15]);
  step(sim, emerged + frames(delay));
  assert.deepEqual(sim.playerStates.map(s => s.player.dead), [false, false, false, true]);
  for (const { combat } of sim.playerStates.slice(1, 3)) assert.equal(combat.vitals.health, 100);
  assert.equal(sim.deliveries.waiting.length, 1);
  assert.equal(sim.deliveries.reserves, 18);
});

test("four down automatically spend four shared tickets, including on repeated wipes", async t => {
  const sim = await raid(t, 4), party = sim.playerStates;
  for (let i = 1; i <= 5; i++) {
    const { x, z } = party.at(-1).player.position;
    down(sim, 0, 1, 2, 3);
    sim.step(dt);
    assert.equal(sim.deliveries.reserves, 20 - 4*i);
    const pods = sim.deliveries.active.filter(c => c.descent);
    assert.equal(pods.length, 4);
    const cx = (pods[0].at.x + pods[3].at.x) / 2, cz = (pods[0].at.z + pods[3].at.z) / 2;
    assert.ok(Math.abs(Math.hypot(cx - x, cz - z) - 30) < 1e-6);
    assert.ok(pods.every(p => sim.query.canStand(p.at.x, p.at.z, .5)));
    step(sim, returned + frames(rule.holdSeconds));
    assert.ok(party.every(s => !s.player.dead && s.session.raid && !s.combat.returned));
    assert.equal(new Set(party.map(s => [s.player.position.x, s.player.position.z].join(","))).size, 4);
  }
  down(sim, 0, 1, 2, 3);
  step(sim, 240);
  assert.ok(party.every(s => s.combat.returned && !s.session.raid));
});

test("a wipe with two tickets deploys only two, in order of falling", async t => {
  const sim = await raid(t, 4);
  sim.deliveries.reserves = 2;
  down(sim, 2, 3);
  down(sim, 0, 1);
  step(sim, returned);
  assert.deepEqual(sim.playerStates.map(s => s.player.dead), [true, true, false, false]);
  assert.equal(sim.deliveries.waiting.length, 2);
  assert.equal(sim.deliveries.reserves, 0);
});

test("the last survivor extracting is not a wipe, disconnecting riders consume no ticket", async t => {
  const sim = await raid(t, 4), party = sim.playerStates, net = new CoopFrames(sim);
  down(sim, 0, 1, 3);
  net.drop(3);
  assert.equal(sim.deliveries.waiting.length, 2);
  party[2].session.extract();
  step(sim, 240);
  assert.ok(party.every(s => !s.session.raid));
  assert.equal(sim.deliveries.reserves, 20);
  const another = await raid(t, 2);
  new CoopFrames(another).drop(1);
  down(another, 0);
  step(another, returned);
  assert.equal(another.deliveries.reserves, 9);
  assert.equal(another.player.dead, false);
});

test("a last ticket in flight keeps the squad alive and refills only one ticket at zero", async t => {
  const sim = await raid(t, 4), party = sim.playerStates, drops = sim.deliveries;
  drops.reserves = 2;
  down(sim, 3, 2);
  assert.equal(party[0].combat.supportCalls.cast("reinforce", { x: 0, z: 10 }), call.castSeconds);
  down(sim, 0, 1);
  step(sim, returned);
  assert.deepEqual(party.map(s => s.player.dead), [true, true, false, false]);
  assert.equal(drops.reserves, 0);
  assert.ok(Math.abs(drops.refill - (rule.refill - (returned + 1) * dt)) < 1e-6);
  drops.update(drops.refill);
  drops.update(rule.refill);
  assert.equal(drops.reserves, 1);
  assert.equal(party[3].combat.supportCalls.cast("reinforce", { x: 0, z: -10 }), call.castSeconds);
  assert.equal(drops.waiting.length, 1);
  assert.equal(drops.reserves, 0);
  step(sim, returned);
  assert.equal(party.filter(s => s.player.dead).length, 1);
});

test("TPS wipe reserves in order and hides only the recent rider until their fall has played", async t => {
  const sim = await raid(t, 4, ["reinforce"], { id: "shoulder-random" }), drops = sim.deliveries;
  drops.reserves = 3;
  down(sim, 0, 1);
  step(sim, frames(delay) + 3);
  down(sim, 2, 3);
  step(sim, frames(delay) - 2);
  const menus = new PartyEffects().collect(sim.step(dt).events).filter(e => e.type === "support.update");
  assert.equal(menus.length, 4);
  for (const { values: { b } } of menus) {
    assert.equal(b.deliveries.length, 2);
    assert.deepEqual(b.casts.map(c => c.owner), [0, 1]);
    assert.ok(b.casts.every(c => c.age >= 0));
  }
  assert.equal(drops.waiting[0], sim.playerStates[3].combat);
  assert.equal(drops.reserves, 0);
  assert.ok(Math.abs(drops.refill - rule.refill + (frames(delay) - 1) * dt) < 1e-6);
  const first = sim.step(dt).events.filter(e => e.type === "support.update");
  assert.deepEqual(first.map(e => e.values.b.deliveries.length), [3, 3, 3, 3]);
  step(sim, emerged);
  assert.deepEqual(sim.playerStates.map(s => s.player.dead), [false, false, false, true]);
  assert.equal(drops.waiting.length, 1);
});

test("solo dives for three seconds 30 m away and is guarded for two seconds after control returns", async t => {
  const sim = await raid(t, 1, ["reinforce"], { id: "shoulder-random" }), { player, combat } = sim;
  assert.deepEqual([delay, combat.supportCalls.callFor("reinforce").castSeconds, rule.guardSeconds], [3, 3, 2]);
  down(sim, 0);
  assert.equal(combat.supportCalls.rows().find(row => row.call.reinforce).waiting, 0, "no teammate prompt before solo dispatch");
  step(sim, frames(delay) - 2);
  assert.equal(combat.supportCalls.rows().find(row => row.call.reinforce).rider, false, "a reservation is not a drop yet");
  assert.deepEqual(sim.step(dt).events.find(e => e.type === "support.update").values.b.deliveries, []);
  assert.ok(player.dead && !combat.reinforcing.boarded && player.position.x === 0 && player.position.z === 0);
  step(sim, frames(dive.descentSeconds));
  const pod = sim.deliveries.active[0];
  assert.equal(combat.supportCalls.rows().find(row => row.call.reinforce).rider, true);
  assert.ok(Math.abs(Math.hypot(pod.at.x, pod.at.z) - 30) < 1e-6);
  assert.ok(player.dead && !combat.reinforcing.boarded && pod.descent > 0);
  step(sim, 2);
  assert.equal(pod.descent, 0);
  assert.ok(player.dead && combat.reinforcing.boarded);
  step(sim, frames(dive.emergeAt) + 1);
  assert.equal(sim.deliveries.reserves, 4);
  assert.ok(!player.dead && player.forced);
  const hit = { target: player, raw: 999, head: true };
  assert.equal(combat.vitals.health, 100);
  assert.equal(combat.damage.apply(hit), 0);
  assert.equal(combat.vitals.hurt(999, false, null, true), 0);
  step(sim, frames(dive.holdSeconds));
  assert.ok(!player.forced && combat.vitals.invulnerable);
  step(sim, frames(1.9));
  assert.ok(combat.vitals.invulnerable && !combat.damage.apply(hit) && combat.vitals.health === 100);
  step(sim, frames(.1) + 1);
  assert.ok(!combat.vitals.invulnerable && combat.damage.apply(hit) > 0);
  sim.step(dt);
  assert.equal(combat.deathAge, 0, "the next fall starts its own delay");
});

test("an automatic drop clears water and the mission boundary while a throw keeps its mark", async t => {
  const sim = await raid(t, 1, ["reinforce"], {
    missionArea: { x: 0, z: 0, radius: 32, seconds: 10 },
    waterAt: (x, z) => x > -2 && z > 5,
  });
  sim.player.place(27, 0, 0);
  down(sim, 0);
  sim.step(dt);
  const { at: { x, z }, yaw } = sim.deliveries.active[0];
  assert.ok(Math.abs(Math.hypot(x - 27, z) - 30) < 1e-6);
  assert.ok(Math.hypot(x, z) < 32 && sim.query.canStand(x, z, .5));
  assert.ok(sim.query.canStand(x + Math.sin(yaw) * (rule.threshold + rule.walk), z + Math.cos(yaw) * (rule.threshold + rule.walk), .5));
  const duo = await raid(t, 2);
  down(duo, 1);
  duo.combat.supportCalls.cast("reinforce", { x: -7, z: 11 }, duo.player.position);
  const at = duo.deliveries.active[0].at;
  assert.deepEqual([at.x, at.z], [-7, 11]);
  step(duo, returned);
  assert.ok(duo.playerStates[1].combat.vitals.invulnerable && !duo.combat.vitals.invulnerable);
});

test("automatic drops retry occupied directions and shorten the radius only on confined ground", async t => {
  const sim = await raid(t, 2, ["reinforce"], { id: "shoulder-random" });
  down(sim, 0);
  const pick = seed => createContext(seed).run(() => sim.deliveries.autoDrop(1, rule));
  const first = pick(10), patrol = { x: first.x + 12, z: first.z };
  assert.notDeepEqual(pick(11), first);
  sim.combat.ai.enemies.push({ alive: true, position: patrol });
  createContext(10).run(() => sim.deliveries.reinforce());
  sim.combat.ai.enemies.pop();
  const next = sim.deliveries.active[0].at;
  assert.ok(Math.hypot(patrol.x - next.x, patrol.z - next.z) >= 24);
  assert.ok(Math.abs(Math.hypot(next.x, next.z) - 30) < 1e-6);
  const small = await raid(t, 1, ["reinforce"], { missionArea: { x: 0, z: 0, radius: 18, seconds: 10 } });
  down(small, 0);
  small.step(dt);
  const { x, z } = small.deliveries.active[0].at;
  assert.ok(Math.abs(Math.hypot(x, z) - 15) < 1e-6);
});

test("only the rider's fridge drives the overhead shot, which releases to TPS during walk-out", async () => {
  const { REINFORCE_LOOK } = await import("../../dist/js/content/fx/reinforce-pod.js");
  const { SupportDeliveriesView } = await import("../../dist/js/view/combat/support-deliveries-view.js");
  const { dropHeight } = await import("../../dist/js/view/combat/pod-body.js");
  const spec = reinforceCameraSpec({ id: "shoulder-random" });
  assert.equal(reinforceCameraSpec({ id: "fixture" }), null);
  assert.ok(reinforceCameraSpec({ id: "fixture" }, "?reinforce-cam").staging);
  const render = { yaw: .7, camera: new THREE.PerspectiveCamera(42), target: new THREE.Vector3(), resize() {} };
  const cinema = new ReinforceCamera(render, spec), at = { x: 30, y: 4, z: 5 };
  const focus = cinema.canopyFocus = new THREE.Vector4(0, 0, 0, 0);
  const player = { snapshotRow: 0, snapshot: { data: [at.x, at.y, at.z] }, viewFrame: { position: {} } };
  const view = { frame: 0, cinema, combat: { player }, sparkleAt: new THREE.Vector3(),
    slots: [0, 1].map(() => {
      const body = { position: new THREE.Vector3() };
      const pod = { pose(p, d) { body.position.set(p.x, p.y + dropHeight(d), p.z); } };
      return { body, group: {}, packs: [], pod, call, look: REINFORCE_LOOK, stood: 0 };
    }) };
  const own = { slot: 1, at, descent: .8, stood: 0, mine: true };
  const other = { slot: 0, at: { x: 31, y: 4, z: 6 }, descent: .5, stood: 0, mine: false };
  const draw = (...pods) => {
    SupportDeliveriesView.prototype.update.call(view, pods);
    render.camera.position.set(30, 6, 9);
    render.target.set(30, 5, 5);
    cinema.camera.apply(render.camera, render);
    return cinema.camera.weight;
  };
  assert.equal(draw(other), 0);
  assert.equal(focus.w, 0);
  assert.equal(draw(own, other), 1);
  assert.equal(cinema.camera.target.x, at.x);
  assert.deepEqual(focus.toArray(), [...cinema.camera.target.toArray(), 1]);
  assert.ok(render.camera.position.y > at.y + dropHeight(own.descent));
  assert.ok(render.camera.getWorldDirection(new THREE.Vector3()).y < -.95);
  render.camera.fov = 55; // The player fell while aiming. The shoulder rig has left ADS.
  own.descent = 0;
  own.stood = rule.emergeAt;
  assert.equal(draw(own, other), 1);
  own.stood += rule.walkSeconds / 2;
  assert.ok(Math.abs(draw(own, other) - .5) < 1e-6);
  assert.ok(Math.abs(focus.w - .5) < 1e-6 && focus.y === at.y + 1);
  assert.ok(Math.abs(render.camera.fov - (55 + cinema.camera.fov) / 2) < 1e-6);
  own.stood = rule.emergeAt + rule.walkSeconds + dt;
  player.snapshot.data[2] = at.z + rule.threshold + rule.walk;
  render.camera.position.set(at.x - .9, at.y + 2.5, at.z - 2);
  assert.equal(draw(own, other), 0);
  assert.equal(focus.w, 0);
  assert.equal(render.camera.fov, 55);
  assert.ok(!cinema.camera.active && !render.atmosphere);
  assert.equal(view.slots[1].group.visible, false, "own shell cannot block the shoulder view");
  assert.equal(view.slots[0].group.visible, true);
  draw(own, other);
  assert.equal(view.slots[1].group.visible, true, "turning to look back reveals the empty pod");
  Object.assign(own, { descent: .7, stood: 0 });
  draw(own);
  cinema.dispose();
  assert.equal(focus.w, 0, "leaving mid-descent restores the canopy");
  assert.equal(render.cinematic, null);
});

test("the overhead cutaway belongs only to this field's leaves, leaving the trunk and collision intact", async () => {
  const { WorldVisibility } = await import("../../dist/js/view/game/visibility.js");
  const { treeBatch } = await import("../../dist/js/view/world/geometry/landscape.js");
  const root = new THREE.Group(), empty = new WorldVisibility({ root });
  assert.equal(empty.canopyFocus, undefined);
  empty.dispose();
  const { trunk, crowns } = treeBatch(root, [{ x: 2, y: 3, z: 5 }], "#456b4b", false, { look: "canopy" });
  const obstacles = structuredClone(trunk.userData.collisionInstances);
  const world = new WorldVisibility({ root });
  for (const part of [trunk, ...crowns]) {
    const shader = { ...THREE.ShaderLib.toon, uniforms: {} };
    part.material.onBeforeCompile(shader);
    assert.equal(shader.uniforms.reedCanopyFocus?.value, part === trunk ? undefined : world.canopyFocus);
    assert.equal(shader.fragmentShader.includes("reedCanopyFocus"), part !== trunk);
  }
  assert.deepEqual(world.canopyFocus.toArray(), [0, 0, 0, 0]);
  assert.deepEqual(trunk.userData.collisionInstances, obstacles);
  world.dispose();
});

test("the last hit does not replay on return and TPS does not print an incoming damage number", () => {
  const feedback = Object.create(CombatFeedback.prototype), returned = [], pool = { release: e => returned.push(e) };
  Object.assign(feedback, { hitText: false, number: () => assert.fail("floating damage"),
    combat: { player: {}, vitals: { health: 100, maxHealth: 100, healingPreview: 0 } }, playerBar: { value: 0, healFrom: 0 },
    healthNumber: {}, healthTrackWidth: 100, healthHudState: {}, healthFill: { style: {} },
    healthPop: {}, healthHeal: {}, healthGain: {}, healthLost: {},
    markers: [{ age: .1 }], numbers: [{ age: 0 }], markerPool: pool, numberPool: pool });
  feedback.hurt(45, true);
  assert.ok(feedback.pendingPlayerFlash);
  playerDeathViewMethods.clearIris({ feedback });
  assert.deepEqual([returned.length, feedback.markers, feedback.numbers, feedback.pendingPlayerFlash], [2, [], [], null]);
  assert.deepEqual([feedback.healthNumber.textContent, feedback.healthHudState.shown, feedback.lastHealth], ["100 / 100", 100, 100]);
});

test("no call means an ordinary fall", async t => {
  const plain = await raid(t, 1, []);
  down(plain, 0);
  assert.ok(plain.player.dead && !plain.combat.reinforcing);
});

test("a pod faces the thrower and the returning player walks out that way", async t => {
  const sim = await raid(t, 2), [first, second] = sim.playerStates;
  const cargo = sim.deliveries.dispatch(call, { x: 0, z: 0 }, { x: -6, z: 6 });
  assert.ok(Math.abs(cargo.yaw - Math.atan2(-6, 6)) < 1e-9);
  sim.deliveries.active.length = 0;
  sim.deliveries.pool.release(cargo);
  down(sim, 0);
  second.combat.supportCalls.cast("reinforce", { x: 0, z: 0 }, second.player.position);
  assert.ok(Math.abs(sim.deliveries.active[0].yaw - Math.PI / 2) < .05);
  step(sim, returned);
  assert.ok(!first.player.dead);
  assert.ok(Math.abs(first.player.yaw - Math.PI / 2) < .05);
  assert.ok(first.player.forced.dir.x > .99);
});

test("the air passes the lens on the final dive, clears on contact and respects comfort settings", async t => {
  const { settings: { general } } = await import("../../dist/js/rules/settings/settings.js");
  const { REINFORCE_DROP: drop } = await import("../../dist/js/content/combat/support-pod.js");
  const { dropHeight } = await import("../../dist/js/view/combat/pod-body.js");
  const { cameraShake, motionSicknessRelief } = general;
  t.after(() => Object.assign(general, { cameraShake, motionSicknessRelief }));
  general.cameraShake = true; general.motionSicknessRelief = false;
  const render = { scene: new THREE.Scene(), yaw: 0, camera: new THREE.PerspectiveCamera(55, 16 / 9),
    target: new THREE.Vector3(), resize() {} };
  const cinema = new ReinforceCamera(render, reinforceCameraSpec({ id: "shoulder-random" }));
  const at = new THREE.Vector3(), pod = at.clone(), air = cinema.wind.batch;
  const geometry = air.mesh.geometry;
  function sample(left) {
    const descent = Math.max(0, left / call.castSeconds);
    pod.y = dropHeight(descent, drop.extraHeight);
    cinema.drive(at, descent, Math.max(0, -left), call.castSeconds, pod);
    cinema.end();
    cinema.camera.apply(render.camera, render);
    return { gap: render.camera.position.y - pod.y, fov: render.camera.fov,
      scale: new THREE.Vector3(1, 0, 0).project(render.camera).x };
  }
  assert.equal(air.mesh.visible, false);
  const launch = sample(5), rush = sample(drop.rush);
  assert.ok(rush.fov > launch.fov + 10 && rush.gap > launch.gap);
  assert.ok(air.mesh.visible && air.count > 20 && air.fixed);
  for (let i = 0; i < air.count * 6; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(air.position, i);
    assert.ok(Math.hypot(p.x, p.z) > 3, "wisps miss the fridge");
  }
  const contact = sample(0);
  assert.ok(contact.scale > rush.scale * 5, "ground detail approaches during the air rush");
  assert.equal(air.mesh.visible, false);
  assert.ok(sample(-.06).gap < contact.gap - .4 && sample(-.22).gap > contact.gap);
  general.cameraShake = false;
  assert.ok(Math.abs(sample(-.06).gap - sample(0).gap) < .01);
  general.motionSicknessRelief = true;
  const steady = sample(4), late = sample(.1);
  assert.ok(Math.abs(steady.gap - late.gap) < 1e-6 && steady.fov === late.fov);
  assert.equal(air.mesh.visible, false);
  general.motionSicknessRelief = false;
  sample(1);
  assert.equal(air.mesh.geometry, geometry);
  assert.ok(air.mesh.visible);
  cinema.end();
  assert.equal(air.mesh.visible, false, "the next frame has no local rider");
  cinema.dispose();
  assert.equal(render.scene.children.length, 0);
});

test("four pods share rumble, rush and opening without layering a thud over the blast", async () => {
  const { REINFORCE_LOOK: look } = await import("../../dist/js/content/fx/reinforce-pod.js");
  const { SupportDeliveriesView } = await import("../../dist/js/view/combat/support-deliveries-view.js");
  const { dropHeight, PodBody } = await import("../../dist/js/view/combat/pod-body.js");
  const { CUE_SOUNDS } = await import("../../dist/js/content/audio/cue-sounds.js");
  const sounds = [], gusts = [], pods = [0, 1, 2, 3].map(slot => ({ slot, at: { x: slot, y: 0, z: 1 }, mine: slot === 2 }));
  const fx = { particles: { gust: at => gusts.push(at.x) }, sparkle() {} };
  const view = { frame: 0, sparkleAt: new THREE.Vector3(), combat: { grenades: { view: { fx, slope() {} } } },
    audio: { heard: at => 1 / (at.x + 1), cue: (name, detail) => sounds.push([CUE_SOUNDS[name].sample, detail?.at.x]) },
    slots: pods.map(() => {
      const body = new THREE.Group();
      const pod = { look, body, doors: [], drawers: [], faces: [], pose: PodBody.prototype.pose };
      return { call, look, pod, body, group: {}, packs: [], stood: 0 };
    }) };
  const draw = (left, stood = 0) => {
    for (const pod of pods) { pod.descent = left / call.castSeconds; pod.stood = stood; }
    SupportDeliveriesView.prototype.update.call(view, pods);
    return view.slots[0].body.position.y;
  };
  assert.equal(call.castSeconds, 5);
  assert.equal(draw(5), 100);
  assert.equal(dropHeight(1), 32, "regular supplies and the preview keep their arc");
  const heights = [];
  for (let i = 99; i >= 0; i--) heights.push(draw(i / 20));
  assert.equal(heights.at(-1), 0);
  assert.ok(heights.every((h, i) => !i || h < heights[i - 1]));
  assert.ok(heights.at(-2) > 3.75, "final 50 ms above 75 m/s");
  draw(0, .06);
  assert.ok(view.slots[0].body.scale.y < look.scale * .7, "compression on impact");
  draw(0, rule.opensAt + .05); draw(0, rule.opensAt + .1);
  assert.deepEqual(gusts, [0, 1, 2, 3]);
  assert.deepEqual(sounds, [["windup", undefined], ["throw", undefined], ["fridgeOpen", 2]]);
  sounds.length = 0;
  for (const pod of pods) pod.mine = false;
  pods.reverse();
  draw(5); draw(.3); draw(0, .4);
  assert.deepEqual(sounds, [["throw", 0]], "catch-up skips expired cues and keeps the nearest audible one");
});
