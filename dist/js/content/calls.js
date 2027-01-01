import { PITCHER_ROUND } from "./combat/tps-weapons.js";
import { SANDBAG_WALL } from "./maps/geometry/props-rules.js";
import { REINFORCE_POD, SUPPORT_POD } from "./combat/support-pod.js";
import { TRUNNION, MORTAR_BORE } from "./combat/mortar.js";

// A falling pod penetrates heavy armour on contact. Its footprint stays
// small even when the body it lands on is much larger.
const POD_IMPACT = { radius: .5, damage: 2800, tier: 6, vertical: true, falloff: false, look: "dust", puffs: 10, sound: "bodySlam", soundLevel: .62 };

// A vehicle flies in under the heavy attacker along the throw. Each call
// has its own vehicle held at load and its own cooldown (no Eagle group).
// Both use the armed truck's flight, release and landing values (trial).
const VEHICLE_DROP = {
  cast: "flyover", kind: "support", mapOnly: true, callSeconds: 3, cooldown: 240,
  plane: { model: "eagleAttacker", length: 16, height: 10, speed: 45, over: 3.5, course: "along", away: 160,
    hover: { brake: 40, seconds: 1.2 },
    path: { low: 0, dive: 0, climb: .48, entry: 200, exit: 40, bend: 100, bank: 22 } },
  run: { pattern: "drop", hang: 4.5, hold: 0.4,
    blast: { radius: 2.5, damage: 500, falloff: false, tier: 4, look: "dust", slam: true, puffs: 10, sound: "bodyThud" } },
};

const SENTRY_BODY = { hp: 400, by: ["shot", "melee", "pattern", "blast"],
  wreck: { hold: 2, tint: .075, blast: { radius: 3, impulse: 5000, scorch: 1.3, look: "wreck", muffin: false } } };

// Support calls (user 2026-11-10): hold Ctrl, enter a call's arrow code, then
// throw its beacon like a grenade. Once the beacon lands it beams up for
// callSeconds (red: a strike that can hit the player too; blue: support),
// then the call casts and lands. cast "snipe" (its target: target's rule,
// its hit on it, its splash round it): her cut-in for cutInSeconds,
// the scope's approach, lockSeconds of lock-on, the shot at castSeconds;
// where calls happen in the world (rules callsInWorld) no scope: from the sky
// her aiming laser, then her round (sky), landing at castSeconds.
// cast "salvo" (the fleet, after the Fatima teaser PV 1:49-2:15; user
// 2026-11-10), on the PV's own tempo and sound: landed, the PV's sound
// plays (voice.landed, uncut: the sortie line to the last blast) as the
// ships' shadows warp in over the call time; the cast starts on the PV's
// "집행!": her cut-in from cutInAt to cutInSeconds, the fleet fires at fire, the screen
// whites out at each of flashes; within area of the beacon its impact
// points light up one by one (marks: count from start over seconds) and
// brighten until each erupts in the order they lit (blasts: from start
// over seconds, each struck by its laser warn before; blast as a
// grenade's, grenades.js, its look a beam weapon's: beam-blast-fx.js); the fleet warps in and out over the player.
export const CALLS = Object.freeze({
  sionSnipe: {
    name: "시온 저격",
    weapon: "theExit",
    cast: "snipe",
    code: ["up", "right", "down", "up"],
    kind: "strike",
    callSeconds: 1.5,
    castSeconds: 2,
    cutInSeconds: 1,
    lockSeconds: 0.1,
    // From the sky, height m up, leaning lean per metre away from the camera
    // and slant per metre to the side (so on screen it comes in aslant, not
    // along the beacon's upright pillar) (view/combat/sky-shot.js; user
    // 2026-12-12): her aiming laser comes onto the target from sweep m beside
    // it by settle s into the cast and stays on it with a zziing (cue
    // "<call>:aim"); then the weapon's shot, its round down the same line at
    // its bullet speed, landing at castSeconds.
    // Heard from at least 60 m above the player. Keep the distant
    // report audible between lock and impact without raising local guns.
    sky: { height: 60, lean: 0.3, slant: 0.45, sweep: 4, settle: 1, shotLevel: 4.6 },
    // The nearest enemy within 5 m of the beacon, 100 on everyone within
    // 1.5 m of it, no cooldown (the top-down games). The third-person game
    // makes it Helldivers 2's Orbital Railcannon Strike (content/games/
    // shoulder.js callChanges; user 2026-12-18).
    target: { pick: "nearest", search: 5 },
    splash: { radius: 1.5, damage: 100, falloff: false, overhead: true },
    cooldown: 0,
  },
  // Area and blast values: user 2026-11-10. Timings: the PV's (cast
  // time = PV - 13.85 s, 1:49 = 0; landing on PV 2.1 s, the sortie line).
  // Code, mark count: trial values.
  sionFleet: {
    name: "시온 함대포격",
    weapon: "theExit",
    cast: "salvo",
    code: ["down", "down", "left", "right", "up"],
    kind: "strike",
    voice: { landed: "sionFleet" },
    callSeconds: 11.75,
    // The PV's warp sound before "집행!" (onsets under 200 Hz, PV 1:57.94 and
    // 1:59.31-2:01.52), on the call time: the flagship's, then each escort's.
    warps: [6.84, 8.21, 8.85, 9.15, 9.4, 9.56, 9.8, 9.95, 10.16, 10.42],
    cutInAt: 0.55,
    cutInSeconds: 2.1, // +0.2 s past the PV frames (user 2026-11-13)
    fire: 2.15,
    flashes: [2.65, 6.15],
    area: 10,
    marks: { count: 40, start: 3.15, seconds: 2.5 },
    blasts: { start: 6.65, seconds: 3.1, warn: 0.15, blast: { radius: 2.5, damage: 30, falloff: false, look: "beam", sound: "laser" } },
    // Last, the flagship's: its beam stays through grow until the burst;
    // from the beacon its charge grows over the area (grow s),
    // hurting whoever is inside each tick, then bursts (user 2026-11-11);
    // its sound (flagship-charge.mp3) booms 2 s in, so grow stays 2.
    flagship: { at: 7.95, grow: 2, tick: 0.25, warn: 0.15,
      pulse: { damage: 5, falloff: false, overhead: true },
      blast: { radius: 10, damage: 100, falloff: false, look: "beam", pace: 0.55, sound: false } },
    warpOut: 1.2,
    cooldown: 0,
  },
  // Single orbital salvo. The fuse matches the landing audio.
  // Half-radius core like the airstrike. Beyond 30 m only pressure remains.
  orbital118: {
    label: "118KG 대푝탄", symbol: "푝", cast: "salvo", kind: "strike", mapOnly: true,
    code: ["up", "right", "down", "down", "down"], callSeconds: 1.5, cooldown: 180,
    orbital: { height: 90, model: "ceo", size: 2.5 },
    blasts: { start: 1.2, seconds: 2.1,
      blast: { radius: 30, innerRadius: 15, weight: 2, damage: 1800, edgeDamage: 800, falloff: "linear", tier: 6,
        pushSpeed: 12, impulse: 12000, cameraRange: 110, cameraPower: 2.25, muffin: true, sound: "muffinFull", soundLevel: 1.75 } },
  },
  // https://helldivers.wiki.gg/wiki/Helldivers_1:Resupply
  // https://helldivers.wiki.gg/wiki/Helldivers_1:Stratagem_Codes (Mk3)
  // HD1 publishes no pod-impact row. Use EAT-17 base power inside the pod footprint.
  // https://helldivers.wiki.gg/wiki/Helldivers_1:EAT-17
  resupply: {
    label: "탄약 보급", symbol: "탄", cast: "delivery", kind: "support", mapOnly: true,
    code: ["down", "down", "up", "right"], callSeconds: 5, castSeconds: SUPPORT_POD.dropSeconds, activationIncludesCast: true,
    cooldown: 180, lifetime: 210, packs: 2, restock: { grenade: { max: 2 }, marshmallowBite: { add: 2, max: 4 } },
    impact: POD_IMPACT,
  },
  // Canna's cannon = HD1 RL-112 Recoilless Rifle, a single-use support call
  // (user 2026-11-28: "그건 스트라타젬임"): code ↓←→→←, activation 3.0 s:
  // https://helldivers.wiki.gg/wiki/Helldivers_1:RL-112_Recoilless_Rifle — delivered
  // with a Support Kit of 6 reloads (the gun's field row maxReserve). The pod's
  // impact as the resupply's.
  cannaCannon: {
    label: "칸나의 대포", symbol: "칸", cast: "delivery", kind: "support", mapOnly: true,
    code: ["down", "left", "right", "right", "left"], callSeconds: 3, castSeconds: SUPPORT_POD.dropSeconds, activationIncludesCast: true,
    cooldown: 0, uses: 1, lifetime: Infinity, packs: 1, packModel: "cannaCannon", give: ["cannaCannon"],
    impact: POD_IMPACT,
  },
  // Shared squad call. The fridge carries one rider per pod, no supply packs.
  // Code and budget: https://helldivers.wiki.gg/wiki/Reinforce
  reinforce: {
    label: "증원", cast: "delivery", kind: "support", mapOnly: true, pod: "reinforce", reinforce: REINFORCE_POD,
    code: ["up", "down", "right", "left", "up"],
    callSeconds: 0, castSeconds: REINFORCE_POD.descentSeconds, cooldown: 0, lifetime: 30, packs: 0,
    impact: { ...POD_IMPACT, slam: true },
  },
  sandbag: {
    label: "모래주머니 벽", symbol: "벽", cast: "cover", kind: "support", mapOnly: true,
    code: ["right", "down", "left", "up"], callSeconds: 1.5,
    cooldown: 60, allowUnlimited: true,
    cover: { size: SANDBAG_WALL, capacity: 32 },
  },
  candyPitcher: {
    label: "사탕 피칭머신", symbol: "탕", cast: "cover", kind: "support", mapOnly: true,
    code: ["left", "down", "right", "right", "up"], callSeconds: 3, cooldown: 180, uses: 3,
    cover: {
      size: { w: 1.22, d: 1.22, height: 1.62 }, cameraPass: true, capacity: 4, dropSeconds: SUPPORT_POD.dropSeconds, look: "pitcher", breakable: SENTRY_BODY,
      sentry: { hpGrace: 4, lifetime: 120, ammo: 180, interval: 60 / 600, range: 75,
        at: [0, 1.16, 0], barrel: .56, gun: "carbine", launchSound: "slingshot", round: PITCHER_ROUND, scatter: .24,
        elevation: { min: -32, max: 58 }, rest: 0, turn: 245, idle: { yaw: 30, pitch: 45 } },
    },
  },
  // HD2 A/M-12: 7.75 s call-in, 36 shells, elevation limits 35°–89°.
  // https://helldivers.wiki.gg/wiki/A/M-12_Mortar_Sentry
  carrotMortar: {
    label: "캐노아 박격포", symbol: "캐", cast: "cover", kind: "support", mapOnly: true,
    code: ["left", "down", "up", "right", "right", "down"], callSeconds: 7.75, cooldown: 180, uses: 3,
    cover: {
      size: { w: 1.25, d: 1.25, height: 1.4 }, capacity: 4, look: "carrotMortar",
      breakable: SENTRY_BODY,
      // Canoa trial (user 2026-12-23): both blast zones have the same penetration.
      sentry: { crew: "canoa", hpGrace: 4, lifetime: 120, ammo: 36, interval: 3, aimSeconds: 1.68, minRange: 8, range: 70,
        at: [0, TRUNNION[1], 0], bore: MORTAR_BORE, elevation: { min: 35, max: 89, flightTime: 1.3 },
        idle: { yaw: 20, pitch: 30 }, shell: "carrotShell", launchSound: "cannaCannon", fuse: 2, impact: true,
        blast: { radius: 6, weight: 1, damage: 250, innerRadius: 2.5, innerDamage: 600, tier: 3, falloff: false,
          pushSpeed: 10.5, impulse: 5600, sound: "muffin" } },
    },
  },
  // Eagles (Helldivers 2's Eagle-1; helldivers.wiki.gg, stats of patch
  // 1.008.001, read 2026-12-18; user 2026-12-18: about three, one per plane
  // the user made). cast "flyover" (rules/combat/flyover-cast.js): the plane
  // (plane.model, length m nose to tail) passes at speed m/s along the attack
  // axis, its run over the beacon `over` s into the cast, along the throw
  // (course "along": from behind the thrower on past the beacon) or across it
  // (course "across": from her left or right, the side drawn at random), and
  // its run lands as the pattern says. Path: height is the low point, at
  // low m along the axis; dive and climb are grades, trail the distance
  // behind the run (forward-firing gun). The wings roll into a turn outside
  // the [-entry, exit] m release line over bend m, bank in degrees. Tip
  // is the trailing corner of the right wing in model space (nose +Z).
  // "line" count hits from `from` to
  // `from + length` m past the beacon, each where the plane's guns reach as it
  // passes, up to `side` m off the course; "carpet" count bombs `spacing` m
  // apart centred on the beacon, each let go `drop` s before it lands
  // (falling on under the plane); "rockets" volleys of `per` rockets `gap` s
  // apart at the largest enemy (most health) within search m of the beacon
  // (none: the beacon), fired
  // from `range` m short of it at `speed` m/s (drawn speed; HD2's are 700),
  // `spread` m apart. The plane's pass is heard as cue "<call>:pass".
  // Damage: HD2's numbers. The blast's falloff "linear": innerDamage inside
  // innerRadius, then down to 0 at radius (HD2's explosions); tier: its
  // armour penetration on HD2's scale (0 unarmoured .. 11; the wiki's
  // Armor_Penetration), carried on the hit (hit.tier) for the armour tiers,
  // outerTier the one past innerRadius (none: tier); the HD1 flat armour
  // the field games have now ignores it. group "eagle": its uses are
  // refilled together (CALL_GROUPS).
  // Uses are per rearm; callSeconds + the first hit = HD2's call-in time.
  // Strafing Run (fast interceptor): ↑→→, 4 uses, call-in 2.4 s, 15 s
  // cooldown; 100 rounds at 4000 rpm, 25 of them explosive: 350 inside 2.5 m
  // (AP Medium, 3), 349 down to 0 at 5 m (AP Light, 2: outerTier); "an
  // apparent maximum range of 50 m, beginning from its beacon" (the wiki,
  // read 2026-12-19). A round's own hit 350 (AP5) is not separate here: only
  // the explosive 25 land, as blasts, so a heavy (armour 4) is not hurt.
  // side: ours (the wiki gives no width), so that the inner rings overlap
  // down the line: a strip that fells the light and medium in it (light to
  // about 4 m off the line, armour 3 to about 1 m; 2026-12-19). Course: from
  // the beacon away from where it was thrown. gun: the rounds heard as one
  // gun run (cue "<call>:gun") as the first leaves the plane. Drawn as the
  // 2 m blasts they were before (drawn), each scorch 0.7 m across each way
  // (scorch: as a grenade's 2.2 m is to its 6.5): a dotted trail, not one
  // band of soot 4.4 m wide (2026-12-19).
  eagleStrafe: {
    label: "요격기 기총소사", symbol: "총", cast: "flyover", kind: "strike", mapOnly: true, group: "eagle",
    code: ["up", "right", "right"], callSeconds: 1.4, cooldown: 15, uses: 4,
    plane: { model: "eagleInterceptor", muzzle: [0, .058, .445], length: 12, height: 12.5, speed: 55, over: 1, course: "along", away: 120,
      // Last shot at 1.809 s. Level out just after the burst, then bank.
      path: { pass: 105, trail: 66, low: 29, dive: .36, climb: 1.18, pullTime: .64,
        entry: 80, exit: 36, bend: 113, bank: 48, tip: [.499, .14, -.109] } },
    run: { pattern: "line", from: 0, length: 50, count: 25, side: 0.75, gun: true,
      blast: { radius: 5, innerRadius: 2.5, innerDamage: 350, damage: 349, falloff: "linear", tier: 3, outerTier: 2,
        // Keep the familiar blast, behind the single continuous cannon run.
        impulse: 420, look: "round", muffin: false, drawn: 2, scorch: 0.7, soundLevel: .16 } },
  },
  // Airstrike (heavy attacker): ↑→↓→, 2 uses, call-in 4.1 s, 15 s cooldown;
  // 6 bombs in a line across the throw (the wiki gives no length: 6 m apart
  // here, 30 m), each 800 inside 5 m down to 0 at 10 m (AP Anti-Tank I inner).
  eagleAirstrike: {
    label: "공격기 폭격", symbol: "폭", cast: "flyover", kind: "strike", mapOnly: true, group: "eagle",
    code: ["up", "right", "down", "right"], callSeconds: 2.6, cooldown: 15, uses: 2,
    plane: { model: "eagleAttacker", length: 16, height: 13, speed: 45, over: 1.8, course: "across", away: 120,
      path: { pass: 86, trail: -16, low: 12, dive: .17, climb: .98, pullTime: .8,
        entry: 120, exit: 20, bend: 104, bank: 43, tip: [.499, .125, -.104] } },
    run: { pattern: "carpet", count: 6, spacing: 6, drop: 1.2, bomb: 1.1,
      blast: { radius: 10, weight: 2, innerRadius: 5, innerDamage: 800, damage: 800, falloff: "linear", tier: 5,
        pushSpeed: 11.4, impulse: 12000, muffin: true, sound: "muffin" } },
  },
  // 110mm Rocket Pods (scout): ↑→↑←, 3 uses, call-in 2.4 s, 15 s cooldown;
  // 3 volleys of 2 rockets at the largest target near the beacon, each 600 on
  // a direct hit (AP Anti-Tank III: direct, on the target within reach m of
  // where it lands) and a 300 blast inside 1.6 m down to 0 at 5 m (AP Heavy inner).
  eagleRockets: {
    label: "정찰기 로켓", symbol: "로", cast: "flyover", kind: "strike", mapOnly: true, group: "eagle",
    code: ["up", "right", "up", "left"], callSeconds: 2.4, cooldown: 15, uses: 3,
    plane: { model: "eagleScout", rack: [.237, .017, .034], length: 10, height: 24, speed: 50, over: 1.5, course: "along", away: 120,
      path: { pass: 75, low: -11, dive: .44, climb: 1.02, entry: 61, exit: -6, bend: 92, bank: 47, tip: [.423, .005, -.026] } },
    run: { pattern: "rockets", search: 15, volleys: 3, per: 2, gap: 0.25, range: 40, speed: 160, spread: 1.2,
      direct: { damage: 600, tier: 7, reach: 1.2 },
      blast: { radius: 5, innerRadius: 1.6, innerDamage: 300, damage: 300, falloff: "linear", tier: 4, muffin: true, sound: "muffin" } },
  },
  // Cargo slings for road vehicles. The suit descends vertically over the beacon.
  truckDrop: {
    ...VEHICLE_DROP, label: "무장 트럭", symbol: "트",
    code: ["left", "down", "right", "down", "right", "down", "up"],
    run: { ...VEHICLE_DROP.run, vehicle: "porter2Turret" },
  },
  bigwoodDrop: {
    ...VEHICLE_DROP, plane:null, label: "빅우드", symbol: "빅",
    code: ["left", "down", "up", "up"],
    run: { pattern:"drop", vehicle:"bigwood", faceCaller:true,
      descent: { height:72, seconds:2.25, wake:2.19, wakeSeconds:1.62 },
      blast: { ...VEHICLE_DROP.run.blast, heave:true, sound:"woodLand", soundLevel:1.22 } },
  },
  grandeurDrop: {
    ...VEHICLE_DROP, label: "각그랜저", symbol: "각",
    code: ["left", "down", "right", "up"],
    run: { ...VEHICLE_DROP.run, vehicle: "grandeur" },
  },
});
// Calls that share their uses (content: a call's group). rearm: s from the
// last use of the group's last call with uses left until every call of the
// group has all its uses again (HD2's Eagle rearm 150 s, automatic when all
// are spent here; HD2's own "Eagle Rearm" call to rearm early is not made).
export const CALL_GROUPS = Object.freeze({
  eagle: { rearm: 150 },
});
// The throwable a call's beacon is (grenades.js, grenade-models.js).
export const callThrowable = (kind) => (CALLS[kind] ? "beacon" : null);

// Defended panels share the call menu and complete directly at the panel.
export const EXTRACTION_CODE = Object.freeze(["left", "up", "right", "down"]);
