import { hullSettings } from "./physics-static.js";

// REEDLINE engine: Jolt ragdolls in a PhysicsWorld (its `ragdolls`). A plan
// is one body per part, in parent-first order, posed as its skeleton rests:
//   parts: [{ parent (part index, -1 the root), at: [x, y, z], q: [x, y, z, w]
//     (the part's frame at rest, metres), shape: { capsule: { from, to, radius } }
//     or { sphere: { center, radius } } or { box: { center, half: [x, y, z] } }
//     or { hull: { points: [x, y, z, ...], radius } }
//     (points in the part's frame; a one-part plan is a rigid body falling whole),
//     density (kg/m3, default 1000),
//     joint (to its parent, at the part's origin; model axes at rest):
//       { cone: { twist: [x, y, z] (the part's long axis), plane: [x, y, z]
//         (across it), toPlane: the swing half angle toward the plane axis,
//         toNormal: toward twist x plane, turn: [min, max] about twist (rad) } }
//         (Jolt's plane / normal half cone angles, measured 2026-12-06)
//       or { hinge: { axis: [x, y, z], min, max } (rad) } }],
//   friction, restitution, linearDamping, angularDamping.
// reserve(plan, count) builds count ragdolls of it while the world is built
// (each its own collision group; parents and children never collide); they
// wait out of the world. take(pool, frames, velocities) puts one in, every
// part at frames[i * 7 ..] (x, y, z, qx, qy, qz, qw: world) moving at
// velocities[i * 3 ..] (m/s) and turning at spins[i * 3 ..] (rad/s, optional:
// none); read(handle, out) gives the parts' frames the
// same way; release(handle) takes it out again. Ragdoll parts are on their
// own layer (physics-layers.js): records stop them, rays never see them.
// The world steps them only when told (simulate): `live` counts those in it.
// solver({ velocitySteps, positionSteps, sleepSpeed }) sets the world's solver
// passes and the speed (m/s) under which a body may sleep (Jolt PhysicsSettings).
export class PhysicsRagdolls {
  constructor(J, sys, layer) {
    this.J = J; this.sys = sys; this.bi = sys.GetBodyInterfaceNoLock(); this.layer = layer;
    this.live = 0; this.group = 0; this.pools = [];
    this.r = new J.RVec3(); this.q = new J.Quat(0, 0, 0, 1); this.v = new J.Vec3(); this.w = new J.Vec3(); this.zero = new J.Vec3(0, 0, 0);
  }

  solver({ velocitySteps, positionSteps, sleepSpeed }) {
    const settings = this.sys.GetPhysicsSettings();
    if (velocitySteps) settings.mNumVelocitySteps = velocitySteps;
    if (positionSteps) settings.mNumPositionSteps = positionSteps;
    if (sleepSpeed) settings.mPointVelocitySleepThreshold = sleepSpeed;
    this.sys.SetPhysicsSettings(settings);
  }

  // How many bodies count ragdolls of a plan need (PhysicsWorld bodies option).
  static bodies(plan, count) { return plan.parts.length * count; }

  reserve(plan, count) {
    const J = this.J, settings = this.#settings(plan), free = [], parts = plan.parts.length;
    const pool = { free, parts, all: [] };
    for (let i = 0; i < count; i++) {
      const ragdoll = settings.CreateRagdoll(++this.group, 0, this.sys);
      if (!ragdoll || J.getPointer(ragdoll) === 0) throw new Error("PhysicsRagdolls: out of bodies");
      const ids = [];
      for (let k = 0; k < parts; k++) ids.push(new J.BodyID(ragdoll.GetBodyID(k).GetIndexAndSequenceNumber()));
      const entry = { ragdoll, ids, pool, live: false };
      free.push(entry);
      pool.all.push(entry);
    }
    this.pools.push(pool);
    return pool;
  }

  #settings(plan) {
    const J = this.J, settings = new J.RagdollSettings(), skeleton = new J.Skeleton();
    plan.parts.forEach((part, i) => {
      const name = new J.JPHString(`p${i}`, `p${i}`.length);
      skeleton.AddJoint(name, part.parent);
      J.destroy(name);
    });
    settings.mSkeleton = skeleton;
    settings.mParts.resize(plan.parts.length);
    const v = new J.Vec3(), r = new J.RVec3(), q = new J.Quat(0, 0, 0, 1);
    plan.parts.forEach((part, i) => {
      const body = settings.mParts.at(i), shape = this.#shape(part);
      body.SetShapeSettings(shape);
      r.Set(part.at[0], part.at[1], part.at[2]);
      q.Set(part.q[0], part.q[1], part.q[2], part.q[3]);
      body.mPosition = r; body.mRotation = q;
      body.mMotionType = J.EMotionType_Dynamic;
      body.mObjectLayer = this.layer;
      body.mFriction = plan.friction ?? 0.8;
      body.mRestitution = plan.restitution ?? 0;
      body.mLinearDamping = plan.linearDamping ?? 0.05;
      body.mAngularDamping = plan.angularDamping ?? 0.5;
      body.mMotionQuality = J.EMotionQuality_LinearCast; // a fast-thrown limb does not tunnel a thin wall
      if (part.parent >= 0) body.mToParent = this.#joint(part, v, r);
    });
    J.destroy(v); J.destroy(r); J.destroy(q);
    settings.Stabilize();
    settings.DisableParentChildCollisions();
    settings.CalculateBodyIndexToConstraintIndex();
    settings.CalculateConstraintIndexToBodyIdxPair();
    return settings;
  }

  #shape(part) {
    const J = this.J, { capsule, sphere, box, hull } = part.shape, density = part.density ?? 1000;
    let inner, center = new J.Vec3(0, 0, 0), turn = new J.Quat(0, 0, 0, 1);
    if (hull) {
      inner = hullSettings(J,hull.points,hull.radius);
    } else if (box) {
      const [hx, hy, hz] = box.half, half = new J.Vec3(hx, hy, hz);
      inner = new J.BoxShapeSettings(half, Math.min(0.05, hx / 2, hy / 2, hz / 2));
      J.destroy(half);
      center.Set(box.center[0], box.center[1], box.center[2]);
    } else if (sphere) {
      inner = new J.SphereShapeSettings(sphere.radius);
      center.Set(sphere.center[0], sphere.center[1], sphere.center[2]);
    } else {
      const [ax, ay, az] = capsule.from, [bx, by, bz] = capsule.to;
      const dx = bx - ax, dy = by - ay, dz = bz - az, length = Math.hypot(dx, dy, dz) || 1e-3;
      inner = new J.CapsuleShapeSettings(Math.max(1e-3, length / 2), capsule.radius);
      center.Set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
      // The capsule's own axis is y: turned onto from -> to.
      const ux = dx / length, uy = dy / length, uz = dz / length, w = 1 + uy;
      if (w < 1e-6) turn.Set(1, 0, 0, 0);
      else { const n = Math.hypot(uz, 0, -ux, w); turn.Set(uz / n, 0, -ux / n, w / n); }
    }
    inner.mDensity = density;
    const shape = new J.RotatedTranslatedShapeSettings(center, turn, inner);
    J.destroy(center); J.destroy(turn);
    return shape;
  }

  #joint(part, v, r) {
    const J = this.J, { cone, hinge } = part.joint;
    r.Set(part.at[0], part.at[1], part.at[2]);
    if (hinge) {
      const c = new J.HingeConstraintSettings(), [x, y, z] = hinge.axis, n = perpendicular(hinge.axis);
      c.mPoint1 = r; c.mPoint2 = r;
      v.Set(x, y, z); c.mHingeAxis1 = v; c.mHingeAxis2 = v;
      v.Set(n[0], n[1], n[2]); c.mNormalAxis1 = v; c.mNormalAxis2 = v;
      c.mLimitsMin = hinge.min; c.mLimitsMax = hinge.max;
      return c;
    }
    const c = new J.SwingTwistConstraintSettings();
    c.mPosition1 = r; c.mPosition2 = r;
    v.Set(cone.twist[0], cone.twist[1], cone.twist[2]); c.mTwistAxis1 = v; c.mTwistAxis2 = v;
    v.Set(cone.plane[0], cone.plane[1], cone.plane[2]); c.mPlaneAxis1 = v; c.mPlaneAxis2 = v;
    c.mPlaneHalfConeAngle = cone.toPlane;
    c.mNormalHalfConeAngle = cone.toNormal;
    c.mTwistMinAngle = cone.turn[0]; c.mTwistMaxAngle = cone.turn[1];
    return c;
  }

  // A ragdoll of the pool into the world, posed and moving; null when all are out.
  take(pool, frames, velocities, spins = null) {
    const entry = pool.free.pop();
    if (!entry) return null;
    const { bi, r, q, v, zero } = this, w = spins ? this.w : zero;
    for (let k = 0; k < entry.ids.length; k++) {
      const f = k * 7, s = k * 3;
      r.Set(frames[f], frames[f + 1], frames[f + 2]);
      q.Set(frames[f + 3], frames[f + 4], frames[f + 5], frames[f + 6]);
      v.Set(velocities[s], velocities[s + 1], velocities[s + 2]);
      if (spins) w.Set(spins[s], spins[s + 1], spins[s + 2]);
      bi.SetPositionRotationAndVelocity(entry.ids[k], r, q, v, w);
    }
    entry.ragdoll.ResetWarmStart();
    entry.ragdoll.AddToPhysicsSystem(this.J.EActivation_Activate);
    entry.live = true;
    this.live++;
    return entry;
  }

  // Pin a rigid part to its current world pose until a support breaks.
  pin(entry, pinned) {
    const J=this.J;
    this.bi.SetMotionType(entry.ids[0], pinned ? J.EMotionType_Kinematic : J.EMotionType_Dynamic, J.EActivation_Activate);
  }

  // Guide a pinned part to this position over the next fixed step.
  movePinned(entry, x, y, z, dt) {
    const id=entry.ids[0];
    this.bi.GetPositionAndRotation(id,this.r,this.q);
    this.r.Set(x,y,z);
    this.bi.MoveKinematic(id,this.r,this.q,dt);
  }

  // World-space impulse, applied off centre so Jolt solves the torque.
  impulse(entry, x, y, z, point) {
    this.v.Set(x, y, z);
    this.r.Set(point.x, point.y, point.z);
    this.bi.AddImpulse(entry.ids[0], this.v, this.r);
  }

  // Adds (x, y, z) m/s to one part (-1: every part).
  push(entry, part, x, y, z) {
    this.v.Set(x, y, z);
    if (part < 0) for (const id of entry.ids) this.bi.AddLinearVelocity(id, this.v);
    else this.bi.AddLinearVelocity(entry.ids[part], this.v);
  }

  // Keeps share k of every part's velocity (a body skidding to a stop).
  damp(entry, k) {
    const { bi, v } = this;
    for (const id of entry.ids) {
      const w = bi.GetLinearVelocity(id);
      v.Set(w.GetX() * k, w.GetY(), w.GetZ() * k);
      bi.SetLinearVelocity(id, v);
    }
  }

  read(entry, out) {
    const { bi, r, q } = this;
    for (let k = 0; k < entry.ids.length; k++) {
      bi.GetPositionAndRotation(entry.ids[k], r, q);
      const f = k * 7;
      out[f] = r.GetX(); out[f + 1] = r.GetY(); out[f + 2] = r.GetZ();
      out[f + 3] = q.GetX(); out[f + 4] = q.GetY(); out[f + 5] = q.GetZ(); out[f + 6] = q.GetW();
    }
    return out;
  }

  // Whether any part still moves (Jolt puts a resting island to sleep).
  awake(entry) { return entry.ragdoll.IsActive(); }

  release(entry) {
    if (!entry.live) return;
    entry.ragdoll.RemoveFromPhysicsSystem();
    entry.live = false;
    this.live--;
    entry.pool.free.push(entry);
  }

  dispose() {
    const J = this.J;
    for (const pool of this.pools) for (const entry of pool.all) {
      if (entry.live) entry.ragdoll.RemoveFromPhysicsSystem();
      for (const id of entry.ids) J.destroy(id);
      J.destroy(entry.ragdoll); // its bodies and constraints go with it, the settings with the last one
    }
    this.pools.length = 0;
    this.live = 0;
    J.destroy(this.r); J.destroy(this.q); J.destroy(this.v); J.destroy(this.w); J.destroy(this.zero);
  }
}

// A unit vector across a (the hinge's normal axis).
function perpendicular([x, y, z]) {
  const ax = Math.abs(x) < 0.9 ? 1 : 0, ay = ax ? 0 : 1;
  let nx = y * 0 - z * ay, ny = z * ax - x * 0, nz = x * ay - y * ax;
  const l = Math.hypot(nx, ny, nz);
  nx /= l; ny /= l; nz /= l;
  return [nx, ny, nz];
}
