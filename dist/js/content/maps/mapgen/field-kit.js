// Building blocks for generating an open-field map document
// (dist/js/view/world/map-field.js builds it): a seeded random run, value
// noise, a height grid that takes stamps (hills, mesas with ramps, hollows,
// flattened roads), a painted-tile grid, element helpers, cover scattering
// and the checks a generated layout must pass (reach, second routes,
// sightlines). Method and numbers: docs/level-design/*.md.
import { bridgeSize, bridgeRailings } from "../bridge-rules.js";
import { FIELD_BOXES } from "./field-models.js";
import { gridSize, gridHeight } from "../../../engine/world/height-grid.js";
import { readPaint, packPaint, brushPaint, paintSize } from "../../../engine/world/paint-grid.js";
import { footprintGap, localPoint } from "../../../engine/lib/geometry/rotated-rect.js";
import { wallKit, wallRuns, wallStretch } from "../../../rules/world/wall-runs.js";
import { fieldDeepWater, fieldGridHeight, fieldWater, levelled, stoneBoxes, trunkBoxes } from "../map-field-rules.js";

export function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const segmentDistance = (px, pz, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz, t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l)) : 0;
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
};
export function lineDistance(x, z, points) {
  let nearest = Infinity;
  for (let i = 1; i < points.length; i++) nearest = Math.min(nearest, segmentDistance(x, z, ...points[i - 1], ...points[i]));
  return nearest;
}

// Smooth value noise in 0..1 and its sum over octaves (fBm), centred on 0.
export function noise2(seed) {
  const hash = (i, j) => { let n = (i * 374761393 + j * 668265263 + seed * 2147483647) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  const value = (x, z) => {
    const i = Math.floor(x), j = Math.floor(z), u = smooth(0, 1, x - i), v = smooth(0, 1, z - j);
    return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
  };
  return (x, z, octaves = 4) => { let sum = 0, amp = 0.5, freq = 1; for (let o = 0; o < octaves; o++) { sum += (value(x * freq, z * freq) - 0.5) * amp; amp /= 2; freq *= 2; } return sum; };
}

// The boxes of the model props the layouts use: id -> [w, d, height] (m), as
// in dist/js/content/world/*-props.js (their colliders; a vehicle's body).
// A prop without a box here stands in nobody's way (a campfire, a flag).
export const PROP_BOXES = {
  compoundWall: [3.1, 0.4, 2.2], stakeFence: [2.4, 0.3, 1.8], trussBarricade: [2, 0.5, 1], watchtower: [2.4, 2.4, 4.8], roundHouse: [4.2, 4.2, 3.8],
  logPile: [1.4, 0.9, 0.8], bench: [1.2, 0.4, 0.45], feedCan: [0.45, 0.45, 0.55], shelf: [1, 0.45, 1.8], sandbagsLow: [4.16, 0.62, 0.84],
  feedCrate: [0.93, 0.59, 0.53], markedFeedCrate: [0.92, 0.74, 0.72], workbench: [1.8, 0.7, 0.87], anvil: [0.8, 0.54, 0.7],
  porter2: [1.76, 5.15, 1.9], grandeur: [1.74, 4.86, 1.45], speaki: [1.3, 1.7, 1.4],
};
// What hides a standing body (docs/level-design/game-metrics.md).
export const HIDES = 1.7;

// Looks whose solid is what the block holds (its parts), not its square. A
// grove that grows its own trees (no parts) stands in nobody's way.
const PART_BOXES = { woods: trunkBoxes, stones: stoneBoxes };

// Where steep() looks inside a 1 m cell.
const QUARTERS = [[-0.4, -0.4], [0.4, -0.4], [-0.4, 0.4], [0.4, 0.4], [0, 0]];

export class Field {
  constructor({ id, name, subtitle, description, width = 210, depth = 200, step = 2, seed = 1, look = {} }) {
    this.width = width; this.depth = depth; this.seed = seed; this.rng = random(seed);
    this.step = step;
    const { cols, rows } = gridSize(width, depth, this.step);
    this.cols = cols; this.rows = rows;
    this.heights = new Float32Array(cols * rows);
    this.vertex = i => this.heights[i];
    this.paint = readPaint(null, width, depth);
    this.entities = []; this.counts = {};
    this.settings = { schemaVersion: 1, id, name, subtitle, description, aiPolicy: "scheduled", investigateGunfire: true, width, depth, floorHeight: 0,
      sky: "#a8c5b5", fog: "#a8c5b5", ground: "#688560", sun: "#ffe9b1", ambient: "#8bb7bb", time: "오전", ...look };
    this.terrain = { color: "#647651", under: "#526b55", seed, resolution: 1.2, tile: "tile_grass", ...look.terrain };
    this.keepClear = []; // { x, z, r }: nothing scattered here (POIs, spawns, exits)
    this.openZones = []; // { x, z, r } or { points, w }: kept bare on purpose (a killing ground)
    this.models = new Set([...Object.keys(PROP_BOXES), "boomBarrier", "campfire", "cone", "flag", "warningSign"]); // model props that exist (plus what the caller adds)
    this.boxes = { ...PROP_BOXES, ...FIELD_BOXES };
  }
  // Every grid point's height changed by fn(x, z, now) -> new height.
  shape(fn) {
    for (let j = 0; j < this.rows; j++) for (let i = 0; i < this.cols; i++) {
      const k = j * this.cols + i;
      this.heights[k] = fn(i * this.step - this.width / 2, j * this.step - this.depth / 2, this.heights[k]);
    }
  }
  // Grow the authored ground outwards, keeping all existing heights and paint
  // at their world coordinates. The padding is a whole number of grid cells.
  extend(pad) {
    const { width, depth, cols, rows, step, heights, paint } = this;
    this.settings.width = this.width = width + pad * 2;
    this.settings.depth = this.depth = depth + pad * 2;
    ({ cols: this.cols, rows: this.rows } = gridSize(this.width, this.depth, step));
    this.heights = new Float32Array(this.cols * this.rows);
    const inset = pad / step;
    for (let j = 0; j < this.rows; j++) {
      const oldRow = Math.max(0, Math.min(rows - 1, j - inset)) * cols;
      for (let i = 0; i < this.cols; i++)
        this.heights[j * this.cols + i] = heights[oldRow + Math.max(0, Math.min(cols - 1, i - inset))];
    }
    this.paint = readPaint(null, this.width, this.depth, paint.step);
    this.paint.tiles = paint.tiles;
    const oldPaint = paintSize(width, depth, paint.step), grown = paintSize(this.width, this.depth, paint.step);
    const offset = pad / paint.step;
    for (let j = 0; j < oldPaint.rows; j++) {
      const row = paint.cells.subarray(j * oldPaint.cols, (j + 1) * oldPaint.cols);
      this.paint.cells.set(row, (j + offset) * grown.cols + offset);
    }
  }
  h(x, z) {
    const { resolution, outskirts } = this.settings.terrain ?? this.terrain;
    return fieldGridHeight({ step: this.step, values: this.heights }, this.width, this.depth,
      outskirts ? 0 : resolution, this.vertex, x, z);
  }
  slope(x, z, reach = 0.5) { return Math.hypot(this.h(x + reach, z) - this.h(x - reach, z), this.h(x, z + reach) - this.h(x, z - reach)) / reach / 2; }
  // Whether a body stops anywhere in the 1 m cell about (x, z): the game's own
  // slope limit underfoot (rules/game/world-query-rules.js canStand). A height
  // grid finer than 2 m can be that steep along a line inside a gentler cell.
  steep(x, z) {
    return this.slope(x, z) > 0.95 || (this.step < 2 && QUARTERS.some(([dx, dz]) => this.slope(x + dx, z + dz, 0.2) > 0.95));
  }
  // Rolling ground: fBm of this amplitude (m) and feature size (m).
  roll(amplitude, size) { const n = noise2(this.seed); this.shape((x, z, y) => y + n(x / size, z / size) * 2 * amplitude); }
  // A round hill (or a hollow: negative height) with a smooth, walkable flank.
  hill(x, z, radius, height) { this.shape((px, pz, y) => y + height * (1 - smooth(0, radius, Math.hypot(px - x, pz - z)))); }
  // A flat-topped rise with a cliff all round, except ramps: [{ angle, width, length }]
  // (the flank eased out over `length` m inside a `width` m wide lane).
  mesa(x, z, rx, rz, height, ramps = [], wobble = 0.12) {
    const n = noise2(this.seed + 77);
    this.shape((px, pz, y) => {
      const dx = px - x, dz = pz - z, a = Math.atan2(dz, dx);
      const edge = 1 + wobble * 2 * n(Math.cos(a) * 1.7 + 9, Math.sin(a) * 1.7 + 9, 2); // the rim wanders
      const d = Math.hypot(dx / (rx * edge), dz / (rz * edge)), r = (rx + rz) / 2, out = (d - 1) * r; // m beyond the rim
      let fall = 0.2; // a cliff: the whole height inside one grid cell
      for (const ramp of ramps) {
        const off = Math.abs(Math.sin(a - ramp.angle)) * Math.hypot(dx, dz), ahead = Math.cos(a - ramp.angle) > 0;
        if (ahead && off < ramp.width / 2 + 2) fall = Math.max(fall, ramp.length * (1 - smooth(ramp.width / 2, ramp.width / 2 + 2, off)) + 0.2 * smooth(ramp.width / 2, ramp.width / 2 + 2, off));
      }
      const top = height * (1 - smooth(0, fall, out));
      return y * (1 - 0.7 * top / height) + top; // the rolling ground is calmer on top
    });
  }
  // A valley: the ground along a line sunk by `depth` m, its sides easing up
  // over `bank` m beyond half the `width`.
  valley(points, width, depth, bank = 10) {
    this.shape((x, z, y) => y - depth * (1 - smooth(width / 2, width / 2 + bank, lineDistance(x, z, points))));
  }
  // A terrace: the ground on the left of a line (walking its points in order)
  // raised by `height` m with a cliff along the line, except at ramps:
  // [{ at: [x, z], width, length }] (the cliff eased out over `length` m there).
  // `reach` m behind the line the terrace fades back to the ground (0: never).
  terrace(points, height, ramps = [], reach = 0) {
    this.shape((x, z, y) => {
      let best = Infinity, side = 1;
      for (let i = 1; i < points.length; i++) {
        const [ax, az] = points[i - 1], [bx, bz] = points[i], d = segmentDistance(x, z, ax, az, bx, bz);
        if (d < best) { best = d; side = (bx - ax) * (z - az) - (bz - az) * (x - ax) < 0 ? 1 : -1; }
      }
      const inside = best * side; // m behind the cliff line (negative: in front)
      // A cliff is a step inside one grid cell (a 2 m grid eases anything wider into a walkable slope).
      let fall = 0.2;
      for (const ramp of ramps) {
        const off = Math.hypot(x - ramp.at[0], z - ramp.at[1]);
        fall = Math.max(fall, 0.2 + (ramp.length - 0.2) * (1 - smooth(ramp.width / 2, ramp.width / 2 + 3, off)));
      }
      const up = smooth(-fall / 2, fall / 2, inside) * (reach ? 1 - smooth(reach * 0.6, reach, inside) : 1);
      return y + height * up;
    });
  }
  // A bank of earth along a line: `height` m at its crest, `width` m across,
  // gentle enough to walk over and tall enough to hide behind.
  ridge(points, width, height) { this.valley(points, 0, -height, width / 2); }
  // The ground along a line eased to its own smoothed height (a road bed).
  flatten(points, width) {
    const before = this.heights.slice(), was = (x, z) => gridHeight({ step: this.step, values: before }, this.width, this.depth, x, z);
    this.shape((x, z, y) => {
      const d = lineDistance(x, z, points);
      if (d > width / 2 + 5) return y;
      let best = null, bd = Infinity;
      for (const p of points) { const pd = Math.hypot(x - p[0], z - p[1]); if (pd < bd) { bd = pd; best = p; } }
      const t = 1 - smooth(width / 2, width / 2 + 5, d), target = was(best[0], best[1]);
      return y + (target - y) * t * 0.85;
    });
  }
  // Painted tiles: a brush press, or a line of them.
  tile(x, z, radius, id) { brushPaint(this.paint, this.width, this.depth, { x, z, radius }, id); }
  tileLine(points, radius, id) {
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1], [bx, bz] = points[i], n = Math.ceil(Math.hypot(bx - ax, bz - az) / radius);
      for (let k = 0; k <= n; k++) this.tile(ax + (bx - ax) * k / n, az + (bz - az) * k / n, radius, id);
    }
  }
  add(kind, x, z, fields = {}, id) {
    this.counts[kind] = (this.counts[kind] || 0) + 1;
    this.solid = null;
    const entity = { kind, id: id ?? `${kind}-${this.counts[kind]}`, x: round(x), z: round(z), rotation: 0, ...fields };
    this.entities.push(entity);
    return entity;
  }
  // A point [x, z, y] keeps its y (a levelled water line's surface, map-field-rules.js).
  line(kind, points, fields = {}) { return this.add(kind, points[0][0], points[0][1], { ...fields, points: points.map(([x, z, y]) => ({ x: round(x), z: round(z), ...(Number.isFinite(y) && { y: round(y) }) })) }); }
  // A model prop standing at (x, z); its box (this.boxes) is what the checks see.
  prop(model, x, z, rotation = 0) { return this.add("modelProp", x, z, { rotation: round(rotation), model }); }
  // Solid things as boxes { x, z, w, d, height, rotation, look }: blocks
  // (by what they hold, PART_BOXES), model props and rows of them.
  solids() {
    if (this.solid) return this.solid;
    const out = this.of("block").flatMap((b) => PART_BOXES[b.look] ? PART_BOXES[b.look](b.parts).map(box => ({ ...box, look: b.look })) : { ...b });
    const boxed = (model, x, z, rotation) => { const box = this.boxes[model]; if (box) out.push({ x, z, w: box[0], d: box[1], height: box[2], rotation, look: "model" }); };
    for (const p of this.of("modelProp")) boxed(p.model, p.x, p.z, p.rotation || 0);
    const rows = this.of("row");
    for (const run of wallRuns(rows)) {
      const kit = wallKit(run.model);
      for (const stretch of run.stretches)
        out.push({ ...wallStretch(stretch, kit).box, look: "model", wallRun: true });
    }
    for (const r of rows) {
      if (wallKit(r.model)) continue;
      const [a, b] = r.points, n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.z - a.z) / r.step)), yaw = -Math.atan2(b.z - a.z, b.x - a.x);
      for (let i = 0; i < n; i++) boxed(r.model, a.x + (b.x - a.x) * (i + 0.5) / n, a.z + (b.z - a.z) * (i + 0.5) / n, yaw);
    }
    return (this.solid = out);
  }
  near(x, z, points) { return lineDistance(x, z, points); }
  open(x, z) { return this.openZones.some((o) => (o.points ? lineDistance(x, z, o.points) < o.w / 2 : Math.hypot(x - o.x, z - o.z) < o.r)); }
  block(x, z, w, d, height, look, rotation = 0, color) { return this.add("block", x, z, { rotation: round(rotation), w, d, height, look, ...(color ? { color } : {}) }); }
  of(kind) { return this.entities.filter((e) => e.kind === kind); }
  // Water: a river line `wide` m across, deep or shallow (waded).
  water(points, wide, shallow = false, fields = {}) { return this.line("river", points, { w: wide + 4, water: wide, shallow, ...fields }); }
  // Woods: a block of look "woods", trees inside its round.
  grove(x, z, r) { return this.block(x, z, round(r * 2), round(r * 2), 5, "woods"); }
  woods() { return this.of("block").filter((b) => b.look === "woods").map((b) => ({ x: b.x, z: b.z, r: b.w / 2 })); }
  // True where something already stands or must stay open.
  taken(x, z, margin = 0) {
    return this.keepClear.some((c) => Math.hypot(x - c.x, z - c.z) < c.r + margin) ||
      this.solids().some((b) => {
        if (!b.wallRun) return Math.hypot(x - b.x, z - b.z) < Math.max(b.w, b.d) / 2 + margin;
        const gap = footprintGap(b, localPoint(b, x, z));
        return Math.hypot(gap.x, gap.z) <= margin;
      }) ||
      this.of("building").some((b) => Math.hypot(x - b.x, z - b.z) < Math.max(b.w, b.d) / 2 + 2 + margin) ||
      this.of("road").some((r) => lineDistance(x, z, r.points.map((p) => [p.x, p.z])) < r.w / 2 + 1 + margin) ||
      this.of("river").some((w) => lineDistance(x, z, w.points.map((p) => [p.x, p.z])) < w.water / 2 + 2 + margin);
  }
  // Cover scattered by blue noise (dart throwing): pieces `spacing` m apart
  // inside area(x, z), each made by make(x, z, rng). Returns how many.
  scatter({ spacing, tries = 4000, area = () => true, margin = 1.5, make }) {
    const placed = [];
    for (let i = 0; i < tries; i++) {
      const x = (this.rng() - 0.5) * (this.width - 16), z = (this.rng() - 0.5) * (this.depth - 16);
      if (placed.some(([px, pz]) => (px - x) ** 2 + (pz - z) ** 2 < spacing * spacing) ||
        !area(x, z) || this.slope(x, z) > 0.5 || this.taken(x, z, margin)) continue;
      make(x, z, this.rng);
      placed.push([x, z]);
    }
    return placed.length;
  }
  document() {
    const heights = { step: this.step, values: Array.from(this.heights, (v) => Math.round(v * 100) / 100) };
    const paint = packPaint(this.paint);
    return { ...this.settings, terrain: { ...this.terrain, heights, ...(paint ? { paint } : {}) }, entities: this.entities };
  }
}
const round = (v) => Math.round(v * 100) / 100;

// On a metre grid each slope sample is a weighted average of neighbouring
// edge differences. If each component stays below .67, their combined
// steepness is below .95. The .4 m corner probes reach one edge farther.
function gentleCell({ heights: h, cols }, i, j) {
  const k = j * cols + i;
  for (let a = -1; a <= 1; a++) {
    const x = k + a, z = k + a * cols;
    if (Math.abs(h[x + 1] - h[x]) > .67 || Math.abs(h[x + cols + 1] - h[x + cols]) > .67 ||
        Math.abs(h[z + cols] - h[z]) > .67 || Math.abs(h[z + cols + 1] - h[z + 1]) > .67) return false;
  }
  return true;
}

// --- Checks -----------------------------------------------------------------
// The field as a 1 m grid of cells a body can stand on: not deep water, not a
// cliff (slope above the game's 0.95), not inside something solid. `tall`:
// what a standing eye cannot see past (solid, 1.7 m and up; a fence and the
// woods are seen through). `low`: sandbag walls (the real low cover).
export function walkGrid(field) {
  const radius = .46; // player footprint on a levelled shoreline
  const W = field.width, D = field.depth, open = new Uint8Array(W * D), tall = new Uint8Array(W * D), low = new Uint8Array(W * D);
  // Levelled water (map-field-rules.js) stops a body only where the ground lies under it, as in the raid.
  const lines = field.of("river").map(({ water: w, points, shallow, deep }) => ({ w, shallow, ...(deep !== undefined && { deep }), p: points.map(({ x, z, y }) => Number.isFinite(y) ? [x, z, y] : [x, z]) }));
  const water = fieldWater(lines.filter(line => !levelled(line.p)));
  const shaped = lines.filter(line => levelled(line.p));
  const { resolution, outskirts } = field.settings.terrain ?? field.terrain;
  const submerged = shaped.length && fieldDeepWater(fieldWater(shaped).deepLevelAt,
    (x, z) => field.h(x, z), W, D, resolution, outskirts);
  const banks = submerged && new Uint8Array(W * D);
  const inBox = (x, z, b, grow) => { const a = b.angle ?? b.rotation ?? 0, c = Math.cos(a), s = Math.sin(a), dx = x - b.x, dz = z - b.z; return Math.abs(c * dx - s * dz) < b.w / 2 + grow && Math.abs(s * dx + c * dz) < b.d / 2 + grow; };
  // Raised lintels and roofs are solid for flight and projectiles, clear on foot.
  const solids = field.solids().filter(b=>b.y===undefined || b.y<field.h(b.x,b.z)+2.1), houses = field.of("building"), bridges = field.of("bridge").map(b=>({
    ...b,w:b.length ?? 25,d:bridgeSize.deck-2*radius
  }));
  const cells = (b, grow, fn) => { // every cell within the box's reach
    const r = Math.hypot(b.w, b.d) / 2 + grow + 1;
    for (let z = Math.floor(b.z - r); z <= b.z + r; z++) for (let x = Math.floor(b.x - r); x <= b.x + r; x++) {
      if (x < -W / 2 || z < -D / 2 || x >= W / 2 || z >= D / 2 || !inBox(x + 0.5, z + 0.5, b, grow)) continue;
      fn(Math.floor(z + D / 2) * W + Math.floor(x + W / 2));
    }
  };
  for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
    const x = i - W / 2 + 0.5, z = j - D / 2 + 0.5, k = j * W + i;
    if (Math.abs(x) > W / 2 - 2 || Math.abs(z) > D / 2 - 2) continue;
    const deep = water.deepAt(x, z) || (submerged && submerged(x, z));
    if (deep && banks) {
      for (let row = k - W; row <= k + W; row += W) banks[row - 1] = banks[row] = banks[row + 1] = 1;
    }
    open[k] = !deep && ((field.step === 1 && gentleCell(field, i, j)) || !field.steep(x, z));
  }
  // At a ford a dry centre may still put one foot in deep water.
  // Probe the same surface as movement, only along the waterline.
  if (banks) for (let k = 0; k < banks.length; k++) {
    if (!banks[k] || !open[k]) continue;
    const x = k % W - W / 2 + .5, z = Math.floor(k / W) - D / 2 + .5;
    if (submerged(x - radius, z) || submerged(x + radius, z) || submerged(x, z - radius) || submerged(x, z + radius) ||
        submerged(x - .5, z - .5) || submerged(x + .5, z - .5) ||
        submerged(x - .5, z + .5) || submerged(x + .5, z + .5)) open[k] = 0;
  }
  for (const b of bridges) {
    cells(b,0,k=>{ open[k]=1; });
    for (const rail of bridgeRailings(b.x,b.z,0,b.w,b.rotation))
      cells(rail,radius,k=>{ open[k]=0; });
  }
  for (const b of solids) { cells(b, 0.45, (k) => { open[k] = 0; }); if (b.look !== "fence" && b.height >= HIDES) cells(b, 0.2, (k) => { tall[k] = 1; }); if (b.look === "sandbags") cells(b, 0.2, (k) => { low[k] = 1; }); }
  for (const b of houses) { cells(b, 0.3, (k) => { open[k] = 0; tall[k] = 1; }); }
  return { W, D, open, tall, low, cell: (x, z) => Math.floor(z + D / 2) * W + Math.floor(x + W / 2) };
}
const CARDINAL = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const ADJACENT = [...CARDINAL, [1, 1], [1, -1], [-1, 1], [-1, -1]];

// Steps from (x, z) to every cell it can reach, -1 elsewhere.
export function distances(grid, x, z, blocked = null, { diagonal = true } = {}) {
  const { W, D, open } = grid, dist = new Int32Array(W * D).fill(-1), queue = new Int32Array(W * D);
  const steps = diagonal ? ADJACENT : CARDINAL;
  let end = 1;
  queue[0] = grid.cell(x, z);
  dist[queue[0]] = 0;
  for (let q = 0; q < end; q++) {
    const k = queue[q], i = k % W, j = (k - i) / W;
    for (let s = 0; s < steps.length; s++) {
      const [di, dj] = steps[s];
      const ni = i + di, nj = j + dj, n = nj * W + ni;
      if (ni < 0 || nj < 0 || ni >= W || nj >= D || !open[n] || dist[n] >= 0 || blocked?.[n]) continue;
      dist[n] = dist[k] + 1; queue[end++] = n;
    }
  }
  return dist;
}
// The cells of a shortest way from the distance field's start to (x, z).
export function wayBack(grid, dist, x, z, { diagonal = true } = {}) {
  const { W, D } = grid, way = [], steps = diagonal ? ADJACENT : CARDINAL;
  let k = grid.cell(x, z);
  while (dist[k] > 0) {
    way.push(k);
    const i = k % W, j = (k - i) / W;
    let best = k;
    for (const [di, dj] of steps) {
      const ni = i + di, nj = j + dj, n = nj * W + ni;
      if (ni >= 0 && ni < W && nj >= 0 && nj < D && dist[n] === dist[k] - 1) { best = n; break; }
    }
    if (best === k) break;
    k = best;
  }
  return way;
}
// A second way from a to b that stays `apart` m from the first one's middle
// (its ends, within `ends` m of a and b, are shared): true when there is one.
export function secondRoute(grid, a, b, apart = 8, ends = 18) {
  const first = wayBack(grid, distances(grid, a.x, a.z), b.x, b.z), { W, D } = grid, banned = new Uint8Array(W * D);
  for (const k of first) {
    const i = k % W, j = (k - i) / W, x = i - W / 2, z = j - D / 2;
    if (Math.hypot(x - a.x, z - a.z) < ends || Math.hypot(x - b.x, z - b.z) < ends) continue;
    for (let dj = -apart; dj <= apart; dj++) for (let di = -apart; di <= apart; di++) {
      const ni = i + di, nj = j + dj;
      if (ni >= 0 && nj >= 0 && ni < W && nj < D && di * di + dj * dj <= apart * apart) banned[nj * W + ni] = 1;
    }
  }
  return distances(grid, a.x, a.z, banned)[grid.cell(b.x, b.z)] >= 0;
}
// How far the eye sees from walkable ground, over `samples` points and 16
// directions (m until something tall, a rise of 1.7 m, or `limit`).
export function sightlines(field, grid, rng, samples = 500, limit = 80) {
  const lengths = [];
  for (let s = 0; s < samples * 20 && lengths.length < samples * 16; s++) {
    const x = (rng() - 0.5) * (field.width - 10), z = (rng() - 0.5) * (field.depth - 10);
    if (!grid.open[grid.cell(x, z)] || grid.tall[grid.cell(x, z)]) continue;
    const eye = field.h(x, z) + 1.5;
    for (let d = 0; d < 16; d++) {
      const a = d / 16 * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
      let t = 1;
      for (; t < limit; t++) {
        const px = x + dx * t, pz = z + dz * t;
        if (Math.abs(px) > field.width / 2 - 1 || Math.abs(pz) > field.depth / 2 - 1 || grid.tall[grid.cell(px, pz)] || field.h(px, pz) > eye + 0.2) break;
      }
      lengths.push(t);
    }
  }
  lengths.sort((p, q) => p - q);
  const at = (f) => lengths[Math.floor(lengths.length * f)];
  return { median: at(0.5), p90: at(0.9), long: lengths.filter((l) => l >= 45).length / lengths.length };
}
// Repair: wherever the eye still sees `limit` m or more, something that
// blocks sight (make(x, z)) goes in the middle of that view, unless the spot
// is taken (a road, a site, water). Returns how many were placed.
export function breakSightlines(field, rng, make, { limit = 50, rounds = 4, tries = 900 } = {}) {
  let placed = 0;
  for (let round = 0; round < rounds; round++) {
    const grid = walkGrid(field);
    let added = 0;
    for (let s = 0; s < tries; s++) {
      const x = (rng() - 0.5) * (field.width - 16), z = (rng() - 0.5) * (field.depth - 16), a = rng() * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
      if (!grid.open[grid.cell(x, z)] || grid.tall[grid.cell(x, z)]) continue;
      const eye = field.h(x, z) + 1.5;
      let t = 1;
      for (; t < 90; t++) { const px = x + dx * t, pz = z + dz * t; if (Math.abs(px) > field.width / 2 - 1 || Math.abs(pz) > field.depth / 2 - 1 || grid.tall[grid.cell(px, pz)] || field.h(px, pz) > eye + 0.2) break; }
      if (t < limit) continue;
      // The nearest free spot to the middle of the view.
      for (const f of [0.5, 0.4, 0.6, 0.3, 0.7]) {
        const mx = x + dx * t * f, mz = z + dz * t * f;
        if (Math.abs(mx) > field.width / 2 - 8 || Math.abs(mz) > field.depth / 2 - 8 || field.taken(mx, mz, 3.5) || field.slope(mx, mz) > 0.5) continue;
        make(mx, mz);
        // Seen at once by the rest of this round.
        for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) if (i * i + j * j <= 16) grid.tall[grid.cell(mx + i, mz + j)] = 1;
        added++;
        break;
      }
    }
    placed += added;
    if (!added) break;
  }
  return placed;
}
// Metres from every cell to the nearest cover (a block, a house, a grove
// edge, a cliff), 4-way steps.
export function coverDistance(field, grid) {
  const { W, D, open, tall } = grid, near = new Int16Array(W * D).fill(999), queue = [];
  for (let k = 0; k < W * D; k++) if (tall[k] || grid.low[k] || (!open[k] && field.slope(k % W - W / 2 + 0.5, Math.floor(k / W) - D / 2 + 0.5) > 0.95)) { near[k] = 0; queue.push(k); }
  for (let q = 0; q < queue.length; q++) {
    const k = queue[q], i = k % W, j = (k - i) / W;
    for (const [di, dj] of CARDINAL) { const ni = i + di, nj = j + dj, n = nj * W + ni; if (ni < 0 || nj < 0 || ni >= W || nj >= D || near[n] <= near[k] + 1) continue; near[n] = near[k] + 1; queue.push(n); }
  }
  return near;
}
// Open stretches: the share of walkable cells further than `far` m from any cover.
export function exposure(field, grid, far = 15) {
  const near = coverDistance(field, grid);
  let walk = 0, bare = 0;
  for (let k = 0; k < grid.W * grid.D; k++) if (grid.open[k]) { walk++; if (near[k] > far) bare++; }
  return bare / walk;
}
// (x, z) -> the mean distance the eye sees from there over 12 directions.
export function sightField(field, grid, limit = 80) {
  return (x, z) => {
    const eye = field.h(x, z) + 1.5;
    let sum = 0;
    for (let d = 0; d < 12; d++) {
      const a = d / 12 * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
      let t = 1;
      for (; t < limit; t += 1.5) { const px = x + dx * t, pz = z + dz * t; if (Math.abs(px) > field.width / 2 - 1 || Math.abs(pz) > field.depth / 2 - 1 || grid.tall[grid.cell(px, pz)] || field.h(px, pz) > eye + 0.2) break; }
      sum += t;
    }
    return sum / 12;
  };
}
// A Field over a written map document (for the checks and the plan drawings).
export function fieldFromDocument(doc, boxes = {}) {
  const field = new Field({ id: doc.id, name: doc.name, width: doc.width, depth: doc.depth, step: doc.terrain.heights.step });
  field.heights = Float32Array.from(doc.terrain.heights.values);
  field.entities = doc.entities;
  field.settings = doc;
  Object.assign(field.boxes, boxes);
  return field;
}
