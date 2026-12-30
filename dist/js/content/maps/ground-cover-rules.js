import { segmentDistance } from "../../engine/lib/math/scalar.js";
import { shapeOverlaps } from "../../engine/areas.js";
import { SpatialGrid } from "../../engine/spatial-grid.js";

// Where grass tufts grow on an outdoor map. Two kinds, as in the original's
// meadows: a fringe along both sides of every path that hides the cut
// between soil and grass, and clumps over the open ground that gather in
// patches (a noise field) instead of an even sprinkle.
export const GRASS = {
  cell: 8, // m, road lookup grid
  river: 8, // m kept clear of the river centre line
  building: 1.5, // m kept clear around building bounds
  fringe: { step: [0.16, 0.42], from: -0.5, to: 0.25, scale: [0.75, 1.2], clearOther: 0.55 },
  meadow: { perM2: 2, patch: [11, 4.2], threshold: 0.42, clump: [1, 4], spread: 0.55,
    scale: [0.75, 1.35], roadClear: 0.25, clearing: 0.3 },
  turf: { step: 1.6, roots: Array.from({ length: 8 }, (_, i) => {
    const angle = i * 2.4, r = .325 * Math.sqrt(i + .3);
    return [r * Math.cos(angle), r * Math.sin(angle)];
  }) },
};

// The slabs and the actual turned footprints, including an open hall's
// roof and separate machinery, occupy the same ground in both grass layers.
// Scatter batches (trees and stones) describe a whole cell, not a floor.
export function builtGround(blocks, yards) {
  const grid = new SpatialGrid(GRASS.cell);
  const reserve = (x, z, w, d, angle, paved) => {
    const rect = { x, z, w, d, angle, paved };
    // Include the full spread of the largest scaled cluster (under 4 m)
    // when its centre falls across a grid line from the footprint.
    grid.set(rect, x, z, Math.hypot(w,d) / 2 + GRASS.cell / 2);
  };
  for (const { kind, x, z, w, d, rotation = 0 } of blocks) {
    if (kind === "woods" || kind === "stones" || kind === "cliff") continue;
    reserve(x, z, w, d, rotation, false);
  }
  for (const yard of yards ?? []) for (const [x,z] of yard) reserve(x,z,2,2,0,true);
  const cluster = { position:{ x:0, y:0, z:0 }, radius:0, height:0 };
  function touches(x, z, radius, pavedOnly) {
    cluster.position.x = x; cluster.position.z = z; cluster.radius = radius;
    for (const rect of grid.at(x,z))
      if ((!pavedOnly || rect.paved) && shapeOverlaps(rect,cluster)) return true;
    return false;
  }
  return {
    pavedAt: (x,z) => touches(x,z,0,true),
    reserved: (x,z,radius) => touches(x,z,radius,false),
  };
}

function roadIndex(paths, width, depth) {
  const columns = Math.ceil(width / GRASS.cell), rows = Math.ceil(depth / GRASS.cell),
    buckets = Array.from({ length: columns * rows }, () => []),
    cellOf = (x, z) => {
      const c = Math.floor((x + width / 2) / GRASS.cell), r = Math.floor((z + depth / 2) / GRASS.cell);
      return c < 0 || r < 0 || c >= columns || r >= rows ? -1 : r * columns + c;
    };
  paths.forEach((path, id) => {
    const half = path.w / 2, reach = half + 1;
    for (let j = 1; j < path.p.length; j++) {
      const a = path.p[j - 1], b = path.p[j], segment = { a, b, half, id };
      const c0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - reach + width / 2) / GRASS.cell)),
        c1 = Math.min(columns - 1, Math.floor((Math.max(a[0], b[0]) + reach + width / 2) / GRASS.cell)),
        r0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - reach + depth / 2) / GRASS.cell)),
        r1 = Math.min(rows - 1, Math.floor((Math.max(a[1], b[1]) + reach + depth / 2) / GRASS.cell));
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) buckets[r * columns + c].push(segment);
    }
  });
  // How far inside the nearest road edge (negative: outside), skipping one path.
  return (x, z, skip = -1) => {
    const cell = cellOf(x, z);
    let inside = -Infinity;
    if (cell < 0) return inside;
    for (const s of buckets[cell])
      if (s.id !== skip) inside = Math.max(inside, s.half - segmentDistance(x, z, ...s.a, ...s.b));
    return inside;
  };
}

// Smooth value noise in 0-1 (fixed hash, so a map's patches never move).
function hash(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function noise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz,
    u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz),
    a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const patch = (x, z) => 0.65 * noise(x / GRASS.meadow.patch[0], z / GRASS.meadow.patch[0])
  + 0.35 * noise(x / GRASS.meadow.patch[1] + 40, z / GRASS.meadow.patch[1]);
const between = ([a, b], t) => a + (b - a) * t;

// Density draws a prefix of each chunk, so thin each species evenly.
function shuffled(items, rng) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

// Low growth follows the edge of the worn ground, the drip line of the
// canopy and the shoulders of rocks. The middle of a trail stays open.
// Never put these on a different floor from their own roots.
function undergrowth({ paint, surfaces, blocks }, width, depth, rng, blocked, add) {
  const { cells, tiles, step } = paint, w = Math.ceil(width / step), d = Math.ceil(depth / step);
  const edge = new Set([surfaces.yard, surfaces.trail, surfaces.bank].map(id => tiles.indexOf(id) + 1));
  edge.delete(0);
  const clump = (x, z, radius, scale, count, species) => {
    const heading = rng() * 6.28;
    for (let i = 0; i < count; i++) {
      const a = heading + i * 2.4, r = radius * Math.sqrt(rng());
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (!blocked(px, pz)) add(px, pz, scale * (.66 + rng() * .54), species);
    }
  };
  for (let j = 1; j < d - 1; j++) for (let i = 1; i < w - 1; i++) {
    const k = j * w + i;
    if (cells[k] || !(edge.has(cells[k - 1]) || edge.has(cells[k + 1]) || edge.has(cells[k - w]) || edge.has(cells[k + w]))) continue;
    const x = (i + .5) * step - width / 2, z = (j + .5) * step - depth / 2;
    if (patch(x - 114, z + 13) + rng() * .27 < .45) continue;
    clump(x, z, .65, 1.17, 3, null);
    if (rng() < .34) clump(x, z, 1.18, .92, 3, rng() < .53 ? "bloom" : "leaf");
  }
  for (const b of blocks) {
    const woods = b.kind === "woods";
    if (!woods && b.kind !== "stones" && b.kind !== "cliff") continue;
    const centres = b.kind === "cliff" ? [[b.x, b.z, b.w / 2]] : b.parts;
    if (!centres) continue;
    for (const [x, z, size] of centres) {
      if (size < .55 || rng() < (woods ? .29 : .42)) continue;
      const side = rng() * 6.28;
      const r = woods ? .76 + rng() * 1.48 : size + .38;
      const cx = x + Math.cos(side) * r, cz = z + Math.sin(side) * r;
      clump(cx, cz, 1.16, 1.4, 5, null);
      clump(cx, cz, 1.13, woods ? 1.25 + .60 * patch(x, z) : .98, 4, "leaf");
      if (rng() < .34) clump(cx, cz, 1.63, 1.03, 4, "bloom");
    }
  }
}

// data: paths [{p, w}], clearings [{x, z, r}], buildings (bounds {x, z, w, d}),
// height(x, z), width/depth (m, centred), holes [{x0, x1, z0, z1} or {x, z, r}] left bare.
export function groundCoverPlacements(data, riverX, rng) {
  const { width, depth } = data, items = [], roadInside = roadIndex(data.paths, width, depth);
  const blocked = (x, z) =>
    Math.abs(x) > width / 2 - 1 || Math.abs(z) > depth / 2 - 1 ||
    Math.abs(x - riverX(z)) < GRASS.river ||
    (data.holes || []).some((r) => (r.at ? r.at(x, z) : r.r ? Math.hypot(x - r.x, z - r.z) < r.r : x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1)) ||
    data.buildings.some((b) => Math.abs(x - b.x) < b.w / 2 + GRASS.building && Math.abs(z - b.z) < b.d / 2 + GRASS.building);
  const add = (x, z, scale, species = null) => {
    const y = data.height(x, z), rotation = rng() * Math.PI * 2;
    if (!data.moisture) {
      if (!data.reserved?.(x,z,.7*scale)) items.push({ x, z, y, scale, rotation });
      return;
    }
    // The local tangent keeps the blades rooted across a tuft on hillsides.
    const dx = data.height(x + .5, z) - data.height(x - .5, z);
    const dz = data.height(x, z + .5) - data.height(x, z - .5);
    const slope = dx * dx + dz * dz;
    if (slope > (data.turf ? .065 : .42)) return;
    const wet = data.moisture(x, z);
    if (species === "bloom" && (wet < .32 || slope > .2)) return;
    const variant = species ? .82 * noise(x / 12 - 53, z / 12 + 6) + .18 * hash(x, z) : 0;
    scale *= .77 + .42 * wet - .45 * slope;
    // The fan can grow off-centre and lean into the doorway. Check its
    // final spread after scaling, not only the centre of the patch.
    if (data.reserved?.(x,z,scale * (data.turf || species ? 1.3 : 1.65))) return;
    if (data.turf) {
      // A tangent can cross a step or a painted edge between its samples.
      // Check the actual roots of this patch in their final orientation.
      const c = Math.cos(rotation) * scale, s = Math.sin(rotation) * scale;
      for (const [u, v] of GRASS.turf.roots) {
        const px = u * c + v * s, pz = v * c - u * s;
        if (blocked(x + px, z + pz) || roadInside(x + px, z + pz) > -meadow.roadClear ||
            Math.abs(data.height(x + px, z + pz) - (y + px * dx + pz * dz)) > .06) return;
      }
    }
    items.push({ x, z, y, scale, rotation, dx, dz, wet, species, variant });
  };

  const { fringe, meadow } = GRASS;
  // The short layer occupies the thin side of the same meadow patches.
  // Its jittered grid is sampled once with its own seed after tall growth.
  if (data.turf) {
    const { step } = GRASS.turf;
    for (let row = -depth / 2; row < depth / 2; row += step)
      for (let col = -width / 2; col < width / 2; col += step) {
        const x = col + step * (.12 + .76 * rng()), z = row + step * (.12 + .76 * rng());
        if (patch(x, z) > meadow.threshold - .06 + .43 * rng() ||
            blocked(x, z) || roadInside(x, z) > -1 || data.clearings.some(p => Math.hypot(x - p.x, z - p.z) < p.r + 1.4)) continue;
        add(x, z, 1.02 + .28 * rng());
      }
    return shuffled(items, rng);
  }
  data.paths.forEach((path, id) => {
    for (let j = 1; j < path.p.length; j++) {
      const [ax, az] = path.p[j - 1], [bx, bz] = path.p[j], length = Math.hypot(bx - ax, bz - az);
      if (!length) continue;
      const nx = (bz - az) / length, nz = -(bx - ax) / length;
      for (let t = rng() * fringe.step[1]; t < length; t += between(fringe.step, rng()))
        for (const side of [-1, 1]) {
          const offset = path.w / 2 + between([fringe.from, fringe.to], rng()),
            x = ax + ((bx - ax) * t) / length + nx * side * offset,
            z = az + ((bz - az) * t) / length + nz * side * offset;
          if (blocked(x, z) || roadInside(x, z, id) > -fringe.clearOther) continue;
          add(x, z, between(fringe.scale, rng()));
        }
    }
  });

  const tries = Math.round(width * depth * meadow.perM2);
  for (let i = 0; i < tries; i++) {
    const x = (rng() - 0.5) * width, z = (rng() - 0.5) * depth,
      chance = (patch(x, z) - meadow.threshold) / (1 - meadow.threshold);
    if (rng() > chance * chance * 2.2 || (data.moisture && chance <= 0)) continue;
    const thin = data.clearings.some((p) => Math.hypot(x - p.x, z - p.z) < p.r * 0.85);
    if (thin && rng() > meadow.clearing) continue;
    // A few dense floral patches among the grasses, separated by
    // stretches of short turf. Keep the same budget of clumps.
    const field = data.growth && chance > .19 && noise(x / 9 + 51, z / 9);
    const species = field && field > .68 && rng() < .21 ? "bloom"
      : field && field < .28 && rng() < .09 ? "leaf" : null;
    const clump = Math.round(between(meadow.clump, rng()));
    for (let k = 0; k < clump; k++) {
      const px = x + (rng() - 0.5) * 2 * meadow.spread, pz = z + (rng() - 0.5) * 2 * meadow.spread;
      if (blocked(px, pz) || roadInside(px, pz) > -meadow.roadClear) continue;
      add(px, pz, between(meadow.scale, rng()), species);
    }
  }
  if (data.growth && data.moisture) undergrowth(data.growth, width, depth, rng, blocked, add);
  return shuffled(items, rng);
}
