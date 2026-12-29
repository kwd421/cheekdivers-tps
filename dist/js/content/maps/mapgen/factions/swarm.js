// HD1 Bugs for field-random: profiles, patrols and alarm reinforcements.
// Source for every unit: its page on https://helldivers.wiki.gg/wiki/Helldivers_1:<Unit>
// (stat tables, read 2026-11-21). Conventions shared with field-combat.js:
// - health = the wiki's base Health; `constitution` its Constitution row (health, decay
//   per s; acting: it fights on, wounded, rules/ai/enemy-constitution.js). The bugs
//   with a pool fight on: "a Warrior or Elite bleeds to death", "a Brood Commander will
//   charge but does not bleed" (Detailed Statistics); a negative decay regrows it.
// - armor = the straight-hit (Min) value of the Default row; Back becomes `rear`.
// - patrol / chase = the wiki's patrol speed / move speed.
// - melee: power -> damage, Delay -> delay, Duration -> duration, Radius -> radius,
//   Center Distance -> centerDistance. `reach` is the wiki Range measured from the
//   body's edge, so it is raised to where the body contact distance (own radius +
//   the player's .46) plus .1 m starts the swing (the enlargement has no HD1 source). For an explosive melee the radius
//   and damage are the anti-personnel row of the explosion table.
// - status: the melee row's effect (rules/combat/status-effects.js); Poison is
//   4 per s for 4 s with a 60% slow for 4 s (Stalker, Shadow, Brood Commander pages).
// - Not in the data (the wiki has them but no system here does): the swing's cone
//   angle, tentacles, burrowing. See REPORT-swarm.md.
const poison = { kind: "poison", damage: 4, seconds: 4, slow: .6 };
// The units share the charge role (melee only) and carry their whole profile.
const bug = { role: "charger" };
// Scout, Vanguard and Shadow call the alarm on their own sight. The wiki gives no delay
// ("soon after spotting"); 1 s is ours.
const alarm = { kind: "signal", initialDelay: 0, windup: 1, radius: 30, reinforcement: true };
// Abilities (rules/ai/enemy-abilities.js). The wiki gives the leap's Min/Max Jump Range only:
// its speed (12 m/s) and cooldown (3 s) have no HD1 source.
const leap = (minRange, range, stopAt) => ({ kind: "lunge", minRange, range, speed: 12, cooldown: 3, stopAt });
// Stalker and Shadow camouflage and regrow health (their negative Health decay) while hidden.
// When they show is not on the wiki: here while they wind up, strike or leap (no HD1 source).
const camouflage = regen => ({ kind: "cloak", reveal: "attack", regen });
// Tank and Behemoth: Charge (Min/Max Rush Distance 6-30 m, Rush Time 6 s, steering; the
// hit is the explosion table's 1.5 m / 600 at Center Distance 1.8 m, knockdown .1 s, then its
// Duration 1.3 s) and Ground Stomp (Range 3 m, Delay .8 s, Duration 1.8 s, 1.8 m AP radius,
// knockdown .1 s; cooldown from the Tactics text). The charge cooldown has no HD1 source (5 s).
const charge = speed => ({ kind: "lunge", minRange: 6, range: 30, speed, time: 6, steer: true, cooldown: 5,
  recovery: 1.3, strike: { reach: 1.8, radius: 1.5, centerDistance: 1.8, damage: 600, knockdown: .1 } });
const stomp = (damage, cooldown) => ({ kind: "pulse", range: 3, windup: .8, recovery: 1, cooldown, radius: 1.8,
  damage, knockdown: .1, sight: false });

const roles = {
  // https://helldivers.wiki.gg/wiki/Helldivers_1:Scout
  scout: { appearance: "swarmScout", health: 30, armor: { default: 15 }, patrol: 4.25, chase: 4.25,
    tactic: "charge", unarmed: true, abilities: [alarm],
    rangeAttack: { kind: "melee", minRange: 0, range: .9,
      melee: { reach: .9, radius: .9, centerDistance: .9, delay: .1, duration: 1, damage: 16 } } },
  // https://helldivers.wiki.gg/wiki/Helldivers_1:Vanguard (leaps 10-16 m into melee)
  vanguard: { appearance: "swarmVanguard", health: 30, armor: { default: 15 }, patrol: 4.25, chase: 4.25,
    tactic: "charge", unarmed: true, abilities: [alarm, leap(10, 16, .9)],
    rangeAttack: { kind: "melee", minRange: 0, range: .9,
      melee: { reach: .9, radius: .9, centerDistance: .9, delay: .1, duration: 1, damage: 19 } } },
  // https://helldivers.wiki.gg/wiki/Helldivers_1:Stalker (camouflage regrowing 18 health per s,
  // leap 7-16 m; flee speed 9 and the 15 m recovery distance are not modelled; the Alarm row says no)
  stalker: { appearance: "swarmStalker", health: 50, constitution: { health: 450, decay: -20, acting: true }, armor: { default: 0, rear: 60 }, patrol: 3.5, chase: 7,
    tactic: "charge", unarmed: true, abilities: [camouflage(18), leap(7, 16, 3)],
    rangeAttack: { kind: "melee", minRange: 0, range: 3, armorPiercing: true,
      melee: { reach: 3, radius: 1.5, centerDistance: 2.7, delay: .15, duration: 1, damage: 16, status: poison } } },
  // https://helldivers.wiki.gg/wiki/Helldivers_1:Shadow (as the Stalker, health regrows 20 per s; it also calls the alarm)
  shadow: { appearance: "swarmShadow", health: 100, constitution: { health: 750, decay: -25, acting: true }, armor: { default: 0, rear: 60 }, patrol: 3.5, chase: 7,
    tactic: "charge", unarmed: true, abilities: [alarm, camouflage(20), leap(7, 16, 3)],
    rangeAttack: { kind: "melee", minRange: 0, range: 3, armorPiercing: true,
      melee: { reach: 3, radius: 1.5, centerDistance: 2.7, delay: .15, duration: 1, damage: 16, status: poison } } },
  // https://helldivers.wiki.gg/wiki/Helldivers_1:Warrior (on its constitution: Wounded Move Speed 5, bleeds 3/s)
  warrior: { appearance: "swarmWarrior", health: 270, constitution: { health: 50, decay: 3, acting: true, woundedSpeed: 5 }, armor: { default: 25 }, patrol: 2.75, chase: 2.75,
    tactic: "charge", unarmed: true,
    rangeAttack: { kind: "melee", minRange: 0, range: 1.1,
      melee: { reach: 1.1, radius: 1.2, centerDistance: 1.2, delay: .3, duration: .9, damage: 45 } } },
  // https://helldivers.wiki.gg/wiki/Helldivers_1:Elite (on its constitution: berserk speed 5, bleeds 6/s)
  elite: { appearance: "swarmElite", health: 400, constitution: { health: 100, decay: 6, acting: true, woundedSpeed: 5 }, armor: { default: 35 }, patrol: 2.75, chase: 2.75,
    tactic: "charge", unarmed: true,
    rangeAttack: { kind: "melee", minRange: 0, range: 1.2,
      melee: { reach: 1.2, radius: 1.2, centerDistance: 1.2, delay: .3, duration: .9, damage: 55 } } },
  // https://helldivers.wiki.gg/wiki/Helldivers_1:Brood_Commander (on its constitution: Wounded Move Speed 5, no bleed)
  broodCommander: { appearance: "swarmBroodCommander", health: 1600,
    constitution: { health: 1000, acting: true, woundedSpeed: 5 }, armor: { default: 45 }, patrol: 2.5, chase: 2.5,
    tactic: "charge", unarmed: true,
    rangeAttack: { kind: "melee", minRange: 0, range: 1.3,
      melee: { reach: 1.3, radius: 1.4, centerDistance: 1.3, delay: .3, duration: .9, damage: 65, status: poison } } },
  // https://helldivers.wiki.gg/wiki/Helldivers_1:Impaler (armor 1000 = head closed; the open head's 45 and the
  // tentacle attack, 360 deg 5 m, are not modelled; melee explosion: AP 350, 2.5 m)
  impaler: { appearance: "swarmImpaler", health: 2200, armor: { default: 1000 }, patrol: 3.5, chase: 3.5,
    tactic: "charge", unarmed: true,
    rangeAttack: { kind: "melee", minRange: 0, range: 1.6,
      melee: { reach: 1.6, radius: 2.5, centerDistance: 2, delay: .633, duration: 1.65, damage: 350 } } },
  // https://helldivers.wiki.gg/wiki/Helldivers_1:Tank (charge 6-30 m at 6 m/s; stomp 3 m, 0 power, every 5 s)
  tank: { appearance: "swarmTank", health: 2100, armor: { default: 1000, rear: 45 }, patrol: 2, chase: 2,
    tactic: "charge", unarmed: true, abilities: [stomp(0, 5), charge(6)],
    rangeAttack: { kind: "melee", minRange: 0, range: 1.7,
      melee: { reach: 1.7, radius: 2.5, centerDistance: 2, delay: .633, duration: 1.5, damage: 350 } } },
  // https://helldivers.wiki.gg/wiki/Helldivers_1:Behemoth (charge 6-30 m at 8 m/s; stomp 3 m, 600, every 2 s)
  behemoth: { appearance: "swarmBehemoth", health: 3200, armor: { default: 1000 }, patrol: 2, chase: 2,
    tactic: "charge", unarmed: true, abilities: [stomp(600, 2), charge(8)],
    rangeAttack: { kind: "melee", minRange: 0, range: 2,
      melee: { reach: 2, radius: 2.5, centerDistance: 1.5, delay: .633, duration: 1.5, damage: 350 } } },
  // https://helldivers.wiki.gg/wiki/Helldivers_1:Hive_Lord (boss: not in patrols or reinforcements; move speed 0;
  // claw AP 100, radius 2 m, no center distance given: its reach; unburrow, charge, spit, poison circle not modelled)
  hiveLord: { appearance: "swarmHiveLord", health: 250000, armor: { default: 30, rear: 300 }, patrol: 0, chase: 0,
    tactic: "charge", unarmed: true,
    rangeAttack: { kind: "melee", minRange: 0, range: 3,
      melee: { reach: 3, radius: 2, centerDistance: 3, delay: 1, duration: 2, damage: 100 } } },
};
const as = id => ({ ...bug, profile: roles[id] });

export const FIELD_FACTION_SWARM = {
  id: "swarm",
  roles,
  // The units the field's sites use for their guards (picked at integration, not from the wiki:
  // the patrol unit, the first reinforcement unit and the strongest non-heavy unit).
  siteRoles: { scav: "scout", guard: "warrior", marksman: "warrior", foreman: "broodCommander" },
  // Patrol compositions from each unit's page ("Difficulty appearing", "Units per patrol"):
  // Scout 1-9, 2-3 per patrol (2 at 1-2); Vanguard 7-15, 3; Stalker 5-12, 1; Shadow 13-15, 1-3
  // (3 at 14-15). The field takes the ones at its difficulty (field-combat.js FIELD_DIFFICULTY).
  patrols: {
    variants: {
      scout2: { minDifficulty: 1, maxDifficulty: 2, members: [as("scout"), as("scout")] },
      scout3: { minDifficulty: 3, maxDifficulty: 9, members: [as("scout"), as("scout"), as("scout")] },
      vanguard3: { minDifficulty: 7, maxDifficulty: 15, members: [as("vanguard"), as("vanguard"), as("vanguard")] },
      stalker1: { minDifficulty: 5, maxDifficulty: 12, members: [as("stalker")] },
      shadow: { minDifficulty: 13, maxDifficulty: 13, size: [1, 3], members: [as("shadow"), as("shadow"), as("shadow")] },
      shadow3: { minDifficulty: 14, maxDifficulty: 15, members: [as("shadow"), as("shadow"), as("shadow")] },
    },
  },
  // The third-person game's patrols, Helldivers 2's (user 2026-12-18): 3-6
  // small bugs (scouts call the drop), now and then one medium (the brood
  // commander); no stalker alone. Levels on Helldivers 2's 1-10 (`scale`,
  // field-combat.js); units and levels: first values.
  patrolsHd2: {
    scale: 10,
    variants: {
      scavengers: { size: [3, 6], members: [as("scout"), as("scout"), as("warrior"), as("scout"), as("warrior"), as("scout")] },
      hunters: { minDifficulty: 3, size: [3, 6], members: [as("scout"), as("vanguard"), as("warrior"), as("vanguard"), as("scout"), as("vanguard")] },
      commander: { minDifficulty: 4, size: [4, 7], members: [as("broodCommander"), as("scout"), as("warrior"), as("scout"), as("warrior"), as("vanguard"), as("warrior")] },
    },
  },
  // Alarm reinforcements: the units each wiki page says spawn from alarms, at its "Difficulty
  // appearing" (Scout 1-9, Warrior 2-12, Elite 6-15, Impaler 4-15, Tank 5-8, Behemoth 8-15,
  // Brood Commander 10-15). The wiki gives no group size: one each. (Warrior from 8 "only as
  // additional force in another group" is not modelled.)
  reinforcement: {
    pool: [
      { ...as("scout"), minDifficulty: 1, maxDifficulty: 9 },
      { ...as("warrior"), minDifficulty: 2, maxDifficulty: 12 },
      { ...as("elite"), minDifficulty: 6, maxDifficulty: 15 },
      { ...as("impaler"), minDifficulty: 4, maxDifficulty: 15 },
      { ...as("tank"), minDifficulty: 5, maxDifficulty: 8 },
      { ...as("behemoth"), minDifficulty: 8, maxDifficulty: 15 },
      { ...as("broodCommander"), minDifficulty: 10, maxDifficulty: 15 },
    ],
  },
};
