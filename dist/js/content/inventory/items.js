import { packed, added } from "../pack.js";
import { WEAPON_ITEMS } from "./items-weapons.js";
import { GEAR_ITEMS } from "./items-gear.js";

// Definitions in items-weapons.js and items-gear.js (built with item-def.js),
// in this order.
const BASE_ITEMS = { ...WEAPON_ITEMS, ...GEAR_ITEMS };
// Content pack names and text (content/pack.js) are merged in here.
export const ITEMS = Object.freeze(Object.fromEntries(
  Object.entries(added("items", BASE_ITEMS)).map(([kind, def]) => [kind, Object.freeze(packed("items", kind, def))])));

export const FIREARM_SLOTS = Object.freeze(["primary", "sidearm"]);
// A delivered support weapon's slot (map.loadout): never packed, left behind when the raid ends.
export const SUPPORT_SLOT = "support";
export const GUN_SLOTS = Object.freeze([...FIREARM_SLOTS, SUPPORT_SLOT]);
// The HUD card's slot kinds (map.loadout.slots).
export const LOADOUT_SLOT_NAMES = Object.freeze({ primary: "주무기", sidearm: "보조무기", support: "지원장비", mission: "임무장비" });
// Carry limit: 20 kg bare, plus the worn backpack's maxWeight.
export const MAX_WEIGHT = 20;
// Past this share of the limit: louder steps (x1.5) and the heavy load tier.
export const DANGER_SHARE = 0.75;
// Load tiers by share of the carry limit (design 2026-10-25): sprint stamina
// drain per second, and a speed factor for walking and running (crouching
// only slows past the limit).
export const LOAD_TIERS = Object.freeze([
  { below: 0.3, drain: 10, speed: 1.2 },
  { below: DANGER_SHARE, drain: 13, speed: 1 },
  { below: 1, drain: 20, speed: 0.7, inclusive: true },
  { below: Infinity, drain: 20, speed: 0.5, crouch: 0.5 },
]);
// V: any gun held as a club (blunt: no critical hits). Strike damage per gun;
// bare hands otherwise. Design values (2026-10-24), not from the Duckov wiki.
// The bag is 5 columns wide: 2 rows bare, or the worn backpack's total rows.
export const BAG_COLUMNS = 5;
export const MAX_BAG_ROWS = Math.max(...Object.values(ITEMS).map((d) => d.bagRows || 0));
// Quick-use slots on keys 3-8.
export const QUICK_SLOTS = 6;
export const MELEE_SLOT = "melee";
// V: fists (design 2026-10-25); guns no longer go in the melee slot.
export const UNARMED_DAMAGE = 7, UNARMED_WEAK_DAMAGE = 10;
// Seconds between strikes, the same for bare hands and every gun.
export const MELEE_COOLDOWN = 0.55;
export const SLOT_NAMES = ["primary", "sidearm", SUPPORT_SLOT, MELEE_SLOT, "helmet", "vest", "backpack", "accessory"];
