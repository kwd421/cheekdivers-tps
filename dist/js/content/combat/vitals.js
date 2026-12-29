// Escape from Duckov base max health, before perks (101 in the user's
// clip = 40 + the +60 perk upgrades + 1).
export const PLAYER_MAX_HEALTH = 40;
// Medkits (마시멜로) by item kind = Duckov 소형·중형·대형 구급상자
// (https://escapefromduckov.net/ko/items/firstaidkit-s, -m, -l, usageUtilities;
// Drug.cs, RemoveBuff.cs): a use heals up to `heal` for `healCost` durability,
// a smaller need costs its share (canUsePart), and a bleed (쓰라림) is cleared
// for `cureCost` more; `seconds` is useTime. (대형's fracture cure, buff 1003,
// has no counterpart here.)
export const MEDKITS = Object.freeze({
  medkit: Object.freeze({ heal: 12, durability: 125, healCost: 25, cureCost: 15, seconds: 2.5 }),
  medkitM: Object.freeze({ heal: 20, durability: 175, healCost: 25, cureCost: 15, seconds: 2.5 }),
  medkitL: Object.freeze({ heal: 35, durability: 400, healCost: 40, cureCost: 15, seconds: 3 }),
  // The Helldivers map's marshmallow (user 2026-11-30: "파먹는거 말고 1개씩"), in the
  // HD2 stim's place: one is eaten whole. Counts are the stim's: drop with 2, carry 4,
  // 2 a supply pack (https://helldivers.wiki.gg/wiki/Stim). Popped in the mouth: nothing
  // stops it, what is in hand stays there, and it heals at once 0.25 s in (user
  // 2026-11-30). The heal (full) is ours: no source gives the stim's number.
  marshmallowBite: Object.freeze({ whole: true, heal: Infinity, seconds: 0.25 }),
});
export const BLEED_TICK_SECONDS = 0.5;
// Damage over time from a status effect (rules/combat/status-effects.js) lands
// in ticks this long, like the bleed's (ours; HD1 gives no tick length).
export const STATUS_TICK_SECONDS = 0.5;
export const MAX_BLEED_RATE = 2;
// A bleed stops on its own after this long (user-set); a new bleeding hit
// restarts it. Bandages still stop it at once.
export const BLEED_SECONDS = 20;
// A bandage on a bleed only stops it; without a bleed it heals this much
// over BANDAGE_HEAL_SECONDS (user, 2026-11-07: 5, Duckov 지혈 붕대's heal), in
// chunks every BANDAGE_TICK s (1 HP a second).
export const BANDAGE_HEAL = 5, BANDAGE_HEAL_SECONDS = 5, BANDAGE_TICK = 1;
