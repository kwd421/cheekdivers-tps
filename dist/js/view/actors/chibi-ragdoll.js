import { MathUtils, Matrix3, Vector3 } from "three";
import { createRagdollRig } from "../../engine/anim/ragdoll-rig.js";
import { createOutputFade } from "../../engine/anim/output-fade.js";
import { PoseBuffer } from "../../engine/anim/pose-buffer.js";
import { qFromAxisAngle, qMultiply, qSlerp, vApplyQuat } from "../../engine/anim/pose-math.js";
import { invert4 } from "../../engine/lib/math/affine.js";
import { LIMBS } from "../../content/anim/chibi-humanoid.js";
import { CHIBI_RAGDOLL } from "../../content/anim/chibi-ragdoll.js";
import { ragdollStage, ragdollLooks } from "./ragdolls.js";

// A chibi skin's ragdoll (butter-appearance.js): its fall or knock
// (actor-animator.js trigger, the cue's `ragdoll`) hands the body to
// physics (ragdolls.js) from the pose it is in, moving as it walked
// (CHIBI_RAGDOLL.carry) and thrown by the hit (rules/simulation/fall-push.js
// push, on the part CHIBI_RAGDOLL.where names). While it is down the pose is
// the one it fell in with the ragdoll's bones put where the bodies are
// (engine/anim/ragdoll-rig.js); at rest it is held; a knock's end eases it
// back into its stance over riseSeconds (an output fade). Only a body the
// player sees falls this way, and only while the look's pool has one;
// otherwise the skin's fall clip plays as before.
// Per look: chibiRagdollKind(look, rig, ops, top) (registered for the raid's
// pools); null for a rig without every part's bone (it keeps its clip).
export function chibiRagdollKind(look, rig, ops, top, player = false) {
  if (!CHIBI_RAGDOLL.spec.parts.every((part) => rig.index(part.bone) >= 0)) return null;
  let kind = ragdollLooks.get(look);
  if (!kind) {
    kind = createRagdollRig(rig, ops, CHIBI_RAGDOLL.spec, { scale: look.scale ?? 1, top });
    kind.flail = airborneArms(kind, rig, ops);
    ragdollLooks.set(look, kind);
  }
  // A skin also worn by enemies keeps the larger pool.
  kind.pool = Math.max(kind.pool ?? 0, player ? CHIBI_RAGDOLL.playerPool : CHIBI_RAGDOLL.pool);
  return kind;
}

// The hands trail the shoulders, each side at its own pace. Bake the swing
// axes into each bone's rest frame once so they turn with the tumbling body.
function airborneArms(kind, rig, ops) {
  const tune = CHIBI_RAGDOLL.flail, joints = [], scratch = new Float64Array(5);
  for (const limb of LIMBS) {
    const rate = 2 * Math.PI * (limb.k > 0 ? tune.leftHz : tune.rightHz);
    const phase = limb.k > 0 ? 0 : tune.rightPhase;
    function swing(name, axis, [centre, range, lag]) {
      const i = rig.index(name), local = new Float64Array(4);
      local.set(axis);
      ops.modelRotation(rig.rest, i, scratch, 0);
      vApplyQuat(local, 0, scratch, 0, true);
      joints.push({ at: i * 4, local, rate, phase: phase - lag, centre, range });
    }
    swing(limb.arm, [0, 0, limb.k], tune.shoulder);
    swing(limb.forearm, kind.plan.parts[kind.part(limb.forearm)].joint.hinge.axis, tune.elbow);
    swing(limb.hand, [0, 0, limb.k], tune.wrist);
  }
  // Any part can land first. Sample the surface under the lowest cap of
  // the actual ragdoll, even when it is upside down or far from its anchor.
  const caps = kind.plan.parts.flatMap(({ shape: { sphere, capsule } }, i) =>
    (sphere ? [sphere.center] : [capsule.from, capsule.to]).map(point => ({ point, at: i * 7, radius: (sphere ?? capsule).radius })));
  return (pose, frames, stage, entry) => {
    const age = entry.age - entry.launched - stage.lag;
    if (age <= 0) return true;
    let low = Infinity, x = 0, z = 0;
    for (let i = 0; i < caps.length; i++) {
      const { point, at, radius } = caps[i];
      scratch.set(point);
      vApplyQuat(scratch, 0, frames, at + 3);
      const y = frames[at + 1] + scratch[1] - radius;
      if (y < low) { low = y; x = frames[at] + scratch[0]; z = frames[at + 2] + scratch[2]; }
    }
    const gap = low - stage.query.surfaceHeightAt(x, z);
    if (gap <= tune.clear) return age < tune.start; // still taking off, or landed
    scratch[4] = tune.share * MathUtils.smoothstep(age, 0, tune.start) * MathUtils.smoothstep(gap, tune.clear, tune.full);
    for (let i = 0; i < joints.length; i++) {
      const { at, local, rate, phase, centre, range } = joints[i];
      // Whip the hand past the elbow, linger open at the top, lose
      // amplitude after the first frantic swings while gravity takes over.
      const angle = rate * (age + .057 * (1-Math.exp(-7*age))) + phase;
      const wave = Math.sin(angle + .42*Math.cos(angle));
      local[3] = centre + range * wave * (.68+.32*Math.exp(-2.8*age));
      qFromAxisAngle(scratch, 0, local, 0);
      qMultiply(scratch, 0, rig.rest.q, at, scratch, 0);
      qSlerp(pose.q, at, scratch, 0, scratch, 4);
    }
    return true;
  };
}

// Loot stays at the actor root. A thrown skin can land far outside its
// original frustum bounds. Move each copy's existing sphere (also used by
// its outline) by the posed hips' displacement, without scanning vertices.
function trackSkinBounds(wrapper, rig, ops) {
  const parts = [], model = new Matrix3().setFromMatrix4(wrapper.matrixWorld);
  wrapper.traverse(mesh => {
    if (!mesh.isSkinnedMesh || !mesh.boundingSphere || !mesh.frustumCulled) return;
    const { center } = mesh.boundingSphere;
    const local = new Matrix3().setFromMatrix4(mesh.matrixWorld).invert().multiply(model);
    parts.push({ center, rest: center.clone(), local });
  });
  if (!parts.length) return null;
  const hips = rig.index("Hips"), sample = new Float64Array(3), delta = new Vector3();
  const origin = new Vector3().fromArray(ops.modelPosition(rig.rest, hips, sample, 0));
  return pose => {
    if (pose) delta.fromArray(ops.modelPosition(pose, hips, sample, 0)).sub(origin);
    for (let i = 0; i < parts.length; i++) {
      const { center, rest, local } = parts[i];
      if (pose) center.copy(delta).applyMatrix3(local).add(rest);
      else center.copy(rest);
    }
  };
}

const UP = {}, DOWN = {};
// copy: { look, kind (chibiRagdollKind), rig, ops, root, wrapper, redraw: poses the
// body again from its last pose input (ragdolls.js calls it each frame while it is live) }
export function createChibiRagdoll({ look, kind, rig, ops, root, wrapper, redraw }) {
  const bounds = !look.dress ? trackSkinBounds(wrapper, rig, ops) : null;
  const n = kind.count;
  const entry = { body: null, handle: null, current: new Float64Array(n * 7), previous: new Float64Array(n * 7),
    velocity: new Float64Array(n * 3), root, hold: Infinity, age: 0, launched: -1, n: n * 7 };
  const shown = new Float64Array(n * 7), matrix = new Float64Array(16), base = new PoseBuffer(rig.count), held = new PoseBuffer(rig.count);
  const fade = createOutputFade(rig.count, CHIBI_RAGDOLL.riseSeconds), clock = new Float64Array(1);
  // The walk: the root's last place and time, and the velocity between the last two.
  const walk = new Float64Array(5);
  let state = "off", heldReady = false, risingAt = 0;
  const torso = rig.index("Spine"), neck = rig.index("Neck"), riseTurn = new Float64Array([1,0,0,0]);
  function apply(pose, frames) {
    wrapper.updateWorldMatrix(true, false);
    invert4(matrix, 0, wrapper.matrixWorld.elements, 0);
    kind.apply(pose, frames, matrix);
    bounds?.(pose);
    // The root stays at the drop site. Support the skin at the hips of
    // the displayed body instead, including the last pose kept at rest.
    if (look.dress && ragdollStage.current) {
      const floor = ragdollStage.current.query.surfaceHeightAt(frames[0], frames[2]);
      body.support = Math.min(floor, frames[1]) - root.matrixWorld.elements[13];
    }
  }
  function push(values) {
    const thrown = CHIBI_RAGDOLL.throwKinds.includes(values?.kind);
    entry.launched = thrown && values.y > 0 ? entry.age : -1;
    if (!values) return;
    const bone = CHIBI_RAGDOLL.where[values.where], part = bone ? kind.part(bone) : -1;
    ragdollStage.current.push(entry, part, values.x, values.y, values.z);
    if (values.tip) ragdollStage.current.push(entry, kind.part(CHIBI_RAGDOLL.where.chest), values.x * values.tip, 0, values.z * values.tip);
  }
  const body = {
    redraw, support: 0,
    get active() { return state !== "off"; },
    // Down, or still easing back into its stance after a knock.
    get shown() { return state !== "off" || fade.active; },
    // The root's place now (x, z) at t s: the walk a fall carries on.
    track(x, z, t) {
      const dt = t - walk[2];
      if (dt > 0.004 && dt < 0.5) { walk[3] = (x - walk[0]) / dt; walk[4] = (z - walk[1]) / dt; }
      else if (dt >= 0.5) walk[3] = walk[4] = 0;
      walk[0] = x; walk[1] = z; walk[2] = t;
    },
    // Down from pose (a PoseBuffer, the last shown), thrown by values.push;
    // seconds: a knock's time down (none: a fall, for good). False: no ragdoll.
    start(pose, values, seconds) {
      const stage = ragdollStage.current;
      if (state === "live" && stage) {
        entry.hold = seconds === undefined ? Infinity : entry.age + seconds; // knocked again: from now
        push(values?.push);
        return true;
      }
      if (!stage || !root.visible) return false;
      wrapper.updateWorldMatrix(true, false);
      kind.capture(pose, wrapper.matrixWorld.elements, entry.current);
      const speed = Math.hypot(walk[3], walk[4]), k = CHIBI_RAGDOLL.carry * Math.min(1, CHIBI_RAGDOLL.carryMax / (speed || 1));
      for (let i = 0; i < n; i++) { entry.velocity[i * 3] = walk[3] * k; entry.velocity[i * 3 + 1] = 0; entry.velocity[i * 3 + 2] = walk[4] * k; }
      entry.hold = seconds ?? Infinity;
      if (!stage.start(entry, look)) return false;
      push(values?.push);
      base.copy(pose);
      state = "live";
      return true;
    },
    // The pose while down (true), else false and the stance plays.
    drive(pose) {
      if (state === "off") return false;
      if (state === "rest") {
        if (!heldReady) { held.copy(base); apply(held, entry.current); heldReady = true; }
        pose.copy(held);
      } else {
        pose.copy(base);
        const stage = ragdollStage.current, frames = stage ? stage.frames(entry, shown) : entry.current;
        apply(pose, frames);
        if (stage && entry.launched >= 0 && !kind.flail(pose, frames, stage, entry)) entry.launched = -1;
      }
      fade.keep(pose);
      return true;
    },
    // After a knock: the stance eases out of the last pose down.
    rise() {
      state = "off";
      clock[0] = performance.now() / 1000;
      risingAt = clock[0];
      fade.source(clock, 0, DOWN);
      fade.source(clock, 0, UP);
    },
    // At rest (frames: the bodies' last frames, in entry.current): held as it lies.
    rest() { state = "rest"; heldReady = false; },
    // The stance eased out of the pose down, while rising.
    blend(pose) {
      if (!fade.active) return;
      clock[0] = performance.now() / 1000;
      // Fold over bent knees before extending. The head catches up a
      // beat after the chest. The existing physics handoff owns root travel.
      const u = MathUtils.clamp((clock[0]-risingAt)/CHIBI_RAGDOLL.riseSeconds,0,1);
      const fold = Math.sin(Math.PI*u)**2 - .16*Math.sin(2*Math.PI*u)**2*u;
      riseTurn[3] = .83*fold;
      if (torso >= 0) ops.rotate(pose,torso,riseTurn,0);
      riseTurn[3] = -.44*fold + .15*Math.sin(2*Math.PI*u);
      if (neck >= 0) ops.rotate(pose,neck,riseTurn,0);
      fade.apply(pose, clock, 0);
      bounds?.(fade.active ? pose : null);
      // When the feet take the weight, absorb it before the final push.
      // Reuse the terrain contact solve instead of rotating knees in air.
      return .176 * MathUtils.smoothstep(u,.32,.64) * (1-MathUtils.smoothstep(u,.64,1));
    },
    reset() {
      if (state === "live") ragdollStage.current?.stop(entry);
      state = "off";
      fade.reset();
      bounds?.(null);
      walk.fill(0);
    },
  };
  entry.body = body;
  return body;
}
