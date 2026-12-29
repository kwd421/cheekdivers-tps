import { rulesOf } from "../../content/games/rules-of.js";
import { resolveHd1Armor, tierShare } from "../../rules/simulation/armor.js";

// Deliberately narrow setup for perf-crowd and the Worker smoke. This runs
// inside the simulation owner; it is not a general remote dev API.
export function configureWorkerScenario(sim, options) {
  const { ai } = sim, { player, combat, mission } = sim.playerStates[options.playerIndex || 0];
  const at = options.at;
  if (at) { const p = sim.query.findStandable(at[0], at[1], .46); player.place(p.x, p.y, p.z); }
  if (mission.extraction && options.extractionSeconds > 0)
    mission.extraction = { ...mission.extraction, seconds: options.extractionSeconds };
  combat.vitals.health = options.down ? 0 : 99999; // down: she goes down at once (reinforcement)
  const rules = combat.active?.runtime.rules;
  const protection = options.smoke && rules && rulesOf(ai.map).armorRules;
  // The smoke scenario lowers HP. Pick targets the equipped weapon can still
  // damage through their intact armor with a regular hit.
  const enemies = ai.enemies.filter(enemy => {
    if (!enemy.alive) return false;
    if (!protection) return true;
    const armor = enemy.profile.armor;
    if (protection.model === "tier") return Object.values(armor ?? {}).every(plate =>
      tierShare(plate?.value ?? plate ?? 1, rules.tier ?? protection.tier, protection.equal) > 0);
    if (protection.model !== "hd1") return true;
    return Object.keys(armor ?? {}).every(location =>
      resolveHd1Armor(armor, enemy, { location, armorPiercing: rules.armorPiercing }) < rules.damage);
  }).slice(0, options.enemies ?? 30);
  enemies.forEach((enemy, i) => {
    const a = i / enemies.length * 6.283, r = 3.5 + (i % 3) * 2.2;
    const x = player.position.x + Math.cos(a) * r * 1.5, z = player.position.z + Math.sin(a) * r * .9;
    const p = sim.query.findStandable(x, z, .43);
    enemy.place(p.x, p.y, p.z); enemy.navigator.stop();
    ai.freeze(enemy, Boolean(options.smoke));
    if (options.smoke) enemy.health = 1;
  });
  if (!options.smoke) for (const enemy of ai.enemies) if (enemy.alive) ai.freeze(enemy, false);
  sim.snapshot.fill();
}
