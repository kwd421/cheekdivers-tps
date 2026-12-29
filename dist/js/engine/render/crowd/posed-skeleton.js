import { poseMark, sharePoseMark, currentPoseMark } from "../../core/scene-matrices.js";
import { composeAffine, multiplyAffine } from "../../lib/math/affine.js";

// A skeleton posed through its bones' quaternions (poseByQuaternion), as flat
// numbers: each bone's matrix in its rig's space (the bones' common parent,
// the "rig node"), worked out in one loop over typed arrays when a pose has
// written the bones, and only then. The crowd (actor-crowd.js) then skins
// from these (skin palettes do not depend on where the actor stands, so a
// moving actor between poses recomputes none) and the frame's matrix walk
// leaves the bones out; a bone's world matrix is written only where
// something hangs on it or something else draws with its node matrices.
// Two Skeletons over the same bones (a body in two meshes) read one mark,
// each keeping the count of writes it last saw.
// A pose marks the skeleton by writing a bone quaternion (every pose resets
// them from rest first); a bone moved by position alone is marked with
// markPosed (scene-matrices.js).
const skeletons = new WeakMap();
const local = new Float64Array(16), rigIn = new Float64Array(16), worldOut = new Float64Array(16);

// Composes p, q, s into out at offset (Matrix4.compose's arithmetic).
const parts = new Float64Array(10);
function compose(out, at, p, q, s) {
  parts[0] = p.x; parts[1] = p.y; parts[2] = p.z; parts[3] = q._x; parts[4] = q._y; parts[5] = q._z; parts[6] = q._w;
  parts[7] = s.x; parts[8] = s.y; parts[9] = s.z;
  composeAffine(out, at, parts, 0, parts, 3, parts, 7);
}

// A bone's locals (position, quaternion, scale) against those kept at `at`.
function sameLocals(kept, at, bone) {
  const p = bone.position, q = bone.quaternion, s = bone.scale;
  return kept[at] === p.x && kept[at + 1] === p.y && kept[at + 2] === p.z && kept[at + 3] === q._x &&
    kept[at + 4] === q._y && kept[at + 5] === q._z && kept[at + 6] === q._w &&
    kept[at + 7] === s.x && kept[at + 8] === s.y && kept[at + 9] === s.z;
}
function keepLocals(kept, at, bone) {
  const p = bone.position, q = bone.quaternion, s = bone.scale;
  kept[at] = p.x; kept[at + 1] = p.y; kept[at + 2] = p.z;
  kept[at + 3] = q._x; kept[at + 4] = q._y; kept[at + 5] = q._z; kept[at + 6] = q._w;
  kept[at + 7] = s.x; kept[at + 8] = s.y; kept[at + 9] = s.z;
}

export class PosedSkeleton {
  constructor(skeleton, rig, order, parents) {
    const n = skeleton.bones.length;
    this.skeleton = skeleton;
    this.bones = skeleton.bones;
    this.rig = rig;
    this.order = order;
    this.parents = parents;
    // Bone matrices in rig space, 16 per bone (skeleton order).
    this.model = new Float64Array(n * 16);
    this.revision = 0;
    // The crowd's frame it was last evaluated in.
    this.frame = -1;
    // One mark for the whole skeleton, set by any of its bones' writes.
    this.mark = sharePoseMark(skeleton.bones);
    // The mark's count of writes this was last worked out at.
    this.seen = 0;
  }
  // Works the rig-space matrices out if a pose wrote the bones since the
  // last time; returns whether it did.
  evaluate() {
    const mark = this.mark = currentPoseMark(this.mark);
    if (mark.writes === this.seen) return false;
    this.seen = mark.writes;
    const { bones, model, order, parents } = this;
    for (let k = 0; k < order.length; k++) {
      const i = order[k], bone = bones[i], parent = parents[i];
      if (parent < 0) compose(model, i * 16, bone.position, bone.quaternion, bone.scale);
      else {
        compose(local, 0, bone.position, bone.quaternion, bone.scale);
        multiplyAffine(model, i * 16, model, parent * 16, local, 0);
      }
    }
    this.revision++;
    return true;
  }
  // The rig-space matrices of bone i and its ancestors from their current
  // locals (a pose reading its bones mid-way: arm IK), in `live`; returns it.
  // A bone whose locals are those it was last worked out from, under a
  // parent not worked out since, keeps its matrix: the same numbers from the
  // same inputs (an arm's IK reads the shoulder chain seven times a reach).
  chain(i) {
    const { bones, parents } = this, live = this.live ||= new Float64Array(bones.length * 16);
    const path = this.path ||= new Int32Array(bones.length);
    const inputs = this.inputs ||= new Float64Array(bones.length * 10).fill(NaN);
    const stamps = this.stamps ||= new Float64Array(bones.length).fill(-1);
    let n = 0;
    for (let k = i; k >= 0; k = parents[k]) path[n++] = k;
    while (n--) {
      const k = path[n], bone = bones[k], parent = parents[k];
      if (stamps[k] >= 0 && (parent < 0 || stamps[parent] < stamps[k]) && sameLocals(inputs, k * 10, bone)) continue;
      keepLocals(inputs, k * 10, bone);
      stamps[k] = this.stamp = (this.stamp ?? 0) + 1;
      if (parent < 0) compose(live, k * 16, bone.position, bone.quaternion, bone.scale);
      else {
        compose(local, 0, bone.position, bone.quaternion, bone.scale);
        multiplyAffine(live, k * 16, live, parent * 16, local, 0);
      }
    }
    return live;
  }
  // The bone's world matrix from the rig node's (rigWorld: its elements).
  // multiplyAffine sees typed arrays only (three's Array elements copied in and out): one function given both kinds of array lost its optimised element access and boxed every number.
  writeWorld(i, rigWorld) {
    for (let k = 0; k < 16; k++) rigIn[k] = rigWorld[k];
    multiplyAffine(worldOut, 0, rigIn, 0, this.model, i * 16);
    const e = this.bones[i].matrixWorld.elements;
    for (let k = 0; k < 16; k++) e[k] = worldOut[k];
  }
}

// The skeleton's flat form, or null when it is not one (a bone not posed by
// quaternion or with a pivot, roots under different parents, an
// unparented bone): such a skeleton's bones stay on the node path.
export function posedSkeleton(skeleton) {
  if (skeletons.has(skeleton)) return skeletons.get(skeleton);
  const bones = skeleton.bones, index = new Map(bones.map((bone, i) => [bone, i]));
  let rig = null, eligible = bones.length > 0;
  for (const bone of bones) {
    if (!bone?.isBone || !poseMark(bone) || bone.pivot || !bone.matrixAutoUpdate || !bone.parent) { eligible = false; break; }
    if (!index.has(bone.parent)) {
      if (rig && rig !== bone.parent) { eligible = false; break; }
      rig = bone.parent;
    }
  }
  let posed = null;
  if (eligible && rig) {
    const parents = Int32Array.from(bones, bone => index.get(bone.parent) ?? -1), order = [];
    const visit = (bone) => {
      order.push(index.get(bone));
      for (const child of bone.children) if (index.has(child)) visit(child);
    };
    for (const bone of bones) if (parents[index.get(bone)] < 0) visit(bone);
    if (order.length === bones.length) posed = new PosedSkeleton(skeleton, rig, Int32Array.from(order), parents);
  }
  skeletons.set(skeleton, posed);
  return posed;
}
