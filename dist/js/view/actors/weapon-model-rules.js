import { CALLS } from "../../content/calls.js";
import { gameFor } from "../../content/games/index.js";
import { rulesOf } from "../../content/games/rules-of.js";
import { decodeLoadout } from "../../rules/simulation/loadout.js";
export { weaponAttachments } from "../../rules/combat/weapon-mods.js";

// With a fixed kit and no loot the only other gear comes from another
// player or a delivery. null means keep the complete arsenal available.
export function kitEquipment(map, session, coop) {
  if (!map || !session?.equipment) return null;
  const rules = rulesOf(map), kit = gameFor(map.id).kit;
  if (!kit || rules.lootEnabled !== false || !rules.loadout) return null;
  const kinds = new Set(Object.keys(kit.items ?? {}));
  for (const item of Object.values(session.equipment)) if (item) kinds.add(item.kind);
  for (const { item } of session.bag?.entries ?? []) kinds.add(item.kind);
  if (coop) {
    if (!coop.raid?.players) return null;
    for (const { pick } of coop.raid.players) {
      const gear = decodeLoadout(kit, pick);
      if (!gear) return null;
      kinds.add(gear.primary);
      kinds.add(gear.sidearm);
    }
  }
  const calls = [...kit.calls, ...kit.missionCalls, ...(rules.supportCalls ?? []),
    ...(rules.supplySites ?? []).map(site => site.kind)];
  for (const id of calls) {
    const call = rules.calls?.[id] ?? CALLS[id];
    for (const kind of call?.give ?? []) kinds.add(kind);
  }
  return kinds;
}

const equipment = new WeakMap();
export function gearReserve(kind, count, held = false) {
  return raid => {
    if (!raid) return count;
    if (!equipment.has(raid)) equipment.set(raid, kitEquipment(raid.map, raid.session, raid.coop));
    const kinds = equipment.get(raid);
    if (kinds && !kinds.has(kind)) return 0;
    // All party members can pull the same gun at once.
    return held ? Math.max(count, raid.players?.length ?? 0) : count;
  };
}
