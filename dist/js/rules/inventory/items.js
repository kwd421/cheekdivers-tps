import { random as simulationRandom, simulationId } from "../simulation/context.js";
import { normalizeAmmo, weaponAmmo } from "../combat/ammunition.js";
import { WEAPON_RULES } from "../simulation/weapon-rules.js";
import { SHIELD } from "../combat/holtzman-rules.js";
import { ITEMS, GUN_SLOTS, MAX_WEIGHT, LOAD_TIERS } from "../../content/inventory/items.js";
export function createItem(kind, quantity = 1, state = {}) {
  const def = ITEMS[kind];
  if (!def) throw new Error("알 수 없는 물품");
  const instance = {
    id:
      simulationId() ||
      `item-${Date.now()}-${simulationRandom().toString(36).slice(2)}`,
    kind,
    quantity: Math.max(1, Math.min(def.stack, Math.floor(quantity))),
    ...state,
  };
  if (def.category === "weapon") {
    instance.rounds ??= WEAPON_RULES[kind].capacity;
    instance.parts ??= [];
    normalizeAmmo(instance);
  }
  if (def.holtzman) instance.charge ??= SHIELD.max;
  if (def.durability) instance.durability ??= def.durability;
  if (def.level) instance.level ??= def.level;
  return instance;
}

export function itemWeight(value) {
  return (
    ITEMS[value.kind].weight * value.quantity +
    (value.rounds || 0) * (ITEMS[weaponAmmo(value)]?.weight || 0) +
    (value.parts || []).reduce((n, p) => n + itemWeight(p), 0)
  );
}

export function itemPrice(value) {
  return ITEMS[value.kind].price * value.quantity +
    (value.parts || []).reduce((n, p) => n + itemPrice(p), 0);
}

// What a shop pays for an item (ours).
export function sellPrice(value) {
  return Math.max(1, Math.floor(itemPrice(value) * 0.55));
}

export function dimensions(value, rotated = false) {
  // Every physical item or stack owns one slot; mass and stack caps constrain loot.
  return [1, 1];
}

export function fitsEquipmentSlot(value, slot) {
  const def = value && ITEMS[value.kind];
  return (
    !!def &&
    (def.category === "weapon"
      ? GUN_SLOTS.includes(slot)
      : def.slot === slot)
  );
}

// What a quick slot (3-8) can hold: treatments, throwables and the box.
export const quickUsable = (kind) => kind === "bandage" || Boolean(ITEMS[kind]?.kit || ITEMS[kind]?.throwable || ITEMS[kind]?.hide || ITEMS[kind]?.dissolve);

export const carryLimit = (backpack) => MAX_WEIGHT + ((backpack && ITEMS[backpack.kind].maxWeight) || 0);

// Weight is off for now (user 2026-11-06: slots alone): every load counts as
// the normal tier. Kept for when it returns:
// export const loadTier = (load, limit) => {
//   const share = (load || 0) / limit;
//   return LOAD_TIERS.find((t) => share < t.below || (t.inclusive && share === t.below));
// };
export const loadTier = () => LOAD_TIERS[1];

export const bagRows = (backpack) => (backpack && ITEMS[backpack.kind].bagRows) || 2;
