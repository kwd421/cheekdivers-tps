import { localCue } from "../simulation/audio-events.js";

// What the player's vitals take from the carried items: kits, bandages, whole bites.
export function bindCare(combat) {
  const { vitals, session } = combat;
  for (const [key, kind] of [
    ["medkits", "medkit"],
    ["bandages", "bandage"],
  ])
    Object.defineProperty(vitals, key, {
      get: () => session.count(kind),
      set: (n) => {
        const used = session.count(kind) - n;
        if (used > 0 && session.consume(kind, used))
          combat.inventoryChanged = true;
      },
    });
  // A treatment started from a picked item uses up that item.
  // Medkits wear down by durability instead (inventory/session.js).
  vitals.pickMedkit = (kind) => session.mostUsed(kind);
  vitals.countOf = (kind) => session.count(kind);
  vitals.drawDurability = (id, amount, whole) => {
    const taken = session.drawDurability(id, amount, whole);
    if (taken) combat.inventoryChanged = true;
    return taken;
  };
  // A whole kit (MEDKITS whole): one of the stack, the picked one if any.
  vitals.useWhole = (kind, id) => {
    const from = id && session.locate(id);
    if (id ? !from?.grid || from.item.kind !== kind : !session.consume(kind, 1)) return false;
    if (id && --from.item.quantity === 0) from.grid.remove(id);
    localCue(combat, "care:bite");
    return (combat.inventoryChanged = true);
  };
  vitals.useSource = (id) => {
    const from = session.locate(id);
    if (!from?.grid || !["medkit", "bandage"].includes(from.item.kind)) return false;
    if (--from.item.quantity === 0) from.grid.remove(id);
    combat.inventoryChanged = true;
    return true;
  };
}
