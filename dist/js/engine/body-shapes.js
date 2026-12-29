import { packedArray } from "./lib/object-shape.js";
import { Vec3 } from "./lib/math/vec3.js";
import { Mat4 } from "./lib/math/mat4.js";

// REEDLINE engine: body collision shapes (Godot CollisionShape3D queries).
// A body's shapes come from its hit pose source (contracts/hit-pose.js):
// ellipsoids on its anchors. Rays (the cursor, line checks) and moving
// spheres (bullets, radius given by the caller) are tested against them here;
// game code never measures a body itself.

// The quick test before a body's volumes: a ball this round, 1 m over its
// root. A body larger than it (a colossus) is cut to it unless the query asks
// for the whole body (`whole`).
export const BODY_BOUND = 1.35;

// Reused scratch storage; the hit query is synchronous and never retains it.
const local = new Mat4(),
  world = new Mat4(),
  inverse = new Mat4();
const anchor = new Mat4(), poseOrigin = { x: 0, y: 0, z: 0 };
// Caller-owned scratch: a source copies into it without retaining it. Valid only
// within this synchronous query, until the next volume read.
const volumeData = { matrix: packedArray(16), center: [0, 0, 0],
  radii: [0, 0, 0], weakPoint: false, part: null };
const start = new Vec3(),
  delta = new Vec3(),
  surfaceNormal = new Vec3();

function normalizeSurfaceNormal() {
  const length = Math.hypot(surfaceNormal.x, surfaceNormal.y, surfaceNormal.z);
  if (!(length > 0) || !Number.isFinite(length)) return false;
  surfaceNormal.divideScalar(length);
  return true;
}
function ellipsoidSurfaceNormal(transform, parameter) {
  const x = start.x + delta.x * parameter,
    y = start.y + delta.y * parameter,
    z = start.z + delta.z * parameter,
    e = transform.elements;
  // The unit-sphere gradient becomes a world-space ellipsoid normal through
  // the inverse transpose. A transformed ray direction is not a normal.
  surfaceNormal.set(e[0] * x + e[1] * y + e[2] * z,
    e[4] * x + e[5] * y + e[6] * z,
    e[8] * x + e[9] * y + e[10] * z);
  return normalizeSurfaceNormal();
}
function copySurfaceNormal(valid, normalOut) {
  // No output allocation on a miss. Without normalOut, a successful query owns
  // its vector; with it, the caller owns its lifetime and must copy before reuse.
  return valid ? (normalOut || new Vec3()).copy(surfaceNormal) : null;
}

// direction is normalized in world space. Do NOT normalize it after transforming
// into ellipsoid space: the quadratic parameter must remain a world distance.
export function intersectActor(
  actor,
  origin,
  direction,
  options,
) {
  const source = actor.hitPose;
  return source ? intersectPose(source, origin, direction, options) : null;
}
function meetsBound(source, origin, direction, maxDistance, padding) {
  source.origin(poseOrigin);
  const p = poseOrigin,
    x = origin.x - p.x,
    y = origin.y - p.y - 1,
    z = origin.z - p.z;
  const b = x * direction.x + y * direction.y + z * direction.z;
  const radius = BODY_BOUND + padding * 2;
  const discriminant = b * b - (x * x + y * y + z * z - radius * radius);
  return discriminant >= 0 && -b + Math.sqrt(discriminant) >= 0 && -b - Math.sqrt(discriminant) <= maxDistance;
}
export function intersectPose(
  source,
  origin,
  direction,
  { from = 0, maxDistance = Infinity, weakOnly = false, padding = 0, normalOut = null, flight = false, whole = false } = {},
) {
  // flight: the volumes bullets hit (readFlightVolume), else what the cursor points at.
  // whole: every volume is tested, also past BODY_BOUND.
  // weakOnly: the weak points alone.
  // from: where on the ray the query starts; a volume it starts inside is met there.
  const count = flight ? source.flightCount : source.count;
  if (!count) return null;
  if (!whole && !meetsBound(source, origin, direction, maxDistance, padding)) return null;
  let nearest = maxDistance,
    weakPoint = false, part = null,
    found = false,
    normalValid = false;
  for (let i = 0; i < count; i++) {
    if (!flight && weakOnly && !source.isWeakPoint(i)) continue;
    if (flight) source.readFlightVolume(i, volumeData);
    else source.readVolume(i, volumeData);
    const volume = volumeData;
    local.makeScale(
      volume.radii[0] + padding,
      volume.radii[1] + padding,
      volume.radii[2] + padding,
    );
    local.setPosition(...volume.center);
    world.multiplyMatrices(anchor.fromArray(volume.matrix), local);
    inverse.copy(world).invert();
    start.copy(origin).applyMatrix4(inverse);
    delta.copy(origin).add(direction).applyMatrix4(inverse).sub(start);
    const a = delta.lengthSq(),
      dot = start.dot(delta),
      c = start.lengthSq() - 1;
    const disc = dot * dot - a * c;
    if (a <= 0 || disc < 0 || !Number.isFinite(a)) continue;
    const root = Math.sqrt(disc),
      near = (-dot - root) / a,
      far = (-dot + root) / a;
    const distance = near >= from ? near : far >= from ? from || far : null;
    if (distance !== null && distance < nearest) {
      nearest = distance;
      weakPoint = volume.weakPoint; part = volume.part;
      found = true;
      normalValid = ellipsoidSurfaceNormal(inverse, distance);
    }
  }
  return found ? { distance: nearest, weakPoint, part,
    normal: copySurfaceNormal(normalValid, normalOut) } : null;
}

// Moving-sphere queries use a normalized tick fraction, not a normalized
// relative ray. Inverses are prepared lazily once per body/tick.
const nodeScale = new Vec3();
export function prepareFlightVolumes(source, cache, tick, radius = 0) {
  if (cache.tick === tick && cache.radius === radius) return;
  cache.tick = tick; cache.radius = radius;
  const count = source?.flightCount || 0;
  for (let i = 0; i < count; i++) {
    const entry = cache.volumes[i] ||= { inverse: new Mat4(), weakPoint: false, part: null };
    source.readFlightVolume(i, volumeData);
    const volume = volumeData;
    anchor.fromArray(volume.matrix).scaleOf(nodeScale);
    local.makeScale(volume.radii[0] + radius / nodeScale.x,
      volume.radii[1] + radius / nodeScale.y, volume.radii[2] + radius / nodeScale.z);
    local.setPosition(...volume.center);
    world.multiplyMatrices(anchor, local);
    entry.inverse.copy(world).invert();
    entry.weakPoint = volume.weakPoint; entry.part = volume.part;
  }
  cache.volumes.length = count;
}
function sphereSegment(x, y, z, dx, dy, dz, radius, limit) {
  const a = dx * dx + dy * dy + dz * dz,
    c = x * x + y * y + z * z - radius * radius;
  if (!Number.isFinite(a) || !Number.isFinite(c)) return null;
  if (c <= 0) return 0;
  if (a <= 1e-16) return null;
  const b = x * dx + y * dy + z * dz,
    disc = b * b - a * c;
  if (disc < 0 || !Number.isFinite(disc)) return null;
  const t = (-b - Math.sqrt(disc)) / a;
  return t >= 0 && t <= limit ? t : null;
}
// How far on the ground from its root a body's bullet volumes reach, at least
// BODY_BOUND (any turn of the body; for a broad grid).
export function flightReach(source) {
  let reach = BODY_BOUND;
  source.origin(poseOrigin);
  for (let i = 0; i < (source.flightCount || 0); i++) {
    source.readFlightVolume(i, volumeData);
    const { center, radii } = volumeData;
    start.set(center[0], center[1], center[2]).applyMatrix4(anchor.fromArray(volumeData.matrix));
    reach = Math.max(reach, Math.hypot(start.x - poseOrigin.x, start.z - poseOrigin.z) + Math.max(radii[0], radii[2]));
  }
  return reach;
}
// radius: the moving sphere's (a bullet's). whole: also past BODY_BOUND.
export function intersectFlightActor(record, from, to, tick, limit = 1, normalOut = null, radius = 0, whole = false) {
  const { pose, movement, current, cache } = record,
    dx = to.x - from.x - movement.x,
    dy = to.y - from.y - movement.y,
    dz = to.z - from.z - movement.z;
  // Use the current pose while subtracting previous-to-current root translation.
  start.copy(from).add(movement);
  if (!whole && sphereSegment(start.x - current.x, start.y - current.y - 1,
    start.z - current.z, dx, dy, dz, BODY_BOUND + radius, limit) === null) return null;
  prepareFlightVolumes(pose, cache, tick, radius);
  let nearest = limit, found = false, weakPoint = false, part = null, normalValid = false;
  for (const volume of cache.volumes) {
    start.copy(from).add(movement).applyMatrix4(volume.inverse);
    delta.set(from.x + movement.x + dx, from.y + movement.y + dy,
      from.z + movement.z + dz).applyMatrix4(volume.inverse).sub(start);
    const t = sphereSegment(start.x, start.y, start.z,
      delta.x, delta.y, delta.z, 1, nearest);
    if (t !== null && (!found || t < nearest)) {
      nearest = t; found = true; weakPoint = volume.weakPoint; part = volume.part;
      // Initial overlap remains t=0. Its radial gradient supplies the normal of
      // this volume; at its exact center no unique normal exists, so return null.
      normalValid = ellipsoidSurfaceNormal(volume.inverse, t);
    }
  }
  return found ? { t: nearest, weakPoint, part,
    normal: copySurfaceNormal(normalValid, normalOut) } : null;
}
