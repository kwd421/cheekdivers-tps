import * as THREE from "three";

// An element's pitch (nose up or down) and roll (leaning to a side), in its
// own frame after its yaw, given to the objects a builder made for it. They
// turn about the element's place (pivot), so a row or a pile tilts as one.
// The look only: colliders and cover stay upright boxes.
export function tiltObjects(objects, pivot, { rotation = 0, pitch = 0, roll = 0 }) {
  if (!pitch && !roll) return;
  const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotation);
  const tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, 0, roll, "YXZ"));
  const turn = yaw.clone().multiply(tilt).multiply(yaw.invert()), at = new THREE.Vector3(pivot.x, pivot.y, pivot.z);
  for (const object of objects) {
    object.position.sub(at).applyQuaternion(turn).add(at);
    object.quaternion.premultiply(turn);
  }
}
