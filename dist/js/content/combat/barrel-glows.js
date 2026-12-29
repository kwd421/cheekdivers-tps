// A heavy gun's barrel heating red through the windup before its shot
// (rangeAttack `glow`: a name here; the windup and the rest are the unit's
// own). Helldivers 2's Annihilator Tank (2 s) and Cannon Turret (1 s): the
// barrel glows red, then fires; no star, no aiming laser (user 2026-12-17).
// Drawn on the barrel in the world (view/fx/barrel-glow.js): what hides the
// barrel hides it. All first values.
//   length  metres of barrel lit back from the muzzle at full heat, `start`
//           of it lit from the first moment
//   radius  the glowing skin over the barrel (m; a grey tank's is .1)
//   cold, hot  its colour as the heat comes up
//   tip     the light at the mouth, metres across at full heat
export const BARREL_GLOWS = Object.freeze({
  heat: Object.freeze({ length: 1.1, start: .3, radius: .125, cold: "#6a0d00", hot: "#ff3a14", tip: 1.3 }),
});
