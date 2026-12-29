import { gameFor } from "./index.js";
import { withChanges, mergeRows } from "./rule-changes.js";
import { CALLS } from "../calls.js";

// A raid's rules: its game's (content/games), a map's own value over each.
// Every rule is read here and nowhere on the map itself. Made once per map.
const KEYS = ["weaponRules", "enemyRules", "grenadeRules", "armorRules", "patrolWaves", "supportCalls", "supplySites", "lootEnabled", "loadout",
  "minimap", "bleedingEnabled", "enemyArmor", "startHealth", "maxHealth", "fullSight", "wholeView", "fixedHour", "extraction", "missionArea",
  "thirdPerson", "callsInWorld", "gunView", "poseRates", "wrappers"];
const NONE = Object.freeze({}), made = new WeakMap();
export function rulesOf(map) {
  if (!map) return NONE;
  let rules = made.get(map);
  if (!rules) {
    rules = { ...gameFor(map.id).rules };
    for (const key of KEYS) if (map[key] !== undefined) rules[key] = map[key];
    // The game's word on the map's units and patrols (enemyChanges, patrolChanges).
    // The game's word on the calls (callChanges: { <call>: changes over CALLS' row }).
    if (rules.callChanges) rules.calls = mergeRows(CALLS, rules.callChanges);
    made.set(map, Object.freeze(Object.assign(rules, withChanges(rules))));
  }
  return rules;
}
