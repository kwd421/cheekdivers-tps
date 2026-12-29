import { FIELD_GRENADE } from "../../combat/field-weapons.js";
import { ENEMY_BODIES } from "../../actors/simulation-body.js";

// HD1 detection (research 2026-11-21-hd1-detection-deep.md): sight only, with line of
// sight. Gunfire is heard at short range only ("HD1: short range, no number": ours 10 m);
// no footsteps, whistles, doors, fallen allies or shouts. Patrols also hear call-ins and
// the extraction call (FIELD_PATROLS.hearing).
const GUNFIRE_HEARING = 10;

// The field's enemy rules without units: the units come from the faction
// (factions/<id>.js, fieldCombat below). HD1 has no radius recall: an alarm only
// brings the drop (no `alarmRadius`, research 2026-11-20-hd1-spawn-alarm-research.md).
export const FIELD_ENEMIES = {
  weaponRules: { fireRate: "default" },
  // Enemies never run dry (user rule 2026-11-19, "적 탄약" 2026-11-21).
  infiniteAmmo: true,
  // No "?"/"!" over heads: HD1 shows none (user rule 2026-11-20).
  stateMarks: false,
  // A stratagem call-in draws enemies within 80 m:
  // https://helldivers.wiki.gg/wiki/Helldivers_1:Distractor_Beacon ("alerted to call-in within 80 m").
  callInRadius: 80,
  // Off every player's screen an enemy neither fires nor calls the alarm (HD1's "simplified"
  // off-screen state, several players agree; research 2026-11-21).
  onScreenOnly: true,
  profile: { loot: false, requireVisualContact: true, rangeOnlyAfterContact: true, referencePreset: null,
    hearing: { gunshot: GUNFIRE_HEARING }, seesCasualties: false,
    // Lying low shortens the spotting distance (HD1 loading tip #30): no HD1 number, ours half.
    crouchedSight: .5 },
};

// The one difficulty a field runs at. The game has no difficulty choice; HD1's levels
// are 1-15 (e.g. https://helldivers.wiki.gg/wiki/Helldivers_1:Scout "Difficulty appearing"),
// and the field takes the middle, 8. Faction squads and drop units are picked by it.
export const FIELD_DIFFICULTY = 8;
// The levels of a difficulty scale: Helldivers 1's 1-15 (the faction tables'
// own, unless a table says its `scale`) and Helldivers 2's 1-10 (the
// third-person game's one scale: its map generator's and its unit picker's,
// user 2026-12-18).
export const HD1_LEVELS = 15, HD2_LEVELS = 10;

// Patrol wave timing, and how the alarm drop arrives unless the faction says
// otherwise (its reinforcement `delay`, `height`, `descent`).
export const FIELD_PATROLS = {
  interval: 5, viewportBuffer: 20, postRadius: 35, postChance: .7, chance: .3,
  increase: .05, guaranteedAfter: 30, limit: 2, extractionChance: .3,
  normal: { aheadChance: .7, maxLead: 60, turnDistance: 35, releaseDistance: 50, retireDistance: 55 },
  // Patrols go to a stratagem call-in within 80 m (enemyRules.callInRadius) and to the
  // extraction call from the whole map (https://helldivers.wiki.gg/wiki/Helldivers_1:Encyclopedia).
  hearing: { gunshot: GUNFIRE_HEARING, callIn: true, extraction: true },
};
// Each drop is this many units drawn from the faction pool (ours, user rule 2026-11-18:
// HD1 gives no count, research 2026-11-20).
const FIELD_DROP = { delay: 1, height: 12, descent: .75, count: 3 };

// The HD1 alarm (research 2026-11-20-hd1-spawn-alarm-research.md, user rules 2026-11-20
// and 2026-11-21): a scout's call drops reinforcements once at the alarm point and sends
// one hunting patrol; a scout downed before it calls brings none. A scout alarms again
// only once the player is 20 m from the last alarm point (Realarm range,
// https://helldivers.wiki.gg/wiki/Helldivers_1:Observer and :Watcher stat tables). HD1
// gives no realarm cooldown ("will not be quick in sounding another alarm"): ours, the
// field's 30 s patrol guarantee (user rule 2026-11-18), until the user sets it. The alarm
// ends when no enemy fights any more, by each enemy's own sight and memory.
export const FIELD_ALARM = { realarmRange: 20, cooldown: 30 };

// The air drone (the user's own unit, not HD1; user rule 2026-11-19): squads of three
// kamikaze drones on the opposite side from the patrols every 7 s, a ram that explodes
// (radius 30% under the field grenade's, damage 40), no gun. Faster, with an attack run
// twice its cruise, flying four times as high as the rig's own hover (the user,
// 2026-12-17; speeds ours, trial): patrol 4 m/s, cruise in combat 8, from 8 m a
// 16 m/s straight dive through the first predicted intercept. The fuse is on
// the housing (.22 m from the centre), not the rotor tips (2026-12-23).
// Before the dash it holds still in the air for .7 s and shows it
// (content/combat/windup-tells.js "dive": it rises, points its nose at her,
// its lights blink red, it beeps faster and its rotors climb; user
// 2026-12-18, a trial: no red star in either Helldivers game).
// sight3d: it sees down from its height (the flat-map height limit is 4 m).
// unit: the name a game's changes find it by (content/games/rule-changes.js).
// It flies its height over the ground, not set to the floor under it at each
// step: over the floor's envelope that never climbs or sinks faster than
// .8 m a metre, looking 10 m round (rules/game/world-query-rules.js
// flightEnvelope), so it rises before a hill or a bank and keeps its height
// over gentle ground. Ours, first values (2026-12-18).
const DRONE_HOVER = ENEMY_BODIES.airDrone.movement.clearance;
// Both ways the housing breaks use a flash at its flight height. Only the
// ram carries damage. Hold the wreck through the rig's 1.2 s landing clip.
const DRONE_BURST = { radius: FIELD_GRENADE.radius * .7, look: "impact", sound: false, muffin: false, fragments: 3 };
const FIELD_DRONE = { role: "airDrone", profile: { unit: "airDrone", unarmed: true, patrol: 4, combatSpeed: 8, sight3d: true,
  wreck: { blast: DRONE_BURST, hold: 1.2, tint: .09 },
  movement: { ...ENEMY_BODIES.airDrone.movement, clearance: DRONE_HOVER * 4,
    terrainFollowing: { slope: .8, reach: 10 } },
  rangeAttack: { kind: "ram", minRange: 0, range: 8, dashSpeed: 16, dashTime: 3, diveRadius: .22, selfDestruct: true, lockAim: true, windup: .7, windupTell: "dive",
    impactCue: "dive:impact", blast: { ...DRONE_BURST, damage: 40, falloff: false } } } };
export const FIELD_DRONES = { interval: 7, members: [FIELD_DRONE, FIELD_DRONE, FIELD_DRONE] };

// A level of a `from`-level scale on a `to`-level one, the ends kept on the ends
// (Helldivers 1's 8 of 15 is 6 of 10; a straight map, ours: no table of either game pairs them).
export const onScale = (level, from, to) => 1 + Math.round((level - 1) * (to - 1) / (from - 1));
// Whether a faction entry (patrol variant or drop pool row) of a `from`-level
// table appears at a difficulty of the `to`-level scale: minDifficulty..
// maxDifficulty, the whole table when left out.
const appears = ({ minDifficulty = 1, maxDifficulty }, difficulty, from, to) =>
  difficulty >= onScale(minDifficulty, from, to) && difficulty <= onScale(maxDifficulty ?? from, from, to);

// The field's enemy rules and patrol waves with one faction's units, each
// profile marked with its unit's id (`unit`: the name a game's changes find it
// by, content/games/rule-changes.js): the site
// guards by slot (`siteRoles`: site slot -> unit id), the patrol squads and drop
// pool rows that appear at the difficulty, the alarm and the drones. `scale`:
// the levels the difficulty counts in (HD1_LEVELS for the top-down field).
export function fieldCombat({ roles, siteRoles, patrols, reinforcement }, difficulty = FIELD_DIFFICULTY, scale = HD1_LEVELS) {
  const { delay = FIELD_DROP.delay, height = FIELD_DROP.height, descent = FIELD_DROP.descent } = reinforcement;
  const marked = new Map(Object.entries(roles).map(([unit, profile]) => [profile, { ...profile, unit }]));
  const mark = ({ profile, ...row }) => ({ ...row, profile: marked.get(profile) ?? profile });
  // A field formation replaces only walking patrols. Heavy rows still
  // supply the site's armour before the game selects its patrols.
  const field = patrols.fieldSquads?.[difficulty], variants = Object.values(patrols.variants);
  const roster = field ? [field, ...variants.filter(s => s.heavy)] : variants;
  const squads = roster.filter(variant => appears(variant, difficulty, patrols.scale ?? HD1_LEVELS, scale))
    .map(({ size, members, heavy }) => ({ members: members.map(mark), ...(size && { size }), ...(heavy && { heavy }) }));
  const pool = reinforcement.pool.filter(row => appears(row, difficulty, reinforcement.scale ?? HD1_LEVELS, scale))
    .map(({ role, profile, groupSize }) => mark({ role, profile, ...(groupSize && { groupSize }) }));
  if (!squads.length || !pool.length) throw new Error(`field: no patrol or drop units at difficulty ${difficulty}`);
  return {
    enemyRules: { ...FIELD_ENEMIES, roles: Object.fromEntries(Object.entries(siteRoles).map(([slot, unit]) => [slot, marked.get(roles[unit])])) },
    patrolWaves: {
      ...FIELD_PATROLS, difficulty,
      ...(patrols.barracks && { barracks: { ...patrols.barracks, members: patrols.barracks.members.map(mark) } }),
      members: squads[0].members, squads, ...(field && { files: field.files }),
      reinforcement: { delay, height, descent, count: FIELD_DROP.count, pool },
      alarm: FIELD_ALARM,
      oppositeCrossings: patrols.groundEscort ? { ...FIELD_DRONES, files: 2, limit: 1,
        members: [FIELD_DRONE, FIELD_DRONE, ...patrols.groundEscort.map(mark)] } : FIELD_DRONES,
    },
  };
}
