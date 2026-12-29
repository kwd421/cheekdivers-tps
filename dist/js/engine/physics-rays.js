// REEDLINE engine: ray queries against a PhysicsWorld's bodies.
// A ray reports the body's owner: the world record that made the body, or the
// TERRAIN / roof markers. t is the fraction of the segment from -> to.
// The Jolt binding has no body filter callback, so a caller that skips some
// records asks for all hits and filters them (rayAll).

export const TERRAIN = Object.freeze({ kind: "terrain" });

export class PhysicsRays {
  constructor(J, system, filters) {
    this.J = J;
    this.query = system.GetNarrowPhaseQuery();
    this.filters = filters;
    this.owners = new Map();
    this.seen = new Set();
    this.origin = new J.RVec3(0, 0, 0);
    this.direction = new J.Vec3(0, 0, 0);
    this.rayCast = new J.RRayCast(this.origin, this.direction);
    this.settings = new J.RayCastSettings();
    // Roof sheets are hit from either side; a solid is hit once, where the ray
    // enters it (at 0 when the ray starts inside), not again where it leaves.
    this.settings.mBackFaceModeTriangles = J.EBackFaceMode_CollideWithBackFaces;
    this.settings.mBackFaceModeConvex = J.EBackFaceMode_IgnoreBackFaces;
    this.settings.mTreatConvexAsSolid = true;
    this.closest = new J.CastRayClosestHitCollisionCollector();
    this.all = new J.CastRayAllHitCollisionCollector();
    this.bodyFilter = new J.BodyFilter();
    this.shapeFilter = new J.ShapeFilter();
  }

  own(bodyIdNum, owner) { this.owners.set(bodyIdNum, owner); }
  disown(bodyIdNum) { this.owners.delete(bodyIdNum); }

  filterOf(kind) {
    const f = this.filters.get(kind);
    if (!f) throw new Error("unknown ray query: " + kind);
    return f;
  }

  cast(kind, from, to, collector) {
    const f = this.filterOf(kind);
    this.origin.Set(from.x, from.y, from.z);
    this.direction.Set(to.x - from.x, to.y - from.y, to.z - from.z);
    this.rayCast.set_mOrigin(this.origin);
    this.rayCast.set_mDirection(this.direction);
    collector.Reset();
    this.query.CastRay(this.rayCast, this.settings, collector, f.broad, f.object, this.bodyFilter, this.shapeFilter);
  }

  // Nearest hit with t <= maxT, as { t, record } into out (or a new object); null when clear.
  ray(kind, from, to, out = null, maxT = 1) {
    const c = this.closest;
    this.cast(kind, from, to, c);
    if (!c.HadHit()) return null;
    const hit = c.get_mHit(), t = hit.mFraction;
    if (t > maxT) return null;
    const result = out ?? {};
    result.t = t;
    result.record = this.owners.get(hit.mBodyID.GetIndexAndSequenceNumber()) ?? null;
    return result;
  }

  // Every body met, nearest first, once each (where the ray first meets it: a
  // heightfield or roof sheet crossed twice counts once), as { t, record }
  // pushed into hits (cleared first).
  rayAll(kind, from, to, hits = [], maxT = 1) {
    const c = this.all, seen = this.seen;
    this.cast(kind, from, to, c);
    hits.length = 0;
    if (!c.HadHit()) return hits;
    c.Sort();
    seen.clear();
    const list = c.mHits;
    for (let i = 0, n = list.size(); i < n; i++) {
      const hit = list.at(i), t = hit.mFraction, id = hit.mBodyID.GetIndexAndSequenceNumber();
      if (t > maxT) break;
      if (seen.has(id)) continue;
      seen.add(id);
      hits.push({ t, record: this.owners.get(id) ?? null });
    }
    return hits;
  }

  dispose() {
    const J = this.J;
    for (const o of [this.origin, this.direction, this.rayCast, this.settings, this.closest, this.all,
      this.bodyFilter, this.shapeFilter]) J.destroy(o);
    this.owners.clear();
  }
}
