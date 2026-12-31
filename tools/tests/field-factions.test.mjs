import assert from "node:assert/strict";
import { changedUnit } from "../../dist/js/content/games/rule-changes.js";
import { SHOULDER_GAME } from "../../dist/js/content/games/shoulder.js";
import test from "node:test";
import { FIELD_FACTION, FIELD_FACTIONS } from "../../dist/js/content/maps/mapgen/factions/index.js";
import { GREY_MODELS, greyBody } from "../../dist/js/content/actors/grey-models.js";
import { MACHINE_GREY } from "../../dist/js/content/actors/grey-machine.js";
import { SWARM_GREY } from "../../dist/js/content/actors/grey-swarm.js";
import { PSIONIC_GREY } from "../../dist/js/content/actors/grey-psionic.js";
import { ENEMY_BODIES } from "../../dist/js/content/actors/simulation-body.js";
import { hd2FieldDocument } from "../../dist/js/content/maps/mapgen/hd2-field.js";
import { createFieldData } from "../../dist/js/content/maps/map-field-rules.js";
import { outdoorLayout } from "../../dist/js/rules/world/outdoor-document.js";
import { WorldQueryRules } from "../../dist/js/rules/game/world-query-rules.js";
import { simulationMap } from "../../dist/js/rules/simulation/worker-protocol.js";
import { createSimulation } from "../../dist/js/rules/simulation/create-simulation.js";
import { dt } from "./lib/field-raid.mjs";

const SITE_SLOTS = ["scav", "guard", "marksman", "foreman"];
const SHAPES = new Set(["box", "sphere", "cylinder", "cone", "octahedron", "torus"]);
const lists = ({ patrols, reinforcement }) => [...Object.values(patrols.variants).map(variant => variant.members), reinforcement.pool];
// The air drone is the field's own (field-combat.js FIELD_DRONES), on every faction's field.
const FIELD_APPEARANCES = ["airDrone"];

test("one grey model set: every faction's models are registered once, grey only", () => {
  const sets = [MACHINE_GREY, SWARM_GREY, PSIONIC_GREY];
  assert.equal(Object.keys(GREY_MODELS).length, sets.reduce((n, set) => n + Object.keys(set).length, 0), "no id twice");
  for (const [id, model] of Object.entries(GREY_MODELS)) {
    assert.deepEqual(ENEMY_BODIES[id], greyBody(model), id);
    for (const { shape, color } of model.parts) {
      assert.ok(SHAPES.has(shape), `${id} ${shape}`);
      const [, r, g, b] = /^#(..)(..)(..)$/.exec(color);
      assert.ok(r === g && g === b, `${id} ${color} is grey`);
    }
  }
});

test("each faction is data of one shape whose squads use only its own units", () => {
  assert.equal(FIELD_FACTION, "machine");
  for (const [id, faction] of Object.entries(FIELD_FACTIONS)) {
    assert.equal(faction.id, id);
    const units = new Set(Object.values(faction.roles));
    for (const [role, unit] of Object.entries(faction.roles)) {
      const label = id + " " + role;
      assert.ok(!unit.appearance || ENEMY_BODIES[unit.appearance], label);
      assert.ok(Number.isFinite(unit.health) && unit.health > 0, label);
      for (const value of [unit.armor.default, unit.patrol, unit.chase])
        assert.ok(Number.isFinite(value) && value >= 0, label);
    }
    for (const { members, size, minDifficulty } of Object.values(faction.patrols.variants)) {
      assert.ok(minDifficulty >= 1, id);
      if (size) assert.ok(size[0] > 0 && size[0] <= size[1] && size[1] <= members.length, id);
    }
    assert.deepEqual(Object.keys(faction.siteRoles), SITE_SLOTS, id);
    for (const unit of Object.values(faction.siteRoles)) assert.ok(faction.roles[unit], `${id} site ${unit}`);
    for (const list of lists(faction)) {
      assert.ok(list.length > 0, id);
      for (const { role, profile } of list) assert.ok(typeof role === "string" && units.has(profile), `${id} ${role}`);
    }
  }
});

// The raid a generated field document builds (as view/world/map-field.js does, on flat ground).
async function fieldRaid(t, doc, patrols) {
  const map = createFieldData(doc, () => 0, { deepAt: () => false, deepLevelAt: () => undefined, slowZones: [] },
    { patrols, loot: [], exits: [] });
  const sim = createSimulation({ map: simulationMap(map), world: new WorldQueryRules(map) });
  await sim.ready;
  t.after(() => sim.dispose());
  return sim;
}

for (const id of Object.keys(FIELD_FACTIONS)) test(`shoulder-random with the ${id} faction: sites, patrols and drops use only its units`, async t => {
  const faction = FIELD_FACTIONS[id];
  const appearances = new Set([...Object.entries(faction.roles).map(([unit,row]) => changedUnit(SHOULDER_GAME.rules.enemyChanges,{...row,unit}).appearance), ...FIELD_APPEARANCES]);
  const doc = hd2FieldDocument(77,{faction:id});
  assert.equal(doc.faction, id);
  assert.equal(doc.enemyRules.roles, undefined, "no legacy slot can override the group roster");

  const sites = await fieldRaid(t, doc, outdoorLayout(doc).patrols);
  assert.equal(sites.ai.enemies.length, outdoorLayout(doc).patrols.length, id);
  assert.ok(sites.ai.enemies.length > 0);
  for (const enemy of sites.ai.enemies) assert.ok(appearances.has(enemy.profile.appearance), `${id} site ${enemy.profile.appearance}`);

  // Request a real drop at the first patrol. Perception and flare cooldown have their own tests.
  doc.patrolWaves = { ...doc.patrolWaves, posts: [], interval: 5, guaranteedAfter: 5, normal: { ...doc.patrolWaves.normal, aheadChance: 1 } };
  const waves = await fieldRaid(t, { ...doc, maxHealth: 1e6, startHealth: 1e6, spawn: { x: 0, z: 0 } }, []);
  const seen = { patrol: 0, drop: 0 };
  waves.ai.onSpawn(enemy => {
    assert.ok(appearances.has(enemy.profile.appearance), `${id} spawned ${enemy.profile.appearance}`);
    seen[enemy.route.arrival ? "drop" : "patrol"]++;
    if (enemy.route.arrival) return;
    enemy.noticeThreat({ x: 0, y: 1, z: 0 }, "reported", false);
    enemy.combatPlayer = waves.player;
  });
  for (let i=0;i<90/dt && !seen.patrol;i++) waves.step(dt);
  const patrol = waves.ai.patrolWaves;
  waves.context.run(() => patrol.drop({ x:30, z:0 }, { x:0, y:0, z:0 }, waves.player));
  for (let i=0;i<15/dt && !seen.drop;i++) waves.step(dt);
  assert.ok(seen.patrol > 0 && seen.drop > 0, `${id} ${JSON.stringify(seen)}`);
});
