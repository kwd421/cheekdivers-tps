import { multiply4, invert4, composeAffine, decomposeAffine } from "../../lib/math/affine.js";
import { qSlerp, qMultiply, qFromAxisAngle, vApplyQuat, vApplyMatrix } from "../pose-math.js";

// A held thing carried by a hand through a clip (Unreal's attach to a hand
// socket, Unity's parenting to a bone, with the offset kept): the courier's
// followHand arithmetic to the bit (three r187's Matrix4 / Quaternion /
// Vector3 order), on flat numbers. One record per hand:
//   capture(hand, item, rootInverse): in an ordinary pose, the item's place
//     on the hand (offset = hand^-1 x item) and on the body (actor space, its
//     forward part dropped: a roll ends with the hands over the feet);
//   carry(hand, toss, main, parentInverse): the item where the offset puts it
//     on the hand now, on a toss (toss.s 0..1) thrown from the hand to where
//     the hand will be, tumbling, caught at CATCH; out = the item's local
//     position (0..2), rotation (3..6) and scale (7..9) under its parent;
//   keep(at): where the ease back to the hold starts (at: position 0..2,
//     rotation 3..6, numbers); startFade(start, seconds) starts it,
//     fadeFrom(matrix, start, seconds) starts it from a matrix; ease(now): its
//     weight (smoothstep), -1 once done (then off); blend(e, at): the hold in
//     at (same layout) eased from the start, in place;
//   cancelFade(): no ease; stop(): no ease, no toss under way; reset(): nothing kept (a new life).
// Matrices are 16 numbers (column-major) at offset 0; vectors x, y, z.
export const CATCH = 0.85;
const UP = [0, 1, 0];

export function createHandCarry() {
  const offset = new Float64Array(16), onBody = new Float64Array(3), inHand = new Float64Array(16), m = new Float64Array(16);
  const launch = new Float64Array(7), now = new Float64Array(10), flight = new Float64Array(3), landing = new Float64Array(3);
  const spin = new Float64Array(4), axis = new Float64Array(4), k = new Float64Array(1), from = new Float64Array(7);
  const out = new Float64Array(10);
  const carry = {
    out, offsetReady: false, launchReady: false,
    // The ease back to the hold: from (position 0..2, rotation 3..6), its start and seconds.
    fade: { active: false, start: 0, duration: 0 },
    capture(hand, item, rootInverse) {
      invert4(m, 0, hand, 0);
      multiply4(offset, 0, m, 0, item, 0);
      carry.offsetReady = true;
      multiply4(inHand, 0, hand, 0, offset, 0);
      onBody[0] = inHand[12]; onBody[1] = inHand[13]; onBody[2] = inHand[14];
      vApplyMatrix(onBody, 0, rootInverse, 0);
      onBody[2] = 0;
      carry.launchReady = false;
    },
    carry(hand, toss, main, parentInverse) {
      multiply4(inHand, 0, hand, 0, offset, 0);
      const s = toss ? toss.s : -1;
      if (s > 0 && s < 1) {
        if (!carry.launchReady) { decomposeAffine(inHand, 0, launch, 0, launch, 3, now, 7); carry.launchReady = true; }
        decomposeAffine(inHand, 0, now, 0, now, 3, now, 7);
        // Where the hand will be: the body spot at the catch (turned by the roll's yaw).
        landing[0] = onBody[0]; landing[1] = onBody[1]; landing[2] = onBody[2];
        axis[0] = UP[0]; axis[1] = UP[1]; axis[2] = UP[2]; axis[3] = toss.yaw;
        qFromAxisAngle(spin, 0, axis, 0);
        vApplyQuat(landing, 0, spin, 0);
        landing[0] += toss.landing.x; landing[1] += toss.landing.y; landing[2] += toss.landing.z;
        const ease = 1 - (1 - s) ** 3;
        flight[0] = launch[0] + (landing[0] - launch[0]) * ease;
        flight[1] = launch[1] + (landing[1] - launch[1]) * ease;
        flight[2] = launch[2] + (landing[2] - launch[2]) * ease;
        flight[1] = (1 - s) * launch[1] + s * landing[1] + toss.height * 4 * s * (1 - s);
        axis[0] = toss.axis.x; axis[1] = toss.axis.y; axis[2] = toss.axis.z; axis[3] = Math.PI * 2 * (main ? toss.turns : -toss.turns) * s;
        qFromAxisAngle(spin, 0, axis, 0);
        qMultiply(spin, 0, spin, 0, launch, 3);
        // Caught: the last stretch closes onto the hand.
        k[0] = s > CATCH ? ((s - CATCH) / (1 - CATCH)) ** 2 : 0;
        const c = k[0];
        now[0] = flight[0] + (now[0] - flight[0]) * c;
        now[1] = flight[1] + (now[1] - flight[1]) * c;
        now[2] = flight[2] + (now[2] - flight[2]) * c;
        // Never drawn back against the roll while being caught.
        const sin = Math.sin(toss.yaw), cos = Math.cos(toss.yaw);
        const back = (now[0] - flight[0]) * sin + (now[2] - flight[2]) * cos;
        if (back < 0) { now[0] += sin * -back; now[1] += 0 * -back; now[2] += cos * -back; }
        qSlerp(spin, 0, now, 3, k, 0);
        now[3] = spin[0]; now[4] = spin[1]; now[5] = spin[2]; now[6] = spin[3];
        composeAffine(inHand, 0, now, 0, now, 3, now, 7);
      } else if (s <= 0) carry.launchReady = false;
      multiply4(m, 0, parentInverse, 0, inHand, 0);
      decomposeAffine(m, 0, out, 0, out, 3, out, 7);
      return out;
    },
    keep(at) { for (let i = 0; i < 7; i++) from[i] = at[i]; },
    startFade(start, duration) { carry.fade.active = true; carry.fade.start = start; carry.fade.duration = duration; },
    fadeFrom(matrix, start, duration) {
      decomposeAffine(matrix, 0, from, 0, from, 3, now, 7);
      carry.startFade(start, duration);
    },
    cancelFade() { carry.fade.active = false; },
    stop() { carry.cancelFade(); carry.launchReady = false; },
    reset() { carry.stop(); carry.offsetReady = false; },
    // The ease's weight now (smoothstep), or -1 once it is done (then off).
    ease(time) {
      const fade = carry.fade, w = Math.min(1, (time - fade.start) / fade.duration);
      if (!(w < 1)) { fade.active = false; return -1; }
      return w * w * (3 - 2 * w);
    },
    // The hold in at (position 0..2, rotation 3..6), eased from the start by e, in place.
    blend(e, at) {
      at[0] = from[0] + (at[0] - from[0]) * e;
      at[1] = from[1] + (at[1] - from[1]) * e;
      at[2] = from[2] + (at[2] - from[2]) * e;
      spin[0] = from[3]; spin[1] = from[4]; spin[2] = from[5]; spin[3] = from[6]; k[0] = e;
      qSlerp(spin, 0, at, 3, k, 0);
      at[3] = spin[0]; at[4] = spin[1]; at[5] = spin[2]; at[6] = spin[3];
    },
  };
  return carry;
}
