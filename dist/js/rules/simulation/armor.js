// Armour (Duckov Health.cs): an armour's 방어도 (its rank, armorClass 1-4)
// against the round's 관통 leaves 2 / (max(방어도 - 관통, 0) + 2) of the damage:
// a gap of 0/1/2/3 keeps 100/67/50/40%. Hits without ammunition count as
// 관통 0. Nothing wears (user, 2026-11-02).
export function armorShare(rank, penetration) {
  if (!rank) return 1;
  return 2 / (Math.max(rank - (penetration ?? 0), 0) + 2);
}

// The damage a landed hit deals through that armour. Like Duckov Health.Hurt,
// a hit that would deal more than 0 but under 1 deals 1. Damage over time
// (armorless burns) is not a hit and keeps its fraction.
export function armoredDamage(raw, rank, penetration) {
  const damage = raw * armorShare(rank, penetration);
  return damage > 0 && damage < 1 ? 1 : damage;
}

export function damageThroughArmor(raw, { rank }, { penetration, armorless, flatArmor }) {
  if (armorless) return raw;
  return flatArmor === undefined ? armoredDamage(raw, rank, penetration) : Math.max(0, raw - flatArmor);
}

// Facing plates (HD1 Detailed Statistics: "Size is overall N degrees, facing M
// degrees"). Any key other than default and the anatomical locations is a
// plate: a number for `front` / `rear` covers that half, or
// { value, arc, facing } covers `arc` degrees in all, centred `facing` degrees
// off the front (positive: to the left, 180: the rear). Where plates overlap the
// strongest covers. A hit's incidence never changes a plate's value.
// Anatomical contact (`hit.location`) takes precedence.
const NOT_PLATES = new Set(["default", "head", "body"]);
const HALF = { front: { arc: 180, facing: 0 }, rear: { arc: 180, facing: 180 } };
const DEGREES = 180 / Math.PI;
export function plateAt(profile, bearing) {
  let best;
  for (const key in profile) {
    if (NOT_PLATES.has(key)) continue;
    const plate = profile[key], shape = typeof plate === "number" ? HALF[key] : plate;
    if (!shape?.arc) continue;
    const off = Math.abs(((bearing - (shape.facing ?? 0)) % 360 + 540) % 360 - 180);
    const value = typeof plate === "number" ? plate : plate.value;
    if (off <= shape.arc / 2 + 1e-9 && !(best >= value)) best = value;
  }
  return best;
}
// The armour value where a hit lands: its anatomical location's, else the
// covering plate's, else `default`, else 0.
export function armorAt(profile, { position, yaw = 0 }, hit) {
  let plate;
  if (profile && profile[hit.location] === undefined) {
    const { direction, from } = hit;
    const x = direction ? -direction.x : (from?.x ?? position.x) - position.x;
    const z = direction ? -direction.z : (from?.z ?? position.z) - position.z;
    // Degrees off the facing, positive to the left (+x when facing +z).
    if (x || z) plate = plateAt(profile, Math.atan2(x * Math.cos(yaw) - z * Math.sin(yaw), x * Math.sin(yaw) + z * Math.cos(yaw)) * DEGREES);
  }
  return profile?.[hit.location] ?? plate ?? profile?.default ?? 0;
}
export function resolveHd1Armor(profile, target, hit) {
  return Math.max(0, armorAt(profile, target, hit) - (hit.armorPiercing ? 15 : 0));
}
// Helldivers 2's tiers: a round's penetration tier against the armour's.
// Above it the whole hit lands, at it `equal` of it, below it none (a bounce).
export function tierShare(armor, pierce, equal) {
  return pierce > armor ? 1 : pierce === armor ? equal : 0;
}
// The game's armour model (its armorRules.model; content/games/*.js) on one
// hit: out.flat is subtracted from the hit, out.share multiplies it; a share
// of 0, or a flat value at or over the hit, blocks it (a ricochet).
//   hd1   Helldivers 1: the value is subtracted (armorPiercing takes 15 off it).
//   tier  Helldivers 2: values are tiers 1-6 (1, or none given: no armour);
//         the hit's penetration `tier` (rules.tier when it names none) against it
//         by tierShare, `rules.equal` the share at an equal tier.
export const ARMOR_MODELS = Object.freeze({
  hd1(rules, profile, target, hit, out) {
    out.flat = resolveHd1Armor(profile, target, hit); out.share = 1;
    return out;
  },
  tier(rules, profile, target, hit, out) {
    out.flat = 0;
    const armor = armorAt(profile, target, hit) || 1;
    out.share = tierShare(armor, hit.tier ?? rules.tier, rules.equal);
    out.plated = armor > 1;
    return out;
  },
});
