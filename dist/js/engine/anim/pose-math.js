// 공식은 three.js r187(MIT)을 따른다. Quaternion and vector arithmetic on flat
// numbers at an offset in any array (x, y, z, w; x, y, z), in three's exact
// operation order, so a pose worked out here equals the same steps on
// THREE.Quaternion / THREE.Vector3 bit for bit (tools/tests/anim-core.test.mjs).
// Every function reads its inputs before it writes, so out may be one of
// them. Fractions (t, angles) come as (array, offset) too: a fractional
// number passed into a call V8 does not inline is boxed (a 16-byte
// HeapNumber); one read from a typed array is not. No allocation.

// out = a x b (Quaternion.multiplyQuaternions).
export function qMultiply(out, o, a, ao, b, bo) {
  const qax = a[ao], qay = a[ao + 1], qaz = a[ao + 2], qaw = a[ao + 3];
  const qbx = b[bo], qby = b[bo + 1], qbz = b[bo + 2], qbw = b[bo + 3];
  out[o] = qax * qbw + qaw * qbx + qay * qbz - qaz * qby;
  out[o + 1] = qay * qbw + qaw * qby + qaz * qbx - qax * qbz;
  out[o + 2] = qaz * qbw + qaw * qbz + qax * qby - qay * qbx;
  out[o + 3] = qaw * qbw - qax * qbx - qay * qby - qaz * qbz;
}

// Quaternion.normalize.
export function qNormalize(q, o) {
  let l = Math.sqrt(q[o] * q[o] + q[o + 1] * q[o + 1] + q[o + 2] * q[o + 2] + q[o + 3] * q[o + 3]);
  if (l === 0) { q[o] = 0; q[o + 1] = 0; q[o + 2] = 0; q[o + 3] = 1; return; }
  l = 1 / l;
  q[o] = q[o] * l; q[o + 1] = q[o + 1] * l; q[o + 2] = q[o + 2] * l; q[o + 3] = q[o + 3] * l;
}

// q (at o) slerped toward b by ts[to] (Quaternion.slerp: this = q, qb = b).
export function qSlerp(q, o, b, bo, ts, to) {
  let t = ts[to];
  const ax = q[o], ay = q[o + 1], az = q[o + 2], aw = q[o + 3];
  let x = b[bo], y = b[bo + 1], z = b[bo + 2], w = b[bo + 3], dot = ax * x + ay * y + az * z + aw * w;
  if (dot < 0) { x = -x; y = -y; z = -z; w = -w; dot = -dot; }
  let s = 1 - t;
  const near = !(dot < 0.9995);
  if (!near) { const theta = Math.acos(dot), sin = Math.sin(theta); s = Math.sin(s * theta) / sin; t = Math.sin(t * theta) / sin; }
  q[o] = ax * s + x * t; q[o + 1] = ay * s + y * t; q[o + 2] = az * s + z * t; q[o + 3] = aw * s + w * t;
  if (near) qNormalize(q, o); // small angles: lerp, then normalise
}

// Quaternion.setFromAxisAngle: a[ao..ao + 2] the axis (as given, not
// renormalised), a[ao + 3] the angle.
export function qFromAxisAngle(out, o, a, ao) {
  const half = a[ao + 3] / 2, s = Math.sin(half);
  out[o] = a[ao] * s; out[o + 1] = a[ao + 1] * s; out[o + 2] = a[ao + 2] * s; out[o + 3] = Math.cos(half);
}

// Quaternion.setFromUnitVectors(from at f[fo], to at t[to]), both unit length.
export function qFromUnitVectors(out, o, f, fo, t, to) {
  const fx = f[fo], fy = f[fo + 1], fz = f[fo + 2], tx = t[to], ty = t[to + 1], tz = t[to + 2];
  let r = fx * tx + fy * ty + fz * tz + 1;
  if (r < 1e-8) {
    r = 0;
    if (Math.abs(fx) > Math.abs(fz)) { out[o] = -fy; out[o + 1] = fx; out[o + 2] = 0; out[o + 3] = r; }
    else { out[o] = 0; out[o + 1] = -fz; out[o + 2] = fy; out[o + 3] = r; }
  } else {
    out[o] = fy * tz - fz * ty; out[o + 1] = fz * tx - fx * tz; out[o + 2] = fx * ty - fy * tx; out[o + 3] = r;
  }
  qNormalize(out, o);
}

// Quaternion.setFromRotationMatrix on a pure rotation given as a 3x3,
// column-major at m[mo] (m11 m21 m31 m12 ...).
export function qFromBasis(out, o, m, mo) {
  const m11 = m[mo], m21 = m[mo + 1], m31 = m[mo + 2], m12 = m[mo + 3], m22 = m[mo + 4], m32 = m[mo + 5];
  const m13 = m[mo + 6], m23 = m[mo + 7], m33 = m[mo + 8];
  const trace = m11 + m22 + m33;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1.0);
    out[o + 3] = 0.25 / s; out[o] = (m32 - m23) * s; out[o + 1] = (m13 - m31) * s; out[o + 2] = (m21 - m12) * s;
  } else if (m11 > m22 && m11 > m33) {
    const s = 2.0 * Math.sqrt(1.0 + m11 - m22 - m33);
    out[o + 3] = (m32 - m23) / s; out[o] = 0.25 * s; out[o + 1] = (m12 + m21) / s; out[o + 2] = (m13 + m31) / s;
  } else if (m22 > m33) {
    const s = 2.0 * Math.sqrt(1.0 + m22 - m11 - m33);
    out[o + 3] = (m13 - m31) / s; out[o] = (m12 + m21) / s; out[o + 1] = 0.25 * s; out[o + 2] = (m23 + m32) / s;
  } else {
    const s = 2.0 * Math.sqrt(1.0 + m33 - m11 - m22);
    out[o + 3] = (m21 - m12) / s; out[o] = (m13 + m31) / s; out[o + 1] = (m23 + m32) / s; out[o + 2] = 0.25 * s;
  }
}

// v (at o) turned by unit quaternion q (Vector3.applyQuaternion); conjugate: by its inverse.
export function vApplyQuat(v, o, q, qo, conjugate = false) {
  const vx = v[o], vy = v[o + 1], vz = v[o + 2], k = conjugate ? -1 : 1;
  const qx = q[qo] * k, qy = q[qo + 1] * k, qz = q[qo + 2] * k, qw = q[qo + 3];
  const tx = 2 * (qy * vz - qz * vy), ty = 2 * (qz * vx - qx * vz), tz = 2 * (qx * vy - qy * vx);
  v[o] = vx + qw * tx + qy * tz - qz * ty;
  v[o + 1] = vy + qw * ty + qz * tx - qx * tz;
  v[o + 2] = vz + qw * tz + qx * ty - qy * tx;
}

// v (at o) times affine matrix m (Vector3.applyMatrix4, w divide included).
export function vApplyMatrix(v, o, m, mo = 0) {
  const x = v[o], y = v[o + 1], z = v[o + 2];
  const w = 1 / (m[mo + 3] * x + m[mo + 7] * y + m[mo + 11] * z + m[mo + 15]);
  v[o] = (m[mo] * x + m[mo + 4] * y + m[mo + 8] * z + m[mo + 12]) * w;
  v[o + 1] = (m[mo + 1] * x + m[mo + 5] * y + m[mo + 9] * z + m[mo + 13]) * w;
  v[o + 2] = (m[mo + 2] * x + m[mo + 6] * y + m[mo + 10] * z + m[mo + 14]) * w;
}

// Vector3.normalize (divideScalar(length || 1)).
export function vNormalize(v, o) {
  const k = 1 / (Math.sqrt(v[o] * v[o] + v[o + 1] * v[o + 1] + v[o + 2] * v[o + 2]) || 1);
  v[o] = v[o] * k; v[o + 1] = v[o + 1] * k; v[o + 2] = v[o + 2] * k;
}

// Quaternion.setFromEuler for order XYZ, the angles at e[eo..eo + 2].
export function qFromEulerXYZ(out, o, e, eo) {
  const x = e[eo], y = e[eo + 1], z = e[eo + 2];
  const c1 = Math.cos(x / 2), c2 = Math.cos(y / 2), c3 = Math.cos(z / 2);
  const s1 = Math.sin(x / 2), s2 = Math.sin(y / 2), s3 = Math.sin(z / 2);
  out[o] = s1 * c2 * c3 + c1 * s2 * s3;
  out[o + 1] = c1 * s2 * c3 - s1 * c2 * s3;
  out[o + 2] = c1 * c2 * s3 + s1 * s2 * c3;
  out[o + 3] = c1 * c2 * c3 - s1 * s2 * s3;
}
