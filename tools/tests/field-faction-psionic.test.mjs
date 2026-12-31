import { FIELD_FACTIONS } from "../../dist/js/content/maps/mapgen/factions/index.js";
import { fieldCombat } from "../../dist/js/content/maps/mapgen/field-combat.js";
import assert from "node:assert/strict";
import test from "node:test";
import { FIELD_FACTION_PSIONIC as faction } from "../../dist/js/content/maps/mapgen/factions/psionic.js";
import { hd2FieldDocument } from "../../dist/js/content/maps/mapgen/hd2-field.js";
import { WorldQueryRules } from "../../dist/js/rules/game/world-query-rules.js";
import { createSimulation } from "../../dist/js/rules/simulation/create-simulation.js";
import { at, dt, raid, types } from "./lib/field-raid.mjs";

test("shield absorbs a hit whole, then refills after its delay", async t => {
  const sim = await raid(t), profile = faction.roles.tripod;
  const enemy = at(sim, { role: "tripod", profile }, 0, 8);
  const hit = raw => sim.combat.damage.deal({ target: enemy, source: sim.player, raw, location: "body",
    direction: { x: 0, z: -1 } });
  assert.equal(hit(profile.shield.health * 5).damage, 0);
  assert.equal(enemy.health, profile.health);
  assert.equal(enemy.shield.up, false);
  assert.equal(hit(profile.armor.default + 30).damage, 30);
  for (let i = 0; i < profile.shield.regenDelay - dt; i += dt) sim.step(dt);
  assert.equal(enemy.shield.up, false);
  for (let i = 0; i < profile.shield.health / profile.shield.regen + 2 * dt; i += dt) sim.step(dt);
  assert.equal(enemy.shield.up, true);
  assert.equal(enemy.shield.health, profile.shield.health);
});

test("psionic attackers use their attack system and a lone scout cannot hurt the player", async t => {
  for (const [id, event] of [["observer", null], ["hunter", "damage.player"], ["tripod", "enemy.melee"],
    ["illusionist", "grenade.explode"]]) {
    const sim = await raid(t), health = sim.combat.vitals.health;
    at(sim, { role: id, profile: faction.roles[id] }, 0, -8);
    let attacks = 0;
    for (let i = 0; i < 12 / dt; i++) {
      const frame = sim.step(dt);
      if (event) attacks += types(frame, event).length;
    }
    if (event) assert.ok(attacks > 0, id);
    else assert.equal(sim.combat.vitals.health, health, id);
  }
});

test("only the psionic faction in the waves: lone scouts and Hunters, the alarm teleports in its reinforcements", async t => {
  const base = fieldCombat(FIELD_FACTIONS.psionic).patrolWaves;
  // Difficulty 8: the Watcher and the Hunter, each patrolling alone.
  assert.deepEqual(base.squads.map(({ members }) => members.map(member => member.role)), [["watcher"], ["hunter"]]);
  assert.deepEqual(base.reinforcement.pool.map(row => row.role), ["strider", "apprentice", "outcast", "illusionist"]);
  // Room for both kinds at once: a lone Hunter squad holds its slot while it fights.
  const patrolWaves = { ...base, oppositeCrossings: undefined, posts: [], interval: 5, guaranteedAfter: 5, limit: 6,
    normal: { ...base.normal, aheadChance: 1 } };
  const map = { id: "shoulder-random", spawn: { x: 0, z: 0 }, patrols: [], loot: [], exits: [], patrolWaves,
    maxHealth: 1000, startHealth: 1000, fullSight: true, width: 300, depth: 300 };
  const sim = createSimulation({ map, world: new WorldQueryRules({ ...map, height: () => 0 }) });
  await sim.ready;
  t.after(() => sim.dispose());
  // The player stands in a Watcher's path, so it sees them and calls.
  sim.ai.onSpawn(enemy => {
    if (enemy.route.role !== "watcher") return;
    const [a, b] = enemy.route.points, length = Math.hypot(b.x - a.x, b.z - a.z);
    sim.player.place(a.x + (b.x - a.x) * 8 / length, 0, a.z + (b.z - a.z) * 8 / length);
  });
  const waves = sim.ai.patrolWaves;
  // Exercise both formations without depending on the random choice or on a
  // second crossing happening before the first signal has faded.
  sim.context.run(() => {
    for (const {members} of [...waves.config.squads].reverse()) {
      const side = members[0].role === "watcher" ? 1 : -1;
      const route = waves.formation({ x: side * 40, z: 0 }, { x: 0, z: 0 }, -side * Math.PI / 2, [], members);
      assert.ok(route && waves.send(route),members[0].role);
    }
  });
  const roles = new Set(), drops = new Set(base.reinforcement.pool.map(row => row.role));
  let dropped = false;
  for (let i = 0; i < 120 / dt && !(dropped && roles.has("hunter")); i++) {
    sim.step(dt);
    for (const enemy of sim.ai.enemies) roles.add(enemy.route.role);
    dropped = sim.ai.patrolWaves.arrivals.length > 0;
  }
  assert.ok(roles.has("watcher") && roles.has("hunter") && dropped, [...roles].join());
  for (const role of roles) assert.ok(role === "watcher" || role === "hunter" || drops.has(role), role);
  for (const { actors } of sim.ai.patrolWaves.arrivals)
    for (const actor of actors) assert.equal(actor.route.arrival.height, 0, "teleported, not dropped");
});
