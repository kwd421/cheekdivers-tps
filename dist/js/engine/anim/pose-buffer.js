import { qSlerp } from "./pose-math.js";

// One pose of a rig as numbers: per bone a local rotation (x, y, z, w) in
// `q` and a local position in `p`, Float64 like THREE's own fields, so a
// pose built here and the same steps on bone objects agree exactly (the
// pose tests compare bit for bit). Nodes write into a buffer; the result
// goes to bones (or a flat skeleton) once. No allocation after construction.
export class PoseBuffer {
  constructor(count) {
    this.count = count;
    this.q = new Float64Array(count * 4);
    this.p = new Float64Array(count * 3);
    for (let i = 0; i < count; i++) this.q[i * 4 + 3] = 1;
  }
  copy(from) {
    this.q.set(from.q);
    this.p.set(from.p);
    return this;
  }
  copyBone(i, from) {
    const q = this.q, p = this.p, fq = from.q, fp = from.p, a = i * 4, b = i * 3;
    q[a] = fq[a]; q[a + 1] = fq[a + 1]; q[a + 2] = fq[a + 2]; q[a + 3] = fq[a + 3];
    p[b] = fp[b]; p[b + 1] = fp[b + 1]; p[b + 2] = fp[b + 2];
  }
  setRotation(i, x, y, z, w) {
    const q = this.q, a = i * 4;
    q[a] = x; q[a + 1] = y; q[a + 2] = z; q[a + 3] = w;
  }
  setPosition(i, x, y, z) {
    const p = this.p, b = i * 3;
    p[b] = x; p[b + 1] = y; p[b + 2] = z;
  }
  // Bone i's rotation slerped toward `to`'s by ts[at] (Quaternion.slerp),
  // its position lerped (Vector3.lerp).
  slerpBone(i, to, ts, at) {
    qSlerp(this.q, i * 4, to.q, i * 4, ts, at);
    const p = this.p, tp = to.p, b = i * 3, t = ts[at];
    p[b] += (tp[b] - p[b]) * t; p[b + 1] += (tp[b + 1] - p[b + 1]) * t; p[b + 2] += (tp[b + 2] - p[b + 2]) * t;
  }
  // Reads / writes bone objects (anything with quaternion x/y/z/w and
  // position x/y/z, e.g. THREE.Bone), in rig order.
  readBones(bones) {
    for (let i = 0; i < this.count; i++) {
      const bone = bones[i];
      if (!bone) continue;
      const r = bone.quaternion, t = bone.position;
      this.setRotation(i, r.x, r.y, r.z, r.w);
      this.setPosition(i, t.x, t.y, t.z);
    }
    return this;
  }
  writeBones(bones) {
    const q = this.q, p = this.p;
    for (let i = 0; i < this.count; i++) {
      const bone = bones[i];
      if (!bone) continue;
      bone.quaternion.set(q[i * 4], q[i * 4 + 1], q[i * 4 + 2], q[i * 4 + 3]);
      bone.position.set(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
    }
  }
}
