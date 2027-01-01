// node --test tools/tests/tps-enemies.test.mjs
// The third-person game's enemies (content/games/shoulder-enemies.js): its own
// numbers over the factions' shared rows (content/games/rule-changes.js), which
// the top-down game plays unchanged.
import assert from "node:assert/strict";
import test from "node:test";
import { mergeRows, withChanges } from "../../dist/js/content/games/rule-changes.js";
import { rulesOf } from "../../dist/js/content/games/rules-of.js";
import { SHOULDER_ENEMIES, SHOULDER_PATROLS } from "../../dist/js/content/games/shoulder-enemies.js";
import { FIELD_FACTIONS } from "../../dist/js/content/maps/mapgen/factions/index.js";
import { FIELD_DRONES, fieldCombat } from "../../dist/js/content/maps/mapgen/field-combat.js";
import { duel, SHOULDER, shotTimes, unitRow } from "./lib/tps-unit.mjs";
import { RouteFollower } from "../../dist/js/rules/ai/route-follower.js";

test("a game's changes reach a unit wherever the map has it, and nothing else", () => {
  assert.deepEqual(mergeRows({ a: 1, b: { c: 2, d: 3 }, e: [1, 2] }, { a: undefined, b: { c: 4 }, e: [5] }), { b: { c: 4, d: 3 }, e: [5] });
  for (const faction of Object.values(FIELD_FACTIONS)) {
    const combat = JSON.parse(JSON.stringify(fieldCombat(faction))), before = JSON.stringify(combat);
    const ours = rulesOf({ id: "shoulder-random", ...combat }), shared = rulesOf({ id: "fixture", ...combat });
    assert.equal(JSON.stringify(combat), before, "the map's rows stay as they are");
    assert.deepEqual([shared.enemyRules, shared.patrolWaves], [combat.enemyRules, combat.patrolWaves], "the top-down game plays the map's own");
    const rows = (rules, garrison) => { const { members, squads, reinforcement } = rules.patrolWaves;
      return [...Object.values(rules.enemyRules.roles), ...members.map(m => m.profile),
        ...squads.filter(s => !garrison || !s.heavy).flatMap(s => s.members.map(m => m.profile)),
        ...reinforcement.pool.map(m => m.profile)]; };
    const own = rows(ours), base = rows(shared, true);
    assert.equal(own.length, base.length);
    own.forEach((row, i) => assert.deepEqual(row, mergeRows(mergeRows(base[i], SHOULDER_ENEMIES.everyUnit), SHOULDER_ENEMIES.units[row.unit] ?? {}), row.unit));
    // The air drones come by the map's own rules but for the game's word on
    // them (SHOULDER_PATROLS.oppositeCrossings) and their row (unit airDrone).
    const drones = waves => { const { oppositeCrossings, alarm, squads, ...crossing } = waves; return { ...crossing, ...oppositeCrossings }; };
    assert.ok(ours.patrolWaves.normal.wait);
    assert.equal(ours.patrolWaves.oppositeCrossings.normal.wait, undefined, "air patrols keep their own clock");
    const { members, interval, chance, guaranteedAfter, limit, normal, hearing, spawnDistances } = drones(ours.patrolWaves), own2 = drones(combat.patrolWaves);
    assert.deepEqual({ members }, JSON.parse(JSON.stringify({ members: FIELD_DRONES.members.map(m => ({ ...m,
      profile: mergeRows(mergeRows(m.profile, SHOULDER_ENEMIES.everyUnit), SHOULDER_ENEMIES.units.airDrone) })) })));
    assert.deepEqual({ interval, chance, guaranteedAfter, limit, normal, hearing, spawnDistances },
      { interval: 15, chance: .15, guaranteedAfter: 90,
        limit: ours.patrolWaves.limit, normal: mergeRows(own2.normal, SHOULDER_PATROLS.oppositeCrossings.normal),
        hearing: own2.hearing, spawnDistances: SHOULDER_PATROLS.oppositeCrossings.spawnDistances });
  }
  for (const id of Object.keys(SHOULDER_ENEMIES.units))
    assert.ok(Object.values(FIELD_FACTIONS).some(faction => faction.roles[id]) || FIELD_DRONES.members.some(m => m.profile.unit === id), `${id} is a unit`);
  assert.deepEqual(withChanges({ enemyRules: { roles: {} } }), {}, "a game without changes: the map's own");
});

test("a trooper fires five rounds and then gives 3 s", async t => {
  const { sim } = await duel(t, "trooper", 0, 8, { role: "scav" }), times = shotTimes(sim, 9);
  const gaps = times.slice(1).map((at, i) => at - times[i]).filter(gap => gap > .5);
  assert.ok(gaps.length >= 1 && gaps.every(gap => gap > 3 && gap < 3.6), `rests ${gaps}`);
  assert.equal(times.findIndex((at, i) => times[i + 1] - at > .5) + 1, 5);
  const field = await duel(t, "trooper", 0, 8, { role: "scav", game: "fixture" });
  assert.ok(shotTimes(field.sim, 4).length > 15, "top-down: the 3 s burst");
});

// How far (degrees) the rounds of `shots` bursts stray from their burst's line.
async function strays(t, id, seconds, hit) {
  const { sim, enemy } = await duel(t, id, 0, 8, { role: "scav" }), flight = sim.combat.shotResolution.flight, launch = flight.launch, off = [];
  enemy.vitals.health = enemy.vitals.maxHealth = 1e6;
  flight.launch = function (shot, direction, pellet) {
    const to = sim.player.position, line = { x: to.x - shot.origin.x, y: to.y + .72 - shot.origin.y, z: to.z - shot.origin.z };
    off.push(Math.acos(Math.min(1, (line.x * direction.x + line.y * direction.y + line.z * direction.z) / Math.hypot(line.x, line.y, line.z))) * 180 / Math.PI);
    return launch.call(this, shot, direction, pellet);
  };
  sim.combat.vitals.minHealth = 1;
  // A bullet's contact starts this clock (shot-resolution.js).
  shotTimes(sim, seconds, () => { if (hit) enemy.hitAge = 0; });
  return Math.max(...off);
}
test("a trooper strays 7 degrees, no wider after a hit (a hit staggers it instead)", async t => {
  const calm = await strays(t, "trooper", 25, false), hurt = await strays(t, "trooper", 25, true);
  assert.ok(calm > 4 && calm < 7.2, `calm ${calm}`);
  assert.ok(hurt > 4 && hurt < 7.2, `hurt ${hurt}`);
});

test("a Hunter's line is fixed half a second before its shot: a step aside is enough", async t => {
  for (const [moveAt, hit] of [[2.6, false], [2.2, true]]) {
    const { sim, enemy } = await duel(t, "hunter", 0, 15);
    let aiming = 0, hurt = 0, done = false;
    const x = sim.player.position.x;
    for (let i = 0; i < 60 * 8 && !done; i++) {
      const frame = sim.step(1 / 60), aimed = sim.combat.enemyFire.byId.get(enemy.id).aimTime;
      if (aimed >= moveAt && aiming < moveAt) sim.player.place(x + 1.5, sim.player.position.y, sim.player.position.z);
      aiming = aimed;
      hurt += frame.events.filter(event => event.type === "damage.player").length;
      done = frame.events.some(event => event.type === "tracer.finish") || hurt > 0;
    }
    assert.equal(hurt > 0, hit, `moved ${moveAt} s into its 3 s`);
  }
});

test("the tank's turret turns apart from its hull at 20 degrees a second, then glows 2 s, then fires along its barrel", async t => {
  const { sim, enemy: tank } = await duel(t, "carrier", 0, 12), p = sim.player.position, degrees = Math.PI / 180;
  // Its side to her: the barrel has a quarter turn to make.
  tank.face(Math.PI / 2); tank.viewYaw = tank.rangeAttack.gun.yaw = Math.PI / 2;
  const hull = tank.yaw, pivotX = tank.position.x + tank.bodyProfile.turret[1];
  const bearing = Math.atan2(p.x - pivotX, p.z - tank.position.z);
  sim.combat.vitals.minHealth = 1;
  let glowFrom = null, shotAt = null, turned = 0, last = tank.viewYaw, line = null;
  const off = yaw => Math.abs(Math.atan2(Math.sin(yaw - bearing), Math.cos(yaw - bearing))) / degrees;
  const flight = sim.combat.shotResolution.flight, launch = flight.launch;
  flight.launch = function (shot, direction, pellet) {
    line ??= { yaw: Math.atan2(direction.x, direction.z),
      muzzle: Math.atan2(shot.muzzle.x - pivotX, shot.muzzle.z - tank.position.z) };
    return launch.call(this, shot, direction, pellet);
  };
  tank.noticeThreat({ x: p.x, y: p.y + 1, z: p.z }, "reported", false); tank.combatPlayer = sim.player;
  shotTimes(sim, 9, (_, now) => {
    turned = Math.max(turned, Math.abs(tank.viewYaw - last) * 60 / degrees); last = tank.viewYaw;
    if (tank.aimTell > 0 && glowFrom === null) { glowFrom = now; assert.ok(off(tank.viewYaw) <= 3.4, `glows at ${off(tank.viewYaw)} degrees off`); }
    if (line && shotAt === null) { shotAt = now; assert.ok(Math.abs(tank.yaw - hull) < 1e-6, "the hull stands while the turret turns"); }
  });
  assert.ok(turned < 20.5, `${turned} degrees a second`);
  assert.ok(glowFrom > 3.5 && glowFrom < 6, `a quarter turn first: glow at ${glowFrom} s`);
  assert.ok(Math.abs(shotAt - glowFrom - 2) < .1, `fires ${shotAt - glowFrom} s after the glow began`);
  assert.ok(off(line.yaw) < 4 && off(line.muzzle) < 4, `the shell leaves the turned barrel along it: ${off(line.yaw)}, ${off(line.muzzle)}`);
  const shared = await duel(t, "carrier", 0, 12, { game: "fixture" });
  assert.ok(shotTimes(shared.sim, 2)[0] < 1.2, "top-down: half a second and it fires");
  assert.equal(shared.enemy.viewYaw, undefined);
});

test("the tank's barrel follows her through its glow: no line is fixed before the shell", async t => {
  const { sim, enemy: tank } = await duel(t, "carrier", 0, 20), p = sim.player.position;
  sim.combat.vitals.minHealth = 1;
  tank.noticeThreat({ x: p.x, y: p.y + 1, z: p.z }, "reported", false); tank.combatPlayer = sim.player;
  let line = null, glowing = 0, bearing = 0;
  const flight = sim.combat.shotResolution.flight, launch = flight.launch;
  flight.launch = function (shot, direction, pellet) {
    // The offset ring can sit almost a metre behind the hull centre.
    // Measure the line at the actual firing socket on that ring.
    bearing = Math.atan2(p.x - shot.origin.x, p.z - shot.origin.z);
    line ??= Math.atan2(direction.x, direction.z);
    return launch.call(this, shot, direction, pellet);
  };
  // Once it glows she runs across its line at 4 m/s (slower than its turn at 20 m).
  for (let i = 0; i < 60 * 12 && line === null; i++) {
    if (tank.aimTell > 0) { glowing++; sim.player.place(p.x + 4 / 60, p.y, p.z); }
    sim.step(1 / 60);
  }
  assert.ok(glowing > 100, `it glowed ${glowing} frames before the shell`);
  const off = Math.abs(Math.atan2(Math.sin(line - bearing), Math.cos(line - bearing))) * 180 / Math.PI;
  assert.ok(off < .05, `the shell left toward where she was then: ${off} degrees off`);
});

test("a Hulk's arm follows at 40 degrees a second through its 20 rounds", async t => {
  const { sim, enemy: hulk } = await duel(t, "bulwark", 0, 6), p = sim.player.position;
  sim.combat.vitals.minHealth = 1;
  let fastest = 0, last = null, rounds = 0, first = null;
  for (let i = 0; i < 60 * 6; i++) {
    // Once it fires she runs round it, 60 degrees a second.
    if (first !== null) { const a = Math.PI + (i - first) / 60 * Math.PI / 3; sim.player.place(hulk.position.x + Math.sin(a) * 6, p.y, hulk.position.z + Math.cos(a) * 6); }
    const n = sim.step(1 / 60).events.filter(event => event.type === "tracer.begin").length;
    if (n) { rounds += n; first ??= i; }
    if (hulk.rangeAttack.active && last !== null) fastest = Math.max(fastest, Math.abs(Math.atan2(Math.sin(hulk.yaw - last), Math.cos(hulk.yaw - last))) * 60 * 180 / Math.PI);
    last = hulk.rangeAttack.active ? hulk.yaw : null;
  }
  assert.equal(rounds, 20);
  assert.ok(fastest > 35 && fastest < 40.5, `${fastest} degrees a second`);
});

test("an alerted trooper fires from 35 m, only at what it sees, and its rounds fly on past her", async t => {
  const { sim, enemy } = await duel(t, "trooper", 0, 39.5, { role: "scav" });
  enemy.noticeThreat({ x: 0, y: 1, z: 0 }, "reported", false);
  let first = null, far = 0;
  shotTimes(sim, 12, frame => {
    const p = enemy.position, away = Math.hypot(p.x, p.z);
    if (first === null && frame.events.some(event => event.type === "tracer.begin")) first = away;
    for (const shot of sim.combat.shotResolution.flight.active) far = Math.max(far, Math.hypot(shot.position.x - p.x, shot.position.z - p.z));
  });
  assert.ok(first > 30 && first <= 35.01, `first shot from ${first} m`);
  assert.ok(far > 38 && far < 47, `a round ${far} m out`);
  // A wall between them: no shot, it comes round it.
  const wall = { x: 0, z: 8, w: 8, d: .5, angle: 0, minY: 0, maxY: 4, kind: "wall" };
  const hid = await duel(t, "trooper", 0, 20, { role: "scav", colliders: [wall] });
  hid.enemy.noticeThreat({ x: 0, y: 1, z: 0 }, "reported", false); hid.enemy.combatPlayer = hid.sim.player;
  let blind = 0;
  shotTimes(hid.sim, 10, frame => { if (frame.events.some(event => event.type === "tracer.begin") && hid.sim.ai.sight.traceSolid({ ...hid.enemy.position, y: 1.3 }, { x: 0, y: .7, z: 0 })) blind++; });
  assert.equal(blind, 0);
  assert.ok(Math.hypot(hid.enemy.position.x, hid.enemy.position.z - 20) > 5, "it walked");
});

test("a burst finishes on the last seen bearing when its target disappears", async t => {
  const { sim, enemy } = await duel(t, "trooper", 0, 20, { role: "scav" });
  const bearings = [];
  shotTimes(sim, 4, frame => {
    if (!frame.events.some(event => event.type === "tracer.begin")) return;
    bearings.push(enemy.rangeAttack.bearing);
    if (bearings.length === 1) sim.player.place(-60, .045, -5);
  });
  assert.equal(bearings.length, 5);
  assert.ok(bearings.every(yaw => Math.cos(yaw - bearings[0]) > .999));
  assert.ok(!enemy.canSee && !enemy.combatPlayer);
});

test("a windup begun in range survives a visible target stepping over its edge", async t => {
  const { sim, enemy } = await duel(t, "trooper", 0, 20, { role: "scav" });
  const shots = shotTimes(sim, 3, (frame, time) => {
    if (time >= .5) sim.player.place(0, .045, enemy.position.z - 35 + (Math.round(time * 60) % 10 < 5 ? .1 : -.1));
  });
  assert.equal(shots.length, 5);
  assert.ok(shots[0] < 1.2, "did not restart the aim clock at the range boundary");
});

test("a flare brings two timed loads to reachable points, with one shared reserve", async t => {
  const { sim } = await duel(t, "trooper", 100, 100, { waves: true });
  const w = sim.ai.patrolWaves, { count, delay, formation } = w.config.reinforcement;
  const budget = sim.ai.bodySeparation.budgets;
  const at = { x: 0, y: 0, z: 30 }, target = { x: 0, y: 1, z: 0 };
  // A coastline on one side leaves just one approach for the second flight.
  w.region = p => p.x >= -5 && p.z > 10;
  const d = w.drop(at, target, sim.player, target);
  assert.equal(d.flights.length, 2);
  const [first, next] = d.flights;
  assert.equal(first.time, 5);
  assert.ok(next.x > 8 && Math.abs(Math.hypot(next.x, next.z) - 30) < 1e-6);
  const tick = dt => sim.context.run(() => w.updateDrops(dt));
  tick(delay - .01);
  assert.equal(w.arrivals.length, 0);
  tick(.01);
  const load = w.arrivals[0], n = load.actors.length;
  assert.equal(n, d.loads[0].length);
  assert.ok(n >= count && load.pending);
  assert.ok(load.actors.every(a => a.arrival && a.position.y === first.y - formation.clearance));
  assert.equal(w.drops.length, 1);
  tick(formation.interval - .01);
  assert.equal(load.actors.length, n);
  tick(.01);
  assert.equal(w.arrivals.length, 1);
  assert.equal(w.drops.length, 0);
  assert.equal(load.pending, false);
  assert.equal(load.actors.length, n + d.loads[1].length);
  assert.equal(load.actors.filter(a => a.profile.unit === "carrier").length, 1);
  assert.notEqual(load.actors[n].route.group, load.actors[0].route.group);
  assert.ok(load.actors.slice(n).every(a => a.position.x > 6 && a.answeredAlarm));
  assert.equal(sim.ai.bodySeparation.budgets, budget);
  // A busy alarm cannot take a reserved body's slot or show a phantom flight.
  w.capacity = 1;
  const queued = w.drop(at, target, sim.player);
  tick(delay + 1);
  assert.equal(queued.flights, undefined);
  for (const actor of load.actors) actor.alive = false;
  tick(3.01);
  assert.equal(queued.flights.length, 2);
  assert.equal(w.arrivals.length, 0);
  tick(delay + formation.interval);
  assert.equal(w.drops.length, 0);
  assert.equal(w.inbound, 0);
  assert.equal(w.arrivals.length, 1);
});

test("patrols come in from 120 m and further, the top-down game's from 34", async t => {
  for (const [game, least, most] of [[SHOULDER, 120, 160]]) {
    const { sim } = await duel(t, "trooper", 100, 100, { game, waves: true }), waves = sim.ai.patrolWaves;
    let near = Infinity;
    for (let i = 0; i < 12; i++) {
      const route = waves.patrolRoute(waves.sampleTravel(sim.ai.players, 0), waves.config.members);
      if (route) near = Math.min(near, ...route.map(r => Math.hypot(...r.points[0])));
    }
    assert.ok(near > least - 4 && near < most, `${game}: ${near} m`);
    assert.equal(waves.config.reinforcement.delay, game === SHOULDER ? 5 : 1);
    // The air drones from as far: beyond the third-person game's 40 m sight.
    const drones = waves.opposite;
    let nearest = Infinity;
    for (let i = 0; i < 12; i++) {
      const route = drones.patrolRoute(waves.sampleTravel(sim.ai.players, 0), drones.config.members);
      if (route) nearest = Math.min(nearest, ...route.map(r => Math.hypot(...r.points[0])));
    }
    assert.ok(nearest > least - 4 && nearest < most, `${game} drones: ${nearest} m`);
  }
});

test("every blow of a unit is seen .3 s before it lands, and none but the hive's takes a full health", () => {
  for (const faction of Object.values(FIELD_FACTIONS)) for (const id of Object.keys(faction.roles)) {
    const { melee, strike } = unitRow(id).rangeAttack ?? {};
    for (const row of [melee, strike]) if (row) assert.ok(row.delay >= .3 && row.duration > row.delay && row.damage <= 100, `${id}: ${row.delay} s, ${row.damage}`);
  }
});

// The player stands at the start and, with `aside`, walks off at 3.25 m/s once the enemy is that near.
async function charged(t, id, aside, game = SHOULDER) {
  const { sim, enemy } = await duel(t, id, 0, 14, { game }), p = sim.player.position, vitals = sim.combat.vitals;
  let stepping = false, hurt = 0, dashed = false, stood = 0, end = null;
  const from = vitals.health;
  for (let i = 0; i < 60 * 6; i++) {
    const away = Math.hypot(enemy.position.x - p.x, enemy.position.z - p.z);
    if (enemy.committedMotion) { dashed = true; if (stood) break; }
    if (dashed && away < aside) stepping = true;
    if (stepping) sim.player.place(p.x + 3.25 / 60, p.y, p.z);
    sim.step(1 / 60);
    hurt = Math.max(hurt, from - vitals.health);
    if (hurt) break;
    if (!dashed || enemy.committedMotion) continue;
    end ??= { ...enemy.position };
    if (Math.hypot(enemy.position.x - end.x, enemy.position.z - end.z) > .5) break;
    stood += 1 / 60;
  }
  return { dashed, hurt, stood, past: enemy.position.z - p.z };
}
test("a charge runs past a step aside and then stands; who stays is hit and stays up", async t => {
  for (const [id, least, notice] of [["hound", .9, 4.5], ["tank", 2, 6]]) {
    const hit = await charged(t, id, 0);
    assert.ok(hit.dashed && hit.hurt > 0 && hit.hurt < 100, `${id} on one who stays: ${hit.hurt}`);
    const missed = await charged(t, id, notice);
    assert.equal(missed.hurt, 0, `${id} hit one who stepped aside`);
    assert.ok(missed.past < -2, `${id} ended ${missed.past} m from her`);
    assert.ok(missed.stood >= least, `${id} stood ${missed.stood} s`);
    const shared = await charged(t, id, notice, "fixture");
    assert.ok(shared.hurt > 0 || shared.past > -2, "top-down: it follows to the end");
  }
});

test("a Stalker shows itself from 20 m", async t => {
  for (const [z, seen] of [[26, false], [19, true]]) {
    const { sim, enemy } = await duel(t, "stalker", 0, z, { profile: { chase: 0, patrol: 0, abilities: unitRow("stalker").abilities.slice(0, 1) } });
    sim.step(1 / 60); sim.step(1 / 60);
    assert.equal(enemy.cloaked, !seen, `${z} m`);
  }
});

test("a patrol cut off from her gives its place to the next; where neither side has a way in, one comes from before or behind", async t => {
  // A closed yard 80 m off, the squad inside it.
  const wall = (x, z, w, d) => ({ x, z, w, d, angle: 0, minY: 0, maxY: 4, kind: "wall" });
  const yard = [wall(0, 76, 9, .5), wall(0, 84, 9, .5), wall(-4.3, 80, .5, 9), wall(4.3, 80, .5, 9)];
  for (const game of [SHOULDER]) {
    const { sim } = await duel(t, "trooper", 100, 100, { game, waves: true, colliders: yard }), { patrolWaves: waves } = sim.ai;
    waves.updateStandard = () => {};
    const [member] = waves.config.members;
    waves.send([{ role: member.role, profile: { ...member.profile }, points: [[0, 80], [0, 5]], once: true }], 0);
    const [enemy] = waves.squads[0].actors;
    for (let i = 0; i < 60 * 12 && waves.squads.length; i++) sim.step(1 / 60);
    assert.equal(waves.squads.length, game === SHOULDER ? 0 : 1, game);
    if (game !== SHOULDER) continue;
    assert.ok(!sim.ai.enemies.includes(enemy), "an unseen, isolated squad frees its slot");
  }
  const { sim } = await duel(t, "trooper", 100, 100, { waves: true }), waves = sim.ai.patrolWaves;
  const view = { position: sim.player.position, excludes: at => Math.abs(at.x) < 40 };
  const route = waves.patrolRoute([view], waves.config.members);
  assert.ok(route?.every(({ points: [[x,z]] }) => Math.abs(x) < 40 && Math.abs(z) > 80));
});

test("patrols start and go inside the field's outline in the third-person game only", async t => {
  // The outline leaves out everything west of x = -5: every way in from there.
  const ground = [[-5, -120], [120, -120], [120, 120], [-5, 120]];
  for (const game of [SHOULDER]) {
    const { sim } = await duel(t, "trooper", 100, 100, { game, waves: true, ground }), { patrolWaves: waves } = sim.ai;
    let west = 0, found = 0;
    for (let i = 0; i < 40; i++) {
      const route = sim.context.run(() => waves.patrolRoute(waves.sampleTravel(sim.ai.players, 0), waves.config.members));
      if (route) { found++; if (route.some(({ points }) => points.some(([x]) => x < -5))) west++; }
    }
    assert.ok(found > 10 && (game === SHOULDER ? west === 0 : west > 0), `${game}: ${west} of ${found}`);
  }
});

test("no single attack of a unit the field sends takes the player from full health; a shell of the tank nearly does", async t => {
  const hurts = value => value && typeof value === "object" ? Object.entries(value).flatMap(([key, v]) =>
    key === "damage" || key === "innerDamage" ? [v] : key === "fallBlast" || key === "weapon" ? [] : hurts(v)) : [];
  let checked = 0;
  for (const faction of Object.values(FIELD_FACTIONS)) {
    const { enemyRules, patrolWaves } = rulesOf({ id: SHOULDER, ...JSON.parse(JSON.stringify(fieldCombat(faction))) });
    for (const { unit, ...row } of [...Object.values(enemyRules.roles), ...[...patrolWaves.squads.flatMap(squad => squad.members), ...patrolWaves.reinforcement.pool].map(m => m.profile)]) {
      checked++; assert.ok(Math.max(0, ...hurts(row)) < 100, `${unit}: ${hurts(row)}`);
    }
  }
  assert.ok(checked > 30, `${checked}`);
  const { sim, enemy: tank } = await duel(t, "carrier", 0, 12, { armor: false, profile: { rangeAttack: { spread: 0 } } }), { vitals } = sim.combat;
  tank.viewYaw = tank.rangeAttack.gun.yaw = Math.PI;
  vitals.health = 100;
  assert.equal(shotTimes(sim, 4).length, 1);
  assert.ok(vitals.health > 0 && vitals.health < 45, `${vitals.health} left`);
});

test("sight by height: a cone and a line in space in the third-person game, 4 m up or down in the top-down one", async t => {
  // She stands at 0; the enemy 10 m off on a shelf this high, its edge 1 m before it.
  const spotted = async (game, shelf, seconds = 1) => {
    const { sim, enemy } = await duel(t, "trooper", 0, 10, { game, role: "scav", height: (x, z) => z > 9 ? shelf : 0 });
    for (let i = 0; i < 60 * seconds && !enemy.canSee; i++) sim.step(1 / 60);
    return enemy.canSee;
  };
  for (const shelf of [0, 2, 6, 10]) {
    assert.equal(await spotted(SHOULDER, shelf), true, `${shelf} m up`);
    assert.equal(await spotted("fixture", shelf), shelf <= 2, `top-down, ${shelf} m up`);
  }
  // A calm unit looks level and sees 28 m. In combat it sees 40 m.
  const { enemy } = await duel(t, "trooper", 0, 14, { role: "scav" });
  const look = (combat, y, z) => {
    Object.defineProperty(enemy.threat, "combatCertain", { value: combat, configurable: true, writable: true });
    return { ...enemy.sightGeometry({ position: { x: 0, y, z } }) };
  };
  assert.ok(look(false, 200, 2).inView === false && look(true, 200, 2).inView && look(false, 8, 2).inView, `${enemy.fovDegrees} degrees`);
  assert.ok(look(false, 0, -13).inRange && !look(false, 0, -15).inRange);
  assert.ok(look(true, 0, -25).inRange && !look(true, 20, -25).inRange);
});

test("on a slope its blows land, and its stomp does not reach her on a ledge", async t => {
  // 38 degrees: about as steep as they walk.
  const { sim, enemy } = await duel(t, "clawer", 0, 6, { height: (x, z) => Math.max(0, z) * .78 }), { vitals } = sim.combat;
  const full = vitals.health;
  for (let i = 0; i < 60 * 8 && vitals.health === full; i++) sim.step(1 / 60);
  assert.ok(vitals.health < full, `clawer ${enemy.state} ${Math.hypot(enemy.position.x, enemy.position.z).toFixed(1)} m off`);
});

test("TPS reserves R41 armour per call, outside the walking patrols and random infantry rolls", () => {
  const tank = rows => rows.filter(row => row.profile.unit === "carrier").length;
  const combat = JSON.parse(JSON.stringify(fieldCombat(FIELD_FACTIONS.machine)));
  const ours = rulesOf({ id: SHOULDER, ...combat }).patrolWaves, shared = rulesOf({ id: "fixture", ...combat }).patrolWaves;
  assert.equal(tank(shared.squads.flatMap(s => s.members)), 1);
  assert.equal(tank(shared.reinforcement.pool), 0);
  assert.equal(tank(ours.squads.flatMap(s => s.members)), 0);
  assert.equal(tank(ours.reinforcement.pool), 0);
  assert.equal(ours.reinforcement.heavy.profile.appearance, "r41");
});

test("a tank's glow once begun ends in its shell, though she runs out of its range", async t => {
  const { sim, enemy: tank } = await duel(t, "carrier", 0, 30), p = sim.player.position;
  sim.combat.vitals.minHealth = 1;
  tank.noticeThreat({ x: p.x, y: p.y + 1, z: p.z }, "reported", false); tank.combatPlayer = sim.player;
  let shells = 0, glows = 0, was = false;
  const flight = sim.combat.shotResolution.flight, launch = flight.launch;
  flight.launch = function (...args) { shells++; return launch.apply(this, args); };
  // She runs back and forth across its 35 m edge at a sprint.
  for (let i = 0; i < 60 * 20; i++) {
    const d = 30 + 8 * Math.abs(((i / 60 * 5.5 / 8) % 2) - 1);
    sim.player.place(p.x, p.y, tank.position.z - d);
    sim.step(1 / 60);
    if (tank.aimTell > 0 && !was) glows++;
    was = tank.aimTell > 0;
  }
  assert.ok(glows >= 2 && shells >= glows - 1, `${glows} glows, ${shells} shells`);
});

// What Helldivers 1 left in the third-person game, taken out as its data
// (research 2026-12-18-tps-inherit-inventory.md): no second health pool or
// blast on falling; a call brings two loads and no hunting patrol, and none
// comes again for 60 s whoever calls (user 2026-12-17).
test("third person: no constitution or fall blast, a drop of two loads, 60 s between calls and no hunting patrol", async () => {
  const { PatrolAlarm } = await import("../../dist/js/rules/ai/patrol-alarm.js");
  const { nextDrop, dropReserve } = await import("../../dist/js/rules/ai/patrol-squads.js");
  for (const faction of Object.values(FIELD_FACTIONS)) {
    const { enemyRules, patrolWaves } = rulesOf({ id: SHOULDER, ...JSON.parse(JSON.stringify(fieldCombat(faction))) });
    const rows = [...Object.values(enemyRules.roles), ...patrolWaves.squads.flatMap(s => s.members.map(m => m.profile)), ...patrolWaves.reinforcement.pool.map(m => m.profile)];
    for (const row of rows) assert.ok(!("constitution" in row) && !("fallBlast" in row), `${faction.id} ${row.unit}`);
    assert.equal(patrolWaves.reinforcement.ships, 2);
    assert.deepEqual([patrolWaves.alarm.wait, patrolWaves.alarm.hunt], [60, false]);
  }
  const field = fieldCombat(FIELD_FACTIONS.machine);
  assert.ok(field.patrolWaves.reinforcement.pool.some(m => m.profile.constitution), "the top-down field keeps its own");
  const pool = [{ role: "a" }, { role: "b" }, { role: "c" }];
  assert.equal(nextDrop({ pool, count: 3, ships: 2 }).length, 6);
  assert.equal(dropReserve({ pool, ships: 2 }).length, 6);
  const drops = [], waves = { drop: (...a) => drops.push(a) && a, hunt: () => drops.push("hunt"), drops: [], ai: { enemies: [] } };
  const alarm = new PatrolAlarm(waves, { realarmRange: 20, cooldown: 30, wait: 60, hunt: false });
  const caller = n => ({ position: { x: 0, y: 0, z: 0 }, focusPlayer: null, n }), far = { x: 100, y: 0, z: 0 };
  alarm.raise(caller(1), { x: 0, y: 0, z: 0 });
  alarm.update(1);
  assert.equal(drops.length, 1, "no hunting patrol");
  assert.ok(!alarm.canRaise(caller(2), far), "another caller waits");
  alarm.update(60);
  assert.ok(alarm.canRaise(caller(2), far));
});

test("a soldier walks facing its way, or the target it sees: none comes on backwards (user 2026-12-19)", async t => {
  // She is behind a wall: it comes round it to her, then she steps out of
  // sight farther off. Every own step (no push) unseen lies within 90 degrees of its facing.
  const wall = { x: 0, z: 8, w: 8, d: .5, angle: 0, minY: 0, maxY: 4, kind: "wall" };
  const { sim, enemy } = await duel(t, "trooper", 0, 20, { role: "scav", colliders: [wall] });
  enemy.noticeThreat({ x: 0, y: 1, z: 0 }, "reported", false); enemy.combatPlayer = sim.player;
  sim.combat.vitals.minHealth = 1;
  let last = { ...enemy.position }, walked = 0, backwards = 0;
  for (let i = 0; i < 60 * 12; i++) {
    if (i === 60 * 6) sim.player.place(-14, sim.player.position.y, -16);
    sim.step(1 / 60);
    const p = enemy.position, dx = p.x - last.x, dz = p.z - last.z;
    last = { ...p };
    if (enemy.canSee || !(enemy.actualMovementSpeed > .5) || Math.hypot(dx, dz) * 60 < .5) continue;
    walked++;
    if (Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - enemy.yaw), Math.cos(Math.atan2(dx, dz) - enemy.yaw))) > Math.PI / 2) backwards++;
  }
  assert.ok(walked > 60, `${walked} frames walked unseen`);
  assert.equal(backwards, 0);
});

test("a body whose last point a mate stands on arrives beside it, not side-stepping there (user 2026-12-19)", () => {
  // A site's ring clipped a squad's goals onto one edge; the one whose point a
  // mate stood on trod side to side every frame (lost1: 485 frames).
  const follower = Object.assign(Object.create(RouteFollower.prototype), { radius: 0.42, path: [{ x: 1, z: 0 }], crowdArrival: true });
  const mate = { x: 1.1, z: 0.1 }, player = { x: 1, z: 0 };
  assert.equal(follower.spotTaken({ x: 1, z: 0 }, 0.55, [mate]), true);
  assert.equal(follower.spotTaken({ x: 1, z: 0 }, 3, [mate]), false, "far off it walks on");
  // The player it walks up to is no mate (players follow the mates in the list).
  assert.equal(follower.spotTaken({ x: 1, z: 0 }, 0.55, Object.assign([player], { mates: 0 })), false);
  follower.path = [{ x: 0.5, z: 0 }, { x: 1, z: 0 }];
  assert.equal(follower.spotTaken({ x: 0.5, z: 0 }, 0.5, [{ x: 0.5, z: 0.1 }]), false, "only its last point");
  // Only where the game opts in (the third-person everyUnit): HD1 field guards walk on.
  follower.path = [{ x: 1, z: 0 }]; follower.crowdArrival = false;
  assert.equal(follower.spotTaken({ x: 1, z: 0 }, 0.55, [mate]), false);
  assert.equal(SHOULDER_ENEMIES.everyUnit.crowdArrival, true);
});
