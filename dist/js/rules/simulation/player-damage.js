import { damageThroughArmor } from "./armor.js";

// Duckov Health.Hurt rolls the hit's own bleedChance on every hit (bullets:
// the round's, melee: the weapon's; blasts and burns carry none). Each round's
// value is item data outside duckovsrc, so every round and strike uses ours.
export const BLEED_CHANCE = 0.24;

/**
 * Resolve a landed hit from value copies; effects and randomness stay in Vitals.
 * @param {{health: number, minHealth: number, rank: number}} state
 * @param {import("../engine/contracts/hit.js").PlayerHitInput} hit
 * @returns {import("../engine/contracts/hit.js").PlayerHitResult}
 */
export function resolvePlayerHit(state, hit) {
  const { health, minHealth } = state, { penetration, armorless, melee } = hit;
  const damage = damageThroughArmor(hit.raw, state, hit);
  const nextHealth = Math.max(minHealth, health - damage);
  return {
    damage,
    health: nextHealth,
    healthLoss: health - nextHealth,
    bleedChance: !armorless && (penetration !== null || melee) ? BLEED_CHANCE : 0,
  };
}
