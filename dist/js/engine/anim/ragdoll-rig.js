import { qMultiply, qNormalize, vApplyQuat } from "./pose-math.js";
import { invert4 } from "../lib/math/affine.js";

// A rig's ragdoll (engine/physics-ragdoll.js plans), from data:
//   spec = { up: [x, y, z], forward: [x, y, z] (model axes),
//     parts: [{ bone, parent: bone of the parent part (none: the root part),
//       shape: { capsule: { to: bone, extend: m past it, radius: m } }
//         or { sphere: { reach, radius } } (shares of the way from the joint
//         up to the model's top: its centre that far up, its radius that much),
//       density, joint: { cone: { forward, side, turn: [min, max] } } (swing
//         half angles about the part's sideways and forward axes, its twist)
//         or { hinge: { bend: "forward" | "back", max, give } } (rad) }],
//     friction, restitution, linearDamping, angularDamping }
// The parts' bones are driven; the bones between and below them keep the
// pose they had (a hand rides its forearm). A part's body sits on its bone's
// joint, turned as the bone, so the bone's model frame is the body's frame
// put back into model space. Lengths are the rig's model units times
// `scale` (metres); `top` is the model's top (y, model units).
//   capture(pose, world, frames): the parts' frames in the world (world: the
//     model's 16-number matrix) for a pose.
//   apply(pose, frames, inverse): the driven bones put where the frames are
//     (inverse: world to model, 16 numbers), parents first; the root part's
//     bone moves too. Every other bone keeps the pose's values.
// No allocation after creation.
export function createRagdollRig(rig, ops, spec, { scale = 1, top = null } = {}) {
  const parts = spec.parts.map((part) => {
    const bone = rig.index(part.bone);
    if (bone < 0) throw new Error(`ragdoll: no bone ${part.bone}`);
    return { ...part, index: bone };
  });
  const byBone = new Map(parts.map((p, i) => [p.bone, i]));
  const at = new Float64Array(3), q = new Float64Array(4), to = new Float64Array(3);
  const up = spec.up ?? [0, 1, 0], forward = spec.forward ?? [0, 0, 1];
  const plan = {
    friction: spec.friction, restitution: spec.restitution, linearDamping: spec.linearDamping, angularDamping: spec.angularDamping,
    parts: parts.map((part) => {
      const parent = part.parent ? byBone.get(part.parent) : -1;
      if (part.parent && parent === undefined) throw new Error(`ragdoll: ${part.bone}'s parent ${part.parent} comes after it or is no part`);
      ops.modelPosition(rig.rest, part.index, at, 0);
      ops.modelRotation(rig.rest, part.index, q, 0);
      const joint = [at[0] * scale, at[1] * scale, at[2] * scale], frame = [q[0], q[1], q[2], q[3]];
      const local = (x, y, z) => toLocal(frame, x - joint[0], y - joint[1], z - joint[2]);
      let shape, axis;
      const { capsule, sphere } = part.shape;
      if (capsule) {
        ops.modelPosition(rig.rest, rig.index(capsule.to), to, 0);
        let dx = to[0] * scale - joint[0], dy = to[1] * scale - joint[1], dz = to[2] * scale - joint[2];
        const length = Math.hypot(dx, dy, dz), k = (length + (capsule.extend ?? 0)) / length;
        axis = [dx / length, dy / length, dz / length];
        dx *= k; dy *= k; dz *= k;
        // The capsule's ends are its caps' centres: pulled in by the radius.
        const inset = Math.min(capsule.radius, length * 0.45) / (length * k);
        shape = { capsule: { radius: capsule.radius,
          from: local(joint[0] + dx * inset, joint[1] + dy * inset, joint[2] + dz * inset),
          to: local(joint[0] + dx * (1 - inset), joint[1] + dy * (1 - inset), joint[2] + dz * (1 - inset)) } };
      } else {
        const span = ((top ?? at[1]) - at[1]) * scale;
        axis = up;
        shape = { sphere: { radius: span * sphere.radius,
          center: local(joint[0] + up[0] * span * sphere.reach, joint[1] + up[1] * span * sphere.reach, joint[2] + up[2] * span * sphere.reach) } };
      }
      return { parent, at: joint, q: frame, shape, density: part.density, joint: parent < 0 ? null : jointOf(part.joint, axis, up, forward) };
    }),
  };
  const n = parts.length, bones = Int32Array.from(parts, (p) => p.index), parents = rig.parents;
  const scratch = new Float64Array(16), mq = new Float64Array(4), pq = new Float64Array(8), v = new Float64Array(4);
  const baseInverse = new Float64Array(16);
  invert4(baseInverse, 0, rig.base.matrix, 0);
  // A matrix's rotation (uniform scale) as a quaternion.
  function rotationOf(m, out, o) {
    const s = Math.hypot(m[0], m[1], m[2]) || 1;
    const m11 = m[0] / s, m12 = m[4] / s, m13 = m[8] / s, m21 = m[1] / s, m22 = m[5] / s, m23 = m[9] / s, m31 = m[2] / s, m32 = m[6] / s, m33 = m[10] / s;
    const trace = m11 + m22 + m33;
    if (trace > 0) { const t = 0.5 / Math.sqrt(trace + 1); out[o + 3] = 0.25 / t; out[o] = (m32 - m23) * t; out[o + 1] = (m13 - m31) * t; out[o + 2] = (m21 - m12) * t; }
    else if (m11 > m22 && m11 > m33) { const t = 2 * Math.sqrt(1 + m11 - m22 - m33); out[o + 3] = (m32 - m23) / t; out[o] = 0.25 * t; out[o + 1] = (m12 + m21) / t; out[o + 2] = (m13 + m31) / t; }
    else if (m22 > m33) { const t = 2 * Math.sqrt(1 + m22 - m11 - m33); out[o + 3] = (m13 - m31) / t; out[o] = (m12 + m21) / t; out[o + 1] = 0.25 * t; out[o + 2] = (m23 + m32) / t; }
    else { const t = 2 * Math.sqrt(1 + m33 - m11 - m22); out[o + 3] = (m21 - m12) / t; out[o] = (m13 + m31) / t; out[o + 1] = (m23 + m32) / t; out[o + 2] = 0.25 * t; }
    return out;
  }
  function point(m, x, y, z, out, o) {
    out[o] = m[0] * x + m[4] * y + m[8] * z + m[12];
    out[o + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    out[o + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
  }
  function capture(pose, world, frames) {
    rotationOf(world, pq, 4);
    for (let i = 0; i < n; i++) {
      const f = i * 7;
      ops.modelPosition(pose, bones[i], v, 0);
      point(world, v[0], v[1], v[2], frames, f);
      ops.modelRotation(pose, bones[i], mq, 0);
      qMultiply(frames, f + 3, pq, 4, mq, 0);
    }
    return frames;
  }
  function apply(pose, frames, inverse) {
    rotationOf(inverse, pq, 4);
    for (let i = 0; i < n; i++) {
      const f = i * 7, bone = bones[i], parent = parents[bone];
      // The bone's model rotation, then its local one under its parent's.
      qMultiply(mq, 0, pq, 4, frames, f + 3);
      ops.modelRotation(pose, parent, pq, 0);
      pq[0] = -pq[0]; pq[1] = -pq[1]; pq[2] = -pq[2];
      qMultiply(pose.q, bone * 4, pq, 0, mq, 0);
      qNormalize(pose.q, bone * 4);
      if (i) continue;
      // The root part's place: model space, then under its parent (the base for a root bone).
      point(inverse, frames[f], frames[f + 1], frames[f + 2], v, 0);
      if (parent < 0) point(baseInverse, v[0], v[1], v[2], scratch, 0);
      else {
        ops.modelPosition(pose, parent, scratch, 4);
        ops.modelRotation(pose, parent, pq, 0);
        scratch[0] = v[0] - scratch[4]; scratch[1] = v[1] - scratch[5]; scratch[2] = v[2] - scratch[6];
        vApplyQuat(scratch, 0, pq, 0, true);
      }
      pose.setPosition(bone, scratch[0], scratch[1], scratch[2]);
    }
    return pose;
  }
  return { plan, count: n, bones, part: (bone) => byBone.get(bone) ?? -1, capture, apply };
}

// v (model, from the joint) in a part's frame q.
function toLocal(q, x, y, z) {
  const v = new Float64Array([x, y, z, 0]);
  vApplyQuat(v, 0, q, 0, true);
  return [v[0], v[1], v[2]];
}

function unit(x, y, z) { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; }
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }

// A joint's axes at rest (model): a cone's twist is the part's own axis,
// its plane the forward axis made square to it; a hinge turns about the
// axis whose positive turn takes the part toward forward.
function jointOf(joint, axis, up, forward) {
  if (joint.hinge) {
    const { bend, max, give = 0.05 } = joint.hinge, a = unit(...cross(axis, forward));
    return bend === "back" ? { hinge: { axis: a, min: -max, max: give } } : { hinge: { axis: a, min: -give, max } };
  }
  const { forward: swingForward, side, turn } = joint.cone;
  const d = axis[0] * forward[0] + axis[1] * forward[1] + axis[2] * forward[2];
  const plane = Math.abs(d) > 0.95 ? unit(...up) : unit(forward[0] - axis[0] * d, forward[1] - axis[1] * d, forward[2] - axis[2] * d);
  return { cone: { twist: axis, plane, toPlane: swingForward, toNormal: side, turn } };
}
