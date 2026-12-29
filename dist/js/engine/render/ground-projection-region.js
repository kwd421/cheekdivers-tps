import * as THREE from "three";
import { supportsInstanceShader } from "./instance-shader.js";
import { LEVELS } from "./ground-projection-levels.js";

const CORNERS = [-1, 1];
// Fixed branches only. Leave 12.5 cm around a footprint for texel padding
// changes and small motion. The exact overlap test still runs at the leaves.
const MARGIN = 0.125;
const all = b => b.set(-Infinity, -Infinity, Infinity, Infinity);
const none = b => b.set(Infinity, Infinity, -Infinity, -Infinity), whole = b => b.set(-1, -1, 1, 1);
const widen = (b, x0, y0, x1, y1) => b.set(Math.min(b.x, x0), Math.min(b.y, y0), Math.max(b.z, x1), Math.max(b.w, y1));
const perLevel = () => Array.from({ length: LEVELS }, () => new THREE.Vector4());

// Camera crop of each stamp's full projector-depth column. Projecting only
// its flat source would miss the decal on raised, sloped and vertical faces.
// The atlas crop is kept per target (ink, light, glow: each is cleared and
// drawn only where its own sources lie; a fleet's shadows across the view
// made the light and glow atlases clear all of it for a few marks) and level
// (a level none of them shows in is not drawn), and the glowing sources'
// columns have their own camera crop (the bloom's effect pass composites the
// glow alone). Footprints are metres in the projector's plane.
export class GroundProjectionRegion {
  constructor() {
    this.bounds = new THREE.Vector4();
    this.footprintBounds = new THREE.Vector4();
    this.fixedBounds = new THREE.Vector4();
    this.glowBounds = new THREE.Vector4();
    this.column = new THREE.Vector4();
    this.crops = { ink: perLevel(), light: perLevel(), glow: perLevel() };
    // Per source, in update's order: the levels it shows in, a bit each.
    this.masks = [];
    this.point = new THREE.Vector3();
    this.instance = new THREE.Matrix4();
    this.local = new THREE.Matrix4();
    this.toView = new THREE.Matrix4();
    this.corners = Array.from({ length: 8 }, () => new THREE.Vector4());
    this.crossing = new THREE.Vector4();
    this.footprints = [];
    this.fixedFootprints = [];
    this.fixedCount = this.fixedVersion = 0;
    this.center = new THREE.Vector3();
    this.count = 0;
    this.projector = null;
  }
  // clip, glowClip: the camera crop (clip space) of all the sources' columns
  // and of the glowing ones'; pixels: the first in buffer pixels.
  update(sources, levels, camera, size, pixels, clip, glowClip) {
    whole(clip); whole(glowClip);
    pixels.set(0, 0, size.x, size.y);
    this.count = 0;
    this.projector = levels.camera;
    if (sources.some(object => !object.userData.groundProjectionStamp &&
        (!object.isMesh || object.isSkinnedMesh || object.isBatchedMesh || !object.geometry ||
          Array.isArray(object.material) || object.material.isShaderMaterial || object.material.displacementMap ||
          !supportsInstanceShader(object.material) || Object.keys(object.geometry.morphAttributes).length))) {
      this.everything(sources, levels);
      return true;
    }
    const { crops } = this, projector = this.projector;
    for (const crop of Object.values(crops)) crop.forEach(none);
    const toView = this.toView.multiplyMatrices(camera.matrixWorldInverse, projector.matrixWorld).premultiply(camera.projectionMatrix);
    const bounds = none(this.bounds), glowBounds = none(this.glowBounds);
    none(this.footprintBounds);
    for (let s = 0; s < sources.length; s++) {
      const object = sources[s];
      // The pass draws a light source into the light atlas, any other into the ink's, a glowing one into the glow's too.
      const own = object.userData.groundProjectionLight ? crops.light : crops.ink, glows = object.userData.groundProjectionBloom;
      this.local.multiplyMatrices(projector.matrixWorldInverse, object.matrixWorld);
      const stamp = object.userData.groundProjectionStamp;
      if (!stamp && !object.geometry.boundingBox) object.geometry.computeBoundingBox();
      const box = object.geometry.boundingBox;
      const count = object.isInstancedMesh ? object.count : 1;
      let mask = 0;
      for (let i = 0; i < count; i++) {
        if (object.isInstancedMesh) object.getMatrixAt(i, this.instance).premultiply(this.local);
        else this.instance.copy(this.local);
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        if (stamp) {
          // An affine image of [-1,1] in local x,z. Exactly the same bounds
          // as its corners, even with a nonuniformly scaled or tilted parent.
          const m = this.instance.elements;
          const dx = Math.abs(m[0]) + Math.abs(m[8]), dy = Math.abs(m[1]) + Math.abs(m[9]);
          minX = m[12] - dx; maxX = m[12] + dx;
          minY = m[13] - dy; maxY = m[13] + dy;
        } else for (const x of CORNERS) for (const y of CORNERS) for (const z of CORNERS) {
          const p = this.point.set(x < 0 ? box.min.x : box.max.x, y < 0 ? box.min.y : box.max.y,
            z < 0 ? box.min.z : box.max.z).applyMatrix4(this.instance);
          minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
          minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
        }
        // One atlas texel covers the bilinear footprint at the edge.
        const pad = levels.pad(minX, minY, maxX, maxY, own === crops.light || glows);
        minX -= pad; minY -= pad; maxX += pad; maxY += pad;
        let shown = 0;
        for (let k = 0; k < levels.count; k++) if (levels.shows(k, minX, minY, maxX, maxY)) shown |= 1 << k;
        if (!shown) continue;
        const column = none(this.column);
        this.includeColumn(toView, minX, minY, maxX, maxY, projector);
        if (column.x > 1 || column.y > 1 || column.z < -1 || column.w < -1) continue;
        mask |= shown;
        widen(bounds, column.x, column.y, column.z, column.w);
        if (glows) widen(glowBounds, column.x, column.y, column.z, column.w);
        (this.footprints[this.count++] ??= new THREE.Vector4()).set(minX, minY, maxX, maxY);
        widen(this.footprintBounds, minX, minY, maxX, maxY);
        for (let k = 0; k < levels.count; k++) if (shown & 1 << k) {
          widen(own[k], minX, minY, maxX, maxY);
          if (glows) widen(crops.glow[k], minX, minY, maxX, maxY);
        }
      }
      this.masks[s] = mask;
    }
    this.pixelCrop(glowBounds, size, null, glowClip);
    if (this.count) this.trackFixedFootprints();
    return this.pixelCrop(bounds, size, pixels, clip);
  }
  // Subtract the projector translation so a fixed mark stays put when
  // the camera follows the player. Measure from the last query so small
  // movements can't accumulate. Skip expired effects in registration order
  // (e.g. a flash leaving a scorch) in one linear scan. Refresh after most
  // of a barrage fades to avoid retaining a large set for a single mark.
  trackFixedFootprints() {
    const e = this.projector.matrixWorldInverse.elements, old = this.fixedFootprints;
    const expired = this.fixedCount - this.count;
    if (expired >= 0 && this.fixedCount <= 4 * this.count) {
      for (let i = 0, j = 0; j - i <= expired; j++) {
        const b = this.footprints[i], p = old[j];
        // A fading pool may shrink anywhere inside the padded search.
        // Keep that search intact. Each leaf still tests the current pool.
        if (b.x - e[12] >= p.x - MARGIN && b.y - e[13] >= p.y - MARGIN &&
            b.z - e[12] <= p.z + MARGIN && b.w - e[13] <= p.w + MARGIN) {
          if (++i === this.count) return;
        }
      }
    }
    this.fixedCount = this.count;
    this.fixedVersion++;
    const outer = this.footprintBounds;
    this.fixedBounds.set(outer.x - e[12], outer.y - e[13], outer.z - e[12], outer.w - e[13]);
    for (let i = 0; i < this.count; i++) {
      const b = this.footprints[i];
      (old[i] ??= new THREE.Vector4()).set(b.x - e[12], b.y - e[13], b.z - e[12], b.w - e[13]);
    }
  }
  // Every level whole, for each atlas that has sources: loading, and sources whose shader sets their bounds.
  everything(sources, levels) {
    this.count = 0;
    for (const crop of Object.values(this.crops)) crop.forEach(none);
    for (let s = 0; s < sources.length; s++) {
      this.masks[s] = (1 << levels.count) - 1;
      const { groundProjectionLight, groundProjectionBloom } = sources[s].userData;
      this.crops[groundProjectionLight ? "light" : "ink"].forEach(all);
      if (groundProjectionBloom) this.crops.glow.forEach(all);
    }
  }
  // Column bounds (clip space) out to whole pixels, one more each way; false: none in view (clip then holds nothing).
  pixelCrop(bounds, size, pixels, clip) {
    const x0 = Math.max(0, Math.floor((bounds.x + 1) * size.x * .5) - 1);
    const y0 = Math.max(0, Math.floor((bounds.y + 1) * size.y * .5) - 1);
    const x1 = Math.min(size.x, Math.ceil((bounds.z + 1) * size.x * .5) + 1);
    const y1 = Math.min(size.y, Math.ceil((bounds.w + 1) * size.y * .5) + 1);
    if (!(x1 > x0 && y1 > y0)) { clip.set(-1, -1, -1, -1); return false; }
    pixels?.set(x0, y0, x1 - x0, y1 - y0);
    clip.set(2 * x0 / size.x - 1, 2 * y0 / size.y - 1, 2 * x1 / size.x - 1, 2 * y1 / size.y - 1);
    return true;
  }
  // Level k of an atlas: the target's scissor and the share of the texture
  // the composite may read (clip), both the crop of its sources there; false: none.
  cropLevel(target, clip, crop, levels, k) {
    const cell = levels.cell(k), density = target.width / levels.width;
    const cellX = cell.x * density, cellY = cell.y * density, size = cell.size * density;
    const f = levels.frames[k], scale = f.z * size / 2;
    const x0 = THREE.MathUtils.clamp(Math.floor((crop.x - f.x) * scale + size / 2), 0, size);
    const y0 = THREE.MathUtils.clamp(Math.floor((crop.y - f.y) * scale + size / 2), 0, size);
    const x1 = THREE.MathUtils.clamp(Math.ceil((crop.z - f.x) * scale + size / 2), x0, size);
    const y1 = THREE.MathUtils.clamp(Math.ceil((crop.w - f.y) * scale + size / 2), y0, size);
    if (x1 === x0 || y1 === y0) { clip.set(1, 1, 0, 0); return false; }
    target.viewport.set(cellX, cellY, size, size);
    target.scissor.set(cellX + x0, cellY + y0, x1 - x0, y1 - y0);
    target.scissorTest = true;
    clip.set((cellX + x0 + .5) / target.width, (cellY + y0 + .5) / target.height,
      (cellX + x1 - .5) / target.width, (cellY + y1 - .5) / target.height);
    return true;
  }
  // Query the entire saved window, even for a branch first seen several
  // frames later (newly visible, or refitted after a placement).
  overlapsFixed(sphere) {
    const e = this.projector.matrixWorldInverse.elements;
    const p = this.center.copy(sphere.center).applyMatrix4(this.projector.matrixWorldInverse);
    return this.intersects(p.x - e[12], p.y - e[13], sphere.radius + MARGIN, this.fixedBounds, this.fixedFootprints, this.fixedCount);
  }
  overlaps(sphere) {
    if (!this.count) return true;
    const p = this.center.copy(sphere.center).applyMatrix4(this.projector.matrixWorldInverse);
    return this.intersects(p.x, p.y, sphere.radius, this.footprintBounds, this.footprints, this.count);
  }
  intersects(x, y, radius, outer, boxes, count) {
    if (x + radius < outer.x || x - radius > outer.z || y + radius < outer.y || y - radius > outer.w) return false;
    for (let i = 0; i < count; i++) {
      const b = boxes[i];
      if (x + radius >= b.x && x - radius <= b.z && y + radius >= b.y && y - radius <= b.w)
        return true;
    }
    return false;
  }
  includeColumn(toView, minX, minY, maxX, maxY, { near, far }) {
    const { corners, crossing } = this;
    for (let i = 0; i < 8; i++) {
      const p = corners[i].set(i & 1 ? maxX : minX, i & 2 ? maxY : minY, i & 4 ? -far : -near, 1).applyMatrix4(toView);
      if (p.z + p.w >= 0) this.include(p);
    }
    // Surviving vertices and intersections with the near plane bound the
    // perspective projection. Clipping against the other planes is optional.
    for (let i = 0; i < 8; i++) for (let axis = 1; axis <= 4; axis *= 2) {
      if (i & axis) continue;
      const a = corners[i], b = corners[i | axis], da = a.z + a.w, db = b.z + b.w;
      if ((da < 0) !== (db < 0)) this.include(crossing.copy(a).lerp(b, da / (da - db)));
    }
  }
  include(p) {
    const b = this.column, x = p.x / p.w, y = p.y / p.w;
    b.x = Math.min(b.x, x); b.y = Math.min(b.y, y);
    b.z = Math.max(b.z, x); b.w = Math.max(b.w, y);
  }
}
