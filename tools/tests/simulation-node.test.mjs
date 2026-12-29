import assert from "node:assert/strict";
import { test } from "node:test";
import { createSimulation } from "../../dist/js/rules/simulation/create-simulation.js";
import { createContext, random, simulationId } from "../../dist/js/rules/simulation/context.js";
import { PlayerInput } from "../../dist/js/rules/simulation/player-input.js";
import { GameSession } from "../../dist/js/rules/inventory/session.js";
import { hd2FieldDocument } from "../../dist/js/content/maps/mapgen/hd2-field.js";
import { createFieldData } from "../../dist/js/content/maps/map-field-rules.js";
import { WorldQueryRules } from "../../dist/js/rules/game/world-query-rules.js";
import { simulationMap } from "../../dist/js/rules/simulation/worker-protocol.js";
import { createKitSession } from "../../dist/js/rules/simulation/kit-session.js";
import { loadoutWith } from "./lib/field-raid.mjs";
import { readMapDocument } from "../../dist/js/rules/editor/map-document.js";
import { scriptInput, replayScene } from "./simulation-script.mjs";
import { loadPhysics } from "../../dist/js/engine/physics.js";
import { hypot } from "../../dist/js/engine/lib/math/hypot.js";
// As raid launch and the worker do: the raid's physics world from its first frame.
await loadPhysics();
// The browser recordings ran the bundle, whose every Math.hypot is the
// engine's (build.mjs injects it); the native one differs in the last bit, and
// a last bit can turn a path search or a push budget another way.
Math.hypot = hypot;

test("600 TPS input frames on a replayed session", async () => {
  const fixture = replayScene(), name = fixture.map.id;
  const play = () => createSimulation({ ...structuredClone(fixture),
    session: new GameSession({ snapshot:structuredClone(fixture.session) }) });
  const sim = play(), replay = play();
  await Promise.all([sim.ready, replay.ready]);
  try {
    for (const actor of [...sim.players, ...sim.ai.enemies]) {
      assert.equal(actor.view, undefined);
      assert.equal(actor.model, undefined);
      assert.equal(actor.root, undefined);
    }
    let maxError = 0;
    const actions = { walk: false, aim: false, fire: false, reload: false, crouch: false, roll: false };
    for (let i = 0; i < 600; i++) {
      scriptInput(sim, i);
      scriptInput(replay, i);
      const actual = sim.step(1 / 60), copy = replay.step(1 / 60);
      const expected = { rows:copy.snapshot.data, types:copy.events.map(e=>e.type) };
      actions.walk ||= sim.player.lastMovement > 0; actions.aim ||= sim.player.aiming;
      actions.fire ||= actual.events.some(e => e.type === "weapon.fire");
      actions.reload ||= sim.combat.active?.runtime.reloading;
      actions.crouch ||= sim.player.crouched; actions.roll ||= sim.player.rolling;
      assert.equal(actual.snapshot.data.length, expected.rows.length, `frame ${i} row count`);
      for (let j = 0; j < expected.rows.length; j++) {
        const error = Math.abs(actual.snapshot.data[j] - expected.rows[j]);
        maxError = Math.max(maxError, error);
        assert.ok(error <= 1e-6, `frame ${i}, offset ${j}: ${actual.snapshot.data[j]} != ${expected.rows[j]}`);
      }
      assert.deepEqual(actual.events.map(e => e.type), expected.types, `frame ${i} ordered events`);
    }
    for (const [action, seen] of Object.entries(actions)) assert.ok(seen, `${name}: script exercised ${action}`);
    Object.assign(sim.commands[0], new PlayerInput(0));
    delete sim.commands[0].aimBeam;
    sim.step(1 / 60); // An idle input record needs neither camera nor view.
    sim.step(1 / 60);
    const grenades = sim.combat.grenades;
    assert.equal(grenades.ready, true);
    sim.context.run(() => { grenades.hold("grenade", "trial"); assert.equal(grenades.throw(), true); });
    let exploded = false;
    for (let i = 0; i < 240; i++) {
      // The fuse check, not the fight: whether the scripted player outlives the
      // raid's enemies after frame 600 depends on the recorded population.
      sim.combat.vitals.health = sim.combat.vitals.maxHealth;
      const frame = sim.step(1 / 60);
      exploded ||= frame.events.some(e => e.type === "grenade.explode");
    }
    assert.ok(exploded, "headless Jolt fuse and explosion");
    console.log(`${name}: 600 frames, maximum snapshot error ${maxError}, ordered event types identical`);
  } finally { sim.dispose(); replay.dispose(); }
});

test("raid seed isolation and restored item IDs", () => {
  const a = createContext(7), b = createContext(7), other = createContext(81);
  const sequence = context => context.run(() => Array.from({ length: 20 }, random));
  const expected = sequence(a);
  other.run(() => { for (let i = 0; i < 100; i++) random(); });
  assert.deepEqual(sequence(b), expected);
  a.reserveIds({ equipment: { item: { id: "sim-7-90" } } });
  assert.equal(a.run(simulationId), "sim-7-91");
  assert.equal(a.run(() => { other.run(random); return simulationId(); }), "sim-7-92");
});

test("the procedural field keeps daytime sight and permits healing without bleeding", async t => {
  const doc = readMapDocument(hd2FieldDocument(77));
  const map = createFieldData(doc, () => 0, { deepAt: () => false, deepLevelAt: () => undefined, slowZones: [] }, {
    patrols: [], loot: [], exits: [],
  });
  const session = createKitSession(map.id,loadoutWith("tt33"));
  session.worldMinutes = 23 * 60;
  session.equipment.primary = null;
  session.bleeding = 0.7;
  const sim = createSimulation({ map: simulationMap(map), world: new WorldQueryRules(map), session });
  t.after(() => sim.dispose());
  await sim.ready;
  assert.equal(sim.combat.active.runtime.rules.cycle, 60 / 400);
  const vitals = sim.player.vitals;
  assert.equal(session.bleeding, 0);
  assert.equal(vitals.bleedTime, 0);
  assert.equal(session.clockHour, 12.5);
  session.advanceClock(24 * 120);
  sim.visionRules.update();
  assert.equal(sim.visionRules.daylight, 1);
  assert.equal(sim.visionRules.range, Math.hypot(map.width, map.depth));

  vitals.random = () => 0;
  assert.ok(vitals.hurt(15, false, 2) > 0);
  assert.ok(vitals.hurt(15, false, null, false, true) > 0);
  assert.equal(vitals.bleeding, 0);
  const enemy = sim.ai.spawn({ role: "guard", points: [[0, 0]] });
  assert.equal(enemy.vitals.bleedingEnabled, false);
  assert.ok(enemy.takeDamage(5, false, 2) > 0);
  assert.equal(enemy.vitals.bleeding, 0);
  const hurt = vitals.health;
  assert.ok(sim.player.useItem("marshmallowBite"));
  vitals.update(5);
  assert.ok(vitals.health > hurt);
  assert.equal(vitals.health, vitals.maxHealth);

  session.extract();
  assert.equal(session.clockHour, 23);
  session.advanceClock(120);
  assert.equal(session.clockHour, 0);
});

test("the procedural field map toggles on Tab and enemies walk without dropping loot", async t => {
  const doc = hd2FieldDocument(77);
  assert.ok(doc.entities.every(entity => entity.kind !== "loot"));
  const map = createFieldData(doc, () => 0, { deepLevelAt: () => undefined, slowZones: [] }, {
    patrols: [{ role: "guard", points: [[10, 0]] }],
    loot: [{ x: 0, z: 0, table: "supplies" }],
    exits: [],
  });
  const session = new GameSession({ ephemeral: true });
  session.startRaid(map.id);
  const sim = createSimulation({ map: simulationMap(map), world: new WorldQueryRules(map), session });
  t.after(() => sim.dispose());
  await sim.ready;
  const input = sim.commands[0], dt = 1 / 60;
  const mapEvents = () => sim.step(dt).events.filter(e => e.type === "mission.map").map(e => e.values.open);
  input.active = true;
  input.pressed.add("Tab");
  assert.deepEqual(mapEvents(), [1], "a tap between frames opens the field map");
  assert.equal(sim.mission.mapOpen, true);
  assert.deepEqual(mapEvents(), [], "releasing the key leaves the map open");
  input.pressed.add("Tab");
  assert.deepEqual(mapEvents(), [0]);
  input.pressed.add("KeyM");
  assert.deepEqual(mapEvents(), []);

  const [guard] = sim.ai.enemies;
  const runner = sim.ai.spawn({ role: "guard", points: [[10, 5]], profile: { locomotion: "runner" } });
  const jumper = sim.ai.spawn({ role: "guard", points: [[10, -5]], profile: { locomotion: "jumper" } });
  for (const enemy of [guard, runner, jumper]) {
    enemy.state = "combat";
    enemy.combatPlayer = sim.player;
    enemy.threat.lastEvidenceAt = enemy.clock;
    enemy.thinkDelay = 1;
    enemy.navigator.path = [{ x: 18, z: enemy.position.z }];
    sim.context.run(() => enemy.update(dt, sim.player, sim.ai.sight, sim.ai.sounds, []));
    assert.ok(Math.abs(enemy.actualMovementSpeed - enemy.profile.chase) < 1e-6);
  }
  assert.ok(guard.combatAdvance, "TPS guards can advance in combat");
  const scriptedDrop = sim.ai.spawn({ role: "guard", points: [[7, 0]], profile: { drops: [["medkit", 1]] } });
  sim.context.run(() => {
    for (const target of [guard, scriptedDrop])
      sim.combat.damage.deal({ target, raw: 999, armorless: true, source: sim.player });
  });
  sim.step(dt);
  assert.ok(!guard.alive && !scriptedDrop.alive);
  assert.deepEqual(Object.keys(session.raid.containers), []);
  assert.deepEqual(sim.inventory.inReach(), []);
  sim.context.run(() => sim.combat.fall());
  assert.equal(session.persistentContainers, undefined);
});
