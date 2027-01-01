import assert from "node:assert/strict";
import test from "node:test";
import { CALLS } from "../../dist/js/content/calls.js";
import { FIELD_FACTIONS } from "../../dist/js/content/maps/mapgen/factions/index.js";
import { FIELD_DIFFICULTY, fieldCombat } from "../../dist/js/content/maps/mapgen/field-combat.js";
import { onScreen } from "../../dist/js/rules/ai/system-players.js";
import { SHOT_HEIGHT } from "../../dist/js/rules/combat/ballistics.js";
import { at, dt, enemyRules, patrolWaves, raid, types } from "./lib/field-raid.mjs";
import { SHOULDER, unitRow } from "./lib/tps-unit.mjs";

// HD1 rules on fixture (field-combat.js); hand-made maps (rules: false) keep Duckov's.

const signaller = patrolWaves.members.at(-1);
const target = (x, z) => ({ x, y: SHOT_HEIGHT, z });

const guard = (sim, group, x, z, area) => sim.ai.spawn({
  role: "scav", profile: unitRow("trooper"), group, area, points: [[x, z], [x, z + 2]],
});
const hit = (sim, victim, raw) => sim.context.run(() => sim.combat.damage.deal({
  target: victim, raw, armorless: true, source: sim.player, sourceId: "player",
  from: sim.player.position, normal: { x: 0, y: 0, z: -1 },
}));

test("a running TPS machine draws a local search without identifying its operator", async t => {
  const sim = await raid(t, { id: SHOULDER });
  const near = guard(sim, "near", 0, 90), far = guard(sim, "far", 0, 125);
  const point = { x: 12, z: 45 };
  const station = sim.playerStates[0].mission;
  station.machineSound(point, "tool:starter");
  assert.ok(!sim.ai.sounds.receipts.has(near));
  station.machineSound(point, "tool:carve", 58);
  const event = sim.ai.sounds.receipts.get(near)?.event;
  assert.equal(event?.kind, "machinery");
  assert.equal(event.source, null);
  assert.ok(!sim.ai.sounds.receipts.has(far));
  for (let i = 0; i < 60; i++) sim.step(dt);
  assert.equal(near.state, "investigate");
  assert.equal(near.suspiciousPoint.z, point.z);
  assert.ok(!near.canSee && !near.combatPlayer);
  assert.equal(far.state, "patrol");
});

test("a distant hit gets through passing rounds, past a guard's beat and into firing range", async t => {
  const sim = await raid(t, { id: SHOULDER });
  const zone = { shape: "round", x: 0, z: 110, radius: 15 };
  const victim = guard(sim, "post", 0, 110, zone), mate = guard(sim, "post", 2, 110, zone);
  const witness = guard(sim, "next", -4, 114, zone), distant = guard(sim, "other", -40, 110);
  // Looking away, so the nearby witness hears a fall instead of seeing it.
  witness.face(-Math.PI / 2);
  const pass = () => sim.ai.bulletPassed(target(2, 99), target(2, 114), sim.player, null, { candidates: [mate] });
  pass();
  assert.equal(mate.threat.kind, "nearMiss");
  hit(sim, victim, 10000);
  pass();
  assert.equal(mate.state, "combat");
  assert.equal(mate.combatTarget.z, 0);
  assert.ok(!mate.canSee && !mate.combatPlayer);
  for (let i = 0; i < 90; i++) sim.step(dt);
  assert.ok(mate.position.z < 109, "departed while the shooter was beyond vision");
  assert.equal(witness.state, "combat");
  assert.ok(witness.position.z < 113 && witness.combatTarget.z === 0 && !witness.canSee);
  assert.ok(witness.seenCasualties.has(victim.id));
  assert.equal(distant.state, "patrol");
  let fired = false;
  for (let i = 0; i < 60 * 22 && !fired; i++) fired = types(sim.step(dt), "tracer.begin").length > 0;
  assert.ok(fired && mate.canSee && mate.position.z <= 35.01);
  assert.ok(!sim.player.vehicle);
});

test("one hit turns all six soldiers, including a second patrol within earshot, without relaying reports", async t => {
  for (const split of [false, true]) {
    const sim = await raid(t, { id: SHOULDER });
    const patrol = Array.from({ length: 6 }, (_, i) => guard(sim, split && i >= 3 ? "b" : "a", i * 2, 75));
    const remoteMate = guard(sim, "a", -30, 75), outside = guard(sim, "b", 21, 75);
    for (const unit of [...patrol, remoteMate, outside]) unit.face(0);
    hit(sim, patrol[0], 1);
    sim.player.place(-64, .045, -40);
    for (let i = 0; i < 90; i++) sim.step(dt);
    for (const unit of [...patrol, remoteMate]) {
      assert.equal(unit.state, "combat");
      assert.ok(unit.position.z < 74 && Math.cos(unit.yaw) < -.8);
      assert.ok(unit.combatTarget.x === 0 && unit.combatTarget.z === 0 && !unit.canSee && !unit.combatPlayer);
    }
    assert.equal(outside.state, "patrol", "a nearby listener cannot relay the hit to a distant squadmate");
  }
});

test("a ricochet alerts a direct witness beyond hearing, but not one looking away or behind a wall", async t => {
  const wall = { x: -8, z: 60, w: .6, d: 5, minY: 0, maxY: 5, kind: "wall" };
  const sim = await raid(t, { id: SHOULDER, colliders: [wall] });
  const victim = guard(sim, "a", 0, 60), witness = guard(sim, "b", 16, 60);
  const away = guard(sim, "b", 14, 62), blocked = guard(sim, "b", -16, 60);
  witness.face(-Math.PI / 2);
  away.face(Math.PI / 2);
  blocked.face(Math.PI / 2);
  const muzzle = target(0, 7);
  const shot = sim.context.run(() => sim.combat.damage.deal({
    target: victim, raw: 1, tier: 0, source: sim.player, from: muzzle, direction: { x: 0, y: 0, z: 1 },
  }));
  assert.ok(shot.ricochet && !shot.damage);
  for (const unit of [victim, witness]) {
    assert.deepEqual(unit.combatTarget, muzzle);
    assert.ok(!unit.canSee && !unit.combatPlayer);
  }
  assert.ok(!away.combatTarget && !blocked.combatTarget);
});

test("armour stops mortar fragments but the squad, listener and witness remember the blast centre", async t => {
  for (const id of ["carrier", "overseer"]) {
    const sim = await raid(t, { id: SHOULDER, players: [{}, {}] });
    const victim = sim.ai.spawn({ role: "guard", profile: unitRow(id), group: "a", points: [[0, 60], [0, 62]] });
    const mate = guard(sim, "a", -30, 60), listener = guard(sim, "b", 10, 60);
    const witness = guard(sim, "b", 16, 60), distant = guard(sim, "b", 23, 60);
    listener.face(Math.PI / 2);
    witness.face(-Math.PI / 2);
    const centre = { x: 2, y: 1, z: 60 }, report = { ...centre }, hp = victim.health;
    const guest = sim.playerStates[1], nextSound = sim.ai.sounds.nextId;
    guest.combat.grenades.explode(centre, CALLS.carrotMortar.cover.sentry.blast);
    assert.equal(sim.ai.sounds.nextId, nextSound + 1);
    assert.equal(victim.health, hp);
    assert.equal(Boolean(victim.downed), id === "overseer");
    assert.ok(!victim.forced?.stagger && !victim.painTime && !victim.sourceNotice.latestHurt);
    assert.ok(!sim.events.records.some(e => e.type.startsWith("damage.")));
    centre.x = 99;
    guest.player.place(-64, .045, -40);
    sim.step(dt);
    for (const unit of [victim, mate, listener, witness]) {
      assert.equal(unit.state, "combat", id);
      assert.deepEqual(unit.combatTarget, report);
      assert.ok(!unit.canSee && !unit.combatPlayer && !unit.threat.reacting);
    }
    assert.equal(distant.state, "patrol");
  }
});

test("an armored unit across a wall reports a blast to its group", async t => {
  const wall = { x: -1.5, z: 60, w: .6, d: 5, minY: 0, maxY: 5, kind: "wall" };
  const sim = await raid(t, { id: SHOULDER, colliders: [wall] });
  const victim = sim.ai.spawn({ role: "guard", profile: unitRow("carrier"), group: "a", points: [[0, 60], [0, 62]] });
  const mate = guard(sim, "a", 10, 60);
  sim.combat.grenades.explode({ x: -3, y: 1, z: 60 }, CALLS.carrotMortar.cover.sentry.blast);
  assert.equal(victim.state, "combat");
  assert.equal(mate.threat.kind, "reported");
});

test("stopped friendly fragments give no target or hit flash", async t => {
  const sim = await raid(t, { id: SHOULDER });
  const victim = sim.ai.spawn({ role: "guard", profile: unitRow("carrier"), group: "a", points: [[0, 60], [0, 62]] });
  const mate = guard(sim, "a", 10, 60), shooter = guard(sim, "b", 0, 80);
  const blast = CALLS.carrotMortar.cover.sentry.blast, centre = { x: 2, y: 1, z: 60 }, age = victim.hitAge;
  mate.face(-Math.PI / 2);
  victim.visibleToPlayer = true;
  assert.equal(victim.state, "patrol");
  sim.combat.grenades.explode(centre, blast, { source: shooter });
  assert.equal(mate.threat.kind, "impact");
  for (const unit of [victim, mate]) assert.ok(!unit.threat.combatCertain && !unit.combatTarget);
  assert.equal(victim.hitAge, age);
  assert.ok(!sim.events.records.some(e => e.type === "damage.friendly"));
  sim.combat.grenades.explode(centre, { ...blast, tier: 6 }, { source: shooter });
  assert.equal(victim.hitAge, 0);
  assert.equal(sim.events.records.filter(e => e.type === "damage.friendly").length, 1);
});

test("a friendly impact, a missing origin and a top-down hit give no squad report", async t => {
  for (const id of [SHOULDER, "fixture"]) {
    const sim = await raid(t, { id });
    const victim = guard(sim, "a", 0, 70), mate = guard(sim, "a", 2, 70), neighbor = guard(sim, "b", 4, 70);
    mate.face(-Math.PI / 2);
    neighbor.face(-Math.PI / 2);
    if (id === SHOULDER) {
      sim.ai.notifyDamage(victim, false, { from: sim.player.position });
      sim.ai.notifyDamage(victim, true);
    } else hit(sim, victim, 1);
    for (const unit of [mate, neighbor]) assert.ok(!unit.threat.combatCertain && !unit.combatTarget);
  }
});

test("a surviving soldier and its squad pursue the shot, never the hidden shooter's new position", async t => {
  const sim = await raid(t, { id: SHOULDER });
  const victim = guard(sim, "roam", 0, 75), mate = guard(sim, "roam", 2, 75);
  hit(sim, victim, 1);
  sim.player.place(-64, .045, -40);
  for (let i = 0; i < 6 * 60; i++) sim.step(dt);
  for (const unit of [victim, mate]) {
    assert.ok(unit.alive && unit.position.z < 60);
    assert.equal(unit.state, "combat");
    assert.equal(unit.combatTarget.x, 0);
    assert.equal(unit.combatTarget.z, 0);
    assert.ok(!unit.canSee && !unit.combatPlayer);
  }
});

test("a fresh sighting turns a squadmate, two lost contacts cannot keep the fight alive", async t => {
  const sim = await raid(t, { id: SHOULDER });
  const spotter = guard(sim, "roam", 0, 20), mate = guard(sim, "roam", 2, 20);
  spotter.face(Math.PI);
  mate.face(0);
  sim.step(dt);
  assert.ok(spotter.canSee && !mate.canSee);
  assert.equal(mate.state, "combat");
  assert.equal(mate.combatTarget.z, 0);
  assert.ok(!mate.combatPlayer);
  sim.player.place(-70, .045, -40);
  let fired = 0;
  for (let i = 0; i < 26 * 60; i++) fired += types(sim.step(dt), "tracer.begin").length;
  assert.equal(fired, 0);
  for (const unit of [spotter, mate]) {
    assert.ok(!unit.canSee && !unit.combatPlayer && !unit.threat.combatCertain);
    assert.ok(["patrol", "return"].includes(unit.state) && unit.position.z > 10);
  }
});

const post = (unit, x, group, area = true) => ({ role: "scav", profile: unitRow(unit), group,
  points: [[x, 12], [x, 10]], area: area ? { shape: "round", x, z: 12, radius: 8 } : undefined });

test("placed guards and patrols share a single flare with incoming squads, never their drops", async t => {
  const patrols = [post("signaller", 0, "post"), post("signaller", 3, "road", false), post("trooper", -2, "post")];
  const sim = await raid(t, { id: SHOULDER, waves: true, patrols });
  const waves = sim.ai.patrolWaves, [first, other] = sim.ai.enemies;
  sim.combat.vitals.minHealth = 1;
  let flashes = 0, shots = 0;
  for (let i = 0; i < 135; i++) {
    const frame = sim.step(dt);
    shots += types(frame, "tracer.begin").length;
    flashes += types(frame, "ai.signalFlare").length;
    if (i === 89) assert.ok(first.signaling && other.signaling && shots && !flashes);
  }
  assert.equal(flashes, 1);
  assert.equal(waves.squads.length, 0, "no crossing slot used");
  assert.equal(waves.drops[0].flights.length, 2);
  const far = target(40, 0), alarm = waves.alarm;
  assert.equal(alarm.canRaise(other, far), false);
  sim.context.run(() => waves.updateDrops(7));
  assert.equal(waves.arrivals[0].actors.filter(e => e.profile.unit === "carrier").length, 1);
  sim.context.run(() => alarm.update(60));
  assert.ok(alarm.canRaise(other, far));
  assert.equal(waves.canSignal(first), false, "still at the alarm point");
  sim.context.run(() => waves.unload({ target: far, player: sim.player }, target(-12, 0), [patrols[0]]));
  const [dropped] = waves.arrivals.at(-1).actors;
  assert.ok(dropped.alive && alarm.canRaise(dropped, far) && !waves.canSignal(dropped));
});

test("a fallen caller cannot finish a flare, and the top-down game's posts keep their rule", async t => {
  const patrols = [post("signaller", 0, "post")];
  const sim = await raid(t, { id: SHOULDER, waves: true, patrols });
  const [caller] = sim.ai.enemies;
  for (let i = 0; i < 90; i++) sim.step(dt);
  assert.ok(caller.signalWindup > .5 && !sim.ai.patrolWaves.drops.length);
  hit(sim, caller, 10000);
  for (let i = 0; i < 120; i++) sim.step(dt);
  assert.ok(!caller.alive && !sim.ai.patrolWaves.drops.length);
  const top = await raid(t, { waves: true, patrols });
  for (let i = 0; i < 180; i++) top.step(dt);
  assert.equal(top.ai.patrolWaves.drops.length, 0);
  assert.ok(!top.ai.patrolWaves.canSignal(top.ai.enemies[0]));
});

test("a lone tank opens fire with its cannon and never calls for reinforcements", async t => {
  const sim = await raid(t, { id: SHOULDER, waves: true, patrols: [post("carrier", 0, "post")] });
  sim.combat.vitals.minHealth = 1;
  const [tank] = sim.ai.enemies, flight = sim.combat.shotResolution.flight, { launch } = flight;
  let flare = false, shell = false;
  const cues = [];
  flight.launch = function (shot, direction, pellet) {
    if (shot.shooter === tank && shot.rules.blast) shell = true;
    return launch.call(this, shot, direction, pellet);
  };
  for (let i = 0; i < 420 && !shell; i++) {
    const frame = sim.step(dt);
    for (const values of types(frame, "audio.play")) {
      if (values.name === "cue" && values.args[0].startsWith("weapon:")) {
        assert.ok(!shell);
        cues.push(values.args[0]);
      }
    }
    if (types(frame, "ai.signalFlare").length) flare = true;
  }
  assert.ok(shell && !flare);
  assert.deepEqual(cues, ["weapon:breech"]);
});

// A patrol squad of two Squadleaders at x that saw the player at `seen`.
function squad(sim, x, seen) {
  const waves = sim.ai.patrolWaves;
  sim.context.run(() => waves.send([0, 1].map(i => ({ role: signaller.role, profile: { ...signaller.profile, weapon: signaller.weapon },
    points: [[x + i * 1.5, 0], [x + i * 1.5, 1]] })), 0));
  const { actors } = waves.squads.at(-1);
  for (const actor of actors) {
    sim.ai.freeze(actor, true);
    actor.lastSeen = { ...seen };
  }
  return actors;
}

test("one call, one drop: realarm range, cooldown and no chaining, no further waves", async t => {
  const sim = await raid(t, { waves: true });
  const waves = sim.ai.patrolWaves, alarm = waves.alarm, run = fn => sim.context.run(fn);
  assert.deepEqual(patrolWaves.alarm, { realarmRange: 20, cooldown: 30 });
  sim.ai.onSpawn(actor => sim.ai.freeze(actor, true));
  const [first, second] = squad(sim, 10, target(0, 0));
  assert.ok(waves.canSignal(first));
  waves.signal(first);
  assert.ok(alarm.active);
  assert.equal(waves.drops.length, 1);
  assert.deepEqual(waves.drops[0].at, { ...first.position });
  // The same scout waits its cooldown; a squadmate needs the player 20 m from the alarm point.
  assert.equal(waves.canSignal(first), false);
  assert.equal(waves.canSignal(second), false);
  second.lastSeen = target(0, 19.9);
  assert.equal(waves.canSignal(second), false);
  second.lastSeen = target(0, 20);
  assert.ok(waves.canSignal(second));
  const squads = waves.squads.length;
  waves.signal(second);
  assert.equal(waves.drops.length, 2, "each call drops once");
  assert.deepEqual(waves.drops[1].at, { ...second.position });
  run(() => alarm.update(0));
  assert.equal(waves.squads.length, squads, "a report never summons a second hunting patrol");
  // The drops land and fight the player; no wave follows however long the fight goes on.
  run(() => waves.updateDrops(waves.config.reinforcement.delay));
  assert.equal(waves.arrivals.length, 2);
  for (let i = 0; i < 4; i++) run(() => alarm.update(30));
  assert.equal(waves.drops.length, 0);
  assert.ok(alarm.active, "on while enemies fight");
  // No one fighting any more: the alarm ends; a new call can come at once from a fresh scout.
  for (const enemy of [...sim.ai.enemies]) sim.ai.despawn(enemy);
  run(() => alarm.update(dt));
  assert.equal(alarm.active, false);
  const [fresh] = squad(sim, 10, target(0, 0));
  assert.ok(waves.canSignal(fresh));
});

test("the alarm ends when every enemy has stopped fighting, by its own memory, at any distance", async t => {
  const sim = await raid(t, { waves: true });
  const waves = sim.ai.patrolWaves, run = fn => sim.context.run(fn);
  sim.ai.onSpawn(actor => sim.ai.freeze(actor, true));
  const [caller] = squad(sim, 10, target(0, 0));
  waves.signal(caller);
  run(() => waves.updateDrops(waves.config.reinforcement.delay));
  sim.player.place(300, .045, 0);
  run(() => waves.alarm.update(dt));
  assert.ok(waves.alarm.active, "no set distance ends it");
  for (const enemy of sim.ai.enemies) if (enemy.state === "combat") enemy.transition("return", "evidence-forgotten");
  run(() => waves.alarm.update(dt));
  assert.equal(waves.alarm.active, false);
});

// A real patrol scout facing the player: `down` drops it once its call has begun.
async function scoutRun(t, down) {
  const sim = await raid(t, { waves: true });
  const waves = sim.ai.patrolWaves;
  sim.context.run(() => waves.send([{ role: signaller.role, profile: { ...signaller.profile, weapon: signaller.weapon },
    points: [[0, 8], [0, 7]] }], 0));
  const [scout] = waves.squads.at(-1).actors;
  sim.ai.onSpawn(actor => sim.ai.freeze(actor, true));
  let flares = 0, drops = 0, downed = false;
  for (let frame = 0; frame < 60 * 40; frame++) {
    if (down && !downed && scout.signaling) {
      sim.context.run(() => sim.combat.damage.deal({ target: scout, raw: 1e6, source: sim.player, sourceId: "player",
        from: { ...sim.player.position }, normal: { x: 0, y: 1, z: 0 } }));
      downed = true;
    }
    const drop = waves.drops.length;
    const events = sim.step(dt);
    flares += types(events, "ai.signalFlare").length;
    drops += Math.max(0, waves.drops.length - drop);
  }
  return { sim, waves, scout, flares, drops, downed };
}

test("a scout downed before its call ends brings no alarm and no drop", async t => {
  const { waves, scout, flares, drops, downed } = await scoutRun(t, true);
  assert.ok(downed, "the scout began its call");
  assert.equal(scout.alive, false);
  assert.equal(flares, 0);
  assert.equal(drops, 0);
  assert.equal(waves.arrivals.length, 0);
  assert.equal(waves.alarm.active, false);
});

test("a scout that calls brings one drop in a long fight", async t => {
  const { waves, flares, drops } = await scoutRun(t, false);
  assert.equal(flares, 1);
  assert.equal(drops, 1);
  assert.equal(waves.arrivals.length, 1);
});

test("call-ins draw patrols within 80 m and the extraction call the whole map; site guards stay", async t => {
  for (const rules of [true, false]) {
    const sim = await raid(t, { waves: rules });
    const patrol = at(sim, { ...signaller, profile: { ...signaller.profile, hearing: patrolWaves.hearing } }, 70, 0);
    const far = at(sim, { ...signaller, profile: { ...signaller.profile, hearing: patrolWaves.hearing } }, 81, 0);
    const guard = at(sim, { role: "guard" }, 30, 0);
    if (!rules) {
      sim.combat.supportCalls.landed({ id: 1, call: "resupply", current: { x: 0, y: 0, z: 0 }, source: sim.player });
      assert.equal(sim.ai.sounds.receipts.has(guard), false, "a hand-made map's call-in is silent");
      continue;
    }
    assert.equal(enemyRules.callInRadius, 80);
    sim.combat.supportCalls.landed({ id: 1, call: "resupply", current: { x: 0, y: 0, z: 0 }, source: sim.player });
    assert.ok(sim.ai.sounds.receipts.has(patrol));
    assert.equal(sim.ai.sounds.receipts.has(far), false);
    assert.equal(sim.ai.sounds.receipts.has(guard), false);
    sim.ai.patrolWaves.standard.interval = -Infinity;
    sim.ai.patrolWaves.config = {...sim.ai.patrolWaves.config, extractionDrops: { every:30, distance:30 }};
    sim.context.run(() => sim.ai.patrolWaves.update(dt, { id: "panel", x: 0, z: 0 }));
    assert.ok(sim.ai.sounds.receipts.has(far), "the extraction call carries across the map");
    assert.equal(sim.ai.sounds.receipts.has(guard), false);
  }
});

test("field enemies go by sight: no footsteps, whistles or fallen allies, lying low halves the spotting range", async t => {
  for (const rules of [true, false]) {
    const sim = await raid(t, { rules });
    const guard = at(sim, { role: "guard" }, 0, 10);
    sim.player.whistleCooldown = 0;
    sim.ai.whistle();
    sim.ai.sounds.emit(guard.position, 20, "casualty", null);
    sim.ai.sounds.emit(sim.player.position, 15, "footstep", sim.player);
    assert.equal(sim.ai.sounds.receipts.has(guard), !rules);
    sim.player.crouched = true;
    const { quietRange } = guard.sightGeometry(sim.player);
    assert.equal(quietRange, guard.profile.vision * (rules ? .5 : .78));
    if (rules) assert.equal(guard.profile.seesCasualties, false);
  }
});

test("an enemy off every player's screen neither fires nor calls", async t => {
  const outside = () => true, inside = () => false, enemy = { position: { x: 0, y: 0, z: 0 } };
  assert.equal(onScreen([outside], enemy), false);
  assert.ok(onScreen([outside, inside], enemy));
  assert.ok(onScreen([null], enemy), "an unknown screen shows it");
  for (const rules of [true, false]) {
    const sim = await raid(t, { rules });
    at(sim, { role: "guard", profile: { chase: 0 } }, 0, -7);
    sim.ai.onScreen = () => false;
    let shots = 0;
    for (let i = 0; i < 120; i++) shots += types(sim.step(dt), "tracer.begin").length;
    assert.equal(shots > 0, !rules);
  }
});

test("every field enemy has endless ammunition, an attack spec or not", async t => {
  for (const rules of [true, false]) {
    const sim = await raid(t, { rules });
    const plain = at(sim, { role: "scav", profile: { rangeAttack: undefined, weapon: "tt33" } }, 0, 20);
    assert.equal(plain.weaponRuntime.cycle.infiniteAmmo, rules);
  }
});

// Unit lists from research 2026-11-21-hd1-detection-deep.md (wiki "spawning from alarms" / "as a patrol").
const ALARM_ONLY = new Set(["cannoneer", "sawer", "shredder", "burner", "bulwark", "overseer", "clawer",
  "warrior", "elite", "tank", "behemoth", "broodCommander", "impaler",
  "tripod", "strider", "apprentice", "outcast", "obelisk", "illusionist", "councilMember"]);
const PATROL_ONLY = new Set(["vanguard", "stalker", "shadow", "hound", "shieldbearer", "carrier",
  "observer", "watcher", "obsidianObserver", "hunter", "hunterShielded"]);

test("one fixed difficulty picks the faction's squads and drop rows; patrol and alarm units stay apart", () => {
  assert.equal(FIELD_DIFFICULTY, 8);
  assert.equal(patrolWaves.difficulty, 8);
  for (const faction of Object.values(FIELD_FACTIONS)) {
    for (let difficulty = 1; difficulty <= 15; difficulty++) {
      const { squads, reinforcement } = fieldCombat(faction, difficulty).patrolWaves;
      for (const { members } of squads) for (const { profile } of members)
        assert.ok(!ALARM_ONLY.has(profile.unit), `${faction.id} ${difficulty} patrol ${profile.unit}`);
      for (const { profile } of [...squads.flatMap(squad => squad.members), ...reinforcement.pool])
        assert.deepEqual(profile, { ...faction.roles[profile.unit], unit: profile.unit });
      for (const { profile } of reinforcement.pool)
        assert.ok(!PATROL_ONLY.has(profile.unit), `${faction.id} ${difficulty} drop ${profile.unit}`);
    }
  }
  const machine = d => fieldCombat(FIELD_FACTIONS.machine, d).patrolWaves.reinforcement.pool
    .filter(row => row.profile.unit === "burner").length;
  assert.deepEqual([1, 2, 4, 5, 8, 12, 13, 15].map(machine), [0, 1, 1, 0, 0, 0, 1, 1], "Immolator at 2-4 and 13-15");
  // Observer and Hunter each patrol alone.
  const psionic = fieldCombat(FIELD_FACTIONS.psionic, 5).patrolWaves.squads.map(s => s.members.map(m => m.role));
  assert.deepEqual(psionic, [["observer"], ["hunter"]]);
  // At 8 the machine field sends more than its standard squad, and drops more than Comrades.
  const field = new Set(patrolWaves.squads.flatMap(s => s.members.map(m => m.profile.appearance ?? m.role)));
  assert.ok(field.has("carrier") && field.has("hound"), [...field].join());
  assert.ok(patrolWaves.reinforcement.pool.length > 3);
});

test("no state marks over field enemies and no radius recall", () => {
  assert.equal(enemyRules.stateMarks, false);
  assert.equal(enemyRules.alarmRadius, undefined);
  assert.equal(enemyRules.onScreenOnly, true);
  assert.equal(enemyRules.infiniteAmmo, true);
});
