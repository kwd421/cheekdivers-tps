import { clamp } from "../lib/math/scalar.js";
import { TagRegistry } from "../core/tags.js";
import { contains } from "../lib/geometry/rotated-rect.js";

const EMPTY_CELL = [];
// Legacy movement clearance in metres. Also used to test clearance at a
// specified altitude. Visual contacts read the drawn surface separately.
export const FLOOR_LIFT = .045;

function addToCell(cells, x, z, record) {
  let row = cells.get(x);
  if (!row) cells.set(x, row = new Map());
  let records = row.get(z);
  if (!records) row.set(z, records = []);
  records.push(record);
}

// Every collision record has the same fields in the same order, whatever its
// maker passed: the movement and sight tests read x, minY, maxY... from
// thousands of them a frame, and objects of many shapes make V8 box each
// number it reads (sawmill had 18 record shapes). A field no maker uses here
// is kept after these (its records take another shape).
const COLLIDER_FIELDS = ["kind", "name", "w", "d", "height", "rotation", "shape", "occludes", "sightBox",
  "disabled", "trigger", "kinematic", "hp", "lit", "doorId", "keyId", "object", "inclusive", "hull"];
const COLLIDER_KNOWN = new Set(["x", "z", "minY", "maxY", "angle", ...COLLIDER_FIELDS]);
function colliderRecord(raw, minY, maxY, angle) {
  const r = { x: raw.x, z: raw.z, minY, maxY, angle, kind: raw.kind, name: raw.name, w: raw.w, d: raw.d,
    height: raw.height, rotation: raw.rotation, shape: raw.shape, occludes: raw.occludes, sightBox: raw.sightBox,
    disabled: raw.disabled, trigger: raw.trigger, kinematic: raw.kinematic, hp: raw.hp, lit: raw.lit,
    doorId: raw.doorId, keyId: raw.keyId, object: raw.object, inclusive: raw.inclusive, hull: raw.hull };
  for (const key in raw) if (!COLLIDER_KNOWN.has(key)) r[key] = raw[key];
  return r;
}

export class WorldQueryRules {
  constructor(space) {
    this.space = space;
    this.cellSize = 5;
    this.cells = new Map();
    this.records = [];
    this.staticRevision = 0;
    // Bumped whenever a moving record (world.dynamic: door leaf, vehicle) may
    // have moved or changed what it blocks; ray queries settle them then.
    this.movingRevision = 0;
    this.dynamic = [];
    this.doors = [];
    this.surfaces = [...(space.surfaces || [])];
    this.seen = new Set();
    this.tags = new TagRegistry();
  }
  indexSurfaces() {
    this.surfaceCells = new Map();
    for (const surface of this.surfaces) {
      const a = surface.angle ?? surface.rotation ?? 0;
      const c = Math.abs(Math.cos(a)),
        s = Math.abs(Math.sin(a));
      const hx = (surface.w * c + surface.d * s) / 2,
        hz = (surface.w * s + surface.d * c) / 2;
      for (
        let x = Math.floor((surface.x - hx) / 5);
        x <= Math.floor((surface.x + hx) / 5);
        x++
      )
        for (
          let z = Math.floor((surface.z - hz) / 5);
          z <= Math.floor((surface.z + hz) / 5);
          z++
        ) {
          addToCell(this.surfaceCells, x, z, surface);
        }
    }
  }
  addCollider(raw) {
    const base = raw.minY ?? this.space.height(raw.x, raw.z),
      r = colliderRecord(raw, base, raw.maxY ?? base + (raw.height ?? 2), raw.angle ?? raw.rotation ?? 0);
    const key = [r.x, r.z, r.w, r.d, r.angle, r.minY, r.maxY]
      .map((v) => Number(v).toFixed(2))
      .join(":");
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.records.push(r);
    this.tags.add(r, [r.kind], r.name);
    this.staticRevision++;
    const c = Math.abs(Math.cos(r.angle)),
      s = Math.abs(Math.sin(r.angle)),
      hx = (r.w * c + r.d * s) / 2,
      hz = (r.w * s + r.d * c) / 2;
    for (
      let x = Math.floor((r.x - hx) / this.cellSize);
      x <= Math.floor((r.x + hx) / this.cellSize);
      x++
    )
      for (
        let z = Math.floor((r.z - hz) / this.cellSize);
        z <= Math.floor((r.z + hz) / this.cellSize);
        z++
      ) {
        addToCell(this.cells, x, z, r);
      }
  }
  nearby(x, z, radius = 1, result = new Set()) {
    // Append to a caller-owned accumulator without clearing earlier samples.
    // Add dynamic records before cell records, preserving first-insertion order.
    for (const r of this.dynamic) result.add(r);
    return this.nearbyCells(x, z, radius, result);
  }
  // Only the static records of the cells around (x, z). A query along a line
  // adds world.dynamic once, then the cells of each sample (same order as
  // nearby() at every sample).
  nearbyCells(x, z, radius = 1, result = new Set()) {
    for (
      let xx = Math.floor((x - radius) / this.cellSize);
      xx <= Math.floor((x + radius) / this.cellSize);
      xx++
    )
      for (
        let zz = Math.floor((z - radius) / this.cellSize);
        zz <= Math.floor((z + radius) / this.cellSize);
        zz++
      )
        for (const r of this.cells.get(xx)?.get(zz) ?? EMPTY_CELL) result.add(r);
    return result;
  }
  floorAt(x, z, out) {
    return this._floorAt(x, z, false, out);
  }
  floorHeightAt(x, z) {
    return this._floorAt(x, z, true);
  }
  // Sample the visible surface without the walking clearance. Resolve
  // ramps and overlapping floors in the same order as the movement query.
  surfaceHeightAt(x, z) {
    return this._floorAt(x, z, true, null, true);
  }
  _floorAt(x, z, heightOnly, out, contact = false) {
    const terrain = this.space.height(x, z);
    let y = terrain + FLOOR_LIFT, surface = null;
    for (const s of this.surfaceCells
      ? this.surfaceCells.get(Math.floor(x / 5))?.get(Math.floor(z / 5)) ?? EMPTY_CELL
      : this.surfaces) {
      if (s.enabled && !s.enabled()) continue;
      if (!contains(s, x, z)) continue;
      let sy = s.y;
      if (s.heightFn) sy = s.heightFn(x, z);
      else if (s.kind === "ramp" && s.from) {
        const dx = s.to.x - s.from.x,
          dz = s.to.z - s.from.z,
          t = clamp(
            ((x - s.from.x) * dx + (z - s.from.z) * dz) / (dx * dx + dz * dz),
            0,
            1,
          );
        sy = s.from.y + (s.to.y - s.from.y) * t;
      }
      if (sy >= y - 0.06) {
        y = sy;
        surface = s;
      }
    }
    // Preserve the winning floor, including ramps, and only replace bare
    // terrain. Contacts and visibility need no movement record per sample.
    if (heightOnly) return contact && !surface ? this.space.groundSurfaceHeight?.(x, z) ?? terrain : y;
    return this.floorRecord(x, z, y, surface, out);
  }
}
