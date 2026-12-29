// Item definitions: weapon kits and parts, mods, quest tags, guns and ammunition.
import { item } from "./item-def.js";
import { BASE_WEAPON_KINDS, WEAPONS, MELEE_WEAPONS } from "../weapons.js";

// The guns' items, from their definitions (content/weapons.js).
const GUN_ITEMS = Object.fromEntries(BASE_WEAPON_KINDS.map((kind) => {
  const { name, size, weight, price, description, ...extra } = WEAPONS[kind].item;
  return [kind, item(name, size, weight, price, "weapon", description, { ...extra, ammo: WEAPONS[kind].caliber })];
}));
// Melee weapons go in the V slot.
const MELEE_ITEMS = Object.fromEntries(Object.entries(MELEE_WEAPONS).map(([kind, { item: def }]) => {
  const { name, size, weight, price, description, ...extra } = def;
  return [kind, item(name, size, weight, price, "melee", description, { ...extra, slot: "melee" })];
}));

export const WEAPON_ITEMS = {
  autoKitMarksman: item(
    "지정사수총 자동화 모듈",
    [1, 1],
    0.25,
    240,
    "attachment",
    "지정사수총 연사 개조. 장탄 +2, 조준 퍼짐 -15%, 한 발 피해 -15%.",
    { rarity: "rare", secure: true },
  ),
  weaponParts: item(
    "총기 부속 재료",
    [1, 1],
    0.08,
    30,
    "material",
    "총기·부품 분해로 얻는 재료. 부착물 제작용.",
    { stack: 10 },
  ),
  blueprintSuppressor: item(
    "소음기 제작 도면",
    [1, 1],
    0.03,
    95,
    "blueprint",
    "연구하면 권총·소총 소음기 제작 가능.",
    { secure: true, rarity: "rare" },
  ),
  blueprintMagazine: item(
    "탄창 제작 도면",
    [1, 1],
    0.03,
    80,
    "blueprint",
    "연구하면 확장·신속 탄창 제작 가능.",
    { secure: true, rarity: "rare" },
  ),
  blueprintOptic: item(
    "광학 부품 도면",
    [1, 1],
    0.03,
    110,
    "blueprint",
    "연구하면 반사식 조준기 제작 가능.",
    { secure: true, rarity: "rare" },
  ),
  suppressorLight: item(
    "권총 소음기",
    [1, 1],
    0.18,
    140,
    "attachment",
    "신형 권총·기관단총용. 소리 범위 -65%, 사거리 -10%, 반동 +4%.",
    { rarity: "uncommon", secure: true },
  ),
  suppressorRifle: item(
    "소총 소음기",
    [1, 1],
    0.32,
    230,
    "attachment",
    "소총·지정사수총용. 소리 범위 -65%, 사거리 -10%, 반동 +4%.",
    { rarity: "uncommon", secure: true },
  ),
  reflexSight: item(
    "반사식 조준기",
    [1, 1],
    0.16,
    180,
    "attachment",
    "신형 권총·기관단총·소총·산탄총용. 조준 퍼짐 -28%, 조준 전환 +12%.",
    { rarity: "uncommon", secure: true },
  ),
  extendedMag9: item(
    "신형 권총 확장 탄창",
    [1, 1],
    0.14,
    100,
    "attachment",
    "신형 권총용. 장탄 +6, 재장전 +12%, 조준 전환 +15%.",
    { rarity: "uncommon", secure: true },
  ),
  quickMag9: item(
    "신형 권총 신속 탄창",
    [1, 1],
    0.11000000000000001,
    120,
    "attachment",
    "신형 권총용. 재장전 -25%, 조준 전환 -8%.",
    { rarity: "uncommon", secure: true },
  ),
  extendedMagRifle: item(
    "소총 확장 탄창",
    [1, 1],
    0.22,
    150,
    "attachment",
    "소총용. 장탄 +10, 재장전 +12%, 조준 전환 +15%.",
    { rarity: "uncommon", secure: true },
  ),
  quickMagRifle: item(
    "소총 신속 탄창",
    [1, 1],
    0.19,
    170,
    "attachment",
    "소총용. 재장전 -25%, 조준 전환 -8%.",
    { rarity: "uncommon", secure: true },
  ),
  extendedMagHeavy: item(
    "지정사수총 확장 탄창",
    [1, 1],
    0.24,
    180,
    "attachment",
    "지정사수총용. 장탄 +4, 재장전 +12%, 조준 전환 +15%.",
    { rarity: "uncommon", secure: true },
  ),
  quickMagHeavy: item(
    "지정사수총 신속 탄창",
    [1, 1],
    0.21,
    200,
    "attachment",
    "지정사수총용. 재장전 -25%, 조준 전환 -8%.",
    { rarity: "uncommon", secure: true },
  ),
  foremanTag: item(
    "쇠부리의 작업 인장",
    [1, 1],
    0.12,
    260,
    "valuable",
    "벌목반장의 인장. 판매용.",
    { rarity: "rare", secure: true },
  ),
  signalBadge: item(
    "검문대장의 무전 배지",
    [1, 1],
    0.15,
    310,
    "valuable",
    "검문대장의 경비대 배지. 판매용.",
    { rarity: "rare", secure: true },
  ),
  ...GUN_ITEMS,
  ...MELEE_ITEMS,
  // Gun ammo stacks to 100 (user 2026-11-06; was 300).
  // Candy prices: our normal price times Duckov's value ratio within the
  // calibre (S 30/150/900/2520, AR 30/210/1290/3600, L 60/360/2250/6300,
  // SHT 60/420/2580/7200 for rusted/normal/AP/advanced AP), at least 1.
  ammo9Rusted: item("권총 마카롱", [1, 1], 0.012, 1, "ammo", "권총·기관단총 마카롱.", { stack: 100 }),
  ammo9: item("권총 왕사탕", [1, 1], 0.012, 3, "ammo", "권총·기관단총 왕사탕.", { stack: 100 }),
  ammo9AP: item("권총 별사탕", [1, 1], 0.012, 18, "ammo", "권총·기관단총 별사탕.", { stack: 100, rarity: "uncommon" }),
  ammo9Elite: item("권총 돌사탕", [1, 1], 0.012, 50, "ammo", "권총·기관단총 돌사탕.", { stack: 100, rarity: "rare" }),
  ammoRifleRusted: item("소총 마카롱", [1, 1], 0.018, 1, "ammo", "소총 마카롱.", { stack: 100 }),
  ammoRifle: item("소총 왕사탕", [1, 1], 0.018, 5, "ammo", "소총 왕사탕.", { stack: 100 }),
  ammoRifleAP: item("소총 별사탕", [1, 1], 0.018, 31, "ammo", "소총 별사탕.", { stack: 100, rarity: "uncommon" }),
  ammoRifleElite: item("소총 돌사탕", [1, 1], 0.018, 86, "ammo", "소총 돌사탕.", { stack: 100, rarity: "rare" }),
  ammoHeavyRusted: item("정밀 소총 마카롱", [1, 1], 0.026, 1, "ammo", "지정사수총 마카롱.", { stack: 100 }),
  ammoHeavy: item("정밀 소총 왕사탕", [1, 1], 0.026, 8, "ammo", "지정사수총 왕사탕.", { stack: 100 }),
  ammoHeavyAP: item("정밀 소총 별사탕", [1, 1], 0.026, 50, "ammo", "지정사수총 별사탕.", { stack: 100, rarity: "uncommon" }),
  ammoHeavyElite: item("정밀 소총 돌사탕", [1, 1], 0.026, 140, "ammo", "지정사수총 돌사탕.", { stack: 100, rarity: "rare" }),
  shellRusted: item("산탄 마카롱", [1, 1], 0.044, 1, "ammo", "산탄총 마카롱.", { stack: 100 }),
  shell: item("산탄 왕사탕", [1, 1], 0.044, 10, "ammo", "산탄총 왕사탕.", { stack: 100 }),
  shellAP: item("산탄 별사탕", [1, 1], 0.044, 61, "ammo", "산탄총 별사탕.", { stack: 100, rarity: "uncommon" }),
  pebble: item("짱돌", [1, 1], 0.02, 1, "ammo", "버터 새총 짱돌.", { stack: 300 }),
  shellElite: item("산탄 돌사탕", [1, 1], 0.044, 171, "ammo", "산탄총 돌사탕.", { stack: 100, rarity: "rare" }),
};
