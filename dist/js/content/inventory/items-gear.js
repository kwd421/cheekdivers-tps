// Item definitions: armour, medical items, throwables, worn gear, backpacks,
// materials and quest items.
import { MEDKITS, BANDAGE_HEAL } from "../combat/vitals.js";
import { FIRE } from "../simulation/burn.js";
import { item } from "./item-def.js";
const marshmallow = (name, kind, weight, value, rarity) => {
  const kit = MEDKITS[kind];
  const healDescription = `한 번에 체력 ${kit.heal} 회복(내구도 ${kit.healCost})`;
  return item(name, [2, 1], weight, value, "medical",
    `${healDescription}, 쓰라림도 가라앉힘(${kit.cureCost}).`,
    { stack: 1, secure: true, rarity, durability: kit.durability, kit, wear: "bite",
      healDescription: `${healDescription}.` });
};

// Armour has ranks 1-4 (armorClass = Duckov 방어도; simulation/armor.js;
// user, 2026-11-02). Rank colours (user: grey, green, blue, purple): grey,
// blue and purple are the UI kit's common, uncommon and rare tones; green has
// no source yet.
export const ARMOR_RANK_COLORS = ["#717e8b", "#3f9a4a", "#336fcb", "#8431a3"];
export const armorColor = (def) => ARMOR_RANK_COLORS[def?.armorClass - 1] ?? null;

export const GEAR_ITEMS = {
  heavyVest: item(
    "방탄복 랭크2",
    [1, 1],
    5.2,
    650,
    "armor",
    "무겁지만 단단한 조끼.",
    { slot: "vest", armorClass: 2, rarity: "rare" },
  ),
  // Level 3 body armour. Size, weight and price copy the heavy
  // vest until they get their own values.
  tacticalSuit: item(
    "방탄복 랭크3",
    [1, 1],
    5.2,
    650,
    "armor",
    "한 번 입으면 은퇴할 수 없다. 전설의 암살자가 로마의 재단사에게 맞춰 입었다고 전해지는 정장. 안감에 숨긴 세라믹 판이 총알을 받아 낸다. 아픈 건 어쩔 수 없다.",
    { slot: "vest", armorClass: 3, rarity: "legendary" },
  ),
  heavyHelmet: item(
    "헬멧 랭크2",
    [1, 1],
    2.1,
    380,
    "armor",
    "단단한 헬멧.",
    { slot: "helmet", armorClass: 2, rarity: "rare" },
  ),
  // Level 3 helmet: Duckov SWAT Helmet (특공대 헬멧, Head Armor +3) weight and
  // value (https://escapefromduckov.net/ko/items/helmatlv3).
  // Size copies the heavy helmet until it gets its own.
  swatHelmet: item(
    "헬멧 랭크3",
    [1, 1],
    1.2,
    1183,
    "armor",
    "기본적인 방탄 성능을 갖추고 있다.",
    { slot: "helmet", armorClass: 3, rarity: "legendary" },
  ),
  // Armour Lv4: Duckov armorlv4 and helmatlv4 weights, values and 방어도
  // (https://escapefromduckov.net/ko/items/armorlv4). Size copies the heavy
  // vest and helmet.
  // Armour is named 방탄복/헬멧 랭크N (rank = 방어도) for now.
  armorVest4: item("방탄복 랭크4", [1, 1], 4.29, 3316, "armor", "몸통 피격을 막는다.",
    { slot: "vest", armorClass: 4, rarity: "legendary" }),
  sightHelmet: item("헬멧 랭크4", [1, 1], 1.44, 2551, "armor", "머리 피격을 막는다.",
    { slot: "helmet", armorClass: 4, rarity: "legendary" }),
  powder: item(
    "탄약 화약",
    [1, 1],
    0.12,
    35,
    "material",
    "철갑탄 제작 재료.",
    { stack: 5, rarity: "uncommon" },
  ),
  // 마시멜로 = Duckov 구급상자, use and durability in combat/vitals.js MEDKITS:
  // 하급 = 소형 (firstaidkit-s: weight 0.5, value 206, quality 2), 중급 = 중형
  // (-m: 0.75, 807, quality 3), 상급 = 대형 (-l: 1.2, 1322, quality 4); stack 1.
  // 중급·상급 are defined only, not yet dropped or sold (user, 2026-11-07).
  medkit: marshmallow("하급 마시멜로", "medkit", 0.5, 206, "uncommon"),
  medkitM: marshmallow("중급 마시멜로", "medkitM", 0.75, 807, "rare"),
  medkitL: marshmallow("상급 마시멜로", "medkitL", 1.2, 1322, "legendary"),
  marshmallowBite: item("마시멜로", [1, 1], 0.1, 0, "medical", "하나 먹으면 체력을 모두 회복.",
    { stack: 4, secure: true, rarity: "uncommon", kit: MEDKITS.marshmallowBite, healDescription: "체력 모두 회복." }),
  bandage: item(
    "부들 천",
    [1, 1],
    0.08,
    25,
    "medical",
    `쓰라림이면 가라앉히고, 아니면 체력 ${BANDAGE_HEAL} 회복.`,
    { stack: 5, secure: true, healDescription: `체력 ${BANDAGE_HEAL} 회복.` },
  ),
  grenade: item(
    "폭발 머핀",
    [1, 1],
    0.4,
    60,
    "gear",
    "G나 퀵슬롯으로 꺼내고, 좌클릭을 누르면 조준, 떼면 투척. 2.6초 뒤 폭발.",
    { stack: 3, throwable: "blast" },
  ),
  "fire-grenade": item(
    "마리의 특제 폭탄",
    [1, 1],
    0.4,
    70,
    "gear",
    `떨어진 자리에 ${FIRE.seconds}초간 불. 불 속에 오래 있으면 나와서도 탑니다.`,
    { stack: 3, throwable: "fire" },
  ),
  // Weight and price not set yet (user, 2026-10-27): the training range
  // hands it out only.
  // Experiment field. Equipped as an accessory it stays on; a shot or throw opens
  // a short gap. Charge and timing live in combat/holtzman-rules.js.
  holtzman: item(
    "홀츠만 쉴드",
    [2, 2],
    1.4,
    0,
    "gear",
    "근접 공격 말고는 받는 대미지만큼 닳고, 깨지면 5초 뒤 다시 차며, 쏘거나 던지면 잠깐 꺼진다.",
    { holtzman: true, slot: "accessory" },
  ),
  cardboardBox: item(
    "골판지 상자",
    [1, 1],
    0,
    0,
    "gear",
    "쓰고 가만히 있으면 적 눈에 띄지 않습니다. 움직이면 들킵니다.",
    { hide: true },
  ),
  // Test item: quick slot 8 toggles the fluid dissolve on the player.
  fluidDissolve: item(
    "디졸브 테스트",
    [1, 1],
    0,
    0,
    "gear",
    "쓰면 녹아 사라집니다. 다시 쓰면 나타납니다.",
    { dissolve: true },
  ),
  helmet: item(
    "헬멧 랭크1",
    [2, 2],
    1.2,
    140,
    "armor",
    "머리 피격을 막는다.",
    { slot: "helmet", armorClass: 1 },
  ),
  vest: item(
    "골판지 갑옷",
    [3, 3],
    3.1,
    240,
    "armor",
    "몸통 피격을 막는다.",
    { slot: "vest", armorClass: 1 },
  ),
  // Backpacks: Duckov Lv1-3 (Cosmetic Pouch, School Bag, Travel Bag) names,
  // weights, prices and Max Weight bonus (+5/+10/+15 kg,
  // https://escapefromduckov.net/items/backpacklv1..3); the slots they add
  // (+10/+15/+20) are REEDLINE's.
  backpack: item(
    "화장품 파우치",
    [3, 3],
    0.45,
    87,
    "gear",
    "립스틱과 화장품 몇 개 들어갈 만한 공간. 소지품 20칸.",
    { slot: "backpack", bagRows: 4, maxWeight: 5 },
  ),
  schoolBag: item(
    "책가방",
    [3, 3],
    1.08,
    338,
    "gear",
    "숙제 공책을 잔뜩 넣을 수 있다. 소지품 25칸.",
    { slot: "backpack", bagRows: 5, maxWeight: 10, rarity: "uncommon" },
  ),
  travelBag: item(
    "여행 가방",
    [3, 3],
    2.21,
    995,
    "gear",
    "여행에 딱 맞는 다용도 가방. 소지품 30칸.",
    { slot: "backpack", bagRows: 6, maxWeight: 15, rarity: "rare" },
  ),
  wood: item(
    "말랑한 나무",
    [2, 1],
    0.65,
    15,
    "material",
    "남쪽 목교 수리 재료.",
    { stack: 3 },
  ),
  scrap: item(
    "스륵스륵 철가루",
    [1, 1],
    0.18,
    9,
    "material",
    "수리·제작 재료.",
    { stack: 10 },
  ),
  wire: item(
    "구비구비 철사",
    [1, 1],
    0.12,
    18,
    "material",
    "무전 부품 재료.",
    { stack: 5, secure: true },
  ),
  circuit: item(
    "조각조각 기판",
    [1, 1],
    0.09,
    45,
    "material",
    "무전 장치·거점 설비 재료.",
    { stack: 5, secure: true, rarity: "uncommon" },
  ),
  tools: item(
    "정비 공구",
    [2, 1],
    1.1,
    80,
    "material",
    "수리대·교량 복구 재료.",
    { rarity: "uncommon" },
  ),
  plate: item(
    "강철 판금",
    [2, 2],
    2.1,
    42,
    "material",
    "수리대 제작 재료.",
  ),
  battery: item(
    "배터리 팩",
    [2, 2],
    3.5,
    120,
    "material",
    "화물역 차량 출구·발전기용.",
    { rarity: "uncommon" },
  ),
  fuel: item(
    "연료통",
    [2, 2],
    2.8,
    110,
    "material",
    "중계항 선박 출구용 연료.",
    { rarity: "uncommon" },
  ),
  medicine: item(
    "소독 약품",
    [1, 1],
    0.2,
    32,
    "material",
    "마시멜로 제작 재료.",
    { stack: 3, secure: true },
  ),
  filter: item(
    "정수 필터",
    [1, 1],
    0.15,
    40,
    "material",
    "정수 설비 재료.",
    { stack: 3, secure: true },
  ),
  relic: item(
    "옛 항로 나침반",
    [1, 2],
    0.3,
    210,
    "valuable",
    "고가 수집품. 판매용.",
    { rarity: "rare" },
  ),
  "clinic-key": item(
    "약품실 열쇠",
    [1, 1],
    0.02,
    60,
    "key",
    "진료소 약품실 열쇠. 써도 남음.",
    { secure: true, rarity: "rare" },
  ),
  manifest: item(
    "수송 장부",
    [2, 1],
    0.3,
    100,
    "quest",
    "임무 물품. 살아서 반출.",
    { rarity: "quest" },
  ),
  // 털부락's evidence sample (원작: 가끔 한두 캔에 흰 돌이 섞임). No use, no buff.
  // Weight and price are 수송 장부's (manifest) until the item gets its own.
  whiteStoneCan: item(
    "흰 돌 든 사료 캔",
    [1, 1],
    0.3,
    100,
    "quest",
    "흰 돌이 섞인 사료 캔. 조사용 표본입니다.",
    { rarity: "quest" },
  ),
  // The hidden boss's surrender (user plan): his house deed. No use yet;
  // weight and price trial.
  houseDeed: item(
    "집문서",
    [1, 1],
    0.1,
    100,
    "quest",
    "대표가 항복하며 내놓은 집문서입니다.",
    { rarity: "quest" },
  ),
  transmitter: item(
    "송신 모듈",
    [1, 2],
    0.6,
    130,
    "quest",
    "임무 물품. 화물역 중계기 부품.",
    { rarity: "quest" },
  ),
  serum: item(
    "냉장 혈청",
    [2, 1],
    0.4,
    160,
    "quest",
    "임무 물품. 약품실 혈청.",
    { rarity: "quest" },
  ),
  data: item(
    "구조 좌표 기록",
    [1, 1],
    0.05,
    200,
    "quest",
    "임무 물품. 마지막 수송 기록.",
    { rarity: "quest" },
  ),
};
