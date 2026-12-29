import assert from "node:assert/strict";
import test from "node:test";
import { Scene, Texture, TextureLoader } from "three";
import { packReadyAt } from "../../dist/js/content/combat/support-pod.js";
import { CALLS } from "../../dist/js/content/calls.js";
import { SHOULDER_GAME } from "../../dist/js/content/games/shoulder.js";
import { WorldQueryRules } from "../../dist/js/rules/game/world-query-rules.js";
import { createSimulation } from "../../dist/js/rules/simulation/create-simulation.js";
import { createKitSession } from "../../dist/js/rules/simulation/kit-session.js";
import { defaultLoadout } from "../../dist/js/rules/simulation/loadout.js";
import { SupportDeliveriesView } from "../../dist/js/view/combat/support-deliveries-view.js";
import { aimAt, dt, raid, types } from "./lib/field-raid.mjs";

// The Helldivers map's marshmallow: 2 at the drop, one eaten whole, +2 a supply pack up to 4.
test("marshmallow: one is used whole and heals fully", async t => {
  const sim = await raid(t), { vitals } = sim.combat, kind = "marshmallowBite";
  assert.equal(sim.session.count(kind), 2);
  assert.equal(vitals.treat(kind), false, "not at full health");
  vitals.health = 500;
  sim.commands[0].pressed.add("Digit3"); // no quick slots on this map
  sim.step(dt);
  assert.equal(vitals.treatment, null);
  sim.commands[0].pressed.add("KeyQ");
  sim.step(dt);
  assert.equal(vitals.treatment?.kind, kind);
  const run = seconds => { for (let i = 0; i < seconds / dt; i++) sim.step(dt); };
  run(0.2);
  assert.deepEqual([vitals.health, sim.session.count(kind)], [500, 2], "nothing in the first 0.25 s");
  // Nothing stops it, and the gun stays in hand.
  vitals.hurt(1);
  sim.combat.cancelCast();
  assert.equal(vitals.treatment?.kind, kind);
  assert.ok(sim.combat.active);
  run(0.1);
  assert.equal(vitals.treatment, null);
  assert.deepEqual([vitals.health, sim.session.count(kind)], [vitals.maxHealth, 1]);
  const counts = [];
  for (let pod = 0; pod < 2; pod++) {
    const cargo = sim.deliveries.dispatch(CALLS.resupply, sim.player.position);
    cargo.descent = 0;
    cargo.stood = 100;
    cargo.left = 100;
    for (const pack of cargo.packs) {
      sim.deliveries.collect(pack.id, pack, sim.session);
      counts.push(sim.session.count(kind));
    }
  }
  assert.deepEqual(counts, [3, 4, 4, 4]);
});

test("marshmallow: an empty slot's key changes nothing while eating", async t => {
  const sim = await raid(t), { combat } = sim, [input] = sim.commands, slot = combat.selectedSlot;
  combat.vitals.health = 1;
  input.pressed.add("KeyQ");
  sim.step(dt);
  for (const key of ["Digit3", "Digit4"]) { input.pressed.add(key); sim.step(dt); }
  assert.equal(combat.vitals.eating, true);
  for (let i = 0; i < 1 / dt; i++) sim.step(dt);
  assert.equal(combat.selectedSlot, slot);
});

test("marshmallow: falling ends the meal", async t => {
  const sim = await raid(t), { combat } = sim;
  combat.vitals.health = 1;
  sim.commands[0].pressed.add("KeyQ");
  sim.step(dt);
  combat.vitals.hurt(1e5);
  sim.step(dt);
  assert.equal(combat.vitals.treatment, null);
});

test("marshmallow: a click on the same frame fires once it is eaten", async t => {
  const sim = await raid(t), { combat } = sim, [input] = sim.commands;
  for (let i = 0; i < 1 / dt; i++) sim.step(dt);
  combat.vitals.health = 1;
  aimAt(input, 0, 0, 8);
  input.pressed.add("KeyQ");
  input.clicks.push({ button: 0 });
  let shots = 0, eating = 0;
  for (let i = 0; i < 0.6 / dt; i++) {
    const fired = types(sim.step(dt), "weapon.fire").length;
    shots += fired;
    if (combat.vitals.eating) eating += fired;
    input.clicks.length = 0;
  }
  assert.deepEqual([shots, eating], [1, 0]);
});

test("TPS supplies half a reserve per pack and caps both types of grenade at four", async t => {
  const { kit, map: id, rules } = SHOULDER_GAME;
  for (const [kind, row] of Object.entries(rules.weaponRules.guns))
    assert.equal(row.packRounds, Math.ceil(row.maxReserve / 2), kind);
  for (const grenade of kit.grenades) {
    const session = createKitSession(id, { ...defaultLoadout(kit), primary: "smg", grenade });
    const supplySites = [{ x: 10, z: 0, rotation: 0, kind: "resupply" }];
    const { deliveries } = await raid(t, { id, players: [{}, { session }], supplySites });
    const [left, right] = deliveries.active[0].packs;
    const counts = () => [session.count(grenade), session.count("marshmallowBite"),
      session.spares.get(session.equipment.primary.id)];
    assert.deepEqual(counts(), [2, 2, 200]);
    assert.ok(deliveries.collect(left.id, left, session));
    assert.deepEqual(counts(), [4, 4, 400]);
    assert.ok(!deliveries.collect(right.id, right, session));
    session.consume(grenade, 1);
    assert.ok(deliveries.collect(right.id, right, session));
    assert.deepEqual(counts(), [4, 4, 400]);
  }
});

test("a loose pack is picked from its own location, including the second pack first", async t => {
  const supplySites = [{ x: 10, z: 0, rotation: 0, kind: "resupply" }];
  const { session, deliveries } = await raid(t, { id: "shoulder-random", supplySites });
  const [site] = deliveries.active, [left, right] = site.packs;
  assert.equal(deliveries.nearby(right)[0].id, right.id);
  assert.deepEqual(deliveries.nearby({ ...right, y: right.y + 2 }), []);
  session.consume("grenade", 2);
  assert.equal(deliveries.collect(left.id, right, session), false);
  assert.ok(deliveries.collect(right.id, right, session));
  assert.equal(deliveries.stockMask, 1);
  assert.ok(!left.taken && right.taken);
  assert.deepEqual(deliveries.nearby({ ...right, x: right.x + 1.25 }), []);
  assert.equal(deliveries.nearby(left)[0].id, left.id);
  assert.ok(!deliveries.collect(right.id, right, session));
});

test("TPS calls eject packs from the fridge in order, while map stock stays loose", async t => {
  const map = { id: SHOULDER_GAME.map, spawn: { x: 0, z: 0 }, width: 80, depth: 80, height: () => 0,
    supportCalls: ["resupply"], supplySites: [{ x: 15, z: 0, rotation: 0, kind: "resupply" }] };
  const players = Array.from({ length: 4 }, () => ({ session: createKitSession(map.id, defaultLoadout(SHOULDER_GAME.kit)) }));
  const sim = createSimulation({ map, players, session: players[0].session, world: new WorldQueryRules(map) });
  t.after(() => sim.dispose());
  await sim.ready;
  t.mock.method(TextureLoader.prototype, "load", () => new Texture());
  const view = new SupportDeliveriesView(sim.combat, new Scene());
  t.after(() => view.dispose());
  const [host, a, b, c] = sim.playerStates, drops = sim.deliveries;
  const calls = host.combat.supportCalls;
  assert.equal(calls.cast("resupply", { x: 0, z: 8 }), CALLS.resupply.castSeconds);
  const [site, called] = drops.active, slot = view.slots[called.slot];
  assert.equal(view.slots[site.slot].pod, null);
  assert.ok(slot.pod);
  const show = () => { const out = []; drops.snapshot(out); view.update(out); };
  sim.step(dt); show();
  assert.ok(slot.body.position.y > 0);
  assert.deepEqual(drops.nearby(called.at), []);
  assert.ok(view.slots[site.slot].packs.every(p => p.visible));
  for (let n = 0; n < 30 && called.descent; n++) sim.step(dt);
  show();
  assert.equal(called.descent, 0);
  assert.ok(slot.packs.every(p => !p.visible));
  assert.deepEqual(drops.nearby(called.at), []);
  assert.equal(host.combat.vitals.health, host.combat.vitals.maxHealth);
  for (let n = 0; n < 90 && called.stood < packReadyAt(0); n++) sim.step(dt);
  show();
  assert.equal(drops.nearby(called.at)[0].id, called.packs[0].id);
  for (const state of [a, b, c]) {
    state.player.place(called.at.x + 1.3, 0, called.at.z);
    state.input.active = true;
    state.input.pressed.add("KeyF");
  }
  sim.step(dt); show();
  assert.deepEqual(slot.packs.map(p => p.visible), [false, true]);
  assert.deepEqual([a, b, c].map(s => s.session.count("marshmallowBite")), [4, 2, 2]);
  for (let n = 0; n < 15 && called.stood < packReadyAt(1); n++) sim.step(dt);
  c.input.pressed.add("KeyF");
  sim.step(dt); show();
  assert.equal(c.session.count("marshmallowBite"), 4);
  assert.equal(c.session.count(c.session.raid.grenade), 4);
  assert.ok(slot.packs.every(p => !p.visible));
  assert.ok(site.packs.every(p => !p.taken));
  assert.ok(calls.wait("resupply") > 178);
  drops.update(CALLS.resupply.lifetime);
  for (let n = drops.pool.free.length; n > 0; n--) assert.ok(drops.dispatch(called.call, { x: -8, z: 0 }));
  assert.equal(called.at.x, -8);
  show();
  assert.equal(slot.body.position.x, -8);
  assert.ok(slot.packs.every(p => !p.visible));
});

test("stock is ready at the drop, shared until emptied and independent of called supplies", async t => {
  const supplySites = [9, 35].map(x => ({ x, z: 2, rotation: Math.PI / 2, kind: "resupply" }));
  const sim = await raid(t, { supplySites }), { session, player, deliveries, commands: [input] } = sim;
  const [first, other] = deliveries.active;
  assert.deepEqual([first.descent, first.yaw, first.stock, other.stock, deliveries.stockMask], [0, Math.PI / 2, 1, 2, 3]);
  assert.deepEqual(deliveries.nearby(player.position), []);
  const [{ at }] = deliveries.active;
  const clock = first.stood;
  deliveries.update(CALLS.resupply.lifetime * 2);
  assert.equal(first.stood, clock);
  player.place(at.x, at.y, at.z);
  input.active = true;
  const take = () => { input.pressed.add("KeyF"); sim.step(dt); input.pressed.clear(); };
  session.consume("grenade", 2);
  take();
  assert.equal(session.count("grenade"), 2);
  assert.equal(deliveries.stockMask, 3);
  assert.deepEqual(first.packs.map(p => p.taken), [true, false]);
  session.consume("marshmallowBite", 2);
  take();
  assert.equal(session.count("marshmallowBite"), 4);
  assert.equal(deliveries.stockMask, 2);
  assert.deepEqual(deliveries.nearby(at), []);
  assert.equal(deliveries.nearby(other.at).length, 1);
  const snapshot = [];
  deliveries.snapshot(snapshot);
  assert.equal(snapshot[0].stock, 1);
  assert.ok(snapshot[0].packs.every(p => p.taken));
  assert.ok(deliveries.dispatch(CALLS.resupply, at));
  assert.ok(deliveries.dispatch(CALLS.resupply, at));
  assert.equal(deliveries.dispatch(CALLS.resupply, at), null);
});
