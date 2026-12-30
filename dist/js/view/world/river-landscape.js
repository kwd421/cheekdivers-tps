import * as THREE from "three";

// One profile per terrain vertex for every reach of water in the field.
// R is solid earth, G..B a second interval above it (room under a bough
// or a bridge). A distinguishes the crown from the underside of a deck.
// Where A is zero, R - G is the clear run to the next upright object.
// These are heights, never baked colours. Light, ripples and the eye move.
const half = THREE.DataUtils.toHalfFloat;
const metres = THREE.DataUtils.fromHalfFloat;

// Two sweeps of the field grid give the distance to a tree or span in
// grid steps. A diagonal is at least 1/sqrt(2) times the Manhattan distance.
// Keep a cell for interpolation. The empty interval below ground holds the
// result, so an open lake needs neither a new sampler nor another pass.
function clearRuns(data, nx, nz, cell) {
  const steps = new Uint8Array(nx * nz);
  for (let i = 0; i < steps.length; i++) {
    if (data[4*i+3]) continue;
    steps[i] = 1 + Math.min(30, i % nx ? steps[i-1] : 30, i >= nx ? steps[i-nx] : 30);
  }
  for (let i = steps.length - 1; i >= 0; i--) {
    if (!steps[i]) continue;
    if ((i+1) % nx) steps[i] = Math.min(steps[i], steps[i+1] + 1);
    if (i + nx < steps.length) steps[i] = Math.min(steps[i], steps[i+nx] + 1);
    const clear = Math.max(0, steps[i] * Math.SQRT1_2 - 1) * cell;
    data[4*i+1] = half(metres(data[4*i]) - clear);
  }
}

export class RiverLandscape {
  constructor() {
    this.uniforms = { riverLand: { value: null }, riverGrid: { value: new THREE.Vector2() } };
    this.shapes = [];
  }
  grove(trees, pine) {
    for (const { x, y, z, s } of trees)
      this.shapes.push({ x, y, z, s, radius: s * (pine ? 2.08 : 2.42), pine });
  }
  rock(x, y, z, radius, height) {
    this.shapes.push({ x, y, z, radius, height });
  }
  bridge(x, y, z, length, width, angle, rise) {
    this.shapes.push({ x, y, z, radius: Math.hypot(length, width) * .5, length, width,
      cos: Math.cos(angle), sin: Math.sin(angle), slope: rise / length });
  }
  bake(geometry) {
    const { width, height, widthSegments: sx, heightSegments: sz } = geometry.parameters;
    const nx = sx + 1, nz = sz + 1, dx = width / sx, dz = height / sz;
    const data = new Uint16Array(nx * nz * 4), points = geometry.attributes.position;
    for (let i = 0; i < nx * nz; i++)
      data[4*i] = data[4*i+1] = data[4*i+2] = half(points.getY(i));
    for (const shape of this.shapes) {
      const { x, y, z, radius, s, pine } = shape;
      const x0 = Math.max(0, Math.floor((x-radius)/dx + sx/2)), x1 = Math.min(sx, Math.ceil((x+radius)/dx + sx/2));
      const z0 = Math.max(0, Math.floor((z-radius)/dz + sz/2)), z1 = Math.min(sz, Math.ceil((z+radius)/dz + sz/2));
      for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
        const k = (j * nx + i) * 4, u = (i - sx/2) * dx - x, v = (j - sz/2) * dz - z;
        let lo, hi, ink;
        if (shape.length) {
          const along = u * shape.cos - v * shape.sin, across = u * shape.sin + v * shape.cos;
          if (Math.abs(along) > shape.length / 2 || Math.abs(across) > shape.width / 2) continue;
          lo = y + along * shape.slope - .53;
          hi = lo + .63 + (Math.abs(across) > shape.width * .32 ? .64 : 0);
          ink = -1;
        } else {
          const d = Math.hypot(u, v), r = d / radius;
          if (r > 1) continue;
          if (!s) {
            const tip = y + shape.height * Math.sqrt(1 - r*r);
            if (tip > metres(data[k])) data[k] = half(tip);
            continue;
          }
          const cap = Math.sqrt(1 - r*r);
          lo = y + s * (pine ? 2.83 + r * .43 : 5.45 - 1.82 * cap);
          hi = y + s * (pine ? 8.86 - 5.36 * r : 5.7 + 2.01 * cap);
          if (d < .74 * Math.max(dx,dz)) lo = y;
          ink = pine ? .56 : 1;
        }
        if (metres(data[k+2]) > hi) continue;
        data[k+1] = half(lo);
        data[k+2] = half(hi);
        data[k+3] = half(ink);
      }
    }
    this.shapes.length = 0;
    clearRuns(data, nx, nz, Math.min(dx, dz));
    const texture = new THREE.DataTexture(data, nx, nz, THREE.RGBAFormat, THREE.HalfFloatType);
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    this.uniforms.riverLand.value = texture;
    this.uniforms.riverGrid.value.set(1 / (dx * nx), 1 / (dz * nz));
  }
  dispose() { this.uniforms.riverLand.value?.dispose(); }
}
