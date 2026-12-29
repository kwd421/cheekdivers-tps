import assert from "node:assert/strict";
import { test } from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import { Group, PerspectiveCamera, Quaternion, Scene, Texture, TextureLoader, Vector3 } from "three";
import { CALLS } from "../../dist/js/content/calls.js";
import { READY_MEDIA } from "../../dist/js/content/ready-media.js";
import { SHOULDER_GAME } from "../../dist/js/content/games/shoulder.js";
import { createCoopSession } from "../../dist/js/rules/simulation/coop-loadout.js";
import { choicesFor, defaultLoadout, encodeLoadout, withCall } from "../../dist/js/rules/simulation/loadout.js";
import { CoopFrames, viewActor } from "../../dist/js/rules/simulation/coop-frames.js";
import { CoopWire } from "../../dist/js/rules/simulation/coop-wire.js";
import { aimDeployable, supportDeployableModel } from "../../dist/js/view/combat/support-deployable-models.js";
import { at, dt, raid, types } from "./lib/field-raid.mjs";
import { unitRow } from "./lib/tps-unit.mjs";
import { prepareRuntimeObjects, disposeRuntimeObjects } from "../../dist/js/view/core/runtime-objects.js";

test("only the caller sees a blocked drop, without losing a charge or starting a cooldown", async t => {
  const wall = { x: 5, z: 5, w: 2, d: 2, minY: 0, maxY: 3, kind: "wall" };
  const sim = await raid(t, { id: SHOULDER_GAME.map, players: [{}, {}, {}, {}], colliders: [wall] });
  const frames = new CoopFrames(sim);
  const calls = sim.playerStates[3].combat.supportCalls;
  for (const kind of ["truckDrop", "grandeurDrop", "carrotMortar"]) {
    const uses = calls.usesLeft(kind);
    assert.equal(calls.cast(kind, wall), false);
    assert.equal(calls.usesLeft(kind), uses);
    assert.ok(calls.ready(kind));
    assert.ok(sim.playerStates[3].runtime.message.startsWith(CALLS[kind].label));
  }
  const notices = [];
  const read = (index, events) => {
    for (const e of events) if (e.type === "game.message" && e.values.a) notices.push([index, e.values.a]);
  };
  read(0, sim.step(dt).events.filter(e => viewActor(e, 0)));
  frames.tick(0, 0, [], ({ index, buffer, size }) => {
    const bytes = new Uint8Array(buffer);
    // Each guest receives its own first packet and string dictionary.
    if (bytes[0] === 1) {
      const { events, updates } = new CoopWire().decode(bytes, size);
      read(index, events.concat(updates));
    }
    frames.release(index, buffer);
  });
  assert.deepEqual(notices, [[3, sim.playerStates[3].runtime.message]]);
  assert.equal(calls.cast("carrotMortar", { x: 0, z: 7 }), 0);
});

test("a guest's selected mortar fires from its bore to 70 m and both clients see one high arc", async t => {
  const { kit, map } = SHOULDER_GAME, kind = "carrotMortar", { cover, label } = CALLS[kind];
  assert.equal(choicesFor(kit, "call0").filter(k => k === kind).length, 1);
  assert.ok(READY_MEDIA.calls[kind].path && label === "캐노아 박격포");
  const loadout = withCall(defaultLoadout(kit), 0, kind);
  const session = createCoopSession(map, encodeLoadout(kit, loadout));
  const sim = await raid(t, { id: map, weapon: "carbine", players: [{}, { session }] });
  const { combat } = sim.playerStates[1], { supportCalls } = combat;
  assert.equal(supportCalls.known.filter(k => k === kind).length, 1);
  const target = sim.ai.spawn({ role: "guard", profile: unitRow("signaller"), points: [[42, 63]] });
  sim.ai.freeze(target, true);
  const frames = new CoopFrames(sim), wire = new CoopWire(), host = [], guest = [];
  const read = (frame, out) => {
    for (const { type, values: { a, b, c, d } } of frame.events) {
      if (type === "grenade.create") out.push([type, a, b, c.x, c.y, c.z, d, c.target]);
      if (type === "cover.load") out.push([type, a, b]);
      if (type === "cover.aim") out.push([type, a, b, c, !!d]);
      if (type === "grenade.capture") out.push([type, a, b.x, b.y, b.z]);
      if (type === "grenade.explode") out.push([type, a.x, a.y, a.z, c.radius]);
    }
  };
  const send = ({ index, buffer, size }) => {
    const bytes = new Uint8Array(buffer);
    if (bytes[0] === 1) read(wire.decode(bytes, size), guest);
    frames.release(index, buffer);
  };
  const place = () => assert.equal(supportCalls.cast(kind, { x: 0, z: 7 }), 0);
  const first = Math.ceil(cover.sentry.aimSeconds / dt) - 1;
  let peak = 0, impacts = 0, height, pitch = cover.sentry.elevation.min;
  for (let tick = 0; tick < first + 96; tick++) {
    const frame = sim.step(dt, undefined, [], tick === 0 ? place : undefined);
    read(frame, host);
    frames.tick(tick, tick ? dt : 0, [], send);
    if (tick === 0) height = types(frame, "cover.place")[0].c;
    const [aim] = types(frame, "cover.aim"), [shot] = types(frame, "grenade.create");
    if (tick <= first) {
      assert.ok(aim.c > pitch && aim.c - pitch < 2, "the barrel rises without a single-frame snap");
      pitch = aim.c;
    }
    if (tick < first) assert.ok(!shot && !aim.d);
    if (tick === first) {
      assert.equal(shot.b, cover.sentry.shell);
      assert.deepEqual(shot.c.target, { x: 42, y: combat.grenades.floorHeight(42, 63), z: 63 });
      assert.equal(shot.d, 6);
      const launched = frame.events.filter(e => e.type === "audio.play" && e.values.name === "weapon" &&
        e.values.args[0] === "shot" && e.values.args[1] === cover.sentry.launchSound);
      assert.equal(launched.length, 1);
      assert.ok(new Vector3().copy(launched[0].values.args[3]).distanceTo(shot.c) < 1e-6);
      assert.ok(aim.d && aim.c > 45);
      const model = supportDeployableModel(cover.look, cover.sentry);
      model.position.set(0, height, 7);
      aimDeployable(model, aim.b, aim.c);
      const velocity = combat.grenades.physics.velocity(combat.grenades.live[0].handle);
      assert.ok(model.muzzle.getWorldPosition(new Vector3()).distanceTo(shot.c) < 1e-6);
      assert.ok(model.muzzle.getWorldDirection(new Vector3()).angleTo(new Vector3().copy(velocity)) < 1e-5);
    }
    for (const { b } of types(frame, "grenade.capture")) peak = Math.max(peak, b.y);
    for (const { a, c } of types(frame, "grenade.explode")) {
      impacts++;
      assert.ok(Math.abs((tick - first) * dt - cover.sentry.elevation.flightTime) <= 2 * dt && peak > 18);
      assert.ok(Math.hypot(a.x - 42, a.z - 63) < .1);
      assert.equal(c.radius, 6);
      assert.equal(target.health, 0, "a direct hit drops the 300 HP squad leader");
    }
  }
  assert.equal(impacts, 1);
  assert.deepEqual(guest, host);
});

test("the optional salute spends four rounds within 5 m of the first mark even if the enemy leaves", async t => {
  const { kit, map } = SHOULDER_GAME, kind = "carrotMortar", spec = CALLS[kind].cover.sentry;
  assert.equal(spec.volley, undefined, "live loadouts only use the single shot");
  spec.volley = { singles: 0, rounds: 4, spacing: .6, radius: 5 };
  t.after(() => { delete spec.volley; });
  const session = createCoopSession(map, encodeLoadout(kit, withCall(defaultLoadout(kit), 0, kind)));
  const sim = await raid(t, { id: map, players: [{}, {}, {}, { session }] });
  const target = at(sim, { role: "guard", profile: unitRow("signaller") }, 0, 42);
  sim.ai.freeze(target, true);
  const place = () => assert.equal(sim.playerStates[3].combat.supportCalls.cast(kind, { x: 0, z: 7 }), 0);
  const load = [], shots = [], impacts = [];
  for (let tick = 0; tick < 300; tick++) {
    const f = sim.step(dt, undefined, [], tick ? undefined : place);
    for (const { b } of types(f, "cover.load")) load.push(b);
    for (const { c } of types(f, "grenade.create")) shots.push({ tick, ...c.target });
    for (const { a } of types(f, "grenade.explode")) impacts.push({ ...a });
    if (tick === 107) target.place(50, 0, 58);
  }
  assert.deepEqual(load, [4]);
  assert.deepEqual(shots.map(s => s.tick), [100, 136, 172, 208]);
  assert.equal(impacts.length, 4);
  assert.equal(sim.ai.world.dynamic.find(r => r.deployCall === kind && !r.disabled).shellsLeft, spec.ammo - 4);
  for (const [i, s] of shots.entries()) {
    assert.ok(Math.hypot(s.x, s.z - 42) <= (i ? 5 : 0));
    assert.ok(Math.hypot(s.x - impacts[i].x, s.z - impacts[i].z) < .15);
  }
});

test("the mortar penetrates tier 3 in both blast zones and stops at tier 4", async t => {
  const sim = await raid(t, { id: SHOULDER_GAME.map });
  const spawn = (unit, x, z) => at(sim, { role: "guard", profile: unitRow(unit) }, x, z);
  // Use explicit medium plates for equality. Patrol leaders now wear tier 2.
  const plated = x => at(sim, { role: "guard", profile: { ...unitRow("signaller"), armor: { default: 3 } } }, x, 22);
  const inner = plated(0), outer = plated(4), leader = spawn("signaller", -4, 22);
  const heavy = spawn("overseer", -2, 22), light = spawn("sawer", 0, 26);
  // Prevent the live health pool from capping the measured damage.
  for (const e of [inner, outer, heavy, light, leader]) e.vitals.health = e.vitals.maxHealth = 600;
  sim.combat.grenades.explode({ x: 0, y: .25, z: 22 }, CALLS.carrotMortar.cover.sentry.blast);
  assert.deepEqual([inner, outer, heavy, light, leader].map(e => e.vitals.maxHealth - e.health), [360, 150, 0, 250, 250]);
});

test("a mortar losing lock turns from its current pose and takes the next target's position on release", async t => {
  const sim = await raid(t, { id: SHOULDER_GAME.map, weapon: "carbine" });
  const spawn = (x, z) => {
    const enemy = sim.ai.spawn({ role: "guard", profile: unitRow("trooper"), points: [[x, z]] });
    sim.ai.freeze(enemy, true);
    return enemy;
  };
  const near = spawn(15, 7), other = spawn(-28, 10);
  const place = () => assert.equal(sim.combat.supportCalls.cast("carrotMortar", { x: 0, z: 7 }), 0);
  const lock = Math.ceil(CALLS.carrotMortar.cover.sentry.aimSeconds / dt);
  let prev, shots = 0;
  for (let tick = 0; tick < 13 + lock; tick++) {
    if (tick === 13) near.place(70.1, 0, 7);
    other.place(-28, 0, 10 + tick * .1);
    const frame = sim.step(dt, undefined, [], !tick ? place : undefined);
    const [aim] = types(frame, "cover.aim"), [shot] = types(frame, "grenade.create");
    if (prev) {
      assert.ok(Math.abs(aim.b - prev.b) < .18);
      assert.ok(Math.abs(aim.c - prev.c) < 3);
    }
    if (tick === 12) assert.ok(aim.b > 0);
    if (shot) {
      assert.equal(tick, 13 + lock - 1);
      assert.ok(aim.b < 0 && aim.d);
      assert.equal(shot.c.target.x, other.position.x);
      assert.equal(shot.c.target.z, other.position.z);
      shots++;
    }
    prev = aim;
  }
  assert.equal(shots, 1);
});

test("four mortar warnings stay at impact while their trails follow the shells without sampling terrain", async t => {
  const saved = globalThis.document;
  globalThis.document = { createElement: () => createCanvas(1, 1) };
  t.after(() => { globalThis.document = saved; });
  t.mock.method(TextureLoader.prototype, "load", () => new Texture());
  const { GrenadesView } = await import("../../dist/js/view/combat/grenades-view.js");
  const scene = new Scene(), camera = new PerspectiveCamera(), map = { id: SHOULDER_GAME.map };
  const world = { vehicles: [], floorHeightAt() { assert.fail("a fixed warning already has its ground height"); } };
  const ai = { world, map, players: Array(4) };
  await prepareRuntimeObjects(scene, new Group(), { ai, map });
  const g = new GrenadesView({ ai, view: { render: { scene, camera } } });
  t.after(() => { g.dispose(); disposeRuntimeObjects(scene); });
  const live = ai.players.fill(null).map((_, id) => {
    g.create(id, CALLS.carrotMortar.cover.sentry.shell, { x: id, y: 1, z: 0, target: { x: 10 + id, y: 2, z: 37 } }, 6);
    return { id, fuseTotal: 1.32, fuse: 1 };
  });
  const q = new Quaternion(), life = { alpha: .5, fixedStep: dt };
  for (const z of [4, 19, 35]) {
    for (const { id } of live) g.capture(id, { x: id + z / 4, y: 7, z }, q);
    g.draw(dt, life, live);
    for (const batch of [g.rings, g.fills]) {
      assert.equal(batch.mesh.count, 4);
      for (const { id } of live) {
        const offset = id * 16 + 12;
        assert.deepEqual(Array.from(batch.mesh.instanceMatrix.array.slice(offset, offset + 3)), [10 + id, 2, 37]);
      }
    }
    assert.equal(g.wakes.count, 4);
    assert.ok(g.wakes.position.array.every(Number.isFinite));
    assert.ok(Math.abs((g.wakes.position.getZ(0) + g.wakes.position.getZ(1)) / 2 - g.live.get(0).mesh.position.z) < 1e-5);
  }
  g.draw(dt, life, []);
  assert.deepEqual([g.rings.mesh.count, g.fills.mesh.count, g.wakes.count], [0, 0, 0]);
});

test("a guest can call a candy pitcher: 180 real rounds at 600 rpm, cover and the 75 m boundary matter", async t => {
  const { kit, map } = SHOULDER_GAME, kind = "candyPitcher";
  const loadout = withCall(defaultLoadout(kit), 0, kind);
  const session = createCoopSession(map, encodeLoadout(kit, loadout));
  const wall = { x: 6, z: 7, w: .5, d: 4, minY: 0, maxY: 3, kind: "wall" };
  const sim = await raid(t, { id: map, players: [{}, { session }], colliders: [wall] });
  const calls = sim.playerStates[1].combat.supportCalls;
  assert.equal(calls.known.filter(k => k === kind).length, 1);
  const { slot, rounds } = calls.sentries.slots.find(e => e.slot.deployCall === kind);
  assert.deepEqual([rounds.grade.name, rounds.tier, rounds.damage], ["왕사탕", 3, 50]);
  const target = at(sim, { role: "guard", profile: unitRow("signaller") }, 0, 82.05);
  sim.ai.freeze(target, true);
  sim.step(dt, undefined, [], () => assert.equal(calls.cast(kind, { x: 0, z: 7 }), 0));
  for (let i=0; i<60; i++) sim.step(dt);
  assert.equal(slot.shellsLeft, 180, "outside acquisition range");
  target.place(14, 0, 7);
  for (let i=0; i<60; i++) sim.step(dt);
  assert.equal(slot.shellsLeft, 180, "no fire through a wall");
  target.place(0, 0, 82);
  let round;
  for (let i=0; i<60 && !round; i++) round = types(sim.step(dt), "tracer.begin")[0];
  assert.equal(round.ammo, "ammoRifle");
  assert.equal(round.projectileLook, "stripedCandy");
  assert.ok(round.position.z > 7.55 && round.position.z < 7.57, "from the muzzle");
  target.place(14, 0, 7);
  let end;
  for (let i=0; i<12 && !end; i++) end = types(sim.step(dt), "tracer.end")[0];
  assert.ok(Math.abs(end.travelled-75)<1e-8, "no inherited weapon range multiplier");
  target.place(0, 0, 24);
  target.vitals.health = target.vitals.maxHealth = 1e6;
  target.vitals.undying = true;
  const ticks = [];
  let impacts = 0;
  for (let i=0; i<1200; i++) {
    const frame=sim.step(dt);
    if (types(frame,"cover.aim").some(e=>e.d)) ticks.push(i);
    impacts += types(frame,"tracer.end").length;
    if (impacts === 1) assert.equal(target.health, 1e6-50);
  }
  assert.equal(ticks.length, 179);
  assert.equal(impacts, 179);
  assert.ok(ticks.every((v,i)=>v === ticks[0]+i*6));
  assert.ok(slot.disabled && slot.shellsLeft === 0 && slot.hp > 0);
});
