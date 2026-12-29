/**
 * A landed player hit. Damage uses health points.
 * @typedef {object} PlayerHitInput
 * @property {number} raw Damage before protection.
 * @property {boolean} head Struck on the head: selects the helmet's rank rather than the vest's in the caller.
 * @property {number|null} penetration The round's 관통; null without ammunition.
 * @property {boolean} armorless Skips armour.
 * @property {number} [flatArmor] Fixed armor after AP. Omit to use the equipment rank.
 * @property {boolean} [melee] An enemy's strike: it can draw blood like a round.
 */

/**
 * Fresh value result; input state and profile are not mutated.
 * @typedef {object} PlayerHitResult
 * @property {number} damage Damage after protection, returned by Vitals.hurt.
 * @property {number} health Health after applying the minimum health floor.
 * @property {number} healthLoss Actual health decrease, possibly less than damage.
 * @property {number} bleedChance Chance compared with one injected random draw (0: none).
 */
/**
 * A landed enemy hit. The caller selects gear, or skips it when armorless.
 * @typedef {object} EnemyHitInput
 * @property {number} raw Damage before protection, in health points.
 * @property {boolean} head Struck on the head: selects the helmet's rank rather than the vest's in the caller.
 * @property {number|null} penetration The round's 관통; null without ammunition.
 * @property {boolean} [armorless] Damage over time: no armour and no 1-damage floor.
 * @property {number} [flatArmor] Fixed armor after AP. Omit to use the equipment rank.
 */

/**
 * Fresh value result; input state and hit are not mutated. No randomness.
 * @typedef {object} EnemyHitResult
 * @property {number} damage Actual health loss, except full protected damage for immortals.
 * @property {number} health Updated health, with floor 1 for immortals and 0 otherwise.
 * @property {number} [overkill] Damage past the remaining health (0 for immortals).
 */
export {};
