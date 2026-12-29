import { AMMO_PRESENTATION } from "../../content/combat/ammunition.js";
import { weaponTable } from "../../content/weapons.js";
// Caliber compatibility and penetration are separate. Stronger candy does not
// add unarmored damage; it buys performance against armour at a higher price.
// Each gun's calibre is its definition's (content/weapons.js).
export const BASE_AMMO = weaponTable("caliber");
// Candy ammunition, weakest to strongest: 마카롱/왕사탕/별사탕/돌사탕 = Duckov rusted,
// normal, armour-piercing and advanced armour-piercing rounds, penetration
// -1/1/3/5 in every calibre (namu.wiki "Escape from Duckov/무기" ammo table).
// candy: the sweet a hit throws (fx/candy-burst.js). Tracers take the
// candy's colour (user, 2026-11-02): the macaron's orange and
// the 돌사탕's white sampled from the user's currency images; 왕사탕 and 별사탕
// the hit burst's candy red and star candy purple (fx/candy-burst.js, the
// star's #9288f4-#cf5be1 midpoint).
export const AMMO_RULES = Object.freeze({
  ammo9Rusted: { caliber: "ammo9", penetration: -1, ...AMMO_PRESENTATION.ammo9Rusted },
  ammo9: { caliber: "ammo9", penetration: 1, ...AMMO_PRESENTATION.ammo9 },
  ammo9AP: { caliber: "ammo9", penetration: 3, ...AMMO_PRESENTATION.ammo9AP },
  ammo9Elite: { caliber: "ammo9", penetration: 5, ...AMMO_PRESENTATION.ammo9Elite },
  ammoRifleRusted: { caliber: "ammoRifle", penetration: -1, ...AMMO_PRESENTATION.ammoRifleRusted },
  ammoRifle: { caliber: "ammoRifle", penetration: 1, ...AMMO_PRESENTATION.ammoRifle },
  ammoRifleAP: { caliber: "ammoRifle", penetration: 3, ...AMMO_PRESENTATION.ammoRifleAP },
  ammoRifleElite: { caliber: "ammoRifle", penetration: 5, ...AMMO_PRESENTATION.ammoRifleElite },
  ammoHeavyRusted: { caliber: "ammoHeavy", penetration: -1, ...AMMO_PRESENTATION.ammoHeavyRusted },
  ammoHeavy: { caliber: "ammoHeavy", penetration: 1, ...AMMO_PRESENTATION.ammoHeavy },
  ammoHeavyAP: { caliber: "ammoHeavy", penetration: 3, ...AMMO_PRESENTATION.ammoHeavyAP },
  ammoHeavyElite: { caliber: "ammoHeavy", penetration: 5, ...AMMO_PRESENTATION.ammoHeavyElite },
  shellRusted: { caliber: "shell", penetration: -1, ...AMMO_PRESENTATION.shellRusted },
  shell: { caliber: "shell", penetration: 1, ...AMMO_PRESENTATION.shell },
  shellAP: { caliber: "shell", penetration: 3, ...AMMO_PRESENTATION.shellAP },
  shellElite: { caliber: "shell", penetration: 5, ...AMMO_PRESENTATION.shellElite },
  // 짱돌: ours (no Duckov slingshot); the weakest penetration, the 돌사탕's stone burst and tracer.
  pebble: { caliber: "pebble", penetration: -1, ...AMMO_PRESENTATION.pebble },
});
export function compatibleAmmo(kind) {
  return Object.keys(AMMO_RULES).filter(
    (id) => AMMO_RULES[id].caliber === BASE_AMMO[kind],
  );
}
export function weaponAmmo(weapon) {
  return AMMO_RULES[weapon.ammoKind]?.caliber === BASE_AMMO[weapon.kind]
    ? weapon.ammoKind
    : compatibleAmmo(weapon.kind)[0]; // unloaded-kind guns hold the calibre's macaron (user, 2026-11-03)
}
export function normalizeAmmo(weapon) {
  if (BASE_AMMO[weapon?.kind]) weapon.ammoKind = weaponAmmo(weapon);
  return weapon;
}
