import { qMultiply, qFromUnitVectors, vNormalize } from "./pose-math.js";

// Two-bone IK on a pose buffer in model space (rig-ops.js), the chibi
// arms: the end goes on the target as far as the bones reach (the arm never
// quite straight: d <= l1 + l2 - 0.002), the elbow bent toward the pole
// (kept off the reach line), from the pose's current joint positions. Then
// each bone takes the shortest arc from where it points onto its solved
// joint, upper first (the end is read where the turned upper bone put it):
// the chibi rig space's reachArm (view/actors/chibi-rig-space.js) to the bit.
//   chain = createTwoBoneIK(ops).chain({ upper, lower, end }): null when the model lacks one of the bones.
//   reach(pose, chain, input, at, assist?): target input[at..at + 2], pole input[at + 3..at + 5].
//   assist = { pivot, limit, bend }: parent index, maximum angle in radians,
//   fraction of reach reserved to keep a bend near full extension.
// (The shortest arc keeps a bone's incoming twist and has no stable axis
// when the bone must swing nearly half a turn: a strafing elf's forearm can
// flip between frames. A hinge elbow was tried and left out: PLAN.md
// "보류: 팔뚝 비틀림".)
export function createTwoBoneIK({ rig, modelRotation, modelPosition, rotate }) {
  const v = new Float64Array(3 * 7), r = new Float64Array(4 * 4);
  const S = 0, E = 3, W = 6, D = 9, P = 12, A = 15, B = 18; // v slots
  // v[o] = normalize(v[b] - v[a]) (Vector3 sub, normalize).
  const along = (o, a, b) => { v[o] = v[b] - v[a]; v[o + 1] = v[b + 1] - v[a + 1]; v[o + 2] = v[b + 2] - v[a + 2]; vNormalize(v, o); };
  function chain({ upper, lower, end }) {
    const iu = rig.index(upper), il = rig.index(lower), ie = rig.index(end);
    if (iu < 0 || il < 0 || ie < 0) return null;
    if (rig.parents[il] !== iu || rig.parents[ie] !== il) throw new Error(`two-bone IK: ${end} must hang from ${lower} from ${upper}`);
    return Object.freeze({ upper: iu, lower: il, end: ie });
  }
  // reachArm's pointBone: bone i turned so its child points at v[target]
  // (model space); local = parent^-1 x turn x model.
  function point(pose, i, child, target) {
    modelPosition(pose, i, v, A); modelPosition(pose, child, v, B);
    along(B, A, B);
    along(D, A, target);
    qFromUnitVectors(r, 4, v, B, v, D);
    modelRotation(pose, i, r, 0);
    qMultiply(r, 0, r, 4, r, 0);
    modelRotation(pose, rig.parents[i], r, 12);
    r[12] = -r[12]; r[13] = -r[13]; r[14] = -r[14];
    qMultiply(pose.q, i * 4, r, 12, r, 0);
  }
  // A short third segment (e.g. a clavicle) only turns when a target
  // approaches full extension. Solve its arc first, keeping the two
  // original lengths and the pole constraint of the ordinary solve.
  function assistReach(pose, c, input, at, assist, radius) {
    const pivot = assist.pivot;
    if (pivot < 0 || pivot !== rig.parents[c.upper]) return;
    modelPosition(pose, pivot, v, A);
    const x = v[S] - v[A], y = v[S + 1] - v[A + 1], z = v[S + 2] - v[A + 2];
    const tx = input[at] - v[A], ty = input[at + 1] - v[A + 1], tz = input[at + 2] - v[A + 2];
    const h = x*x + y*y + z*z, t = tx*tx + ty*ty + tz*tz, dot = x*tx + y*ty + z*tz;
    r[0] = y*tz - z*ty; r[1] = z*tx - x*tz; r[2] = x*ty - y*tx;
    const cross = Math.sqrt(r[0]*r[0] + r[1]*r[1] + r[2]*r[2]);
    if (cross < 1e-8) return;
    const cosine = (h + t - radius * radius) / (2 * Math.sqrt(h * t));
    const delta = Math.atan2(cross, dot) - Math.acos(Math.max(-1, Math.min(1, cosine)));
    if (delta <= 0) return;
    r[0] /= cross; r[1] /= cross; r[2] /= cross; r[3] = Math.min(assist.limit, delta);
    rotate(pose, pivot, r, 0);
    modelPosition(pose, c.upper, v, S);
  }
  function reach(pose, c, input, at, assist = null) {
    if (!c) return false;
    modelPosition(pose, c.upper, v, S); modelPosition(pose, c.lower, v, E); modelPosition(pose, c.end, v, W);
    let dx = v[S] - v[E], dy = v[S + 1] - v[E + 1], dz = v[S + 2] - v[E + 2];
    const l1 = Math.sqrt(dx * dx + dy * dy + dz * dz);
    dx = v[E] - v[W]; dy = v[E + 1] - v[W + 1]; dz = v[E + 2] - v[W + 2];
    const l2 = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (assist) {
      const radius = (l1 + l2) * (1 - assist.bend);
      dx = input[at] - v[S]; dy = input[at + 1] - v[S + 1]; dz = input[at + 2] - v[S + 2];
      if (dx*dx + dy*dy + dz*dz > radius * radius) assistReach(pose, c, input, at, assist, radius);
    }
    v[D] = input[at] - v[S]; v[D + 1] = input[at + 1] - v[S + 1]; v[D + 2] = input[at + 2] - v[S + 2];
    const d = Math.max(Math.abs(l1 - l2) + 0.001, Math.min(l1 + l2 - 0.002, Math.sqrt(v[D] * v[D] + v[D + 1] * v[D + 1] + v[D + 2] * v[D + 2])));
    vNormalize(v, D);
    for (let k = 0; k < 3; k++) v[W + k] = v[S + k] + v[D + k] * d;
    const reachAlong = (l1 * l1 - l2 * l2 + d * d) / (2 * d), bend = Math.sqrt(Math.max(0, l1 * l1 - reachAlong * reachAlong));
    // The pole square to the reach line (Vector3 addScaledVector(dir, -pole.dot(dir)), normalize).
    v[P] = input[at + 3]; v[P + 1] = input[at + 4]; v[P + 2] = input[at + 5];
    const k = v[P] * v[D] + v[P + 1] * v[D + 1] + v[P + 2] * v[D + 2];
    v[P] = v[P] + v[D] * -k; v[P + 1] = v[P + 1] + v[D + 1] * -k; v[P + 2] = v[P + 2] + v[D + 2] * -k;
    vNormalize(v, P);
    for (let j = 0; j < 3; j++) v[E + j] = v[S + j] + v[D + j] * reachAlong + v[P + j] * bend;
    point(pose, c.upper, c.lower, E);
    point(pose, c.lower, c.end, W);
    return true;
  }
  return { chain, reach };
}
