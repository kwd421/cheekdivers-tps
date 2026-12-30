import { Material } from "three";

const compatible = new WeakMap();

export function allowInstanceShader(material) {
  compatible.set(material, material.onBeforeCompile);
}

export function supportsInstanceShader(material) {
  return material.onBeforeCompile === Material.prototype.onBeforeCompile ||
    compatible.get(material) === material.onBeforeCompile;
}

// Preserve winding. Only opted-in geometry has full normal transforms.
export function instanceTransform(matrix, shear) {
  const e = matrix.elements;
  if (matrix.determinant() <= 0) return false;
  if (shear) return true;
  for (let a = 0; a < 8; a += 4) for (let b = a + 4; b <= 8; b += 4) {
    const dot = e[a] * e[b] + e[a + 1] * e[b + 1] + e[a + 2] * e[b + 2];
    // sqrt, not Math.hypot: hypot's spread arguments allocate per call.
    const lengths = Math.sqrt((e[a] * e[a] + e[a + 1] * e[a + 1] + e[a + 2] * e[a + 2]) *
      (e[b] * e[b] + e[b + 1] * e[b + 1] + e[b + 2] * e[b + 2]));
    if (Math.abs(dot) > 1e-5 * lengths) return false;
  }
  return true;
}
