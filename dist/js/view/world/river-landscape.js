import * as THREE from "three";
import { profileBank, groveShape, bridgeShape } from "./river-profile.js";

export class RiverLandscape {
  constructor() {
    this.uniforms = { riverLand: { value: null }, riverGrid: { value: new THREE.Vector2() } };
    this.shapes = [];
  }
  grove(trees, pine) {
    for (const { x, y, z, s } of trees)
      this.shapes.push(groveShape(x, y, z, s, pine));
  }
  rock(x, y, z, radius, height) {
    this.shapes.push({ x, y, z, radius, height });
  }
  bridge(x, y, z, length, width, angle, rise) {
    this.shapes.push(bridgeShape(x, y, z, length, width, angle, rise));
  }
  bake(geometry) {
    const { width, height, widthSegments: sx, heightSegments: sz } = geometry.parameters;
    const nx = sx + 1, nz = sz + 1, dx = width / sx, dz = height / sz;
    const points = geometry.attributes.position;
    const data = profileBank(nx, nz, dx, dz, i => points.getY(i), this.shapes,
      THREE.DataUtils.toHalfFloat, THREE.DataUtils.fromHalfFloat);
    this.shapes.length = 0;
    const texture = new THREE.DataTexture(data, nx, nz, THREE.RGBAFormat, THREE.HalfFloatType);
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    this.uniforms.riverLand.value = texture;
    this.uniforms.riverGrid.value.set(1 / (dx * nx), 1 / (dz * nz));
  }
  dispose() { this.uniforms.riverLand.value?.dispose(); }
}
