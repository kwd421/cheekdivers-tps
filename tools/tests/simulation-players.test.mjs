import assert from "node:assert/strict";
import { GameSession } from "../../dist/js/rules/inventory/session.js";
import { createItem } from "../../dist/js/rules/inventory/items.js";
import { test } from "node:test";
import { createKitSession } from "../../dist/js/rules/simulation/kit-session.js";
import { createSimulation } from "../../dist/js/rules/simulation/create-simulation.js";
import { createFrameInput } from "../../dist/js/rules/simulation/frame-input.js";
import { PlayerInput } from "../../dist/js/rules/simulation/player-input.js";
import { WorldQueryRules } from "../../dist/js/rules/game/world-query-rules.js";
import { CoopFrames } from "../../dist/js/rules/simulation/coop-frames.js";
import { CoopWire } from "../../dist/js/rules/simulation/coop-wire.js";
import { CoopReplica } from "../../dist/js/view/net/coop-replica.js";
import { ViewEvents } from "../../dist/js/rules/simulation/view-events.js";
import { WorkerViewState } from "../../dist/js/rules/simulation/worker-state.js";
import { ACTOR_ROW } from "../../dist/js/rules/simulation/actor-snapshot.js";
import { traversalFrozen } from "../../dist/js/rules/game/traversal-runtime.js";
import { close, dt, raid, loadoutWith, types } from "./lib/field-raid.mjs";
import { duel } from "./lib/tps-unit.mjs";
test("waiting for reinforcement cancels personal work but keeps the raid and shuttle running", async t => {
  const dt = 1 / 60;
  for (const [size, fallen] of [[1, [0]], [2, [0]], [2, [1]], [2, [0, 1]], [4, [3]]]) {
    const map = { id: "shoulder-random", width: 80, depth: 80, height: () => 0, spawn: { x: 0, z: 0 },
      mission: { transmit: true, objective: { x: 0, z: 0 } },
      patrols: [{ role: "guard", points: [[10, 0], [25, 0]] }], supportCalls: ["reinforce"],
      exits: [{ id: "pad", type: "free", name: "출구", x: 0, z: 0 }] };
    const sim = createSimulation({ map, world: new WorldQueryRules(map), players: Array.from({ length: size }, () => ({})) });
    t.after(() => sim.dispose());
    await sim.ready;
    const [guard] = sim.ai.enemies, own = sim.playerStates[fallen[0]];
    const view = new WorkerViewState(sim, own.index, size > 1);
    sim.step(dt);
    own.mission.transmit();
    sim.step(dt);
    assert.ok(view.fill().combat.channel?.remaining > 0);
    for (const i of fallen) sim.playerStates[i].combat.vitals.health = 0;
    sim.step(dt);
    if (size === 1) {
      const pausedAt = guard.clock;
      for (const _ of sim.steps(dt, { paused: true })) {}
      assert.equal(guard.clock, pausedAt);
      assert.equal(sim.deliveries.active.length, 0);
    }
    sim.step(dt);
    assert.equal(own.mission.channel, null);
    assert.equal(view.fill().combat.channel, null);
    assert.ok(!own.session.raid.transmitted);
    const start = guard.clock, x = guard.position.x, elapsed = own.session.raid.elapsed;
    own.mission.waitForExit(own.mission.exits[0], true);
    own.mission.channel.remaining = .5;
    for (let i = 0; i < 90; i++) sim.step(dt);
    assert.ok(Math.abs(guard.clock - start - 1.5) < 1e-6 && guard.position.x > x);
    const alive = sim.playerStates.filter(s => !s.player.dead);
    assert.ok(alive.length ? alive.some(s => s.player === guard.focusPlayer) : guard.focusPlayer === undefined);
    assert.ok(own.player.dead && !own.input.active && own.session.raid);
    assert.ok(Math.abs(own.session.raid.elapsed - elapsed - 1.5) < 1e-6);
    assert.equal(own.mission.channel.remaining, 0, "the shuttle landed but the rider cannot board");
    if (size > 1) assert.ok(own.visibleEnemies.has(guard.id));
    const raid = { player: own.player, combat: view.fill().combat, coop: size > 1 };
    assert.equal(traversalFrozen(raid), false);
    raid.paused = true;
    assert.equal(traversalFrozen(raid), size === 1);
    assert.equal(sim.deliveries.active.length, size === fallen.length ? size : 0);
  }
});
test("the first solo and guest reinforcement frames restore full health and clear bleeding", async t => {
  const health = state => [state.combat.dead, state.vitals.health, state.vitals.maxHealth, state.sessionFrame.health, state.sessionFrame.bleeding];
  for (const count of [1, 4]) {
    const map = { id: "shoulder-random", width: 80, depth: 80, height: () => 0, spawn: { x: 0, z: 0 }, supportCalls: ["reinforce"] };
    const sim = createSimulation({ map, world: new WorldQueryRules(map), players: Array.from({ length: count }, () => ({})) });
    t.after(() => sim.dispose());
    await sim.ready;
    const rider = sim.playerStates.at(-1), { combat, session } = rider;
    session.bleeding = combat.vitals.bleeding = 1;
    combat.vitals.health = 0;
    sim.step(dt);
    assert.equal(session.health, 0);
    if (count > 1) assert.ok(sim.combat.supportCalls.cast("reinforce", { x: 15, z: 0 }));
    const frames = new CoopFrames(sim), wire = new CoopWire();
    let shown, first, frame = 0;
    const send = ({ index, buffer, size }) => {
      const bytes = new Uint8Array(buffer);
      if (index === rider.index && bytes[0] === 1) {
        const { state, events } = wire.decode(bytes, size);
        if (events.some(e => e.type === "death.clear")) shown = health(state);
      }
      frames.release(index, buffer);
    };
    for (let i = 0; i < 650; i++) {
      sim.step(dt);
      if (combat.reinforcing?.boarded || !combat.dead) frames.tick(frame++, dt, [], send);
      if (!combat.dead && !first) {
        first = health(new WorkerViewState(sim, rider.index, count > 1).fill());
        assert.equal(sim.snapshot.data[rider.index * ACTOR_ROW.length + ACTOR_ROW.health], 100);
      }
      if (first && (count === 1 || shown)) break;
    }
    assert.deepEqual(first, [false, 100, 100, 100, 0]);
    if (count > 1) assert.deepEqual(shown, first);
  }
});

test("each guest sees both melee starts, only the attacked guest takes the shield push", async t => {
  const players = Array.from({ length: 4 }, () => ({ session: createKitSession("shoulder-random", loadoutWith("pistol")) }));
  const { sim, enemy } = await duel(t, "shieldbearer", 0, -1.2, { players });
  for (const { player, index } of sim.playerStates) player.place(index === 2 ? 0 : 8 + 2 * index, 0, 0);
  const frames = new CoopFrames(sim), wires = players.map(() => new CoopWire()), received = players.map(() => []);
  const send = ({ index, buffer, size }) => {
    const bytes = new Uint8Array(buffer);
    if (bytes[0] === 1) {
      const { events, state } = wires[index].decode(bytes, size);
      for (const { type, actor, values } of events) if (type === "actor.animation" && values.signal === "melee") {
        received[index].push([actor, values.lead, values.kind]);
        if (values.kind) assert.equal(state.players[3].weapon, values.kind);
      }
    }
    frames.release(index, buffer);
  };
  frames.tick(0, 0, [], send);
  const ally = sim.playerStates[3];
  ally.session.equipment.melee = { kind: "dianaAxe", id: "axe" };
  ally.combat.holdMelee();
  ally.input.active = true;
  ally.input.buttons.add(0);
  for (let i = 1; i <= 43; i++) { sim.step(dt); frames.tick(i, dt, [], send); }
  for (const starts of received.slice(1)) assert.deepEqual(starts, [
    [enemy.id, .4, undefined], [ally.player.eventActor, .34, "dianaAxe"],
  ]);
  for (const { player, combat, index } of sim.playerStates) {
    close(player.position.z, index === 2 ? 1.5 : 0);
    assert.equal(combat.vitals.health, index === 2 ? 980 : 1000);
  }
});

test("V strikes with the drawn gun once on its contact frame, without firing or holstering", async t => {
  for (const weapon of ["carbine", "polanMusket"]) {
    const sim = await raid(t, { id: "shoulder-random", weapon });
    const { combat, input, player } = sim.playerStates[0];
    input.active = true;
    for (let i = 0; i < 60; ++i) sim.step(dt);
    const gun = combat.active, loaded = gun.instance.rounds;
    assert.equal(gun.instance.kind, weapon);
    input.pressed.add("KeyV");
    const start = sim.step(dt);
    assert.deepEqual(types(start,"actor.animation").filter(e => e.signal === "melee").map(e => e.kind), [weapon]);
    const strike = combat.melee.strike;
    assert.equal(strike.cue, weapon === "carbine" ? "punch" : "blade");
    let hits = 0;
    for (let i = 1; i <= 32; ++i) {
      input.buttons.add(0);
      const frame = sim.step(dt);
      assert.equal(combat.active, gun);
      assert.equal(gun.instance.rounds, loaded);
      if (types(frame,"melee.strike").length) {
        ++hits;
        assert.equal(i, Math.ceil(strike.land/dt));
        close(player.snapshotPose.upper.strikePhase,1,.06);
      }
    }
    assert.equal(hits,1);
    input.cancelButtons();
    for (let i = 0; i < 30; ++i) sim.step(dt);
    assert.equal(player.snapshotPose.upper.strikePhase, undefined);
    input.pressed.add("KeyV"); sim.step(dt);
    input.pressed.add("Digit0"); sim.step(dt);
    for (let i = 0; i < 25; ++i) assert.equal(types(sim.step(dt),"melee.strike").length, 0);
    input.pressed.add("KeyV"); sim.step(dt);
    assert.ok(combat.fists);
  }
});

test("V near the end of a draw strikes once unless the input expires or is interrupted", async t => {
  for (const interrupt of ["none", "landing", "shove", "early", "holster", "roll", "inactive"]) {
    const sim = await raid(t, { id: "shoulder-random", weapon: "carbine" });
    const { combat, input, player } = sim.playerStates[0];
    input.active = true;
    for (let i = 0; i < 60; ++i) sim.step(dt);
    combat.drawRemaining = interrupt === "early" ? .3 : .067;
    if (interrupt === "landing" || interrupt === "shove")
      player.forced = { seconds: .12, dir: { x: 0, z: 1 }, speed: 1, push: .1, stride: interrupt === "landing" ? .17 : 0 };
    input.pressed.add("KeyV");
    sim.step(dt);
    assert.equal(combat.melee.strike, null);
    if (interrupt === "holster") input.pressed.add("Digit0");
    if (interrupt === "roll") input.pressed.add("Space");
    if (interrupt === "inactive") input.active = false;
    let hits = 0;
    for (let i = 0; i < 60; ++i) {
      hits += types(sim.step(dt), "melee.strike").length;
      input.active = true;
    }
    assert.equal(hits, ["none", "landing"].includes(interrupt) ? 1 : 0, interrupt);
  }
});

test("a flinch preserves a pending punch, but a blast, shove, weapon change or death interrupts it", async t => {
  for (const hit of ["flinch", "blast", "shove", "swap", "death"]) {
    const sim = await raid(t, { id: "shoulder-random" }), { combat, player } = sim;
    combat.holdMelee();
    combat.swing();
    if (hit === "blast") combat.grenades.explode({ x: 0, y: 1, z: 0 }, { radius: 3, damage: 5, tier: 6 });
    else if (hit === "shove") player.forced = { seconds: .1, push: .1, dir: { x: 0, z: 1 }, speed: 6 };
    else if (hit === "swap") combat.equipSlot("sidearm");
    else combat.damage.deal({ target: player, raw: hit === "death" ? 2000 : 5, from: { x: 1, y: 1, z: 1 } });
    let strikes = 0;
    for (let i = 0; i < 20; i++) {
      if (hit === "swap" && i === 5) combat.holdMelee();
      strikes += types(sim.step(dt), "melee.strike").length;
      if (hit === "flinch") assert.equal(combat.action?.name, "punch");
    }
    assert.equal(strikes, hit === "flinch" ? 1 : 0, hit);
  }
});

test("all four players are thrown and each guest receives each impulse once between snapshots", async t => {
  const map = { id: "shoulder-random", spawn: { x: 0, z: 0 }, fullSight: true, width: 100, depth: 100,
    height: () => 0, patrols: [], exits: [], loot: [] };
  const sim = createSimulation({ map, world: new WorldQueryRules(map), players: [{}, {}, {}, {}] });
  t.after(() => sim.dispose());
  await sim.ready;
  const frames = new CoopFrames(sim), players = sim.ai.players, wires = players.map(() => new CoopWire());
  const received = players.map(() => []);
  const send = ({ index, buffer, size }) => {
    const bytes = new Uint8Array(buffer);
    if (bytes[0] === 1) for (const e of wires[index].decode(bytes, size).events) {
      if (e.type === "actor.animation") received[index].push([e.actor, e.values.push?.kind, e.values.signal]);
    }
    frames.release(index, buffer);
  };
  frames.tick(0, 0, [], send);
  sim.events.clear();
  sim.combat.grenades.explode({ x: 0, y: 1, z: 0 }, { radius: 5, damage: 5, tier: 6, falloff: false });
  assert.ok(players.every(p => p.downed && p.vitals.health === 95 && p.forced.speed > 0));
  players[1].signalAnimation("knock", { seconds: .5, push: { kind: "ram", x: 4, y: 2, z: 1 } });
  players[2].signalAnimation("fall", { push: { kind: "ram", x: 1, y: 2, z: 4 } });
  sim.events.emit("actor.animation", "guard", { signal: "fall", animated: true, roll: 0 });
  frames.tick(1, .01, [], send);
  for (let frame = 2; frame <= 3; frame++) { sim.step(.05); frames.tick(frame, .05, [], send); }
  for (const ids of received.slice(1)) assert.deepEqual(ids, [
    ...players.map(p => [p.eventActor, "blast", "knock"]), [players[1].eventActor, "ram", "knock"], [players[2].eventActor, "ram", "fall"],
    ["guard", undefined, "fall"],
  ]);
});

test("one stalled guest resumes with the latest state and one copy of each action in order", async t => {
  const map = { id: "test", spawn: { x: 0, z: 0 }, fullSight: true, width: 100, depth: 100,
    height: () => 0, patrols: [], exits: [], loot: [] };
  const sim = createSimulation({ map, world: new WorldQueryRules(map), players: [{}, {}, {}, {}] });
  t.after(() => sim.dispose());
  await sim.ready;
  const frames = new CoopFrames(sim), sent = [0, 0, 0, 0], bytes = new Uint8Array(65536);
  const guest = Object.assign(Object.create(CoopReplica.prototype), {
    packet: {}, events: new ViewEvents(), wire: new CoopWire(), vehicles: [],
  });
  let lastReliable;
  const send = ({ index, buffer, size }) => {
    if (new Uint8Array(buffer)[0] === 1) {
      sent[index]++;
      if (index === 1) {
        lastReliable = size;
        bytes.set(new Uint8Array(buffer, 0, size));
        guest.receive(bytes, size);
      }
    }
    frames.release(index, buffer);
  };
  frames.tick(0, 0, [], send);
  guest.events.clear();
  for (let frame = 1; frame <= 80; frame++) {
    sim.events.clear();
    sim.events.emit("enemy.flash", "combat", { a: 3, b: frame === 2 ? 0 : frame });
    sim.events.emit("game.aim", "game:1", { x: frame });
    if (frame === 3) sim.events.emit("enemy.flash", "combat", { a: 3, b: Infinity });
    if (frame === 4) sim.events.emit("enemy.warningHide", "combat", { a: 3 });
    if (frame > 4) sim.events.emit("audio.play", "ai", { name: "footstep" });
    if (frame === 51) sim.events.emit("game.say", "game", { text: "test" });
    assert.equal(frames.tick(frame, .05, [0, null, 1, 2], send), false);
  }
  assert.deepEqual(sent, [0, 1, 81, 81]);
  sim.events.clear();
  sim.events.emit("game.aim", "game:1", { x: 81 });
  sim.events.emit("enemy.flash", "combat", { a: 3, b: 0 });
  sim.events.emit("hud.update", "combat:1", {});
  assert.ok(frames.tick(81, .05, [0, 3, 1, 2], send));
  assert.deepEqual(guest.events.records.map(e => e.type), ["enemy.flash", "enemy.flash", "enemy.warningHide", "game.say", "game.aim", "enemy.flash", "hud.update"]);
  assert.equal(guest.events.records[1].values.b, 1);
  assert.equal(guest.events.records[4].values.x, 81);
  assert.equal(guest.wire.frame, 81);
  assert.equal(guest.packet.state.session, null);
  assert.ok(guest.packet.session, "a newer motion packet cannot erase an unapplied inventory snapshot");

  // Vary the number of steps and projectiles before a large unchanged menu.
  // The next packet must retain visual order without retransmitting the menu.
  const rows = Array.from({ length: 100 }, (_, n) => ({ n, cooldown: n + .25 }));
  for (let i = 0; i < 2; i++) {
    guest.events.clear(); sim.events.clear();
    sim.events.emit("game.track", "game:1", {});
    sim.events.emit("game.aim", "game:1", { x: i });
    if (i) {
      sim.events.emit("ai.hearingStep", "ai", { enemy: "guard", distance: .5 });
      sim.events.emit("tracer.move", "combat", { id: 4 });
      sim.events.emit("weapon.flash", "combat:1", { a: 3, b: .1 });
    }
    sim.events.emit("support.update", "combat:1", { b: { rows, casts: [], live: [], fleets: [] } });
    frames.tick(82 + i, .05, [], send);
  }
  assert.deepEqual(guest.events.records.map(e => e.type),
    ["game.aim", "ai.hearingStep", "tracer.move", "weapon.flash", "support.update"]);
  assert.deepEqual(guest.events.records.at(-1).values.b.rows, rows);
  assert.ok(lastReliable < 512, `unchanged menu shifted into the ${lastReliable}-byte update`);
});

test("a guest drawing after two reliable updates can still assemble a newly spawned enemy", async t => {
  const map = { id: "test", spawn: { x: 0, z: 0 }, fullSight: true, width: 100, depth: 100,
    height: () => 0, patrols: [], exits: [], loot: [] };
  const sim = createSimulation({ map, world: new WorldQueryRules(map), seed: 23, players: [{}, {}] });
  t.after(() => sim.dispose());
  await sim.ready;
  const frames = new CoopFrames(sim), receiver = new CoopWire(), bytes = new Uint8Array(65536);
  let last;
  const send = ({ buffer, size }) => {
    bytes.set(new Uint8Array(buffer, 0, size));
    if (bytes[0] === 1) last = receiver.decode(bytes, size);
  };
  frames.tick(0, 0, [], send);
  const enemy = sim.ai.spawn({ role: "dummy", points: [[10, 0]] });
  for (let i = 1; i <= 2; i++) {
    sim.step(1 / 20);
    frames.tick(i, 1 / 20, [], send);
  }
  assert.equal(receiver.frame, 2);
  const data = last.state.actors.at(-1);
  assert.equal(data.id, enemy.id);
  assert.equal(data.route.role, enemy.route.role);
  assert.equal(data.profile.appearance, enemy.profile.appearance);
});

test("two players walk, shoot and continue independently in one raid", async t => {
  const map = { id: "test", spawn: { x: -5, z: 0 }, fullSight: true, width: 100, depth: 100,
    height: () => 0, patrols: [-5, 5].map(x => ({ role: "dummy", points: [[x, -8]] })),
    exits: [], loot: [] };
  const exits = [];
  const sim = createSimulation({ map, world: new WorldQueryRules(map), seed: 23,
    players: [-5,5].map(x => {
      const session = new GameSession();
      session.equipment.sidearm = createItem("pistol");
      return { spawn: { x, z:0 }, session };
    }), onExit: (index, session) => exits.push([index, session]) });
  t.after(() => sim.dispose());
  await sim.ready;
  const [first, second] = sim.playerStates;
  const inputs = [new PlayerInput(0), new PlayerInput(1)];
  for (const [i, input] of inputs.entries()) {
    input.active = true;
    input.movement = { yaw: i ? Math.PI / 2 : 0 };
    input.keys.add(i ? "KeyD" : "KeyW");
    input.frame = { width: i ? 800 : 1600, height: i ? 600 : 900 };
  }
  const dt = 1 / 60;
  for (let i = 0; i < 20; i++) sim.step(dt, inputs);
  assert.ok(first.player.position.z < -.5);
  assert.ok(second.player.position.z < -.5);
  assert.equal(first.input.frame.width, 1600);
  assert.equal(second.input.frame.width, 800);
  assert.equal(first.session.raid.containers, second.session.raid.containers);
  assert.notEqual(first.session.bag, second.session.bag);
  assert.notEqual(first.combat.active.instance, second.combat.active.instance);

  const initialHealth = sim.ai.enemies.map(enemy => enemy.health);
  const shots = new Set(), hits = new Set();
  for (let frame = 0; frame < 160; frame++) {
    for (const [i, input] of inputs.entries()) {
      const { x, y, z } = sim.ai.enemies[i].position;
      input.keys.clear();
      input.pointer.inside = true;
      input.aim = { x, y: y + .85, z, hit: true };
      input.aimBeam = { perspective: false, origin: { x, y: y + 30, z },
        direction: { x: 0, y: -1, z: 0 }, dx: { x: .02, y: 0, z: 0 }, dy: { x: 0, y: 0, z: .02 } };
      input.singleFire = frame % 30 === 0;
    }
    for (const event of sim.step(dt, inputs).events) {
      if (event.type === "weapon.fire") shots.add(event.actor);
      if (event.type === "damage.enemy") hits.add(event.actor);
    }
  }
  assert.deepEqual(shots, new Set(["combat", "combat:1"]));
  assert.deepEqual(hits, shots);
  assert.ok(sim.ai.enemies.every((enemy, i) => enemy.health < initialHealth[i]));

  inputs[1].keys.add("KeyD");
  sim.step(dt, inputs, [{ player: 1, path: "player.toggle", args: ["sprintToggle"] }]);
  assert.equal(first.player.sprintToggle, false);
  assert.equal(second.player.sprintToggle, true);
  first.mission.extract();
  await Promise.resolve();
  assert.deepEqual(exits, [[0, first.session]]);
  assert.equal(first.session.raid, null);
  assert.ok(second.session.raid);
  const before = second.player.position.z;
  inputs[1].keys.add("KeyD");
  for (let i = 0; i < 30; i++) sim.step(dt, inputs);
  assert.ok(second.player.position.z < before - .5);
});

test("full-sight camera culling leaves both players' enemy visibility intact", async t => {
  const map = { id: "test", spawn: { x: 0, z: 0 }, fullSight: true, width: 100, depth: 100,
    height: () => 0, patrols: [{ role: "dummy", points: [[40, 0]] }], exits: [], loot: [] };
  const world = new WorldQueryRules(map);
  world.addCollider({ kind: "wall", x: 20, z: 0, w: 1, d: 10, height: 3 });
  const sim = createSimulation({ map, world, seed: 23,
    players: [{}, { spawn: { x: 38, z: 0 } }] });
  t.after(() => sim.dispose());
  await sim.ready;
  const [enemy] = sim.ai.enemies;
  assert.equal(sim.ai.sight.clear({ x: 0, y: 1.7, z: 0 }, { x: 40, y: 1.7, z: 0 }), false);
  const frame = sim.commands[0].frame = createFrameInput();
  frame.viewportReady = true;
  sim.step(1 / 60);
  assert.equal(enemy.snapshotVisible, false);
  assert.equal(enemy.visibleToPlayer, true);
  assert.ok(sim.playerStates.every(state => state.combat.seesEnemy(enemy)));

  frame.inverseWorld.elements[12] = -enemy.position.x;
  sim.step(1 / 60);
  assert.equal(enemy.snapshotVisible, true, "camera reentry shows the enemy before the next perception tick");
});

test("one call for the whole team, one landing, individual boarding", async t => {
  const map = { id: "test", spawn: { x: 0, z: 0 }, fullSight: true, width: 100, depth: 100,
    height: () => 0, patrols: [], exits: [{ id: "pad", type: "free", name: "출구", x: 0, z: 0 }], loot: [],
    mission: { transmit: true, requireTransmit: true, objective: { x: 20, z: 15 } },
    extraction: { size: 20, seconds: 2, stay: false, shared: true } };
  const exits = [];
  const sim = createSimulation({ map, world: new WorldQueryRules(map), seed: 23, players: [{}, { spawn: { x: 20, z: 0 } }],
    onExit: index => exits.push(index) });
  t.after(() => sim.dispose());
  await sim.ready;
  const [caller, guest] = sim.playerStates;
  const tick = () => sim.step(1 / 60);
  tick();
  assert.equal(caller.mission.extractionCommand(), null);
  guest.session.raid.transmitted = true;
  caller.mission.extractionCommand().complete();
  assert.equal(guest.mission.defendedExit.id, "pad");
  assert.equal(guest.mission.defendedExit.id, caller.mission.defendedExit.id);
  assert.notEqual(caller.mission.channel, guest.mission.channel);
  assert.equal(caller.mission.extractionCommand(), null);
  guest.mission.cancel();
  for (let i = 0; i < 119; i++) tick();
  assert.ok(guest.mission.channel.remaining > 0);
  assert.equal(caller.mission.channel.remaining, guest.mission.channel.remaining);
  tick();
  await Promise.resolve();
  assert.deepEqual(exits, [0]);
  assert.equal(guest.mission.defendedExit, null);
  assert.equal(guest.mission.channel.remaining, 0);
  guest.player.place(0, 0, 0);
  tick();
  await Promise.resolve();
  assert.deepEqual(exits, [0, 1]);
});

test("a shared portal charge starts once for both a diving rider and a waiting guest", async t => {
  const map = { id: "shoulder-random", spawn: { x: 0, z: 0 }, width: 100, depth: 100,
    height: () => 0, patrols: [], supportCalls: ["reinforce"], exits: [{ id: "pad", type: "free", name: "출구", x: 0, z: 0 }] };
  const sim = createSimulation({ map, world: new WorldQueryRules(map), players: [{}, {}, {}, {}] });
  t.after(() => sim.dispose());
  await sim.ready;
  const [host, rider, waiting, caller] = sim.playerStates;
  const advance = n => { for (let i = 0; i < n; i++) sim.step(1 / 60); };
  advance(1);
  rider.combat.vitals.health = 0;
  advance(1);
  assert.ok(host.combat.supportCalls.cast("reinforce", { x: 28, z: 0 }));
  advance(200);
  waiting.combat.vitals.health = 0;
  advance(1);
  assert.ok(sim.deliveries.active[0].descent > 0 && rider.player.dead);
  assert.equal(waiting.combat.reinforcing.cast, false);
  const duplicate = host.mission.extractionCommand();
  caller.mission.extractionCommand().complete();
  const clocks = sim.playerStates.map(s => s.mission.channel);
  assert.ok(clocks.every(ch => ch?.exit.id === "pad"));
  advance(89);
  const clocksShown = sim.step(1 / 60).events.filter(e => e.type === "mission.update").map(e => e.values.shuttle);
  assert.deepEqual(clocksShown, clocks.map(ch => Math.ceil(ch.remaining)));
  duplicate.complete();
  assert.ok(caller.combat.supportCalls.cast("reinforce", { x: -28, z: 0 }));
  advance(570); // 11 s from the first activation, through both dives and the later climb out.
  for (const s of sim.playerStates) {
    assert.ok(!s.player.dead);
    assert.equal(s.mission.channel, clocks[s.index]);
    assert.ok(Math.abs(s.mission.channel.remaining - (s.mission.channel.duration - 11)) < 1e-6);
    assert.equal(s.mission.extractionCommand(), null);
  }
});
