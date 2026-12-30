import { localPoint, footprintGap } from "../../engine/lib/geometry/rotated-rect.js";
import { smooth } from "../../engine/lib/math/scalar.js";

const TEXELS_PER_METRE = 4;
const MAX_SIZE = 1024;
const CORNER_REACH = 0.35;
// See-through or hairline records cast no meaningful ambient shadow.
const SKIP = new Set(["fence", "wire-fence", "railing", "grating", "glass", "post", "terrain"]);

// At the 1024 texel cap the outdoor map is coarser than a contact
// crease. Keep the penumbra at least two samples wide at wall height.
// The refresh rectangle must cover exactly the same falloff.
export function contactReach(sx, sz, height = 2) {
  const extra = Math.max(0, Math.max(sx, sz) - 1 / TEXELS_PER_METRE);
  return .12 + .08 * Math.min(height, 2) + extra * (1 + .9 * Math.min(height, 2));
}
// Keep the initial field. Clear only the part being rebuilt, including
// the cells under neighbours. Replaying in map order preserves corners.
export function ambientField(width, depth, records, doorways, floorHeight, region = null, field = null) {
    const nx = Math.min(MAX_SIZE, Math.ceil(width * TEXELS_PER_METRE)),
      nz = Math.min(MAX_SIZE, Math.ceil(depth * TEXELS_PER_METRE)),
      sx = width / nx, sz = depth / nz;
    if (!field) field = { nx, nz, sx, sz, open: new Float32Array(nx*nz).fill(1),
      cornerOpen: new Float32Array(nx*nz).fill(1), cornerMax: new Float32Array(nx*nz) };
    const {open, cornerOpen, cornerMax} = field;
    if (region) for (let z = region.z0; z <= region.z1; z++) {
      const start = z * nx + region.x0, end = z * nx + region.x1 + 1;
      open.fill(1, start, end);
      cornerOpen.fill(1, start, end);
      cornerMax.fill(0, start, end);
    }
    // Doors count as the wall they close (most stay shut); their leaves move,
    // so they are not static records.
    
    for (let k = 0; k < records.length + doorways.length; k++) {
      const r = k < records.length ? records[k] : doorways[k - records.length];
      if (r.disabled || SKIP.has(r.kind)) continue;
      const height = Math.min(3, r.maxY - r.minY);
      if (height < 0.15) continue;
      // Matched to GTAO by luminance profiles across the wall/floor crease
      // (peak and half-width within ~5%); table-height furniture casts about
      // the same ring, only low clutter less.
      const strength = 0.38 * smooth(0.1, 0.9, height),
        reach = contactReach(sx, sz, height),
        // Corners: wall-height boxes only, measured off their long faces
        // (a round record has none).
        corner = height >= 1.5 && r.shape !== "round" ? 0.3 : 0,
        longX = r.w >= r.d,
        c = Math.abs(Math.cos(r.angle)), s = Math.abs(Math.sin(r.angle)),
        hx = (r.w * c + r.d * s) / 2 + reach, hz = (r.w * s + r.d * c) / 2 + reach;
      const x0 = Math.max(region?.x0 ?? 0, Math.floor((r.x - hx + width / 2) / sx)),
        x1 = Math.min(region?.x1 ?? nx - 1, Math.ceil((r.x + hx + width / 2) / sx)),
        z0 = Math.max(region?.z0 ?? 0, Math.floor((r.z - hz + depth / 2) / sz)),
        z1 = Math.min(region?.z1 ?? nz - 1, Math.ceil((r.z + hz + depth / 2) / sz));
      // Reject distant records before querying the ground for lintels.
      if (x0 > x1 || z0 > z1 || r.minY - floorHeight(r.x, r.z) > .35) continue;
      for (let iz = z0; iz <= z1; iz++)
        for (let ix = x0; ix <= x1; ix++) {
          const i = iz * nx + ix,
            local = localPoint(r, (ix + 0.5) * sx - width / 2, (iz + 0.5) * sz - depth / 2),
            gap = footprintGap(r, local),
            dx = Math.abs(gap.x), dz = Math.abs(gap.z),
            d = Math.hypot(dx, dz);
          // Inside the footprint stays at full strength so filtering keeps the
          // crease itself darkest (box tops are rejected by their lift).
          if (d < reach) {
            const f = 1 - d / reach;
            // Products, so two walls meeting in a corner darken it further.
            open[i] *= 1 - strength * f * f;
          }
          // Face-on to the long side only: an outer (convex) corner sits off
          // the end of the other wall and gets nothing.
          const along = longX ? dx : dz, across = longX ? dz : dx;
          if (corner && along === 0 && across < CORNER_REACH) {
            const f = 1 - across / CORNER_REACH, value = corner * f * f;
            cornerOpen[i] *= 1 - value;
            cornerMax[i] = Math.max(cornerMax[i], value);
          }
        }
    }
    return field;
}
