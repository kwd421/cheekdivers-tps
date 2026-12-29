import { patrolWaves } from "./lib/field-raid.mjs";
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
