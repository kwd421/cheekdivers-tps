import { closestBodyPoint } from "../../engine/collision.js";
import { shapeOverlaps } from "../../engine/areas.js";

// A target can expose a damageBody instead of its actor root (a passenger).
// Keep root-height reach semantics; meleeLine adds the strike height back.
export function meleeTargetPosition(from, position, body) {
  if (!body || body.disabled || !(body.hp > 0)) return position;
  const p = closestBodyPoint(body, { ...from, y: from.y + ENEMY_MELEE_RULES.lineHeight });
  p.y -= ENEMY_MELEE_RULES.lineHeight;
  return p;
}

// User-selected active melee windup; recovery is independent.
// A started swing is never called off (user 2026-11-05: like a started
// shot): it is swung through, and lands only if the player is still within
// commitReach / commitHeight at the end of the windup.
export const ENEMY_MELEE_RULES = Object.freeze({
  windup: 0.25, namedWindup: 0.55, commitReach: 1.75, commitHeight: 1.2,
  recovery: 1.15, damage: 17, lineHeight: 1, groundReach: 1.4, reach: 1.8,
});

// Actor-root positions only: keep the ordinary ground stop distance while
// rejecting height differences beyond the existing physical melee reach.
export function withinMeleeReach(from, to) {
  const { x, y, z } = from, { groundReach, reach } = ENEMY_MELEE_RULES;
  return shapeOverlaps({ shape: "round", x, z, radius: groundReach }, to) &&
    shapeOverlaps({ shape: "sphere", x, y, z, radius: reach }, to);
}

export function canMeleeAttack(enemyPos, playerPos, state) {
  return withinMeleeReach(enemyPos, playerPos) || state.aimTime > 0;
}

// Whether a swing at its release reaches the player.
export function meleeLands(enemyPos, playerPos) {
  const { x, y, z } = enemyPos, { commitReach, commitHeight } = ENEMY_MELEE_RULES;
  return shapeOverlaps({ shape: "round", x, z, radius: commitReach, minY: -commitHeight, maxY: commitHeight },
    { x: playerPos.x, y: playerPos.y - y, z: playerPos.z });
}

export function meleeWindup(profile) {
  if (profile.meleeWindup !== undefined) return profile.meleeWindup;
  const special = profile.special === undefined ? profile.abilities?.length : profile.special;
  return !profile.named && !special
    ? ENEMY_MELEE_RULES.windup : ENEMY_MELEE_RULES.namedWindup;
}

export function meleeLine(enemyPos, playerPos) {
  return {
    from: { x: enemyPos.x + 0, y: enemyPos.y + ENEMY_MELEE_RULES.lineHeight, z: enemyPos.z + 0 },
    to: { x: playerPos.x + 0, y: playerPos.y + ENEMY_MELEE_RULES.lineHeight, z: playerPos.z + 0 },
  };
}

export function meleeDamage(profile) {
  return profile.meleeDamage ?? ENEMY_MELEE_RULES.damage;
}
