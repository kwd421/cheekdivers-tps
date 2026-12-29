// TPS armour, damage and stagger. The top-down pack has independent balance.
import assert from "node:assert/strict";
import test from "node:test";
import { Vec3 } from "../../dist/js/engine/lib/math/vec3.js";
import { ARMOR_MODELS, tierShare } from "../../dist/js/rules/simulation/armor.js";
import { rulesOf } from "../../dist/js/content/games/rules-of.js";
import { SHOULDER_GAME } from "../../dist/js/content/games/shoulder.js";
import { FIELD_WEAPON_RULES, FIELD_GRENADE } from "../../dist/js/content/combat/field-weapons.js";
import { CALLS } from "../../dist/js/content/calls.js";
import { TPS_GUNS } from "../../dist/js/content/combat/tps-weapons.js";
import { effectiveWeaponRules } from "../../dist/js/rules/simulation/weapon-rules.js";
import { createCoopSession } from "../../dist/js/rules/simulation/coop-loadout.js";
import { defaultLoadout, encodeLoadout, gunStats } from "../../dist/js/rules/simulation/loadout.js";
import { aimAt, at, close, dt, raid, types } from "./lib/field-raid.mjs";
import { duel, unitRow } from "./lib/tps-unit.mjs";

const SHOULDER = { id: "shoulder-random" }, FIELD = { id: "fixture" };

test("a blast throws surviving infantry apart, then releases both", async t => {
  const { sim, enemy } = await duel(t, "trooper", 2, 0);
  const { player, combat } = sim;
  combat.grenades.explode({ x: 1, y: 1, z: 0 }, { radius: 4, damage: 5, tier: 6, stagger: 50 });
  const knocks = sim.events.records.filter(e => e.type === "actor.animation" && e.values.signal === "knock");
  assert.equal(knocks.length, 2);
  for (const { values } of knocks) assert.ok(values.push.y > 0 && values.push.kind === "blast");
  for (let i = 0; i < 54; i++) sim.step(dt);
  assert.ok(player.downed && enemy.downed);
  close(player.position.x, -6.75, .05);
  close(enemy.position.x, 8.75, .05);
  for (let i = 0; i < 18; i++) sim.step(dt);
  assert.ok(!player.downed && !enemy.downed);
});

test("armour can stop fragments without stopping blast displacement on infantry", async t => {
  const blast = { radius: 6, damage: 250, tier: 1, falloff: false };
  for (const [unit, pushed] of [["signaller", true], ["overseer", true], ["carrier", false]]) {
    const { sim, enemy } = await duel(t, unit, 10, 0);
    const hp = enemy.health;
    sim.combat.grenades.explode({ x: 8, y: 1, z: 0 }, blast);
    assert.equal(enemy.health, hp, unit);
    assert.equal(Boolean(enemy.downed), pushed, unit);
    const knocks = sim.events.records.filter(e => e.type === "actor.animation" && e.values.signal === "knock");
    assert.equal(knocks.length, Number(pushed));
    assert.ok(!sim.events.records.some(e => e.type === "damage.enemy" || e.type === "damage.confirm"));
    if (pushed) {
      for (let i = 0; i < 54; i++) sim.step(dt);
      close(enemy.position.x - 10, 6 / Math.sqrt(enemy.profile.mass ?? 1), .05);
    }
  }
});

test("a lethal blast sends each fall once, leaving both loot anchors in place", async t => {
  const { sim, enemy } = await duel(t, "trooper", 2, 0);
  sim.combat.grenades.explode({ x: 1, y: 1, z: 0 }, { radius: 4, damage: 2000, tier: 6, falloff: false });
  const falls = sim.events.records.filter(e => e.type === "actor.animation" && e.values.push);
  assert.equal(falls.length, 2);
  for (const { values, actor } of falls) {
    assert.equal(values.signal, "fall");
    assert.equal(Math.sign(values.push.x), actor === enemy.id ? 1 : -1);
    close(Math.abs(values.push.x), 7.5, .05); // Raising damage alone cannot boost launch speed.
    assert.ok(values.push.y > 0);
  }
  assert.deepEqual([sim.player.position.x, enemy.position.x], [0, 2]);
});

test("close frag and airstrike impulses carry farther than their edges with unchanged damage", async t => {
  for (const [blast, damage, distance, lift] of [[undefined, 300, 5.82, 5], [CALLS.eagleAirstrike.run.blast, 800, 9.31, 11.4]]) {
    const sim = await raid(t, SHOULDER), { player, combat } = sim;
    const spec = blast ?? combat.grenades.frag;
    combat.grenades.explode({ x: -1, y: .06, z: 0 }, spec);
    assert.equal(player.vitals.health, 1000 - damage);
    close(player.fallPush.y, lift, .05);
    assert.ok(player.forced.seconds > 2 * player.fallPush.y / 9.81);
    for (let i = 0; i < 185 && player.forced; i++) sim.step(dt);
    close(player.position.x, distance, .05);
    assert.ok(!player.forced);
    combat.grenades.explode({ x: player.position.x - spec.radius * .9, y: .06, z: 0 }, spec);
    assert.ok(player.forced.speed * player.forced.push < 5 && player.fallPush.y < 2);
  }
});

test("walls block blast damage and stop a throw, armour and sheltered riders stay put", async t => {
  const wall = { x: -2, z: 0, w: .4, d: 8, angle: 0, minY: 0, maxY: 3, kind: "wall" };
  const { sim, enemy } = await duel(t, "carrier", 2, 0, { colliders: [wall] });
  const blast = { radius: 5, damage: 5, tier: 6, falloff: false }, centre = { x: 1, y: 1, z: 0 };
  sim.combat.grenades.explode({ ...centre, x: -3 }, blast);
  assert.ok(!sim.player.downed && sim.player.vitals.health === 1000);
  sim.player.vitals.sheltered = true;
  sim.combat.grenades.explode(centre, blast);
  assert.ok(!sim.player.downed && !enemy.downed && enemy.health === 1595);
  sim.player.vitals.sheltered = false;
  sim.combat.grenades.explode(centre, blast);
  for (let i = 0; i < 36; i++) sim.step(dt);
  assert.ok(sim.player.downed && sim.player.position.x < -1 && sim.player.position.x > -1.8);
});

test("light TPS impacts keep the rocket and thrown-charge damage profiles", () => {
  for (const id of ["cannoneer", "overseer", "signaller", "shieldbearer"]) {
    const b = unitRow(id).rangeAttack.blast;
    assert.deepEqual([b.look, b.muffin, b.sound ?? "blast"], ["impact", false, "blast"]);
    assert.deepEqual([b.radius, b.innerRadius, b.damage, b.innerDamage, b.falloff],
      id === "cannoneer" || id === "overseer" ? [2, 1, 50, 50, false] : [2.5, 1.5, 40, 70, false]);
  }
});

test("tiers: a higher penetration lands whole, an equal one 60%, a lower one bounces", () => {
  const rules = rulesOf(SHOULDER).armorRules;
  assert.deepEqual([tierShare(2, 3, .6), tierShare(3, 3, .6), tierShare(4, 3, .6)], [1, .6, 0]);
  const out = {}, at = { position: { x: 0, z: 0 }, yaw: 0 }, from = (deg, location = "body") => ({ location,
    direction: { x: -Math.sin(deg * Math.PI / 180), z: -Math.cos(deg * Math.PI / 180) } });
  const share = (profile, deg, tier, location) => ARMOR_MODELS.tier(rules, profile, at, { ...from(deg, location), tier }, out).share;
  const shield = unitRow("shieldbearer").armor;
  assert.deepEqual([share(shield, 0, 2, "shield"), share(shield, 0, 2, "head"), share(shield, 0, 2), share(shield, 180, 2)], [0, .6, .6, .6]);
  assert.deepEqual([share(shield, 0, 4, "shield"), share(shield, 0, 5, "shield")], [.6, 1], "the Colt Cobra at 60%, the rail gun whole");
  // The tank: 5, its rear 80 degrees 3.
  const tank = unitRow("carrier").armor;
  for (const deg of [0,90,180]) {
    assert.equal(share(tank,deg,3,"turret"),0);
    assert.deepEqual([2,3,4].map(tier=>share(tank,deg,tier,"exhaust")),[0,.6,1]);
  }
  assert.deepEqual([share(tank, 0, 5), share(tank, 180, 5), share(tank, 0, 6)], [.6, 1, 1]);
  // A head's own tier; no armour given is tier 1; a hit naming no tier pierces 2.
  assert.deepEqual([share({ default: 3, head: 2 }, 0, undefined, "head"), share({ default: 3, head: 2 }, 0, 2)], [.6, 0]);
  assert.deepEqual([share(undefined, 0, 2), share({}, 0, 1)], [1, .6]);
  assert.deepEqual([rules.model, rules.equal, rules.tier, rules.player], ["tier", .6, 2, { default: 1 }]);
});


test("her guns by the table, the P-6 gone from the third person's sidearms", () => {
  const guns = rulesOf(SHOULDER).weaponRules, row = kind => effectiveWeaponRules({ kind }, guns);
  const table = { carbine: [45, 2, 600, 40, 900, 10], smg: [35, 2, 900, 50, 350, 8], shotgun: [30, 2, 90, 8, 380, 30],
    marksman: [130, 3, 150, 12, 850, 30], polanMusket: [200, 3, 70, 5, 850, 40], theExit: [450, 5, 60, 5, 1300, 50],
    pistol: [40, 2, 400, 15, 320, 10], coltCobra: [110, 4, 200, 6, 550, 25], cannaCannon: [2500, 6, 60, 1, 70, 100] };
  for (const [kind, [damage, tier, perMinute, capacity, speed, stagger]] of Object.entries(table)) {
    const r = row(kind);
    assert.deepEqual([r.damage, r.tier, Math.round(60 / r.cycle), r.capacity, r.projectileSpeed, r.stagger],
      [damage, tier, perMinute, capacity, speed, stagger], kind);
  }
  // The pump shotgun (balance v2): one click a shell, loaded one at a time,
  // its pellets in a fixed pattern, weaker past 12 m; the SMG reaches 50 m.
  const pump = row("shotgun");
  assert.deepEqual([pump.pellets, pump.trigger, pump.perShell, pump.reload, pump.firstShellReload], [9, "semi", true, .5, .8]);
  assert.deepEqual(pump.pattern, { rings: [[1, 0], [8, 1.2]], jitter: .3 });
  assert.deepEqual([pump.falloff, row("smg").falloff], [{ start: 12, end: 30, least: .4 }, { start: 20, end: 50, least: .5 }]);
  assert.equal(row("smg").range * rulesOf(SHOULDER).gunView.range, 50);
  assert.deepEqual([row("pistol").trigger, row("coltCobra").trigger], ["semi", "semi"]);
  assert.deepEqual([row("carbine").reload, row("carbine").tacticalReload], [2.6, 1.8]);
  assert.deepEqual(row("cannaCannon").blast, TPS_GUNS.cannaCannon.blast);
  assert.deepEqual(rulesOf(SHOULDER).grenadeRules, { radius: 6, innerRadius: 2, falloff: "quick", weight: 1,
    damage: 300, tier: 3, stagger: 50, pushSpeed: 8, maxLift: 5, impulse: 1600, fuseAfterLanding: 1.2, cameraRange: 15, cameraPower: .63,
    view: { speed: 23.5, lobSpeed: 18.5, lift: .29, skid: .32, brake: 7.5, windupAt: .62 } });
  assert.deepEqual(SHOULDER_GAME.kit.sidearms, ["pistol", "tt33", "coltCobra"]);
  const session = createCoopSession(SHOULDER.id, encodeLoadout(SHOULDER_GAME.kit,
    { ...defaultLoadout(SHOULDER_GAME.kit), sidearm: "coltCobra" }));
  assert.equal(session.equipment.sidearm.kind, "coltCobra");
  assert.equal(rulesOf(SHOULDER).startHealth, 100);
});

// Her `kind` fired from 9 m off the unit's front at `height` over its feet
// until it falls (or `most` shots): the shots that landed, bounced, and what
// the first shot showed.
async function shotsToDown(t, id, kind, height, { most = 40, x = 0, behind = false } = {}) {
  const { sim, enemy } = await duel(t, id, 0, 10), resolver = sim.combat.shotResolution;
  sim.ai.freeze(enemy, true);
  sim.combat.vitals.minHealth = 1;
  if (behind) enemy.face(0);
  const rules = effectiveWeaponRules({ kind }, rulesOf(SHOULDER).weaponRules), y = enemy.position.y + height;
  const from = { x, y, z: 1 }, events = [];
  let shots = 0, landed = 0, bounced = 0;
  for (; shots < most && enemy.alive; shots++) {
    const before = enemy.health;
    const shot = resolver.prepareShot({ shooter: sim.player, muzzle: from, aim: { x, y, z: 10 }, policy: sim.combat.shotInput.policy,
      rules: { ...rules, pellets: 1 }, weakPointAimed: false, weakTargets: [] });
    resolver.resolvePellet(shot, new Vec3(0, 0, 1));
    resolver.finishShot(shot);
    let bounce = false;
    for (let i = 0; i < 12; i++) {
      const frame = sim.step(dt);
      events.push(...frame.events);
      bounce ||= types(frame, "tracer.end").some(e => e.ricochet);
    }
    if (enemy.health < before) landed++;
    else if (bounce) bounced++;
    sim.combat.vitals.health = 100;
  }
  return { shots, landed, bounced, fell: !enemy.alive, events };
}

test("Allet's heavy shield covers the plate, leaving her head, feet, gun side and back exposed", async t => {
  for (const [height, x, behind, blocked] of [[.65, 0, false, true], [.65, -.32, false, true],
    [1.36, 0, false, true], [2.04, 0, false, false], [.06, 0, false, false], [1.65, .375, false, false], [.975, 0, true, false]]) {
    const { landed, bounced } = await shotsToDown(t, "shieldbearer", "carbine", height, { most: 1, x, behind });
    assert.deepEqual([landed, bounced], blocked ? [0, 1] : [1, 0], JSON.stringify({ height, x, behind }));
  }
  const { landed, bounced } = await shotsToDown(t, "shieldbearer", "coltCobra", .65, { most: 1 });
  assert.deepEqual([landed, bounced], [1, 0]);
});

test("Allet's shield commits to the announced direction, shoves once and recovers", async t => {
  const shared = unitRow("shieldbearer", FIELD.id).rangeAttack.melee;
  assert.deepEqual([shared.damage, shared.knock], [10, undefined]);
  const { sim, enemy } = await duel(t, "shieldbearer", 0, -1.2);
  const { player, combat } = sim, start = combat.vitals.health, cues = [], impacts = [];
  for (let i = 0; i < 120; i++) {
    if (i === 42) {
      close(player.position.z, 1.5);
      assert.ok(!player.forced);
      player.place(0, 0, enemy.position.z + 1.2);
    }
    if (i === 100) player.place(1.1, 0, player.position.z); // sidestep the second swing
    const frame = sim.step(dt);
    for (const cue of types(frame, "actor.animation")) if (cue.signal === "melee") cues.push([i, cue.lead]);
    if (types(frame, "enemy.melee").length) impacts.push(i);
    assert.equal(types(frame, "tracer.begin").length, 0);
    assert.equal(start - combat.vitals.health, i < 24 ? 0 : 20);
    assert.ok(!player.downed);
  }
  assert.deepEqual(cues, [[0, .4], [90, .4]]);
  assert.deepEqual(impacts, [24, 114]);
  assert.ok(!player.forced);
});

test("Allet's shield cannot shove a guarded player or move a body after the fatal hit", async t => {
  for (const guarded of [true, false]) {
    const { sim } = await duel(t, "shieldbearer", -1.2, 0);
    sim.combat.vitals.health = 10;
    sim.combat.vitals.guardSeconds = guarded ? 1 : 0;
    for (let i = 0; i <= 25; i++) sim.step(dt);
    assert.equal(sim.combat.vitals.health, guarded ? 10 : 0);
    assert.ok(!sim.player.forced);
  }
});

test("holding fire repeats punches and axe chops, damaging only at the clip contact", async t => {
  for (const [kind, delay, period, damage] of [[null, .24, .55, 7], ["chopiAxe", .34, .8, 27], ["dianaAxe", .34, .8, 30]]) {
    const { sim, enemy } = await duel(t, "trooper", 0, 1.1, { profile: { health: 1000 } });
    if (kind) sim.session.equipment.melee = { kind, id: "axe" };
    sim.combat.holdMelee();
    aimAt(sim.commands[0], 0, 1, 5);
    sim.commands[0].buttons.add(0);
    let started, count = 0;
    for (let i = 0; i < 95 && count < 2; i++) {
      const frame = sim.step(dt), action = sim.combat.action;
      if (frame.events.some(e => e.type === "actor.animation" && e.actor === "player" && e.values.signal === "melee")) {
        if (count) close(i * dt - started, period, dt + 1e-6);
        started = i * dt;
        assert.deepEqual([action.seconds, action.from, action.until, action.snap], [period, kind ? .25 : 0, 1, false]);
      }
      if (types(frame, "melee.strike").length) {
        close(i * dt - started, delay, dt);
        assert.equal(action.name, kind ? "chop" : "punch");
        count++;
      }
      assert.equal(enemy.health, 1000 - count * damage);
    }
    assert.equal(count, 2);
  }
});

test("Allet fires one grenade beside her shield and the blast waits for contact", async t => {
  const { sim, enemy } = await duel(t, "shieldbearer", 0, 17);
  const start = sim.combat.vitals.health;
  let launch, end, blasts = 0;
  for (let i = 0; i < 150; i++) {
    const frame = sim.step(dt);
    for (const shot of types(frame, "tracer.begin")) {
      assert.equal(launch, undefined);
      launch = i;
      assert.ok(shot.position.x > .16 && shot.position.z < enemy.position.z - .6);
      assert.deepEqual([shot.speed, shot.projectileLook], [22, "stubCrayon"]);
    }
    if (types(frame, "tracer.end").length) end = i;
    blasts += types(frame, "grenade.explode").length;
    if (end === undefined) assert.deepEqual([blasts, sim.combat.vitals.health], [0, start]);
  }
  assert.ok((end - launch) * dt > .7 && (end - launch) * dt < .8);
  assert.deepEqual([blasts, start - sim.combat.vitals.health], [1, 70]);
});

test("each primary flies the distance shown in the third-person ready room", async t => {
  for (const weapon of SHOULDER_GAME.kit.primaries) {
    const sim = await raid(t, { id: SHOULDER.id, weapon });
    const { active, shotResolution, shotInput } = sim.combat;
    const shot = shotResolution.prepareShot({ shooter: sim.player, muzzle: { x: 0, y: 1, z: 1 },
      policy: shotInput.policy, rules: active.runtime.rules });
    shotResolution.resolvePellet(shot, new Vec3(0, 0, 1));
    shotResolution.finishShot(shot);
    let end;
    for (let i = 0; !end && i < 60; i++) end = types(sim.step(dt), "tracer.end")[0];
    const shown = gunStats(SHOULDER_GAME, weapon).find(stat => stat.name === "사거리");
    assert.ok(end, weapon);
    assert.equal(shown.text, `${end.travelled}m`, weapon);
    assert.equal(end.position.z, 1 + end.travelled, weapon);
  }
});

test("shots to fell her targets, as the table says", async t => {
  const rows = [
    // [unit, gun, height (m), table shots, bounces?]
    ["trooper", "carbine", .62, 2], ["trooper", "carbine", 1.3, 2], ["trooper", "marksman", 1.3, 1],
    ["hound", "carbine", .45, 3],
    ["signaller", "carbine", 1.3, 3], ["signaller", "carbine", .62, 8], ["signaller", "marksman", .62, 2], ["signaller", "marksman", 1.3, 1],
    ["cannoneer", "carbine", 1.3, 3], ["cannoneer", "carbine", .62, 8],
    ["sawer", "carbine", .6, 10], ["sawer", "carbine", 1.28, 3], ["shieldbearer", "carbine", 2.04, 4],
    ["overseer", "theExit", .62, 4], ["overseer", "theExit", 1.3, 1], ["overseer", "marksman", 1.3, 4],
    ["carrier", "theExit", .9, 6], ["carrier", "cannaCannon", .9, 1],
  ];
  const seen = [];
  for (const [id, kind, height, expected] of rows) {
    const { shots, landed, fell } = await shotsToDown(t, id, kind, height);
    seen.push(`${id} ${kind} @${height}: ${shots}`);
    assert.ok(fell, `${id} ${kind} @${height} still up after ${shots}`);
    assert.equal(landed, expected, `${id} ${kind} @${height}`);
  }
  t.diagnostic(seen.join("; "));
});

test("a round under the armour bounces: no damage, the wall's impact, no word", async t => {
  for (const [id, kind, height] of [["shieldbearer", "carbine", .9],
    ["overseer", "carbine", 1.3], ["overseer", "marksman", .62], ["carrier", "carbine", .9]]) {
    const { landed, bounced, fell, events } = await shotsToDown(t, id, kind, height, { most: 3 });
    assert.deepEqual([landed, bounced, fell], [0, 3, false], `${id} ${kind}`);
    assert.equal(events.filter(e => e.type === "damage.ricochet").length, 0, "no 도탄 word over it");
    assert.equal(events.filter(e => e.type === "damage.enemy").length, 0, "no number");
  }
  // Behind the tank its rear plate (3) lets the rail gun's 5 through whole: 4 shots.
  const rear = await shotsToDown(t, "carrier", "theExit", .9, { behind: true });
  assert.deepEqual([rear.landed, rear.fell], [4, true]);
});

// A trooper winding up its burst at her (its 1 s windup) when a round lands.
async function windingTrooper(t) {
  const { sim, enemy } = await duel(t, "trooper", 0, 10, { profile: { health: 1e6, partHealth: null } });
  const p = sim.player.position, record = sim.combat.enemyFire.byId.get(enemy.id);
  sim.combat.vitals.minHealth = 1;
  enemy.noticeThreat({ x: p.x, y: p.y + 1, z: p.z }, "reported", false); enemy.combatPlayer = sim.player;
  for (let i = 0; i < 600 && !(record.aimTime > .5); i++) sim.step(dt);
  assert.ok(record.aimTime > .5, "winding up");
  return { sim, enemy, record };
}
const hitWith = (sim, enemy, stagger) => sim.combat.damage.deal({ target: enemy, source: sim.player, raw: 10, stagger, tier: 6,
  location: "body", direction: { x: 0, y: 0, z: 1 } });

test("a hit at its stagger threshold staggers .4 s and breaks off the windup; one under it does not", async t => {
  {
    const { sim, enemy, record } = await windingTrooper(t);
    hitWith(sim, enemy, 8); // the SMG's 8 under the trooper's 10
    sim.step(dt);
    assert.ok(!enemy.forced, "under the threshold: no stagger");
    assert.ok(record.aimTime > .5, "the windup goes on");
  }
  const { sim, enemy, record } = await windingTrooper(t);
  let shot = null, held = 0;
  hitWith(sim, enemy, 10);
  assert.equal(enemy.forced?.stagger, .4);
  for (let i = 0; i < 60 * 3 && shot === null; i++) {
    const frame = sim.step(dt);
    if (enemy.forced) { held++; assert.equal(record.aimTime, 0, "no windup while staggered"); }
    if (types(frame, "tracer.begin").length) shot = i * dt;
  }
  assert.ok(Math.abs(held * dt - .4) <= dt + 1e-9, `held ${held * dt} s`);
  // Its windup begins again after the stagger: 1 s more before the burst.
  assert.ok(shot > 1.35, `first round at ${shot} s`);
});

test("staggers do not add up, a new one restarts the .4 s, and the tank never staggers", async t => {
  const { sim, enemy } = await windingTrooper(t);
  hitWith(sim, enemy, 10);
  for (let i = 0; i < 15; i++) sim.step(dt);
  hitWith(sim, enemy, 10);
  assert.equal(enemy.forced.age, 0, "started again");
  let held = 0;
  while (enemy.forced && held < 100) { sim.step(dt); held++; }
  assert.ok(Math.abs(held * dt - .4) <= dt + 1e-9, `${held * dt} s after the second`);
  // Nine hits of 25 at once (a pellet each), against a threshold of 30: none.
  const leader = await duel(t, "signaller", 0, 10, { profile: { health: 1e6, partHealth: null } });
  for (let i = 0; i < 9; i++) hitWith(leader.sim, leader.enemy, 25);
  assert.ok(!leader.enemy.forced);
  hitWith(leader.sim, leader.enemy, 30);
  assert.equal(leader.enemy.forced?.stagger, .4);
  const tank = await duel(t, "carrier", 0, 10, { profile: { health: 1e6 } });
  tank.sim.combat.damage.deal({ target: tank.enemy, source: tank.sim.player, raw: 10, tier: 6, stagger: 100, location: "body" });
  assert.ok(!tank.enemy.forced);
  // The top-down game: no stagger rule, none.
  const field = await duel(t, "trooper", 0, 10, { game: "fixture", profile: { health: 1e6 } });
  hitWith(field.sim, field.enemy, 100);
  assert.ok(!field.enemy.forced);
});

test("the other factions' armour as tiers by the stand-in, every unit stating its part health and stagger", async () => {
  const { FIELD_FACTIONS } = await import("../../dist/js/content/maps/mapgen/factions/index.js");
  const { SHOULDER_BALANCE, tierOf } = await import("../../dist/js/content/games/shoulder-balance.js");
  assert.deepEqual([0, 15, 25, 45, 60, 200, 300, 1000, 2000].map(tierOf), [1, 2, 2, 3, 3, 4, 4, 5, 6]);
  for (const faction of Object.values(FIELD_FACTIONS)) for (const [id, row] of Object.entries(faction.roles)) {
    const ours = SHOULDER_BALANCE[id];
    assert.ok(ours && "partHealth" in ours && "staggerAt" in ours, id);
    if (faction.id === "machine") continue;
    assert.deepEqual(ours.armor, Object.fromEntries(Object.entries(row.armor).map(([key, value]) => [key, tierOf(value)])), id);
  }
});

test("a site's squad member (placed with its own profile) takes the game's rows too", async () => {
  const { hd2FieldDocument } = await import("../../dist/js/content/maps/mapgen/hd2-field.js");
  const { mapEnemyProfile } = await import("../../dist/js/rules/ai/archetypes.js");
  const doc = hd2FieldDocument(1), placed = doc.entities.filter(e => e.kind === "enemySpawn" && e.profile?.unit === "signaller");
  assert.ok(placed.length > 0);
  const at = id => mapEnemyProfile({ id, enemyRules: doc.enemyRules, patrolWaves: doc.patrolWaves }, placed[0].role, placed[0].profile);
  const ours = at("shoulder-random"), field = at("fixture");
  assert.equal(ours.health, 210);
  assert.deepEqual(ours.armor, { default: 2, head: 2 });
  assert.deepEqual([ours.partHealth, ours.staggerAt], [{ head: 80 }, 30]);
  assert.equal(field.health, 250, "the field game's rows stay as they were");
  assert.deepEqual(field.armor, { default: 15 });
});

// The sway's angles (rules/combat/hit-sway.js) over `seconds` after one hit: each frame's [pitch, lean].
function swayAfter(sim, enemy, hit, seconds) {
  sim.combat.damage.deal({ target: enemy, source: sim.player, raw: 1, tier: 6, location: "body", ...hit });
  const seen = [];
  for (let i = 0; i < Math.round(seconds / dt); i++) { sim.step(dt); seen.push([enemy.sway.values[0], enemy.sway.values[2]]); }
  return seen;
}
test("a hit sways the body the way the round went and springs back; under the threshold a twitch; the heavy barely", async t => {
  const rule = rulesOf(SHOULDER).hitStagger.sway, unit = async (id) => {
    const { sim, enemy } = await duel(t, id, 0, 10, { profile: { health: 1e6, partHealth: null } });
    sim.ai.freeze(enemy, true);
    return { sim, enemy };
  };
  // From the front (the round along +z into a unit facing -z): it leans back, kick at its threshold.
  const front = await unit("trooper"), z = front.enemy.position.z;
  const seen = swayAfter(front.sim, front.enemy, { stagger: 10, direction: { x: 0, y: 0, z: 1 } }, 2);
  const peak = Math.max(...seen.map(s => s[0])), back = Math.min(...seen.map(s => s[0]));
  assert.ok(Math.abs(peak - rule.kick) < .02, `peak ${peak}`);
  assert.ok(back < 0 && back > -peak * .4, `swings back a little: ${back}`);
  assert.ok(seen.findIndex(s => s[0] === peak) * dt < .15, "snaps over");
  assert.ok(Math.max(...seen.map(s => Math.abs(s[1]))) < 1e-9, "no lean");
  assert.deepEqual([front.enemy.sway.live, ...seen.at(-1)], [false, 0, 0], "at rest");
  assert.ok(Math.abs(front.enemy.position.z - z - .25) < .02, `a step back: ${front.enemy.position.z - z}`);
  // From its left (the round along +x, its right): it leans right, not back.
  const side = await unit("trooper"), lean = swayAfter(side.sim, side.enemy, { stagger: 10, direction: { x: 1, y: 0, z: 0 } }, .3);
  const leanPeak = Math.max(...lean.map(s => s[1]));
  assert.ok(Math.abs(leanPeak - rule.kick) < .02 && Math.max(...lean.map(s => Math.abs(s[0]))) < 1e-9, `lean ${leanPeak}`);
  t.diagnostic(`front: peak ${peak.toFixed(3)} at ${(seen.findIndex(s => s[0] === peak) * dt).toFixed(3)} s, back ${back.toFixed(3)}; side lean ${leanPeak.toFixed(3)}`);
  // The SMG's 8 under the trooper's 10: a twitch, no step, no stagger.
  const weak = await unit("trooper"), wz = weak.enemy.position.z;
  const twitch = Math.max(...swayAfter(weak.sim, weak.enemy, { stagger: 8, direction: { x: 0, y: 0, z: 1 } }, .5).map(s => s[0]));
  assert.ok(Math.abs(twitch - .8 * rule.twitch * rule.kick) < .01, `twitch ${twitch}`);
  assert.equal(weak.enemy.position.z, wz);
  // Hits add up to `most`; a heavy one (mass 3) at its 60 sways a third and steps a third.
  const many = await unit("trooper");
  for (let i = 0; i < 4; i++) many.sim.combat.damage.deal({ target: many.enemy, source: many.sim.player, raw: 1, tier: 6, stagger: 40, direction: { x: 0, y: 0, z: 1 } });
  assert.ok(Math.max(...swayAfter(many.sim, many.enemy, {}, .3).map(s => s[0])) <= rule.most + 1e-9);
  const heavy = await unit("overseer"), hz = heavy.enemy.position.z;
  const heavyPeak = Math.max(...swayAfter(heavy.sim, heavy.enemy, { stagger: 60, direction: { x: 0, y: 0, z: 1 } }, .5).map(s => s[0]));
  assert.ok(Math.abs(heavyPeak - rule.kick / 3) < .01, `heavy ${heavyPeak}`);
  assert.ok(Math.abs(heavy.enemy.position.z - hz - .25 / 3) < .02);
  // The top-down game: none.
  const field = await duel(t, "trooper", 0, 10, { game: "fixture", profile: { health: 1e6 } });
  assert.equal(field.enemy.sway, null);
});

// The air drone (the user's own unit): one body hit of the carbine or the SMG
// downs it here, and her rounds hit it as drawn (housing and rotor pods, not
// the air under it); the top-down game keeps its 45 and its taller volume.
test("the air drone: down to one carbine or SMG hit, struck as drawn", async t => {
  const { FIELD_DRONES } = await import("../../dist/js/content/maps/mapgen/field-combat.js");
  const { mapEnemyProfile } = await import("../../dist/js/rules/ai/archetypes.js");
  const { shoot } = await import("./lib/tps-shot.mjs");
  const member = FIELD_DRONES.members[0], profile = id => mapEnemyProfile({ id }, member.role, member.profile);
  const ours = profile(SHOULDER.id);
  assert.deepEqual([ours.health, ours.armor, ours.partHealth, ours.staggerAt, ours.trace], [35, { default: 1 }, null, null, undefined]);
  assert.equal(ours.rangeAttack, member.profile.rangeAttack, "its dash, dive and blast as the user made them");
  assert.equal(profile(FIELD.id).health, undefined, "top-down: the archetype's 45");
  const guns = rulesOf(SHOULDER).weaponRules;
  for (const kind of ["carbine", "smg"]) assert.ok(effectiveWeaponRules({ kind }, guns).damage >= ours.health, kind);
  // Where a round from 8 m off its front passes: through a pod, the housing, under it.
  const sim = await raid(t, { id: SHOULDER.id }), drone = at(sim, { role: member.role, profile: { ...ours, health: 1e6 } }, 0, 8);
  sim.ai.freeze(drone, true);
  for (let i = 0; i < 5; i++) sim.step(dt);
  const { x, y, z } = drone.position, line = (dx, dy) => shoot(sim, { x: x + dx, y: y + dy, z: 1 }, { x: x + dx, y: y + dy, z });
  assert.equal((await line(0, .28))?.target, drone, "the housing");
  assert.equal((await line(.5, .2))?.target, drone, "a rotor pod");
  assert.equal((await line(-.5, .2))?.target, drone, "the other pod");
  assert.notEqual((await line(0, -.4))?.target, drone, "the air under it is no drone");
  assert.notEqual((await line(.75, .2))?.target, drone, "past the pod");
});
