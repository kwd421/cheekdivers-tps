// Player and NPC shots consume the same effective weapon range. The supplied
// position is already the world-space muzzle, not an actor's ground position.
const shotSound = { heightOffset: 0, weaponKind: null, volumeMultiplier: 1 };
export function emitGunshot(sounds, muzzlePosition, rules, source, weaponKind) {
  shotSound.weaponKind = weaponKind; shotSound.volumeMultiplier = rules.noise;
  return sounds.emit(muzzlePosition, rules.soundRange, "gunshot", source, null, shotSound);
}
