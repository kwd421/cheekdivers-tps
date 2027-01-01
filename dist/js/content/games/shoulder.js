import { FIELD_GRENADE, FIELD_WEAPON_RULES } from "../combat/field-weapons.js";
import { RENEWA_FIT } from "./body-fits.js";
import { FIELD_RADAR } from "../maps/mapgen/field-climate.js";
import { FIELD_JOBS } from "../campaign/field-jobs.js";
import { SHOULDER_ENEMIES, SHOULDER_PATROLS } from "./shoulder-enemies.js";
import { APOSTLE_DIVE } from "../combat/support-pod.js";
import { TPS_RECOIL } from "../combat/tps-recoil.js";
import { TPS_CAMERA } from "../camera/tps.js";
import { withBulletSpeeds } from "../combat/tps-bullets.js";
import { TPS_GRENADE, withGunRows } from "../combat/tps-weapons.js";
import { WEAPONS, weaponFamily } from "../weapons.js";

// Lying in a dive (rules/simulation/roll.js, hit-pose.js proneBody, the
// view's pivot dodge-roll-view.js): the body leans `lean` rad forward about
// the hips and sinks `sink` m (her lowest point near the ground; the view
// grounds the skin itself). She can shoot lying (user 2026-12-18, `fire`):
// once down her gun comes up over `ready` s, its mount `gun` [up, ahead] m
// from her feet, level; she turns to the aim at `turn` (1/s) and, aiming,
// stays down (`hold`) till she lets go (first values).
const PRONE = Object.freeze({ lean: 1.45, sink: .53, gun: Object.freeze([.25, .15, 0]), ready: .1, fire: true, hold: true, turn: 6 });
const CAMERA_EYE = TPS_CAMERA.pivot + TPS_CAMERA.shoulderUp + TPS_CAMERA.armLength;
// Offer and reserve the same vehicles. Keep existing ready-room indices.
const VEHICLE_CALLS = ["truckDrop", "grandeurDrop"];
// Space's moves (rules.dodge). dive: Helldivers 2's (user 2026-12-18;
// rules/simulation/roll.js `dive`, view/actors/dodge-roll-view.js): thrown 3 m
// forward in .45 s, down on her front (a smaller target: the drawn body's
// `prone` shapes, content/combat/drawn-body.js), up again over .7 s, 1.5 s in
// all; lying she can shoot (PRONE). No moment of invulnerability, no stamina
// (first values). roll: the top-down games' roll (no row: ROLL_RULES).
export const DODGES = Object.freeze({
  dive: Object.freeze({ duration: 1.5, distance: 3, dive: Object.freeze({ flight: .45, getUp: .7, ...PRONE }), stamina: 0,
    cooldown: .2, invulnerableFrom: Infinity, invulnerableTo: -Infinity, justTo: 0, justRefund: 0 }),
});
// The roll again for now (user 2026-12-19: the dive got up on its own and
// looked wrong); "dive" brings the dive back.
const SPACE = "roll";

// The third-person game (Helldivers 2's seat; user 2026-12-11: the top-down
// games do not become third person by turning the camera, distances differ):
// the field game's sortie, kit and enemies seen from the shoulder, with its
// own gun numbers. What differs from the field game is all here.
export const SHOULDER_GAME = {
  home: "title", player: "uros",
  id: "shoulder", name: "협동슈터 3인칭", map: "shoulder-random",
  // Individual videos can play from zero without seeking through the OST.
  battleMusic: { range: 50, tracks: [
    ["Trick Or Treat", "HNeR44LeCzs"], ["We're In Trouble", "kN2fpUiKqU0"], ["Gold Thief Attack", "QrftIio3xkY"],
    ["Monatium", "HVbsQPo-rRk"], ["City Night", "8Y-wY2kZmZ0"],
  ] },
  // No P-6 revolver: the Colt Cobra is its revolver (balance v1, user 2026-12-18).
  kit: {
    deck: "빵주", jobs: FIELD_JOBS,
    primaries: ["carbine", "smg", "shotgun", "marksman", "theExit", "polanMusket"],
    sidearms: ["pistol", "tt33", "coltCobra"],
    grenades: ["grenade", "fire-grenade"], grenadeCount: 2,
    items: { marshmallowBite: 2 }, callSlots: 4,
    missionCalls: ["reinforce", "resupply"],
    callNames: { sionSnipe: "시온 저격", sionFleet: "시온 함대" },
    factions: [{ id: "machine", name: "기계" }, { id: "swarm", name: "벌레" }, { id: "psionic", name: "초능력" }],
    players: [{ id: "uros", name: "우로스" }, { id: "butter", name: "버터" },
      { id: "renewa", name: "흑뉴아", bodyFit: RENEWA_FIT }],
    // Loose guns round the fallen player, in metres from her feet.
    dropSlots: { primary: [-.7, -.35], sidearm: [.7, -.35], support: [0, .7] },
    calls: ["cannaCannon", "sandbag", "carrotMortar", "sionSnipe", "sionFleet", "eagleStrafe", "eagleAirstrike", "eagleRockets", ...VEHICLE_CALLS, "orbital118", "candyPitcher", "bigwoodDrop"] },
  rules: Object.freeze({
    wrappers: true, startHealth: 100, maxHealth: 100, enemyArmor: false,
    fixedHour: 12.5, bleedingEnabled: false, lootEnabled: false,
    fallenBags: false, hearingCues: false, warningStars: ["alarm"], fallMarks: false,
    loadout: { slots: ["primary", "sidearm", "support", "mission"], care: "marshmallowBite" },
    minimap: FIELD_RADAR,
    // The camera behind the shoulder (view/game/tps-camera.js; docs/tps-camera.md).
    // Its picture is the sight (wholeView): no view fan or mask and no sight
    // test that switches enemies on and off. They are always drawn (but for
    // unopened rooms and cloaked ones); a wall
    // hides what it covers by depth, and what is drawn over an enemy without
    // depth by lines from the camera (view/ai/actor-marks.js; user 2026-12-12).
    // Not the field game's fullSight: that also widens the near circle.
    thirdPerson: true, fullSight: false, wholeView: true,
    // Keep new arrivals out of one another's line of fire.
    partySpacing: 2.6,
    reinforceDelay: 3, // seconds to see the fall before spectating or diving back in
    // Sion's calls are seen in the world (user 2026-12-12): the snipe a laser
    // and a round from the sky, no scope on the screen (view/combat/
    // sky-shot.js); the fleet its shadows alone, running in (fleet-run.js).
    callsInWorld: true,
    supportCalls: ["resupply", "cannaCannon", "sandbag", "carrotMortar", "reinforce", ...VEHICLE_CALLS, "candyPitcher", "bigwoodDrop"],
    // Its calls over CALLS' rows (rules-of.js). Sion's snipe = Helldivers 2's
    // Orbital Railcannon Strike (user 2026-12-18; only here, the top-down
    // games keep theirs), its wiki page at patch 01.008.001
    // (https://helldivers.wiki.gg/wiki/Orbital_Railcannon_Strike): it locks
    // onto the largest enemy within its 30 m search range of the beacon
    // (target; rules/combat/call-targets.js) and its round hits that one:
    // 10000 with anti-tank penetration (hit: armorPiercing, the HD1 armour
    // rule's -15 here), so every unit falls to it but the colossus, the hive
    // lord and the great eye (as there: Factory Strider, Hive Lord) and a
    // psionic one whose shield is up (it takes the hit whole:
    // rules/ai/enemy-shield.js). Its blast round the hit (2.5 m there, 1000
    // at AP6, a helldiver's health and more) hurts everyone else there, her
    // too: here 100 (a trooper, or her, at full health). Cooldown 180 s
    // (theirs since 1.004.100; first value).
    callChanges: Object.freeze({
      resupply: { restock: { grenade: { max: 4, add: 2 } } },
      // Allow a pursuing squad room to advance during the fall and walk-out.
      reinforce: { castSeconds: APOSTLE_DIVE.descentSeconds, lifetime: 4, reinforce: APOSTLE_DIVE,
        impact: { heave: true, sound: "diveImpact", soundLevel: 1.53 } },
      sionSnipe: { target: { pick: "largest", search: 30 }, hit: { damage: 10000, armorPiercing: true, tier: 6 },
        splash: { radius: 2.5 }, cooldown: 180 },
    }),
    // How often other actors are posed by distance (content/actors/pose-rate.js).
    poseRates: "shoulder",
    // The player's guns as shares of the shared gun table's numbers
    // (rules/combat/aim-rig.js gunView). That table is top-down's: it shows
    // 20-30 m and its guns are made for that (10 degrees wide, most gone past
    // 16-25 m); from the shoulder the eye reaches past 50 m and aims by a dot.
    // Helldivers 1 -> 2 made the same move: the same guns from 4-15 degrees
    // and 13-30 m to under a degree and no end (docs/tps-camera.md). First
    // values, to be tuned by play. scatter: the random cone; fan: a shotgun's
    // pellet fan; range: how far a bullet flies (and where its far damage begins).
    gunView: Object.freeze({ scatter: 0.25, fan: 0.5, range: 2.5 }),
    // Her guns by its own table (content/combat/tps-weapons.js, balance v1),
    // their rounds at a third-person shooter's speeds, not the top-down
    // table's (content/combat/tps-bullets.js; enemies: shoulder-balance.js).
    weaponRules: withBulletSpeeds(withGunRows(FIELD_WEAPON_RULES), weaponFamily, kind => WEAPONS[kind].rules.projectileSpeed),
    grenadeRules: Object.freeze({ ...FIELD_GRENADE, ...TPS_GRENADE }),
    // Armour as Helldivers 2's (user 2026-12-18; rules/simulation/armor.js
    // "tier"): tiers 1-6, a round's penetration `tier` over the armour's lands whole, at it
    // 60%, under it bounces and shows only its impact (as on a wall, no word).
    // She has none (tier 1); a hit that names no tier (an enemy's round, a
    // blow) pierces 2. The top-down game keeps Helldivers 1's subtraction.
    armorRules: Object.freeze({ model: "tier", player: Object.freeze({ default: 1 }), tier: 2, equal: .6, bounce: "impact" }),
    // A hit at or over a unit's staggerAt staggers it .4 s, breaking off its
    // attack (rules/combat/hit-stagger.js; user 2026-12-18), and pushes it
    // back a step: .25 m at the threshold, to twice that, over its mass
    // (shoulder-balance.js), in .15 s. Every landed hit sways the body the
    // way the round went. Peak at ~68 ms, inside the flash and before
    // the next rifle round. A second hit can read as a separate impact.
    // Smaller hits still twitch without interrupting the unit's attack.
    hitStagger: Object.freeze({ seconds: .4,
      // Speed (m/s), seconds travelling and down, fitted to the visible fall.
      // The heaviest walking troops weigh 3, tracked armour starts at 5.
      // A pressure-only fringe one third as wide as the damage radius (user, 2026-12-28).
      blast: Object.freeze({ shockwaveExtra: 1 / 3, speed: 10, push: .95, down: .25, maxMass: 3, groundLift: 1.85 }),
      step: Object.freeze({ distance: .25, seconds: .15, most: 2 }),
      sway: Object.freeze({ frequency: 4.5, headFrequency: 6.6, damping: .53, kick: .4, twitch: .88, most: .57, reference: 50,
        parts: Object.freeze({ body: Object.freeze({ body: 1, head: -.43 }), head: Object.freeze({ body: .48, head: .91 }) }) }) }),
    // The kick in angles, by gun family: the gun climbs first and the camera
    // eases after it (rules/combat/angle-recoil.js), instead of the top-down
    // cursor's kick in screen pixels; and the crosshair does not twist on a
    // shot (aimRoll). User 2026-12-17: built the TPS way.
    angleRecoil: TPS_RECOIL, aimRoll: false,
    // While holding aim (ui/combat/aim-rig-draw.js drawTps), a dot and
    // four thin ticks round the cone the shots leave in, opening as they
    // bloom; a small ring where cover would take the shot first. No rounds or
    // distance by it (readouts; the panel bottom left keeps the rounds). A hit
    // shows one X (white hit, gold weak point, red kill), without floating text.
    crosshair: Object.freeze({ look: "tps", aimOnly: true, readouts: false, killMark: true }),
    hitText: false,
    // Bullets, both sides', as an ordinary third-person shooter judges them
    // (rules/combat/ballistics.js; user 2026-12-12): by their own path, hit
    // as thick as drawn (m; top-down: hit 0.15, drawn 0.045 and 2.4 long).
    // aimHeight: enemies aim at the middle of the drawn trunk (combat/drawn-body.js).
    // eyes: how high over her feet she looks from, m, standing and crouched:
    // the camera's own height (camera/tps.js pivot + shoulderUp + armLength,
    // crouchDrop less while she crouches). This lets a handheld weapon
    // clear low cover. Terrain always uses the muzzle line (firing-line.js).
    // weakPointDamage: times the damage of the player's bullet that touches a
    // weak point (hit volumes' weakPoint), for every gun: 1, the weak point is
    // weak by its own armour tier and health (shoulder-balance.js partHealth).
    // The tip burns white over the candy's own halo and tapered trail.
    // Keep a full frame's travel visible, including the final contact.
    // maxLength 36: a frame is at most 0.04 s
    // (engine/core/sim-clock.js), so the carbine (900 m/s) joins at any frame
    // rate and the fastest gun (theExit, 1300 m/s) down to 36 fps.
    ballistics: Object.freeze({ exact: true, friendlyFire: true, candyCrack: true, hitRadius: 0.03, drawnRadius: 0.03, drawnLength: 1.6, aimHeight: 0.72,
      // The flash of a round skipping off armour (Monatium flag swatches).
      ricochet: Object.freeze([0xfefefe, 0xa7e363]),
      tracer: Object.freeze({ seconds: 1 / 60, maxLength: 36, pixels: 3.6, white: .07, head: .91, glow: 4.8, glowAlpha: .63, fade: .042, shells: true,
        profiles: { stripedCandy: { pixels: 4.7, pitch: 1 } } }),
      eyes: Object.freeze({ standing: CAMERA_EYE, crouched: CAMERA_EYE - TPS_CAMERA.crouchDrop }), weakPointDamage: 1 }),
    // Over the map's enemyRules (the faction's; rule-changes.js): its enemies
    // as Helldivers 2's units fight, unit by unit (shoulder-enemies.js).
    enemyChanges: SHOULDER_ENEMIES, patrolChanges: SHOULDER_PATROLS,
    // m/s2 the player's run speeds up and slows down by (rules/actors/
    // player-controller.js; the top-down games have none: full speed at
    // once). A sprint (5.5 m/s) is reached in 0.46 s and stopped in 0.3 s:
    // Helldivers 2's start and stop by the user's captures 2026-12-12
    // (about 0.4-0.5 s and 0.3 s, counted on 15 frames a second).
    pace: Object.freeze({ up: 12, down: 18 }),
    // Her legs and breath as Helldivers 2's (user 2026-12-18; rules/simulation/
    // player-stamina.js): no load tiers. Stamina 100 (its medium armour's);
    // the rest first values (no number found: research
    // 2026-12-18-hd2-movement-extraction.md): a sprint lasts 15 s, comes back
    // in 5 s standing after 1 s, runs again from 20.
    movement: Object.freeze({ walk: 3.25, sprintToggle: true, sprint: 5.5, crouch: 1.65,
      stamina: Object.freeze({ max: 100, drain: 100 / 15, regen: 20, regenMoving: 14, delay: 1, recover: 20 }) }),
    // What Space does (SPACE: DODGES' row; none: the shared roll, rules/simulation/roll.js ROLL_RULES).
    dodge: DODGES[SPACE],
    // 빵주 귀환 (각색). One aperture for the whole team. The existing 120 s
    // defense clock and patrol alarm still end together.
    extraction: Object.freeze({ size: 5.2, seconds: 120, stay: false, shared: true, portal: true }),
    // Her ears as a third-person shooter's (user 2026-12-18): every placed
    // sound in 3D around her head, turned as the camera looks
    // (engine/audio/listener.js), through an HRTF panner, so that before
    // and behind and above are heard apart, quieter with distance as
    // near / (near + rolloff x (d - near)): 10 m 0.5, 30 m 0.14, 60 m 0.07,
    // 100 m 0.04 (first values; 2026-12-18 rolloff 1 -> 1.5). The running
    // loops (an engine, rotors; view/audio/actor-hums.js) come in from where
    // the patrols do: heard from 160 m, rising straight to full at 50 m on
    // top of that, and each fades in over 3 s as it starts, so that a squad
    // or drone far off is barely heard and grows as it closes (user
    // 2026-12-18). The top-down games pan by the screen instead.
    listening: Object.freeze({ panning: "HRTF", distance: "inverse", near: 6, rolloff: 1.5,
      fadeIn: 3, loops: Object.freeze({ reach: 160, full: 50 }) }),
  }),
};
