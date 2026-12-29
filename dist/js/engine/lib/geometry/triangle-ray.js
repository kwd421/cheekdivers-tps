// Ray against placed triangle sets, as plain numbers. The steps and formulas
// follow three.js r187 (MIT) Raycaster.intersectObjects over double-sided
// Meshes, so the answers match the old proxy-mesh path bit for bit:
// world bounding sphere, ray into local space, local bounding box, then the
// watertight ray/triangle test, hit point back to world, near/far, sorted.
// A set: { owner, matrix[16], inverse[16] (column-major), sphere [x,y,z,r]
// (world), box [minX,minY,minZ,maxX,maxY,maxZ] (local), triangles (local
// xyz, 9 numbers per triangle) }. engine/contracts/space.js RoofSpace.

function sphereMiss(s, ox, oy, oz, dx, dy, dz, span) {
  const cx = s[0], cy = s[1], cz = s[2], r = s[3];
  const ex = ox - cx, ey = oy - cy, ez = oz - cz;
  if (ex * ex + ey * ey + ez * ez <= r * r) return false;
  if (r < 0) return true;
  const vx = cx - ox, vy = cy - oy, vz = cz - oz;
  const tca = vx * dx + vy * dy + vz * dz;
  const d2 = (vx * vx + vy * vy + vz * vz) - tca * tca, r2 = r * r;
  if (d2 > r2) return true;
  const thc = Math.sqrt(r2 - d2), t0 = tca - thc, t1 = tca + thc;
  if (t1 < 0) return true;
  const t = t0 < 0 ? t1 : t0;
  const hx = ox - (ox + dx * t), hy = oy - (oy + dy * t), hz = oz - (oz + dz * t);
  return hx * hx + hy * hy + hz * hz > span ** 2;
}

function boxMiss(b, ox, oy, oz, dx, dy, dz) {
  let tmin, tmax, tymin, tymax, tzmin, tzmax;
  const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
  if (ix >= 0) { tmin = (b[0] - ox) * ix; tmax = (b[3] - ox) * ix; }
  else { tmin = (b[3] - ox) * ix; tmax = (b[0] - ox) * ix; }
  if (iy >= 0) { tymin = (b[1] - oy) * iy; tymax = (b[4] - oy) * iy; }
  else { tymin = (b[4] - oy) * iy; tymax = (b[1] - oy) * iy; }
  if ((tmin > tymax) || (tymin > tmax)) return true;
  if (tymin > tmin || isNaN(tmin)) tmin = tymin;
  if (tymax < tmax || isNaN(tmax)) tmax = tymax;
  if (iz >= 0) { tzmin = (b[2] - oz) * iz; tzmax = (b[5] - oz) * iz; }
  else { tzmin = (b[5] - oz) * iz; tzmax = (b[2] - oz) * iz; }
  if ((tmin > tzmax) || (tzmin > tmax)) return true;
  if (tzmax < tmax || tmax !== tmax) tmax = tzmax;
  return tmax < 0;
}

// Woop, Benthin, Wald watertight test, both faces. Distance along the
// direction, or null.
function triangleT(t, i, ox, oy, oz, dx, dy, dz) {
  const aox = t[i] - ox, aoy = t[i + 1] - oy, aoz = t[i + 2] - oz;
  const box = t[i + 3] - ox, boy = t[i + 4] - oy, boz = t[i + 5] - oz;
  const cox = t[i + 6] - ox, coy = t[i + 7] - oy, coz = t[i + 8] - oz;
  const adx = Math.abs(dx), ady = Math.abs(dy), adz = Math.abs(dz);
  let dkx, dky, dkz, akx, aky, akz, bkx, bky, bkz, ckx, cky, ckz;
  if (adx >= ady && adx >= adz) {
    dkz = dx; akz = aox; bkz = box; ckz = cox;
    if (dx >= 0) { dkx = dy; dky = dz; akx = aoy; aky = aoz; bkx = boy; bky = boz; ckx = coy; cky = coz; }
    else { dkx = dz; dky = dy; akx = aoz; aky = aoy; bkx = boz; bky = boy; ckx = coz; cky = coy; }
  } else if (ady >= adz) {
    dkz = dy; akz = aoy; bkz = boy; ckz = coy;
    if (dy >= 0) { dkx = dz; dky = dx; akx = aoz; aky = aox; bkx = boz; bky = box; ckx = coz; cky = cox; }
    else { dkx = dx; dky = dz; akx = aox; aky = aoz; bkx = box; bky = boz; ckx = cox; cky = coz; }
  } else {
    dkz = dz; akz = aoz; bkz = boz; ckz = coz;
    if (dz >= 0) { dkx = dx; dky = dy; akx = aox; aky = aoy; bkx = box; bky = boy; ckx = cox; cky = coy; }
    else { dkx = dy; dky = dx; akx = aoy; aky = aox; bkx = boy; bky = box; ckx = coy; cky = cox; }
  }
  if (dkz === 0) return null;
  const sx = dkx / dkz, sy = dky / dkz, sz = 1 / dkz;
  const ax = akx - sx * akz, ay = aky - sy * akz;
  const bx = bkx - sx * bkz, by = bky - sy * bkz;
  const cx = ckx - sx * ckz, cy = cky - sy * ckz;
  const u = cx * by - cy * bx, v = ax * cy - ay * cx, w = bx * ay - by * ax;
  if ((u < 0 || v < 0 || w < 0) && (u > 0 || v > 0 || w > 0)) return null;
  const det = u + v + w;
  if (det === 0) return null;
  const tScaled = sz * (u * akz + v * bkz + w * ckz);
  if (det > 0 ? tScaled < 0 : tScaled > 0) return null;
  return tScaled / det;
}

// A collider already clipped to its local box. Keep the direction's scale
// so the same test gives a segment fraction or a ray distance.
export function nearestTriangleT(triangles, ox, oy, oz, dx, dy, dz, far, endpointT = 0) {
  let nearest = null;
  for (let i = 0; i < triangles.length; i += 9) {
    const t = triangleT(triangles, i, ox, oy, oz, dx, dy, dz);
    if (t === null || t > far || (endpointT && (t <= endpointT || t >= far - endpointT))) continue;
    if (nearest === null || t < nearest) nearest = t;
  }
  return nearest;
}

// origin {x,y,z}; direction {x,y,z} as the caller scaled it (not
// renormalised). Returns [{ owner, distance }] nearest first, or a boolean
// when the caller only asks whether the ray is blocked.
export function rayTriangleSets(sets, origin, direction, near, far, anyOnly = false) {
  const ox = origin.x, oy = origin.y, oz = origin.z,
    dx = direction.x, dy = direction.y, dz = direction.z,
    rx = ox + dx * near, ry = oy + dy * near, rz = oz + dz * near,
    hits = anyOnly ? null : [];
  for (const set of sets) {
    if (sphereMiss(set.sphere, rx, ry, rz, dx, dy, dz, far - near)) continue;
    const e = set.inverse;
    const iw = 1 / (e[3] * ox + e[7] * oy + e[11] * oz + e[15]);
    const lox = (e[0] * ox + e[4] * oy + e[8] * oz + e[12]) * iw,
      loy = (e[1] * ox + e[5] * oy + e[9] * oz + e[13]) * iw,
      loz = (e[2] * ox + e[6] * oy + e[10] * oz + e[14]) * iw;
    let ldx = e[0] * dx + e[4] * dy + e[8] * dz,
      ldy = e[1] * dx + e[5] * dy + e[9] * dz,
      ldz = e[2] * dx + e[6] * dy + e[10] * dz;
    const scale = 1 / (Math.sqrt(ldx * ldx + ldy * ldy + ldz * ldz) || 1);
    ldx *= scale; ldy *= scale; ldz *= scale;
    if (boxMiss(set.box, lox, loy, loz, ldx, ldy, ldz)) continue;
    const t = set.triangles, m = set.matrix;
    for (let i = 0; i < t.length; i += 9) {
      const k = triangleT(t, i, lox, loy, loz, ldx, ldy, ldz);
      if (k === null) continue;
      const px = lox + ldx * k, py = loy + ldy * k, pz = loz + ldz * k;
      const pw = 1 / (m[3] * px + m[7] * py + m[11] * pz + m[15]);
      const ex = ox - (m[0] * px + m[4] * py + m[8] * pz + m[12]) * pw,
        ey = oy - (m[1] * px + m[5] * py + m[9] * pz + m[13]) * pw,
        ez = oz - (m[2] * px + m[6] * py + m[10] * pz + m[14]) * pw;
      const distance = Math.sqrt(ex * ex + ey * ey + ez * ez);
      if (distance < near || distance > far) continue;
      if (anyOnly) return true;
      hits.push({ owner: set.owner, distance });
    }
  }
  return anyOnly ? false : hits.sort((a, b) => a.distance - b.distance);
}
