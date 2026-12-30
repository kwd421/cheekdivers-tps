// REEDLINE engine: shapes for collision records, terrain and roof sheets.

// The shape of a collider record of half extents hx, hy, hz:
// "round" = the upright cylinder inside the box
// (radius the smaller half extent), "a-frame" = the prism whose ridge runs along d at the top, anything
// else a box. Jolt's 0.05 m convex radius must not exceed a thin wall's half.
// A static record naming a hull kind (record.hull, a key of hulls) is that
// convex hull instead: the kind's points (x, y, z, ...: the drawn model's
// hull, at most 32) are in units of the record's box (x across w, z across d,
// both about its middle, turned with it; y up its height from minY), so one
// shape per kind serves every record, scaled to its box.
// The caller owns one reference: Release() it once the body holds the shape.
export function recordShape(J, r, hx, hy, hz, hulls = null, moving = false) {
  const hull = hulls && r.hull ? hullShape(J, r.hull, hulls[r.hull]) : null;
  if (hull) return scaled(J, hull, 2 * hx, 2 * hy, 2 * hz);
  // Unique concave scenery supplies triangles in metres about the box centre.
  if (!moving && r.triangles) {
    const shape = meshShape(J, r.triangles);
    if (shape) return shape;
  }
  const convexRadius = Math.min(0.05, Math.min(hx, hy, hz) * 0.5);
  if (r.shape === "round") {
    const radius = Math.min(hx, hz);
    return held(new J.CylinderShape(hy, radius, Math.min(convexRadius, radius * 0.5)));
  }
  if (r.shape === "a-frame") {
    const shape = convexHull(J, [-hx, -hy, -hz, hx, -hy, -hz, 0, hy, -hz, -hx, -hy, hz, hx, -hy, hz, 0, hy, hz], convexRadius);
    // A degenerate prism (flat or thin) is built as its box.
    if (shape) return shape;
  }
  const half = new J.Vec3(hx, hy, hz), shape = held(new J.BoxShape(half, convexRadius));
  J.destroy(half);
  return shape;
}

// Where a record's body stands (after recordShape): a hull at the record's
// foot, other shapes (a degenerate hull's box too) at their middle.
export const recordBodyY = (r, hy, hulls = null) => hulls && r.hull && hullShapes.get(r.hull) ? r.minY : r.minY + hy;

// Hull kinds: one Jolt shape per kind for the page, built the first time a
// world meets it (a raid's records at its world's build) and shared by every
// record and world after. hullStats: each kind's vertex count and the ms
// spent building them all.
const hullShapes = new Map();
export const hullStats = { kinds: {}, ms: 0 };
function hullShape(J, id, points) {
  if (!points) return null;
  let shape = hullShapes.get(id);
  if (shape === undefined) {
    const start = performance.now();
    shape = convexHull(J, points, HULL_RADIUS);
    hullStats.ms += performance.now() - start;
    hullStats.kinds[id] = shape ? points.length / 3 : 0;
    hullShapes.set(id, shape);
  }
  return shape;
}
// A hull's rounding, in box units: none, so it stays as drawn.
const HULL_RADIUS = 0;

function scaled(J, shape, x, y, z) {
  const v = new J.Vec3(x, y, z), made = held(new J.ScaledShape(shape, v));
  J.destroy(v);
  return made;
}

// Reuse the same point stream for baked hulls and movable body plans.
export function hullSettings(J, points, radius) {
  const settings = new J.ConvexHullShapeSettings(), v = new J.Vec3();
  for (let i = 0; i < points.length; i += 3) {
    v.Set(points[i], points[i + 1], points[i + 2]);
    settings.mPoints.push_back(v);
  }
  settings.mMaxConvexRadius = radius;
  J.destroy(v);
  return settings;
}

// The convex hull of points (x, y, z, ...) as a held shape, null if degenerate.
export function convexHull(J, points, radius) {
  const settings=hullSettings(J,points,radius);
  const result = settings.Create(), shape = result.HasError() ? null : result.Get();
  shape?.AddRef();
  J.destroy(result); J.destroy(settings);
  return shape;
}

function held(shape) {
  shape.AddRef();
  return shape;
}

// The transform for a roof is baked in. Ordinary records use the body's pose.
function meshShape(J, tri, m = null) {
  if (!tri || tri.length < 9 || tri.length % 9) return null;
  const list = new J.TriangleList();
  const corner = [new J.Vec3(), new J.Vec3(), new J.Vec3()];
  list.reserve(tri.length / 9);
  for (let i = 0; i < tri.length; i += 9) {
    for (let k = 0; k < 3; k++) {
      const x = tri[i + 3 * k], y = tri[i + 3 * k + 1], z = tri[i + 3 * k + 2];
      if (!m) corner[k].Set(x, y, z);
      else corner[k].Set(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13],
        m[2] * x + m[6] * y + m[10] * z + m[14]);
    }
    const t = new J.Triangle(corner[0], corner[1], corner[2]);
    list.push_back(t);
    J.destroy(t);
  }
  for (const c of corner) J.destroy(c);
  const settings = new J.MeshShapeSettings(list);
  const result = settings.Create(), shape = result.HasError() ? null : held(result.Get());
  J.destroy(result); J.destroy(settings); J.destroy(list);
  return shape;
}

export function roofBody(J, bi, roof, layer, batchAdd) {
  const shape = meshShape(J, roof.triangles, roof.matrix);
  if (!shape) return null;
  const at = new J.RVec3(0, 0, 0), q = new J.Quat(0, 0, 0, 1);
  const bcs = new J.BodyCreationSettings(shape, at, q, J.EMotionType_Static, layer);
  const body = bi.CreateBody(bcs);
  J.destroy(bcs); J.destroy(at); J.destroy(q); shape.Release();
  const rawId = body.GetID();
  batchAdd.push_back(rawId);
  return new J.BodyID(rawId.GetIndexAndSequenceNumber());
}

export function terrainBody(J, bi, map, step, layer, batchAdd) {
  // Jolt needs an even, square sample count. Pad at the edge, keeping
  // every vertex of the visible grid at its original metre mark.
  const cols = Math.max(1, Math.round(map.width / step)), rows = Math.max(1, Math.round(map.depth / step));
  const n = Math.ceil((Math.max(cols, rows) + 3) / 2) * 2;
  const dx = map.width / cols, dz = map.depth / rows;
  const hf = new J.HeightFieldShapeSettings();
  // Jolt splits each cell on (0,0)-(1,1). A quarter turn puts this on
  // (0,1)-(1,0), the diagonal of groundSurfaceHeight and the ground mesh.
  // Local +u goes toward world -z, local +v toward world +x.
  hf.mOffset.Set(-map.depth / 2 - dz, 0, -map.width / 2 - dx);
  hf.mScale.Set(dz, 1, dx);
  hf.mSampleCount = n;
  hf.mBlockSize = 2;
  hf.mBitsPerSample = 16;
  hf.mHeightSamples.resize(n * n);
  const base = J.getPointer(hf.mHeightSamples.data()) >> 2;
  for (let v = 0; v < n; v++) {
    const wx = -map.width / 2 + Math.min(cols, Math.max(0, v - 1)) * dx;
    for (let u = 0; u < n; u++) {
      const wz = map.depth / 2 - Math.min(rows, Math.max(0, u - 1)) * dz;
      J.HEAPF32[base + v * n + u] = map.height(wx, wz);
    }
  }
  const shapeResult = hf.Create();
  const shape = shapeResult.Get();
  const at = new J.RVec3(0, 0, 0), q = new J.Quat(0, Math.SQRT1_2, 0, Math.SQRT1_2);
  const bcs = new J.BodyCreationSettings(shape, at, q, J.EMotionType_Static, layer);
  bcs.mFriction = 0.8;
  bcs.mRestitution = 0;
  const body = bi.CreateBody(bcs);
  J.destroy(bcs);
  J.destroy(shapeResult);
  J.destroy(hf);
  J.destroy(at);
  J.destroy(q);
  const rawId = body.GetID();
  batchAdd.push_back(rawId);
  return new J.BodyID(rawId.GetIndexAndSequenceNumber());
}
