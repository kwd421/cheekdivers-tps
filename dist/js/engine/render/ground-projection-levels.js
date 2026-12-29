import * as THREE from "three";

// The ground map the marks are drawn into, seen along one oblique direction
// for every mark: a vertical projector cannot leave an image on a vertical
// wall, and flat-ground positions keep their meaning.
const DIRECTION = new THREE.Vector3(0.35, 1, 0.25).normalize();
const BACK = 350, NEAR = 0.1, FAR = 800; // m along the direction: the projector's stand, its depth range
const MIN_HALF = 16, MARGIN = 12; // m: the base level's least half width; past the camera's footprint
const BASE = 2048, CELL = 1024; // texels across the base level, across each wider one
const OUTER = 4; // wider levels at most, each twice as wide as the one inside it
const FADE = 0.1; // a level's outer share that blends into the next
export const LEVELS = 1 + OUTER;
const CORNERS = [-1, 1];
const vectors = () => Array.from({ length: LEVELS }, () => new THREE.Vector4());

// How the ground around the focus is shared out between maps.
// - A camera looking down (reach 0): one map over the view's own footprint.
// - A camera looking level (reach: how far it sees, m): maps nested about
//   the focus, each twice as wide as the one inside it, out to the reach (a
//   clipmap; a shadow cascade's fixed, texel-snapped intervals). How far a
//   mark shows and how sharp it is hang on its distance from the focus,
//   never on the camera's angle: its footprint runs to the horizon at one
//   angle and ends at 200 m two degrees lower, so the one map stretched over
//   it held 16 m, then 17 cm a texel (until 2026-12).
// An atlas holds all the levels: the base at its left, the wider ones (half
// its texels) in fours beside it.
export class GroundLevels {
  constructor() {
    const p = this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, NEAR, FAR);
    // A fixed basis keeps the projector's metre coordinates comparable as
    // the focus moves. Only its translation follows the player.
    p.position.copy(DIRECTION).multiplyScalar(BACK);
    p.lookAt(0, 0, 0);
    this.halves = new Float64Array(LEVELS).fill(MIN_HALF);
    // For the composite: world -> metres in the projector's plane (xy) and
    // its clip depth; a level's middle (m), one over its half width and its
    // blended share; its place in the atlas (offset, size).
    this.projector = new THREE.Matrix4();
    this.frames = vectors();
    this.cells = vectors();
    this.right = new THREE.Vector3();
    this.up = new THREE.Vector3();
    this.near = new THREE.Vector3();
    this.ray = new THREE.Vector3();
    this.unit = p.projectionMatrix.clone();
    this.setReach(0);
  }
  // reach: how far (m) a camera looking level sees; 0: one that looks down.
  setReach(reach) {
    this.count = 1;
    for (this.halves[0] = MIN_HALF; this.count < LEVELS && this.halves[this.count - 1] < reach; this.count++)
      this.halves[this.count] = this.halves[this.count - 1] * 2;
    this.nested = reach > 0;
    // Broad light pools and bloom need fewer samples than ink, whose
    // stamps also carry fine lines. Both use the same normalized cells.
    this.lightStep = this.nested ? 2 : 1;
    this.width = this.count > 1 ? BASE + 2 * CELL : BASE;
    this.height = BASE;
    for (let k = 0; k < LEVELS; k++) {
      const { x, y, size } = this.cell(k);
      this.cells[k].set(x / this.width, y / this.height, size / this.width, size / this.height);
    }
  }
  // Level k's square of the atlas, texels.
  cell(k) {
    return k ? { x: BASE + (k - 1) % 2 * CELL, y: (k - 1 >> 1) * CELL, size: CELL } : { x: 0, y: 0, size: BASE };
  }
  texel(k) { return 2 * this.halves[k] / (k ? CELL : BASE); }
  // Half the width (m) the camera's view spans on the ground at the focus'
  // height, plus high receivers. Intersect rays instead of depending on a
  // particular camera FOV or yaw.
  footprint(camera, focus) {
    let half = MIN_HALF;
    for (const x of CORNERS) for (const y of CORNERS) {
      const near = this.near.set(x, y, -1).unproject(camera);
      const ray = this.ray.set(x, y, 1).unproject(camera).sub(near).normalize();
      const t = (focus.y - near.y) / ray.y;
      if (t > 0 && Number.isFinite(t)) {
        near.addScaledVector(ray, Math.min(t, 300)).applyMatrix4(this.camera.matrixWorldInverse);
        half = Math.max(half, Math.abs(near.x) + MARGIN, Math.abs(near.y) + MARGIN);
      }
    }
    return half;
  }
  // Stands the projector over the focus.
  frame(camera, focus) {
    const p = this.camera;
    p.position.copy(focus).addScaledVector(DIRECTION, BACK);
    p.updateMatrixWorld();
    this.projector.multiplyMatrices(this.unit, p.matrixWorldInverse);
    if (!this.nested) this.halves[0] = this.footprint(camera, focus);
    // Anchor each level's texels in world space while the camera follows the player.
    const x = focus.dot(this.right.setFromMatrixColumn(p.matrixWorld, 0)), y = focus.dot(this.up.setFromMatrixColumn(p.matrixWorld, 1));
    for (let k = 0; k < this.count; k++) {
      // Integer steps on both grids prevent shimmer on slow camera pans.
      const texel = this.texel(k) * this.lightStep;
      this.frames[k].set(Math.round(x / texel) * texel - x, Math.round(y / texel) * texel - y, 1 / this.halves[k], this.nested ? FADE : 0);
    }
  }
  // Points the projector's camera at level k.
  project(k) {
    const p = this.camera, { x, y } = this.frames[k], half = this.halves[k];
    p.left = x - half; p.right = x + half;
    p.bottom = y - half; p.top = y + half;
    p.updateProjectionMatrix();
  }
  // Level k is read somewhere in a rectangle (m): within its reach, and not all in the level inside it.
  shows(k, x0, y0, x1, y1) {
    const { x, y } = this.frames[k], half = this.halves[k];
    return x1 >= x - half && x0 <= x + half && y1 >= y - half && y0 <= y + half && !(k && this.holds(k - 1, x0, y0, x1, y1));
  }
  // The whole rectangle lies in level k short of its blended share.
  holds(k, x0, y0, x1, y1) {
    const { x, y, w } = this.frames[k], half = this.halves[k] * (1 - w);
    return x0 >= x - half && x1 <= x + half && y0 >= y - half && y1 <= y + half;
  }
  // The widest texel the rectangle is drawn with: the filter's reach past its edge.
  pad(x0, y0, x1, y1, light = false) {
    let k = 0;
    while (k < this.count - 1 && !this.holds(k, x0, y0, x1, y1)) k++;
    return this.texel(k) * (light ? this.lightStep : 1);
  }
}
