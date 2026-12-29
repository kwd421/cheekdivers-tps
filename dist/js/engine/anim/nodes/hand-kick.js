import { invert4, multiply4, translation4, rotationX4 } from "../../lib/math/affine.js";
import { vApplyMatrix } from "../pose-math.js";

// A one-handed gun's shot kick carried by the hand (the engine form of
// the chibi skins' old kickWithHand arithmetic, tools/tests/lib/anim-reference.mjs): the gun's
// move while its hand is kicked, from the hand's matrix before and after the
// kick layer (both world or both model space), in the gun's parent's space.
// The kick clip was made on another arm pose, so it also swings the gun
// sideways; only its lift (the pitch about the grip, Euler YXZ x) and its
// up/back push stay (parent space x across the body).
//   kick = createHandKick(); kick.solve(parent, po, after, ao, before, bo, grip, go)
//   -> kick.matrix (16): lay it on the gun's node over its hold.
export function createHandKick() {
  const matrix = new Float64Array(16), m = new Float64Array(16 * 4), v = new Float64Array(7);
  return {
    matrix,
    solve(parent, po, after, ao, before, bo, grip, go) {
      // kick = parent^-1 · after · before^-1 · parent
      invert4(m, 0, parent, po);
      multiply4(m, 16, m, 0, after, ao);
      invert4(m, 32, before, bo);
      multiply4(m, 48, m, 16, m, 32);
      multiply4(matrix, 0, m, 48, parent, po);
      // The grip's move, across-the-body part dropped.
      v[0] = grip[go]; v[1] = grip[go + 1]; v[2] = grip[go + 2];
      vApplyMatrix(v, 0, matrix, 0);
      v[0] = v[0] - grip[go]; v[1] = v[1] - grip[go + 1]; v[2] = v[2] - grip[go + 2];
      v[0] = 0;
      // Euler YXZ x of the kick: asin(-clamp(m23, -1, 1)).
      v[6] = Math.asin(-Math.max(-1, Math.min(1, matrix[9])));
      v[3] = grip[go] + v[0]; v[4] = grip[go + 1] + v[1]; v[5] = grip[go + 2] + v[2];
      // kick = T(grip + moved) · Rx(pitch) · T(-grip)
      translation4(m, 0, v, 3, 1);
      rotationX4(m, 16, v, 6);
      multiply4(m, 32, m, 0, m, 16);
      translation4(m, 0, grip, go, -1);
      multiply4(matrix, 0, m, 32, m, 0);
      return matrix;
    },
  };
}
