import { qMultiply, qFromAxisAngle, vApplyQuat, vApplyMatrix } from "./pose-math.js";
import { composeAffine, multiplyAffine } from "../lib/math/affine.js";

// Bone math on a pose buffer in model space (the rig's base, rig.js),
// without node matrices: a bone's model rotation is the product of the
// local rotations from the base down to it; its position comes from the
// chain of local matrices (the flat skeleton's arithmetic,
// engine/render/crowd/posed-skeleton.js) of the pose's current rotations and
// positions and the rig's scales, then the base. One workspace per rig
// shape; no allocation per call, and fractions come from arrays.
//   rotate(pose, i, input, at): turns bone i about the model-space axis
//     input[at..at + 2] by input[at + 3] rad, premultiplied in its parent's
//     frame (the chibi skins' procedural turns, whose order changes the result).
//   modelRotation / modelPosition(pose, i, out, o): bone i in model space (i = -1: the base).
// Two-bone IK on these: ik.js.
export function createRigOps(rig) {
  const n = rig.count, parents = rig.parents, scales = rig.scales, base = rig.base;
  const path = new Int32Array(n + 1), chain = new Float64Array(n * 16), local = new Float64Array(16);
  // The chain's matrices are kept with the locals they came from (7 numbers a
  // bone) and the order they were worked out in: a bone whose locals are the
  // same, under a parent not worked out since, keeps its matrix (the same
  // numbers from the same inputs; an arm's IK reads the shoulder chain seven
  // times a reach, and copies of a model in the same pose share it).
  const kept = new Float64Array(n * 7).fill(NaN), stamps = new Float64Array(n).fill(-1), counter = new Float64Array(1);
  const axis = new Float64Array(4), r = new Float64Array(8);
  function modelRotation(pose, i, out, o) {
    let k = 0;
    for (let j = i; j >= 0; j = parents[j]) path[k++] = j;
    out[o] = base.q[0]; out[o + 1] = base.q[1]; out[o + 2] = base.q[2]; out[o + 3] = base.q[3];
    while (k--) qMultiply(out, o, out, o, pose.q, path[k] * 4);
    return out;
  }
  function modelPosition(pose, i, out, o) {
    if (i < 0) { out[o] = base.matrix[12]; out[o + 1] = base.matrix[13]; out[o + 2] = base.matrix[14]; return out; }
    let k = 0;
    for (let j = i; j >= 0; j = parents[j]) path[k++] = j;
    const q = pose.q, p = pose.p;
    while (k--) {
      const j = path[k], parent = parents[j], a = j * 4, b = j * 3, c = j * 7;
      if (stamps[j] >= 0 && (parent < 0 || stamps[parent] < stamps[j]) && kept[c] === p[b] && kept[c + 1] === p[b + 1] && kept[c + 2] === p[b + 2]
        && kept[c + 3] === q[a] && kept[c + 4] === q[a + 1] && kept[c + 5] === q[a + 2] && kept[c + 6] === q[a + 3]) continue;
      kept[c] = p[b]; kept[c + 1] = p[b + 1]; kept[c + 2] = p[b + 2];
      kept[c + 3] = q[a]; kept[c + 4] = q[a + 1]; kept[c + 5] = q[a + 2]; kept[c + 6] = q[a + 3];
      counter[0] += 1;
      stamps[j] = counter[0];
      if (parent < 0) composeAffine(chain, j * 16, pose.p, j * 3, pose.q, j * 4, scales, j * 3);
      else {
        composeAffine(local, 0, pose.p, j * 3, pose.q, j * 4, scales, j * 3);
        multiplyAffine(chain, j * 16, chain, parent * 16, local, 0);
      }
    }
    out[o] = chain[i * 16 + 12]; out[o + 1] = chain[i * 16 + 13]; out[o + 2] = chain[i * 16 + 14];
    vApplyMatrix(out, o, base.matrix, 0);
    return out;
  }
  function rotate(pose, i, input, at) {
    if (i < 0 || !input[at + 3]) return;
    modelRotation(pose, parents[i], r, 0);
    axis[0] = input[at]; axis[1] = input[at + 1]; axis[2] = input[at + 2]; axis[3] = input[at + 3];
    vApplyQuat(axis, 0, r, 0, true);
    qFromAxisAngle(r, 4, axis, 0);
    qMultiply(pose.q, i * 4, r, 4, pose.q, i * 4);
  }
  return { rig, modelRotation, modelPosition, rotate };
}
