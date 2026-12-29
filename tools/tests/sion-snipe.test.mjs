import assert from "node:assert/strict";
import test from "node:test";
import { CALLS } from "../../dist/js/content/calls.js";
import { CASTS, skyFire, skyFlight } from "../../dist/js/rules/combat/call-casts.js";
import { createKitSession } from "../../dist/js/rules/simulation/kit-session.js";
import { bodySize, pickCallTarget } from "../../dist/js/rules/combat/call-targets.js";
import { ENEMY_BODIES } from "../../dist/js/content/actors/simulation-body.js";
import { FIELD_FACTIONS } from "../../dist/js/content/maps/mapgen/factions/index.js";
import { changedUnit } from "../../dist/js/content/games/rule-changes.js";
import { rulesOf } from "../../dist/js/content/games/rules-of.js";
import { aimAt, dt, loadoutWith, raid, types } from "./lib/field-raid.mjs";
import { SHOULDER, unitRow } from "./lib/tps-unit.mjs";

const { trooper, carrier, colossus } = FIELD_FACTIONS.machine.roles;

// The call as a game has it (its rules' callChanges over CALLS).
const snipeIn = id => (rulesOf({ id }).calls ?? CALLS).sionSnipe;
// Sion's snipe = Helldivers 2's Orbital Railcannon Strike in the third-person
// game only (user 2026-12-18): the largest enemy within its 30 m search of
// the beacon, followed until the shot at castSeconds into the cast; its hit
// on that one alone (10000, armour piercing), its splash (100 in 2.5 m) on
// everyone else round it.
test("Sion's snipe (third person): the railcannon's numbers", () => {
  const call = snipeIn("shoulder-random");
  assert.deepEqual([call.code, call.callSeconds, call.castSeconds, call.target, call.hit, call.splash, call.cooldown],
    [["up", "right", "down", "up"], 1.5, 2, { pick: "largest", search: 30 }, { damage: 10000, armorPiercing: true, tier: 6 },
      { radius: 2.5, damage: 100, falloff: false, overhead: true }, 180]);
});

// The top-down field and the extraction game keep the snipe as it was: the
// nearest enemy within 5 m, 100 on everyone within 1.5 m, no cooldown, no
// piercing hit.
test("Sion's snipe (top-down field, extraction): the old numbers", () => {
  for (const id of ["fixture", "basement-map1"]) {
    const call = snipeIn(id);
    assert.deepEqual([call.code, call.callSeconds, call.castSeconds, call.target, call.hit, call.splash, call.cooldown],
      [["up", "right", "down", "up"], 1.5, 2, { pick: "nearest", search: 5 }, undefined,
        { radius: 1.5, damage: 100, falloff: false, overhead: true }, 0], id);
  }
});

// The pick: the largest body in the search wins over nearer ones; nearest
// picks the nearest; equals go to the nearer; nothing outside the search,
// nothing fallen.
test("A call's target rule: largest or nearest in its search", () => {
  const enemy = (x, z, appearance, alive = true) => ({ position: { x, y: 0, z }, alive, bodyProfile: ENEMY_BODIES[appearance] });
  const near = enemy(1, 0, "trooper"), tank = enemy(20, 0, "carrier"), far = enemy(0, 31, "colossus");
  const beacon = { x: 0, z: 0 };
  assert.ok(bodySize(tank) > bodySize(near) && bodySize(enemy(0, 0, "colossus")) > bodySize(tank));
  assert.equal(pickCallTarget({ pick: "largest", search: 30 }, [near, tank, far], beacon), tank, "outside 30 m is not seen");
  assert.equal(pickCallTarget({ pick: "nearest", search: 30 }, [tank, near], beacon), near);
  const twin = enemy(5, 0, "carrier");
  assert.equal(pickCallTarget({ pick: "largest", search: 30 }, [tank, twin, near], beacon), twin, "the nearer of equals");
  assert.equal(pickCallTarget({ pick: "largest", search: 30 }, [enemy(3, 0, "carrier", false), near], beacon), near, "not a fallen one");
  assert.equal(pickCallTarget({ pick: "largest", search: 5 }, [tank], beacon), null);
  assert.throws(() => pickCallTarget({ pick: "loudest", search: 5 }, [tank], beacon));
});

// Throw the beacon at (0, 10) and step until the shot lands.
function snipe(sim, x = 0, z = 10) {
  const call = sim.combat.supportCalls.calls.sionSnipe, { supportCalls: support, grenades } = sim.combat, input = sim.commands[0];
  sim.ai.freeze = true;
  input.callHeld = true;
  input.callKeys.push(...call.code);
  sim.step(dt);
  assert.equal(grenades.held, "sionSnipe");
  input.callHeld = false;
  aimAt(input, x, 0, z);
  input.buttons.add(2);
  input.clicks.push({ button: 0 });
  sim.step(dt);
  input.buttons.clear();
  const dealt = new Map(), cues = [], shots = [], aims = new Set(), fell = new Set(), targets = new Set();
  let castAt = null, hitAt = null, time = 0;
  for (let i = 0; i < 900 && hitAt === null; i++) {
    const frame = sim.step(dt);
    time += dt;
    const cast = support.casts.find(c => c.kind === "sionSnipe");
    if (cast) targets.add(cast.target);
    if (castAt === null && cast) castAt = time;
    for (const e of types(frame, "audio.play")) {
      if (e.name === "cue") cues.push([e.args[0], time, e.args[1].at]);
      if (e.name === "weapon" && e.args[0] === "shot" && e.args[1] === call.weapon) shots.push([time, e.args[3], e.args[2]]);
    }
    for (const e of types(frame, "support.update")) for (const c of e.b.casts) aims.add(c.aim);
    for (const e of types(frame, "damage.enemy")) {
      dealt.set(e.a, (dealt.get(e.a) ?? 0) + e.b.damage);
      hitAt ??= time;
    }
  }
  for (const enemy of sim.ai.enemies) if (!enemy.alive) fell.add(enemy.id);
  return { call, support, dealt, cues, shots, aims, fell, targets, castAt, hitAt };
}
const spawn = (sim, profile, x, z) => sim.ai.spawn({ role: "guard", profile, points: [[x, z], [x, z + 1]] });

test("Sion's overhead splash uses the common damage curve before armour and spares the direct hit", async t => {
  const sim = await raid(t, { id: SHOULDER }), support = sim.combat.supportCalls, base = support.calls.sionSnipe;
  // An alternate curve makes a bypass of the shared calculation observable.
  const call = { ...base, splash: { ...base.splash, tier: 2, innerRadius: .5, edgeDamage: 20, falloff: "linear" } };
  const group = [0, .5, 1.5, 2.5].map((x, i) =>
    spawn(sim, { ...unitRow(i < 2 ? "trooper" : "signaller"), health: 20000 }, x, 12));
  sim.context.run(() => CASTS.snipe.land(support, {
    kind: "sionSnipe", at: { x: 0, y: 15, z: 12 }, target: group[0], call, aim: 1,
  }));
  assert.deepEqual(group.map(enemy => 20000 - enemy.health), [10000, 100, 60 * .6, 0]);
});

test("the flagship charges through four players in eight pulses, then detonates just once", async t => {
  const players = Array.from({ length: 4 }, () => ({
    session: createKitSession(SHOULDER, { ...loadoutWith("carbine"), calls: ["sionFleet"] }),
  }));
  const sim = await raid(t, { id: SHOULDER, players }), support = sim.combat.supportCalls;
  sim.players.forEach((p, i) => Object.assign(p.position, { x: [.5, 4.5, 9.5, 11.5][i], z: 0 }));
  const hp = sim.players.map(p => p.vitals.health);
  sim.context.run(() => support.cast("sionFleet", { x: 0, z: 0 }));
  const cast = support.casts[0], flagship = cast.shells.find(shell => shell.grow);
  cast.shells = [flagship]; // Isolate the charge and burst from the forty escort rounds.
  cast.age = flagship.hit;
  const bursts = [], ticks = [];
  for (let i = 1; i <= 128; i++) {
    const n = flagship.ticks, frame = sim.step(dt);
    if (flagship.ticks !== n) ticks.push(i);
    for (const event of types(frame, "grenade.explode")) bursts.push(flagship.ticks);
  }
  assert.equal(ticks.length, 8);
  ticks.forEach((frame, i) => assert.ok(Math.abs(frame * dt - (i + 1) * .25) <= dt + 1e-8));
  assert.deepEqual(bursts, [8]);
  assert.deepEqual(sim.players.map((p, i) => hp[i] - p.vitals.health), [140, 125, 105, 0]);
});

// Where calls happen in the world (rules callsInWorld: the third-person game)
// her shot comes from the sky; elsewhere it is the scope's, heard as it hits.
for (const [id, inWorld] of [["fixture", false], ["shoulder-random", true]])
test(`Sion's snipe (${id}): the target takes its hit, those round it its splash, at castSeconds`, async t => {
  const sim = await raid(t, { weapon: "pistol", armor: false, id });
  const tough = { ...trooper, health: 50000 };
  const target = spawn(sim, tough, 0, 12), beside = spawn(sim, tough, 2, 12), away = spawn(sim, tough, 3, 12);
  const r = snipe(sim);
  t.diagnostic(JSON.stringify({ castAt: r.castAt, hitAt: r.hitAt, cues: r.cues, shots: r.shots, dealt: [...r.dealt] }));
  assert.ok(r.castAt !== null, "the cast starts");
  assert.ok(Math.abs(r.hitAt - r.castAt - r.call.castSeconds) <= 2 * dt, "the shot at castSeconds into the cast");
  if (inWorld) {
    assert.equal(r.dealt.get(target.id), 10000, "the target: the hit alone");
    assert.equal(r.dealt.get(beside.id), 100, "within its splash");
    assert.equal(r.support.cooldowns.get("sionSnipe") > r.call.cooldown - 1, true, "its cooldown runs");
  } else {
    assert.equal(r.dealt.get(target.id), 100, "the target: the splash, no hit of its own");
    assert.equal(r.dealt.get(beside.id), undefined, "2 m off: outside its 1.5 m");
    assert.equal(r.support.cooldowns.has("sionSnipe"), false, "no cooldown");
  }
  assert.equal(r.dealt.get(away.id), undefined, "outside its splash");
  assert.equal(r.shots.length, 1);
  if (!inWorld) {
    assert.deepEqual([r.cues.length, [...r.aims]], [0, [null]]);
    assert.ok(Math.abs(r.shots[0][0] - r.hitAt) <= dt && !r.shots[0][1], "heard as it hits, at the listener");
    return;
  }
  assert.deepEqual(r.cues.map(([name]) => name), ["sionSnipe:aim", "sionSnipe:land"]);
  assert.ok(Math.abs(r.cues[0][1] - r.castAt) <= dt, "the laser heard as the cast starts");
  assert.equal(r.cues[1][1], r.hitAt);
  assert.ok(Math.abs(r.cues[1][2].y) < 1, "impact heard at the target, below the shot");
  // The view gets the target's own aim height, for the laser and the round.
  assert.deepEqual([...r.aims], [target.bodyProfile?.aimHeight ?? 0.77]);
  // Her rifle heard once, from up the sky, as her round leaves to land at castSeconds.
  assert.ok(Math.abs(r.shots[0][0] - r.castAt - skyFire(r.call)) <= 2 * dt, "fired before the hit by the round's flight");
  assert.ok(Math.abs(r.shots[0][1].y - r.call.sky.height) < 1, "heard from up the sky");
  assert.equal(r.shots[0][2], r.call.sky.shotLevel);
});

// Under the third-person game's tier armour, its units as that game has them:
// troopers nearer the beacon, the cannon tank (1600, tier 5) further off: the
// laser takes the tank and one hit (tier 6) fells it; the troopers are untouched.
test("Sion's snipe (shoulder-random): the largest is picked and falls through its armour", async t => {
  const id = "shoulder-random", sim = await raid(t, { weapon: "pistol", id });
  const as = (row, unit) => changedUnit(rulesOf({ id }).enemyChanges, { ...row, unit });
  const troopers = [spawn(sim, as(trooper, "trooper"), 0, 10), spawn(sim, as(trooper, "trooper"), 1, 11)];
  const tank = spawn(sim, as(carrier, "carrier"), 0, 18);
  const r = snipe(sim);
  assert.deepEqual([...r.targets], [tank], "the laser on the tank");
  assert.ok(r.fell.has(tank.id), "the tank falls to one hit");
  for (const trooperUnit of troopers) assert.equal(r.dealt.get(trooperUnit.id), undefined);
});

// In the top-down field the nearest is picked: the trooper on the beacon, not the tank.
test("Sion's snipe (fixture): the nearest is picked", async t => {
  const sim = await raid(t, { weapon: "pistol", id: "fixture" });
  const near = spawn(sim, trooper, 0, 10), tank = spawn(sim, carrier, 0, 18);
  const r = snipe(sim);
  assert.deepEqual([...r.targets], [near]);
  assert.equal(r.dealt.get(tank.id), undefined);
});

// Under the tier armour its hit is tier 6: the colossus's own tier, so 60% of
// it (6000 of 300000) and it stands; through anything under 6 whole.
test("Sion's snipe (third person): the colossus stands; its hit pierces armour", async t => {
  const id = "shoulder-random", sim = await raid(t, { weapon: "pistol", id });
  const giant = spawn(sim, changedUnit(rulesOf({ id }).enemyChanges, { ...colossus, unit: "colossus" }), 0, 12);
  let r = snipe(sim);
  assert.deepEqual([r.dealt.get(giant.id), giant.alive], [6000, true]);
  const sim2 = await raid(t, { weapon: "pistol", id });
  const plate = spawn(sim2, { ...trooper, health: 50000, armor: { default: 5 } }, 0, 12);
  r = snipe(sim2);
  assert.equal(r.dealt.get(plate.id), 10000, "tier 6 through tier 5 whole");
});

// The laser (view/combat/sky-shot.js) is on the target before she fires; the
// round comes at the weapon's bullet speed (The Exit: 186 m/s).
test("Sion's snipe: its laser is on the target before she fires", () => {
  const call = CALLS.sionSnipe, { sky } = call, fire = skyFire(call);
  assert.ok(Math.abs(skyFlight(call) - sky.height * Math.hypot(1, sky.lean, sky.slant ?? 0) / 186) < 1e-9);
  assert.ok(sky.settle < fire && fire < call.castSeconds);
});
