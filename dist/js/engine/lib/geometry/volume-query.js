import { localPoint } from "./rotated-rect.js";
import { nearestTriangleT } from "./triangle-ray.js";

// A round record (shape "round") is the cylinder inside its box: the box
// slabs run first, then the span is clipped to the circle of diameter w.
function clipToCircle(record, ox, oz, dx, dz, enter, leave, endpointT = 0) {
  const r = record.w / 2, a = dx * dx + dz * dz, b = 2 * (ox * dx + oz * dz), c = ox * ox + oz * oz - r * r;
  if (a < 1e-12) {
    if (c > 0) return null;
  } else {
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    const q = Math.sqrt(disc);
    enter = Math.max(enter, (-b - q) / (2 * a));
    leave = Math.min(leave, (-b + q) / (2 * a));
    if (enter > leave) return null;
  }
  if (endpointT !== 0 && (leave <= endpointT || enter >= 1 - endpointT)) return null;
  return enter;
}

// Finite segments return a fraction t or null. Endpoint policy is supplied.
export function intersectVolumeSegmentT(record, from, to, endpointT) {
  // Cull candidates fetched from neighboring cells before rotating both
  // endpoints. The sum of horizontal half extents encloses any rotation.
  const reach = (record.w + record.d) / 2;
  if ((from.x - record.x > reach && to.x - record.x > reach) ||
      (record.x - from.x > reach && record.x - to.x > reach) ||
      (from.z - record.z > reach && to.z - record.z > reach) ||
      (record.z - from.z > reach && record.z - to.z > reach) ||
      (from.y < record.minY && to.y < record.minY) ||
      (from.y > record.maxY && to.y > record.maxY)) return null;
  let ax, az, bx, bz;
  // Keep both endpoint transforms and their arithmetic order independent.
  {
    const x = from.x, z = from.z;
    const a = record.angle ?? record.rotation ?? 0,
      c = Math.cos(a),
      s = Math.sin(a),
      dx = x - record.x,
      dz = z - record.z;
    ax = dx * c - dz * s;
    az = dx * s + dz * c;
  }
  {
    const x = to.x, z = to.z;
    const a = record.angle ?? record.rotation ?? 0,
      c = Math.cos(a),
      s = Math.sin(a),
      dx = x - record.x,
      dz = z - record.z;
    bx = dx * c - dz * s;
    bz = dx * s + dz * c;
  }
  let enter = 0,
    leave = 1;
  // Evaluate every slab input up front, then process x, z and y as before.
  const originX = ax, deltaX = bx - ax, lowX = -record.w / 2, highX = record.w / 2,
    originZ = az, deltaZ = bz - az, lowZ = -record.d / 2, highZ = record.d / 2,
    originY = from.y, deltaY = to.y - from.y, lowY = record.minY, highY = record.maxY;
  for (let axis = 0; axis < 3; axis++) {
    const origin = axis === 0 ? originX : axis === 1 ? originZ : originY,
      delta = axis === 0 ? deltaX : axis === 1 ? deltaZ : deltaY,
      low = axis === 0 ? lowX : axis === 1 ? lowZ : lowY,
      high = axis === 0 ? highX : axis === 1 ? highZ : highY;
    if (Math.abs(delta) < 1e-8) {
      if (origin < low || origin > high) return null;
    } else {
      let t0 = (low - origin) / delta,
        t1 = (high - origin) / delta;
      if (t0 > t1) {
        const swap = t0;
        t0 = t1;
        t1 = swap;
      }
      enter = Math.max(enter, t0);
      leave = Math.min(leave, t1);
      if (enter > leave) return null;
    }
  }
  // Box and cell bounds only narrow the search. Like the physics mesh,
  // these triangles are centred on the box, in metres before yaw.
  if (record.triangles)
    return nearestTriangleT(record.triangles, ax, from.y - (lowY + highY) * .5, az, deltaX, deltaY, deltaZ, 1, endpointT);
  if (record.shape === "round")
    return clipToCircle(record, ax, az, bx - ax, bz - az, enter, leave, endpointT);
  if (record.shape === "a-frame") {
    const height = record.maxY - record.minY,
      slope = height / (record.w / 2);
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1;
      const origin = from.y - record.minY + side * slope * ax;
      const delta = to.y - from.y + side * slope * (bx - ax);
      if (Math.abs(delta) < 1e-8) {
        if (origin > height) return null;
      } else {
        const crossing = (height - origin) / delta;
        if (delta > 0) leave = Math.min(leave, crossing);
        else enter = Math.max(enter, crossing);
        if (enter > leave) return null;
      }
    }
  }
  return endpointT === 0
    ? leave >= 0 && enter <= 1 ? Math.max(0, enter) : null
    : leave > endpointT && enter < 1 - endpointT ? Math.max(0, enter) : null;
}

// Rays return distance for a normalized world direction, or Infinity.
export function intersectVolumeRayDistance(record, ray) {
  if (!record) return Infinity;
  const origin = localPoint(record, ray.origin.x, ray.origin.z);
  const angle = record.angle ?? record.rotation ?? 0;
  const c = Math.cos(angle), s = Math.sin(angle);
  const dx = ray.direction.x * c - ray.direction.z * s, dz = ray.direction.x * s + ray.direction.z * c;
  let enter = 0, leave = Infinity;
  for (const [start, direction, low, high] of [
    [origin.x, dx, -record.w / 2, record.w / 2],
    [origin.z, dz, -record.d / 2, record.d / 2],
    [ray.origin.y, ray.direction.y, record.minY, record.maxY],
  ]) {
    if (Math.abs(direction) < 1e-8) {
      if (start < low || start > high) return Infinity;
      continue;
    }
    let a = (low - start) / direction, b = (high - start) / direction;
    if (a > b) [a, b] = [b, a];
    enter = Math.max(enter, a);
    leave = Math.min(leave, b);
    if (enter > leave) return Infinity;
  }
  if (record.triangles) return nearestTriangleT(record.triangles, origin.x,
    ray.origin.y - (record.minY + record.maxY) * .5, origin.z, dx, ray.direction.y, dz, Infinity) ?? Infinity;
  if (record.shape === "round") return clipToCircle(record, origin.x, origin.z, dx, dz, enter, leave) ?? Infinity;
  return enter;
}
