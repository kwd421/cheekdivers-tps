import { PACK } from "./pack.js";
import { WEAPON_HOLDS } from "./weapon-holds.js";

// One lifetime for the gun effect and the last remotely visible frame.
export const GUN_FLASH_LIFE = .082;

// Every gun, defined once (user 2026-11-06): its Duckov wiki row (rules =
// weapon-rules.js, handling = spread in weapon-handling.js, recoil =
// weapon-recoil.js), its item, its look (visual) and how it is carried
// (traits). A weapon that `extends` another inherits all of it and states only
// what differs; its family is the root it extends from, which picks the
// model build, sounds, poses, icon and attachments. A content pack's added
// weapon (PACK.add.weapons[kind] = { base, ...rules }) extends its base.
//
// Rules: critRate is the wiki 치명타율, an NPC shot's crit odds (shot-resolution.js).
// Fire rate is shots a second (cycle = 1 / rate), reload in seconds
// (per shell with perShell); recoil/lift stay authored (ours). Handling is
// the wiki's 기본/최대/증가/회복 per hip and ADS, the 지향사격·조준 탄퍼짐 scales
// and 조준 시간; shotAngle the 단발 사격 각도 the pellets fan across (halved in
// ADS); shootSpeed the wiki ShootSpeed. Recoil: 최소/최대 수직·수평 반동 = the
// factor range, 수직/수평 반동 = the scale, 반동 지속 시간 = application, 반동
// 회복 시작 시간 = recovery start, 반동 회복 = reference pixels a second at 1440
// lines (duckovsrc 31af938 InputManager.cs 828–903, ItemAgent_Gun.cs).
// visual.sight, in aimed gun metres: rear aperture centre, butt seat,
// comb height at mid-stock, its slope and rise at the ends of the curve.
// Rail is the top of the support for an extra raised notch.
const TRAITS = Object.freeze({ hands: 2, akimbo: false, holster: "back", draw: 0.6 });
const yaw = { version: 1, model: "yaw-degrees" };

// Default intervals retain the 70% rates. Maps may select referenceCycle.
const BASE_WEAPONS = {
  // Glock (P-9): https://escapefromduckov.net/ko/items/s-glick-lv-2
  // 대미지 14, 발사 속도 7, 탄창 13, 재장전 1.1, 치명타 1.2, 사거리 16.5, 이동 1,
  // 조준 이동 0.5, 소리 범위 20.3, 탄환 속도 68.
  pistol: {
    caliber: "ammo9",
    // One hand: worn on the hip, drawn quicker, two make akimbo (design 2026-10-25).
    traits: { hands: 1, akimbo: true, holster: "hip", draw: 0.35 },
    rules: {
      trigger: "semi", capacity: 13, cycle: 1 / 4.9, referenceCycle: 1 / 7, reload: 1.1, recoil: 0.032, lift: 0.085,
      damage: 14, critMultiplier: 1.2, critRate: 0.3, range: 16.5, moveSpeedMultiplier: 1, adsWalkSpeedMultiplier: 0.5,
      soundRange: 20.3, soundRangeBasis: "reference-glock-s-glick-lv-2",
      projectileSpeed: 68, projectileSpeedBasis: "reference-glock-s-glick-lv-2", pellets: 1, spread: 0.009,
    },
    handling: {
      basis: "reference-glock-s-glick-lv-2", ...yaw, adsSeconds: 0.3, shootSpeed: 7,
      hip: { base: 0.423, max: 1.127, grow: 0.549, recover: 0.5, scale: 14.2 },
      ads: { base: 0.5, max: 1.214, grow: 0.756, recover: 0.7, scale: 8.4 },
    },
    recoil: { basis: "reference-glock-s-glick-lv-2", verticalMin: 0.833, verticalMax: 1.167,
      horizontalMin: -0.5, horizontalMax: 0.5, verticalScale: 30, horizontalScale: 30,
      applicationSeconds: 0.05, recoveryStartSeconds: 0.08, recoveryPixelsPerSecond: 550 },
    item: { name: "엘프 신형 제식 권총", weight: 0.65, price: 170, description: "가벼운 권총. 9mm.", slot: "sidearm" },
    // kick: the shot kick the holder's arm plays (a skin's KICKS, content/anim/chibi-humanoid.js).
    // size: the built pistol at 0.6 of its builder's metres, 0.23 m long, so it
    // sits in her hand and its holster (user 2026-12-11); the GLB pistols that
    // extend it by their model scale, their attachments by this size too.
    // eject: where a shot throws its round's wrapper out (view/fx/candy-burst.js;
    // user 2026-12-18), m from the muzzle in the gun's frame (+z forward, -x its
    // right): its ejection port. None (null): a revolver, a muzzle-loader, a
    // cannon, a slingshot keep theirs. ejectDir: which way it flies (gun frame;
    // view/combat/combat-view.js EJECT_DIR without).
    visual: { label: "권총", sightRaise: .32, sightReach: .124, bodyTurn: -.4,
      sight: { aperture: [0, .096, -.051] },
      length: 0.38, kick: "oneHand", size: 0.6, eject: [-0.012, 0.005, -0.07] },
  },
  // M1911 (one of 시스트's three pistols with the Glock and the Raging Bull,
  // user 2026-11-09) on the TT-33 row (#783, Duckov has no M1911; the TT-33 is
  // the 1911's kin): https://escapefromduckov.net/ko/items/pst-tt33-normal
  // 대미지 11, 발사 속도 6, 탄창 8, 재장전 1.8, 탄환 속도 79; the rest as the Glock.
  // 무게 0.854; price ours x Duckov value 80/1510 vs the AK-74U.
  tt33: {
    extends: "pistol",
    rules: {
      capacity: 8, cycle: 1 / 4.2, referenceCycle: 1 / 6, reload: 1.8, damage: 11,
      soundRangeBasis: "reference-tt33-pst-tt33-normal",
      projectileSpeed: 79, projectileSpeedBasis: "reference-tt33-pst-tt33-normal",
    },
    handling: {
      basis: "reference-tt33-pst-tt33-normal", shootSpeed: 6,
      hip: { base: 0.349, max: 1.28, grow: 0.629, scale: 17.5 },
      ads: { base: 0.313, max: 1.148, grow: 0.461, scale: 11.5 },
    },
    recoil: { basis: "reference-tt33-pst-tt33-normal", verticalMin: 0.918, verticalMax: 1.082,
      horizontalMin: -0.348, horizontalMax: 0.652, verticalScale: 38, horizontalScale: 29,
      applicationSeconds: 0.08, recoveryStartSeconds: 0.1 },
    item: { name: "엘프 구형 제식 권총", weight: 0.854, price: 18, description: "값싼 구식 권총. 9mm." },
    visual: { sight: { aperture: [-.0008, .0554, -.0301] }, eject: [-.0132, .0055, -.077],
      model: { id: "m1911", scale: .66, at: [-.0008, -.0238, -.0059], grip: [0, -.024, 0], muzzle: [-.0008, .0323, .1921], support: [.023, -.047, -.015], mounts: "pistol" } },
  },
  // Raging Bull (시스트's revolver, user 2026-11-09) on the PM row (#784):
  // https://escapefromduckov.net/ko/items/pst-pm-normal — 대미지 12.5, 발사 속도
  // 9.33, 탄창 8, 재장전 1.8, 사거리 16, 소리 범위 19.8, 탄환 속도 72, 조준 시간
  // 0.35; the rest as the Glock. A revolver: six rounds, no magazine parts, and
  // the PM's DPS kept with twice the damage at half the rate (25 x 4.665 =
  // 12.5 x 9.33). 무게 0.83; price ours x Duckov value 241/1510 vs the AK-74U.
  pm: {
    extends: "pistol",
    lockedMounts: ["magazine"],
    rules: {
      capacity: 6, chamber: false, cycle: 1 / 3.265, referenceCycle: 1 / 4.665, reload: 1.8, damage: 25, range: 16,
      soundRange: 19.8, soundRangeBasis: "reference-pm-pst-pm-normal",
      projectileSpeed: 72, projectileSpeedBasis: "reference-pm-pst-pm-normal",
    },
    handling: {
      basis: "reference-pm-pst-pm-normal", adsSeconds: 0.35, shootSpeed: 9.33,
      hip: { base: 0.388, max: 1.225, grow: 0.613, scale: 16 },
      ads: { base: 0.316, max: 1.153, grow: 0.469, recover: 0.65, scale: 9.8 },
    },
    recoil: { basis: "reference-pm-pst-pm-normal", verticalMin: 0.879, verticalMax: 1.121,
      verticalScale: 31.5, horizontalScale: 26, applicationSeconds: 0.08, recoveryStartSeconds: 0.1 },
    item: { name: "엘프 제식 리볼버", weight: 0.83, price: 54, description: "육연발 리볼버. 9mm." },
    visual: { label: "리볼버", eject: null, sight: { aperture: [.0004, .0591, -.0252] },
      model: { id: "ragingBull", scale: .735, at: [.0004, -.023, -.0068], grip: [0, -.024, 0], muzzle: [-.0119, .0125, .221], support: [.023, -.047, -.015], mounts: "pistol" } },
  },
  // Butter's slingshot (Trickcal: 짱돌·개껌) on the Shoddy Bow row (user 2026-11-04):
  // https://escapefromduckov.net/ko/items/a-bow-lv-1 — 대미지 30, 발사 속도 1.5, 탄창
  // 1, 사거리 17.9, 재장전 1.7, 탄환 속도 40, 치명타 1.5, 소리 범위 2.2, 이동 0.98,
  // 조준 이동 0.6. One stone, no chamber; the draw is the aim.
  slingshot: {
    caliber: "pebble",
    // Worn on the hip like a pistol, upright: the ribboned fork to the sky
    // (user 2026-11-07; actors/weapon-stow.js hipUp). Still two hands.
    traits: { holster: "hipUp" },
    rules: {
      trigger: "semi", capacity: 1, chamber: false,
      // Reload 0.4 s, then the draw (ours, user 2026-11-04); the cycle is just a
      // click guard. The bow fires 1.5 a second and reloads in 1.7 s.
      cycle: 0.1, reload: 0.4,
      quietReload: true, // no reload readout: the next stone just goes in (ours)
      // The next stone goes in as one leaves, and again after a roll cut it
      // short (ours, user 2026-11-04); guns click empty and wait for R (user 2026-11-05).
      autoReload: true,
      recoil: 0.02, lift: 0.05, damage: 30, critMultiplier: 1.5, critRate: 0.1, range: 17.9,
      moveSpeedMultiplier: 0.98, adsWalkSpeedMultiplier: 0.6,
      soundRange: 2.2, soundRangeBasis: "reference-shoddy-bow-a-bow-lv-1",
      projectileSpeed: 40, projectileSpeedBasis: "reference-shoddy-bow-a-bow-lv-1", pellets: 1, spread: 0.012,
      // Crosshair: hip ticks; aiming "-  .  -" with the spread ring closing as she draws (aim-rig-draw.js).
      reticle: "draw",
      // Damage x0.7 slack to x1.5 fully drawn; the draw is the 0.75 s aim (ours,
      // user 2026-11-04), filling once a stone is in, and each shot starts it over.
      drawDamage: [0.7, 1.5],
      // A stone, not powder: no muzzle flash or its light (user 2026-11-07),
      // and its own body hit sound (audio/hit-sounds.js; weak point hits keep the ring).
      muzzleFlash: false, hitSound: "slingshot",
    },
    // Hip scatter 50 against aimed 2 over a 0.5 s aim: the draw is what makes
    // it hit. Both scales at 60% of the bow's (ours, user 2026-11-04): 30 and
    // 1.2; aim (the draw) 0.75 s (ours).
    handling: {
      basis: "reference-shoddy-bow-a-bow-lv-1", ...yaw, adsSeconds: 0.75, shootSpeed: 1.5,
      hip: { base: 0.5, max: 0.7, grow: 0.4, recover: 0.3, scale: 30 },
      ads: { base: 0.5, max: 17.5, grow: 17, recover: 1, scale: 1.2 },
    },
    recoil: { basis: "reference-shoddy-bow-a-bow-lv-1", verticalMin: 0.833, verticalMax: 1.167,
      horizontalMin: -0.2, horizontalMax: 0.8, verticalScale: 30, horizontalScale: 25,
      applicationSeconds: 0.05, recoveryStartSeconds: 0.1, recoveryPixelsPerSecond: 550 },
    // Weight the Shoddy Bow's, price ours. level: the stage a new one starts
    // at; each slingshot keeps its own (it evolves).
    item: { name: "버터 새총", weight: 0.5, price: 0, description: "버터의 새총. 짱돌.", slot: "sidearm", level: 1 },
    // ground: its rotation lying on the floor (default on its side, z 90°);
    // the slingshot lies flat, its fork open to the camera.
    // model: a GLB gun (world/model-props.js id) placed with its origin at
    // `at`, the firing hand's grip, times `scale`; muzzle, support hand and
    // stock (the butt's end, against the shoulder; long guns) in the gun's
    // frame (+z forward, y up). The slingshot is lowered so its handle sits
    // where a pistol grip does and the pouch, where the left hand pulls, at
    // chest height.
    visual: { label: "새총", length: 0.3, ground: [Math.PI / 2, 0, 0],
      model: { id: "slingshot", at: [0, -0.06, 0], muzzle: [0, 0.17, 0.02], support: [0, 0.006, -0.07] } },
  },
  // AK-74U (the SMG): https://escapefromduckov.net/ko/items/s-ak74-lv-2
  // 대미지 12, 발사 속도 12, 탄창 30, 재장전 2.7, 치명타 1.25, 사거리 21.5, 이동
  // 0.95, 조준 이동 0.55, 소리 범위 25.6, 탄환 속도 83.
  smg: {
    caliber: "ammo9",
    rules: {
      trigger: "auto", capacity: 30, cycle: 1 / 8.4, referenceCycle: 1 / 12, reload: 2.7, recoil: 0.045, lift: 0.065,
      damage: 12, critMultiplier: 1.25, critRate: 0.15, range: 21.5, moveSpeedMultiplier: 0.95, adsWalkSpeedMultiplier: 0.55,
      soundRange: 25.6, soundRangeBasis: "reference-ak74u-s-ak74-lv-2",
      projectileSpeed: 83, projectileSpeedBasis: "reference-ak74u-s-ak74-lv-2", pellets: 1, spread: 0.006,
    },
    handling: {
      basis: "reference-ak74u-s-ak74-lv-2", ...yaw, adsSeconds: 0.45, shootSpeed: 12,
      hip: { base: 0.4, max: 0.933, grow: 0.333, recover: 0.2, scale: 18 },
      ads: { base: 0.356, max: 0.881, grow: 0.237, recover: 0.35, scale: 11.24 },
    },
    recoil: { basis: "reference-ak74u-s-ak74-lv-2", verticalMin: 0.714, verticalMax: 1.286,
      horizontalMin: -0.364, horizontalMax: 0.636, verticalScale: 31.5, horizontalScale: 29.7,
      applicationSeconds: 0.05, recoveryStartSeconds: 0.1, recoveryPixelsPerSecond: 550 },
    item: { name: "엘프 제식 기관단총", weight: 2.71, price: 340, description: "기관단총. 권총탄.", slot: "primary", rarity: "uncommon" },
    visual: { label: "기관단총", length: 0.78, eject: [-0.02, 0.01, -0.2],
      sight: { aperture: [-.07, .181, -.094], seat: [-.07, .004, -.323], comb: .064, slope: .086, rail: .034, finish: "#584343", trim: "#c49974" },
      model: { id: "taidaW2", rackScale: .81, at: [0, -0.04, -0.07], muzzle: [0, 0.07, 0.43], support: [0, -0.07, 0.27], stock: [0, 0.024, -0.35] } },
  },
  // VPO-136 (Duckov's lowest rifle): https://escapefromduckov.net/ko/items/ar-vpo136-normal
  // 대미지 14, 발사 속도 10, 탄창 30, 재장전 3, 치명타 1.4, 사거리 24.7, 이동 0.85,
  // 조준 이동 0.45, 소리 범위 28.9, 탄환 속도 120. 무게 3.575; price ours x
  // Duckov value 630/1510 vs the AK-74U.
  carbine: {
    caliber: "ammoRifle",
    rules: {
      trigger: "auto", capacity: 30, cycle: 1 / 7, referenceCycle: 1 / 10, reload: 3, recoil: 0.045, lift: 0.065,
      damage: 14, critMultiplier: 1.4, critRate: 0.13, range: 24.7, moveSpeedMultiplier: 0.85, adsWalkSpeedMultiplier: 0.45,
      soundRange: 28.9, soundRangeBasis: "reference-vpo136-ar-vpo136-normal",
      projectileSpeed: 120, projectileSpeedBasis: "reference-vpo136-ar-vpo136-normal", pellets: 1, spread: 0.006,
    },
    handling: {
      basis: "reference-vpo136-ar-vpo136-normal", ...yaw, adsSeconds: 0.6, shootSpeed: 10,
      hip: { base: 0.282, max: 0.974, grow: 0.256, recover: 0.22, scale: 46.8 },
      ads: { base: 0.267, max: 0.991, grow: 0.259, recover: 0.4, scale: 11.6 },
    },
    recoil: { basis: "reference-vpo136-ar-vpo136-normal", verticalMin: 0.904, verticalMax: 1.096,
      horizontalMin: -0.286, horizontalMax: 0.714, verticalScale: 51.75, horizontalScale: 56.7,
      applicationSeconds: 0.08, recoveryStartSeconds: 0.13, recoveryPixelsPerSecond: 550 },
    item: { name: "엘프 제식 소총", weight: 3.575, price: 142, description: "소총. 소총탄.", slot: "primary", rarity: "uncommon" },
    visual: { label: "소총", sightRaise: .45, length: 1.02, eject: [-0.02, 0.03, -0.33], reloadSeat: [0, -.039, .103],
      sight: { aperture: [.01, .057, -.056], seat: [.01, -.126, -.298], comb: -.066, slope: .025, curve: .003 },
      model: { id: "taidaW1", at: [0, -0.04, -0.07], muzzle: [0, 0.07, 0.595], support: [0, 0.02, 0.275], stock: [0, 0.086, -0.425] } },
  },
  // 수제 사냥총 (#248, user 2026-11-10, trying it in place of the TOZ-106):
  // https://escapefromduckov.net/ko/items/shot-hand-lv-2 — 대미지 42 over 5
  // pellets (8.4 each), 발사 속도 4.8, 탄창 2, 재장전 0.4, 치명타율 0.05, 치명타 1.1,
  // 사거리 17, 단발 사격 각도 25, 이동 0.98, 조준 이동 0.6, 소리 범위 23.8, 탄환 속도
  // 100, 조준 시간 0.45. Two barrels: an enemy's 0.35 s trigger finds it ready
  // again (cycle under 0.35), so a long enough shoot window fires both.
  // 무게 2.1; price ours x Duckov value 264/1510 vs the AK-74U.
  shotgun: {
    caliber: "shell",
    rules: {
      trigger: "semi", capacity: 2, cycle: 1 / 3.36, referenceCycle: 1 / 4.8, reload: 0.4, recoil: 0.085, lift: 0.14,
      damage: 8.4, critMultiplier: 1.1, critRate: 0.05, range: 17, moveSpeedMultiplier: 0.98, adsWalkSpeedMultiplier: 0.6,
      soundRange: 23.8, soundRangeBasis: "reference-hand-shotgun-shot-hand-lv-2",
      projectileSpeed: 100, projectileSpeedBasis: "reference-hand-shotgun-shot-hand-lv-2",
      pellets: 5, spread: 0.068,
    },
    handling: {
      basis: "reference-hand-shotgun-shot-hand-lv-2", ...yaw, adsSeconds: 0.45, shotAngle: 25, shootSpeed: 4.8,
      hip: { base: 0.5, max: 0.75, grow: 0.25, recover: 0.5, scale: 80 },
      ads: { base: 0.448, max: 0.821, grow: 0.269, recover: 0.5, scale: 67 },
    },
    recoil: { basis: "reference-hand-shotgun-shot-hand-lv-2", verticalMin: 0.884, verticalMax: 1.116,
      horizontalMin: -0.282, horizontalMax: 0.718, verticalScale: 73.5, horizontalScale: 39,
      applicationSeconds: 0.08, recoveryStartSeconds: 0.2, recoveryPixelsPerSecond: 550 },
    item: { name: "엘프 제식 산탄총", weight: 2.1, price: 59, description: "2연발 사냥 산탄총.", slot: "primary", rarity: "uncommon" },
    // support.follow: the off hand rides the model's pump; stroke: the part a shot works (back and forth).
    visual: { label: "산탄총", length: 1.1, eject: [-.026, 0, -.3258], support: { follow: "pump" }, stroke: "pump",
      sight: { aperture: [-.0462, .1881, -.1057], seat: [-.0462, .0051, -.4446], comb: .1054, slope: .07, curve: -.008, rail: .0754, finish: "#513331", trim: "#e6ae69" },
      model: { id: "taidaW3", at: [0, -0.04, -0.07], muzzle: [0, 0.04, 0.6], support: [0, -0.04, 0.35], stock: [0, 0.019, -0.5] } },
  },
  // M-7 = M14 #787: https://escapefromduckov.net/items/br-m14-normal
  // 대미지 27, 발사 속도 11.67, 탄창 20, 재장전 3, 치명타 1.65, 사거리 30.7, 이동
  // 0.82, 조준 이동 0.4, 소리 범위 35.2, 탄환 속도 121. Formula/units: duckovsrc
  // 31af938 ItemAgent_Gun.cs 266–304, 641–652, 794–807, 881, 938–949; held/ADS
  // movement CharacterMainControl.cs 423–508, Movement.cs 27–31. 무게 4.75.
  marksman: {
    caliber: "ammoHeavy",
    rules: {
      trigger: "semi", coreBasis: "reference-m14-787", statsRevision: 1,
      capacity: 20, fireRate: 8.17, cycle: 1 / 8.17, referenceCycle: 1 / 11.67, reload: 3, recoil: 0.072, lift: 0.105,
      damage: 27, critMultiplier: 1.65, critRate: 0.23, range: 30.7, moveSpeedMultiplier: 0.82, adsWalkSpeedMultiplier: 0.4,
      soundRange: 35.2, soundRangeBasis: "reference-m14-787",
      projectileSpeed: 121, projectileSpeedBasis: "reference-m14-787",
      projectileSpeedSource: "https://escapefromduckov.net/items/br-m14-normal", pellets: 1, spread: 0.003,
    },
    handling: {
      basis: "reference-m14-787", ...yaw, adsSeconds: 0.6, shootSpeed: 11.67,
      hip: { base: 0.349, max: 0.884, grow: 0.233, recover: 0.22, scale: 43 },
      ads: { base: 0.291, max: 1.03, grow: 0.322, recover: 0.4, scale: 9.61 },
    },
    recoil: { basis: "reference-m14-787", verticalMin: 0.927, verticalMax: 1.073,
      horizontalMin: -0.381, horizontalMax: 0.619, verticalScale: 55, horizontalScale: 42,
      applicationSeconds: 0.08, recoveryStartSeconds: 0.2, recoveryPixelsPerSecond: 150 },
    item: { name: "엘프 제식 지정사수총", weight: 4.75, price: 650, description: "단발 지정사수총. 정밀 소총탄.", slot: "primary", rarity: "rare" },
    visual: { label: "지정사수총", length: 1.16, eject: [-.0266, 0, -.3991],
      sight: { aperture: [-.0677, .2494, -.0718], seat: [-.0677, .0404, -.459], comb: .1215, rail: .1708, finish: "#452334", trim: "#b47c7e" },
      model: { id: "taidaW4", at: [0, -0.04, -0.07], muzzle: [0, 0.07, 0.69], support: [0, 0.03, 0.33], stock: [0, 0.024, -0.47] } },
  },
  // Trickcal guns (user 2026-11-08: numbers from the matching Duckov class),
  // modelled in Hunyuan 3D. Price ours x Duckov value / 1510 vs the AK-74U.
  // The Exit (Sion's scoped, suppressed bolt rifle) = SV98:
  // https://escapefromduckov.net/ko/items/sniper-sv98-normal — 대미지 24.7, 발사
  // 속도 0.83, 탄창 10, 재장전 3.5, 치명타 2.7 (율 0.65), 사거리 36.6, 이동 0.72,
  // 조준 이동 0.4, 소리 범위 39.3, 탄환 속도 186, 조준 시간 0.75, 무게 3.82, 가치 13909.
  theExit: {
    extends: "marksman",
    rules: {
      coreBasis: "reference-sv98-sniper-sv98-normal",
      capacity: 10, fireRate: 0.581, cycle: 1 / 0.581, referenceCycle: 1 / 0.83, reload: 3.5, damage: 24.7, critMultiplier: 2.7, critRate: 0.65,
      range: 36.6, moveSpeedMultiplier: 0.72, adsWalkSpeedMultiplier: 0.4,
      soundRange: 39.3, soundRangeBasis: "reference-sv98-sniper-sv98-normal",
      projectileSpeed: 186, projectileSpeedBasis: "reference-sv98-sniper-sv98-normal",
      projectileSpeedSource: "https://escapefromduckov.net/ko/items/sniper-sv98-normal",
    },
    handling: {
      basis: "reference-sv98-sniper-sv98-normal", adsSeconds: 0.75, shootSpeed: 0.83,
      hip: { base: 0.5, max: 1.125, grow: 1.5, recover: 0.4, scale: 40 },
      ads: { base: 0.5, max: 17.5, grow: 22, recover: 0.7, scale: 2 },
    },
    recoil: { basis: "reference-sv98-sniper-sv98-normal", verticalMin: 0.977, verticalMax: 1.023,
      horizontalMin: -0.5, horizontalMax: 0.5, verticalScale: 100, horizontalScale: 90,
      applicationSeconds: 0.1, recoveryStartSeconds: 0.15, recoveryPixelsPerSecond: 300 },
    item: { name: "디 엑시트", weight: 3.82, price: 3132, description: "시온의 저격총. 정밀 소총탄.", rarity: "legendary" },
    visual: { label: "저격총", length: 1.45, eject: [-.0299, 0, -.7093],
      sight: { aperture: [-.0643, .152, -.1424], seat: [-.0643, -.0553, -.413], comb: .0645, slope: .085, curve: .024, rail: null, hipLift: .078 },
      model: { id: "theExit", sling: .42, at: [0, -0.04, -0.07], muzzle: [0, 0.01, 1.07], support: [0, -0.08, 0.28], stock: [0.006, -0.013, -0.386] } },
  },
  // Polan's musket = Mosin-Nagant, Duckov's oldest bolt rifle:
  // https://escapefromduckov.net/ko/items/sniper-mosin-normal — 대미지 20, 발사
  // 속도 0.5, 탄창 5, 재장전 0.9, 치명타 3.3 (율 0.65), 사거리 36.1, 이동 0.72,
  // 조준 이동 0.4, 소리 범위 38.8, 탄환 속도 175, 조준 시간 0.75, 무게 3.92, 가치 7993.
  polanMusket: {
    extends: "marksman",
    traits: { bayonet: true },
    rules: {
      coreBasis: "reference-mosin-sniper-mosin-normal",
      capacity: 5, fireRate: 0.35, cycle: 1 / 0.35, referenceCycle: 1 / 0.5, reload: 0.9, damage: 20, critMultiplier: 3.3, critRate: 0.65,
      range: 36.1, moveSpeedMultiplier: 0.72, adsWalkSpeedMultiplier: 0.4,
      soundRange: 38.8, soundRangeBasis: "reference-mosin-sniper-mosin-normal",
      projectileSpeed: 175, projectileSpeedBasis: "reference-mosin-sniper-mosin-normal",
      projectileSpeedSource: "https://escapefromduckov.net/ko/items/sniper-mosin-normal",
    },
    handling: {
      basis: "reference-mosin-sniper-mosin-normal", adsSeconds: 0.75, shootSpeed: 0.5,
      hip: { base: 0.5, max: 0.96, grow: 1.38, recover: 0.3, scale: 50 },
      ads: { base: 0.5, max: 20, grow: 24.5, recover: 0.8, scale: 2 },
    },
    recoil: { basis: "reference-mosin-sniper-mosin-normal", verticalMin: 0.92, verticalMax: 1.08,
      horizontalMin: -0.4, horizontalMax: 0.6, verticalScale: 122.5, horizontalScale: 113,
      applicationSeconds: 0.1, recoveryStartSeconds: 0.15, recoveryPixelsPerSecond: 300 },
    item: { name: "폴랑의 머스킷", weight: 3.92, price: 1800, description: "폴랑의 머스킷. 정밀 소총탄.", rarity: "legendary" },
    visual: { label: "머스킷", length: 1.5, eject: null,
      sight: { aperture: [-.088, .1068, .022], seat: [-.088, -.1062, -.3358], comb: -.03, slope: -.04, curve: .017, rail: .0536, finish: "#9c6328", trim: "#ffcb55" },
      model: { id: "polanMusket", sling: .34, at: [0, -0.04, -0.07], muzzle: [0, -0.022, 0.9], support: [0, -0.08, 0.38], stock: [0, -0.083, -0.445] } },
  },
  // Canna's cannon = HD1 RL-112 Recoilless Rifle (user 2026-11-28):
  // https://helldivers.wiki.gg/wiki/Helldivers_1:RL-112_Recoilless_Rifle — 60 RPM,
  // 1 round, self-reload 5 s (immobilized while self-reloading). Its damage,
  // blast and ammo are the field row (combat/field-weapons.js); the rest stays
  // the marksman's (HD1 gives no shell speed: the page treats it as hitscan).
  cannaCannon: {
    extends: "marksman",
    traits: { holster: "waist" },
    rules: {
      capacity: 1, chamber: false, fireRate: 1, cycle: 1, referenceCycle: 1, reload: 5, reloadMoveSpeedMultiplier: 0,
    },
    item: { name: "칸나의 대포", description: "칸나의 대포. 맞은 자리에서 터집니다.", rarity: "legendary" },
    // Held as in Canna's Spine art (user 2026-11-28 "원본자세처럼"): standing,
    // the right hand alone on the rear grip, the cannon pointing forward;
    // aiming, crouched with the cannon below the face; walking,
    // carried slanting up. 1.82 m long (scale 1.4): 1.22 times her height as in
    // the battle Spine (cannon 741 to Canna's 606, same body template). Its hold
    // (body turn, model place, grips, muzzle) is fitted in the hold preview and
    // kept in weapon-holds.js; these are the defaults without a row there.
    visual: { label: "대포", length: 1.82, flashScale: 1.31, eject: null, bodyTurn: -1.047,
      sight: null, sightRaise: .55,
      model: { id: "cannaCannon", sling: .696, scale: 1.4, at: [-0.11, -0.12, -0.13], muzzle: [-0.11, -0.157, 1.606], support: [-0.11, 0.123, 0.523], stock: [-.07, .023, -.36] } },
  },
  // Coco's revolver (named 코코, the magnum, user 2026-11-09) on Duckov's magnum
  // pistol, the Desert Eagle (#785): https://escapefromduckov.net/ko/items/mag-desert-normal
  // — 대미지 28.5, 발사 속도 2.5, 탄창 7, 재장전 3, 치명타 1.6 (율 0.2), 사거리 25.2,
  // 이동 0.92, 조준 이동 0.55, 소리 범위 32.4, 탄환 속도 93, 조준 시간 0.65, 무게 2,
  // 가치 8620. A revolver: six rounds (not 7), no magazine parts; fires 9mm
  // 왕사탕 (no magnum candy, user 2026-11-09).
  coltCobra: {
    extends: "pistol",
    lockedMounts: ["magazine"],
    rules: {
      capacity: 6, chamber: false, cycle: 1 / 1.75, referenceCycle: 1 / 2.5, reload: 3, damage: 28.5, critMultiplier: 1.6, critRate: 0.2, range: 25.2,
      moveSpeedMultiplier: 0.92, adsWalkSpeedMultiplier: 0.55, soundRange: 32.4, soundRangeBasis: "reference-desert-mag-desert-normal",
      projectileSpeed: 93, projectileSpeedBasis: "reference-desert-mag-desert-normal",
    },
    handling: {
      basis: "reference-desert-mag-desert-normal", adsSeconds: 0.65, shootSpeed: 2.5,
      hip: { base: 0.343, max: 2.295, grow: 1.639, recover: 0.35, scale: 16.6 },
      ads: { base: 0.404, max: 1.44, grow: 0.844, recover: 0.55, scale: 10.14 },
    },
    recoil: { basis: "reference-desert-mag-desert-normal", verticalMin: 0.893, verticalMax: 1.107,
      horizontalMin: -0.4, horizontalMax: 0.6, verticalScale: 113.5, horizontalScale: 94,
      applicationSeconds: 0.12, recoveryStartSeconds: 0.14, recoveryPixelsPerSecond: 350 },
    item: { name: "코코", weight: 2, price: 1941, description: "코코의 매그넘 리볼버. 9mm.", rarity: "legendary" },
    // The 0.18 m model at 1.26, as long as the Glock (0.23 m). It was 2.1 (0.38 m:
    // drawn large for the chibi hands, user 2026-11-09: 5/3 was too small) until
    // the guns were sized to be held and holstered (user 2026-12-11).
    visual: { label: "리볼버", length: 0.38, eject: null,
      sight: { aperture: [-.0002, .0677, .015] },
      model: { id: "coltCobra", at: [-.0002, -.0219, .0062], scale: 1.108, grip: [0, -.024, 0], muzzle: [-.0011, .0519, .161], support: [.023, -.047, -.015], mounts: "pistol" } },
  },
};

// A cadence authored by a pack applies in both modes unless the pack gives
// it a separate reference interval.
export function weaponRuleOverrides(rules) {
  if (rules.cycle !== undefined && rules.referenceCycle === undefined)
    return { ...rules, referenceCycle: rules.cycle };
  return rules;
}

// A pack's added weapon must not collide with a base one, its base must
// exist, and it needs its item (PACK.add.items).
const PACK_WEAPONS = Object.fromEntries(Object.entries(PACK.add?.weapons || {}).map(([kind, def]) => {
  if (Object.hasOwn(BASE_WEAPONS, kind) || !Object.hasOwn(BASE_WEAPONS, def.base))
    throw new Error(`Invalid inherited weapon: ${kind}`);
  if (!Object.hasOwn(PACK.add?.items || {}, kind)) throw new Error(`Invalid weapon base/item: ${kind}`);
  const { base, ...rules } = def;
  return [kind, { extends: base, rules: weaponRuleOverrides(rules) }];
}));
// Holds fitted in the editor's hold preview (tools/editor/hold-preview.js,
// saved as weapon-holds.js): how far the body turns off the aim
// (visual.bodyTurn, rad; minus = to the holder's right) and, on a GLB gun,
// its model's size and where it sits, the hands and the muzzle (visual.model
// scale, at, grip, support, muzzle: metres on the held gun's node; the aim
// pose's), and its stand / move / aim poses (visual.poses,
// view/actors/weapon-hold-poses.js). Any
// weapon, a pack's too; the model's fields only where it (or what it
// extends) is a GLB gun. A row for a weapon that is not there is skipped.
const DEFS = { ...BASE_WEAPONS, ...PACK_WEAPONS };
const modelled = (kind) => Boolean(DEFS[kind]?.visual?.model || (DEFS[kind]?.extends && modelled(DEFS[kind].extends)));
for (const [kind, { bodyTurn, poses, elbows, hands, aimRaise, ...model }] of Object.entries(WEAPON_HOLDS)) {
  const def = DEFS[kind];
  if (!def) { console.warn(`weapon-holds.js: no weapon ${kind}`); continue; }
  def.visual = { ...def.visual, ...(bodyTurn !== undefined && { bodyTurn }), ...(aimRaise !== undefined && { aimRaise }), ...(poses && { poses }), ...(elbows && { elbows }), ...(hands && { hands }),
    ...(modelled(kind) && Object.keys(model).length && { model: { ...def.visual?.model, ...model } }) };
}
export { WEAPON_HOLDS };

const plain = (v) => v && typeof v === "object" && !Array.isArray(v);
function inherit(parent, own) {
  const out = { ...parent };
  for (const [key, value] of Object.entries(own))
    out[key] = plain(value) && plain(parent[key]) ? inherit(parent[key], value) : value;
  return out;
}
function freeze(v) {
  if (plain(v)) for (const value of Object.values(v)) freeze(value);
  return Object.freeze(v);
}
const resolved = {};
function resolve(kind) {
  if (resolved[kind]) return resolved[kind];
  const { extends: parent, ...own } = DEFS[kind];
  const from = parent ? resolve(parent) : { traits: TRAITS, family: kind };
  return (resolved[kind] = freeze(inherit(from, own)));
}

// kind -> { family, caliber, traits, rules, handling, recoil, item, visual }:
// base weapons in order, then the pack's.
export const WEAPONS = Object.freeze(Object.fromEntries(Object.keys(DEFS).map((kind) => [kind, resolve(kind)])));
// The base game's weapons (a pack's come with their own item).
export const BASE_WEAPON_KINDS = Object.freeze(Object.keys(BASE_WEAPONS));
// Enemies carry one of these instead of the Glock, rolled per raid (user
// 2026-11-06); the M1911 only since the PM became the Raging Bull (2026-11-09).
export const ENEMY_PISTOLS = Object.freeze(["tt33"]);
export const weaponFamily = (kind) => WEAPONS[kind]?.family || kind;
const KICK_PIXELS = { pistol: 2.5, smg: 2.2, carbine: 2.2, shotgun: 4.1, marksman: 3.5, slingshot: 1 };
export const shotPixels = kind => KICK_PIXELS[weaponFamily(kind)] ?? 2.5;
export const weaponTraits = (kind) => WEAPONS[kind]?.traits || TRAITS;
// One field of every weapon, by kind (e.g. weaponTable("handling")).
export const weaponTable = (field) =>
  Object.fromEntries(Object.entries(WEAPONS).filter(([, w]) => w[field] !== undefined).map(([kind, w]) => [kind, w[field]]));

// Melee weapons (the V slot; bare hands are ours, inventory/items.js), from
// Duckov's melee row: damage, attacks a second, reach (m), the strike's
// landing time (피해 발동 시간), armour piercing, crit rate and multiplier (a
// weak point strike crits). Duckov's bleed chance is kept but nothing reads it
// yet (enemies don't bleed). visual: the model (world/model-props.js id), the
// strike clip (and the part of it played) and where the right hand holds it (hand bone frame, body
// metres and radians).
export const MELEE_WEAPONS = Object.freeze({
  // Chopi's axe = 도끼 (Duckov's hand axe): https://escapefromduckov.net/ko/items/smallaxe
  // Both axes play the chop from 25% to the end, making contact near 57%.
  chopiAxe: freeze({
    rules: { damage: 27, rate: 1.25, reach: 1.55, land: 0.34, penetration: 1,
      critRate: 0.25, critMultiplier: 1.6, bleedChance: 0.2, moveSpeedMultiplier: 1 },
    item: { name: "쵸피의 도끼", weight: 0.96, price: 85, description: "쵸피의 손도끼.", rarity: "legendary" },
    visual: { model: "chopiAxe", action: "chop", clipFrom: 0.25, clipUntil: 1, hand: { position: [0.095, 0.12, 0.022], rotation: [-1.665, -0.615, 1.332] } },
  }),
  // Diana's axe: Chopi's hand axe with 대미지 30 (user 2026-11-27); the rest
  // stays the Duckov hand axe until the user gives its numbers.
  dianaAxe: freeze({
    rules: { damage: 30, rate: 1.25, reach: 1.55, land: 0.34, penetration: 1,
      critRate: 0.25, critMultiplier: 1.6, bleedChance: 0.2, moveSpeedMultiplier: 1 },
    item: { name: "디아나의 도끼", weight: 0.96, price: 85, description: "디아나의 도끼.", rarity: "legendary" },
    visual: { model: "dianaAxe", action: "chop", clipFrom: 0.25, clipUntil: 1, hand: { position: [0.095, 0.12, 0.022], rotation: [-1.665, -0.615, 1.332] } },
  }),
});
