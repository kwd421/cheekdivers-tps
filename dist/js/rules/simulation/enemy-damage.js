import { damageThroughArmor } from "./armor.js";

/**
 * Resolve a landed enemy hit from value copies; effects stay in takeDamage.
 * @param {{health: number, immortal: boolean, rank: number}} state
 * @param {import("../engine/contracts/hit.js").EnemyHitInput} hit
 * @returns {import("../engine/contracts/hit.js").EnemyHitResult}
 */
export function resolveEnemyHit(state, hit) {
  const { health, immortal } = state;
  const full = damageThroughArmor(hit.raw, state, hit);
  const damage = immortal ? full : Math.min(health, full);
  return {
    damage,
    health: Math.max(immortal ? 1 : 0, health - damage),
    // Damage past the last health (an enemy's constitution takes it).
    overkill: immortal ? 0 : full - damage,
  };
}
