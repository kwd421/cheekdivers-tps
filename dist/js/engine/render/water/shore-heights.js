import * as THREE from "three";
import { sampleShore } from "./shore-grid.js";

export function bakeShoreHeights(height, bounds, options) {
  const [x0, , z0] = bounds;
  const { values, nx, nz, step, base } = sampleShore(height, bounds, options);
  const half = new Uint16Array(values.length);
  for (let k = 0; k < values.length; k++) half[k] = THREE.DataUtils.toHalfFloat(values[k] - base);
  const texture = new THREE.DataTexture(half, nx, nz, THREE.RedFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return { texture, origin: new THREE.Vector2(x0, z0), size: new THREE.Vector2(nx * step, nz * step), base };
}
