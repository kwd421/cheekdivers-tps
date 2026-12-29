// The third-person game's enemy numbers, balance v1 (user 2026-12-18; research
// 2026-12-18-tps-balance-v1.md in REEDLINE-작업파일; trial values): toughness
// and fire, laid with shoulder-enemies.js (their behaviour) over the
// factions' shared rows. The top-down game keeps Helldivers 1's.
//   health     body health
//   armor      armour tiers 1-6 (the "tier" model, rules/simulation/armor.js):
//              `default`, `head` (a weak point: hit volumes' part "head"),
//              facing plates as the shared rows have them (their arcs kept)
//   partHealth a part's own health (rules/simulation/part-health.js): spent,
//              the unit falls
//   staggerAt  the least one hit's `stagger` that staggers it
//              (rules/combat/hit-stagger.js); null: it never staggers
//   mass       how much its body gives to a hit (1: a trooper's): the sway
//              (rules/combat/hit-sway.js) and the stagger's step back are
//              over it, so a heavy one barely moves (first values)
// Every unit states partHealth and staggerAt, null for none: a squad member's
// row is laid over its archetype slot's (rules/ai/archetypes.js
// mapEnemyProfile: a sawer over the "guard" slot's cannoneer), and would
// take that one's otherwise.
//   rangeAttack.damage / projectileSpeed: its rounds (m/s): rifle 250, MG 350,
//              cannon 450. A rocket takes 1.2 s to fly 30 m.
// `undefined` takes a shared plate away (content/games/rule-changes.js).
const RIFLE = 250, MG = 350, CANNON = 450;
const rocket = { projectileSpeed: 25, projectileLook: "stubCrayon" };
const plain = { front: undefined, rear: undefined, shield: undefined };

// Rifle squad leaders have the same visible cloth suit as their escort.
// TPS trial, 2026-12-29. At 45 per rifle round (27 through equal armour)
// leaders take 8/3 body/head, slashers 10/3, Allet 12/4 outside the plate.
const leader = { health: 210, armor: { default: 2, head: 2 }, partHealth: { head: 80 }, staggerAt: 30, mass: 1.5 };
const slasher = { health: 270, armor: { default: 2, head: 1, ...plain }, partHealth: { head: 135 }, staggerAt: 30, mass: 1.5 };
const heavy = { health: 1500, armor: { default: 4, head: 3, ...plain }, partHealth: { head: 300 }, staggerAt: 60, mass: 3 };

const machine = {
  // Taida has a broad head silhouette. Two rifle hits there as on the body.
  trooper: { health: 80, armor: { default: 1, head: 1 }, partHealth: { head: 60 }, staggerAt: 10, mass: 1,
    rangeAttack: { damage: 30, projectileSpeed: RIFLE } },
  hound: { health: 120, armor: { default: 1 }, partHealth: null, staggerAt: 15, mass: .8 },
  signaller: leader,
  cannoneer: { ...leader, rangeAttack: rocket },
  burner: leader,
  sawer: slasher, clawer: slasher,
  // Only hits on the drawn shield itself meet heavy armour.
  shieldbearer: { health: 300, armor: { default: 2, front: undefined, shield: 4 }, partHealth: { head: 100 }, staggerAt: 30, mass: 2,
    rangeAttack: { damage: 0, projectileSpeed: 22, projectileLook: "stubCrayon" } },
  overseer: { ...heavy, rangeAttack: rocket },
  bulwark: { ...heavy, rangeAttack: { projectileSpeed: MG } },
  shredder: heavy,
  // Rear hull plate and louvres are medium. The rest of the turret stays heavy as it turns.
  carrier: { health: 1600, armor: { default: 5, turret: 5, exhaust: 3, rear: { value: 3 } }, partHealth: null, staggerAt: null, mass: 5, rangeAttack: { projectileSpeed: CANNON } },
  colossus: { armor: { default: 6 }, partHealth: null, staggerAt: null, mass: 12, rangeAttack: { projectileSpeed: CANNON } },
};

// The other factions have no row of their own yet: their Helldivers 1
// armour as a tier by this stand-in (0: none; to 25: light; to 60: medium;
// to 300: heavy; to 1000: anti-tank; past it: more), written out below
// (tps-balance tests hold them to the shared rows), their health, fire and
// stagger as they are. Until balanced, a first value.
const TIERS = [[0, 1], [25, 2], [60, 3], [300, 4], [1000, 5]];
export const tierOf = value => (TIERS.find(([most]) => value <= most) ?? [0, 6])[1];
// Their mass by the tier: the harder, the heavier (first values).
const MASS = [1, 1, 1.5, 3, 5, 12];
const standIn = (tier, rear) => ({ armor: { default: tier, ...(rear && { rear }) }, partHealth: null, staggerAt: null, mass: MASS[tier - 1] });
const others = {
  // swarm
  scout: standIn(2), vanguard: standIn(2), stalker: standIn(1, 3), shadow: standIn(1, 3), warrior: standIn(2),
  elite: standIn(3), broodCommander: standIn(3), impaler: standIn(5), tank: standIn(5, 3), behemoth: standIn(5),
  hiveLord: standIn(3, 4),
  // psionic
  observer: standIn(2), watcher: standIn(2), obsidianObserver: standIn(2), hunter: standIn(1), hunterShielded: standIn(1),
  tripod: standIn(2), strider: standIn(3), apprentice: standIn(2), outcast: standIn(3), obelisk: standIn(3),
  illusionist: standIn(3), councilMember: standIn(3), greatEye: standIn(3),
};

// The air drone (the user's own; field-combat.js FIELD_DRONE, every
// faction's): until now the shared scav's 45, so that the SMG's 35 left it
// up. 35: one body hit of the carbine (45) or the SMG (35), two pellets of
// a pump shotgun of 30 (the weapon balance's plan, 2026-12-18), downs it
// (first value; user 2026-12-18: it dives at her and must go down at once).
// No armour, no stagger (it has no attack to break off but its dash). It
// keeps the shared rules otherwise: no out-of-sight trace and no facing of
// its way over its target (everyUnit's trace and facesWay; it keeps their turnFirst).
const airDrone = { health: 35, armor: { default: 1 }, partHealth: null, staggerAt: null,
  trace: undefined, facesWay: undefined, nearVision: undefined };

export const SHOULDER_BALANCE = Object.freeze({ ...others, ...machine, airDrone });
