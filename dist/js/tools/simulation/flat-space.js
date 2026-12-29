import { intersectVolumeSegmentT } from "../../engine/lib/geometry/volume-query.js";
import { ballisticPassThrough } from "../../engine/lib/geometry/ballistic-pass.js";
import { circleContact } from "../../engine/lib/geometry/rotated-rect.js";

// Test/example MovementSpace. Production gameplay uses WorldQuery.
export class FlatSpace {
  constructor({ floorY = 0, width, depth, colliders = [] }) {
    this.floorY = floorY;
    this.width = width;
    this.depth = depth;
    this.colliders = colliders;
  }
  staticRevision() { return 0; }
  floorAt() { return { y: this.floorY }; }
  coverBlock() { return null; }
  coverProtects() { return null; }
  lineClear(from, to) { return !this.traceProjectile(from, to); }
  clear(from, to) { return !this.traceProjectile(from, to); }
  traceSolid(from, to) { return this.traceProjectile(from, to); }
  traceProjectile(from, to, { dynamicOnly = false, skip = null } = {}) {
    if (dynamicOnly) return null;
    let nearest = null;
    const accept = (t, record) => {
      if (t !== null && (!nearest || t < nearest.t)) nearest = { t, record };
    };
    for (const record of this.colliders) {
      if (record.disabled || ballisticPassThrough(record) || skip?.(record)) continue;
      accept(intersectVolumeSegmentT(record, from, to, 0), record);
    }
    // Flat terrain uses the production 5 cm ballistic surface offset.
    const surface = this.floorY + 0.05;
    if (from.y <= surface) accept(0, { kind: "terrain" });
    else if (to.y <= surface)
      accept((from.y - surface) / (from.y - to.y), { kind: "terrain" });
    return nearest;
  }
  blocks(record, height) {
    return !record.disabled && record.maxY >= this.floorY + 0.1 &&
      record.minY <= this.floorY + height - 0.08;
  }
  inside(x, z, radius) {
    return Math.abs(x) + radius < this.width / 2 &&
      Math.abs(z) + radius < this.depth / 2;
  }
  canStand(x, z, radius = 0.42, height = 1.91) {
    return this.inside(x, z, radius) && !this.colliders.some(record =>
      this.blocks(record, height) && circleContact(record, x, z, radius));
  }
  findStandable(x, z, radius = 0.42) {
    if (this.canStand(x, z, radius)) return { x, y: this.floorY, z };
    for (let d = 0.6; d <= 14; d += 0.6)
      for (let i = 0; i < Math.ceil(d * 10); i++) {
        const a = i / Math.ceil(d * 10) * Math.PI * 2,
          xx = x + Math.cos(a) * d, zz = z + Math.sin(a) * d;
        if (this.canStand(xx, zz, radius))
          return { x: xx, y: this.floorY, z: zz };
      }
    return { x, y: this.floorY, z };
  }
  resolveMove(position, dx, dz, radius = 0.42, height = 1.91) {
    const count = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.11)),
      stepX = dx / count, stepZ = dz / count;
    let { x, z } = position;
    for (let step = 0; step < count; step++) {
      let nx = x + stepX, nz = z + stepZ;
      if (!this.inside(nx, nz, radius)) {
        if (this.inside(nx, z, radius)) nz = z;
        else if (this.inside(x, nz, radius)) nx = x;
        else continue;
      }
      for (let pass = 0; pass < 4; pass++) {
        let hit = false;
        for (const record of this.colliders) {
          if (!this.blocks(record, height)) continue;
          const contact = circleContact(record, nx, nz, radius);
          if (!contact) continue;
          nx += contact.x * (contact.depth + 0.003);
          nz += contact.z * (contact.depth + 0.003);
          hit = true;
        }
        if (!hit) break;
      }
      if (this.canStand(nx, nz, radius, height)) { x = nx; z = nz; }
    }
    return { x, y: this.floorY, z };
  }
}
