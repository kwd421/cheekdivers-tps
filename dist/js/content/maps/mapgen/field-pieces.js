// The pieces the field layouts are built from: single cover pieces by name,
// cover islands (a high piece with low ones round it), wall runs with gaps,
// cover along a route, and the small things every site needs (loot, guards).
// Heights follow docs/level-design/game-metrics.md: only 1.7 m and up hides
// a standing player; sandbag walls are the real low cover; the rest is
// "soft" (stops some shots, hides nobody).
import { lineDistance } from "./field-kit.js";
import { WALL_KITS } from "../../world/wall-kits.js";
import { SANDBAG_WALL } from "../geometry/props-rules.js";

export const CONTAINER_COLOURS = ["#a8553a", "#4f7a8c", "#c9a23f", "#5d7d52", "#8a8f96"];
// name -> how it stands: a block ({ w, d, height, look }) or a model prop
// ({ model }, its box in field-kit.mjs PROP_BOXES). Several: one picked by the seed.
export const PIECES = {
  rockHigh: [{ model: "field_boulder_tall" }, { model: "field_cliff_block" }, { model: "field_boulder_pair" }],
  rockLow: [{ model: "field_boulder_low" }, { model: "field_rock_shelf" }],
  rockWall: [{ model: "field_cliff_long" }],
  cliffBlock: [{ model: "field_cliff_block" }],
  riverStones: [{ model: "field_river_stones" }],
  stump: [{ model: "field_stump" }],
  fallenLog: [{ model: "field_fallen_log" }, { model: "field_fallen_log_large" }],
  stoneWall: [{ model: "field_stone_wall_low" }],
  planks: [{ model: "field_wood_barricade" }],
  tent: [{ model: "field_camp_tent" }],
  hut: [{ model: "field_guard_hut" }],
  stall: [{ model: "field_market_stall" }],
  logStack: [{ model: "field_log_stack" }],
  hay: [{ model: "field_hay_bale" }],
  hayStack: [{ model: "field_hay_stack" }],
  crateStack: [{ model: "field_supply_crates" }],
  pallet: [{ model: "field_barrel_pallet" }],
  barrels: [{ model: "field_barrel_pallet" }],
  cart: [{ model: "field_supply_cart" }],
  hedge: [{ model: "field_picket_fence" }],
  ruinWall: [{ model: "field_ruin_wall" }],
  ruinCorner: [{ model: "field_ruin_corner" }],
  sandbag: [{ ...SANDBAG_WALL, look: "sandbags" }],
  barricade: [{ model: "trussBarricade" }],
  container: [{ w: 6.1, d: 2.44, height: 2.6, look: "container" }],
  containerTall: [{ w: 6.1, d: 2.44, height: 5.2, look: "container" }],
  tower: [{ model: "watchtower" }],
  truck: [{ model: "porter2" }],
  car: [{ model: "grandeur" }],
  feedCrate: [{ model: "markedFeedCrate" }],
  logPile: [{ model: "logPile" }],
  campfire: [{ model: "campfire" }],
  flag: [{ model: "flag" }],
  sign: [{ model: "warningSign" }],
  barrier: [{ model: "boomBarrier" }],
  cone: [{ model: "cone" }],
  bench: [{ model: "bench" }],
  workbench: [{ model: "workbench" }],
  feedCan: [{ model: "feedCan" }],
};
// Until a model exists, its piece stands as a plain block of this size.
export const STAND_INS = {
  field_rock_tall_a: { w: 2.8, d: 2.4, height: 2.3, look: "cliff" }, field_rock_tall_b: { w: 2.2, d: 2.2, height: 2, look: "cliff" },
  field_boulder_pile: { w: 3.6, d: 2.8, height: 2.2, look: "cliff" }, field_rock_low_a: { w: 1.8, d: 1.5, height: 1, look: "cliff" },
  field_rock_low_b: { w: 1.4, d: 1.2, height: 0.8, look: "cliff" }, field_rock_wall: { w: 5, d: 2, height: 2.6, look: "cliff" },
  field_stump: { w: 1.1, d: 1.1, height: 0.8, look: "logs" }, field_fallen_log: { w: 4.4, d: 1, height: 0.9, look: "logs" },
  field_log_stack: { w: 4.2, d: 1.8, height: 1.9, look: "logs" }, field_hay_bale: { w: 1.6, d: 1.3, height: 1.2, look: "logs", color: "#c9a857" },
  field_hay_stack: { w: 3, d: 3, height: 2.4, look: "wall", color: "#c9a857" }, field_crate_stack: { w: 2.2, d: 2.2, height: 2, look: "wall", color: "#8a6a45" },
  field_pallet_sacks: { w: 1.5, d: 1.3, height: 1, look: "wall", color: "#b9a37a" }, field_barrels: { w: 1.8, d: 1.2, height: 1.2, look: "wall", color: "#5c6b73" },
  field_cart: { w: 3, d: 1.6, height: 1.5, look: "logs" }, field_hedge: { w: 4, d: 1.2, height: 2, look: "wall", color: "#4e6b3a" },
  field_ruin_wall: { w: 4, d: 0.6, height: 2.2, look: "wall" }, field_ruin_corner: { w: 3, d: 3, height: 2.2, look: "wall" },
};

// One piece of `name` at (x, z) turned by `rotation`; fields: extra block fields.
export function piece(f, name, x, z, rotation = 0, fields = {}) {
  const options = PIECES[name];
  if (!options) throw new Error(`no piece "${name}"`);
  let how = options[Math.floor(f.rng() * options.length) % options.length];
  if (how.model && !f.models.has(how.model)) how = STAND_INS[how.model] ?? (() => { throw new Error(`no model or stand-in for ${how.model}`); })();
  if (how.model) return f.prop(how.model, x, z, rotation);
  return f.block(x, z, fields.w ?? how.w, how.d, fields.height ?? how.height, how.look, rotation, fields.color ?? how.color ?? (how.look === "container" ? CONTAINER_COLOURS[Math.floor(f.rng() * CONTAINER_COLOURS.length)] : undefined));
}
// Pieces laid out round a point: [[name, dx, dz, turn], ...] turned by `turn`.
export function group(f, x, z, turn, parts) {
  const c = Math.cos(turn), s = Math.sin(turn);
  return parts.map(([name, dx, dz, rot = 0, fields]) => piece(f, name, x + c * dx + s * dz, z - s * dx + c * dz, turn + rot, fields));
}
// Rock faces along every cliff (ground steeper than a body can climb): a
// long rock every `every` m at the cliff's foot, lying along it, so a cliff
// reads as one and its foot is shut. Call after the last change to the ground.
export function cliffFaces(f, { every = 5.2, area = () => true } = {}) {
  const placed = [];
  for (let z = -f.depth / 2 + 3; z < f.depth / 2 - 3; z++) for (let x = -f.width / 2 + 3; x < f.width / 2 - 3; x++) {
    if (!area(x, z)) continue;
    const gx = (f.h(x + 1, z) - f.h(x - 1, z)) / 2, gz = (f.h(x, z + 1) - f.h(x, z - 1)) / 2, g = Math.hypot(gx, gz);
    if (g < 0.9) continue;
    const px = x - gx / g * 0.9, pz = z - gz / g * 0.9; // towards the foot
    if (placed.some(([qx, qz]) => Math.hypot(px - qx, pz - qz) < every)) continue;
    placed.push([px, pz]);
    piece(f, f.rng() < 0.3 ? "cliffBlock" : "rockWall", px, pz, Math.atan2(-gx, -gz));
  }
  return placed.length;
}
// Cover islands by theme: one piece that hides a standing body and one or two
// low ones 2-3 m off it, so there is a place to stand and a place to peek from.
const ISLANDS = {
  forest: [[["rockHigh", 0, 0], ["fallenLog", 2.6, 1.2, 0.5]], [["rockHigh", 0, 0], ["stump", -2.2, 1.4], ["rockLow", 1.8, -1.6]], [["logStack", 0, 0], ["stump", 2.8, 1.2]], [["rockWall", 0, 0], ["rockLow", 0.5, 2.6]]],
  bank: [[["rockHigh", 0, 0], ["riverStones", 2.4, 0.8]], [["rockWall", 0, 0], ["rockLow", -1, 2.4]], [["rockHigh", 0, 0], ["fallenLog", -2.6, 1, 1.2]]],
  farm: [[["hedge", 0, 0], ["hedge", 3.2, 0, 0], ["stoneWall", 1.2, 2.2, 0.2]], [["hedge", 0, 0], ["stoneWall", 3.1, 0.1], ["barrels", 0.6, 2]], [["planks", 0, 0], ["cart", -2.6, 1.6, 0.4], ["barrels", 2.4, 1.4]], [["hedge", 0, 0], ["hedge", 3.2, 0.3, 0.12], ["stoneWall", -3, 0.4, -0.1]]],
  depot: [[["crateStack", 0, 0], ["pallet", 2.4, 0.4]], [["crateStack", 0, 0], ["barrels", -2.2, 0.8], ["pallet", 1, 2.2]], [["container", 0, 0], ["pallet", 0, 2.6]]],
  ruin: [[["ruinCorner", 0, 0], ["rockLow", 2.6, 1.6]], [["ruinWall", 0, 0], ["ruinWall", 3, 2.4, Math.PI / 2], ["rockLow", -1.6, 2]], [["rockHigh", 0, 0], ["ruinWall", 3.2, 0.4, 0.2]]],
  rocks: [[["rockHigh", 0, 0], ["rockLow", 2.4, 0.6], ["rockLow", -1.2, 2]], [["rockWall", 0, 0], ["rockHigh", 3.6, 1.4]], [["rockHigh", 0, 0], ["rockHigh", 2.8, 1.8], ["rockLow", -2, 0.8]]],
};
export function island(f, theme, x, z, turn = f.rng() * Math.PI * 2) {
  const sets = ISLANDS[theme];
  return group(f, x, z, turn, sets[Math.floor(f.rng() * sets.length) % sets.length]);
}
// Cover along a route: an island every `every` m (jittered), on alternating
// sides, `off` m beyond the road's edge. Skips ground that is taken, steep,
// kept open (f.openZones) or outside area(x, z). theme: a name or (x, z) -> name.
export function routeCover(f, points, { every = 9, off = [2, 4], width = 3, theme = "forest", area = () => true } = {}) {
  let made = 0, carry = every * (0.4 + f.rng() * 0.4), side = f.rng() < 0.5 ? 1 : -1;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i], length = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / length, uz = (bz - az) / length;
    for (; carry < length; carry += every * (0.8 + f.rng() * 0.4)) {
      const d = width / 2 + off[0] + f.rng() * (off[1] - off[0]), x = ax + ux * carry - uz * d * side, z = az + uz * carry + ux * d * side;
      side = -side;
      if (!area(x, z) || f.open(x, z) || f.taken(x, z, 1.4) || f.slope(x, z) > 0.4 || Math.abs(x) > f.width / 2 - 6 || Math.abs(z) > f.depth / 2 - 6) continue;
      island(f, typeof theme === "function" ? theme(x, z) : theme, x, z, Math.atan2(-uz, ux) + (f.rng() - 0.5) * 0.8);
      made++;
    }
    carry -= length;
  }
  return made;
}
// Cover islands over open ground by blue noise, where nothing is within `spacing`.
export function fieldCover(f, { spacing = 13, tries, theme = "forest", area = () => true, routes = [] }) {
  return f.scatter({ spacing, tries, margin: 2.4, area: (x, z) => area(x, z) && !f.open(x, z) && routes.every((r) => lineDistance(x, z, r) > 7),
    make: (x, z) => island(f, typeof theme === "function" ? theme(x, z) : theme, x, z) });
}
// A modular row for each solid interval. Gap widths are in metres.
export function wallRun(f, a, b, gaps = [], { name = "compoundWall", unit = WALL_KITS[name]?.step ?? 3.1 } = {}) {
  const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
  if (!length) return;
  const at = (d) => [a[0] + dx * d / length, a[1] + dz * d / length];
  let from = 0;
  const openings = gaps.filter(({ width }) => width > 0)
    .map(({ at, width }) => [Math.max(0, at - width / 2), Math.min(length, at + width / 2)])
    .filter(([start, end]) => start < end)
    .sort(([a], [b]) => a - b);
  for (const [start, end] of [...openings, [length, length]]) {
    if (start - from >= 0.01) f.line("row", [at(from), at(start)], { model: name, step: unit });
    from = Math.max(from, end);
  }
  return -Math.atan2(dz, dx);
}
// A see-through, shoot-through fence from a to b in spans, with gaps.
export function fenceRun(f, a, b, gaps = [], span = 6) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / length, uz = (b[1] - a[1]) / length, turn = -Math.atan2(uz, ux);
  const n = Math.round(length / span), step = length / n;
  for (let i = 0; i < n; i++) {
    const mid = (i + 0.5) * step;
    if (gaps.some((g) => Math.abs(mid - g.at) < g.width / 2 + step / 2 - 0.2)) continue;
    f.block(a[0] + ux * mid, a[1] + uz * mid, step, 0.2, 1.65, "fence", turn);
  }
}
export const crate = (f, x, z, table, container = "wood", fields = {}) => f.add("loot", x, z, { table, container, ...fields });
// A hidden feed stash: the marked crate itself is the container.
export const stash = (f, x, z, table = "supplies") => f.add("loot", x, z, { table, container: "wood", model: "markedFeedCrate" });
// An enemy that walks `points` (spawns at the first), or stands if one point.
export const enemy = (f, role, points, fields = {}) => f.add("enemySpawn", points[0][0], points[0][1], { role, patrol: points.map(([x, z]) => ({ x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10 })), ...fields });
export const ring = (x, z, r, n, turn = 0) => Array.from({ length: n }, (_, i) => [x + Math.cos(turn + i / n * Math.PI * 2) * r, z + Math.sin(turn + i / n * Math.PI * 2) * r]);
// A line through points as a smooth curve sampled every `step` m (Catmull-Rom).
export function curve(points, step = 4) {
  const out = [], p = [points[0], ...points, points.at(-1)];
  for (let i = 1; i < p.length - 2; i++) {
    const n = Math.max(1, Math.ceil(Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]) / step));
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((c) => 0.5 * (2 * p[i][c] + (-p[i - 1][c] + p[i + 1][c]) * t + (2 * p[i - 1][c] - 5 * p[i][c] + 4 * p[i + 1][c] - p[i + 2][c]) * t2 + (-p[i - 1][c] + 3 * p[i][c] - 3 * p[i + 1][c] + p[i + 2][c]) * t3)));
    }
  }
  out.push(points.at(-1));
  return out;
}
