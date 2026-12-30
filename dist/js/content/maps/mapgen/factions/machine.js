// Field enemy faction "machine" (source game: Helldivers 1 Cyborgs). Numbers are the
// wiki's unit pages, https://helldivers.wiki.gg/wiki/Helldivers_1:Cyborgs. Armour is
// the Min value of the default location, as explosions and melee always hit at angle 0
// (https://helldivers.wiki.gg/wiki/Helldivers_1:Enemies/Detailed_Statistics); a facing
// plate is `front` / `rear` (a half) or { value, arc, facing } where the wiki gives its
// size ("overall N degrees, facing M degrees", rules/simulation/armor.js). A value the
// wiki leaves out is marked "no HD1 source" (checked again 2026-11-21 on the unit pages
// and Detailed Statistics: no page lists a burst length, windup or projectile speed).
// Constitution is the second pool after health (rules/ai/enemy-constitution.js):
// health / decay per second from Detailed Statistics. Slow/stun immunity and wound
// speed loss are not modelled.
const hand = (delay, duration, damage, radius = 1) =>
  ({ reach: 1, radius, centerDistance: radius, delay, duration, damage });
const signal = { kind: "signal", initialDelay: 0, windup: .43, radius: 30, reinforcement: true };

// Initiate: https://helldivers.wiki.gg/wiki/Helldivers_1:Initiate
// The page says it fires "for a few seconds": the 3 s burst and the .5 s tell have no HD1 source.
const trooper = { health: 75, armor: { default: 0 }, patrol: 3.25, chase: 4, weapon: "tt33",
  rangeAttack: { kind: "burst", minRange: 4, range: 9, duration: 3, lockAim: true, windup: .5,
    shotInterval: 60 / 450, cooldown: 1.5, damage: 20, spread: 7, melee: hand(.4, 1.5, 10) } };

// 'Squadleader' Soldier: https://helldivers.wiki.gg/wiki/Helldivers_1:%27Squadleader%27_Soldier
const signaller = { health: 250, armor: { default: 15 },
  patrol: 3.25, chase: 3.5, weapon: "carbine",
  rangeAttack: { kind: "throw", minRange: 6, range: 10, shotInterval: 60 / 30, cooldown: 4,
    spread: 0, fuse: 2.1, backOff: true, melee: hand(.4, 1.5, 10),
    blast: { radius: 2.5, damage: 60, innerRadius: 1.5, innerDamage: 100, falloff: false } },
  abilities: [signal] };

// Comrade: https://helldivers.wiki.gg/wiki/Helldivers_1:Comrade
// The .5 s tell and the 12 m/s shell have no HD1 source.
const cannoneer = { health: 250, armor: { default: 15 }, patrol: 3, chase: 3.5, weapon: "carbine",
  rangeAttack: { kind: "burst", minRange: 4, range: 8, rounds: 1,
    windup: .5, moveDuringCooldown: true, shotInterval: 60 / 30, cooldown: 3, projectileSpeed: 12, damage: 0, spread: 0,
    melee: hand(.2, 1.5, 10),
    blast: { radius: 2, damage: 50, innerRadius: 1, innerDamage: 50, falloff: false } } };

// Warlord: https://helldivers.wiki.gg/wiki/Helldivers_1:Warlord
// The wiki gives cadence and cooldown; the five-round barrage is from
// https://namu.moe/w/HELLDIVERS/적 (neither wiki lists a count). Tell .5 s and shell
// 12 m/s: no HD1 source. Constitution 1000,
// decay 250: the death blast goes off when it has burnt down, 4 s after health ran out,
// sooner by the overkill, at once when the killing blow overkills it all.
const overseer = { health: 3000, armor: { default: 300 }, patrol: 3.25, chase: 3.25, weapon: "carbine",
  rangeAttack: { kind: "burst", minRange: 4, range: 12, rounds: 5, shotInterval: 60 / 200,
    windup: .5, cooldown: 1.5, projectileSpeed: 12, damage: 0, spread: 5, blast: cannoneer.rangeAttack.blast,
    melee: hand(.3, 1.25, 250, 1.25) },
  constitution: { health: 1000, decay: 250 },
  fallBlast: { radius: 4, damage: 200, innerRadius: 2, innerDamage: 400, falloff: false } };


// The Hound's bite rows (Melee and Rush share delay, duration and shape). Range .5 m
// is from the body's edge: reach .9 is its radius .35 plus that, rounded up to where
// body spacing (.35 + the player's .46) lets the swing start (the swarm convention).
const houndBite = (damage, knockdown) => ({ reach: .9, radius: 1, centerDistance: .75, delay: .1, duration: 1, damage,
  ...(knockdown && { knockdown }) });

// Hound: https://helldivers.wiki.gg/wiki/Helldivers_1:Hound
// Rush 2-30 m at 8 m/s for up to 6 s, steering on to the target, cooldown 1 s; it
// lands with the Rush row (35, delay .1 s, duration 1 s, radius 1 m at .75 m,
// knockdown .1 s) and survives. Close in it bites with the Melee row (10).
// Patrol speed is not on the page: its move speed 3. Rush turn speed 0.05 is not
// modelled (it steers straight at the target).
const hound = { appearance: "hound", health: 200, armor: { default: 0 }, patrol: 3, chase: 3, unarmed: true,
  rangeAttack: { kind: "rush", minRange: 2, range: 30, dashSpeed: 8, dashTime: 6, steer: true, cooldown: 1,
    strike: houndBite(35, .1), melee: houndBite(10) } };

// Berserker: https://helldivers.wiki.gg/wiki/Helldivers_1:Berserker
// Default armour 15 (the page says max 200 in the table, 300 in the infobox), front plate 0.
// Constitution 500 (Detailed Statistics; no decay or behaviour given, so it only absorbs overkill).
// Melee only: kind "melee" starts no ranged attack, range is the blade reach.
const sawer = { appearance: "sawer", health: 300, constitution: { health: 500 }, armor: { default: 15, front: 0 }, patrol: 3, chase: 4.25, unarmed: true,
  rangeAttack: { kind: "melee", minRange: 0, range: 1, melee: hand(.2, .66, 50, 1.3) } };

// Butcher: https://helldivers.wiki.gg/wiki/Helldivers_1:Butcher
const shredder = { appearance: "shredder", health: 3500, armor: { default: 25 }, patrol: 3, chase: 3, unarmed: true,
  rangeAttack: { kind: "melee", minRange: 0, range: 1, melee: hand(.2, .66, 50, 1.3) } };

// Grotesque: https://helldivers.wiki.gg/wiki/Helldivers_1:Grotesque
const clawer = { appearance: "clawer", health: 450, armor: { default: 25 }, patrol: 4, chase: 4, unarmed: true,
  rangeAttack: { kind: "melee", minRange: 0, range: 1, melee: hand(.15, .72, 30, 1.2) } };

// Immolator: https://helldivers.wiki.gg/wiki/Helldivers_1:Immolator
// Flamethrower: 50 damage per second at 0.4-4 m (flame draws to 6 m), no cooldown. As a burst of
// 0.1 s rounds of 5. Burst length, windup and the melee timing have no HD1 source: 2 s, the
// field's .5 s tell, and the Initiate's blade (only "10 melee" is given). Its Regular Burn
// (24 per s for 5 s) lands with each flame hit (rules/combat/status-effects.js).
const burner = { appearance: "burner", health: 250, armor: { default: 15 }, patrol: 3.5, chase: 4, weapon: "carbine",
  rangeAttack: { kind: "burst", minRange: .4, range: 4, duration: 2, windup: .5, shotInterval: .1,
    cooldown: 0, damage: 5, spread: 0, status: { kind: "burn", damage: 24, seconds: 5 }, melee: hand(.4, 1.5, 10) } };

// Legionnaire: https://helldivers.wiki.gg/wiki/Helldivers_1:Legionnaire
// Shield plate 1000 over 140 degrees at the front. Fuse is not on this page:
// the Squadleader's 2.1 s launcher. Alarm flare like the Squadleader (windup: no HD1 source).
const shieldbearer = { appearance: "shieldbearer", health: 350, armor: { default: 20, front: { value: 1000, arc: 140 } },
  patrol: 4.25, chase: 4.5, weapon: "carbine",
  rangeAttack: { kind: "throw", minRange: 6, range: 10, shotInterval: 60 / 30, cooldown: 4,
    spread: 0, fuse: 2.1, backOff: true, melee: hand(.4, 1.5, 10),
    blast: { radius: 2.5, damage: 60, innerRadius: 1.5, innerDamage: 100, falloff: false } },
  abilities: [signal] };

// Hulk: https://helldivers.wiki.gg/wiki/Helldivers_1:Hulk
// Armour 200 default, 45 on the front torso (overall 45 degrees) and the 5000 shield
// (overall 45 degrees, facing 80 degrees to the left). Raising the 140-degree shield block
// is not modelled (the wiki gives no trigger time or duration). Gatling burst length and windup have no HD1
// source ("for a few seconds"): 1.5 s and the field's .5 s tell. Constitution 400, decay 100: the death explosion 4 s after
// health ran out, sooner on overkill (page: "can explode immediately on overkill").
const bulwark = { appearance: "bulwark", health: 2000, armor: { default: 200, front: { value: 45, arc: 45 }, shield: { value: 5000, arc: 45, facing: 80 } }, patrol: 3, chase: 3, weapon: "carbine",
  rangeAttack: { kind: "burst", minRange: 4, range: 10, duration: 1.5, windup: .5, shotInterval: 60 / 1800,
    cooldown: 1, damage: 50, spread: 4, melee: hand(.3, 1.5, 100, 1.25) },
  constitution: { health: 400, decay: 100 },
  fallBlast: { radius: 4, damage: 200, innerRadius: 2, innerDamage: 400, falloff: false } };

// Infantry Fighting Vehicle: https://helldivers.wiki.gg/wiki/Helldivers_1:Infantry_Fighting_Vehicle
// Health 160 and constitution 1000, decay 0 (it falls burning; its blast is not on the page). Cannon: direct 300 plus the shot
// explosion (4.5 m / 100, 0.5 m / 50). Windup, projectile speed and flare windup have no
// HD1 source: the field's .5 s tell, weapon speed, the Squadleader's flare. Melee Crush: 350
// (the explosion's anti-personnel row, 2 m) at 1 m, delay 0, duration .1 s. The Grotesque
// drop is not modelled (the wiki gives no count or interval).
const carrier = { appearance: "carrier", health: 160, constitution: { health: 1000 }, armor: { default: 2000, rear: { value: 1000, arc: 80, facing: 180 } }, patrol: 4, chase: 2.5, weapon: "carbine",
  rangeAttack: { kind: "burst", minRange: 6, range: 16, rounds: 1, windup: .5, shotInterval: 60 / 450,
    cooldown: 1.5, damage: 300, spread: 0,
    melee: { reach: 1, radius: 2, centerDistance: 1, delay: 0, duration: .1, damage: 350 },
    blast: { radius: 4.5, damage: 100, innerRadius: .5, innerDamage: 50, falloff: false } },
  abilities: [signal] };

// Siege Mech, autocannon arm only: https://helldivers.wiki.gg/wiki/Helldivers_1:Siege_Mech
// Objective unit. The wiki gives the other arm and the Gatling, grenade and flame variants too; a
// profile takes one attack. Rounds per burst and the .5 s tell have no HD1 source:
// three rounds.
// The wiki's patrol speed is 0 (it does not patrol); route speed 3.25 is its move speed.
const colossus = { appearance: "colossus", health: 300000, armor: { default: 170 }, patrol: 3.25, chase: 3.25, weapon: "carbine",
  rangeAttack: { kind: "burst", minRange: 0, range: 12, rounds: 3, windup: .5, shotInterval: 60 / 200,
    cooldown: 3, damage: 500, spread: 5,
    blast: { radius: 2, damage: 100, innerRadius: 1, innerDamage: 150, falloff: false } } };

const roles = { trooper, signaller, cannoneer, overseer, hound, sawer, shredder, clawer, burner, shieldbearer, bulwark, carrier, colossus };
// A squad member: the AI archetype it walks with (content/ai/archetypes.js; guard when not
// listed) and its unit profile. The archetypes are the ones field-random gave these units.
const ARCHETYPE = { trooper: "scav", overseer: "foreman" };
const squad = (unit, count) => Array.from({ length: count }, () => ({ role: ARCHETYPE[unit] ?? "guard", profile: roles[unit] }));
const detail = (count, ...specialists) => [...specialists, ...Array(count - specialists.length).fill("trooper")];

export const FIELD_FACTION_MACHINE = {
  id: "machine",
  roles,
  // The units the field's sites use for their guards.
  siteRoles: { scav: "trooper", guard: "cannoneer", marksman: "cannoneer", foreman: "overseer" },
  // Third-person field (user, 2026-12-27). Add infantry on separate beats
  // while keeping the former number of signallers per site (3, 2, 1).
  // The objective's existing tank counts as its 14th guard.
  garrisonsHd2: {
    5: {
      fort: {
        gates: [detail(4, "signaller"), detail(4, "cannoneer"), detail(4, "signaller")],
        yard: [detail(4, "sawer"), detail(4), detail(4, "signaller"), detail(4)],
      },
      objective: { gates: [detail(4, "signaller"), detail(4, "cannoneer")], yard: [detail(3, "signaller"), detail(2)] },
      outpost: [
        { gates: [detail(5, "signaller")] },
        { gates: [detail(5, "signaller")], yard: [detail(5, "sawer")] },
        { gates: [detail(5, "signaller"), detail(5, "cannoneer")], yard: [detail(5, "sawer"), detail(5)] },
      ],
    },
  },
  // Patrol squads, wiki "Units per patrol" and the patrol mix in the spawn research.
  // A variant's minDifficulty / maxDifficulty are the wiki's level 1-15; size is [fewest, most].
  // The field takes the ones at its difficulty (field-combat.js FIELD_DIFFICULTY).
  patrols: {
    variants: {
      // Three Initiates and a Squadleader.
      standard: { minDifficulty: 1, size: [4, 4], members: [...squad("trooper", 3), ...squad("signaller", 1)] },
      paired: { minDifficulty: 1, size: [4, 4], members: [...squad("signaller", 2), ...squad("trooper", 2)] },
      // Squadleader patrols are 1-4; four of them at high difficulty.
      leaders: { minDifficulty: 8, size: [1, 4], members: squad("signaller", 4) },
      hounds: { minDifficulty: 3, size: [3, 3], members: squad("hound", 3) },
      // From level 13 hounds come as six; Legionnaires replace Squadleaders.
      houndPack: { minDifficulty: 13, size: [6, 6], members: squad("hound", 6) },
      legion: { minDifficulty: 13, size: [2, 4], members: squad("shieldbearer", 4) },
      // Games decide whether heavy squads can leave the garrison roster.
      carrier: { minDifficulty: 7, size: [1, 1], members: squad("carrier", 1), heavy: true },
    },
  },
  // Third-person patrols on the 1–10 scale. A signaller leads the
  // infantry. Only the visibly mechanical vanguard gets heavier armour.
  patrolsHd2: {
    scale: 10,
    // A separate crossing with the scouts overhead. No caller or drops.
    barracks: { cycle:10, waves:2, radius:48,
      members:[...squad("signaller",1),...squad("shieldbearer",1),...squad("trooper",1),...squad("cannoneer",1)] },
    groundEscort: Array(3).fill({ role: "groundDrone", profile: hound }),
    // User 2026-12-27: about twelve per field patrol. The signal goes
    // with one soldier. Keep the slower pair in the rear row.
    fieldSquads: {
      5: { files: 3, members: [...squad("trooper", 2), ...squad("signaller", 1), ...squad("trooper", 7),
        ...squad("cannoneer", 1), ...squad("sawer", 1)] },
    },
    variants: {
      troopers: { size: [3, 6], members: [...squad("signaller", 1), ...squad("trooper", 5)] },
      raiders: { minDifficulty: 3, size: [3, 6], members: [...squad("signaller", 1), ...[0, 1, 2, 3, 4].flatMap(i => squad(i % 2 ? "cannoneer" : "trooper", 1))] },
      vanguard: { minDifficulty: 4, size: [4, 7], members: [...squad("sawer", 1), ...squad("signaller", 1), ...squad("trooper", 5)] },
      carrier: { minDifficulty: 4, size: [1, 1], members: squad("carrier", 1), heavy: true },
    },
  },
  // Allet takes the shield slot on the third-person game's drops.
  reinforcement: reinforcement("bulwark"),
  reinforcementHd2: reinforcement("shieldbearer"),
};

// The alarm drop: the units the wiki lists as spawning from alarms (minDifficulty,
// maxDifficulty). Group sizes are from each unit's page on
// https://helldivers.fandom.com/wiki/Helldivers_1:<Unit> ("normally in pairs" and the like);
// wiki.gg has them only for the last two. The Immolator appears at 2-4 and 13-15
// (https://helldivers.wiki.gg/wiki/Helldivers_1:Immolator "Difficulty appearing"): two rows.
function reinforcement(shield) {
  return {
    pool: [
      { ...squad("trooper", 1)[0], minDifficulty: 1, maxDifficulty: 8 },
      { ...squad("signaller", 1)[0], minDifficulty: 1, maxDifficulty: 12 },
      { ...squad("cannoneer", 1)[0], minDifficulty: 3, maxDifficulty: 12, groupSize: [2, 2] },
      { ...squad("burner", 1)[0], minDifficulty: 2, maxDifficulty: 4, groupSize: [2, 2] },
      { ...squad("burner", 1)[0], minDifficulty: 13, maxDifficulty: 15, groupSize: [2, 2] },
      { ...squad("sawer", 1)[0], minDifficulty: 4, maxDifficulty: 15, groupSize: [2, 2] },
      { ...squad(shield, 1)[0], minDifficulty: 5, maxDifficulty: 15, groupSize: [1, 2] },
      { ...squad("clawer", 1)[0], minDifficulty: 8, maxDifficulty: 15, groupSize: [3, 5] },
      { ...squad("shredder", 1)[0], minDifficulty: 9, maxDifficulty: 15, groupSize: [2, 6] },
    ],
  };
}
