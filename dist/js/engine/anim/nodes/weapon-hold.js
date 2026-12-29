import { composeAffine, multiply4, translation4 } from "../../lib/math/affine.js";
import { qFromEulerXYZ, vApplyMatrix } from "../pose-math.js";

// A held gun's hold as numbers (the engine form of the chibi skins'
// view/actors/weapon-hold-poses.js holdPose, the same arithmetic): how far
// the gun is between its rest pose (the move pose while walking, else the
// still pose) and its aim pose: the ADS amount (smoothstep), so the hold
// slides with ADS and never switches mid-way; the whole aim pose for linger s
// after a shot. Pose names in the data are keys. Eased into on the simulation
// clock (rate /s, a step of at most 0.1 s; a new shot or a first hold snaps),
// and
// what it gives the pose: the body turn, crouch, lean, the off hand's hold
// (support 0..1), the firing and support hand targets on the gun's node,
// and the model's move on that node (matrix = T(place) R(turn, XYZ) T(-grip)),
// which the caller lays on the gun's model slot (the socket transform). The
// aim pose is the gun's own hold, so the rules' muzzle is the aim pose's.
//   poses = compileHoldPoses(visual.poses, { linger, rate, aimAt, keys: { aim, move, still } })
//     once per gun kind (null: one hold); the game's numbers: content/actors/hold-ease.js.
//     A compiled copy: data edited live (the editor's hold preview) is compiled again.
//   hold = createWeaponHold() per held gun; hold.evaluate(poses, input, at):
//     input[at] ads (0..1), +1 seconds since the shot (Infinity: none),
//     +2 walking (0/1), +3 simulation seconds, +4..6 the grip point,
//     +7..9 the support point (gun node), +10 the gun's body turn.
//   hold.out: [0] bodyTurn, [1] duck, [2] lean, [3] support, [4..6] grip,
//     [7..9] support point, [10..25] matrix, [26..28] place, [29..31] turn.
//   hold.release(): put away or carried by a clip; the next hold starts afresh.
export function compileHoldPoses(poses, { linger, rate, aimAt, keys }) {
  if (!poses) return null;
  if (!(linger >= 0 && rate > 0 && aimAt >= 0 && keys)) throw new Error("compileHoldPoses: linger, rate, aimAt and keys come from the game's data");
  const one = (pose) => pose ? Object.freeze({
    at: pose.at ? Float64Array.from(pose.at) : null, turn: pose.turn ? Float64Array.from(pose.turn) : null,
    bodyTurn: pose.bodyTurn ?? null, duck: pose.duck ?? 0, lean: pose.lean ?? 0, support: pose.support === false ? 0 : 1,
  }) : null;
  return Object.freeze({ aim: one(poses[keys.aim]), move: one(poses[keys.move]), still: one(poses[keys.still]), linger, rate, aimAt });
}
const NONE = Object.freeze({ at: null, turn: null, bodyTurn: null, duck: 0, lean: 0, support: 1 });
const ZERO = new Float64Array(3), ONE = new Float64Array([1, 1, 1]);

export function createWeaponHold() {
  const out = new Float64Array(32), state = new Float64Array(3); // [time, shot, posed]
  const q = new Float64Array(4), m = new Float64Array(16 * 3), want = new Float64Array(3);
  const hold = {
    out,
    evaluate(poses, input, at) {
      if (!poses) {
        out[0] = input[at + 10]; out[1] = 0; out[2] = 0; out[3] = 1;
        for (let k = 0; k < 3; k++) { out[4 + k] = input[at + 4 + k]; out[7 + k] = input[at + 7 + k]; }
        translation4(out, 10, ZERO, 0, 1);
        state[2] = 0;
        return out;
      }
      const shot = input[at + 1], time = input[at + 3];
      // How far into the aim pose: the ADS amount itself, so the hold slides
      // with it (no switch at a threshold mid-way: user 2026-12-18), eased
      // at both ends; a shot within linger holds the aim whole.
      const ads = Math.min(1, Math.max(0, input[at])), w = shot < poses.linger ? 1 : ads * ads * (3 - 2 * ads);
      const own = input[at + 2] ? poses.move : poses.still, aim = poses.aim || NONE, rest = own || aim;
      const fresh = !state[2], snap = fresh || (shot < state[1] && shot < poses.linger);
      if (fresh) {
        out.fill(0, 26, 32); out[0] = 0; out[1] = 0; out[2] = 0; out[3] = 1;
        state[0] = 0; state[1] = Infinity; state[2] = 1;
      }
      const k = snap ? 1 : 1 - Math.exp(-Math.min(0.1, Math.max(0, time - state[0])) * poses.rate);
      state[0] = time; state[1] = shot;
      // The aim pose is the gun's own hold (the grip, no turn); the rest pose
      // its own place and turn where it has them.
      for (let c = 0; c < 3; c++) {
        const restAt = own && own.at ? own.at[c] : input[at + 4 + c];
        want[c] = restAt + (input[at + 4 + c] - restAt) * w;
      }
      for (let c = 0; c < 3; c++) out[26 + c] += (want[c] - out[26 + c]) * k; // Vector3.lerp
      for (let c = 0; c < 3; c++) want[c] = (own && own.turn ? own.turn[c] : 0) * (1 - w);
      for (let c = 0; c < 3; c++) out[29 + c] += (want[c] - out[29 + c]) * k;
      const restTurn = rest.bodyTurn ?? input[at + 10], aimTurn = aim.bodyTurn ?? input[at + 10];
      out[0] += (restTurn + (aimTurn - restTurn) * w - out[0]) * k;
      out[1] += (rest.duck + (aim.duck - rest.duck) * w - out[1]) * k;
      out[2] += (rest.lean + (aim.lean - rest.lean) * w - out[2]) * k;
      out[3] += (rest.support + (aim.support - rest.support) * w - out[3]) * k;
      // matrix = T(place) · R(turn) · T(-grip)
      translation4(m, 0, out, 26, 1);
      qFromEulerXYZ(q, 0, out, 29);
      composeAffine(m, 16, ZERO, 0, q, 0, ONE, 0);
      multiply4(m, 32, m, 0, m, 16);
      translation4(m, 0, input, at + 4, -1);
      multiply4(out, 10, m, 32, m, 0);
      out[4] = out[26]; out[5] = out[27]; out[6] = out[28];
      out[7] = input[at + 7]; out[8] = input[at + 8]; out[9] = input[at + 9];
      vApplyMatrix(out, 7, out, 10);
      return out;
    },
    release() { state[2] = 0; },
  };
  return hold;
}
