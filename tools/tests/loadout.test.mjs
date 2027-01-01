import assert from "node:assert/strict";
import test from "node:test";
import { Room, route } from "../../server/signal/rooms.mjs";
import { Group } from "three";
import { ReadyStage } from "../../dist/js/view/game/ready-stage.js";
import { InputState } from "../../dist/js/engine/game/input-state.js";
import { SHOULDER_GAME } from "../../dist/js/content/games/shoulder.js";
import { DECK_STOPS, sortiePair } from "../../dist/js/content/ready-media.js";
import { VEHICLES } from "../../dist/js/content/world/vehicles.js";
import { MODEL_PRELOADS, modelPreloads } from "../../dist/js/content/world/model-preloads.js";
import { gearReserve, kitEquipment } from "../../dist/js/view/actors/weapon-model-rules.js";
import { createCoopSession } from "../../dist/js/rules/simulation/coop-loadout.js";
import { decodeLoadout, defaultLoadout, encodeLoadout, gunStats, withCall } from "../../dist/js/rules/simulation/loadout.js";
import { createSimulation } from "../../dist/js/rules/simulation/create-simulation.js";
import { WorkerViewState } from "../../dist/js/rules/simulation/worker-state.js";
import { WorldQueryRules } from "../../dist/js/rules/game/world-query-rules.js";
import { availableSeat, vehicleEntryPoint, vehicleSeatPoint } from "../../dist/js/rules/game/vehicle-drive.js";
import { aimAt } from "./lib/field-raid.mjs";

const { kit } = SHOULDER_GAME;
const deckInput = () => Object.assign(new InputState(), { active: true });
test("a loadout goes through the room's pick and back", () => {
  const loadout = { ...defaultLoadout(kit), primary: "shotgun", sidearm: "tt33", grenade: "fire-grenade", calls: ["sionFleet", null, "sandbag", "cannaCannon"], ready: true };
  const code = encodeLoadout(kit, loadout);
  assert.match(code, /^[a-zA-Z0-9_-]{1,40}$/); // what server/signal/rooms.mjs takes
  assert.deepEqual(decodeLoadout(kit, code), loadout);
  for (const bad of ["pistol", "900-0123-00", "000-012-00", "000-0023-00", "000-0123-09", "000-812z-00", null])
    assert.equal(decodeLoadout(kit, bad), null, String(bad));
});
test("retired enemy choices keep gear, calls, character and job but never change a sortie", () => {
  const expected = decodeLoadout(kit, "211-4910-001-butter");
  assert.equal(expected.job, "mill");
  for (const saved of ["211-4910-011-butter", "211-4910-021-butter"]) {
    const pick = decodeLoadout(kit, saved);
    assert.deepEqual(pick, expected);
    assert.equal(encodeLoadout(kit, pick), "211-4910-001-butter");
  }
});
test("a call is taken once", () => {
  const loadout = defaultLoadout(kit), moved = withCall(loadout, 0, loadout.calls[2]);
  assert.deepEqual(moved.calls, [loadout.calls[2], loadout.calls[1], loadout.calls[0], loadout.calls[3]]);
  assert.equal(withCall(loadout, 1, null).calls[1], null);
});
test("TPS looks keep old Uros saves intact, reject unknown skins and leave the issued kit alone", () => {
  const { kit, map } = SHOULDER_GAME, saved = "000-8999-10";
  const old = decodeLoadout(kit, saved);
  assert.equal(old.player, "uros");
  assert.equal(defaultLoadout(kit).player, old.player);
  assert.equal(encodeLoadout(kit, old), saved);
  const butter = { ...old, player: "butter" }, code = encodeLoadout(kit, butter);
  assert.equal(code, saved + "-butter");
  assert.deepEqual(decodeLoadout(kit, code), butter);
  const previous = { ...kit, players: kit.players.map(p => ({ ...p, retired: p.id === "butter" })) };
  assert.deepEqual(decodeLoadout(previous, code), old);
  for (const bad of ["-unknown", "-constructor", "-butter-uros", "-"]) assert.equal(decodeLoadout(kit, saved + bad), null);
  const a = createCoopSession(map, saved), b = createCoopSession(map, code);
  assert.deepEqual(a.raid.kit, b.raid.kit);
  assert.deepEqual(a.raid.calls, b.raid.calls);
  assert.equal(a.health, b.health);
});
test("deck and dive keep A and B in host order after the room transfers the kit", () => {
  const { kit } = SHOULDER_GAME;
  for (const { id, partner } of kit.jobs) {
    const pick = encodeLoadout(kit, { ...defaultLoadout(kit), job: id, ready: true });
    const received = decodeLoadout(kit, pick);
    assert.deepEqual(sortiePair(kit, received.job).map(site => site.id), [id, partner]);
  }
  const old = decodeLoadout(kit, "000-8999-10");
  assert.deepEqual(sortiePair(kit, old.job), sortiePair(kit, kit.jobs[0].id));
});
test("all four deck lanes finish at their own marks in range of every station", () => {
  const squad=Array.from({length:4},(_,lane)=>Object.assign(Object.create(ReadyStage.prototype),{
    lane,owner:{x:lane%2?1.69:-2.47,z:lane%2?-8.21:9.19,yaw:Math.PI},command:{},velocity:{x:0,z:0},orbitYaw:0,
  }));
  const ui={walking:true,input:deckInput()};
  for(const stop of DECK_STOPS) {
    const spots=[];
    for(const stage of squad){
      let arrival;
      stage.travel(stop.tab);
      for(let frame=0;frame<200&&!arrival;frame++)
        stage.walk(1/60,{...ui,arrive:tab=>{arrival=tab;}},{});
      assert.equal(arrival,stop.tab);
      assert.equal(stage.near,stop);
      assert.ok(Number.isFinite(stage.owner.yaw));
      const {x,z}=stage.owner;
      const v=Math.sin(stop.angle??0)*(x-stop.x)+Math.cos(stop.angle??0)*(z-stop.z);
      assert.ok(Math.abs(v-(stop.underfoot&&stage.lane>1?-.56:0))<.03);
      assert.ok(spots.every(p=>Math.hypot(p.x-x,p.z-z)>1.24));
      spots.push({x,z});
    }
  }
  const stage=squad[0];
  stage.travel("gear");
  ui.input.keyDown("KeyS");
  stage.walk(1/60,ui);
  assert.equal(stage.destination,null);
});
test("the server aisle and space between the banquette and tea table are walkable", () => {
  const stage=Object.assign(Object.create(ReadyStage.prototype),{
    owner:{x:-6.31,z:12.03,yaw:Math.PI},command:{},velocity:{x:0,z:0},orbitYaw:0,
  });
  const ui={walking:true,input:deckInput()};
  ui.input.keyDown("KeyD");
  ui.input.keyDown("ShiftLeft");
  for(let i=0;i<195;i++)stage.walk(1/60,ui);
  assert.ok(stage.owner.x>7.19);
  assert.ok(Math.abs(stage.owner.z-12.03)<.01);
  for(const [x,z] of [[-6.31,12.59],[4.92,11.94]])for(let lane=0; lane<4; lane++){
    Object.assign(stage,{lane,owner:{x,z,yaw:0}});
    for(const {tab} of DECK_STOPS){
      let arrival;
      stage.travel(tab);
      const auto={walking:true,input:deckInput(),arrive:t=>{arrival=t;}};
      for(let i=0;i<300&&!arrival;i++)stage.walk(1/60,auto,{});
      assert.equal(arrival,tab);
    }
  }
});
test("changing a racked weapon keeps the visible crew at full size", () => {
  const actor={}, stage=Object.assign(Object.create(ReadyStage.prototype),{deck:{}});
  const seat={actor,prepared:actor};
  for(const kind of SHOULDER_GAME.kit.primaries) {
    seat.gun={kind};
    assert.equal(stage.prepared(seat),true);
    assert.equal(seat.prepared,actor);
  }
});
test("every participant receives the same mixed four-player picks in authority order", async () => {
  const { kit, map } = SHOULDER_GAME, room = new Room();
  const request = async (op, fields, expected = 200) => {
    const reply = await room.fetch(new Request("https://local", { method: "POST", body: JSON.stringify({ op, ...fields }) }));
    assert.equal(reply.status, expected);
    return reply.json();
  };
  const looks = ["butter", "uros", "renewa", "butter"], squad = [await request("create")];
  while (squad.length < looks.length) squad.push(await request("join"));
  const choices = looks.map((player, i) => encodeLoadout(kit, { ...defaultLoadout(kit), player, primary: kit.primaries[i], ready: true }));
  const raid = { ...squad[0], map, seed: 42, roster: squad.map(p => p.id), picks: choices };
  for (const p of squad) await request("pick", { ...p, pick: choices[p.id], ready: true });
  await request("pick", { ...squad[1], pick: choices[1], ready: false });
  await request("start", raid, 409);
  await request("pick", { ...squad[1], pick: choices[1], ready: true });
  await request("start", { ...raid, picks: choices.slice(0, 3) }, 409);
  await request("start", raid);
  for (const member of squad) {
    const { start } = await request("poll", member);
    const picks = start.players.map(p => decodeLoadout(kit, p.pick));
    assert.deepEqual(start.players.map(p => p.pick), choices);
    assert.deepEqual(picks.map(p => p.player), looks);
    assert.deepEqual(picks.map(p => p.primary), kit.primaries.slice(0, 4));
    assert.ok(picks.every(p => p.ready));
  }
});
test("a late full response cannot discard a newly open seat, including after a queue reload", () => {
  const queue = new Room(), store = new Map();
  const storage = { get: k => structuredClone(store.get(k)), put: (k, v) => store.set(k, structuredClone(v)) };
  const first = queue.candidate(null, null, storage);
  queue.candidate(null, first.code, storage);
  const next = new Room().candidate(first.ticket, null, storage);
  assert.equal(next.code, first.code);
  assert.notEqual(next.ticket, first.ticket);
});
test("random launch fills four seats once, isolates builds and respects a changed ready choice", async () => {
  const rooms = new Map(), { map, kit } = SHOULDER_GAME, build = "0123456789abcdef";
  const get = code => {
    if (!rooms.has(code)) rooms.set(code, new Room(pool => get(pool.queue).candidate(null, pool.code)));
    return rooms.get(code);
  };
  const post = (path, body) => route(new Request("https://local/" + path,
    { method: "POST", body: JSON.stringify(body) }), get);
  const match = async (fields = {}) => {
    const response = await post("match", { map, build, ...fields });
    assert.ok(response.ok);
    return response.json();
  };
  const send = (seat, op, extra = {}) => post(seat.code, { ...seat, op, ...extra });
  const privateHost = await (await post("rooms", {})).json();
  assert.equal(get(privateHost.code).match(map, `queue:${map}:${build}`, privateHost.code), null);
  assert.equal((await post("match", { map, build: "wrong" })).status, 400);
  const seats = await Promise.all(Array.from({ length: 9 }, () => match()));
  const codes = [...new Set(seats.map(p => p.code))];
  assert.equal(codes.length, 3);
  assert.deepEqual(codes.map(code => seats.filter(p => p.code === code).map(p => p.id)), [[0, 1, 2, 3], [0, 1, 2, 3], [0]]);
  assert.equal((await post(codes[2], { op: "join" })).status, 409);
  assert.equal((await post(codes[2], { op: "match", map, build })).ok, false);
  assert.ok(!codes.includes((await match({ build: "fedcba9876543210" })).code));
  assert.ok(!codes.includes((await match({ map: "another-map" })).code));
  const host = seats.at(-1), guest = await match();
  assert.equal(guest.code, host.code);
  await send(guest, "leave");
  const replacement = await match();
  assert.equal(replacement.code, host.code);
  assert.notEqual(replacement.id, guest.id);
  assert.equal((await send(guest, "poll")).status, 404);
  const pick = encodeLoadout(kit, { ...defaultLoadout(kit), ready: true });
  const raid = { seed: 22, map, roster: [0, replacement.id], picks: [pick, pick] };
  await send(host, "pick", { pick, ready: true });
  await send(replacement, "pick", { pick, ready: false });
  assert.equal((await send(host, "start", raid)).status, 409);
  await send(replacement, "pick", { pick: encodeLoadout(kit, { ...defaultLoadout(kit), player: "butter", ready: true }), ready: true });
  assert.equal((await send(host, "start", { ...raid, picks: [pick, "stale"] })).status, 409);
  await send(replacement, "pick", { pick, ready: true });
  assert.equal((await send(host, "start", { ...raid, map: "another-map" })).status, 409);
  assert.ok((await send(host, "start", raid)).ok);
  const waiting = await match();
  assert.ok(!codes.includes(waiting.code));
  const peer = await match();
  await send(waiting, "leave");
  assert.equal((await send(peer, "poll")).status, 404);
  const fresh = await match();
  assert.equal(fresh.id, 0);
  get(fresh.code).members.get(0).seen -= 21000;
  assert.equal((await match()).id, 0);
  await send(seats[3], "leave");
  for (let i = 1; i < 4; i++) assert.equal((await match()).id, i);
  const refill = await match();
  assert.equal(refill.code, codes[0]);
  assert.equal(refill.id, 4);
});
test("a late preview cannot replace a new choice or keep the previous actor alive", async () => {
  const pending = {}, loads = [];
  let disposed = 0, cancelled = 0;
  const look = id => ({
    preload: [() => new Promise(resolve => { loads.push(id); pending[id] = resolve; })],
    appearanceFactory({ root }) {
      root.name = id;
      return { setPose() {}, setEquipment() {}, dispose() { disposed++; } };
    },
  });
  const looks = { uros: look("uros"), reserve: look("reserve") }, seat = {};
  const stage = Object.assign(Object.create(ReadyStage.prototype), {
    appearance: id => looks[id], drawn: true, render: { movingRoots: new Set() }, root: new Group(),
  });
  stage.seated(seat, "uros");
  assert.deepEqual(loads, ["uros"]);
  stage.seated(seat, "reserve");
  pending.uros();
  await new Promise(setImmediate);
  assert.equal(stage.seated(seat, "reserve"), null);
  pending.reserve();
  await new Promise(setImmediate);
  assert.equal(stage.seated(seat, "reserve").root.name, "reserve");
  assert.equal(stage.render.movingRoots.size, 1);
  seat.work = { cancel() { cancelled++; } };
  stage.seated(seat, "uros");
  assert.deepEqual([cancelled, disposed, stage.render.movingRoots.size, stage.root.children.length], [1, 1, 0, 0]);
  stage.clearActor(seat);
  pending.uros();
  await new Promise(setImmediate);
  assert.equal(seat.loaded, false);
});
test("the tenth ready-room call survives the room and keeps saved blank slots blank", () => {
  const { kit } = SHOULDER_GAME, saved = "000-8999-10";
  const pick = decodeLoadout(kit, saved);
  assert.deepEqual(pick.calls, ["truckDrop", null, null, null]);
  assert.equal(encodeLoadout(kit, pick), saved);
  const both = withCall(pick, 2, "grandeurDrop"), code = encodeLoadout(kit, both);
  assert.match(code, /^[a-zA-Z0-9_-]{1,40}$/);
  assert.deepEqual(decodeLoadout(kit, code), both);
  for (const player of ["butter", "renewa"])
    assert.deepEqual(decodeLoadout(kit, code + "-" + player), { ...both, player });
  assert.equal(decodeLoadout(kit, "000-8aaa-10"), null);
});
for (const count of [1, 4]) test(`a ${count}-player sortie can call, drive and leave the Grandeur`, async t => {
  const { kit } = SHOULDER_GAME;
  const map = { id: SHOULDER_GAME.map, spawn: { x: 0, z: 0 }, width: 100, depth: 100, height: () => 0 };
  const pick = encodeLoadout(kit, { ...defaultLoadout(kit), calls: ["truckDrop", "grandeurDrop", null, null] });
  const players = Array.from({ length: count }, () => ({ session: createCoopSession(map.id, pick) }));
  const sim = createSimulation({ map, players, world: new WorldQueryRules(map) });
  t.after(() => sim.dispose());
  await sim.ready;
  const tick = n => { for (let i = 0; i < n; i++) sim.step(1 / 60); };
  const caller = sim.playerStates[0], driver = sim.playerStates.at(-1);
  const { supportCalls: calls } = caller.combat, { player, input } = driver;
  const car = sim.query.vehicles.find(v => v.deployCall === "grandeurDrop");
  const truck = sim.query.vehicles.find(v => v.deployCall === "truckDrop");
  assert.ok(car.stowed && car.spec === VEHICLES.grandeur && !car.spec.sentry && truck.stowed);
  const { call } = calls.rows().find(row => row.kind === "grandeurDrop");
  assert.equal(call.label, "각그랜저");
  for (const key of call.code) calls.press(key);
  assert.equal(caller.combat.grenades.held, "grandeurDrop");
  aimAt(caller.input, 0, 0, 14);
  caller.input.buttons.add(2); caller.input.clicks.push({ button: 0 });
  tick(1); caller.input.buttons.clear();
  tick(960);
  assert.ok(!car.carried && !car.collider.disabled && car.collider.hp === VEHICLES.grandeur.hp);
  assert.ok(truck.stowed && calls.ready("truckDrop") && calls.wait("grandeurDrop") > 0);
  assert.ok(calls.cast("truckDrop", { x: 18, z: 12 }));
  input.active = true;
  player.place(car.x + 1.6, 0, car.z);
  input.pressed.add("KeyF"); tick(100);
  assert.ok(player.vehicle === car && car.engineOn && player.damageBody === car.collider);
  assert.equal(car.collider.occludes, false);
  assert.equal(driver.combat.supportCalls.cast("grandeurDrop", { x: -18, z: 12 }), false);
  const start = car.z;
  input.keys.add("KeyW"); tick(90); input.keys.clear();
  assert.ok(car.z > start + 1);
  const view = new WorkerViewState(sim, driver.index, count > 1);
  const state = view.fill(), seen = state.world.vehicles[state.actors[driver.index].vehicleIndex];
  assert.ok(seen.deployCall === "grandeurDrop" && seen.occupied && seen.z === car.z);
  input.keys.add("Space"); tick(120); input.keys.clear();
  input.pressed.add("KeyF"); tick(60);
  assert.ok(!player.vehicle && !car.occupied && !car.engineOn && !player.damageBody);
  const dx = player.position.x - car.x, dz = player.position.z - car.z;
  assert.ok(Math.cos(car.yaw) * dx - Math.sin(car.yaw) * dz > 2.1, "clear of both swinging doors");
  assert.equal(availableSeat(car, player.position), 0, "still at the driver door");
  assert.ok(!truck.stowed && !truck.carried && !truck.collider.disabled && !car.collider.disabled);
  assert.notEqual(car.collider.occludes, false);
  assert.equal(view.fill().actors[driver.index].vehicleIndex, -1);
});
for (const kind of ["grandeurDrop", "truckDrop"]) test(`${kind}: four independent entry points, one driver and no seat stealing`, async t => {
  const { kit } = SHOULDER_GAME;
  const map = { id: SHOULDER_GAME.map, spawn: { x: 0, z: 0 }, width: 100, depth: 100, height: () => 0 };
  const pick = encodeLoadout(kit, { ...defaultLoadout(kit), calls: [kind, null, null, null] });
  const players = Array.from({ length: 4 }, () => ({ session: createCoopSession(map.id, pick) }));
  const sim = createSimulation({ map, players, world: new WorldQueryRules(map) });
  t.after(() => sim.dispose());
  await sim.ready;
  const [front, left, right, driver] = sim.playerStates, riders = [driver, front, left, right];
  const v = sim.query.vehicles.find(car => car.deployCall === kind), { seats } = v.spec;
  const tick = (n = 1) => { for (let i = 0; i < n; i++) sim.step(1 / 60); };
  assert.ok(front.combat.supportCalls.cast(kind, { x: 4, z: 14 }));
  tick(600);
  function approach(state, i) {
    const seat = seats[i], at = vehicleEntryPoint(v, seat, {});
    const side = seat.rear ? 0 : Math.sign(seat.entry[0]) * .72, back = seat.rear ? .72 : 0;
    state.player.place(at.x + side * Math.cos(v.yaw) - back * Math.sin(v.yaw), 0,
      at.z - side * Math.sin(v.yaw) - back * Math.cos(v.yaw));
    assert.equal(availableSeat(v, state.player.position), i);
    state.input.active = true;
    state.input.pressed.add("KeyF");
  }
  // A simultaneous attempt at the same door goes to one person, never its neighbour.
  approach(front, 1); approach(right, 1); tick(9);
  assert.ok(v.boarding[1] === front.player && !right.runtime.boarding && !right.player.vehicle);
  assert.ok(v.doors[1] > 0 && !v.doors[0] && !v.engineOn);
  assert.equal(availableSeat(v, right.player.position), -1);
  approach(right, 3); approach(left, 2); approach(driver, 0); tick(10);
  assert.ok(v.doors.every(d => d > 0) && v.doors[1] > v.doors[0]);
  tick(60);
  assert.ok(v.occupied && v.engineOn && !v.boardingPlayer && v.doors.every(d => !d));
  for (const [i, state] of riders.entries()) {
    assert.equal(state.player.vehicleSeat, i);
    assert.ok(v.occupants[i] === state.player && state.player.vehicle === v && state.player.damageBody === v.collider);
    assert.equal(!!state.runtime.driving, !i);
  }
  left.input.pressed.add("KeyE"); tick();
  assert.equal(left.player.vehicleSeat, 2, "no free place");
  const start = v.z;
  front.input.keys.add("KeyW"); tick(50); front.input.keys.clear();
  assert.ok(Math.abs(v.z - start) < .1, "passengers cannot accelerate");
  driver.input.keys.add("KeyW"); tick(90); driver.input.keys.clear();
  assert.ok(v.z > start + 1);
  for (let i = 1; i < seats.length; i++) {
    const p = riders[i].player.position, at = vehicleSeatPoint(v, seats[i], {});
    assert.ok(Math.hypot(p.x - at.x, p.y - at.y, p.z - at.z) < .001, "the passenger follows even a later driver's turn");
  }
  driver.input.keys.add("Space"); tick(120); driver.input.keys.clear();
  front.input.pressed.add("KeyF"); tick(55);
  assert.ok(!front.player.vehicle && front.player.vehicleSeat === -1 && v.occupied && v.engineOn && v.collider.occludes === false);
  assert.equal(availableSeat(v, front.player.position), 1, "still at the passenger door");
  driver.input.pressed.add("KeyF"); tick(55);
  assert.ok(!driver.player.vehicle && v.occupied && !v.engineOn);
  right.input.pressed.add("KeyE"); tick();
  assert.ok(!v.occupants[0] && !right.runtime.driving && !v.engineOn && v.occupants[3] === right.player, "looking over the shoulder never changes seats");
  left.input.pressed.add("KeyF"); right.input.pressed.add("KeyF"); tick(60);
  assert.ok(!v.occupied && !v.boardingPlayer && v.occupants.every(p => !p) && !v.engineOn && v.collider.occludes !== false);
  approach(front, 1); approach(driver, 0); tick(8);
  front.combat.vitals.health = 0; tick(50);
  assert.ok(!v.boardingPlayer && !v.occupants[1] && !v.doors[1] && v.occupants[0] === driver.player);
  approach(left, 2); tick(50);
  driver.combat.vitals.health = 0; tick(3);
  assert.ok(!v.occupants[0] && !v.engineOn && v.occupied && v.occupants[2] === left.player);
  left.combat.vitals.health = 1; v.collider.hp = 0; tick(5);
  assert.ok(v.broken && !v.occupied && !left.player.vehicle && left.player.vehicleSeat === -1);
});
test("the sortie has the picked guns, grenades and calls", () => {
  const session = createCoopSession(SHOULDER_GAME.map, encodeLoadout(kit, { ...defaultLoadout(kit), primary: "smg", grenade: "fire-grenade", calls: ["sionSnipe", null, null, null] }));
  assert.equal(session.equipment.primary.kind, "smg");
  assert.deepEqual([session.count("fire-grenade"), session.count("grenade")], [2, 0]);
  assert.deepEqual(session.raid.calls, ["reinforce", "resupply", "sionSnipe"]);
  assert.throws(() => createCoopSession(SHOULDER_GAME.map, "pistol"));
});
test("every gun offered has its stats", () => {
  for (const kind of [...kit.primaries, ...kit.sidearms]) for (const { share, text } of gunStats(SHOULDER_GAME, kind))
    assert.ok(share > 0 && share <= 1 && text, kind);
});
test("squadmates swap loose kit guns with both ammo counts and return with their own pick", async t => {
  const { kit, rules } = SHOULDER_GAME, dt = 1 / 60;
  const map = { id: SHOULDER_GAME.map, spawn: { x: 0, z: 0 }, width: 100, depth: 100, height: () => 0 };
  const players = ["carbine", "smg", "shotgun", "marksman"].map((primary, i) => {
    const pick = { ...defaultLoadout(kit), primary, sidearm: kit.sidearms[i % 3], grenade: kit.grenades[i % 2] };
    return { session: createCoopSession(map.id, encodeLoadout(kit, pick)), spawn: { x: i * 6, z: 0 } };
  });
  const sim = createSimulation({ map, players, world: new WorldQueryRules(map), session: players[0].session });
  t.after(() => sim.dispose());
  await sim.ready;
  const [host, rider, taker, observer] = sim.playerStates, { session, combat } = rider;
  const tick = (count = 1) => { for (let i = 0; i < count; i++) sim.step(dt); };
  const grab = state => {
    state.input.pressed.add("KeyF");
    return sim.step(dt).events.filter(e => e.type === "audio.play" && e.values.name === "cue" &&
      e.actor === "inventory:" + state.index).map(e => e.values.args[0]);
  };
  for (const state of sim.playerStates) state.input.active = true;
  const calls = combat.supportCalls;
  calls.cast("cannaCannon", { x: 6, z: 6 });
  tick(150);
  rider.player.place(6, 0, 6);
  assert.deepEqual(grab(rider), ["supply:take"]);
  const { primary, sidearm, support } = session.equipment;
  assert.equal(support.kind, "cannaCannon");
  primary.rounds = 7; primary.reserve = 0;
  support.rounds = 0; support.reserve = 3;
  session.consume("fire-grenade", 1); session.consume("marshmallowBite", 2);
  combat.grenades.hold("fire-grenade");
  calls.cooldowns.set("resupply", 100);
  combat.vitals.health = 0;
  tick();
  const table = session.raid.containers, drops = Object.values(table);
  assert.equal(drops.length, 3);
  assert.ok(drops.every(drop => drop.dropped && Math.abs(drop.x - 6) < 1 && Math.abs(drop.z - 6) < 1));
  assert.equal(session.spares.size, 0);
  assert.equal(combat.weapons.size, 0);
  assert.equal(combat.grenades.held, false);
  assert.deepEqual(host.inventory.inReach(), []);
  const view = new WorkerViewState(sim, observer.index, true);
  assert.ok(view.fill().session);
  assert.equal(view.fill().session, null);
  const old = taker.session.equipment.primary;
  old.rounds = 5; old.reserve = 19;
  const spot = drops.find(d => d.kitSlot === "primary");
  taker.player.place(spot.x, 0, spot.z);
  assert.deepEqual(grab(taker), ["weapon:recover"]);
  assert.equal(taker.session.equipment.primary, primary);
  assert.deepEqual([primary.rounds, primary.reserve], [7, 0]);
  assert.equal(taker.session.spares.has(old.id), false);
  assert.equal(view.fill().session.raid.containers[spot.id].grid.entries[0].item.id, old.id);
  assert.equal(taker.runtime.interactionStack.length, 3);
  const index = taker.runtime.interactionStack.findIndex(row => row.target.kitSlot === "support");
  for (let i = 0; i < index; i++) taker.input.wheel.push(1);
  assert.deepEqual(grab(taker), ["weapon:recover"]);
  assert.equal(taker.session.equipment.support, support);
  assert.deepEqual([support.rounds, support.reserve], [0, 3]);
  assert.equal(Object.keys(table).length, 2);
  assert.ok(!taker.player.inventoryOpen);
  assert.equal(taker.input.active, true);
  host.player.place(spot.x, 0, spot.z);
  grab(host);
  assert.equal(host.session.equipment.primary, old);
  assert.deepEqual([old.rounds, old.reserve], [5, 19]);
  // The next fall drops what was picked up, while the pod carries the
  // original shotgun. The first rider's drops stay where they were.
  taker.player.place(-8, 0, 0);
  taker.combat.vitals.health = 0;
  tick();
  assert.equal(Object.keys(table).length, 5);
  assert.ok(Object.values(table).some(d => d.kitSlot === "support" && d.grid.entry(support.id) && d.spares === 3));
  host.combat.supportCalls.cast("reinforce", { x: 0, z: -10 });
  const remaining = calls.wait("resupply"), ticks = 450 + Math.ceil(rules.reinforceDelay / dt);
  tick(ticks);
  assert.equal(taker.combat.active.instance.kind, "shotgun");
  assert.equal(taker.session.equipment.support, null);
  assert.equal(rider.player.dead, false);
  assert.equal(combat.active.instance.kind, "smg");
  assert.notEqual(session.equipment.primary.id, primary.id);
  assert.equal(session.equipment.sidearm.kind, sidearm.kind);
  assert.equal(session.equipment.support, null);
  assert.equal(session.equipment.primary.reserve, rules.weaponRules.guns.smg.packRounds);
  assert.deepEqual([session.count("fire-grenade"), session.count("marshmallowBite")], [2, 2]);
  assert.equal(calls.usesLeft("cannaCannon"), 0);
  assert.ok(remaining > 99 && Math.abs(calls.wait("resupply") - (remaining - ticks * dt)) < 1e-6);
  assert.equal(table[spot.id], spot);
});
test("a fixed field kit warms party weapons and deliveries, keeping the full pool for loot", () => {
  const map = { id: SHOULDER_GAME.map };
  const pick = primary => encodeLoadout(kit, { ...defaultLoadout(kit), primary });
  const session = createCoopSession(map.id, pick("carbine"));
  const solo = kitEquipment(map, session);
  assert.ok(solo.has("pistol") && solo.has("cannaCannon"));
  assert.ok(!modelPreloads(solo).includes("polanMusket"));
  const players = ["carbine", "polanMusket", "smg", "shotgun"].map(primary => ({ pick: pick(primary) }));
  const coop = { raid: { players } }, raid = { map, session, coop, players };
  const ids = modelPreloads(kitEquipment(map, session, coop));
  assert.ok(!MODEL_PRELOADS.includes("home_microwave") && !ids.includes("home_microwave"));
  assert.ok(ids.includes("polanMusket") && ids.includes("cannaCannon"));
  assert.ok(MODEL_PRELOADS.includes("dianaAxe") && !ids.includes("dianaAxe"));
  assert.equal(gearReserve("dianaAxe", 6)(raid), 0);
  assert.equal(gearReserve("pistol", 2, true)(raid), players.length);
  assert.equal(gearReserve("polanMusket", 6)(raid), 6);
  assert.equal(gearReserve("dianaAxe", 6)({ ...raid, map: { ...map, lootEnabled: true } }), 6);
  assert.equal(kitEquipment(map, session, { raid: { players: [{ pick: "invalid" }] } }), null);
});
