import { Vector3 } from "three";
import { FINGERS, LIMBS } from "../../content/anim/chibi-humanoid.js";
import { socketPoint } from "../../engine/anim/sockets.js";
import { qMultiply, qFromBasis, qSlerp, vNormalize } from "../../engine/anim/pose-math.js";

// The hands of a chibi skin that has fingers, turned to the gun they hold
// (chibi-arms.js, after the arm's reach): the hand's own two directions, where
// its fingers start to (the rest place of its middle finger) and out of its
// palm (across its first and third fingers), are laid on the directions the
// gun's data gives for that hand in the gun's space (FINGERS.aim: fingers,
// palm), so the palm lies on the grip and the fingers close round it.
//   hands = createChibiHands(rig, ops, palms); hands.turn(pose, limb, shape, mirror, node, toModel, share, target, gripX)
//   node: the gun's world matrix, toModel: world to model (flat 16); share 0..1
export function createChibiHands(rig, ops, palms) {
  const v = new Float64Array(3 * 6), m = new Float64Array(9), q = new Float64Array(4 * 4), t = new Float64Array(1), zero = new Float64Array(3), dir = new Float64Array(3);
  const cross = (o, a, b) => { const x = v[a + 1] * v[b + 2] - v[a + 2] * v[b + 1], y = v[a + 2] * v[b] - v[a] * v[b + 2], z = v[a] * v[b + 1] - v[a + 1] * v[b];
    v[o] = x; v[o + 1] = y; v[o + 2] = z; };
  // The rotation whose columns are (fingers, palm made square to it, their cross), from v[0..2] and v[3..5].
  const basis = (out, o) => {
    vNormalize(v, 0);
    const k = v[0] * v[3] + v[1] * v[4] + v[2] * v[5];
    v[3] -= v[0] * k; v[4] -= v[1] * k; v[5] -= v[2] * k; vNormalize(v, 3);
    cross(6, 0, 3);
    for (let i = 0; i < 9; i++) m[i] = v[i];
    qFromBasis(out, o, m, 0);
  };
  // Inverse wrist frame, measured once from this model's rest pose.
  const hands = LIMBS.map((l, i) => {
    const frame = palms?.[i];
    if (!frame) return null;
    frame.forward.toArray(v);
    frame.palm.toArray(v, 3);
    const own = new Float64Array(4);
    basis(own, 0);
    own[0] = -own[0]; own[1] = -own[1]; own[2] = -own[2];
    const thumb = frame.thumb && { ...frame.thumb, across: new Vector3(), reach: 0 };
    return { hand: rig.index(l.hand), own, thumb };
  });
  const toward = (o, from, mirror, node, toModel) => {
    dir[0] = from[0] * mirror; dir[1] = from[1]; dir[2] = from[2];
    socketPoint(v, o, dir, 0, node, 0, toModel, 0);
    v[o] -= v[15]; v[o + 1] -= v[16]; v[o + 2] -= v[17];
  };
  function turn(pose, limb, shape, mirror, node, toModel, share, target, gripX) {
    const h = hands[limb];
    if (!h || !(share > 0)) return false;
    socketPoint(v, 15, zero, 0, node, 0, toModel, 0);
    toward(0, shape.fingers, mirror, node, toModel);
    toward(3, shape.palm, mirror, node, toModel);
    if (h.thumb && gripX != null) {
      dir[0] = mirror; dir[1] = dir[2] = 0;
      socketPoint(v, 9, dir, 0, node, 0, toModel, 0);
      h.thumb.across.set(v[9] - v[15], v[10] - v[16], v[11] - v[17]).normalize();
      h.thumb.reach = (FINGERS.thumbClearance - gripX) / h.thumb.scale;
    }
    return orient(pose, limb, share, target);
  }
  function gesture(pose, limb, directions, weight) {
    if (!hands[limb] || !weight) return;
    v.set(directions);
    orient(pose, limb, weight, null);
  }
  function orient(pose, limb, share, target) {
    const h = hands[limb];
    basis(q, 0);
    qMultiply(q, 0, q, 0, h.own, 0);                 // the hand in model space
    // Keep the socket orientation across a walking or crouching crossfade.
    if (target && share >= 1) for (let k = 0; k < 4; k++) target[limb * 4 + k] = q[k];
    ops.modelRotation(pose, rig.parents[h.hand], q, 4);
    q[4] = -q[4]; q[5] = -q[5]; q[6] = -q[6];
    qMultiply(q, 0, q, 4, q, 0);                     // under its forearm
    t[0] = Math.min(1, share);
    qSlerp(pose.q, h.hand * 4, q, 0, t, 0);
    return share >= 1;
  }
  // The socket seats the knuckles. A shorter thumb can still end on
  // the index side. Swing its base just enough to clear the grip without
  // shifting the trigger finger, the wrist or any phalanx origin.
  const base = new Vector3(), end = new Vector3(), axis = new Vector3();
  function oppose(pose, limb, share) {
    const h = hands[limb], thumb = h?.thumb;
    if (!thumb || share <= 0) return;
    const { across, reach } = thumb;
    const wrist = axis.fromArray(ops.modelPosition(pose, h.hand, q, 0));
    end.fromArray(ops.modelPosition(pose, thumb.tip, q, 0)).sub(wrist);
    if (end.dot(across) >= reach) return;
    base.fromArray(ops.modelPosition(pose, thumb.base, q, 0)).sub(wrist);
    end.sub(base);
    const lever = axis.crossVectors(end, across).length();
    if (lever < 1e-8) return;
    const now = Math.atan2(lever, end.dot(across));
    const want = Math.acos(Math.min(1, Math.max(-1, (reach - base.dot(across)) / end.length())));
    axis.multiplyScalar(1 / lever).toArray(q);
    q[3] = share * Math.min(FINGERS.thumbSwing, Math.max(0, now - want));
    ops.rotate(pose, thumb.base, q, 0);
  }
  return { turn, gesture, oppose, has: i => hands[i] != null };
}
