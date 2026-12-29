import { vApplyMatrix } from "./pose-math.js";

// Where a socket (a point on a held thing's node: a gun's Grip_R / Grip_L,
// the hold's grip and support points) is in the model space the IK works in:
// the point through its node's world matrix, then world to model space
// (Vector3.applyMatrix4 twice, as the chibi skins' held-gun arms do). The
// view supplies the matrices (its socket provider); the IK reads the point.
//   socketPoint(out, o, point, po, node, no, toModel, to)
export function socketPoint(out, o, point, po, node, no, toModel, to) {
  out[o] = point[po]; out[o + 1] = point[po + 1]; out[o + 2] = point[po + 2];
  vApplyMatrix(out, o, node, no);
  vApplyMatrix(out, o, toModel, to);
  return out;
}
