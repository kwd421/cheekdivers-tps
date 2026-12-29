import { FIELD_FACTIONS } from "../../dist/js/content/maps/mapgen/factions/index.js";
import { fieldCombat } from "../../dist/js/content/maps/mapgen/field-combat.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { FIELD_FACTION_PSIONIC as faction } from "../../dist/js/content/maps/mapgen/factions/psionic.js";
import { PSIONIC_GREY } from "../../dist/js/content/actors/grey-psionic.js";
import { ENEMY_BODIES } from "../../dist/js/content/actors/simulation-body.js";
import { hd2FieldDocument } from "../../dist/js/content/maps/mapgen/hd2-field.js";
import { WorldQueryRules } from "../../dist/js/rules/game/world-query-rules.js";
import { createSimulation } from "../../dist/js/rules/simulation/create-simulation.js";
import { at, dt, raid, types } from "./lib/field-raid.mjs";

const source = fs.readFileSync(new URL("../../dist/js/content/maps/mapgen/factions/psionic.js", import.meta.url), "utf8");
const WIKI = "https://helldivers.wiki.gg/wiki/Helldivers_1:";
const PAGE = { observer: "Observer", watcher: "Watcher", obsidianObserver: "Obsidian_Observer", hunter: "Hunter",
  hunterShielded: "Hunter", tripod: "Tripod", strider: "Strider", apprentice: "Apprentice", outcast: "Outcast",
  obelisk: "Obelisk", illusionist: "Illusionist", councilMember: "Council_Member", greatEye: "Great_Eye" };

// [health, armor, patrol speed, chase speed, shield health] from each unit's wiki page.
const TABLE = {
  observer: [50, 15, 7, 7, 0], watcher: [50, 25, 7, 7, 100], obsidianObserver: [50, 25, 7, 7, 100],
  hunter: [400, 0, 5, 5, 0], hunterShielded: [400, 0, 5, 5, 200], tripod: [300, 20, 2, 2.5, 100],
  strider: [350, 40, 2, 2.5, 100], apprentice: [300, 15, 3.5, 3.5, 0], outcast: [350, 30, 6, 6, 0],
  obelisk: [450, 45, 4, 4, 1200], illusionist: [1500, 40, 4, 4, 450], councilMember: [2500, 40, 3, 3, 666],
  greatEye: [250000, 45, 2, 2, 0],
};

test("every psionic role has wiki values, a source URL and a grey stand-in", () => {
  assert.equal(faction.id, "psionic");
  assert.deepEqual(Object.keys(faction.roles).sort(), Object.keys(TABLE).sort());
  for (const [id, [health, armor, patrol, chase, shield]] of Object.entries(TABLE)) {
    const role = faction.roles[id];
    assert.equal(role.health, health, id);
    assert.equal(role.armor.default, armor, id);
    assert.equal(role.patrol, patrol, id);
    assert.equal(role.chase, chase, id);
    assert.equal(role.shield?.health ?? 0, shield, id);
    assert.ok(source.includes(WIKI + PAGE[id]), `${id} cites ${PAGE[id]}`);
    assert.ok(PSIONIC_GREY[role.appearance], `${id} has a look`);
  }
  assert.equal(PSIONIC_GREY.psionicHunter.fixedWeapons.length, ENEMY_BODIES.psionicHunter.fixedWeapons.length);
  const { rangeAttack: hunter } = faction.roles.hunter, { rangeAttack: council } = faction.roles.councilMember;
  assert.deepEqual([hunter.damage, hunter.minRange, hunter.range, hunter.cooldown], [300, 12, 17, 1]);
  assert.deepEqual([council.fuse, council.cooldown, council.blast.damage, council.blast.innerDamage], [8, 1.5, 90, 210]);
  const { melee } = faction.roles.tripod.rangeAttack;
  assert.deepEqual([melee.damage, melee.reach, melee.radius, melee.centerDistance], [34, 2, 2.5, 2.5]);
});

test("shield absorbs a hit whole, then refills after its delay", async t => {
  const sim = await raid(t), enemy = at(sim, { role: "tripod", profile: faction.roles.tripod }, 0, 8);
  const hit = raw => sim.combat.damage.deal({ target: enemy, source: sim.player, raw, location: "body",
    direction: { x: 0, z: -1 } });
  assert.equal(hit(500).damage, 0, "a hit far over the 100 shield is still absorbed");
  assert.equal(enemy.health, 300);
  assert.equal(enemy.shield.up, false);
  assert.equal(hit(50).damage, 30, "50 minus armor 20 once the shield is down");
  for (let i = 0; i < 3.9 / dt; i++) sim.step(dt);
  assert.equal(enemy.shield.up, false);
  for (let i = 0; i < .3 / dt; i++) sim.step(dt);
  assert.equal(enemy.shield.up, true);
  assert.equal(enemy.shield.health, 100);
});

test("each psionic attack runs on the shared systems", async t => {
  for (const [id, expected] of [["observer", {}], ["hunter", { "damage.player": 3 }], ["tripod", { "enemy.melee": 5 }],
    ["illusionist", { "grenade.explode": 1 }]]) {
    const sim = await raid(t);
    at(sim, { role: id, profile: faction.roles[id] }, 0, -8);
    const seen = {};
    for (let i = 0; i < 12 / dt; i++)
      for (const type of Object.keys(expected)) seen[type] = (seen[type] ?? 0) + types(sim.step(dt), type).length;
    assert.deepEqual(seen, expected, id);
    if (id === "observer") assert.equal(sim.combat.vitals.health, 1000, "a scout never hurts");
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
