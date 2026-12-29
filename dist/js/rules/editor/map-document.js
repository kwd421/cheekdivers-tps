import { CALLS } from '../../content/calls.js';
import { MAP_KINDS } from './map-kinds.js';
import { gridSize } from '../../engine/world/height-grid.js';
import { validPaint } from '../../engine/world/paint-grid.js';
const kinds = new Set(['room', 'wall', 'door', 'prop', 'crate', 'enemySpawn', 'exit', 'hint', 'hazard',
  'building', 'modelProp', 'row', 'block', 'loot', 'note', 'figure', 'road', 'clearing', 'bridge', 'landmark', 'river', 'pad']);
const clone = value => structuredClone(value);
export const MAP_IMPORT_LIMITS = Object.freeze({
  fileBytes: 1024 * 1024,
  jsonCharacters: 1024 * 1024,
  entities: 2000,
  // A generated Helldivers-2 field (content/maps/mapgen/hd2-field.js) is 600 m
  // across with a 1 m height grid (361,201 values). JSON text stays capped above.
  documentMembers: 500000,
  identifierCharacters: 128,
  pointsPerPath: 256,
  mapExtent: 600,
  indoorTexturePixels: 4 * 1024 * 1024,
  indoorRasterPixels: 8 * 1024 * 1024,
});
export const limitError = detail => new Error(`맵 JSON이 너무 큽니다 (${detail})`);
function assertDocumentBudget(value) {
  const seen = new WeakSet(), pending = [value];
  let members = 0, stringCharacters = 0;
  while (pending.length) {
    const current = pending.pop();
    if (typeof current === 'string') {
      stringCharacters += current.length;
      if (stringCharacters > MAP_IMPORT_LIMITS.jsonCharacters) throw limitError('문자열 총 길이 초과');
      continue;
    }
    if (!current || typeof current !== 'object') continue;
    if (seen.has(current)) throw new Error('맵 JSON에는 순환 참조를 사용할 수 없습니다');
    seen.add(current);
    const values = Array.isArray(current) ? current : Object.values(current);
    members += values.length;
    if (members > MAP_IMPORT_LIMITS.documentMembers) throw limitError('구조 복잡도 초과');
    for (const child of values) pending.push(child);
  }
}
const insideExtent = value => Number.isFinite(value) && Math.abs(value) <= MAP_IMPORT_LIMITS.mapExtent;
const validPoint = point => point && insideExtent(point.x) && insideExtent(point.z);
function assertIndoorTextureBudget(entities) {
  const rooms = entities.filter(entity => entity.kind === 'room').slice(0, 64);
  if (!rooms.length) return;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, rasterPixels = 0;
  for (const room of rooms) {
    const x0=Math.min(...room.rects.map(rect=>rect.x0)), x1=Math.max(...room.rects.map(rect=>rect.x1));
    const z0=Math.min(...room.rects.map(rect=>rect.z0)), z1=Math.max(...room.rects.map(rect=>rect.z1));
    const cx=(x0+x1)/2, cz=(z0+z1)/2;
    const worldX=room.x+Math.cos(room.rotation)*cx+Math.sin(room.rotation)*cz;
    const worldZ=room.z-Math.sin(room.rotation)*cx+Math.cos(room.rotation)*cz;
    const reach=Math.hypot(x1-x0,z1-z0)/2;
    const rasterSide=Math.ceil(reach*2/.2)+1;
    rasterPixels+=rasterSide*rasterSide;
    if (!Number.isSafeInteger(rasterPixels) || rasterPixels > MAP_IMPORT_LIMITS.indoorRasterPixels)
      throw limitError('실내 가시성 누적 작업량 초과');
    minX=Math.min(minX,worldX-reach); maxX=Math.max(maxX,worldX+reach);
    minZ=Math.min(minZ,worldZ-reach); maxZ=Math.max(maxZ,worldZ+reach);
  }
  const pixels=Math.ceil((maxX-minX)/.2)*Math.ceil((maxZ-minZ)/.2);
  if (!Number.isSafeInteger(pixels) || pixels > MAP_IMPORT_LIMITS.indoorTexturePixels)
    throw limitError('실내 가시성 텍스처 범위 초과');
}
// The fields MAP_KINDS lists: present when required, of their type when set.
const FIELD_CHECKS = {
  size: n => Number.isFinite(n) && n > 0 && n <= MAP_IMPORT_LIMITS.mapExtent,
  number: Number.isFinite,
  int: n => Number.isInteger(n) && n >= 0,
  line: v => typeof v === 'string' && v.length <= 200 && !/\n/.test(v),
  text: v => typeof v === 'string' && v.length <= 400,
  bool: v => typeof v === 'boolean',
  colour: v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v),
  model: v => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,40}$/.test(v),
  points: v => Array.isArray(v) && v.length <= MAP_IMPORT_LIMITS.pointsPerPath && v.every(validPoint),
  json: () => true,
};
function validSceneLook(look) {
  const h = look?.haze, depth = h?.depth;
  const fraction = v => Number.isFinite(v) && v >= 0 && v <= 1;
  const pair = v => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite);
  if (![look?.shadows, look?.midtones, look?.highlights, h?.color].every(FIELD_CHECKS.colour) ||
      ![look.strength, look.saturation].every(fraction) ||
      (h.opacity !== undefined && !fraction(h.opacity))) return false;
  if (look.air !== undefined) {
    const { fog, heightFog, mist, sky } = look.air ?? {};
    const triple = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
    if (sky !== undefined) {
      const { rise, deepen, glow, tint } = sky ?? {};
      if (!fraction(rise) || rise <= 0 || !fraction(deepen) || !pair(glow) || !fraction(glow[0]) ||
          glow[1] <= 0 || !triple(tint) || !tint.every(fraction)) return false;
    }
    if (!pair(fog) || fog[0] < 0 || fog[1] <= fog[0] ||
        !triple(heightFog) || !fraction(heightFog[1]) || !fraction(heightFog[2]) ||
        (mist !== undefined && (!triple(mist) || mist[1] < 1 || !fraction(mist[2])))) return false;
  }
  if (look.light !== undefined) {
    const { sky, bounce, strength, sun, lift, contrast, rigHighlights } = look.light ?? {};
    if (![sky, bounce].every(FIELD_CHECKS.colour) || ![strength, lift, contrast].every(fraction) ||
        (rigHighlights !== undefined && !fraction(rigHighlights)) ||
        !Number.isFinite(sun) || sun <= 0 || sun > 2) return false;
  }
  if (h.wind !== undefined) {
    if (!pair(h.wind)) return false;
    const speed = Math.hypot(...h.wind);
    return Number.isFinite(speed) && speed > 0 &&
      (h.coverage === undefined || fraction(h.coverage)) &&
      (h.light === undefined || (Number.isFinite(h.light) && h.light > 0 && h.light <= 3));
  }
  return fraction(h.edge) && pair(depth) && depth[1] > Math.max(0, depth[0]);
}
function checkFields(entity) {
  const kind = MAP_KINDS[entity.kind];
  for (const key of kind.required) if (entity[key] === undefined) throw new Error(`${entity.id}: ${key} 필요`);
  for (const [key, type] of Object.entries(kind.fields))
    if (entity[key] !== undefined && !FIELD_CHECKS[type](entity[key])) throw new Error(`${entity.id}: ${key} 오류`);
  if (kind.fields.points && entity.points && entity.points.length < 2) throw new Error(`${entity.id}: points 2개 이상`);
}
export function readMapDocument(value) {
  if (typeof value === 'string' && value.length > MAP_IMPORT_LIMITS.jsonCharacters)
    throw limitError('문서 길이 초과');
  const parsed = typeof value === 'string' ? JSON.parse(value) : value;
  assertDocumentBudget(parsed);
  const data = clone(parsed);
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('잘못된 맵 JSON');
  if (data.schemaVersion !== 1 || typeof data.id !== 'string' || !Array.isArray(data.entities))
    throw new Error('지원하지 않는 맵 JSON 형식');
  if (!data.id.length || data.id.length > MAP_IMPORT_LIMITS.identifierCharacters)
    throw new Error('잘못된 맵 ID');
  if (data.entities.length > MAP_IMPORT_LIMITS.entities) throw limitError('요소 수 초과');
  for (const key of ['width', 'depth', 'floorHeight'])
    if (!Number.isFinite(data[key]) || Math.abs(data[key]) > MAP_IMPORT_LIMITS.mapExtent ||
        (key !== 'floorHeight' && data[key] <= 0))
      throw new Error(`잘못된 맵 ${key}`);
  if (!validPoint(data.spawn))
    throw new Error('잘못된 플레이어 시작점');
  if ((data.cameraYaw !== undefined && !Number.isFinite(data.cameraYaw)) ||
      (data.spawn.dive !== undefined && typeof data.spawn.dive !== 'boolean') ||
      (data.spawn.rotation !== undefined && !Number.isFinite(data.spawn.rotation)))
    throw new Error('잘못된 시작 방향');
  if (data.supplySites !== undefined && (!Array.isArray(data.supplySites) || data.supplySites.length > 30 ||
      data.supplySites.some(p => !validPoint(p) || !Number.isFinite(p.rotation) || !CALLS[p.kind]?.restock ||
        (p.ammoOnly !== undefined && typeof p.ammoOnly !== 'boolean') ||
        Math.abs(p.x) > data.width / 2 || Math.abs(p.z) > data.depth / 2))) throw new Error('잘못된 보급 지점');
  const mission = data.mission;
  if ((mission?.requireTransmit !== undefined && (typeof mission.requireTransmit !== 'boolean' ||
      (mission.requireTransmit && (!mission.transmit || !validPoint(mission.objective))))) ||
      (mission?.second !== undefined && (!validPoint(mission.second?.objective) || !validPoint(mission.second.origin))) ||
      (mission?.seconds !== undefined && (!Number.isFinite(mission.seconds) || mission.seconds <= 0))) throw new Error('잘못된 임무 지점');
  if (data.startHealth !== undefined && (!Number.isFinite(data.startHealth) || data.startHealth <= 0)) throw new Error('잘못된 시작 체력');
  // "rooms": walls stand on the rooms' outlines (world/room-walls.js).
  if (data.walls !== undefined && data.walls !== 'rooms') throw new Error('잘못된 walls 설정');
  // surfaces / a room's floor and wall: #rrggbb colours (world/map-basement.js).
  const colour = value => value === undefined || (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value));
  // floorTexture / wallTexture: an id world/surface-textures.js may know.
  const textureId = value => value === undefined || (typeof value === 'string' && /^[a-z0-9_]{1,40}$/.test(value));
  const surfaceValue = ([key, value]) => key.endsWith('Texture') ? textureId(value) : colour(value);
  if (data.surfaces !== undefined && (typeof data.surfaces !== 'object' || !Object.entries(data.surfaces).every(surfaceValue)))
    throw new Error('잘못된 surfaces 색');
  // switches: toggles a test map shows on screen (rules/game/map-switches.js),
  // each an id or { id, on } with the state it starts in.
  const switchId = id => typeof id === 'string' && /^[a-z][a-zA-Z]{0,31}$/.test(id);
  if (data.switches !== undefined && !(Array.isArray(data.switches) && data.switches.length <= 8 &&
      data.switches.every(entry => switchId(entry) || (entry && typeof entry === 'object' && switchId(entry.id) &&
        (entry.on === undefined || typeof entry.on === 'boolean')))))
    throw new Error('잘못된 switches 설정');
  // fullSight: seen whole, no blind spots (view/game/player-vision.js).
  if (data.fullSight !== undefined && typeof data.fullSight !== 'boolean') throw new Error('잘못된 fullSight 설정');
  if (data.sunOffset !== undefined && (!Array.isArray(data.sunOffset) || data.sunOffset.length !== 3 ||
      !data.sunOffset.every(Number.isFinite) || data.sunOffset[1] <= 0 || Math.hypot(...data.sunOffset) > MAP_IMPORT_LIMITS.mapExtent))
    throw new Error('잘못된 sunOffset 설정');
  if (data.sceneLook !== undefined && !validSceneLook(data.sceneLook)) throw new Error('잘못된 sceneLook 설정');
  // terrain: an outdoor map's ground (colour, seed, tile) and its hand-shaped
  // height offsets (engine/world/height-grid.js), one per grid point.
  const heights = data.terrain?.heights;
  if (data.terrain !== undefined && (typeof data.terrain !== 'object' || Array.isArray(data.terrain) ||
      (heights !== undefined && !(heights && Number.isFinite(heights.step) && heights.step >= .5 && heights.step <= 16 &&
        Array.isArray(heights.values) && heights.values.every(v => Number.isFinite(v) && Math.abs(v) <= 64) &&
        heights.values.length === gridSize(data.width, data.depth, heights.step).cols * gridSize(data.width, data.depth, heights.step).rows))))
    throw new Error('잘못된 terrain 설정');
  // terrain.paint: its painted ground tiles (engine/world/paint-grid.js).
  if (data.terrain?.paint !== undefined && !validPaint(data.terrain.paint, data.width, data.depth)) throw new Error('잘못된 terrain.paint 설정');
  const packedBits = (bits, cells) => typeof bits === 'string' && bits.length === 4 * Math.ceil(cells / 24) &&
    /^[A-Za-z0-9+/]+={0,2}$/.test(bits) && atob(bits).length === Math.ceil(cells / 8);
  const walk = data.patrolWaves?.walk;
  if (walk !== undefined) {
    const { width, depth, bits, approach } = walk ?? {};
    if (!Number.isInteger(width) || !Number.isInteger(depth) || width !== data.width || depth !== data.depth ||
        !packedBits(bits, width * depth) ||
        (approach !== undefined && (!validPoint(approach) || !Number.isInteger(approach.radius) ||
          approach.radius <= 0 || !packedBits(approach.bits, (2 * approach.radius + 1) ** 2))))
      throw new Error('잘못된 patrolWaves.walk 설정');
  }
  const moisture = data.terrain?.moisture;
  if (moisture !== undefined) {
    const { step, values } = moisture ?? {};
    if (!(Number.isFinite(step) && step >= 1 && step <= Math.min(data.width, data.depth) &&
        Array.isArray(values) && values.every(v => Number.isFinite(v) && v >= 0 && v <= 100) &&
        values.length === gridSize(data.width, data.depth, step).cols * gridSize(data.width, data.depth, step).rows))
      throw new Error('잘못된 terrain.moisture 설정');
  }
  const grassInset = data.terrain?.grassInset;
  if (grassInset !== undefined && !(Number.isFinite(grassInset) && grassInset >= 0 && grassInset * 2 < Math.min(data.width, data.depth)))
    throw new Error('잘못된 terrain.grassInset 설정');
  const ids = new Set(), roomIds = new Set(data.entities
    .filter(entity => entity?.kind === 'room' && typeof entity.id === 'string')
    .map(entity => entity.id));
  for (const entity of data.entities) {
    if (!entity || typeof entity !== 'object') throw new Error('잘못된 맵 요소');
    if (!kinds.has(entity.kind) || typeof entity.id !== 'string' || !entity.id.length ||
        entity.id.length > MAP_IMPORT_LIMITS.identifierCharacters || ids.has(entity.id))
      throw new Error('중복 ID 또는 지원하지 않는 맵 요소');
    ids.add(entity.id);
    for (const key of ['x', 'z'])
      if (!insideExtent(entity[key])) throw new Error(`${entity.id}: ${key} 오류`);
    if (!Number.isFinite(entity.rotation)) throw new Error(`${entity.id}: rotation 오류`);
    if (entity.kind === 'room') {
      if (!Array.isArray(entity.rects) || !entity.rects.length || entity.rects.length > 16)
        throw new Error(`${entity.id}: 방 직사각형 오류`);
      if (!Number.isFinite(entity.h) || entity.h <= 0 || entity.h > MAP_IMPORT_LIMITS.mapExtent)
        throw new Error(`${entity.id}: 천장 높이 오류`);
      // open: rooms it meets without a wall between (an archway).
      if (entity.open !== undefined && !(Array.isArray(entity.open) && entity.open.every(id => roomIds.has(id))))
        throw new Error(`${entity.id}: open 오류`);
      for (const r of entity.rects)
        if (![r.x0,r.x1,r.z0,r.z1].every(insideExtent) || r.x0 >= r.x1 || r.z0 >= r.z1 ||
            r.x1-r.x0 > MAP_IMPORT_LIMITS.mapExtent || r.z1-r.z0 > MAP_IMPORT_LIMITS.mapExtent)
          throw new Error(`${entity.id}: 방 경계 오류`);
    } else if (entity.kind === 'hint') {
      if (typeof entity.text !== 'string' || !entity.text.length ||
          ![entity.w,entity.d].every(n => Number.isFinite(n) && n > 0 && n <= 32))
        throw new Error(`${entity.id}: 바닥 안내 오류`);
    }
    if (entity.kind === 'hazard' && (!validPoint(entity.checkpoint) || typeof entity.unlessRolling !== 'boolean')) throw new Error(`${entity.id}: 위험 구간 오류`);
    if (entity.spawnPoints !== undefined && (!Array.isArray(entity.spawnPoints) || !entity.spawnPoints.length ||
        entity.spawnPoints.length > MAP_IMPORT_LIMITS.pointsPerPath ||
        entity.spawnPoints.some(point => !validPoint(point)) ||
        (entity.countMax ?? entity.count ?? 1) > entity.spawnPoints.length))
      throw new Error(`${entity.id} 스폰 지점이 잘못되었습니다`);
    if (entity.patrol !== undefined && (!Array.isArray(entity.patrol) ||
        entity.patrol.length > MAP_IMPORT_LIMITS.pointsPerPath ||
        entity.patrol.some(point => !validPoint(point))))
      throw new Error(`${entity.id}: 순찰 좌표 오류`);
    if (entity.y !== undefined && !insideExtent(entity.y)) throw new Error(`${entity.id}: 높이 오류`);
    if (entity.roomId !== undefined && (typeof entity.roomId !== 'string' ||
        entity.roomId.length > MAP_IMPORT_LIMITS.identifierCharacters || !roomIds.has(entity.roomId)))
      throw new Error(`${entity.id}: 존재하지 않는 방`);
    if (entity.items !== undefined && (!Array.isArray(entity.items) || entity.items.length > 25 ||
        entity.items.some(([kind, count]) => typeof kind !== 'string' || !Number.isInteger(count) || count < 1)))
      throw new Error(`${entity.id}: 상자 내용물 오류`);
    // station: a shelter interaction point's id; note: the line F reads there.
    if (entity.station !== undefined && (typeof entity.station !== 'string' || !/^[a-z][a-z-]{0,31}$/.test(entity.station) || typeof entity.name !== 'string'))
      throw new Error(`${entity.id}: 설비 오류`);
    if (entity.note !== undefined && (typeof entity.note !== 'string' || !entity.note.length || entity.note.length > 200 || typeof entity.name !== 'string'))
      throw new Error(`${entity.id}: 단서 문구 오류`);
    if (entity.kind === 'door' && !entity.roomId) throw new Error(`${entity.id}: 문 소유 방 필요`);
    if (entity.kind === 'door' && entity.shape !== undefined && (entity.shape !== 'arch' || entity.h <= entity.w / 2))
      throw new Error(`${entity.id}: 문 모양 오류`);
    // link: F at the door takes the player to the other door with that link
    // (rules/game/linked-doors.js); interior: a room reached only that way.
    if (entity.kind === 'door' && entity.link !== undefined && !(typeof entity.link === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(entity.link)))
      throw new Error(`${entity.id}: 연결 문 오류`);
    if (entity.kind === 'room' && entity.interior !== undefined && typeof entity.interior !== 'boolean')
      throw new Error(`${entity.id}: interior 오류`);
    if (entity.kind === 'room' && !(colour(entity.floor) && colour(entity.wall) && textureId(entity.floorTexture) && textureId(entity.wallTexture)))
      throw new Error(`${entity.id}: 방 색 오류`);
    if (entity.kind === 'enemySpawn' && entity.count !== undefined &&
        (!Number.isInteger(entity.count) || entity.count < 0)) throw new Error(`${entity.id}: 적 수 오류`);
    // roles: each enemy rolls one of these; reserve: rounds carried besides the
    // magazine; spacing / clearance: metres apart and from the player's start.
    if (entity.kind === 'enemySpawn' && entity.roles !== undefined && !(Array.isArray(entity.roles) &&
        entity.roles.length && entity.roles.length <= 16 && entity.roles.every(role => typeof role === 'string' && /^[a-zA-Z]{1,32}$/.test(role))))
      throw new Error(`${entity.id}: 적 역할 오류`);
    for (const key of ['reserve', 'spacing', 'clearance'])
      if (entity.kind === 'enemySpawn' && entity[key] !== undefined && !(Number.isFinite(entity[key]) && entity[key] >= 0 && entity[key] <= 1000))
        throw new Error(`${entity.id}: ${key} 오류`);
    // Optional upper bound: the group spawns count..countMax enemies per raid.
    if (entity.kind === 'enemySpawn' && entity.countMax !== undefined &&
        (!Number.isInteger(entity.countMax) || entity.countMax < (entity.count ?? 1)))
      throw new Error(`${entity.id}: 최대 적 수 오류`);
    checkFields(entity);
  }
  // Fields with patrol routes now place 77 guards and four groups of 12.
  const spawnLimit = walk ? 128 : 120;
  if (data.entities.filter(e => e.kind === 'enemySpawn').reduce((n,e) => n+(e.countMax??e.count??1),0) > spawnLimit)
    throw new Error(`편집용 적 스폰 상한은 ${spawnLimit}명입니다`);
  assertIndoorTextureBudget(data.entities);
  return data;
}
