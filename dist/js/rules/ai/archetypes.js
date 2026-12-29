import { ENEMY_PISTOLS } from "../../content/weapons.js";
import { rulesOf } from "../../content/games/rules-of.js";
import { changedUnit } from "../../content/games/rule-changes.js";
// The gun an enemy carries (combat/enemy-fire.js); its skin follows it.
export function enemyWeaponKind(profile, route) {
  if (profile.unarmed) return null;
  return profile.weapon || (profile.tactic === "retreat" ? "marksman" : route.role === "scav" ? ENEMY_PISTOLS[0] : "carbine");
}
// A placed enemy's own profile (a site's leader) takes its game's changes too.
export function mapEnemyProfile(map, role, profile) {
  const { enemyRules: rules, enemyChanges } = rulesOf(map), own = changedUnit(enemyChanges, profile);
  return rules ? { ...rules.profile, ...rules.roles?.[role], ...own } : own;
}
// Individual routes retain the map's authored patrols; guards aren't a radial spawn cloud.
export function encounterRoutes(map) {
  return (map.patrols || []).map((r, i) => ({
    ...r,
    id: map.id + "-patrol-" + i,
    points: r.points.map(([x, z]) => ({ x, z })),
  }));
}
