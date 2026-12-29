import { BAG_COLUMNS, FIREARM_SLOTS, ITEMS } from "../../content/inventory/items.js";
import { gameFor } from "../../content/games/index.js";
import { InventoryGrid } from "../inventory/grid.js";
import { bagRows, createItem } from "../inventory/items.js";
import { GameSession } from "../inventory/session.js";
import { effectiveWeaponRules } from "./weapon-rules.js";

// A sortie of a game with its own kit (content/games): a session of its own,
// fresh each time and never saved, the raid started with the loadout
// (loadout.js). The raid carries what the rules ask for in it: its calls and
// the grenade a supply pack restocks.
export function createKitSession(mapId, loadout) {
  const game = gameFor(mapId), { kit } = game, session = new GameSession();
  issueKit(session, game, loadout);
  session.startRaid(mapId);
  session.raid.calls = [...kit.missionCalls, ...loadout.calls.filter(Boolean)];
  session.raid.grenade = loadout.grenade;
  if (kit.dropSlots) session.raid.kit = { primary: loadout.primary, sidearm: loadout.sidearm, grenade: loadout.grenade };
  return session;
}

// Reissue the original pick, even if the rider had swapped guns. The raid,
// shared drops and support calls (including expended uses) stay in progress.
export function restoreKit(session) {
  issueKit(session, gameFor(session.raid.mapId), session.raid.kit);
  session.changed();
}

export function dropKit(session, world, at) {
  const { raid, equipment, spares } = session;
  const { dropSlots } = gameFor(raid.mapId).kit;
  for (const [slot, [dx, dz]] of Object.entries(dropSlots)) {
    const gun = equipment[slot];
    if (!gun) continue;
    let x = at.x + dx, z = at.z + dz;
    if (!world.canStand(x, z, .25)) { x = at.x; z = at.z; }
    const drop = placeDrop(raid, gun, { x, z, y: world.floorAt(x, z).y });
    drop.kitSlot = slot;
    drop.spares = spares?.get(gun.id);
    spares?.delete(gun.id);
    equipment[slot] = null;
  }
  raid.dropRevision = (raid.dropRevision ?? 0) + 1;
  session.changed();
}

function issueKit(session, { kit, rules }, loadout) {
  for (const slot of FIREARM_SLOTS) {
    const gun = session.equipment[slot] = createItem(loadout[slot]);
    gun.rounds = effectiveWeaponRules(gun, rules.weaponRules).capacity;
  }
  if (session.bag.entries.length) session.bag = new InventoryGrid(BAG_COLUMNS, bagRows(session.equipment.backpack));
  session.quickSlots.fill(null);
  for (const [kind, count] of Object.entries({ ...kit.items, [loadout.grenade]: kit.grenadeCount }))
    for (let left = count; left > 0;) {
      const stack = createItem(kind, left);
      left -= stack.quantity;
      session.bag.add(stack);
    }
}

// A container is a placement, not the item. Its ID survives a gun swap.
function placeDrop(raid, item, p) {
  const grid = new InventoryGrid(5, 6);
  if (!grid.place(item)) return null;
  let serial = Number.isSafeInteger(raid.nextDropId) && raid.nextDropId > 0 ? raid.nextDropId : 1;
  while (raid.containers[`drop-ground-${serial}`]) serial++;
  const id = `drop-ground-${serial}`;
  raid.nextDropId = serial + 1;
  return raid.containers[id] = {
    id, name: ITEMS[item.kind]?.name || "내려놓은 물품",
    x: p.x, y: p.y, z: p.z, grid, searched: 1, dropped: true,
  };
}
