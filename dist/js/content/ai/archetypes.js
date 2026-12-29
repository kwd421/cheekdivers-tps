import { packed, added } from "../pack.js";
import { ENEMY_PISTOLS } from "../weapons.js";

export const SIGNAL_ABILITY = Object.freeze({ kind: "signal", initialDelay: 8, cooldown: 18, windup: 0.9, radius: 28 });

// Enemy sight authored for REEDLINE (user 2026-11-19).
const STANDARD_SIGHT = { vision: 12, fov: 60, combatVision: 16 };

// Duckov wiki creature rows (v1.27): the whole AI/combat row, our speeds
// (이동 속도 계수 1 = the scav's 1.6 / 3.8). Bosses take 용병, the guard the regular
// 넝마꾼 with a long gun (user 2026-11-05).
// https://escapefromduckov.net/ko/wiki/creatures/usec-farm
const USEC_FARM = {
  ...STANDARD_SIGHT,
  referencePreset: "usec-farm",
  health: 72, gunDamageMultiplier: 1.1, gunDistanceMultiplier: 1.3,
  gunScatterMultiplier: 0.6, gunBulletSpeedMultiplier: 0.8, gunCritRateGain: 0, nightVisionAbility: 0.5,
  shootDelay: 0.25, shootTimeRange: [0.25, 0.55],
  shootTimeSpaceRange: [0.8, 2.2], combatMoveTimeRange: [1, 3], hearingAbility: 1,
  combatMoveRange: 8, traceTargetChanceRange: [0.1, 0.8], forgetTime: 8,
  patrol: 1.6, chase: 3.8,
};
// https://escapefromduckov.net/ko/wiki/creatures/scav (the regular scav)
const SCAV = {
  ...STANDARD_SIGHT,
  referencePreset: "scav",
  health: 45, gunDamageMultiplier: 0.9, gunDistanceMultiplier: 1,
  gunScatterMultiplier: 0.65, gunBulletSpeedMultiplier: 0.75, gunCritRateGain: 0, nightVisionAbility: 0.5,
  shootDelay: 0.35, shootTimeRange: [0.2, 0.5],
  shootTimeSpaceRange: [1.1, 1.8], combatMoveTimeRange: [1, 3], hearingAbility: 1,
  combatMoveRange: 8, traceTargetChanceRange: [0.3, 0.7], forgetTime: 8,
  patrol: 1.6, chase: 3.8,
};
const BASE_ARCHETYPES = {
  groundDrone: {
    ...SCAV,
    name: "지상 드론",
    appearance: "groundDrone",
    weapon: "smg",
    loot: false,
    heavyFootsteps: true,
  },
  airDrone: {
    ...SCAV,
    name: "비행 드론",
    appearance: "airDrone",
    weapon: "tt33",
    loot: false,
    // Its rotors are heard all the time it flies (content/audio/actor-hums.js).
    hum: "rotor",
  },
  foreman: {
    ...USEC_FARM,
    name: "벌목반장 쇠부리",
    named: true,
    weapon: "shotgun",
    plumage: "#ccc4a0",
    gearColor: "#be7135",
    tactic: "flank",
    // Mid-bosses wear rank 2 (user 2026-11-06).
    vestKind: "heavyVest",
    helmetKind: "helmet",
  },
  signalChief: {
    ...USEC_FARM,
    name: "검문대장 무전수",
    named: true,
    abilities: [SIGNAL_ABILITY],
    weapon: "carbine",
    plumage: "#999faf",
    gearColor: "#405e78",
    tactic: "command",
    vestKind: "heavyVest",
    helmetKind: "helmet",
  },
  scav: {
    ...STANDARD_SIGHT,
    // User-selected basic enemy: Zero Zone scav-low, not the regular Scav.
    // https://escapefromduckov.net/ko/wiki/creatures/scav-low
    // Imported values and unmapped fields: docs/scav-low-baseline.md.
    name: "넝마꾼",
    referencePreset: "scav-low",
    weaponPool: ENEMY_PISTOLS,
    // Holder coefficients; applied once by the basic-low projectile policy.
    gunDamageMultiplier: 0.82,
    gunBulletSpeedMultiplier: 0.65,
    // 총기 확산 배율: multiplies the held gun's Duckov scatter (enemy-fire).
    gunScatterMultiplier: 0.65,
    // 총기 치명타 확률 증가 -0.3: a shot crits at the gun's 치명타율 x 0.7.
    gunCritRateGain: -0.3,
    // Verified Hearing Ability; other profiles use a neutral fallback.
    hearingAbility: 1,
    gunDistanceMultiplier: 1,
    shootDelay: 0.35,
    shootTimeRange: [0.2, 0.5],
    shootTimeSpaceRange: [1, 1.5],
    // Wiki AI rows: 추적 대상 확률 0.3-0.7, 전투 이동 범위 8, 전투 이동 시간 1-3.
    traceTargetChanceRange: [0.3, 0.7],
    combatMoveRange: 8,
    combatMoveTimeRange: [1, 3],
    plumage: "#b7ac91",
    gearColor: "#8c634a",
    nightVisionAbility: 0.5,
    forgetTime: 8,
    patrol: 1.6,
    chase: 3.8,
    tactic: "flank",
    health: 35,
  },
  guard: {
    ...SCAV,
    name: "경계병",
    // One of these per guard, rolled per raid (ai/system.js tierRoute).
    weaponPool: ["shotgun", "carbine", "smg"],
    plumage: "#c9c1a8",
    gearColor: "#795843",
    tactic: "cover",
    vestKind: "vest",
    helmetKind: "helmet",
  },
  // Duckov berserk scav (폭주 넝마꾼, EnemyPreset_Scav_Melee):
  // https://escapefromduckov.net/ko/wiki/creatures/scav-melee
  // HP 60, sight 15/100, reaction 1, trace chance 1, move speed x1.15 of the
  // scav's authored speeds, butcher knife (78.7% of its pool) damage 27:
  // https://escapefromduckov.net/ko/items/butcherknife
  scavMelee: {
    ...STANDARD_SIGHT,
    name: "폭주 넝마꾼",
    referencePreset: "scav-melee",
    plumage: "#b9a48d",
    gearColor: "#8f3d34",
    hearingAbility: 1,
    forgetTime: 8,
    patrol: 1.6 * 1.15,
    chase: 3.8 * 1.15,
    tactic: "charge",
    meleeDamage: 27,
    health: 60,
  },
  charger: {
    ...STANDARD_SIGHT,
    name: "돌격병",
    plumage: "#a5ac98",
    gearColor: "#916047",
    patrol: 1.9,
    chase: 4.7,
    tactic: "charge",
    health: 80,
  },
  marksman: {
    ...STANDARD_SIGHT,
    name: "망보는 사수",
    plumage: "#aaa9a0",
    gearColor: "#62604a",
    patrol: 1.3,
    chase: 3.1,
    tactic: "retreat",
    health: 65,
  },
  // Shelter training dummy (design 2026-10-25): no AI, no weapon. Its 100 HP
  // wears down but it never dies; 1 s after the last hit it refills 20 HP a
  // second. Over its head a DPS readout replaces the name (dpsReset s
  // without a hit sets it back to 0).
  dummy: {
    ...STANDARD_SIGHT,
    name: "허수아비",
    dpsReset: 2,
    health: 100,
    inert: true,
    immortal: true,
    regenDelay: 1,
    regenPerSecond: 20,
    // A skin name, resolved by ai/enemy.js: the rules table imports no renderer.
    appearance: "scarecrow",
  },
  boss: {
    ...USEC_FARM,
    name: "중계소 감시대장",
    plumage: "#a1a398",
    gearColor: "#6b4843",
    tactic: "command",
    named: true,
    abilities: [SIGNAL_ABILITY],
    weapon: "carbine",
    vestKind: "vest",
    helmetKind: "helmet",
  },
};
export const ARCHETYPES = Object.fromEntries(
  Object.entries(added("enemies", BASE_ARCHETYPES)).map(([role, def]) => [role, packed("enemies", role, def)]));
