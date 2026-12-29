// 공식은 three.js r187(MIT)을 따른다. Affine 4x4 matrices as flat numbers
// (column-major, bottom row 0 0 0 1) at an offset in any array.

// out[at] = the matrix of position p (x, y, z), rotation q (x, y, z, w) and
// scale s (x, y, z), each read from an array at its offset (Matrix4.compose's
// arithmetic; arrays, not number arguments, so nothing is boxed).
export function composeAffine(out, at, p, po, q, qo, s, so) {
  const x = q[qo], y = q[qo + 1], z = q[qo + 2], w = q[qo + 3];
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2, sx = s[so], sy = s[so + 1], sz = s[so + 2];
  out[at] = (1 - (yy + zz)) * sx; out[at + 1] = (xy + wz) * sx; out[at + 2] = (xz - wy) * sx; out[at + 3] = 0;
  out[at + 4] = (xy - wz) * sy; out[at + 5] = (1 - (xx + zz)) * sy; out[at + 6] = (yz + wx) * sy; out[at + 7] = 0;
  out[at + 8] = (xz + wy) * sz; out[at + 9] = (yz - wx) * sz; out[at + 10] = (1 - (xx + yy)) * sz; out[at + 11] = 0;
  out[at + 12] = p[po]; out[at + 13] = p[po + 1]; out[at + 14] = p[po + 2]; out[at + 15] = 1;
}

// A three matrix's elements (an Array) copied into out (a Float64Array): the
// flat math here is fed typed arrays only; a function given both kinds of
// array loses its optimised element access and boxes every number.
export function elementsInto(out, matrix) {
  const e = matrix.elements;
  for (let k = 0; k < 16; k++) out[k] = e[k];
  return out;
}

// out[o] = a[ao] x b[bo], summed in Matrix4.multiplyMatrices' order.
export function multiplyAffine(out, o, a, ao, b, bo) {
  const a11 = a[ao], a12 = a[ao + 4], a13 = a[ao + 8], a14 = a[ao + 12];
  const a21 = a[ao + 1], a22 = a[ao + 5], a23 = a[ao + 9], a24 = a[ao + 13];
  const a31 = a[ao + 2], a32 = a[ao + 6], a33 = a[ao + 10], a34 = a[ao + 14];
  for (let c = 0; c < 3; c++) {
    const b1 = b[bo + c * 4], b2 = b[bo + c * 4 + 1], b3 = b[bo + c * 4 + 2];
    out[o + c * 4] = a11 * b1 + a12 * b2 + a13 * b3;
    out[o + c * 4 + 1] = a21 * b1 + a22 * b2 + a23 * b3;
    out[o + c * 4 + 2] = a31 * b1 + a32 * b2 + a33 * b3;
    out[o + c * 4 + 3] = 0;
  }
  const b1 = b[bo + 12], b2 = b[bo + 13], b3 = b[bo + 14];
  out[o + 12] = a11 * b1 + a12 * b2 + a13 * b3 + a14;
  out[o + 13] = a21 * b1 + a22 * b2 + a23 * b3 + a24;
  out[o + 14] = a31 * b1 + a32 * b2 + a33 * b3 + a34;
  out[o + 15] = 1;
}

// out[o] = a[ao] x b[bo] for any 4x4 (Matrix4.multiplyMatrices, all sixteen terms).
export function multiply4(out, o, a, ao, b, bo) {
  const a11 = a[ao], a12 = a[ao + 4], a13 = a[ao + 8], a14 = a[ao + 12];
  const a21 = a[ao + 1], a22 = a[ao + 5], a23 = a[ao + 9], a24 = a[ao + 13];
  const a31 = a[ao + 2], a32 = a[ao + 6], a33 = a[ao + 10], a34 = a[ao + 14];
  const a41 = a[ao + 3], a42 = a[ao + 7], a43 = a[ao + 11], a44 = a[ao + 15];
  const b11 = b[bo], b12 = b[bo + 4], b13 = b[bo + 8], b14 = b[bo + 12];
  const b21 = b[bo + 1], b22 = b[bo + 5], b23 = b[bo + 9], b24 = b[bo + 13];
  const b31 = b[bo + 2], b32 = b[bo + 6], b33 = b[bo + 10], b34 = b[bo + 14];
  const b41 = b[bo + 3], b42 = b[bo + 7], b43 = b[bo + 11], b44 = b[bo + 15];
  out[o] = a11 * b11 + a12 * b21 + a13 * b31 + a14 * b41;
  out[o + 4] = a11 * b12 + a12 * b22 + a13 * b32 + a14 * b42;
  out[o + 8] = a11 * b13 + a12 * b23 + a13 * b33 + a14 * b43;
  out[o + 12] = a11 * b14 + a12 * b24 + a13 * b34 + a14 * b44;
  out[o + 1] = a21 * b11 + a22 * b21 + a23 * b31 + a24 * b41;
  out[o + 5] = a21 * b12 + a22 * b22 + a23 * b32 + a24 * b42;
  out[o + 9] = a21 * b13 + a22 * b23 + a23 * b33 + a24 * b43;
  out[o + 13] = a21 * b14 + a22 * b24 + a23 * b34 + a24 * b44;
  out[o + 2] = a31 * b11 + a32 * b21 + a33 * b31 + a34 * b41;
  out[o + 6] = a31 * b12 + a32 * b22 + a33 * b32 + a34 * b42;
  out[o + 10] = a31 * b13 + a32 * b23 + a33 * b33 + a34 * b43;
  out[o + 14] = a31 * b14 + a32 * b24 + a33 * b34 + a34 * b44;
  out[o + 3] = a41 * b11 + a42 * b21 + a43 * b31 + a44 * b41;
  out[o + 7] = a41 * b12 + a42 * b22 + a43 * b32 + a44 * b42;
  out[o + 11] = a41 * b13 + a42 * b23 + a43 * b33 + a44 * b43;
  out[o + 15] = a41 * b14 + a42 * b24 + a43 * b34 + a44 * b44;
}

// out[o] = a[ao]^-1 (Matrix4.invert; all zeros when singular).
export function invert4(out, o, a, ao) {
  const n11 = a[ao], n21 = a[ao + 1], n31 = a[ao + 2], n41 = a[ao + 3];
  const n12 = a[ao + 4], n22 = a[ao + 5], n32 = a[ao + 6], n42 = a[ao + 7];
  const n13 = a[ao + 8], n23 = a[ao + 9], n33 = a[ao + 10], n43 = a[ao + 11];
  const n14 = a[ao + 12], n24 = a[ao + 13], n34 = a[ao + 14], n44 = a[ao + 15];
  const t1 = n11 * n22 - n21 * n12, t2 = n11 * n32 - n31 * n12, t3 = n11 * n42 - n41 * n12;
  const t4 = n21 * n32 - n31 * n22, t5 = n21 * n42 - n41 * n22, t6 = n31 * n42 - n41 * n32;
  const t7 = n13 * n24 - n23 * n14, t8 = n13 * n34 - n33 * n14, t9 = n13 * n44 - n43 * n14;
  const t10 = n23 * n34 - n33 * n24, t11 = n23 * n44 - n43 * n24, t12 = n33 * n44 - n43 * n34;
  const det = t1 * t12 - t2 * t11 + t3 * t10 + t4 * t9 - t5 * t8 + t6 * t7;
  if (det === 0) { for (let k = 0; k < 16; k++) out[o + k] = 0; return; }
  const d = 1 / det;
  out[o] = (n22 * t12 - n32 * t11 + n42 * t10) * d;
  out[o + 1] = (n31 * t11 - n21 * t12 - n41 * t10) * d;
  out[o + 2] = (n24 * t6 - n34 * t5 + n44 * t4) * d;
  out[o + 3] = (n33 * t5 - n23 * t6 - n43 * t4) * d;
  out[o + 4] = (n32 * t9 - n12 * t12 - n42 * t8) * d;
  out[o + 5] = (n11 * t12 - n31 * t9 + n41 * t8) * d;
  out[o + 6] = (n34 * t3 - n14 * t6 - n44 * t2) * d;
  out[o + 7] = (n13 * t6 - n33 * t3 + n43 * t2) * d;
  out[o + 8] = (n12 * t11 - n22 * t9 + n42 * t7) * d;
  out[o + 9] = (n21 * t9 - n11 * t11 - n41 * t7) * d;
  out[o + 10] = (n14 * t5 - n24 * t3 + n44 * t1) * d;
  out[o + 11] = (n23 * t3 - n13 * t5 - n43 * t1) * d;
  out[o + 12] = (n22 * t8 - n12 * t10 - n32 * t7) * d;
  out[o + 13] = (n11 * t10 - n21 * t8 + n31 * t7) * d;
  out[o + 14] = (n24 * t2 - n14 * t4 - n34 * t1) * d;
  out[o + 15] = (n13 * t4 - n23 * t2 + n33 * t1) * d;
}

// out[o] = the translation by k times v[vo..vo + 2] (Matrix4.makeTranslation; k = 1 or -1).
export function translation4(out, o, v, vo, k) {
  out[o] = 1; out[o + 1] = 0; out[o + 2] = 0; out[o + 3] = 0;
  out[o + 4] = 0; out[o + 5] = 1; out[o + 6] = 0; out[o + 7] = 0;
  out[o + 8] = 0; out[o + 9] = 0; out[o + 10] = 1; out[o + 11] = 0;
  out[o + 12] = k < 0 ? -v[vo] : v[vo]; out[o + 13] = k < 0 ? -v[vo + 1] : v[vo + 1]; out[o + 14] = k < 0 ? -v[vo + 2] : v[vo + 2]; out[o + 15] = 1;
}

// out[o] = the turn about +X by a[ao] (Matrix4.makeRotationX).
export function rotationX4(out, o, a, ao) {
  const c = Math.cos(a[ao]), s = Math.sin(a[ao]);
  out[o] = 1; out[o + 1] = 0; out[o + 2] = 0; out[o + 3] = 0;
  out[o + 4] = 0; out[o + 5] = c; out[o + 6] = s; out[o + 7] = 0;
  out[o + 8] = 0; out[o + 9] = -s; out[o + 10] = c; out[o + 11] = 0;
  out[o + 12] = 0; out[o + 13] = 0; out[o + 14] = 0; out[o + 15] = 1;
}

// m[mo] into position p[po], rotation q[qo] (x, y, z, w) and scale s[so]
// (Matrix4.decompose's arithmetic: the affine determinant's sign on x's
// scale, the rotation from the scale-free upper 3x3 by
// Quaternion.setFromRotationMatrix; a zero determinant: unit scale, no turn).
export function decomposeAffine(m, mo, p, po, q, qo, s, so) {
  p[po] = m[mo + 12]; p[po + 1] = m[mo + 13]; p[po + 2] = m[mo + 14];
  const n11 = m[mo], n12 = m[mo + 4], n13 = m[mo + 8], n21 = m[mo + 1], n22 = m[mo + 5], n23 = m[mo + 9];
  const n31 = m[mo + 2], n32 = m[mo + 6], n33 = m[mo + 10];
  const det = n11 * (n22 * n33 - n23 * n32) - n12 * (n21 * n33 - n23 * n31) + n13 * (n21 * n32 - n22 * n31);
  if (det === 0) {
    s[so] = 1; s[so + 1] = 1; s[so + 2] = 1;
    q[qo] = 0; q[qo + 1] = 0; q[qo + 2] = 0; q[qo + 3] = 1;
    return;
  }
  let sx = Math.sqrt(n11 * n11 + n21 * n21 + n31 * n31);
  const sy = Math.sqrt(n12 * n12 + n22 * n22 + n32 * n32), sz = Math.sqrt(n13 * n13 + n23 * n23 + n33 * n33);
  if (det < 0) sx = -sx;
  const ix = 1 / sx, iy = 1 / sy, iz = 1 / sz;
  const m11 = n11 * ix, m21 = n21 * ix, m31 = n31 * ix, m12 = n12 * iy, m22 = n22 * iy, m32 = n32 * iy;
  const m13 = n13 * iz, m23 = n23 * iz, m33 = n33 * iz, trace = m11 + m22 + m33;
  if (trace > 0) {
    const k = 0.5 / Math.sqrt(trace + 1.0);
    q[qo + 3] = 0.25 / k; q[qo] = (m32 - m23) * k; q[qo + 1] = (m13 - m31) * k; q[qo + 2] = (m21 - m12) * k;
  } else if (m11 > m22 && m11 > m33) {
    const k = 2.0 * Math.sqrt(1.0 + m11 - m22 - m33);
    q[qo + 3] = (m32 - m23) / k; q[qo] = 0.25 * k; q[qo + 1] = (m12 + m21) / k; q[qo + 2] = (m13 + m31) / k;
  } else if (m22 > m33) {
    const k = 2.0 * Math.sqrt(1.0 + m22 - m11 - m33);
    q[qo + 3] = (m13 - m31) / k; q[qo] = (m12 + m21) / k; q[qo + 1] = 0.25 * k; q[qo + 2] = (m23 + m32) / k;
  } else {
    const k = 2.0 * Math.sqrt(1.0 + m33 - m11 - m22);
    q[qo + 3] = (m21 - m12) / k; q[qo] = (m13 + m31) / k; q[qo + 1] = (m23 + m32) / k; q[qo + 2] = 0.25 * k;
  }
  s[so] = sx; s[so + 1] = sy; s[so + 2] = sz;
}
