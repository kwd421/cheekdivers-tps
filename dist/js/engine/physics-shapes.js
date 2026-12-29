// REEDLINE engine: body overlap queries against a PhysicsWorld's bodies.
// overlapUpright asks which records an upright cylinder (an actor's body)
// overlaps and how far, sideways, to push the cylinder out of each. Jolt's
// broad phase finds the records whose bounds meet the cylinder's box; the band
// is kept by each record's own minY / maxY, and the way out and its depth are
// the record's own 2D contact (circleContact: exposed outlines, upright
// boxes or cylinders) in doubles, from where the record is now. Jolt's
// narrow phase is not asked: it works in floats, and a
// push rounded to floats turns last-bit differences between JS engines into
// different walks (and costs more than the contact). Ask with a query whose
// layer the ground does not block (physics-layers.js, ground: false).

import { circleContact } from "./lib/geometry/rotated-rect.js";

const byPlace = (a, b) => b.depth - a.depth || a.record.x - b.record.x || a.record.z - b.record.z || a.record.minY - b.record.minY ||
  a.record.angle - b.record.angle || a.record.w - b.record.w || a.record.d - b.record.d;
const CONTACT = {};
// The broad phase's bounds are floats: the asked box reaches this far past the
// cylinder so a record touching the band's edge in doubles is still found
// (the band and contact tests below are exact).
const SLACK = 1e-3;

export class PhysicsShapes {
  // live: { queries, world, stale() } of the PhysicsWorld: while stale() (a
  // ball flies, the next step moves the moving bodies) world.moving records
  // are met where they are now, not where their bodies are.
  constructor(J, system, filters, owners, live = null) {
    this.live = live;
    this.J = J;
    this.query = system.GetBroadPhaseQuery();
    this.filters = filters;
    this.owners = owners;
    this.box = new J.AABox();
    this.min = new J.Vec3(0, 0, 0);
    this.max = new J.Vec3(0, 0, 0);
    // Body keys the broad phase reports, filled by the collector below.
    this.keys = [];
    const keys = this.keys, collector = this.collector = new J.CollideShapeBodyCollectorJS();
    collector.Reset = () => { keys.length = 0; };
    // A BodyID is one uint32 (its index and sequence number), read in place.
    collector.AddHit = (id) => { keys.push(J.HEAPU32[id >> 2]); };
    this.found = new Set();
    this.pool = [];
  }

  // Every record of query `kind` that the cylinder of radius at (x, z) meets
  // between heights minY and maxY (a record counts when its maxY >= minY and
  // its minY <= maxY), once each, as { record, x, z, depth } pushed into hits
  // (cleared first), deepest first: (x, z) is the unit sideways direction
  // that moves the cylinder out, depth how far. The hit objects are reused by
  // the next overlapUpright call.
  overlapUpright(kind, x, z, radius, minY, maxY, hits = []) {
    const f = this.filters.get(kind);
    if (!f) throw new Error("unknown body query: " + kind);
    const keys = this.keys, found = this.found;
    this.min.Set(x - radius - SLACK, minY - SLACK, z - radius - SLACK);
    this.max.Set(x + radius + SLACK, maxY + SLACK, z + radius + SLACK);
    this.box.set_mMin(this.min);
    this.box.set_mMax(this.max);
    keys.length = 0;
    this.query.CollideAABox(this.box, this.collector, f.broad, f.object);
    for (const h of hits) this.pool.push(h);
    hits.length = 0;
    // "<name>:static" asks no moving record (physics-layers.js).
    const [name, part] = kind.split(":"), stale = part !== "static" && this.live?.stale() ? this.live.world.moving : null;
    if (!keys.length && !stale?.length) return hits;
    found.clear();
    if (stale) {
      const q = this.live.queries[name], blocks = q.blocks ?? q;
      for (const record of stale) {
        found.add(record);
        // Bounding circle first: most moving records are far away.
        const reach = radius + 0.5 * Math.hypot(record.w ?? 0, record.d ?? 0) + SLACK;
        if (Math.abs(record.x - x) <= reach && Math.abs(record.z - z) <= reach && blocks(record))
          this.#meet(record, x, z, radius, minY, maxY, hits);
      }
    }
    for (let i = 0; i < keys.length; i++) {
      const record = this.owners.get(keys[i]);
      if (!record || found.has(record)) continue;
      found.add(record);
      this.#meet(record, x, z, radius, minY, maxY, hits);
    }
    // Deepest first; the broad phase's own order depends on when bodies were added.
    if (hits.length > 1) hits.sort(byPlace);
    return hits;
  }

  #meet(record, x, z, radius, minY, maxY, hits) {
    // A record switched off since the world last settled is gone already;
    // ground and roofs (no footprint) are not walls.
    if (record.disabled || record.w === undefined || record.maxY < minY || record.minY > maxY) return;
    const contact = circleContact(record, x, z, radius, CONTACT, minY);
    if (!contact) return;
    const out = this.pool.pop() ?? {};
    out.record = record; out.x = contact.x; out.z = contact.z; out.depth = contact.depth;
    hits.push(out);
  }

  dispose() {
    const J = this.J;
    for (const o of [this.box, this.min, this.max, this.collector]) J.destroy(o);
  }
}
