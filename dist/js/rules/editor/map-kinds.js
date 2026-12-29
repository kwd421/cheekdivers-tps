// Every map-document element kind: its fields (types for the editor's property
// panel and the document check), the fields it must have, its palette label, a
// one-line hint and
// what a newly placed one starts with. Points in `add` are metres from where it
// is placed. Field types: size (> 0 m), number, int (>= 0), line (one-line
// text), text (several lines), bool, colour (#rrggbb), model (a model prop id),
// points ([{x,z}]), json (anything; checked by the kind's own rules).
// Exit requires: what a repair/powered exit takes ({ wood: 2 }); loot lift:
// metres above the ground; a damaged bridge is mended in the raid.
// single: a map has one (the river): it is shaped, not placed again, unless
// the map's registry entry lists the kind in `many` (an open field: every
// river is a water line, deep or shallow: waded).
// own: what it draws is its own objects only, so a builder that takes
// { only: ids } (the outdoor ones) can build it alone and the editor swaps it in.
// fixed: the map decides where it stands (a bridge spans the river where it
// crosses; on an open field it stands where placed and reaches dry ground),
// so its preview is centred under the pointer.
const ROOM_FIELDS = { roomId: "line" };
const BOX = { w: "size", d: "size", h: "size" };
export const MAP_KINDS = {
  // Document maps (view/world/map-basement.js).
  room: {
    label: "방", hint: "벽으로 둘러싸인 방", required: ["rects", "h"],
    fields: { name: "line", h: "size", rects: "json", light: "line", floor: "colour", wall: "colour",
      floorTexture: "line", wallTexture: "line", open: "json", interior: "bool", showSound: "bool", outdoor: "bool", stage: "line" },
    add: { name: "", h: 3, rects: [{ x0: -3, x1: 3, z0: -3, z1: 3 }] },
  },
  wall: { label: "벽", hint: "길을 막는 벽", required: ["w", "d", "h"], fields: { ...BOX, ...ROOM_FIELDS, faceRooms: "json" }, add: { w: 4, d: 0.2, h: 3 } },
  door: {
    label: "문", hint: "방과 방을 잇는 문", required: ["w", "d", "h", "roomId"],
    fields: { ...BOX, ...ROOM_FIELDS, motion: "line", keyId: "line", model: "model", shape: "line", modelSize: "json", link: "line" },
    add: { w: 1.2, d: 0.15, h: 2.2 },
  },
  prop: {
    label: "소품", hint: "가구 같은 물건", required: ["w", "d", "h"],
    fields: { ...BOX, y: "number", ...ROOM_FIELDS, model: "model", collision: "bool", breakable: "json", walkableTop: "bool",
      station: "line", name: "line", note: "text", footprintKind: "line" },
    add: { w: 1, d: 1, h: 1 },
  },
  crate: {
    label: "상자", hint: "뒤지면 물건이 나오는 상자", required: ["w", "d", "h"],
    fields: { ...BOX, ...ROOM_FIELDS, name: "line", items: "json", keyId: "line", model: "model", searchable: "bool" },
    add: { w: 0.8, d: 0.6, h: 0.6, name: "상자" },
  },
  hint: { label: "바닥 글", hint: "바닥에 쓰는 안내 글", required: ["text", "w", "d"], fields: { text: "text", w: "size", d: "size", art: "line", ...ROOM_FIELDS }, add: { text: "안내", w: 2, d: 1 } },
  hazard: { label: "위험 구간", required: ["w", "d", "h"], fields: { ...BOX, checkpoint: "json", unlessRolling: "bool" } },
  // Both: an enemy group (one enemy per `count`) and a free exit.
  enemySpawn: {
    own: true, label: "적", hint: "적이 나오는 곳과 도는 길", required: [],
    fields: { role: "line", group: "line", count: "int", countMax: "int", patrol: "points", spawnPoints: "points", chance: "number",
      roles: "json", reserve: "number", spacing: "number", clearance: "number", profile: "json", ...ROOM_FIELDS },
    add: { role: "scav", count: 1, patrol: [{ x: 0, z: 0 }, { x: 4, z: 0 }] },
  },
  exit: { own: true, label: "탈출구", hint: "여기 서면 탈출합니다", required: [], fields: { name: "line", type: "line", radius: "number", requires: "json" },
    add: { name: "탈출구", type: "free" } },
  // Outdoor layouts (rules/world/outdoor-document.js).
  building: {
    own: true, label: "건물", hint: "들어갈 수 있는 건물", required: ["w", "d"],
    fields: { name: "line", w: "size", d: "size", h: "size", type: "line", color: "colour", roofColor: "colour",
      furnishings: "bool", backDoor: "bool", link: "line", extract: "bool" },
    add: { w: 8, d: 8, type: "burrow", color: "#e9cd66", roofColor: "#7d8a2f", name: "" },
  },
  modelProp: { own: true, label: "모델 소품", hint: "모델 하나를 놓습니다", required: ["model"], fields: { model: "model" }, add: { model: "bench" } },
  row: { own: true, label: "줄 소품", hint: "두 점 사이에 줄지어 놓습니다", required: ["model", "step", "points"], fields: { model: "model", step: "size", points: "points" },
    add: { model: "stakeFence", step: 2.4, points: [{ x: 0, z: 0 }, { x: 8, z: 0 }] } },
  // look: logs, cliff; on an open field also wall, container (color: its own),
  // woods (trees seeded inside it; no box collider, each tree its own),
  // sandbags (a sandbag wall: cover) and fence (along w: seen and shot through).
  block: { own: true, label: "덩어리", hint: "시야를 가리는 더미", required: ["w", "d", "height", "look"], fields: { w: "size", d: "size", height: "size", look: "line", color: "colour", breakable: "json" },
    add: { w: 4, d: 4, height: 3, look: "logs" } },
  loot: {
    own: true, label: "전리품", hint: "뒤지면 물건이 나오는 곳", required: ["table", "container"],
    fields: { name: "line", table: "line", container: "line", floor: "bool", lift: "number", model: "model", bare: "bool", firstFind: "json" },
    add: { table: "supplies", container: "wood", name: "상자" },
  },
  note: { own: true, label: "쪽지", hint: "읽을 수 있는 글", required: ["name", "text"], fields: { name: "line", text: "text", floor: "bool", talk: "bool", offers: "json" },
    add: { name: "쪽지", text: "내용" } },
  figure: { own: true, label: "인물", hint: "서 있는 인물", required: ["figure"], fields: { figure: "line" }, add: { figure: "tig" } },
  road: { own: true, label: "길", hint: "점을 이어 만드는 길", required: ["w", "points"], fields: { w: "size", tile: "line", color: "colour", points: "points" },
    add: { w: 2.5, points: [{ x: 0, z: 0 }, { x: 10, z: 0 }] } },
  river: { single: true, label: "강", hint: "강줄기", required: ["w", "water", "points"], fields: { w: "size", water: "size", shallow: "bool", tile: "line", color: "colour", points: "points" },
    add: { w: 14, water: 10, tile: "tile_riverbank", color: "#706e54", points: [{ x: 0, z: -20 }, { x: 0, z: 20 }] } },
  // Worn ground: a packed tile, no grass tufts.
  pad: { own: true, label: "다진 땅", hint: "풀이 없는 맨땅", required: ["w", "d"], fields: { w: "size", d: "size", tile: "line" }, add: { w: 10, d: 10, tile: "tile_yard_packed" } },
  clearing: { own: true, label: "빈터", hint: "나무가 자라지 않는 곳", required: ["r"], fields: { r: "size" }, add: { r: 6 } },
  bridge: { own: true, fixed: true, label: "다리", hint: "강을 건너는 다리", required: ["name"], fields: { name: "line", stone: "bool", length: "size", damaged: "bool" }, add: { name: "다리" } },
  landmark: { own: true, label: "표지", hint: "지도에 뜨는 이름", required: ["name", "type"], fields: { name: "line", type: "line" }, add: { name: "표지", type: "landmark" } },
};
// The kinds each kind of map builds from (its palette).
export const INDOOR_KINDS = ["room", "wall", "door", "prop", "crate", "enemySpawn", "exit", "hint"];
export const FIELD_KINDS = ["building", "modelProp", "row", "block", "loot", "road", "river", "pad", "clearing", "bridge", "landmark", "enemySpawn", "exit"];
export const OUTDOOR_KINDS = ["building", "modelProp", "row", "block", "loot", "note", "figure", "road", "river", "pad", "clearing",
  "bridge", "landmark", "enemySpawn", "exit"];
