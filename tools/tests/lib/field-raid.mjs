import assert from "node:assert/strict";
import { fieldCombat } from "../../../dist/js/content/maps/mapgen/field-combat.js";
import { FIELD_FACTIONS } from "../../../dist/js/content/maps/mapgen/factions/index.js";
import { FIELD_GRENADE, FIELD_WEAPON_RULES } from "../../../dist/js/content/combat/field-weapons.js";
import { WorldQueryRules } from "../../../dist/js/rules/game/world-query-rules.js";
import { createSimulation } from "../../../dist/js/rules/simulation/create-simulation.js";
import { ITEMS } from "../../../dist/js/content/inventory/items.js";
import { defaultLoadout } from "../../../dist/js/rules/simulation/loadout.js";
import { SHOULDER_GAME } from "../../../dist/js/content/games/shoulder.js";
import { createKitSession } from "../../../dist/js/rules/simulation/kit-session.js";
import { GameSession } from "../../../dist/js/rules/inventory/session.js";

export const { enemyRules, patrolWaves } = fieldCombat(FIELD_FACTIONS.machine);
export const armorRules = { model:"hd1", player:{default:0} };
export const grenadeRules = FIELD_GRENADE, weaponRules = FIELD_WEAPON_RULES;
export const { loadout, supportCalls } = SHOULDER_GAME.rules;
// The default loadout with this gun in its slot.
export const loadoutWith = weapon => ({ ...defaultLoadout(SHOULDER_GAME.kit), calls: ["cannaCannon", "sandbag", "carrotMortar", "sionSnipe"], [ITEMS[weapon].slot]: weapon });
export const dt = 1 / 60;
export const here = { x: 0, z: 0 };
export const close = (actual, expected, error = 1e-6) => assert.ok(Math.abs(actual - expected) <= error,
  `expected ${actual} to be within ${error} of ${expected}`);

// A test's raids one at a time: a new raid ends the test's last one (each
// raid's physics world holds ~11 MB of a fixed 128 MB physics heap), unless
// alongside: true keeps both.
const current = new WeakMap();
export async function raid(t, { waves = false, patrols = [], rules = true, armor = true, health = 1000, seed = 1,
  height = () => 0, colliders = [], weapon = "pistol", enemy = enemyRules, players, alongside = false, id = "fixture", ground, supplySites } = {}) {
  // The fixture uses the bare tables. TPS cases request the actual game id and its overrides.
  const bare = id !== SHOULDER_GAME.map;
  const map = { id: rules ? id : "neutral", spawn: here, patrols, supplySites, loot: [], exits: [], maxHealth: health, startHealth: health,
    lootEnabled: false, bleedingEnabled: false, fullSight: true, width: 300, depth: 300,
    ...(rules && bare && { armorRules, grenadeRules, weaponRules, supportCalls, loadout, enemyArmor:false }),
    ...(rules && { enemyRules: enemy, ...(!armor && { armorRules: null }) }),
    ...(waves && { patrolWaves: { ...patrolWaves, posts: [], ground } }) };
  const world = new WorldQueryRules({ ...map, height });
  for (const collider of colliders) world.addCollider(collider);
  const session = rules ? createKitSession(SHOULDER_GAME.map, loadoutWith(weapon)) : new GameSession();
  if (rules && bare) {
    session.raid.mapId = map.id;
    delete session.raid.kit;
  }
  // A test of a sidearm has that gun alone.
  if (rules && ITEMS[weapon].slot === "sidearm") session.equipment.primary = null;
  assert.equal(session.startRaid(map.id), "");
  if (!alongside) current.get(t)?.();
  const sim = createSimulation({ map, world, session, players, seed });
  let done = false;
  // An ended raid cannot be stepped (its physics world is gone).
  const end = () => { if (!done) { done = true; sim.dispose(); sim.step = () => { throw new Error("this raid ended: a later raid(t) replaced it (alongside: true keeps it)"); }; } };
  current.set(t, end);
  t.after(end);
  await sim.ready;
  sim.session.equipment.vest = sim.session.equipment.helmet = null;
  return sim;
}
export const types = (frame, type) => frame.events.filter(event => event.type === type).map(event => event.values);
export const at = (sim, member, x, z) => sim.ai.spawn({ role: member.role,
  profile: { ...member.profile, ...(member.weapon && { weapon: member.weapon }) },
  points: [[x, z], [x, z + 1]] });

export function aimAt(input, x, y, z) {
  input.active = input.pointer.inside = true;
  input.aim = { x, y, z, hit: true };
  input.aimBeam = { perspective: false, origin: { x, y: y + 30, z }, direction: { x: 0, y: -1, z: 0 },
    dx: { x: .02, y: 0, z: 0 }, dy: { x: 0, y: 0, z: .02 } };
}
