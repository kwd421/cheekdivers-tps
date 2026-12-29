import { encodeValue, decodeValue } from "../../engine/world/recipes.js";

// Raid world data (card W5): everything the world queries read (WorldQuery
// floorAt / canStand / resolveMove / nearby / doors, SightRules traces,
// Navigation), made once at raid start as transferable typed arrays plus a
// small JSON header, so a Worker or a server can run the same queries
// (rules/simulation/world-load.js rebuilds them, without Three).
//
// Item lists are stored as blocks. For n items and a layout:
//   buffers[name + "Numbers"]  Float64Array n x layout.numbers.length; NaN = key absent
//   buffers[name + "Meta"]     Int32Array n x (layout.strings.length + 1): an index
//                              into header.strings per string key (-1 absent,
//                              -2 undefined), then flag bits (layout.flags[i]
//                              set when item[key] === value)
//   header.blocks[name]        { count, extras: { index: { key: value } } }: every
//                              other key, as plain data (engine/world/recipes.js);
//                              dropped: { key: count } scene objects left out
// Blocks: records (static colliders; cell-indexed in this order), dynamic
// (door leaves and vehicle boxes; nearby() lists them first), entries (each
// door's doorway record), surfaces (walk surfaces; floorAt order), doors.
// Also: buffers.doorLeaves (Int32Array, each door's leaf in dynamic),
// buffers.surfaceStates (Uint8Array: 0 no enabled rule, 1 off, 2 on) and
// buffers.blobs (Float64Array list: long number lists inside header values).
// Terrain (header.space.height / waterAt / walkable) is the map's recipe
// functions as data.
export const FORMAT = 1;
export const RECORD = {
  numbers: ["x", "z", "w", "d", "minY", "maxY", "angle", "height", "rotation", "hp"],
  strings: ["kind", "doorId", "shape"],
  flags: [["disabled", true], ["disabled", false], ["trigger", true], ["trigger", false],
    ["kinematic", true], ["occludes", false], ["occludes", true], ["sightBox", true]],
};
export const SURFACE = { numbers: ["x", "z", "w", "d", "y", "angle", "rotation"], strings: ["kind"], flags: [] };
export const DOOR = {
  numbers: ["progress", "swing", "appliedProgress"], strings: ["id", "keyId"],
  flags: [["open", true], ["open", false], ["locked", true], ["locked", false]],
};

function encodeBlock(name, list, layout, out, skip = []) {
  const N = layout.numbers.length, S = layout.strings.length, M = S + 1;
  const numbers = new Float64Array(list.length * N).fill(NaN), meta = new Int32Array(list.length * M);
  const extras = {}, dropped = {};
  list.forEach((item, i) => {
    meta.fill(-1, i * M, i * M + S);
    const extra = {};
    for (const [key, value] of Object.entries(item)) {
      if (skip.includes(key)) continue;
      const n = layout.numbers.indexOf(key);
      if (n >= 0 && typeof value === "number" && !Number.isNaN(value)) { numbers[i * N + n] = value; continue; }
      const s = layout.strings.indexOf(key);
      if (s >= 0 && (typeof value === "string" || value === undefined)) {
        meta[i * M + s] = value === undefined ? -2 : out.intern(value);
        continue;
      }
      const f = layout.flags.findIndex(([k, v]) => k === key && v === value);
      if (f >= 0) { meta[i * M + S] |= 1 << f; continue; }
      // A view's scene object (a cover record's mesh) is not world data.
      if (value?.isObject3D) { dropped[key] = (dropped[key] || 0) + 1; continue; }
      extra[key] = encodeValue(value, out.blobs, `${name}[${i}].${key}`);
    }
    if (Object.keys(extra).length) extras[i] = extra;
  });
  out.buffers[name + "Numbers"] = numbers;
  out.buffers[name + "Meta"] = meta;
  out.header.blocks[name] = { count: list.length, extras, ...(Object.keys(dropped).length && { dropped }) };
}

export function decodeBlock(name, { header, buffers }, layout, book) {
  const N = layout.numbers.length, S = layout.strings.length, M = S + 1;
  const numbers = buffers[name + "Numbers"], meta = buffers[name + "Meta"], block = header.blocks[name];
  return Array.from({ length: block.count }, (_, i) => {
    const item = {};
    layout.numbers.forEach((key, n) => { const v = numbers[i * N + n]; if (!Number.isNaN(v)) item[key] = v; });
    layout.strings.forEach((key, s) => {
      const index = meta[i * M + s];
      if (index !== -1) item[key] = index === -2 ? undefined : header.strings[index];
    });
    layout.flags.forEach(([key, value], f) => { if (meta[i * M + S] & (1 << f)) item[key] = value; });
    for (const [key, value] of Object.entries(block.extras[i] || {}))
      item[key] = decodeValue(value, buffers.blobs, book);
    return item;
  });
}

// world: the raid's WorldQuery; ground: its map record (width, depth, height,
// waterAt?, walkable?, interiors?). Returns { header, buffers, transfer }:
// transfer lists the ArrayBuffers for postMessage.
export function serializeWorld(world, ground) {
  const strings = new Map();
  const out = {
    blobs: [], buffers: {},
    header: { format: FORMAT, cellSize: world.cellSize, staticRevision: world.staticRevision, strings: [], blocks: {} },
    intern(text) {
      if (!strings.has(text)) { strings.set(text, strings.size); out.header.strings.push(text); }
      return strings.get(text);
    },
  };
  const fn = (name) => ground[name] === undefined ? undefined : encodeValue(ground[name], out.blobs, "ground." + name);
  out.header.space = { width: ground.width, depth: ground.depth,
    interiors: encodeValue(ground.interiors, out.blobs, "ground.interiors"),
    height: fn("height"), waterAt: fn("waterAt"), walkable: fn("walkable") };
  out.header.roofs = encodeValue(world.space.roofs || [], out.blobs, "roofs");
  out.header.rooms = encodeValue(world.roomData || [], out.blobs, "rooms");
  // A live wheel body owns a physics world. The recipient builds its own
  // from the transferred spec and dynamic collider (attachVehicles).
  out.header.vehicles = encodeValue((world.vehicles || []).map(({ collider, body, ...v }) =>
    ({ ...v, colliderIndex: world.dynamic.indexOf(collider) })), out.blobs, "vehicles");
  encodeBlock("records", world.records, RECORD, out);
  encodeBlock("dynamic", world.dynamic, RECORD, out);
  encodeBlock("entries", world.doors.map((door) => door.entryRecord), RECORD, out);
  encodeBlock("doors", world.doors, DOOR, out, ["record", "entryRecord"]);
  encodeBlock("surfaces", world.surfaces, SURFACE, out, ["enabled"]);
  out.buffers.doorLeaves = Int32Array.from(world.doors, (door) => {
    const leaf = world.dynamic.indexOf(door.record);
    if (leaf < 0) throw new Error(`door ${door.id}: leaf record is not in world.dynamic`);
    return leaf;
  });
  // A surface's enabled rule (a bridge repaired during the raid) is state:
  // its value now; it changes by event.
  out.buffers.surfaceStates = Uint8Array.from(world.surfaces, (surface, i) => {
    if (surface.enabled === undefined) return 0;
    if (typeof surface.enabled !== "function") throw new Error(`surfaces[${i}].enabled: not a rule`);
    return surface.enabled() ? 2 : 1;
  });
  out.buffers.blobs = out.blobs;
  const transfer = [...Object.values(out.buffers).filter(ArrayBuffer.isView), ...out.blobs].map((a) => a.buffer);
  return { header: out.header, buffers: out.buffers, transfer };
}

// Bytes: typed arrays and the header as JSON text.
export function worldDataSize({ header, buffers }) {
  const arrays = [...Object.values(buffers).filter(ArrayBuffer.isView), ...buffers.blobs];
  return { arrays: arrays.reduce((sum, a) => sum + a.byteLength, 0), header: JSON.stringify(header).length };
}
