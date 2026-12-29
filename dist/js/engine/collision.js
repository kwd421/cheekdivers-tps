import { circleContact, rectContact, localPoint, contains } from "./lib/geometry/rotated-rect.js";

// Closest point in a box/cylinder volume, including its top and bottom.
export function closestBodyPoint(record, p, out = {}) {
  const q = localPoint(record, p.x, p.z, out), a = record.angle ?? record.rotation ?? 0;
  if (record.shape === "round") {
    const scale = Math.min(1, record.w / 2 / (Math.hypot(q.x, q.z) || 1));
    q.x *= scale; q.z *= scale;
  } else {
    q.x = Math.max(-record.w / 2, Math.min(record.w / 2, q.x));
    q.z = Math.max(-record.d / 2, Math.min(record.d / 2, q.z));
  }
  const { x, z } = q;
  out.x = record.x + x * Math.cos(a) + z * Math.sin(a);
  out.y = Math.max(record.minY, Math.min(record.maxY, p.y));
  out.z = record.z - x * Math.sin(a) + z * Math.cos(a);
  return out;
}

// REEDLINE engine: collision queries with no game rules in them.
//
// Colliders are the WorldQuery records: rotated boxes {x, z, w, d, angle,
// minY, maxY} (angle = Three.js rotation.y), plus door leaves in
// world.dynamic. Actors are vertical cylinders (radius, height) on the floor.
// Ray and sight work goes through the existing SightQuery so every system
// keeps one definition of what blocks a bullet or an eye.
// Two record flags (Unity: Collider.isTrigger, Rigidbody.isKinematic):
//   trigger    actors walk and sweep through it: it is only overlapped
//              (Triggers), never pushes; bullets, sight and thrown bodies
//              still meet it
//   kinematic  it moves by its owner's rules only and nothing pushes it;
//              an actor it comes to overlap is the one that steps out
export class Collision {
  constructor(world, sight) {
    this.world = world;
    this.sight = sight;
  }

  // First thing a straight segment hits. `ballistic` uses bullet rules (closed
  // doors block, fences and gratings pass, endpoints count); otherwise
  // eye-sight rules.
  raycast(from, to, { ballistic = true } = {}) {
    const hit = ballistic
      ? this.sight.traceSolid(from, to)
      : this.sight.trace(from, to, { vision: true });
    if (!hit) return null;
    const point = {
      x: from.x + (to.x - from.x) * hit.t,
      y: from.y + (to.y - from.y) * hit.t,
      z: from.z + (to.z - from.z) * hit.t,
    };
    return {
      t: hit.t,
      distance: Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) * hit.t,
      point,
      kind: hit.record.kind,
      record: hit.record,
    };
  }

  // Sweep a horizontal circle (a cylinder spanning minY..maxY) from `from` to
  // `to` and return the first contact: where the circle centre stops, the
  // contact normal and the collider. Samples every half radius.
  circlecast(from, to, radius, { minY = from.y, maxY = from.y + 1.8 } = {}) {
    const dx = to.x - from.x, dz = to.z - from.z,
      length = Math.hypot(dx, dz),
      steps = Math.max(1, Math.ceil(length / Math.max(0.02, radius * 0.5)));
    let previous = 0;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps,
        contact = this.contactAt(from.x + dx * t, from.z + dz * t, radius, minY, maxY);
      if (!contact) { previous = t; continue; }
      // Bisect between the last free sample and this one.
      let low = previous, high = t, best = contact;
      for (let j = 0; j < 8 && i > 0; j++) {
        const mid = (low + high) / 2,
          c = this.contactAt(from.x + dx * mid, from.z + dz * mid, radius, minY, maxY);
        if (c) { high = mid; best = c; } else low = mid;
      }
      const stop = i > 0 ? low : 0;
      return {
        t: stop,
        point: { x: from.x + dx * stop, z: from.z + dz * stop },
        normal: { x: best.normal.x, z: best.normal.z },
        record: best.record,
      };
    }
    return null;
  }

  // Every collider a cylinder at (x, z) touches.
  overlapCircle(x, z, radius, minY = -Infinity, maxY = Infinity) {
    const result = [];
    for (const record of this.world.nearby(x, z, radius + 3)) {
      if (record.disabled || record.maxY <= minY || record.minY >= maxY) continue;
      if (circleContact(record, x, z, radius)) result.push(record);
    }
    return result;
  }

  // Walk with wall sliding, steps and floor rules (WorldQuery.resolveMove).
  moveAndSlide(position, dx, dz, radius = 0.42, height = 1.91) {
    return this.world.resolveMove(position, dx, dz, radius, height);
  }

  floorAt(x, z) {
    return this.world.floorAt(x, z).y;
  }

  contactAt(x, z, radius, minY, maxY) {
    let deepest = null;
    for (const record of this.world.nearby(x, z, radius + 3)) {
      if (record.disabled || record.trigger || record.maxY <= minY || record.minY >= maxY) continue;
      const c = circleContact(record, x, z, radius);
      if (c && (!deepest || c.depth > deepest.depth))
        deepest = { depth: c.depth, normal: { x: c.x, z: c.z }, record };
    }
    return deepest;
  }
}

// Whether a body overlaps record: a box ({ x, z, w, d, angle, minY, maxY },
// e.g. another record) or an upright cylinder ({ position, radius, height }
// from position.y up; radius/height default to the given ones).
const overlapContact = {};
export function bodyOverlaps(record, body, radius = 0.42, height = 1.91) {
  if (record.disabled || body.disabled) return false;
  if (body.w !== undefined)
    return record.maxY > body.minY && record.minY < body.maxY && Boolean(rectContact(body, record));
  const p = body.position, h = body.height ?? height, r = body.radius ?? radius;
  const vertical = record.inclusiveHeight && r === 0 && h === 0
    ? record.minY <= p.y && p.y <= record.maxY
    : record.maxY > p.y && record.minY < p.y + h;
  if (!vertical) return false;
  // Radius 0: the body is its feet point. A yes/no: the contact goes to scratch.
  return r > 0 ? Boolean(circleContact(record, p.x, p.z, r, overlapContact)) : contains(record, p.x, p.z);
}

// Which bodies overlap a record, frame to frame: update() returns those that
// came in, stayed and went out since the last call for that record (Unity:
// OnTriggerEnter / OnTriggerStay / OnTriggerExit). Any record can be watched,
// a trigger or solid; any body (bodyOverlaps) can come in.
export class Triggers {
  constructor() {
    this.inside = new Map(); // record -> Set of bodies
  }

  update(record, bodies, { radius = 0.42, height = 1.91 } = {}) {
    const before = this.inside.get(record) || new Set(), now = new Set(), enter = [], stay = [];
    for (const body of bodies) {
      if (body === record || !bodyOverlaps(record, body, radius, height)) continue;
      now.add(body);
      (before.has(body) ? stay : enter).push(body);
    }
    const exit = [...before].filter((body) => !now.has(body));
    if (now.size) this.inside.set(record, now);
    else this.inside.delete(record);
    return { enter, stay, exit };
  }

  // Forget a record (removed from the world): its bodies are not told.
  forget(record) {
    this.inside.delete(record);
  }
}
