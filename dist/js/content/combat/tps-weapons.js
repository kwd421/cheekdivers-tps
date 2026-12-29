// The third-person game's gun rows (content/games/shoulder.js weaponRules),
// laid over the field game's (field-weapons.js, Helldivers 1's), and its
// grenade: balance v2 (user 2026-12-18; research 2026-12-18-tps-balance-v2.md
// in REEDLINE-작업파일: each gun fired in the game at a standing and a
// running trooper, a diving drone, a medium and a large unit at 8-50 m, the
// rounds that landed counted; trial values). Our own numbers balanced among
// themselves, not shares of another game's.
//   tier     the round's armour penetration (Helldivers 2's scale) against
//            armour tiers 1-6 (the "tier" armour model, rules/simulation/armor.js)
//   stagger  how hard one round (a pellet) staggers (rules/combat/hit-stagger.js)
//   falloff  { start, end, least } m: whole to start, then down to `least`
//            of it at end (rules/simulation/weapon-rules.js damageAtDistance)
//   pattern  a shotgun's fixed pellet pattern (rules/combat/weapon-handling.js
//            patternDirection): rings of [pellets, degrees off the axis], each
//            pellet up to `jitter` degrees off its place, turned each shot
// How fast each flies: tps-bullets.js. Rows not named keep the field's.
const rpm = n => 60 / n;
const pistol = { damage: 40, tier: 2, cycle: rpm(400), trigger: "semi", capacity: 15, reload: 1.6, tacticalReload: 1.2, stagger: 10 };
export const TPS_GUNS = Object.freeze({
  carbine: { damage: 45, tier: 2, cycle: rpm(600), capacity: 40, reload: 2.6, tacticalReload: 1.8, stagger: 10 },
  // Flies 50 m (range 20 x the game's 2.5), weaker past 20 m: a close gun
  // that still reaches (v1's rounds were gone at 32.5 m).
  smg: { damage: 35, tier: 2, cycle: rpm(900), capacity: 50, maxReserve: 400, reload: 2.2, tacticalReload: 1.6, stagger: 8,
    range: 20, falloff: { start: 20, end: 50, least: .5 } },
  // A pump gun: one shell a pump (90 a minute, the pump's stroke in
  // .12-.66 s: view/combat/weapon-runtime.js), one click a shot, shells
  // loaded one at a time. 9 pellets of 30, each its own stagger (30: a
  // leader's), in a fixed pattern 3 degrees across: a centre pellet and a
  // ring of 8 at 1.2, so that a person-sized target takes nearly all of a
  // shot to 10 m and a drone to 8 m; whole to 12 m, 40% at 30 m, gone at
  // 32.5 m (the field's 13 x 2.5). No scatter of its own (the field row's
  // 12-degree random fan is not used).
  shotgun: { damage: 30, pellets: 9, tier: 2, cycle: rpm(90), trigger: "semi", capacity: 8, perShell: true,
    reload: .5, tacticalReload: .5, firstShellReload: .8, stagger: 30,
    scatter: { base: 0, max: 0, grow: 0 }, pattern: { rings: [[1, 0], [8, 1.2]], jitter: .3 },
    falloff: { start: 12, end: 30, least: .4 } },
  marksman: { damage: 130, tier: 3, cycle: rpm(150), capacity: 12, reload: 2.5, tacticalReload: 2, stagger: 30 },
  // One round at a time, .55 s each.
  polanMusket: { damage: 200, tier: 3, cycle: rpm(70), capacity: 5, reload: .55, stagger: 40 },
  theExit: { damage: 450, tier: 5, cycle: rpm(60), capacity: 5, reload: 2.5, tacticalReload: 2.25, stagger: 50 },
  pistol, tt33: pistol,
  coltCobra: { damage: 110, tier: 4, cycle: rpm(200), trigger: "semi", capacity: 6, reload: 2.3, stagger: 25 },
  // 2500 on the hit and 150 within 3.5 m (its blast penetrates and staggers as the shell).
  cannaCannon: { damage: 2500, tier: 6, capacity: 1, reload: 5, stagger: 100, projectileLook: "cannaShell",
    blast: { radius: 3.5, damage: 150, falloff: false, tier: 6, stagger: 100, impulse: 5500, sound: "muffin" } },
});
// TPS tuning (2026-12-28): full to 2 m, rapid falloff to 6 m, pressure to 8 m.
// Curve reference: https://helldivers.wiki.gg/wiki/Damage_Falloff
// The view sets release direction, independent of the surface under the cursor.
// Keep some horizontal speed on first contact, then brake in m/s² on the ground.
// The fuse starts on first landing. Beacons share the throw.
export const TPS_GRENADE = Object.freeze({ weight: 1, radius: 6, innerRadius: 2, falloff: "quick",
  damage: 300, tier: 3, stagger: 50, pushSpeed: 8, maxLift: 5, impulse: 1600, fuseAfterLanding: 1.2,
  cameraRange: 15, cameraPower: .63,
  view: Object.freeze({ speed: 23.5, lobSpeed: 18.5, lift: .29, skid: .32, brake: 7.5, windupAt: .62 }) });

// Fixed field magazines, using each calibre's existing four sweets in
// compatibleAmmo order. Heavy support shells share the anti-tank mark.
const GRADES = [
  { name: "마카롱", armor: "경장갑", ink: "#ffaf65" },
  { name: "왕사탕", armor: "중장갑", ink: "#ff7a88" },
  { name: "별사탕", armor: "중량장갑", ink: "#d29aff" },
  { name: "돌사탕", armor: "대전차", ink: "#effaff" },
].map((grade, index) => Object.freeze({ ...grade, index }));

export const PITCHER_ROUND = Object.freeze({ damage: 50, tier: 3, grade: GRADES[1], projectileLook: "stripedCandy" });

// Our TPS timings (2026-12-23), in seconds, based on the kick's return
// delay and pattern reset in tps-recoil.js. Preserve the gain between
// automatic rounds, but let slow guns settle before their next shot.
// Convert once to the handling row's cycles and gains per cycle.
function gunRow(base, changes) {
  const gun = { ...base, ...changes };
  // A kit and one resupply each carry half the reserve. A loose round
  // goes in the first pack too, with the pickup capped by maxReserve.
  gun.packRounds = Math.ceil(gun.maxReserve / 2);
  if (gun.tier >= 2) gun.grade = GRADES[Math.min(gun.tier - 2, GRADES.length - 1)];
  const { scatter, cycle } = gun, delay = .12, settle = .3;
  if (scatter?.grow > 0) gun.scatter = Object.freeze({
    ...scatter,
    recoverAfterCycles: Math.max(delay, Math.min(cycle, settle)) / cycle,
    recover: (scatter.max - scatter.base) * cycle / (scatter.grow * settle),
  });
  return Object.freeze(gun);
}

// A game's gun rows (FIELD_WEAPON_RULES shape) with `rows` laid over each gun's.
export function withGunRows(weaponRules, rows = TPS_GUNS) {
  return Object.freeze({ ...weaponRules, guns: Object.freeze(Object.fromEntries(Object.entries(weaponRules.guns)
    .map(([kind, row]) => [kind, rows[kind] ? gunRow(row, rows[kind]) : row]))) });
}
