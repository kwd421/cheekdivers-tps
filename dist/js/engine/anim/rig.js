import { PoseBuffer } from "./pose-buffer.js";
import { composeAffine, multiplyAffine } from "../lib/math/affine.js";
import { qMultiply } from "./pose-math.js";
import { uniformScale as uniform } from "../lib/math/scalar.js";

// A skeleton's shape, shared by every copy of one model: bone names,
// parents (-1: a root bone, under the rig node), an order with parents
// first, the rest pose (copied) and the bones' scales, and the base: the
// rig node's place in model space (the nodes between the model's top and
// the bones), as a matrix and as the product of their rotations (left to
// right from the top, the order a chain of local rotations multiplies in).
// Model space is the space rig-ops and IK work in. Scales are fixed (the
// rest's: a pose writes rotations and positions only) and must be uniform
// and positive (to a relative 1e-4, lib/math/scalar.js uniformScale, the
// chibi rig space's rule too), so lengths stay Euclidean; the chibi rig space's fallback
// for other scales (world matrices) is not carried over: such a rig is an
// error here. `sides`: the name suffixes of a symmetric rig's two sides
// (["_L", "_R"]): bone i's other-side bone is mirror[i] (itself for a
// bone of neither side; a sided bone without its pair is an error), what
// mirrored clips use; without sides there are none.
// Make one rig per model file (GLB) and keep it: clip sets are shared per
// (clips, rig), so a rig made per copy would build them per copy.

export class Rig {
  constructor({ names, parents, rest, scales = null, base = null, sides = null }) {
    const n = names.length;
    this.count = n;
    this.names = Object.freeze([...names]);
    this.parents = Int32Array.from(parents);
    this.byName = new Map(this.names.map((name, i) => [name, i]));
    if (this.byName.size !== n) throw new Error("Rig: bone names must be unique");
    if (this.parents.length !== n) throw new Error("Rig: one parent per bone");
    for (let i = 0; i < n; i++)
      if (this.parents[i] < -1 || this.parents[i] >= n || this.parents[i] === i) throw new Error(`Rig: bad parent of ${names[i]}`);
    this.order = rigOrder(this.parents);
    if (rest.q.length !== n * 4 || rest.p.length !== n * 3) throw new Error("Rig: rest pose must have one entry per bone");
    this.rest = new PoseBuffer(n);
    this.rest.q.set(rest.q);
    this.rest.p.set(rest.p);
    this.scales = new Float64Array(n * 3).fill(1);
    if (scales) this.scales.set(scales);
    for (let i = 0; i < n; i++)
      if (!uniform(this.scales[i * 3], this.scales[i * 3 + 1], this.scales[i * 3 + 2])) throw new Error(`Rig: ${names[i]} is not scaled uniformly`);
    this.base = { matrix: new Float64Array(16), q: new Float64Array([0, 0, 0, 1]) };
    this.base.matrix[0] = this.base.matrix[5] = this.base.matrix[10] = this.base.matrix[15] = 1;
    if (base) this.setBase(base.matrix, base.q);
    this.mirror = Int32Array.from(this.names, (name, i) => {
      if (!sides) return i;
      const [a, b] = sides, other = name.endsWith(a) ? name.slice(0, -a.length) + b : name.endsWith(b) ? name.slice(0, -b.length) + a : name;
      if (other === name) return i;
      const j = this.byName.get(other);
      if (j === undefined) throw new Error(`Rig: ${name} has no ${other} on the other side`);
      return j;
    });
    this.mirrored = Boolean(sides);
  }
  // A bone's index, -1 when the rig has none of that name (a part the
  // model lacks drops out of whatever names it).
  index(name) { return this.byName.get(name) ?? -1; }
  setBase(matrix, q) {
    this.base.matrix.set(matrix);
    this.base.q.set(q);
  }
  // Per-bone weights for a layer or a node: { q, p } (rotation, position),
  // each 0 = left alone, 1 = written, between = written then pulled toward
  // rest by 1 - w (pullQ, pullP; our extension of an include/exclude mask).
  //   include: bone names (default all), exclude: names taken out,
  //   weights: { name: w } rotation weights over the included,
  //   positionWeights: { name: w } position weights (default 1: the chibi
  //   spine and head take half a clip's curl but all of its moves),
  //   positions: false = rotations only.
  mask({ include = null, exclude = null, weights = null, positionWeights = null, positions = true } = {}) {
    const n = this.count, on = new Float64Array(n), q = new Float64Array(n), p = new Float64Array(n);
    if (include) for (const name of include) { const i = this.index(name); if (i >= 0) on[i] = 1; }
    else on.fill(1);
    if (exclude) for (const name of exclude) { const i = this.index(name); if (i >= 0) on[i] = 0; }
    const weigh = (out, table) => {
      out.set(on);
      if (table) for (const name of Object.keys(table)) {
        const i = this.index(name), w = table[name];
        if (!(w >= 0 && w <= 1)) throw new Error(`Rig mask: weight of ${name} must be 0..1`);
        if (i >= 0 && on[i] > 0) out[i] = w;
      }
    };
    weigh(q, weights);
    if (positions) weigh(p, positionWeights);
    const pullQ = q.map((w) => 1 - w), pullP = p.map((w) => 1 - w);
    return Object.freeze({ q, p, pullQ, pullP, rest: this.rest });
  }
}

function rigOrder(parents) {
  const n = parents.length, order = [], placed = new Uint8Array(n);
  const visit = (i, depth) => {
    if (placed[i]) return;
    if (depth > n) throw new Error("Rig: parent cycle");
    if (parents[i] >= 0) visit(parents[i], depth + 1);
    placed[i] = 1;
    order.push(i);
  };
  for (let i = 0; i < n; i++) visit(i, 0);
  return Int32Array.from(order);
}

// A rig from bone objects (THREE.Bone or anything with name, parent,
// quaternion, position, scale), read at their current (rest) locals. `top`:
// the model's top node, model space; the nodes from the bones' common
// parent up to it (not included) make the base (uniform scales there too).
// Bones under different parents cannot share one base.
export function rigFromBones(bones, top, { sides = null } = {}) {
  const index = new Map(bones.map((bone, i) => [bone, i]));
  let node = null;
  const parents = bones.map((bone) => {
    if (index.has(bone.parent)) return index.get(bone.parent);
    if (node && node !== bone.parent) throw new Error("rigFromBones: root bones under different parents");
    node = bone.parent;
    return -1;
  });
  const rest = new PoseBuffer(bones.length).readBones(bones), scales = new Float64Array(bones.length * 3);
  bones.forEach((bone, i) => scales.set([bone.scale.x, bone.scale.y, bone.scale.z], i * 3));
  const matrix = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]), step = new Float64Array(16);
  const chain = [];
  for (let o = node; o && o !== top; o = o.parent) {
    const { position: t, quaternion: r, scale: s } = o;
    if (!uniform(s.x, s.y, s.z)) throw new Error(`rigFromBones: ${o.name || "a node"} above the bones is not scaled uniformly`);
    composeAffine(step, 0, Float64Array.of(t.x, t.y, t.z), 0, Float64Array.of(r.x, r.y, r.z, r.w), 0, Float64Array.of(s.x, s.y, s.z), 0);
    multiplyAffine(matrix, 0, step, 0, matrix, 0);
    chain.unshift(r);
  }
  const q = new Float64Array([0, 0, 0, 1]), r = new Float64Array(4);
  for (const turn of chain) { r[0] = turn.x; r[1] = turn.y; r[2] = turn.z; r[3] = turn.w; qMultiply(q, 0, q, 0, r, 0); }
  return new Rig({ names: bones.map((bone) => bone.name), parents, rest, scales, base: { matrix, q }, sides });
}
