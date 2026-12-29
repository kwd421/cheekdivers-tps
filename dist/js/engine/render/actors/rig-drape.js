import * as THREE from "three";

// What cloth hangs from on a limb (rig-actor.js). A sleeve does not turn with
// its arm: it faces the way the arm points and hangs straight down from it. A
// drape is a bone of the rig file that stands on a joint (`at`), turned about
// the vertical by the way the segment `from` -> `to` points (seen from above,
// measured from the sideways axis of the bone `ref`) and tipped by a little of
// its slope only. `pitch`, `sag` and `slide` are [slope of the segment in
// degrees, value] curves: the tip (degrees), how far the bone hangs below the
// joint (rig metres) and how long the cloth's roots lie along the limb (1: as
// made; a raised forearm bares the hand). At the pose the parts were made in
// (bind()) the bone is at rest. Held close (a roll: `gather`), it goes with the
// segment's bone as its skin does.
const V = THREE.Vector3, Q = THREE.Quaternion, UP = new V(0, 1, 0), TIP = new V(0, 0, 1), DEG = Math.PI / 180;
// How far back an arm still counts as behind; how much a hanging limb's heading leans (a limb straight down
// has none of its own). At the pose the parts were made in it leans sideways (bind(): the made heading, as
// the cloth was shaped); posed, to the rig's front (+z, where her feet face), so the cloth of a limb that hangs lies flat beside her.
// Leaning to the side there turned the sleeves out across her sides whenever a held gun brought her
// forearms down (walking; user 2026-12-19: the arms spread for no reason).
const BACK = -110 * DEG, LEAN = .9, FRONT = new V(0, 0, 1);
const heading = (x, z) => Math.atan2(-z, x);
export function curveAt(points, x) {
  if (!points?.length) return 0;
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) if (x <= points[i][0]) {
    const [a, va] = points[i - 1], [b, vb] = points[i];
    return va + (vb - va) * (x - a) / (b - a);
  }
  return points.at(-1)[1];
}
export class Drape {
  constructor(spec, bones) {
    Object.assign(this, { spec, bone: bones[spec.b], at: bones[spec.at], from: bones[spec.from], to: bones[spec.to], ref: bones[spec.ref] });
    this.made = 0; this.along = 1; this.axis = new V(1, 0, 0);
    this.d = new V(); this.side = new V(); this.q = new Q(); this.limb = new Q();
    this.bone.drape = this;
    this.shoulder = spec.trail && bones[this.from.p];
  }
  // { turn: the segment's heading, slope } as the bones are now; made: the made pose's lean (sideways).
  read(made = false) {
    const { d, side, spec } = this, len = d.copy(this.to.w).sub(this.from.w).length() || 1, slope = Math.asin(Math.max(-1, Math.min(1, d.y / len)));
    side.set(spec.side, 0, 0).applyQuaternion(this.ref.wq).setY(0).normalize();
    d.addScaledVector(made ? side : FRONT, LEAN * Math.max(0, -d.y));
    const own = heading(side.x, side.z);
    let ahead = -spec.side * (heading(d.x, d.z) - own);
    ahead -= 2 * Math.PI * Math.floor((ahead - BACK) / (2 * Math.PI)); // BACK .. BACK + a full turn: forward and across stay one way round
    return { turn: own - spec.side * ahead, slope: slope / DEG };
  }
  bind() {
    const { turn } = this.read(true);
    this.made = turn; this.limb.copy(this.from.wq).invert();
    this.axis.set(Math.cos(turn), 0, -Math.sin(turn));
    this.pose();
  }
  pose(gather = 0) {
    const { turn, slope } = this.read(), { spec, bone, q } = this;
    bone.wq.setFromAxisAngle(UP, turn).multiply(q.setFromAxisAngle(TIP, curveAt(spec.pitch, slope) * DEG)).multiply(q.setFromAxisAngle(UP, -this.made));
    bone.w.copy(this.at.w); bone.w.y -= curveAt(spec.sag, slope) * (1 - gather);
    this.along = spec.slide ? curveAt(spec.slide, slope) : 1;
    // A high trailing elbow leaves slack below a lowered wrist. Fold the
    // loose panel out beside the waist while the rim stays on the arm.
    if (this.shoulder) {
      const t = spec.trail, smooth = THREE.MathUtils.smoothstep;
      const back = smooth(this.shoulder.w.z - this.at.w.z, t.back[0], t.back[1]);
      const slack = back * smooth(this.at.w.y - this.to.w.y, 0, t.low) * (1 - gather);
      bone.w.x += spec.side * slack * t.out;
      bone.w.y -= slack * t.drop;
      bone.w.z += slack * t.forward;
      this.along *= 1 - slack * t.gather;
    }
    if (gather) bone.wq.slerp(q.copy(this.from.wq).multiply(this.limb), gather);
  }
  // A root's place on the bone (from it, at rest), as long along the limb as the cloth lies now.
  root(l) { return l.addScaledVector(this.axis, l.dot(this.axis) * (this.along - 1)); }
}
// How much of a frame's tilt cloth takes: `hang` 1 keeps only its turn about the vertical (out: the frame, changed).
const upright = new Q();
// Upright along `up` (the world's up in the rig's space; rig-actor.js): the turn about it kept, the tilt off it
// let go (a swing-twist split).
export function hangFrame(out, hang, up = UP) {
  const along = out.x * up.x + out.y * up.y + out.z * up.z;
  upright.set(up.x * along, up.y * along, up.z * along, out.w);
  return upright.lengthSq() < 1e-6 ? out : out.slerp(upright.normalize(), hang);
}
