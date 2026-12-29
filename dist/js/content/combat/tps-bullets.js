// How fast the player's rounds fly in the third-person game, m/s (user
// 2026-12-18, balance v1; trial values). The shared gun table's speeds are
// Duckov's (content/weapons.js: 68-186 m/s), made for a top-down screen of
// 20-30 m; from the shoulder a target 30-50 m off would be led by a quarter
// second or more, and an air drone closing at 8-16 m/s was missed by a round
// aimed dead on it. Third-person shooters fly theirs much faster.
// families: m/s of each weapon family (content/weapons.js weaponFamily) at
//   its root gun; a gun of the family flies at that times its share of the
//   root's speed in the shared table (Duckov's order kept: the TT-33 a
//   little faster than the pistol).
// kinds: one gun's own m/s, over its family's (null: the shared table's).
// The carbine stays faster than the marksman's rifle (900 to 850: the
// player's order, user 2026-12-18). A family not named keeps the shared
// table's speeds (slingshot).
export const TPS_BULLET_SPEEDS = Object.freeze({
  families: Object.freeze({ pistol: 320, smg: 350, carbine: 900, shotgun: 380, marksman: 850 }),
  kinds: Object.freeze({ coltCobra: 550, polanMusket: 850, theExit: 1300, cannaCannon: 70 }),
});
// A game's gun rows (FIELD_WEAPON_RULES shape) with these speeds over them;
// family(kind) names a gun's family, shared(kind) its shared-table speed.
export function withBulletSpeeds(weaponRules, family, shared, speeds = TPS_BULLET_SPEEDS) {
  const speedOf = kind => {
    if (kind in speeds.kinds) return speeds.kinds[kind];
    const root = family(kind), at = speeds.families[root];
    return at ? Math.round(at * shared(kind) / shared(root)) : null;
  };
  return Object.freeze({
    ...weaponRules,
    guns: Object.freeze(Object.fromEntries(Object.entries(weaponRules.guns).map(([kind, row]) => {
      const speed = speedOf(kind);
      return [kind, speed ? Object.freeze({ ...row, projectileSpeed: speed }) : row];
    }))),
  });
}
