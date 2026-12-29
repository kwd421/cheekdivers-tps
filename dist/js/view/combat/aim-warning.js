import * as THREE from "three";

export const SEGMENTS = 32;
const TRACE_OPTIONS = { vision: false };
// Enemy-owned geometry inherits the same disclosure as its model. Segment
// clipping additionally keeps the warning out of undiscovered peripheral space.
export class AimWarning {
  constructor(enemy) {
    this.enemy = enemy;
    this.positions = new Float32Array(SEGMENTS * 6);
    this.endPoint = new THREE.Vector3();
    this.startPoint = new THREE.Vector3();
    this.finishPoint = new THREE.Vector3();
    this.inverseWorldMatrix = new THREE.Matrix4();
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(this.positions, 3),
    );
    this.material = new THREE.LineBasicMaterial({
      color: 0xff473c,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      depthTest: true,
    });
    this.line = new THREE.LineSegments(this.geometry, this.material);
    this.line.frustumCulled = false;
    this.line.visible = false;
    enemy.root.add(this.line);
  }
  hide() {
    this.line.visible = false;
  }
  // The line from origin to target (to a wall first when solid), cut into
  // SEGMENTS pieces, the ones outside vision left out: endpoints in the
  // root's space. solid false: a line no wall stops (a pattern's beam from
  // off screen).
  clip(origin, target, sight, vision, solid) {
    const obstruction = solid && sight.trace(origin, target, TRACE_OPTIONS);
    const end = this.endPoint.copy(origin).lerp(target, obstruction ? obstruction.t : 1);
    this.enemy.root.updateWorldMatrix(true, false);
    this.inverseWorldMatrix.copy(this.enemy.root.matrixWorld).invert();
    let count = 0;
    for (let i = 0; i < SEGMENTS; i++) {
      const a = this.startPoint.copy(origin).lerp(end, i / SEGMENTS);
      const b = this.finishPoint.copy(origin).lerp(end, (i + 1) / SEGMENTS);
      if (vision && (!vision.contains(a) || !vision.contains(b))) continue;
      a.applyMatrix4(this.inverseWorldMatrix).toArray(this.positions, count * 6);
      b.applyMatrix4(this.inverseWorldMatrix).toArray(this.positions, count * 6 + 3);
      count++;
    }
    return count;
  }
  show(origin, target, sight, vision, progress, solid = true) {
    const count = this.clip(origin, target, sight, vision, solid);
    this.geometry.setDrawRange(0, count * 2);
    this.geometry.attributes.position.needsUpdate = true;
    this.material.opacity = 0.4 + 0.45 * Math.min(1, progress);
    this.line.visible = count > 0;
  }
  dispose() {
    this.line.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
