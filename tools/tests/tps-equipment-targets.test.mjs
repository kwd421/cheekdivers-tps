import assert from "node:assert/strict";
import { test } from "node:test";
import { at, dt, enemyRules, raid, types } from "./lib/field-raid.mjs";
import { SHOULDER, unitRow } from "./lib/tps-unit.mjs";
import { FIELD_DRONES } from "../../dist/js/content/maps/mapgen/field-combat.js";
import { WorkerViewState } from "../../dist/js/rules/simulation/worker-state.js";
import { combatTargets, equipmentTargets } from "../../dist/js/rules/ai/system-players.js";
import { createSimulation } from "../../dist/js/rules/simulation/create-simulation.js";
import { WorldQueryRules } from "../../dist/js/rules/game/world-query-rules.js";

async function deployed(t, kind = "grandeurDrop", colliders = [], z = 15) {
  const sim = await raid(t, { id: SHOULDER, weapon: "carbine", colliders });
  sim.combat.vitals.minHealth = 1;
  const calls = sim.combat.supportCalls;
  assert.notEqual(calls.cast(kind, { x: 0, z }), false);
  for (let i = 0; i < 12 * 60; i++) sim.step(dt);
  const { vehicles, dynamic } = sim.ai.world;
  const vehicle = vehicles.find(v => v.deployCall === kind);
  const body = vehicle?.collider ?? dynamic.find(r => r.deployCall === kind && !r.disabled);
  assert.ok(body && !body.disabled && body.hp > 0);
  return { sim, body, vehicle };
}
function guard(sim, unit) {
  return sim.ai.spawn({ role: "guard", profile: unitRow(unit), points: [[0, 0], [0, 3]] });
}

test("an exposed player is seen all around through 10 m, including behind a turret, only on the shoulder field", async t => {
  for (const id of [SHOULDER, "fixture"]) {
    const sim = await raid(t, { id });
    for (const unit of ["trooper", "carrier"]) {
      const enemy = at(sim, { role: "guard", profile: unitRow(unit, id) }, unit === "carrier" ? 40 : 0, 0);
      enemy.face(0);
      if (enemy.rangeAttack.gun) enemy.viewYaw = enemy.rangeAttack.gun.yaw = 0;
      const { x, y } = enemy.position, around = id === SHOULDER;
      const sees = (dx, dy, dz) => enemy.sightGeometry({ position: { x: x + dx, y: y + dy, z: dz } }).inside;
      assert.equal(sees(0, 0, -10), around, unit);
      assert.equal(sees(0, 0, -10.01), false, unit);
      assert.equal(sees(0, 1, -10), false, unit);
      if (unit === "trooper") assert.equal(sees(10, 0, 0), around);
      assert.equal(enemy.sightGeometry({ position: { x, y, z: -8 }, equipmentAim: {} }).inside, false);
      sim.player.place(x, y, -8);
      enemy.observe(sim.player, sim.ai.sight, sim.ai.sounds, dt);
      assert.equal(enemy.canSee, around, unit);
      assert.equal(enemy.state, around ? "combat" : "patrol");
    }
  }
});

test("a step behind a wall is a captured clue, even when a different player is nearest", async t => {
  const wall = { x: 0, z: -3, w: 80, d: .6, minY: 0, maxY: 7, kind: "wall" };
  const sim = await raid(t, { id: SHOULDER, players: [{}, {}, {}, {}], colliders: [wall] });
  const enemy = guard(sim, "trooper"), { players, sounds } = sim.ai;
  enemy.face(0);
  players.forEach((p, i) => p.place(i * 1.5, .045, -5));
  const runner = players[3];
  sounds.emit(runner.position, 7, "footstep", runner);
  runner.place(15, .045, -5);
  sim.step(dt);
  assert.equal(enemy.suspiciousPoint?.x, 4.5);
  assert.equal(enemy.state, "investigate");
  assert.ok(!enemy.canSee && !enemy.combatPlayer && !enemy.threat.combatCertain);
  for (let i = 0; i < 90; i++) {
    const frame = sim.step(dt);
    assert.equal(types(frame, "tracer.begin").length, 0);
    assert.ok(!enemy.canSee && !enemy.hasFiringSight(players[0], sim.ai.sight));
  }
});

test("after losing sight, a second player's noise moves the search, without granting aim or prolonging combat", async t => {
  const wall = { x: 0, z: -3, w: 80, d: .6, minY: 0, maxY: 7, kind: "wall" };
  const sim = await raid(t, { id: SHOULDER, players: [{}, {}], colliders: [wall] });
  const enemy = guard(sim, "trooper"), { players, sounds } = sim.ai;
  players[0].place(0, .045, 12);
  players[1].place(7, .045, -9);
  sim.step(dt);
  assert.ok(enemy.canSee && enemy.focusPlayer === players[0]);
  const until = enemy.threat.combatUntil;
  players[0].place(0, .045, -6);
  sounds.emit(players[1].position, 15, "footstep", players[1]);
  players[1].place(14, .045, -9);
  for (let i = 0; i < 30; i++) {
    assert.equal(types(sim.step(dt), "tracer.begin").length, 0);
    assert.ok(!enemy.canSee);
  }
  assert.equal(enemy.lastSeen.z, 12);
  assert.equal(enemy.combatTarget.x, 7);
  assert.equal(enemy.threat.combatUntil, until);
});

test("a tank turns toward a heard engine behind it, without firing blind or freezing", async t => {
  const sim = await raid(t, { id: SHOULDER });
  const enemy = guard(sim, "carrier");
  enemy.face(0);
  enemy.viewYaw = enemy.rangeAttack.gun.yaw = 0;
  sim.player.place(0, .045, -11);
  sim.ai.sounds.emit(sim.player.position, 12, "vehicle", sim.player);
  sim.player.place(0, .045, -70);
  for (let i = 0; i < 6 * 60; i++) {
    assert.equal(types(sim.step(dt), "tracer.begin").length, 0);
    assert.ok(!enemy.canSee && !enemy.threat.combatCertain);
  }
  assert.ok(!enemy.lookAtSound && enemy.position.z < -.5, `hull at ${enemy.position.z}, facing ${enemy.yaw}`);
  assert.ok(Math.abs(enemy.viewYaw) > 1, "the turret follows the turn");
});

test("a fourth player's truck makes motor and horn clues, never driving footsteps, then is seen from behind", async t => {
  const sim = await raid(t, { id: SHOULDER, players: [{}, {}, {}, {}] });
  const truck = sim.query.vehicles.find(v => v.deployCall === "truckDrop");
  assert.ok(sim.combat.supportCalls.cast("truckDrop", { x: 0, z: 15 }));
  for (let i = 0; i < 720; i++) sim.step(dt);
  sim.ai.decisionPolicy = "scheduled";
  const driver = sim.playerStates[3];
  sim.ai.players.forEach(p => p.place(100, .045, -60));
  driver.runtime.stepIn(truck);
  driver.input.active = truck.engineOn = true;
  truck.noiseClock = 1;
  const place = distance => {
    const e = at(sim, { role: "scav", profile: unitRow("trooper") }, truck.x, truck.z + distance);
    e.face(0);
    e.thinkDelay = .4;
    return e;
  };
  const motor = place(11), horn = place(23);
  sim.step(dt);
  assert.equal(motor.state, "investigate");
  assert.equal(horn.state, "patrol");
  driver.input.keys.add("KeyT");
  sim.step(dt);
  assert.equal(horn.state, "investigate");
  driver.input.keys.delete("KeyT");
  const near = place(8);
  near.thinkDelay = 0;
  driver.input.keys.add("KeyW");
  const start = truck.z;
  for (let i = 0; i < 72; i++) {
    const frame = sim.step(dt);
    assert.ok(!types(frame, "ai.sound").some(event => event.kind === "footstep"));
    if (!i) assert.ok(near.canSee && near.focusPlayer === driver.player && near.lastSeen.body);
  }
  assert.ok(truck.z > start + .5);
  assert.ok(motor.canSee && motor.focusPlayer === driver.player);
  assert.equal(motor.navigator.failedPaths, 0);
});

test("a passing car is picked up behind a scheduled guard even in a field with 125 enemies", async t => {
  const { sim, vehicle } = await deployed(t);
  sim.ai.decisionPolicy = "scheduled";
  sim.runtime.stepIn(vehicle);
  sim.player.input.active = vehicle.engineOn = true;
  sim.player.input.keys.add("KeyW");
  const member = { role: "scav", profile: unitRow("trooper") };
  for (let i = 0; i < 124; i++) at(sim, member, -120, -125 + i * 2);
  const observer = at(sim, member, -8, 88);
  observer.face(-Math.PI / 2);
  let observedAt = 0;
  for (let i = 0; i < 700 && vehicle.z < 101; i++) {
    sim.step(dt);
    if (observer.canSee && !observedAt) observedAt = vehicle.z;
  }
  assert.ok(vehicle.speed > 20 && vehicle.z > 100, `crossed at ${vehicle.speed} m/s`);
  assert.ok(observedAt > 75 && observedAt < 101, `first seen at z=${observedAt}`);
  assert.ok(sim.ai.enemies.slice(0, 124).every(e => e.remoteIdle && !e.sourceNotice.noticed));
});

test("a report starts pursuit, but music waits for visual contact", async t => {
  for (const unit of ["trooper", "carrier", "airDrone"]) {
    const sim = await raid(t, { id: SHOULDER }), worker = new WorkerViewState(sim);
    const member = unit === "airDrone" ? FIELD_DRONES.members[0] : { role: "guard", profile: unitRow(unit) };
    const enemy = at(sim, member, 0, -60);
    enemy.face(0);
    const check = spotted => {
      for (let i = 0; i < 15; i++) sim.step(dt);
      assert.equal(sim.player.inBattle, spotted, unit);
      assert.equal(worker.fill().inBattle, spotted, unit);
    };
    enemy.noticeThreat({ x: 0, y: 1, z: 0 }, "reported", false);
    check(false);
    assert.equal(enemy.state, "combat");
    sim.player.place(0, .045, -40);
    check(true);
    sim.player.place(110, .045, 0);
    check(false);
  }
});

for (const unit of ["trooper", "carrier"]) {
  test(`${unit} shoots the empty car only until the more distant player comes into range`, async t => {
    const { sim, body } = await deployed(t);
    sim.player.place(10, .045, 37);
    const enemy = guard(sim, unit), hp = body.hp;
    for (let i = 0; i < 4 * 60 && body.hp === hp; i++) sim.step(dt);
    assert.equal(enemy.focusPlayer?.damageBody === body, true);
    assert.equal(sim.player.inBattle, true, "the nearby car is taking fire");
    assert.ok(body.hp < hp, "the car actually takes the shot or the shell's blast");
    assert.ok(enemy.sightGeometry(sim.player).inside && enemy.sightExposure(sim.player, sim.ai.sight) > 0);
    sim.player.place(7, .045, 20);
    for (let i = 0; i < 2 * 60 && enemy.focusPlayer !== sim.player; i++) sim.step(dt);
    assert.ok(enemy.canSee && enemy.focusPlayer === sim.player);
    assert.equal(sim.player.inBattle, true);
  });

  test(`${unit} passes over closer equipment behind a wall even when the player leaves`, async t => {
    const wall = { x: 0, z: 7, w: 3, d: .6, minY: 0, maxY: 5, kind: "wall" };
    const { sim, body } = await deployed(t, "grandeurDrop", [wall]);
    sim.player.place(8, .045, 20);
    const enemy = guard(sim, unit);
    for (let i = 0; i < 30; i++) sim.step(dt);
    assert.ok(enemy.canSee && enemy.focusPlayer === sim.player);
    sim.player.place(50, .045, -40);
    for (let i = 0; i < 60; i++) sim.step(dt);
    assert.ok(!enemy.canSee && enemy.focusPlayer?.damageBody !== body);
    assert.equal(sim.player.inBattle, false);
  });
}

test("an autonomous mortar lock reaches the listeners within 50 m, independently of its caller", async t => {
  const sim = await raid(t, { id: SHOULDER, players: [{}, {}, {}, {}] });
  const workers = sim.ai.players.map((_, i) => new WorkerViewState(sim, i, true));
  const hear = () => workers.map(worker => worker.fill().inBattle);
  assert.notEqual(sim.combat.supportCalls.cast("carrotMortar", { x: 0, z: 15 }), false);
  for (let i = 0; i < 720; i++) sim.step(dt);
  const mortar = sim.ai.world.dynamic.find(r => r.deployCall === "carrotMortar" && !r.disabled);
  const spots = [-65, -50, 8, 50.1];
  sim.ai.players.forEach((p, i) => p.place(mortar.x + spots[i], .045, mortar.z));
  sim.step(dt);
  assert.deepEqual(hear(), [false, false, false, false]);
  const enemy = guard(sim, "trooper");
  enemy.frozen = true;
  for (let i = 0; i < 12; i++) sim.step(dt);
  assert.ok(mortar.aimTime > 0 && !enemy.canSee);
  assert.deepEqual(hear(), [false, true, true, false]);
  sim.context.run(() => sim.combat.cover.damage(mortar, mortar.hp));
  sim.step(dt);
  assert.deepEqual(hear(), [false, false, false, false]);
});

test("a deployed mortar is a target even after the caller leaves, and destruction releases the target", async t => {
  const { sim, body } = await deployed(t, "carrotMortar", [], 20);
  sim.player.place(120, .045, -80);
  const enemy = guard(sim, "carrier"), hp = body.hp;
  for (let i = 0; i < 4 * 60 && body.hp === hp; i++) sim.step(dt);
  assert.ok(!enemy.remoteIdle && enemy.canSee && enemy.focusPlayer?.damageBody === body && body.hp < hp);
  assert.equal(sim.player.inBattle, false);
  assert.ok(enemy.lastSeen.body && !("sentryOwner" in enemy.lastSeen.body));
  assert.doesNotThrow(() => JSON.stringify(enemy.lastSeen));
  sim.context.run(() => sim.combat.cover.damage(body, hp));
  sim.player.place(4, .045, 18);
  for (let i = 0; i < 60; i++) sim.step(dt);
  assert.ok(body.disabled && enemy.canSee && enemy.focusPlayer === sim.player);
});

test("a tank must see the vehicle and close to gun range before firing", async t => {
  const { sim, body } = await deployed(t, "grandeurDrop", [], 38);
  sim.player.place(120, .045, -80);
  const enemy = guard(sim, "carrier"), hp = body.hp;
  for (let i = 0; i < 40; i++) sim.step(dt);
  assert.ok(!enemy.canSee && !enemy.focusPlayer?.equipmentAim, "outside quiet sight");
  enemy.noticeThreat({ x: 0, y: .8, z: 38 }, "reported", false);
  for (let i = 0; i < 6 * 60 && body.hp === hp; i++) sim.step(dt);
  assert.ok(body.hp < hp && body.z - enemy.position.z <= 35);
  assert.equal(enemy.navigator.failedPaths, 0);
  const near = await deployed(t, "grandeurDrop", [], 4.5);
  near.sim.player.place(120, .045, -80);
  const close = guard(near.sim, "carrier"), full = near.body.hp;
  for (let i = 0; i < 4 * 60; i++) near.sim.step(dt);
  assert.ok(close.canSee && close.focusPlayer?.damageBody === near.body);
  assert.equal(near.body.hp, full, "inside the cannon's minimum range");
});

test("a tank tracks a nearby operator instead of driving into the workstation", async t => {
  const sim = await raid(t, { id: SHOULDER });
  sim.player.place(0, .045, 4.8);
  const enemy = guard(sim, "carrier");
  for (let i = 0; i < 180; i++) sim.step(dt);
  assert.ok(enemy.canSee && enemy.state === "combat");
  assert.ok(Math.abs(enemy.position.z) < .1, "the operator is already inside the cannon's blind spot");
  assert.ok(Math.abs(sim.player.position.z - 4.8) < .1, "the hull did not push the operator off the grip");
  sim.player.place(0, .045, 16);
  for (let i = 0; i < 60; i++) sim.step(dt);
  assert.ok(enemy.rangeAttack.preparing, "the same target is back in range");
});

test("a tank selects the nearest exposed player beyond its minimum range", async t => {
  const wall = { x: 0, z: 6, w: 2, d: .6, minY: 0, maxY: 5, kind: "wall" };
  const sim = await raid(t, { id: SHOULDER, players: [{}, {}, {}, {}], colliders: [wall] });
  const enemy = guard(sim, "carrier"), { players } = sim.ai;
  players[0].place(3, .045, 3);
  players[1].place(0, .045, 11);
  players[2].place(7, .045, 16);
  players[3].place(-8, .045, 20);
  sim.step(dt);
  assert.ok(enemy.canSee && enemy.focusPlayer === players[2]);
});

test("four players retain priority over closer equipment after the host falls", async t => {
  const map = { id: SHOULDER, enemyRules, width: 160, depth: 160, spawn: { x: 0, z: 0 }, height: () => 0,
    patrols: [], exits: [{ id: "pad", type: "free", name: "pad", x: 0, z: 0 }] };
  const sim = createSimulation({ map, world: new WorldQueryRules(map), players: Array.from({ length: 4 }, () => ({})) });
  t.after(() => sim.dispose());
  await sim.ready;
  const step = frames => { for (let i = 0; i < frames; i++) sim.step(dt); };
  const vehicle = sim.ai.world.vehicles.find(v => v.deployCall === "grandeurDrop");
  assert.notEqual(sim.combat.supportCalls.cast("grandeurDrop", { x: 0, z: 16 }), false);
  step(720);
  const enemy = guard(sim, "trooper"), { players } = sim.ai;
  const workers = players.map((_, i) => new WorkerViewState(sim, i, true));
  const check = expected => {
    assert.deepEqual(players.map(p => p.inBattle), expected);
    assert.deepEqual(workers.map(w => w.fill().inBattle), expected);
  };
  players[0].place(4, .045, 11);
  players[1].place(6, .045, 21);
  players[2].place(-4, .045, 19);
  players[3].place(-6, .045, 24);
  step(30);
  assert.ok(enemy.focusPlayer === players[0]);
  players[2].place(2, .045, 8);
  step(20);
  assert.ok(enemy.focusPlayer === players[2]);
  check([true, true, true, true]);
  sim.playerStates[2].combat.vitals.health = 0;
  sim.playerStates[0].combat.vitals.health = 0;
  const hp = vehicle.collider.hp;
  step(30);
  assert.ok(players[0].dead && players[2].dead && sim.ai.activePlayers.length === 2);
  assert.ok(enemy.focusPlayer === players[1] && vehicle.collider.hp === hp);
  check([false, true, false, true]);
  // Stay outside reach even as the trooper walks forward during recovery.
  players[1].place(10, .045, 58);
  players[3].place(-10, .045, 75);
  for (let i = 0; i < 6 * 60 && vehicle.collider.hp === hp; i++) step(1);
  assert.ok(enemy.focusPlayer?.damageBody === vehicle.collider && vehicle.collider.hp < hp);
  check([false, true, false, false]);
  sim.playerStates[1].runtime.stepIn(vehicle, 1);
  step(30);
  assert.ok(enemy.focusPlayer === players[1] && players[1].vehicle === vehicle);
  check([false, true, false, false]);
  sim.combat.shotResolution.fellEnemy(enemy);
  step(1);
  check([false, false, false, false]);
});

test("only deployed, intact, unattended vehicles and sentries add equipment to the normal target list", () => {
  const body = { x: 0, z: 0, minY: 0, maxY: 2, hp: 1000 };
  const deployed = { deployCall: "truckDrop", collider: body };
  const neutral = { collider: { ...body } };
  const gear = equipmentTargets({ vehicles: [deployed, neutral], dynamic: [
    { ...body, deployCall: "sandbag" }, { ...body, deployCall: "resupply" }, { ...body, deployCall: "cannaCannon" },
    { ...body, breakable: { hp: 100 } },
  ] });
  const player = { position: { x: 10, y: 0, z: 10 } };
  const count = () => combatTargets(gear, [player]).length;
  assert.equal(count(), 2);
  for (const key of ["occupied", "broken", "stowed", "carried"]) {
    deployed[key] = true;
    assert.equal(count(), 1, key);
    deployed[key] = false;
  }
  body.hp = 0;
  assert.equal(count(), 1);
});
