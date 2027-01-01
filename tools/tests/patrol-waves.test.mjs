import { SHOULDER } from "./lib/tps-unit.mjs";
import { at, patrolWaves, raid } from "./lib/field-raid.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { WorldQueryRules } from "../../dist/js/rules/game/world-query-rules.js";
import { createSimulation } from "../../dist/js/rules/simulation/create-simulation.js";
import { SHOT_HEIGHT } from "../../dist/js/rules/combat/ballistics.js";

const fieldWaves = patrolWaves;
const dt = 1 / 60;

async function flatRaid(t, aheadChance = 1, players = [{}]) {
  // The drop as three plain guards (no enemyRules here), and the field's first patrol squad only.
  const reinforcement = { ...fieldWaves.reinforcement, pool: undefined, members: Array(3).fill({ role: "guard" }) };
  const patrolWaves = { ...fieldWaves, squads: undefined, oppositeCrossings: undefined, posts: [], interval: 5, guaranteedAfter: 5,
    normal: { ...fieldWaves.normal, aheadChance }, reinforcement };
  const map = { id: "fixture", spawn: { x: 0, z: 0 }, patrols: [], loot: [], exits: [],
    patrolWaves, width: 300, depth: 300 };
  const sim = createSimulation({ map, world: new WorldQueryRules({ ...map, height: () => 0 }), players });
  await sim.ready;
  t.after(() => sim.dispose());
  return sim;
}

test("flare arrivals remember the reported position across the delay without borrowing sight", async t => {
  const sim = await flatRaid(t);
  const waves = sim.ai.patrolWaves;
  sim.context.run(() => waves.send([{ ...fieldWaves.members.at(-1), points: [[34, 0], [35, 0]] }], 0));
  const [caller] = waves.squads[0].actors;
  const target = { x: 34, y: SHOT_HEIGHT, z: 5 };
  caller.noticeThreat(target, "shared", false);
  waves.signal(caller);
  caller.threat.combatPoint.z = 10;
  sim.context.run(() => waves.updateDrops(waves.config.reinforcement.delay));
  const [arrival] = waves.arrivals;
  assert.equal(arrival.actors.length, waves.config.reinforcement.members.length);
  for (const actor of arrival.actors) {
    assert.ok(actor.arrival && actor.answeredAlarm && actor.threat.combatCertain);
    assert.deepEqual(actor.combatTarget, target);
    assert.equal(actor.state, "combat");
    assert.equal(actor.canSee, false);
    assert.equal(actor.lastSeen, null);
  }
  for (let frame = 0; frame < 330; frame++) {
    sim.step(dt);
    assert.ok(arrival.actors.every(actor => !actor.attackIntent && !actor.canSee));
  }
  assert.ok(arrival.actors.some(actor => actor.combatSearching));
});

const target = (x, z) => ({ x, y: SHOT_HEIGHT, z });
test("a tank reservation excludes only nearby portals and destroyed armour frees its area", async t => {
  const sim = await raid(t, { id: SHOULDER, waves: true });
  const waves = sim.ai.patrolWaves;
  const call = x => waves.drop(target(x, 30), target(0, 0), sim.player);
  const tick = seconds => sim.context.run(() => waves.updateDrops(seconds));
  const tanks = drop => drop.arrival.actors.filter(e => e.profile.unit === "carrier");
  const first = call(-80);
  tick(1);
  const edge = call(-30), distant = call(40), third = call(110);
  tick(4);
  const [landing] = tanks(first);
  assert.ok(landing.arrival);
  landing.alive = false; // The other calls were already made while this tank was inbound.
  tick(3);
  assert.deepEqual([first, edge, distant, third].map(d => tanks(d).length), [1, 0, 1, 1]);
  assert.equal(edge.arrival.actors.length, 6, "a blocked tank does not cancel infantry");
  const replacement = call(-80);
  for (const actor of edge.arrival.actors) actor.alive = false;
  tick(7);
  assert.equal(tanks(replacement).length, 1);
  assert.equal(sim.ai.enemies.filter(e => e.alive && e.profile.unit === "carrier").length, 3);
});

test("a garrison tank counts from the call site at 50 m, including a tank that rolls in before release", async t => {
  const sim = await raid(t, { id: SHOULDER, waves: true });
  const waves = sim.ai.patrolWaves, tank = at(sim, waves.config.reinforcement.heavy, 0, 20);
  const call = x => waves.drop(target(x, 20), target(0, 0), sim.player);
  const land = drop => {
    sim.context.run(() => waves.updateDrops(7));
    return drop.arrival.actors.filter(e => e.profile.unit === "carrier").length;
  };
  assert.equal(land(call(50)), 0);
  const moving = call(-70);
  tank.position.x = -50;
  assert.equal(land(moving), 0);
  tank.position.x = 0;
  assert.equal(land(call(-50.01)), 1, "the player is close to the tank, the flare is not");
  assert.equal(land(call(105)), 1, "both live tanks are outside this portal's radius");
});

test("each independent call has one tank slot even when every portal pair opens at once", async t => {
  const sim = await raid(t, { id: SHOULDER, waves: true });
  const waves = sim.ai.patrolWaves;
  const drops = [-90, -30, 30, 90].map(x => waves.drop(target(x, 30), target(0, 0), sim.player));
  sim.context.run(() => waves.updateDrops(7));
  for (const drop of drops) assert.equal(drop.arrival.actors.filter(e => e.profile.unit === "carrier").length, 1);
  const slots = waves.weaponReserves().reduce((n, [group, count]) =>
    n + group.filter(m => m.profile.unit === "carrier").length * count, 0);
  assert.ok(slots >= drops.length);
});

test("a descending tank blocks a nearby flare and the tank respects the last available seats", async t => {
  const sim = await raid(t, { id: SHOULDER, waves: true });
  const waves = sim.ai.patrolWaves, { ships, count, delay } = waves.config.reinforcement;
  const seats = ships * count;
  waves.config = { ...waves.config, activeLimit: seats };
  const tick = seconds => sim.context.run(() => waves.updateDrops(seconds));
  const first = waves.drop(target(0, 40), target(0, 0), sim.player);
  tick(delay);
  const tank = first.arrival.actors.find(e => e.profile.unit === "carrier");
  assert.ok(tank.arrival);
  waves.config = { ...waves.config, activeLimit: 2 * seats + 1 };
  const second = waves.drop(target(0, 10), target(0, 0), sim.player);
  tank.alive = false; // The incoming tank already prevented a second reservation.
  tick(7);
  assert.equal(first.arrival.actors.length, seats);
  assert.equal(second.arrival.actors.length, seats);
  assert.ok(second.arrival.actors.every(e => e.profile.unit !== "carrier"));
});
