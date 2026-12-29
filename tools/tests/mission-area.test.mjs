import assert from "node:assert/strict";
import { test } from "node:test";
import { createSimulation } from "../../dist/js/rules/simulation/create-simulation.js";
import { WorldQueryRules } from "../../dist/js/rules/game/world-query-rules.js";
import { simulationMap } from "../../dist/js/rules/simulation/worker-protocol.js";
import { hd2FieldDocument, hd2Map } from "../../dist/js/content/maps/mapgen/hd2-field.js";

const dt = 1 / 60, blast = { radius: 3.5, damage: 250, innerRadius: 2.5, innerDamage: 600, falloff: false };
async function raid(t, missionArea) {
  const map = { id: "shoulder-random", spawn: { x: 0, z: 0 }, width: 200, depth: 200, height: () => 0,
    patrols: [], exits: [], loot: [], ...(missionArea && { missionArea }) };
  const sim = createSimulation({ map: simulationMap(map), world: new WorldQueryRules(map), seed: 5, players: [{}, { spawn: { x: 5, z: 0 } }] });
  t.after(() => sim.dispose());
  await sim.ready;
  const [first, second] = sim.playerStates, blasts = [];
  return { sim, first, second, blasts,
    go: (state, x) => state.player.place(x, 0, 0),
    run: seconds => { for (let i = 0; i < Math.round(seconds / dt); i++)
      // The area's strike only: a reinforcement pod landing (its `slam`) is not one.
      blasts.push(...sim.step(dt).events.filter(event => event.type === "grenade.explode" && !event.values.c?.slam)); } };
}

test("outside the mission area: back at 9 s clears the count, 10 s brings that player alone down", async t => {
  const { first, second, blasts, go, run } = await raid(t, { x: 0, z: 0, radius: 50, seconds: 10, blast });
  run(1);
  assert.equal(first.combat.outsideRemaining, null);
  go(first, 60); run(9);
  assert.ok(Math.abs(first.combat.outsideRemaining - 1) < .02);
  assert.equal(second.combat.outsideRemaining, null);
  go(first, 40); run(.1);
  assert.equal(first.combat.outsideRemaining, null);
  go(first, 60); run(9.9);
  assert.ok(!first.player.dead && first.combat.outsideRemaining > 0);
  assert.equal(blasts.length, 0);
  run(.2);
  assert.ok(first.player.dead);
  assert.equal(first.combat.outsideRemaining, null);
  assert.ok(!second.player.dead && second.combat.vitals.health === second.combat.vitals.maxHealth);
  run(11);
  assert.equal(blasts.length, 1);
});

test("a map without a mission area counts nothing", async t => {
  const { first, go, run } = await raid(t);
  go(first, 90); run(11);
  assert.ok(!first.player.dead);
  assert.equal(first.combat.outsideRemaining, null);
});

test("the generated field carries the generator's circle and countdown", () => {
  const { missionArea } = hd2FieldDocument(1), { oob } = hd2Map(1);
  assert.deepEqual(missionArea, { x: 0, z: 0, radius: oob.missionRadiusM, seconds: oob.desertion.countdownSec, blast });
});

test("the radio pad follows its terrain and switches from call radius to boarding bounds", async () => {
  const { markerRing, EXIT_MARK } = await import("../../dist/js/view/campaign/mission-marker.js");
  const { PROMPT_RADIUS } = await import("../../dist/js/rules/campaign/mission-rules.js");
  const floor = (x, z) => .12 * x - .25 * z + Math.sin(z / 5);
  const radio = markerRing(EXIT_MARK, 20, floor, -6, 12, 7);
  radio.position.set(-6, 7.075, 12);
  radio.updateMatrixWorld();
  const { attributes: { position }, index, drawRange } = radio.geometry;
  for (const called of [false, true, false]) {
    radio.userData.boarding(called);
    const { start, count } = drawRange;
    assert.ok(start >= 0 && start + count <= index.count && count > 0);
    let far = 0;
    for (let i = start; i < start + count; i++) {
      const p = radio.position.clone().fromBufferAttribute(position, index.getX(i)).applyMatrix4(radio.matrixWorld);
      const dx = p.x + 6, dz = p.z - 12;
      assert.ok(Math.abs(p.y - floor(p.x, p.z) - .075) < 1e-5);
      far = Math.max(far, called ? Math.max(Math.abs(dx), Math.abs(dz)) : Math.hypot(dx, dz));
    }
    assert.ok(Math.abs(far - (called ? 10 : PROMPT_RADIUS)) < 1e-5);
  }
  assert.ok(!markerRing(EXIT_MARK).userData.boarding);
});
