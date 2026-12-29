import { Triggers, bodyOverlaps } from "./collision.js";

const identity = item => item;
const nearestFirst = (a, b) => a.distance - b.distance;
// REEDLINE engine: areas (Godot Area3D, Unity trigger collider). The engine
// owns every area and tests it each step; game code only answers enter/exit
// and asks what is inside. No game code measures its own distances to a zone.
//
// Shape: { shape: "box", x, z, w, d, angle } or { shape: "round", x, z,
// radius }, spanning minY..maxY (default: any height).
// Body: { position, radius, height }; radius 0 is the feet point.
// mask: which body kinds the area watches (update's bodies by kind).
// Shape queries (overlapShape, shapeOverlaps) take the same shapes, plus
// { shape: "sphere", x, y, z, radius } for a blast. shapeOverlaps also takes
// { shape: "polygon", points: [[x, z], ...] }: the feet point inside an outline.
function areaShape(spec, out = {}) {
  const round = spec.shape === "round";
  out.x = spec.x; out.z = spec.z; out.angle = spec.angle ?? 0; out.shape = round ? "round" : "box";
  out.w = round ? spec.radius * 2 : spec.w; out.d = round ? spec.radius * 2 : spec.d;
  out.minY = spec.minY ?? -Infinity; out.maxY = spec.maxY ?? Infinity;
  out.inclusive = spec.inclusive; out.inclusiveHeight = spec.inclusiveHeight;
  return out;
}
// A body, or a plain point (its feet; a ground point without y stands at 0).
const asBody = (b, out = { position: {}, radius: 0, height: 0 }) => {
  if (b.position) return b;
  out.position.x = b.x; out.position.y = b.y ?? 0; out.position.z = b.z;
  return out;
};
// shapeOverlaps answers yes/no and keeps neither: one scratch shape and point.
// Their fields are set up front in areaShape's order, numbers as fractions, so
// the scratch keeps one shape (a field first holding an integer and then a
// fraction throws away the code that reads it).
const overlapVolume = { x: .5, z: .5, angle: .5, shape: "box", w: .5, d: .5, minY: .5, maxY: .5,
  inclusive: undefined, inclusiveHeight: undefined };
const overlapPoint = { position: { x: .5, y: .5, z: .5 }, radius: 0, height: 0 };

// Whether a body is inside a shape now (Godot intersect_shape on one body).
export function shapeOverlaps(spec, body) {
  const point = body.position ?? body;
  if (spec.shape === "sphere") return insideSphere(spec, sphereDistance(spec, point));
  if (spec.shape === "polygon") return insidePolygon(spec.points, point.x, point.z);
  const volume = areaShape(spec, overlapVolume);
  return bodyOverlaps(volume, asBody(body, overlapPoint), body.radius ?? 0, body.height ?? 0);
}

function insidePolygon(points, x, z) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, az] = points[i], [bx, bz] = points[j];
    if (az > z !== bz > z && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}

function insideSphere(spec, distance) {
  const adjusted = distance - (spec.margin ?? 0);
  return spec.inclusive ? adjusted <= spec.radius : adjusted < spec.radius;
}

export function sphereDistance(center, point) {
  const dx = point.x - center.x, dy = (point.y ?? 0) - center.y, dz = point.z - center.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

// Horizontal distance between feet points, as for a round area.
export function groundDistance(center, point) {
  return Math.hypot(point.x - center.x, point.z - center.z);
}

// Shape query (Godot intersect_shape, Unity Physics.OverlapSphere/OverlapBox):
// the items inside a shape now, nearest first. at(item) is the item's body or
// point; distance is from the shape's centre to the body's edge (a sphere's:
// straight, in 3D). items: a list, or a broadphase (engine/spatial-grid.js)
// that hands over only the bodies near the shape.
export function overlapShape(spec, items, at = identity) {
  const found = [];
  if (items.near) {
    const reach = spec.radius ?? Math.hypot(spec.w, spec.d) / 2;
    items = items.near(spec.x - reach, spec.z - reach, spec.x + reach, spec.z + reach);
  }
  if (spec.shape === "sphere") {
    for (const item of items) {
      const body = at(item), distance = sphereDistance(spec, body.position ?? body);
      if (insideSphere(spec, distance)) found.push({ item, distance });
    }
  } else {
    const shape = areaShape(spec);
    for (const item of items) {
      const body = asBody(at(item)), p = body.position;
      if (!bodyOverlaps(shape, body, body.radius ?? 0, body.height ?? 0)) continue;
      found.push({ item, distance: groundDistance(shape, p) - (body.radius ?? 0) });
    }
  }
  return found.sort(nearestFirst);
}

export class AreaSystem {
  constructor() {
    this.areas = new Map();
    this.triggers = new Triggers();
  }

  add(id, spec, { mask = "player", onEnter = null, onExit = null } = {}) {
    this.remove(id);
    const area = { id, ...areaShape(spec), mask, onEnter, onExit, data: spec.data };
    this.areas.set(id, area);
    return area;
  }

  remove(id) {
    const area = this.areas.get(id);
    if (!area) return;
    this.triggers.forget(area);
    this.areas.delete(id);
  }

  clear() {
    for (const id of [...this.areas.keys()]) this.remove(id);
  }

  // One step: each area against the bodies of its mask ({ kind: [bodies] }).
  // Callbacks run after every area is tested, enter before exit.
  update(bodiesByKind) {
    const calls = [];
    for (const area of this.areas.values()) {
      const { enter, exit } = this.triggers.update(area, bodiesByKind[area.mask] || []);
      for (const body of enter) if (area.onEnter) calls.push(() => area.onEnter(body, area));
      for (const body of exit) if (area.onExit) calls.push(() => area.onExit(body, area));
    }
    for (const call of calls) call();
  }

  // Bodies inside an area as of the last update (Godot get_overlapping_bodies).
  overlapping(id) {
    const area = this.areas.get(id);
    return area ? [...(this.triggers.inside.get(area) || [])] : [];
  }

  // Whether a body is inside now, between steps (Godot overlaps_body).
  overlaps(id, body) {
    const area = this.areas.get(id);
    return Boolean(area && bodyOverlaps(area, body, body.radius ?? 0, body.height ?? 0));
  }

  // Areas whose id starts with prefix that hold the body now.
  containing(prefix, body) {
    const found = [];
    for (const area of this.areas.values())
      if (area.id.startsWith(prefix) && bodyOverlaps(area, body, body.radius ?? 0, body.height ?? 0)) found.push(area);
    return found;
  }
}
