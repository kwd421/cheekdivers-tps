// An NPC's firing reach is its weapon's effective range times the holder's
// 총기 거리 배율 (ItemAgent_Gun.BulletDistance x GunDistanceMultiplier);
// no weapon, no ranged reach.
export function rangedReach(enemy) {
  const reach = enemy.weaponRuntime?.rules.range;
  return Number.isFinite(reach) && reach > 0 ? reach * (enemy.profile.gunDistanceMultiplier ?? 1) : 0;
}
