import { intersectVolumeSegmentT as hitVolume } from "../../engine/lib/geometry/volume-query.js";
import { ballisticPassThrough } from "../../engine/lib/geometry/ballistic-pass.js";
import { SpatialCandidates } from "../../engine/spatial-grid.js";

const EMPTY_CELL = [];
const TERRAIN = Object.freeze({ kind: "terrain" }), ROOF = Object.freeze({ kind: "roof" });
export class SightRules {
  constructor(world, roofHits) {
    this.space = world;
    this.roofHits = roofHits;
    this.candidates = new SpatialCandidates();
    // The raid's physics once built (raid-physics.js RaidPhysics: ray/rayAll):
    // its sight, sound and bullet ray queries then answer instead of the cell walk below.
    this.physics = null;
    this.rayHit = { t: 0, record: null };
    this.headSample = { x: 0.1, y: 0.1, z: 0.1 };
    this.torsoSample = { x: 0.1, y: 0.1, z: 0.1 };
  }
  trace(from, to, options) {
    return this.traceSegment(from, to, options, false);
  }
  // Trees stop bullets and muffle sound but are seen through.
  traceSegment(from, to, { vision = true, ignoreDoorId = null, all = false, sound = false } = {}, blockedOnly) {
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z,
      spatialDistance = Math.sqrt(dx * dx + dy * dy + dz * dz),
      // A percentage alone discards 64 cm on a 320 m bullet trace. Bound
      // endpoint tolerance to 2 mm, retaining the smaller short-trace margin.
      endpointT = Math.min(0.002, 0.002 / spatialDistance),
      distance = Math.hypot(dx, dz),
      candidates = this.candidates;
    if (this.physics) return this.physicsSegment(vision ? sound ? "sound" : "sight" : "bullet",
      from, to, ignoreDoorId, all, blockedOnly, 1 - endpointT);
    // A boolean query can reject a terrain-blocked ray before visiting cells.
    if (blockedOnly && this.terrainHit(from, dx, dy, dz, distance) !== null) return true;
    candidates.clear();
    // world.nearby at every sample: the moving records first, then each
    // sample's cells (adding the moving records again changes nothing).
    for (const r of this.space.dynamic) candidates.add(r);
    const samples = Math.max(1, Math.ceil(distance / 2));
    for (let i = 0; i <= samples; i++) {
      const t = i / samples,
        x = from.x + (to.x - from.x) * t,
        z = from.z + (to.z - from.z) * t;
      this.space.nearbyCells(x, z, 2.1, candidates);
    }
    const hits = all && !blockedOnly ? [] : null;
    let nearestT = Infinity, nearestRecord = null;
    for (let i = 0; i < candidates.count; i++) {
      const r = candidates.items[i];
      if (r.disabled || (ignoreDoorId && r.doorId === ignoreDoorId)) continue;
      if (vision && (r.kind === "tree" ? !sound : r.occludes === false)) continue;
      // Open mesh barriers block walking, not the entire ballistic segment.
      // Explicitly listed types only: solid walls, trunks and doors still stop bullets.
      if (
        !vision &&
        ballisticPassThrough(r)
      )
        continue;
      const t = hitVolume(r, from, to, endpointT);
      if (t === null) continue;
      if (blockedOnly) return true;
      if (hits) hits.push({ t, record: r });
      else if (t < nearestT) { nearestT = t; nearestRecord = r; }
    }
    if (!blockedOnly) {
      const terrain = this.terrainHit(from, dx, dy, dz, distance);
      if (terrain !== null) {
        if (hits) hits.push({ t: terrain, record: TERRAIN });
        else if (terrain < nearestT) { nearestT = terrain; nearestRecord = TERRAIN; }
      }
    }
    if (spatialDistance > 0.001) {
      const roofs = this.roofHits(from, dx, dy, dz, spatialDistance,
        spatialDistance * endpointT, spatialDistance * (1 - endpointT), blockedOnly);
      if (blockedOnly) return roofs === true || roofs.length > 0;
      if (roofs.length) {
        if (hits) {
          const owners = new Set();
          for (const hit of roofs) {
            if (owners.has(hit.owner)) continue;
            owners.add(hit.owner);
            hits.push({ t: hit.distance / spatialDistance, record: ROOF });
          }
        } else {
          const t = roofs[0].distance / spatialDistance;
          if (t < nearestT) { nearestT = t; nearestRecord = ROOF; }
        }
      }
    }
    if (hits) return hits.sort((a, b) => a.t - b.t);
    if (blockedOnly) return false;
    return nearestRecord ? { t: nearestT, record: nearestRecord } : null;
  }
  physicsSegment(kind, from, to, ignoreDoorId, all, blockedOnly, maxT) {
    const physics = this.physics;
    if (!all && !ignoreDoorId) {
      if (blockedOnly) return physics.ray(kind, from, to, this.rayHit, maxT) !== null;
      return physics.ray(kind, from, to, null, maxT);
    }
    const hits = physics.rayAll(kind, from, to, [], maxT);
    if (ignoreDoorId) {
      let n = 0;
      for (const h of hits) if (h.record.doorId !== ignoreDoorId) hits[n++] = h;
      hits.length = n;
    }
    if (blockedOnly) return hits.length > 0;
    return all ? hits : hits[0] ?? null;
  }
  terrainHit(from, dx, dy, dz, distance) {
    const n = Math.max(1, Math.ceil(distance / 0.8));
    for (let i = 1; i < n; i++) {
      const t = i / n;
      if (this.space.height(from.x + dx * t, from.z + dz * t) + 0.05 > from.y + dy * t) return t;
    }
    return null;
  }
  // Bullets/blasts against everything solid: static colliders and door leaves
  // (traceProjectile checks doors only with dynamicOnly). Nearest hit.
  traceSolid(from, to, { skip = null } = {}) {
    if (this.physics) return this.physicsProjectile("bullet", from, to, skip);
    const solid = this.traceProjectile(from, to, { skip }),
      door = this.traceProjectile(from, to, { dynamicOnly: true, skip });
    return !solid ? door : !door ? solid : door.t < solid.t ? door : solid;
  }
  // Ballistics include endpoints. Default sight/sound tolerance and terrain
  // sampling deliberately remain unchanged in trace() above.
  // skip(record): static records the caller resolves itself (enemy fire and
  // cover, projectile-flight.js).
  traceProjectile(from, to, { dynamicOnly = false, skip = null } = {}) {
    if (this.physics) return this.physicsProjectile(dynamicOnly ? "bullet:moving" : "bullet:static", from, to, skip);
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z,
      distance = Math.hypot(dx, dy, dz),
      candidates = dynamicOnly ? this.space.dynamic : new Set();
    if (!dynamicOnly) {
      // Rotated static bounds are already indexed. Never cache a door position.
      const size = this.space.cellSize,
        count = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (size * 0.5)));
      for (let i = 0; i <= count; i++) {
        const x = Math.floor((from.x + dx * i / count) / size),
          z = Math.floor((from.z + dz * i / count) / size);
        for (let xx = x - 1; xx <= x + 1; xx++)
          for (let zz = z - 1; zz <= z + 1; zz++)
            for (const record of this.space.cells.get(xx)?.get(zz) ?? EMPTY_CELL)
              candidates.add(record);
      }
    }
    let nearest = null;
    const accept = (t, record) => {
      if (t !== null && (!nearest || t < nearest.t)) nearest = { t, record };
    };
    for (const record of candidates) {
      if (record.disabled || ballisticPassThrough(record) || skip?.(record)) continue;
      accept(hitVolume(record, from, to, 0), record);
    }
    if (dynamicOnly) return nearest;
    const clearance = t => from.y + dy * t -
      this.space.height(from.x + dx * t, from.z + dz * t) - 0.05,
      samples = Math.max(1, Math.ceil(distance / 0.8));
    if (clearance(0) <= 0) accept(0, { kind: "terrain" });
    else for (let i = 1; i <= samples; i++) {
      const t = i / samples;
      if (nearest && t - 1 / samples > nearest.t) break;
      if (clearance(t) <= 0) {
        let low = (i - 1) / samples, high = t;
        for (let j = 0; j < 8; j++) {
          const middle = (low + high) / 2;
          if (clearance(middle) > 0) low = middle;
          else high = middle;
        }
        accept(high, { kind: "terrain" });
        break;
      }
    }
    if (distance > 1e-8) {
      const hit = this.roofHits(from, dx, dy, dz, distance, 0, distance)[0];
      if (hit) accept(hit.distance / distance, { kind: "roof" });
    }
    return nearest;
  }
  // Nearest record the query meets that skip(record) does not set aside.
  physicsProjectile(kind, from, to, skip) {
    if (!skip) return this.physics.ray(kind, from, to);
    for (const h of this.physics.rayAll(kind, from, to, this.projectileHits ||= []))
      if (!skip(h.record)) return { t: h.t, record: h.record };
    return null;
  }
  clear(from, to, options) {
    return !this.traceSegment(from, to, options, true);
  }
  exposure(eye, actor, samples = null) {
    const p = actor.position,
      crouch = actor.crouched;
    const head = samples ? samples.headPoint ||= {} : this.headSample;
    const torso = samples ? samples.torsoPoint ||= {} : this.torsoSample;
    head.x = torso.x = p.x; head.z = torso.z = p.z;
    head.y = p.y + (crouch ? 1.48 : 1.7);
    torso.y = p.y + (crouch ? 0.8 : 1.04);
    const headClear = this.clear(eye, head),
      torsoClear = this.clear(eye, torso);
    // Optional observation output reuses these same two vision rays. Do not
    // reconstruct an exposed aim point later from a cached visibility flag.
    if (samples) {
      samples.head = headClear ? head : null;
      samples.torso = torsoClear ? torso : null;
    }
    return (Number(headClear) + Number(torsoClear)) / 2;
  }
  hasExposure(eye, actor) {
    const p = actor.position, crouch = actor.crouched;
    const sample = this.headSample;
    sample.x = p.x; sample.z = p.z;
    sample.y = p.y + (actor.eyeHeight !== undefined ? actor.eyeHeight : (crouch ? 1.48 : 1.7));
    if (this.clear(eye, sample)) return true;
    if (actor.eyeHeight !== undefined) return false;
    sample.y = p.y + (crouch ? 0.8 : 1.04);
    return this.clear(eye, sample);
  }
  soundTransmission(from, to) {
    const hits = this.trace(from, to, { all: true, sound: true });
    let value = 1;
    for (const h of hits) {
      value *=
        h.record.kind === "tree"
          ? 0.93
          : h.record.kind === "terrain"
            ? 0.18
            : 0.57;
      if (value < 0.06) break;
    }
    return value;
  }
}
