import { clamp } from "../math/scalar.js";

// Rotated horizontal rectangles in world units, independent of game rules.
// shape "round": a vertical cylinder of diameter w (round houses, barrels).
export function localPoint(record, x, z, out = {}) {
  const a = record.angle ?? record.rotation ?? 0,
    c = Math.cos(a),
    s = Math.sin(a),
    dx = x - record.x,
    dz = z - record.z;
  out.x = dx * c - dz * s;
  out.z = dx * s + dz * c;
  return out;
}
// Scratch for the yes/no tests below (they keep no point).
const scratchPoint = {};
export function contains(record, x, z, margin = 0) {
  const p = localPoint(record, x, z, scratchPoint);
  if (record.shape === "round") {
    const distance = Math.sqrt(p.x * p.x + p.z * p.z), reach = record.w / 2 + margin;
    return record.inclusive === false ? distance < reach : distance <= reach;
  }
  return (
    Math.abs(p.x) <= record.w / 2 + margin &&
    Math.abs(p.z) <= record.d / 2 + margin
  );
}
// How far a local point lies outside the footprint, as a vector (0, 0 inside).
export function footprintGap(record, p) {
  if (record.shape === "round") {
    const l = Math.hypot(p.x, p.z), r = record.w / 2;
    return l <= r ? { x: 0, z: 0 } : { x: p.x * (1 - r / l), z: p.z * (1 - r / l) };
  }
  return { x: Math.max(0, Math.abs(p.x) - record.w / 2), z: Math.max(0, Math.abs(p.z) - record.d / 2) };
}
// The deepest contact with a union of counterclockwise outlines. Outside a
// piece push away from the nearest edge or corner, inside push through it.
function footprintContact(hulls, px, pz, radius, minY, hit) {
  let depth = 0;
  for (let k = 0; k < hulls.length; k++) {
    const hull = hulls[k], p = hull.outline;
    if (hull.maxY < minY) continue;
    let nearest = Infinity, nx, nz, inside = true;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      const x = px - p[j], z = pz - p[j + 1], dx = p[i] - p[j], dz = p[i + 1] - p[j + 1];
      const length = dx * dx + dz * dz;
      if (!length) continue;
      if (dz * x > dx * z) inside = false;
      const t = clamp((x * dx + z * dz) / length, 0, 1), a = x - t * dx, b = z - t * dz;
      const d2 = a * a + b * b;
      if (d2 < nearest) {
        nearest = d2;
        nx = d2 ? a : dz / Math.sqrt(length);
        nz = d2 ? b : -dx / Math.sqrt(length);
      }
    }
    const d = Math.sqrt(nearest) * (inside ? -1 : 1);
    if (radius - d > depth) {
      depth = radius - d;
      hit.x = nx / (d || 1);
      hit.z = nz / (d || 1);
    }
  }
  hit.depth = depth;
  return depth > 0 ? hit : null;
}

// minY selects the exposed outlines for upright bodies only. Camera and
// vehicle broad-phase tests still use the whole enclosing rectangle.
export function circleContact(record, x, z, radius, out, minY) {
  const a = record.angle ?? record.rotation ?? 0, c = Math.cos(a), s = Math.sin(a);
  const wx = x - record.x, wz = z - record.z;
  const px = wx * c - wz * s, pz = wx * s + wz * c;
  let nx, nz, depth;
  if (record.shape === "round") {
    const l = Math.hypot(px, pz), r = record.w / 2;
    if (l - r >= radius) return null;
    nx = l > 0.00001 ? px / l : 1;
    nz = l > 0.00001 ? pz / l : 0;
    depth = radius - (l - r);
  } else {
    const hx = record.w / 2, hz = record.d / 2;
    const dx = px - clamp(px, -hx, hx), dz = pz - clamp(pz, -hz, hz);
    if (Math.abs(dx) >= radius || Math.abs(dz) >= radius) return null;
    const dist = Math.hypot(dx, dz);
    if (dist >= radius) return null;
    if (minY !== undefined && record.walkHulls) {
      const contact = footprintContact(record.walkHulls, px, pz, radius, minY, scratchPoint);
      if (!contact) return null;
      nx = contact.x; nz = contact.z; depth = contact.depth;
    } else if (dist > 0.00001) {
      nx = dx / dist;
      nz = dz / dist;
      depth = radius - dist;
    } else if (hx - Math.abs(px) < hz - Math.abs(pz)) {
      nx = px >= 0 ? 1 : -1;
      nz = 0;
      depth = hx - Math.abs(px) + radius;
    } else {
      nx = 0;
      nz = pz >= 0 ? 1 : -1;
      depth = hz - Math.abs(pz) + radius;
    }
  }
  const hit = out ?? {};
  hit.x = nx * c + nz * s;
  hit.z = -nx * s + nz * c;
  hit.depth = depth;
  return hit;
}

// Box a ({ x, z, w, d, angle }) against record b (a box, or round): the way
// out of b for a, { x, z } unit (from b toward a) and depth, or null when
// they do not touch. Separating axes; a box's +z is its front.
const rectAxes = (a) => [[Math.cos(a), -Math.sin(a)], [Math.sin(a), Math.cos(a)]];
const rectReach = (w, d, a, [ax, az]) => {
  const [u, v] = rectAxes(a);
  return Math.abs(u[0] * ax + u[1] * az) * w / 2 + Math.abs(v[0] * ax + v[1] * az) * d / 2;
};
export function rectContact(a, b) {
  if (b.shape === "round") {
    const c = circleContact(a, b.x, b.z, b.w / 2);
    return c && { x: -c.x, z: -c.z, depth: c.depth };
  }
  const aa = a.angle ?? a.rotation ?? 0, ba = b.angle ?? b.rotation ?? 0, dx = a.x - b.x, dz = a.z - b.z;
  let best = null;
  for (const axis of [...rectAxes(aa), ...rectAxes(ba)]) {
    const gap = Math.abs(dx * axis[0] + dz * axis[1]) - rectReach(a.w, a.d, aa, axis) - rectReach(b.w, b.d, ba, axis);
    if (gap >= 0) return null;
    if (!best || -gap < best.depth) {
      const sign = dx * axis[0] + dz * axis[1] < 0 ? -1 : 1;
      best = { x: axis[0] * sign, z: axis[1] * sign, depth: -gap };
    }
  }
  return best;
}
