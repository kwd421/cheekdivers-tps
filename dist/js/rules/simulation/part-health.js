// Parts with their own health (an enemy's profile.partHealth = { <hit
// location>: health }; Helldivers 2's fatal parts, a head): what lands on the
// part (after armour) comes off its health as well as the body's. True when
// the part's health ran out with this hit: the body falls (the damage
// pipeline deals it the rest, rules/combat/damage.js).
export function partSpent(enemy, location, damage) {
  const own = enemy.profile?.partHealth;
  if (!own || own[location] === undefined || !(enemy.health > 0)) return false;
  const left = enemy.partHealth ??= { ...own };
  left[location] -= damage;
  return !(left[location] > 0);
}
