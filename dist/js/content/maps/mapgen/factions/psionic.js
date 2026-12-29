// Psionic faction (Helldivers 1: the Illuminate) for field-random.
// Every number is from the Helldivers 1 wiki unit page named above its role, plus
// https://helldivers.wiki.gg/wiki/Helldivers_1:Enemies/Detailed_Statistics for armor and shield rows.
// Armor is the page's Min (a straight hit); the wiki scales toward Max by impact angle. The wiki
// gives no value for what is left out; docs: briefs/2026-11-21-hd1-factions/REPORT-psionic.md.
// Status effects are rules/combat/status-effects.js. Not modeled: dash/avoid, the obelisk
// wall, piercing beams, the Great Eye's laser and orb waves.
// Looks: content/actors/grey-psionic.js (grey stand-ins).

const meleeStrike = (reach, radius, centerDistance, delay, duration, damage) =>
  ({ reach, radius, centerDistance, delay, duration, damage });
const SIGNAL = { kind: "signal", initialDelay: 0, windup: .43, radius: 30, reinforcement: true };
const noGear = { vestKind: null, helmetKind: null, unarmed: true };
// Abilities (rules/ai/enemy-abilities.js). Confusion reverses walking (status-effects.js;
// the wiki also reverses aiming and stratagem input, not modelled).
const confusion = seconds => ({ kind: "confusion", confuse: true, seconds });
// Illusionist and Council Member teleport after taking damage: 4-10 m, cooldown 2 s
// (the 3.5 m / 1 s emergency teleport is not modelled).
const evade = { kind: "blink", when: "hurt", minRange: 4, range: 10, cooldown: 2 };

// Observer: https://helldivers.wiki.gg/wiki/Helldivers_1:Observer
// No weapons. It follows at 8 m ("Follow range") and keeps its distance. Armor 15-25 on the stats
// table (the infobox says 0-45). The infobox says it cannot call alarms; the text says it does. Text wins.
// It patrols camouflaged and shows itself on spotting (cloak, shown in combat; re-cloaking
// after the alarm is not modelled).
const observer = { ...noGear, appearance: "psionicObserver", health: 50, armor: { default: 15 },
  patrol: 7, chase: 7, rangeAttack: { kind: "keep", minRange: 8, range: 8.5, backOff: true },
  abilities: [{ kind: "cloak", reveal: "combat" }, SIGNAL] };

// Watcher: https://helldivers.wiki.gg/wiki/Helldivers_1:Watcher
const watcher = { ...observer, appearance: "psionicWatcher", armor: { default: 25 },
  shield: { health: 100, regen: 666, regenDelay: 4 } };

// Obsidian Observer: https://helldivers.wiki.gg/wiki/Helldivers_1:Obsidian_Observer
// On spotting it fires a Short Confusion blast (attack 6-15 m; the effect reaches 10 m, 3 s). It
// is fired once per fight here: the page gives no cooldown. It lands on players within 10 m.
const obsidianObserver = { ...watcher, appearance: "psionicObsidianObserver",
  abilities: [...watcher.abilities, { kind: "pulse", minRange: 6, range: 10, radius: 10, cooldown: Infinity,
    status: confusion(3) }] };

// Hunter: https://helldivers.wiki.gg/wiki/Helldivers_1:Hunter
// Electro-Pulse 300, AP, range 12-17 m, cooldown 1 s. It cannot move while it charges and flees
// when approached. The charge time is "a few seconds" on the page: 3 s, no HD1 source. It pierces: not modeled.
const hunter = { appearance: "psionicHunter", vestKind: null, helmetKind: null, weapon: "tt33",
  health: 400, armor: { default: 0 }, patrol: 5, chase: 5,
  rangeAttack: { kind: "burst", minRange: 12, range: 17, rounds: 1, windup: 3, cooldown: 1,
    shotInterval: 1, damage: 300, spread: 0, armorPiercing: true, backOff: true } };
// Elite Hunter, difficulty 13 and up: 200 shield.
const hunterShielded = { ...hunter, appearance: "psionicHunterShielded",
  shield: { health: 200, regen: 666, regenDelay: 4 } };

// Tripod: https://helldivers.wiki.gg/wiki/Helldivers_1:Tripod
// Shock 34, delay .1 s, duration 2 s, range 2 m, radius 2.5 m at 2.5 m, with Lightning Stun:
// a 100% move slowdown for .3 s.
const shock = { ...meleeStrike(2, 2.5, 2.5, .1, 2, 34), status: { kind: "static", slow: 1, seconds: .3 } };
const tripod = { ...noGear, appearance: "psionicTripod", health: 300, armor: { default: 20 },
  patrol: 2, chase: 2.5, shield: { health: 100, regen: 666, regenDelay: 4 },
  rangeAttack: { kind: "melee", minRange: 0, range: 0, melee: shock } };

// Strider: https://helldivers.wiki.gg/wiki/Helldivers_1:Strider
// Same shock. Shield 100: Detailed Statistics on both wikis and the fandom unit page; only the
// wiki.gg unit page lists 200.
const strider = { ...tripod, appearance: "psionicStrider", health: 350, armor: { default: 40 },
  shield: { health: 100, regen: 666, regenDelay: 4 } };

// Apprentice: https://helldivers.wiki.gg/wiki/Helldivers_1:Apprentice
// Melee 22 (delay .1 s, duration .84 s, 1 m, radius 1.5 m at 1.5 m), armour piercing. Its stun
// orb (3-6 m, every 10 s, 90% slow for 1 s) is a second ranged attack: a profile takes one
// attack, so it is not modeled; nor is its dash.
const apprentice = { ...noGear, appearance: "psionicApprentice", health: 300, armor: { default: 15 },
  patrol: 3.5, chase: 3.5,
  rangeAttack: { kind: "melee", minRange: 0, range: 0, melee: { ...meleeStrike(1, 1.5, 1.5, .1, .84, 22), armorPiercing: true } } };

// Outcast: https://helldivers.wiki.gg/wiki/Helldivers_1:Outcast
// Melee 25 (delay .1 s, duration .8 s, 1 m, radius 1.5 m at 1.5 m), armour piercing. Dash not modeled.
// "Always cloaked": hidden except while it winds up and strikes (when the shimmer shows is
// not on the wiki; no HD1 source).
const outcast = { ...noGear, appearance: "psionicOutcast", health: 350, armor: { default: 30 },
  patrol: 6, chase: 6, abilities: [{ kind: "cloak", reveal: "attack" }],
  rangeAttack: { kind: "melee", minRange: 0, range: 0, melee: { ...meleeStrike(1, 1.5, 1.5, .1, .8, 25), armorPiercing: true } } };

// Obelisk: https://helldivers.wiki.gg/wiki/Helldivers_1:Obelisk
// Armor 45 open (8000 closed) and a 1200 shield with 15 armor. It teleports 20 m away when a
// player comes within 8 m (cooldown 2 s, .2 s after a failed try). Its wall attack (6-40 m, 4 s
// cooldown) is not modeled, so it has no attack.
const obelisk = { ...noGear, appearance: "psionicObelisk", health: 450, armor: { default: 45 },
  patrol: 4, chase: 4, shield: { health: 1200, regen: 1200, regenDelay: 4 },
  abilities: [{ kind: "blink", when: "near", near: 8, minRange: 20, range: 20, cooldown: 2, failCooldown: .2 }] };

// Illusionist: https://helldivers.wiki.gg/wiki/Helldivers_1:Illusionist
// Orb bomb: 4-15 m, cooldown 2.5 s, explodes after 6 s, 40 over 3 m (40 inside 1 m); the orbs'
// homing is not modeled. Teleports after damage (evade). Its 3 s confusion has no attack row.
const illusionist = { ...noGear, appearance: "psionicIllusionist", health: 1500, armor: { default: 40 },
  patrol: 4, chase: 4, shield: { health: 450, regen: 666, regenDelay: 1.5 },
  rangeAttack: { kind: "throw", minRange: 4, range: 15, shotInterval: 2.5, cooldown: 2.5, spread: 0,
    fuse: 6, backOff: true,
    blast: { radius: 3, damage: 40, innerRadius: 1, innerDamage: 40, falloff: false } },
  abilities: [evade] };

// Council Member: https://helldivers.wiki.gg/wiki/Helldivers_1:Council_Member
// Orb bomb: 4-15 m, cooldown 1.5 s, explodes after 8 s, 90 over 2 m (210 inside 1 m). Confusion
// Pulse: 10 m, cast 2 s, every 20 s, 8 s of confusion (the Tactics text's 1 s tell conflicts:
// the table's cast time is used). Teleports after damage (evade).
const councilMember = { ...illusionist, appearance: "psionicCouncilMember", health: 2500,
  patrol: 3, chase: 3, shield: { health: 666, regen: 666, regenDelay: 1.5 },
  abilities: [{ kind: "pulse", range: 10, windup: 2, cooldown: 20, radius: 10, status: confusion(8) }, evade],
  rangeAttack: { ...illusionist.rangeAttack, shotInterval: 1.5, cooldown: 1.5, fuse: 8,
    blast: { radius: 2, damage: 90, innerRadius: 1, innerDamage: 210, falloff: false } } };

// Great Eye (boss): https://helldivers.wiki.gg/wiki/Helldivers_1:Great_Eye
// Health 250000, armor 45-250, move 2. Laser (3500, 50 m, 3 s), stun orbs and bomb waves are not
// modeled, so it has no attack. Not used in patrols or reinforcements.
const greatEye = { ...noGear, appearance: "psionicGreatEye", health: 250000, armor: { default: 45 },
  patrol: 2, chase: 2 };

const member = (role, profile) => ({ role, profile });
const roles = { observer, watcher, obsidianObserver, hunter, hunterShielded, tripod, strider, apprentice,
  outcast, obelisk, illusionist, councilMember, greatEye };

export const FIELD_FACTION_PSIONIC = {
  id: "psionic",
  roles,
  // The units the field's sites use for their guards (picked at integration, not from the wiki:
  // the light melee unit, the first reinforcement unit, the ranged Hunter on the tower, the
  // Council Member as the depot's leader).
  siteRoles: { scav: "apprentice", guard: "tripod", marksman: "hunter", foreman: "councilMember" },
  // Patrols are one unit each, each patrolling alone: a scout (Observer 1-7, Watcher 8-12,
  // Obsidian Observer 13-15) and a Hunter (2-15; shielded from 13). The scout raises the alarm.
  // Difficulties: each page's "Difficulty appearing". The field takes the ones at its difficulty.
  patrols: {
    variants: {
      observer: { minDifficulty: 1, maxDifficulty: 7, members: [member("observer", observer)] },
      watcher: { minDifficulty: 8, maxDifficulty: 12, members: [member("watcher", watcher)] },
      obsidianObserver: { minDifficulty: 13, maxDifficulty: 15, members: [member("obsidianObserver", obsidianObserver)] },
      hunter: { minDifficulty: 2, maxDifficulty: 15, members: [member("hunter", hunter)] },
      hunterShielded: { minDifficulty: 13, maxDifficulty: 15, members: [member("hunterShielded", hunterShielded)] },
    },
  },
  // The third-person game's patrols, Helldivers 2's (user 2026-12-18): 3-6
  // infantry with one observer (who calls the drop), now and then one medium
  // (the illusionist); none alone. Levels on Helldivers 2's 1-10 (`scale`,
  // field-combat.js); units and levels: first values.
  patrolsHd2: {
    scale: 10,
    variants: {
      voteless: { size: [3, 6], members: [member("observer", observer), ...Array.from({ length: 5 }, () => member("apprentice", apprentice))] },
      hunters: { minDifficulty: 3, size: [3, 6], members: [member("observer", observer),
        ...[0, 1, 2, 3, 4].map(i => i % 2 ? member("hunter", hunter) : member("apprentice", apprentice))] },
      illusionist: { minDifficulty: 4, size: [4, 7], members: [member("illusionist", illusionist), member("observer", observer),
        ...[0, 1, 2, 3, 4].map(i => i % 2 ? member("hunter", hunter) : member("apprentice", apprentice))] },
    },
  },
  // Alarm spawns by "Difficulty appearing" (Tripod 1-7, Strider 7-15, Apprentice 4-12, Outcast
  // 5-15, Illusionist 5-12); no group size on the wiki: one each. Obelisk is left out until its
  // wall exists. Reinforcements arrive by teleport, not a drop from above.
  reinforcement: { delay: 1, height: 0, descent: 0,
    pool: [
      { ...member("tripod", tripod), minDifficulty: 1, maxDifficulty: 7 },
      { ...member("strider", strider), minDifficulty: 7, maxDifficulty: 15 },
      { ...member("apprentice", apprentice), minDifficulty: 4, maxDifficulty: 12 },
      { ...member("outcast", outcast), minDifficulty: 5, maxDifficulty: 15 },
      { ...member("illusionist", illusionist), minDifficulty: 5, maxDifficulty: 12 },
    ] },
};
