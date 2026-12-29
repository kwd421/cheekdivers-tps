// Non-indexed triangles in metres about the collider centre, grouped by
// connected solid. Clip buried edges at the local height of the feet once.
// A separate convex outline per piece leaves the gaps between them open.
export function walkHulls(record, counts, footHeight) {
  const t = record.triangles, y = record.minY + record.height / 2;
  const angle = record.angle ?? record.rotation ?? 0, c = Math.cos(angle), s = Math.sin(angle), hulls = [];
  const above = i => y + t[i + 1] - footHeight(record.x + t[i] * c + t[i + 2] * s, record.z + t[i + 2] * c - t[i] * s);
  let start = 0;
  for (const count of counts ?? [t.length / 9]) {
    const points = [], end = start + count * 9;
    let maxY = -Infinity;
    for (let i = start; i < end; i += 3) {
      const x = t[i], z = t[i + 2], j = i % 9 === 6 ? i - 6 : i + 3;
      const a = above(i), b = above(j);
      maxY = Math.max(maxY, y + t[i + 1]);
      if (a >= 0) points.push([x, z]);
      if ((a < 0) !== (b < 0)) {
        const k = a / (a - b);
        points.push([x + k * (t[j] - x), z + k * (t[j + 2] - z)]);
      }
    }
    start = end;
    const outline = convexBoundary(points);
    if (outline.length >= 6) hulls.push({ maxY, outline });
  }
  return hulls;
}

function convexBoundary(points) {
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const ring = [];
  for (let pass = 0; pass < 2; pass++) {
    const start = ring.length;
    for (const p of points) {
      while (ring.length >= start + 2) {
        const a = ring[ring.length - 2], b = ring[ring.length - 1];
        if ((b[0] - a[0]) * (p[1] - a[1]) > (b[1] - a[1]) * (p[0] - a[0]) + 1e-8) break;
        ring.pop();
      }
      ring.push(p);
    }
    ring.pop();
    points.reverse();
  }
  return Float64Array.from(ring.flat()); // Transfer the coordinates with the world data.
}

// At most `max` points (x, y, z, ...) of a point cloud's convex hull: for
// each of a set of directions (the six axes, then a Fibonacci sphere) the
// point farthest along it, as many directions as keep the distinct points
// within max. Their hull lies inside the cloud's and touches it at every
// chosen point (a collider never larger than the model, its bounds kept).
export function hullPoints(xyz, max = 32) {
  for (let n = max * 4; n > 0; n--) {
    const chosen = supportPoints(xyz, n);
    if (chosen.length / 3 <= max) return chosen;
  }
  return [];
}

function supportPoints(xyz, n) {
  const picked = new Set(), golden = Math.PI * (3 - Math.sqrt(5));
  const directions = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  for (let i = 0; i < n; i++) {
    const y = 1 - 2 * (i + 0.5) / n, r = Math.sqrt(1 - y * y), a = golden * i;
    directions.push([Math.cos(a) * r, y, Math.sin(a) * r]);
  }
  for (const [dx, dy, dz] of directions) {
    let best = -1, far = -Infinity;
    for (let i = 0; i < xyz.length; i += 3) {
      const d = xyz[i] * dx + xyz[i + 1] * dy + xyz[i + 2] * dz;
      if (d > far + 1e-9) { far = d; best = i; }
    }
    if (best >= 0) picked.add(best);
  }
  // Points at the same place count once.
  const seen = new Set(), out = [];
  for (const i of [...picked].sort((a, b) => a - b)) {
    const key = `${xyz[i].toFixed(4)},${xyz[i + 1].toFixed(4)},${xyz[i + 2].toFixed(4)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(xyz[i], xyz[i + 1], xyz[i + 2]);
  }
  return out;
}
