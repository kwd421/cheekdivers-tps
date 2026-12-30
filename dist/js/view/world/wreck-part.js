import { Euler, Matrix4, Quaternion, Vector3 } from "three";

const axis = new Vector3(0, 1, 0), position = new Vector3(), rotation = new Quaternion();
const inverse = new Matrix4(), basis = new Matrix4(), spin = new Euler();

// Launch an existing joint without moving the collider or reparenting its
// LODs. Solve in world space so a sliding wreck cannot tow the fallen part.
export class WreckPart {
  constructor(node, { at, rotation, flight, pivot = 0, turns = 1, reach = 0, reboundTilt = .22, releaseTurn = 0 }) {
    this.node = node;
    this.at = at;
    this.landing = new Quaternion().setFromEuler(new Euler(...rotation, "YXZ"));
    this.flight = flight;
    this.turns = turns;
    this.reach = reach;
    this.reboundTilt = reboundTilt;
    this.releaseTurn = releaseTurn;
    this.pivot = new Vector3(0, pivot, 0);
    this.rest = node.position.clone();
    this.aligned = node.quaternion.clone();
    this.from = new Vector3();
    this.to = new Vector3();
    this.start = new Quaternion();
    this.end = new Quaternion();
    this.settled = new Matrix4();
    this.still = false;
    this.active = false;
  }
  restore() {
    this.active = false;
    this.still = false;
    this.node.position.copy(this.rest);
    this.node.quaternion.copy(this.aligned);
    this.node.updateMatrix();
  }
  launch(root, floor) {
    const node = this.node;
    node.updateWorldMatrix(true, false);
    const e = root.matrixWorld.elements;
    const yaw = Math.atan2(e[8], e[10]);
    this.from.copy(this.pivot).applyMatrix4(node.matrixWorld);
    node.getWorldQuaternion(this.start);
    this.to.fromArray(this.at).applyAxisAngle(axis, yaw);
    this.to.x += e[12];
    this.to.z += e[14];
    const base = floor?.(this.to.x, this.to.z) ?? e[13];
    this.to.y += base;
    this.end.setFromAxisAngle(axis, yaw).multiply(this.landing);
    // A long barrel rests against the slope at the muzzle as well as
    // the mount. Sample those two points once, even on a rolling wreck.
    if (floor && this.reach) {
      position.set(0, 0, 1).applyQuaternion(this.end);
      position.y = 0;
      position.normalize().multiplyScalar(this.reach);
      const top = floor(this.to.x + position.x, this.to.z + position.z);
      position.cross(axis).normalize();
      this.end.premultiply(rotation.setFromAxisAngle(position, Math.atan2(top - base, this.reach)));
    }
    this.still = false;
    this.active = true;
  }
  pose(t, root, floor) {
    if (!this.active) this.launch(root, floor);
    const { flight, node, from, to } = this;
    const u = Math.min(1, t / flight), v = Math.min(1, Math.max(0, (t - flight) / (.22 * flight)));
    const rebound = 4 * v * (1 - v);
    node.parent.updateWorldMatrix(true, false);
    if (this.still && this.settled.equals(node.parent.matrixWorld)) return;
    if (v === 1) {
      this.settled.copy(node.parent.matrixWorld);
      this.still = true;
    }
    inverse.copy(node.parent.matrixWorld).invert();
    if (this.releaseTurn) {
      // A sheet fitted under a lip must clear it before rolling. Kick
      // outward, roll in the sheet plane, then tip it onto the ground.
      const k = Math.max(0, (u - .125) / .875);
      position.lerpVectors(from, to, 1 - (1 - u) ** 8);
      node.quaternion.setFromAxisAngle(axis, this.releaseTurn).premultiply(this.start);
      rotation.slerpQuaternions(this.start, node.quaternion, k * (2 - k)).slerp(this.end, k * k);
    } else {
      position.lerpVectors(from, to, .91 * u + .09 * v);
      rotation.slerpQuaternions(this.start, this.end, u);
    }
    position.y = from.y + (to.y - from.y) * u + 4.9 * flight * flight * (u * (1 - u) + .0121 * rebound);
    rotation.multiply(node.quaternion.setFromEuler(spin.set(this.reboundTilt * rebound, 0, 2 * Math.PI * u * this.turns)));
    node.quaternion.setFromRotationMatrix(basis.extractRotation(inverse)).multiply(rotation);
    node.position.copy(this.pivot).multiply(node.scale).applyQuaternion(node.quaternion).negate();
    node.position.add(position.applyMatrix4(inverse));
    node.updateMatrix();
  }
}
