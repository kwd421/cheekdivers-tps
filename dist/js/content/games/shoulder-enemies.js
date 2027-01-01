import { mergeRows } from "./rule-changes.js";
import { SHOULDER_BALANCE } from "./shoulder-balance.js";
import { R41_CHASSIS } from "../actors/grey-machine.js";

// The third-person game's enemies (content/games/shoulder.js enemyChanges and
// patrolChanges, laid over the faction's shared rows by rule-changes.js; the
// top-down game keeps the Helldivers 1 rows as they are).
//
// They fight as Helldivers 2's units do (user 2026-12-12, 12-13: low accuracy,
// short bursts and single shots with long rests, a tank that takes its time,
// ranges for a third-person fight): pressure builds slowly and can be undone,
// and one hit rarely fells. Sources and the reasoning by unit: research
// 2026-12-12-hd2-units.md (REEDLINE-작업파일/research) section 6. "First value":
// Helldivers 2 gives no number there; tune it by play.

// A hit staggers (rules/combat/hit-stagger.js, shoulder-balance.js staggerAt),
// breaking off the burst; the shooters no longer fire wider after a hit
// (that was this game's first stand-in for it).
// How far each starts to fire from, how far its rounds fly on, and how near it
// comes between attacks: all first values (Helldivers 2 gives none), inside
// the 40 m it sees. It fires only at what it sees itself, so that breaking
// the line stops the fire; until then it walks on.
const from = (minRange, range, reach, standoff) => ({ minRange, range, reach, sight: true,
  ...(standoff && { moveDuringCooldown: true, standoff }) });
// The call for help takes 2 s in plain sight (first value): time to stop it.
// It starts only on a seen player within 15 m (range; trial, user 2026-12-17),
// though its sight reaches 40.
const call = { kind: "signal", initialDelay: 0, windup: 2, windupCue: "weapon:cockFlare", radius: 30, reinforcement: true, range: 15 };

// A blow is seen .4 s before it lands (first value; the shared rows' .1 to .2
// cannot be answered), its swing that much longer.
const blow = (duration, more) => ({ melee: { delay: .4, duration, ...more } });
// What felled at one touch leaves her standing, barely (Charger: 90).
const heavy = 90;
// A charge turns only this fast (degrees a second, first values), so a step
// aside lets it run past; then it stands a second longer than after a hit
// (Charger).
const charge = speed => ({ kind: "lunge", minRange: 6, range: 30, speed, time: 6, steer: true, turn: 20, overshoot: 4, cooldown: 5,
  recovery: 1.3, stagger: 2.3, strike: { reach: 1.8, radius: 1.5, centerDistance: 1.8, damage: 80, knockdown: .1 } });
const stomp = (damage, cooldown) => ({ kind: "pulse", range: 3, windup: .8, recovery: 1, cooldown, radius: 1.8,
  damage, knockdown: .1, sight: false });
const leap = (minRange, range, stopAt) => ({ kind: "lunge", minRange, range, speed: 12, cooldown: 3, stopAt });
// Unseen until 20 m off (Stalker).
const camouflage = regen => ({ kind: "cloak", reveal: "attack", regen, near: 20 });

// A squad's light ordnance bursts at the hit. Keep the big cloud, the
// long ground mark for grenades, heavy bombs and wrecks.
const impact = { look: "impact", muffin: false };
const units = {
  // ---- machine
  // 5 rounds at 450 a minute, 3.2 s between (Trooper): here 1 s of it aiming.
  trooper: { appearance: "taida", weaponLook: "kiteOriginal", rangeAttack: { ...from(4, 35, 45, 10), duration: undefined, rounds: 5, windup: 1, cooldown: 2.2 } },
  // Its grenade every 8 s, seen coming (Trooper's: one in 25 s, 5 s of fuse).
  // Inside the launchers' minimum range, close for the existing melee attack.
  signaller: { appearance: "taidaCaller", weaponLook: "helios", abilities: [call],
    rangeAttack: { minRange: 8, range: 15, windup: .45, sight: true, cooldown: 8, backOff: false, blast: { ...impact, damage: 40, innerDamage: 70 } } },
  // Allet's launcher fires a single impact grenade through the regular muzzle.
  // Up close the shield shoves her target back without knocking them down.
  shieldbearer: { appearance: "allet", weaponLook: "shieldLauncher", abilities: undefined,
    // Allow an already raised launcher another half metre. Four metres
    // still clears the 2.5 m blast and the shield's forward reach.
    rangeAttack: { ...from(4.5, 24, 32, 12), holdMin: 4, lockAim: true, kind: "burst", windupCue: "enemy:launcher", rounds: 1, windup: 1, cooldown: 7, fuse: undefined, backOff: false,
      melee: { windupCue: "enemy:bash", reach: 1.25, centerDistance: .85, radius: .75, damage: 20, knock: 1.5 },
      blast: { ...impact, damage: 40, innerDamage: 70 } } },
  // 3.4 s from rocket to rocket, the weapon raised first (Rocket Raider).
  cannoneer: { appearance: "layze", weaponLook: "shortLauncher",
    rangeAttack: { ...from(6, 32, 45, 12), windup: 1, windupCue: "enemy:launcher", cooldown: 2.4, spread: 3, blast: impact, ...blow(1.7) } },
  // Four rockets, then 5 s (Rocket Devastator).
  overseer: { appearance: "layze", weaponLook: "kiteNova", rangeAttack: { ...from(6, 35, 45, 12), rounds: 4, windup: 1, windupCue: "enemy:launcher", cooldown: 5, blast: impact, melee: { damage: heavy } } },
  // 20 rounds at 500 a minute, 8 s between (Hulk Bruiser); the damage as its
  // heavy round is to a trooper's light one there (60 : 35). Its arm follows
  // slowly (first value), so a step across its line is worth something.
  bulwark: { turnRate: 1.2, rangeAttack: { ...from(4, 32, 45, 8), duration: undefined, rounds: 20, shotInterval: 60 / 500, windup: 1, cooldown: 7, damage: 34,
    aimTurn: { rate: 40, within: 8 }, melee: { damage: heavy } } },
  // The barrel glows red for 2 s, heating, then one shell, about 6 s between
  // (Annihilator Tank; content/combat/barrel-glows.js), the glow only once the
  // barrel has come round: the turret turns apart from the hull, 20 degrees a
  // second (a sprint at 16 m is faster; first value), and goes on following
  // at that through the glow, its line fixed at no moment before the shot.
  // The shell hurts by its blast alone: a hit leaves her a tenth of her
  // health, a miss close by less than half (first values; "almost taken
  // down", user 2026-12-12). The hull turns before it drives. Its crew sees
  // to the sides of the barrel, and all around at close range. A glow once begun ends in the
  // shell (`commit`, rules/combat/enemy-range-attack.js), though she runs out
  // of its 35 m or behind cover meanwhile: before, each step over that edge
  // put the heat out and the next step in lit it again.
  // Its engine is heard as it comes (content/audio/actor-hums.js `engine`).
  carrier: { fov: 200, turnRate: .8, hum: "engine", alarmVoice: false, abilities: undefined,
    // R41 hull and side skirts (grey-machine.js), excluding the moving gun.
    appearance: "r41", chassis: R41_CHASSIS,
    // A shell-sized burst over the hull, then four seconds of burnt armour.
    // Shoves nearby cars (N·s) without a second damage pass or fuse.
    wreck: { blast: { radius: 4.5, weight: 2, impulse: 12000, look: "wreck", cookoff: .46, muffin: false }, hold: 4, tint: .09 },
    // The barrel clears the nose with nine degrees of depression.
    // Its final bearing and elevation are the shell's actual axis.
    rangeAttack: { ...from(6, 35, 60, 14), windup: 2, cooldown: 6, spread: 0, damage: 0, blast: { damage: 60, innerRadius: 1, innerDamage: heavy },
    // Inside the gun's 6 m minimum it keeps tracking. Remove the shared crush attack.
    aimTurn: { rate: 20, within: 3, elevation: [-9, 24] }, glow: "heat", windupCue: "weapon:breech", commit: true, melee: undefined } },
  // Double patrol speed on recognition. Commit on the first warning like
  // the flying scout. Spend the strike's lead in the jump so contact is
  // the hit, with time to run past and land when the target steps aside.
  hound: { appearance: "groundDrone", patrol: 4, combatSpeed: 8, sprintSeconds: 4.8, chase: 1.6, vision: 19, combatVision: 22,
    alarmVoice: false,
    wreck: { blast: { radius: 1.3, look: "impact", sound: false, muffin: false, fragments: 3 }, hold: 2.55, tint: .31, smokeScale: .32 },
    rangeAttack: { range: 12, sight: true, windup: .4, windupTell: "rush", windupCue: "enemy:lunge", lockAim: true, dashSpeed: 10, dashTime: 1.55, turn: 0, overshoot: 3, stagger: 1.25,
      jump: { height: .64, settle: .24 },
      cooldown: 3.5, strike: { delay: .4, duration: 1.3, reach: 1 }, ...blow(1.3, { reach: 1.1 }) } },
  sawer: { rangeAttack: blow(.86) },
  clawer: { rangeAttack: blow(.97) },
  // ---- swarm
  scout: { abilities: [call], rangeAttack: blow(1.3) },
  vanguard: { abilities: [call, leap(10, 16, .9)], rangeAttack: blow(1.3) },
  stalker: { abilities: [camouflage(18), leap(7, 16, 3)], rangeAttack: blow(1.25) },
  shadow: { abilities: [call, camouflage(20), leap(7, 16, 3)], rangeAttack: blow(1.25) },
  impaler: { rangeAttack: { melee: { damage: heavy } } },
  tank: { abilities: [stomp(0, 5), charge(6)], rangeAttack: { melee: { damage: heavy } } },
  behemoth: { abilities: [stomp(60, 5), charge(8)], rangeAttack: { melee: { damage: heavy } } },
  // ---- psionic
  observer: { abilities: [{ kind: "cloak", reveal: "combat" }, call] },
  // One slow shot that hurts instead of felling, its line fixed for the last
  // half second so that a step aside is enough (Overseer; first values).
  hunter: { rangeAttack: { ...from(15, 35, 50), settle: .5, cooldown: 2, damage: 80 } },
  // Its orbs reach farther and so come half as often; none fells (first values).
  illusionist: { rangeAttack: { range: 20, windup: .55, sight: true, shotInterval: 5, cooldown: 5 } },
  councilMember: { rangeAttack: { range: 20, windup: .55, sight: true, shotInterval: 3, cooldown: 3, blast: { damage: 50, innerDamage: 70 } } },
  tripod: { rangeAttack: blow(2.3) },
  apprentice: { rangeAttack: blow(1.14) },
  // Unseen until 8 m off, and slower than she sprints (first values).
  outcast: { chase: 5, abilities: [{ kind: "cloak", reveal: "attack", near: 8 }], rangeAttack: blow(1.1) },
};
units.watcher = units.observer;
units.hunterShielded = units.hunter;
units.strider = units.tripod;
units.shredder = units.sawer;

// Use each step, motor and horn's own noise radius. Hearing the source gives
// a squad a place to investigate. Seeing a player still needs a clear line.
const hearing = { gunshot: 25, allyHit: true, casualty: true, machinery: true,
  footstep: true, roll: true, vehicle: true, horn: true };

export const SHOULDER_ENEMIES = Object.freeze({
  // A quiet approach leaves more room than the sight of an alerted squad.
  onScreenOnly: false,
  // A player in sight and attack range takes priority over unattended equipment.
  targetEquipment: true,
  // A shot is heard 25 m off (first value: Helldivers 2's silenced guns 13 m).
  profile: Object.freeze({ vision: 28, combatVision: 40, hearing }),
  // Every unit (the air drones' row takes the trace away). Heights count:
  // sight is a cone and a line in space (shared: none past 4 m above or below
  // the eyes, from the flat maps), and a stomp reaches 2 m up and down.
  // Pursue the last sighting or the point reported when a squad member
  // was hit. A guard may leave its beat for that, then searches and returns.
  // No second health pool (Helldivers 1's Constitution: a fallen heavy burning
  // down to a blast, a bug fighting on past its health; rules/ai/enemy-constitution.js)
  // and no blast as it falls: Helldivers 2 has neither (user 2026-12-18).
  // A body turns to its way before it steps off (turnFirst; rules/ai/enemy.js):
  // a third-person picture shows the one that walked on backwards round a
  // corner (user 2026-12-18). A soldier walks facing where it goes, or
  // faces the target it sees and steps aside or back as far as its walk
  // shows (facesWay; rules/ai/enemy/facing.js): one that came on after her
  // faced the point it had last seen her at, backwards (user 2026-12-19,
  // Helldivers 2). The air drones keep only the turn (shoulder-balance.js).
  // A squad clipped onto its site's edge arrives beside a mate on its point
  // (crowdArrival; rules/ai/route-follower.js): it side-stepped there.
  // Ground crews also look behind them within 10 m (user, 2026-12-27).
  everyUnit: Object.freeze({ sight3d: true, nearVision: 10, trace: Object.freeze({ lastKnown: true }), turnFirst: true, facesWay: true,
    thirdPerson: true, crowdArrival: true, seesCasualties: true,
    constitution: undefined, fallBlast: undefined }),
  // Squads fight as one (user 2026-12-17, 12-18): a patrol sent in, a drop,
  // a site's guards (route.group). No leader is needed: what one sees, the
  // rest know (leader false; rules/ai/group-share.js), and a member hit or
  // felled tells the whole squad where the attack came from, whatever they
  // see or hear (hurt; rules/ai/damage-notice.js): they turn to it and fight.
  // Guards and incoming patrols share one alarm. A dropped load cannot call.
  squads: Object.freeze({ leader: false, hurt: true, placedSignals: true }),
  // The long view shows patrols well beyond the local simulation radius.
  awakeRange: 90, awakeOnScreen: true,
  // Behaviour here, toughness and fire numbers in shoulder-balance.js.
  units: Object.freeze(Object.fromEntries([...new Set([...Object.keys(units), ...Object.keys(SHOULDER_BALANCE)])]
    // A row's `undefined` (a key taken away) kept where there is no behaviour to merge it over.
    .map(id => [id, units[id] ? mergeRows(units[id], SHOULDER_BALANCE[id] ?? {}) : Object.freeze({ ...SHOULDER_BALANCE[id] })]))),
});

// One travelling squad at a time per approach. The field is only 540 m
// across. These time windows and occupancy limits are ours, not the raw
// 165 timer units of an Automaton D5 channel. See field-patrol-density.md.
const SPAWN_DISTANCES = [120, 130, 140, 150, 105, 90];
const PASS = { passBy: true, releaseDistance: 85, retireDistance: 160, minRange: 80, pressure: 8, spread: 34 };
const AIR_LOOKS = { interval: 15, chance: .15, postChance: .3, guaranteedAfter: 90 };
export const SHOULDER_PATROLS = Object.freeze({
  activeLimit:40, onGround: true, spawnDistances: SPAWN_DISTANCES, heavies: { limit: 2, radius: 50 },
  normal: { ...PASS, first: [6, 22], wait: [38, 95], retry: 5, players: [1, 1.25, 1.45, 1.6] },
  hearing,
  // A call brings two dropships' loads, each the drop the field draws (user
  // 2026-12-17: two squads), and nothing more: no hunting patrol from off
  // screen with it (Helldivers 1's chain alarm). After a call none comes for
  // 60 s, whoever calls (user 2026-12-17, a trial).
  // Flights share one alarm and reserve. The second unloads along the
  // flank, not on top of the first. Zero-height arrivals keep their own rule.
  reinforcement: { delay: 5, ships: 2, formation: { interval: 1.25, separation: 13, clearance: 2.8 } },
  alarm: { wait: 60, hunt: false },
  // The shuttle's call is a great alarm (user 2026-12-18, Helldivers 2): from
  // the call until it lands, a drop (both ships) every 30 s, 30 m from the
  // exit, whatever the alarm's wait (rules/ai/patrol-alarm.js
  // extractionDrop), in place of Helldivers 1's two patrol lanes. First values.
  extractionDrops: { every: 30, distance: 30 },
  // The independent drone patrol (mixed on the machine front) starts as far out as the
  // patrols, beyond the 40 m their sight reaches: first heard
  // (view/audio/actor-hums.js), then seen. Keep the air traffic sparse.
  oppositeCrossings: { ...AIR_LOOKS, onGround: true, spawnDistances: SPAWN_DISTANCES,
    normal: { ...PASS, spread: 56 } },
});
