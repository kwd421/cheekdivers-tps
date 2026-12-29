import { AttachedBindMode, DetachedBindMode, Vector3, Quaternion } from "three";

// What three's own updateMatrixWorld derives from an object's new world
// matrix: a camera's inverse (scale left out, as three does) and a skinned
// mesh's bind inverse. Every walk that writes matrixWorld itself (the scene
// update in scene-matrices.js, updateStaticPlacement in static-world.js)
// calls this after the write, so a moved skinned model or camera is drawn
// from its new matrix (Speaki ridden drew her body a step past her bones
// when the placement walk skipped it).
const cameraAt = new Vector3(), cameraTurn = new Quaternion(), cameraScale = new Vector3();
export function deriveFromWorldMatrix(object) {
  if (object.isCamera) {
    const { matrixWorld, matrixWorldInverse } = object;
    matrixWorld.decompose(cameraAt, cameraTurn, cameraScale);
    if (cameraScale.x === 1 && cameraScale.y === 1 && cameraScale.z === 1) matrixWorldInverse.copy(matrixWorld);
    else matrixWorldInverse.compose(cameraAt, cameraTurn, cameraScale.setScalar(1));
    matrixWorldInverse.invert();
  }
  if (object.isSkinnedMesh) {
    if (object.bindMode === AttachedBindMode) object.bindMatrixInverse.copy(object.matrixWorld).invert();
    else if (object.bindMode === DetachedBindMode) object.bindMatrixInverse.copy(object.bindMatrix).invert();
  }
}
