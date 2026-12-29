import * as THREE from "three";

// The ground's height under a stretch of water, baked once at load into a
// small half-float texture, so a water shader knows its depth (surface y
// minus ground) without a depth pass: shallow colour and shore foam follow
// the real bank. height(x, z) is the map's ground function; bounds
// [x0, x1, z0, z1] in metres; texels `texel` m apart, at most `max` a side
// (a bigger stretch takes coarser texels). Heights are stored above the
// lowest one (`base`), which keeps half-float steps small.
// `near(x0, x1, z0, z1)`, if given, says whether a block of 8 x 8 texels
// can hold water: the rest skip the ground function (a long river's box is
// mostly dry land) and read as high ground.
export function bakeShoreHeights(height, [x0, x1, z0, z1], { texel = 0.5, max = 1024, near = null } = {}) {
  const step = Math.max(texel, (x1 - x0) / max, (z1 - z0) / max);
  const nx = Math.max(2, Math.ceil((x1 - x0) / step)), nz = Math.max(2, Math.ceil((z1 - z0) / step));
  const values = new Float32Array(nx * nz).fill(NaN);
  let base = Infinity, top = -Infinity;
  for (let bj = 0; bj < nz; bj += 8)
    for (let bi = 0; bi < nx; bi += 8) {
      if (near && !near(x0 + bi * step, x0 + (bi + 8) * step, z0 + bj * step, z0 + (bj + 8) * step)) continue;
      for (let j = bj; j < Math.min(nz, bj + 8); j++)
        for (let i = bi; i < Math.min(nx, bi + 8); i++) {
          const y = height(x0 + (i + 0.5) * step, z0 + (j + 0.5) * step);
          values[j * nx + i] = y;
          if (y < base) base = y;
          if (y > top) top = y;
        }
    }
  if (base === Infinity) base = top = 0;
  for (let k = 0; k < values.length; k++) if (Number.isNaN(values[k])) values[k] = top + 10;
  const half = new Uint16Array(values.length);
  for (let k = 0; k < values.length; k++) half[k] = THREE.DataUtils.toHalfFloat(values[k] - base);
  const texture = new THREE.DataTexture(half, nx, nz, THREE.RedFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return { texture, origin: new THREE.Vector2(x0, z0), size: new THREE.Vector2(nx * step, nz * step), base };
}
