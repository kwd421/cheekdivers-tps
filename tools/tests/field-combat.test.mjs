import { SHOULDER_GAME } from "../../dist/js/content/games/shoulder.js";
import { FIELD_FACTIONS } from "../../dist/js/content/maps/mapgen/factions/index.js";
import { fieldCombat } from "../../dist/js/content/maps/mapgen/field-combat.js";
import assert from "node:assert/strict";
import test from "node:test";
import { SHOT_POLICIES } from "../../dist/js/rules/combat/shot-resolution.js";
import { CALLS } from "../../dist/js/content/calls.js";
import { packReadyAt } from "../../dist/js/content/combat/support-pod.js";
import { effectiveWeaponRules } from "../../dist/js/rules/simulation/weapon-rules.js";

import { hd2FieldDocument } from "../../dist/js/content/maps/mapgen/hd2-field.js";
import { aimAt, at, close, dt, enemyRules, grenadeRules, here, patrolWaves, raid, types, weaponRules } from "./lib/field-raid.mjs";

test("each TPS starter gun enters the field with its assigned magazine", async t => {
  const { kit,rules } = SHOULDER_GAME;
  for (const weapon of [...kit.primaries,...kit.sidearms]) {
    const sim = await raid(t, { id: SHOULDER_GAME.map, weapon });
    const { instance,runtime } = sim.combat.active;
    const expected = effectiveWeaponRules(instance,rules.weaponRules);
    assert.equal(instance.kind,weapon);
    assert.equal(instance.rounds,expected.capacity);
    for (const k of ["damage","tier","cycle","capacity","reload","range","chamber"]) assert.equal(runtime.rules[k],expected[k],weapon+" "+k);
  }
});

test("an idle patrol emits no flash resets, a live barrel retires once even on death", async t => {
  const sim = await raid(t);
  const pistol = at(sim, patrolWaves.members[0], 0, -6);
  for (let i=0; i<60; i++) {
    const result = sim.step(dt);
    assert.equal(types(result, "enemy.warningHide").length, 0);
    const flashes = types(result, "enemy.flash");
    if (!flashes.length) continue;
    assert.equal(flashes[0].b, 0);
    assert.ok(types(sim.step(dt), "enemy.flash")[0].b > 0);
    pistol.alive = false;
    assert.equal(types(sim.step(dt), "enemy.flash")[0].b, Infinity);
    for (let j=0; j<15; j++) assert.equal(types(sim.step(dt), "enemy.flash").length, 0);
    return;
  }
  assert.fail("no muzzle flash on shot");
});

test("pistol winds up, holds one aim for three seconds, and rests before retargeting", async t => {
  const sim = await raid(t);
  const pistol = at(sim, patrolWaves.members[0], 0, -6);
  pistol.face(0);
  const runtime = pistol.weaponRuntime, initial = runtime.instance.rounds;
  sim.context.random = () => .5;
  const shots = [];
  for (let frame = 1; frame <= 330; frame++) {
    if (frame === 31) sim.player.place(1.4, .045, 0);
    const result = sim.step(dt);
    assert.equal(types(result, "enemy.warningShow").length, 0);
    for (const { direction } of types(result, "tracer.begin")) shots.push({ frame, direction: { ...direction } });
  }
  const cycle = shots.slice(0, -1);
  assert.equal(cycle.length, 23);
  const first = shots[0].frame, interval = (shots.at(-1).frame - first) * dt;
  close(first * dt, .5);
  cycle.forEach(({ frame }, i) => close((frame - first) * dt, i * 60 / 450, dt + 1e-6));
  close(interval - 3 - 1.5, .5);
  for (const shot of cycle) assert.deepEqual(shot.direction, cycle[0].direction);
  assert.ok(shots.at(-1).direction.x > cycle[0].direction.x + .1);
  t.diagnostic(JSON.stringify({ shots: cycle.length, windup: first * dt, repeatWindup: interval - 4.5, cycle: interval }));
  assert.equal(runtime.instance.rounds, initial);
  assert.equal(runtime.reloading, false);
});

test("site enemies preserve firing cadence at a fixed distance", async t => {
  for (const [role, count, seconds] of [["scav", 23, 5], ["guard", 1, 3.5], ["marksman", 1, 3.5], ["foreman", 5, 3.2]]) {
    const windup = .5;
    const sim = await raid(t, { patrols: [{ role, profile: { chase: 0 }, points: [[0, -7], [0, -6]] }] });
    const [enemy] = sim.ai.enemies, frames = [];
    sim.context.random = () => .5;
    for (let frame = 1; frame <= Math.ceil((windup + seconds) / dt) + 1; frame++)
      for (const shot of types(sim.step(dt), "tracer.begin")) frames.push(frame);
    assert.equal(frames[0], Math.max(1, windup / dt), role);
    assert.equal(frames.length, count + 1, role);
    close((frames.at(-1) - frames[0]) * dt, seconds, dt * 1.1);
    close((frames.at(-1) - frames[count - 1]) * dt - enemy.profile.rangeAttack.cooldown, .5, .1);
    if (role !== "scav") assert.equal(sim.combat.shotResolution.flight.active.at(-1).shot.rules.projectileSpeed, 12);
    assert.equal(enemy.health, enemyRules.roles[role].health);
    t.diagnostic(JSON.stringify({ role, shots: count, windup, cycle: (frames.at(-1) - frames[0]) * dt }));
  }
});

test("quiet field guards need their own cone and exposure before shouting or firing", async t => {
  const wall = { x: 0, z: -5, w: 6, d: .4, minY: 0, maxY: 4, kind: "wall" };
  for (const { distance, yaw, colliders } of [
    { distance: 12.1, yaw: 0 },
    { distance: 6, yaw: Math.PI },
    { distance: 10, yaw: 0, colliders: [wall] },
  ]) {
    const sim = await raid(t, { colliders });
    const guard = at(sim, { role: "guard" }, 0, -distance);
    guard.face(yaw);
    const frame = sim.step(dt);
    assert.equal(guard.state, "patrol");
    assert.equal(guard.combatTarget, null);
    assert.equal(types(frame, "ai.sound").some(event => event.kind === "alarm"), false);
    assert.equal(types(frame, "tracer.begin").length, 0);
  }
});

test("a confirmed field actor repeats its cycle behind cover without shooting through it", async t => {
  const sim = await raid(t);
  const enemy = at(sim, { role: "guard", profile: { chase: 0 } }, 0, -7);
  for (let frame = 1; frame <= 30; frame++) assert.equal(types(sim.step(dt), "tracer.begin").length, Number(frame === 30));
  sim.query.addCollider({ x: 0, z: -4, w: 6, d: .4, minY: 0, maxY: 4, kind: "wall" });
  let count = 1;
  for (let frame = 30; frame < 665; frame++) {
    const result = sim.step(dt);
    count += types(result, "tracer.begin").length;
    assert.ok(types(result, "damage.player").every(hit => !hit.a.damage));
  }
  assert.equal(enemy.canSee, false);
  assert.equal(count, 4);
});

test("minimum range holds fire and the rifleman backs off into its own range", async t => {
  const sim = await raid(t);
  const pistol = at(sim, patrolWaves.members[0], 0, -3);
  const rifleman = at(sim, patrolWaves.members.at(-1), 0, -5);
  pistol.face(0);
  rifleman.face(0);
  let thrown = false;
  for (let i = 0; i < 120 && !thrown; i++) {
    const result = sim.step(dt);
    assert.equal(types(result, "tracer.begin").length, 0);
    thrown = types(result, "grenade.create").length > 0;
  }
  assert.equal(pistol.state, "combat");
  assert.ok(thrown);
  assert.ok(Math.hypot(rifleman.position.x, rifleman.position.z) >= 6);
});

test("Comrade stops for the cannon, advances in recovery, then switches to its blade", async t => {
  const sim = await raid(t);
  const guard = at(sim, { role: "guard" }, 0, -7);
  for (let frame = 1; frame <= 30; frame++) {
    assert.equal(types(sim.step(dt), "tracer.begin").length, Number(frame === 30));
    close(guard.position.z, -7);
  }
  let melee = false;
  for (let frame = 0; frame < 180 && !melee; frame++) {
    const result = sim.step(dt);
    assert.equal(types(result, "tracer.begin").length, 0);
    melee = types(result, "damage.player").some(hit => hit.a.damage === 10);
  }
  assert.ok(guard.position.z > -1 && melee);
});

test("Initiate breaks off even an active burst when a player reaches melee range", async t => {
  const sim = await raid(t);
  const pistol = at(sim, patrolWaves.members[0], 0, -6);
  for (let i = 0; i < 30; i++) sim.step(dt);
  sim.player.place(0, .045, -5.1);
  let melee = false;
  for (let i = 0; i < 30; i++) {
    const result = sim.step(dt);
    assert.equal(types(result, "tracer.begin").length, 0);
    melee ||= types(result, "damage.player").some(hit => hit.a.damage === 10);
  }
  assert.ok(melee && pistol.state === "combat");
});

test("sound, damage and an unsupported alarm provide no confirmed field target", async t => {
  const sim = await raid(t);
  const guard = at(sim, { role: "guard" }, 0, 20);
  const other = at(sim, { role: "guard" }, 4, 20);
  const near = at(sim, { role: "guard" }, 0, 9);
  // Gunfire carries 10 m on the field (HD1: short range).
  sim.ai.sounds.emit(sim.player.position, 30, "gunshot", sim.player);
  let frame;
  for (let i = 0; i < 30; i++) frame = sim.step(dt);
  assert.equal(guard.state, "patrol");
  assert.equal(near.state, "investigate");
  assert.equal(near.combatTarget, null);
  guard.receiveHit({ point: sim.player.position }, sim.ai.sight, sim.ai.sounds, 5);
  frame = sim.step(dt);
  assert.equal(guard.state, "investigate");
  assert.equal(guard.combatTarget, null);
  assert.equal(guard.threat.combatCertain, false);
  assert.equal(types(frame, "ai.sound").some(event => event.kind === "alarm"), false);
  sim.ai.sounds.emit(guard.position, 30, "alarm", guard, sim.player.position);
  assert.equal(other.threat.combatCertain, false);
  assert.equal(types(sim.step(dt), "tracer.begin").length, 0);
});

test("rifleman uses a 2.1-second fuse and a four-second throw cycle with one real flare", async t => {
  const sim = await raid(t, { waves: true });
  const waves = sim.ai.patrolWaves, rifle = patrolWaves.members.at(-1);
  const squad = patrolWaves.members.map(({ role, weapon, profile }, i) => ({
    role, profile: { ...profile, weapon }, points: [[i < 3 ? 40 + i : 0, 8], [0, 7]],
  }));
  waves.send(squad, 0);
  const { actors } = waves.squads[0], thrower = actors.at(-1);
  assert.equal(actors.filter(actor => actor.profile.rangeAttack.lockAim).length, 3);
  assert.equal(thrower.profile.rangeAttack, rifle.profile.rangeAttack);
  assert.ok(actors.slice(0, 3).every(actor => !waves.canSignal(actor)));
  actors.slice(0, 3).forEach(actor => sim.ai.freeze(actor, true));
  sim.ai.onSpawn(actor => sim.ai.freeze(actor, true));
  const throws = [], blasts = [];
  let flare = 0;
  for (let frame = 0; frame < 310; frame++) {
    const events = sim.step(dt);
    for (const event of types(events, "grenade.create")) {
      assert.equal(event.d, 2.5);
      throws.push(frame);
    }
    flare += types(events, "ai.signalFlare").length;
    assert.equal(types(events, "tracer.begin").length, 0);
    for (const event of types(events, "grenade.explode")) {
      blasts.push(frame);
      assert.equal(event.c.damage, 60);
      assert.equal(event.c.innerDamage, 100);
      assert.equal(event.c.radius, 2.5);
      assert.deepEqual(types(events, "damage.player").map(hit => hit.a.damage), [100]);
    }
  }
  assert.equal(throws.length, 2);
  close((blasts[0] - throws[0]) * dt, 2.1, dt * 1.1);
  close((throws[1] - throws[0]) * dt, 4, dt);
  t.diagnostic(JSON.stringify({ throwsPerCycle: 1, cycle: (throws[1] - throws[0]) * dt, fuse: (blasts[0] - throws[0]) * dt }));
  assert.equal(flare, 1);
  assert.equal(sim.combat.grenades.frag.radius, 3.25);
  assert.equal(sim.combat.grenades.frag.damage, 95);
  // A drop: pool rows in whole groups until the count (3) is reached.
  const [drop] = waves.arrivals, pool = patrolWaves.reinforcement.pool.map(row => row.profile.appearance);
  assert.ok(drop.actors.length >= patrolWaves.reinforcement.count);
  for (const actor of drop.actors) assert.ok(pool.includes(actor.profile.appearance));
  for (const actor of drop.actors) {
    assert.equal(actor.state, "combat");
    assert.equal(actor.canSee, false);
    assert.equal(actor.threat.combatKind, "reported");
    assert.equal(actor.combatTarget.x, 0);
    assert.equal(actor.combatTarget.z, 0);
  }
});

test("a drone dives at 16 m/s through body spacing and blows up 30% under the grenade, for 40", async t => {
  // Every faction's field has the same three drones.
  for (const id of ["machine", "swarm", "psionic"])
    assert.deepEqual(fieldCombat(FIELD_FACTIONS[id]).patrolWaves.oppositeCrossings, patrolWaves.oppositeCrossings);
  assert.equal(patrolWaves.oppositeCrossings.interval, 7);
  assert.equal(patrolWaves.oppositeCrossings.members.length, 3);
  for (const dodge of [false, true]) {
    const sim = await raid(t, { height: (_x, z) => -z * .04 });
    const drone = at(sim, patrolWaves.oppositeCrossings.members[0], 0, -4);
    sim.step(dt);
    assert.equal(drone.state, "combat");
    // It holds still through its windup first (field-user-drone.test.mjs).
    for (let i = 0; i < 60 && !drone.committedMotion; i++) sim.step(dt);
    assert.ok(drone.committedMotion);
    const start = { ...drone.position }, locked = { ...sim.player.position };
    if (dodge) sim.player.place(5, locked.y, locked.z);
    const first = sim.step(dt);
    close(Math.hypot(drone.position.z - start.z, drone.position.y - start.y), 16 * dt);
    close(drone.position.x, start.x);
    assert.ok(drone.position.y < start.y, "the dash dives");
    assert.equal(types(first, "grenade.explode").length, 0);
    let blasts = 0;
    for (let i = 0; i < 45; i++) {
      const events = sim.step(dt);
      assert.equal(types(events, "tracer.begin").length, 0);
      for (const { a, c } of types(events, "grenade.explode")) {
        close(a.x, locked.x);
        assert.ok(dodge ? a.z > locked.z : a.z < locked.z);
        close(c.radius, grenadeRules.radius * .7);
        assert.equal(c.damage, 40);
        assert.deepEqual(types(events, "damage.player").map(hit => hit.a.damage), dodge ? [] : [40]);
        if (!dodge) t.diagnostic(JSON.stringify({ ramAt4m: (i + 2) * dt }));
        blasts++;
      }
    }
    assert.equal(blasts, 1);
    assert.equal(drone.alive, false);
    if (!dodge) close(sim.player.position.z, locked.z);
    assert.deepEqual(Object.keys(sim.session.raid.containers), []);
  }
});

test("a level player projectile hits below the air drone housing on a hand-made map", async t => {
  const sim = await raid(t, { rules: false });
  const drone = at(sim, { role: "airDrone" }, 0, 5);
  assert.equal(drone.weaponRuntime.instance.kind, "tt33");
  sim.ai.freeze(drone, true);
  const resolver = sim.combat.shotResolution, health = drone.health;
  const shot = resolver.prepareShot({ shooter: sim.player, muzzle: { x: 0, y: .77, z: 1 },
    policy: SHOT_POLICIES.player, rules: { damage: 5, range: 15, projectileSpeed: 60, pellets: 1 } });
  resolver.resolvePellet(shot, { x: 0, y: 0, z: 1 });
  resolver.finishShot(shot);
  for (let frame = 0; frame < 12; frame++) sim.step(dt);
  assert.ok(drone.health < health);
  assert.deepEqual(Object.keys(sim.session.raid.containers), []);
});

test("alarms spread combat within 30 m only on opted-in maps", async t => {
  // HD1 has no radius recall: the field does not opt in.
  assert.equal(enemyRules.alarmRadius, undefined);
  for (const rules of [true, false]) {
    const sim = await raid(t, { rules, enemy: { ...enemyRules, alarmRadius: 30 } });
    const [source, outside] = [0, 30.1].map(z => at(sim, { role: "guard" }, 0, z));
    const inside = sim.ai.spawn({ role: "guard", points: [[0, 30], [0, 31]],
      area: { shape: "round", x: 0, z: 30, radius: 1 } });
    sim.player.place(0, .045, -10);
    source.focusPlayer = sim.player;
    source.face(Math.PI);
    source.observe(sim.player, sim.ai.sight, sim.ai.sounds, dt);
    assert.equal(inside.state, "patrol");
    source.raiseAlarm(sim.ai.sounds, source.lastSeen, true);
    assert.equal(inside.state, rules ? "combat" : "patrol");
    assert.equal(outside.state, "patrol");
    if (rules) {
      sim.ai.freeze(source, true);
      sim.ai.freeze(outside, true);
      sim.player.place(4, .045, -10);
      assert.equal(inside.combatTarget.x, 0);
      for (let i = 0; i < 90; i++) assert.equal(types(sim.step(dt), "tracer.begin").length, 0);
      assert.equal(inside.combatTarget.x, 0);
      assert.ok(inside.position.z < 26);
      sim.player.place(0, .045, -25);
      inside.canSee = false;
      inside.threat.clearMemory();
      inside.transition("return");
      for (let i = 0; i < 200; i++) sim.step(dt);
      assert.ok(inside.position.z >= 29);
    }
  }
});

test("resupply command, beacon, fixed slots, pickup, cooldown and expiry run in a field raid", async t => {
  const sim = await raid(t, { weapon: "carbine" }), hand = await raid(t, { rules: false, alongside: true });
  const { supportCalls: support, grenades } = sim.combat, { resupply: call } = CALLS;
  const input = sim.commands[0], slots = sim.deliveries.pool.free.slice();
  const command = keys => {
    input.callHeld = true;
    input.callKeys.push(...keys);
    return sim.step(dt);
  };
  assert.equal(hand.combat.supportCalls.known.includes("resupply"), false);
  const rejected = command(["down", "down", "right"]);
  assert.equal(types(rejected, "support.update")[0].b.failing, true);
  assert.ok(!grenades.held);
  command(call.code);
  assert.equal(grenades.held, "resupply");
  input.callHeld = false;
  aimAt(input, 0, 0, 8);
  input.buttons.add(2);
  input.clicks.push({ button: 0 });
  assert.equal(types(sim.step(dt), "grenade.create")[0].b, "resupply");
  input.buttons.clear();
  let beam, landed;
  for (let i = 0; i < 540 && landed === undefined; i++) {
    const frame = sim.step(dt);
    if (types(frame, "support.beam").length) beam = i;
    if (types(frame, "grenade.explode").some(e => e.c.damage === call.impact.damage)) landed = i;
  }
  assert.ok(beam !== undefined && landed !== undefined);
  const [cargo] = sim.deliveries.active;
  assert.ok(slots.includes(cargo));
  close((landed - beam) * dt, call.callSeconds, dt * 1.1);
  t.diagnostic(JSON.stringify({ delivery: (landed - beam) * dt, packs: cargo.packs.length, cooldown: call.cooldown }));
  assert.equal(support.ready("resupply"), false);
  command(call.code);
  assert.ok(!grenades.held);
  input.callHeld = false;
  while (cargo.stood < packReadyAt(cargo.packs.length - 1)) sim.step(dt); // thrown out of the pod first
  const [pack, second] = cargo.packs;
  sim.player.place(pack.x, pack.y, pack.z);
  sim.session.consume("grenade", 2);
  input.pressed.add("KeyF");
  const pickup = sim.step(dt);
  assert.equal(types(pickup, "game.interactions")[0].marks[0].label, call.label);
  assert.equal(pack.taken, true);
  assert.equal(second.taken, false);
  // Each gun's own spares: a pack's worth at the drop, another from this pack (the pistol up to its 72).
  const spare = slot => sim.session.spares.get(sim.session.equipment[slot].id);
  assert.deepEqual([spare("primary"), spare("sidearm")], [360, 72]);
  assert.equal(sim.session.count("grenade"), 2);
  assert.equal(sim.player.inventoryOpen, false);
  assert.deepEqual(Object.keys(sim.session.raid.containers), []);

  // Advance the existing timers directly after exercising them on real raid ticks.
  // The cooldown: 1.4 s already passed waiting for the packs to come out.
  sim.deliveries.update(179);
  support.update(177.5);
  assert.equal(support.ready("resupply"), false);
  support.update(2);
  assert.equal(support.ready("resupply"), true);
  sim.deliveries.update(31);
  assert.equal(sim.deliveries.active.length, 0);
  assert.ok(sim.deliveries.pool.free.includes(cargo));
  assert.ok(slots.includes(sim.deliveries.dispatch(call, here)));
  assert.equal(sim.deliveries.dispatch(call, here), cargo);
});
