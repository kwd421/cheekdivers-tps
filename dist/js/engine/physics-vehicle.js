import { convexHull } from "./physics-static.js";

// REEDLINE engine: Jolt wheeled vehicles in a PhysicsWorld (its `vehicles`;
// PhysicsWorld.addVehicle turns a moving record into one). A plan, in the
// body's frame (metres, origin on the ground at its middle, +z the nose,
// +y up; kg, N·m):
//   mass, box: { w, d, bottom, top } (inertia and default collider),
//   hulls (optional): convex parts in chassis metres, same body for rays and contacts,
//   com: [x, y, z] its centre of mass,
//   wheels: [{ at: [x, y, z] (the hub at rest), radius, width, steer (rad, 0:
//     fixed), brake, handBrake (N·m), grip (times Jolt's tyre friction,
//     along and across the wheel, default 1), suspension: { min, max, frequency (Hz),
//     damping } }],
//   antiRoll: [{ left, right, stiffness }] (wheel indices),
//   settle: { damping, seconds } optional transient response on impact,
//   engine: { torque, minRPM, maxRPM, inertia (kg·m²) }, gears: [ratio], reverse: [ratio],
//   differentials: [{ left, right, ratio, share (of the engine's torque), limitedSlip }],
//   limitedSlip (between the differentials): the fastest wheel's (axle's) speed
//   over the slowest that the differential lets it reach (Jolt's default 1.4).
// The gearbox is the caller's (manual): drive() sets the gear with the pedals.
// Measured on the prototype (branch vehicle-prototype, prototype/vehicle/
// FINDINGS.md): the constraint does nothing without its step listener, a car
// without anti-roll bars rolls over in a hard turn, Jolt's steering input
// turns toward -x for a positive input, and gear ratios do not hold a top
// speed (the engine runs past its max RPM): the caller cuts the throttle.
// Every step keeps the last two poses: read(handle, alpha) gives the pose
// between them (Lifecycle alpha: this.clock), so a car drawn at any frame
// rate glides. A handle knows its PhysicsVehicles (handle.system).
const GRAVITY = 9.81;
const LINEAR_CAST = 0.2; // Jolt's mLinearCastThreshold (default 0.75), see the constructor

// Soften only the dampers for the touchdown, retaining wheel rates and stops.
function setDamping(handle, seconds) {
  handle.settling = seconds;
  for (const { spring, suspension } of handle.springs)
    spring.mDamping = seconds ? handle.settle.damping : suspension.damping;
}

// Reuse the wheel's three-point Jolt curve. The plan is immutable, including
// when several handles share it. Changing grip never compounds a previous scale.
function friction(curve, grip, peak, end) {
  curve.Clear();
  curve.AddPoint(0, 0);
  curve.AddPoint(peak, 1.2 * grip);
  curve.AddPoint(end, grip);
}

function setGrip(settings, wheel, tyres) {
  const base = wheel.grip || 1, lateral = wheel.steer ? tyres?.front : tyres?.rear;
  settings.mMaxBrakeTorque = wheel.brake * (tyres?.brake ?? 1);
  friction(settings.mLongitudinalFriction, base * (tyres?.longitudinal ?? 1), .06, .2);
  friction(settings.mLateralFriction, base * (lateral ?? 1), 3, 20);
}

function setTyres(handle, tyres) {
  if (handle.tyres === tyres) return;
  handle.tyres = tyres;
  for (const { settings, plan } of handle.springs) setGrip(settings, plan, tyres);
}

function quatAngles(qx, qy, qz, qw, out) {
  // The nose (+z) and the right (+x) turned by q; yaw, then pitch, then roll (Three's "YXZ").
  const fx = 2 * (qx * qz + qw * qy), fy = 2 * (qy * qz - qw * qx), fz = 1 - 2 * (qx * qx + qy * qy);
  const ry = 2 * (qx * qy + qw * qz), uy = 1 - 2 * (qx * qx + qz * qz);
  out.yaw = Math.atan2(fx, fz);
  out.pitch = -Math.asin(Math.max(-1, Math.min(1, fy)));
  // The right's rise over the up's: past ±90° too (on its roof it reads ±π).
  out.roll = Math.atan2(ry, uy);
  out.nx = fx; out.ny = fy; out.nz = fz;
  return out;
}

// Pitch and roll that turn local up onto the surface normal while keeping
// the given heading (YXZ). An approach can ease into the same attitude.
export function surfaceTilt(out, yaw, up, share = 1) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  out.pitch = Math.atan2(up.x * s + up.z * c, up.y) * share;
  out.roll = Math.asin(Math.max(-1, Math.min(1, up.z * s - up.x * c))) * share;
}

// Keep the tuned mass distribution. The compound's natural centre depends on
// the individual panels, so locate the same origin before attaching the wheels.
function fitPanels(J, bcs, plan, zero, identity, offset) {
  const parts = new J.StaticCompoundShapeSettings();
  for (const points of plan.hulls) {
    const hull = convexHull(J, points, .01);
    if (!hull) throw new Error("Degenerate chassis hull");
    parts.AddShapeShape(zero, identity, hull, 0);
    hull.Release();
  }
  const result = parts.Create(), shape = result.Get(), p = shape.GetCenterOfMass();
  offset.Set(plan.com[0] - p.GetX(), plan.com[1] - p.GetY(), plan.com[2] - p.GetZ());
  bcs.mMassPropertiesOverride = bcs.GetMassProperties();
  bcs.mOverrideMassProperties = J.EOverrideMassProperties_MassAndInertiaProvided;
  bcs.SetShape(new J.OffsetCenterOfMassShape(shape, offset));
  J.destroy(result);
  J.destroy(parts);
}

export class PhysicsVehicles {
  constructor(J, sys) {
    this.J = J; this.sys = sys; this.bi = sys.GetBodyInterfaceNoLock();
    this.all = new Set();
    this.r = new J.RVec3(); this.q = new J.Quat(0, 0, 0, 1); this.v = new J.Vec3(); this.zero = new J.Vec3(0, 0, 0);
    this.angles = {};
    this.clock = null; // the Lifecycle stepping the world (its alpha), set by the caller
    // A car's box is half a metre thick; Jolt casts a body's step only past
    // 0.75 of that, so one at 20 m/s (0.35 m a step) went a step into a thin
    // wall before it was pushed out. Cast past a fifth of it (fast bodies only).
    const settings = sys.GetPhysicsSettings();
    settings.mLinearCastThreshold = LINEAR_CAST;
    sys.SetPhysicsSettings(settings);
  }

  // How far the frame is past the last step (0..1); 1 with no clock.
  get alpha() { return this.clock?.alpha ?? 1; }

  // The chassis body (dynamic, on `layer`) and its constraint; the wheels
  // feel for the ground on `wheelLayer`. Returns { handle, id } (id: Jolt BodyID).
  add(plan, layer, wheelLayer, at) {
    const J = this.J, { box } = plan, h = box.top - box.bottom;
    const half = new J.Vec3(box.w / 2, h / 2, box.d / 2), centre = new J.Vec3(0, box.bottom + h / 2, 0);
    const boxSettings = new J.BoxShapeSettings(half, Math.min(0.05, h / 4));
    const placed = new J.RotatedTranslatedShapeSettings(centre, this.q, boxSettings);
    const comAt = new J.Vec3(plan.com[0], plan.com[1] - (box.bottom + h / 2), plan.com[2]);
    const shapeSettings = new J.OffsetCenterOfMassShapeSettings(comAt, placed), shapeResult = shapeSettings.Create(), shape = shapeResult.Get();
    this.r.Set(at.x, at.y, at.z);
    const bcs = new J.BodyCreationSettings(shape, this.r, this.q, J.EMotionType_Dynamic, layer);
    bcs.mOverrideMassProperties = J.EOverrideMassProperties_CalculateInertia;
    bcs.mMassPropertiesOverride.mMass = plan.mass;
    if (plan.hulls) fitPanels(J, bcs, plan, this.zero, this.q, comAt);
    this.q.Set(0, Math.sin(at.yaw / 2), 0, Math.cos(at.yaw / 2));
    bcs.mRotation = this.q;
    bcs.mFriction = 0.5;
    bcs.mRestitution = 0;
    bcs.mMotionQuality = J.EMotionQuality_LinearCast;
    const body = this.bi.CreateBody(bcs);
    const id = new J.BodyID(body.GetID().GetIndexAndSequenceNumber());
    for (const o of [bcs, shapeResult, shapeSettings, half, centre, comAt]) J.destroy(o);
    this.q.Set(0, 0, 0, 1);

    const vs = new J.VehicleConstraintSettings();
    vs.mUp.Set(0, 1, 0);
    vs.mForward.Set(0, 0, 1);
    const rest = [];
    for (const w of plan.wheels) {
      const s = w.suspension, ws = new J.WheelSettingsWV();
      // Where the spring holds a quarter of the weight (no preload).
      const sag = GRAVITY / (2 * Math.PI * s.frequency) ** 2, length = Math.max(s.min, Math.min(s.max, s.max - sag));
      rest.push(length);
      ws.mPosition.Set(w.at[0], w.at[1] + length, w.at[2]);
      ws.mRadius = w.radius; ws.mWidth = w.width;
      ws.mSuspensionMinLength = s.min; ws.mSuspensionMaxLength = s.max; ws.mSuspensionPreloadLength = 0;
      ws.mSuspensionSpring.mFrequency = s.frequency; ws.mSuspensionSpring.mDamping = s.damping;
      ws.mMaxSteerAngle = w.steer || 0;
      ws.mMaxHandBrakeTorque = w.handBrake || 0;
      setGrip(ws, w);
      vs.mWheels.push_back(ws);
    }
    for (const a of plan.antiRoll) {
      const arb = new J.VehicleAntiRollBar();
      arb.mLeftWheel = a.left; arb.mRightWheel = a.right; arb.mStiffness = a.stiffness;
      vs.mAntiRollBars.push_back(arb);
      J.destroy(arb); // copied in
    }
    const cs = new J.WheeledVehicleControllerSettings();
    cs.mEngine.mMaxTorque = plan.engine.torque;
    cs.mEngine.mMinRPM = plan.engine.minRPM;
    cs.mEngine.mMaxRPM = plan.engine.maxRPM;
    if (plan.engine.inertia) cs.mEngine.mInertia = plan.engine.inertia;
    cs.mTransmission.mMode = J.ETransmissionMode_Manual;
    cs.mTransmission.mGearRatios.clear();
    for (const g of plan.gears) cs.mTransmission.mGearRatios.push_back(g);
    cs.mTransmission.mReverseGearRatios.clear();
    for (const g of plan.reverse) cs.mTransmission.mReverseGearRatios.push_back(g);
    if (plan.limitedSlip) cs.mDifferentialLimitedSlipRatio = plan.limitedSlip;
    cs.mDifferentials.clear();
    for (const d of plan.differentials) {
      const ds = new J.VehicleDifferentialSettings();
      ds.mLeftWheel = d.left; ds.mRightWheel = d.right; ds.mDifferentialRatio = d.ratio; ds.mEngineTorqueRatio = d.share;
      if (d.limitedSlip) ds.mLimitedSlipRatio = d.limitedSlip;
      cs.mDifferentials.push_back(ds);
      J.destroy(ds);
    }
    vs.mController = cs;
    const constraint = new J.VehicleConstraint(body, vs);
    J.destroy(vs); // the constraint copies it (its wheels keep their own references)
    constraint.AddRef(); // kept while out of the world (RemoveConstraint lets go of it)
    constraint.SetVehicleCollisionTester(new J.VehicleCollisionTesterCastCylinder(wheelLayer, 0.1));
    const listener = new J.VehicleConstraintStepListener(constraint);
    const controller = J.castObject(constraint.GetController(), J.WheeledVehicleController);
    const handle = {
      system: this, id, body, constraint, listener, controller, rest, wheels: plan.wheels.length, inWorld: false,
      prev: new Float64Array(7), cur: new Float64Array(7), vel: new Float64Array(3),
      fresh: true, tyres: null, turn: 0, yawRate: 0, settle: plan.settle, settling: 0,
      unloaded: plan.wheels.map((w, i) => rest[i] - w.suspension.max),
      springs: plan.wheels.map((w, i) => {
        const wheel = constraint.GetWheel(i), settings = J.castObject(wheel.GetSettings(), J.WheelSettingsWV);
        return { wheel, settings, plan: w, spring: settings.mSuspensionSpring, suspension: w.suspension };
      }),
    };
    this.#keep(handle);
    handle.prev.set(handle.cur);
    this.all.add(handle);
    return handle;
  }

  // In the world or out of it (a record switched off: held, carried, gone);
  // back in, it is put down where record (x, minY, z, angle) is.
  enable(handle, on, record = null) {
    if (handle.inWorld === on) return;
    handle.inWorld = on;
    if (on) {
      this.bi.AddBody(handle.id, this.J.EActivation_Activate);
      this.sys.AddConstraint(handle.constraint);
      this.sys.AddStepListener(handle.listener);
      if (record) {
        this.place(handle, record);
        if (record.impactSpeed) record.impactSpeed = 0;
      }
    } else {
      setTyres(handle, null);
      if (handle.settling) setDamping(handle, 0);
      this.sys.RemoveStepListener(handle.listener);
      this.sys.RemoveConstraint(handle.constraint);
      if (this.bi.IsAdded(handle.id)) this.bi.RemoveBody(handle.id);
    }
  }

  // Put down at { x, y, z, yaw, up, impactSpeed } (y: the ground under its
  // middle; up: the unit way its roof faces, the ground's, default straight up).
  place(handle, at) {
    setTyres(handle, null);
    handle.turn = handle.yawRate = 0;
    this.r.Set(at.x, at.y ?? at.minY, at.z);
    const yaw = at.yaw ?? at.angle, sy = Math.sin(yaw / 2), cy = Math.cos(yaw / 2), up = at.up;
    if (up) {
      surfaceTilt(this.angles, yaw, up);
      const sx = Math.sin(this.angles.pitch / 2), cx = Math.cos(this.angles.pitch / 2);
      const sz = Math.sin(this.angles.roll / 2), cz = Math.cos(this.angles.roll / 2);
      this.q.Set(cy * sx * cz + sy * cx * sz, sy * cx * cz - cy * sx * sz,
        cy * cx * sz - sy * sx * cz, cy * cx * cz + sy * sx * sz);
    } else this.q.Set(0, sy, 0, cy);
    // Only inward velocity is transferred. A sloping surface should not
    // give a resting body a sideways run or be mistaken for a road crash.
    const speed = at.impactSpeed ?? 0;
    this.v.Set(-speed * (up?.x ?? 0), -speed * (up?.y ?? 1), -speed * (up?.z ?? 0));
    if (handle.settle && (speed || handle.settling)) setDamping(handle, speed ? handle.settle.seconds : 0);
    handle.fresh = true;
    this.bi.SetPositionRotationAndVelocity(handle.id, this.r, this.q, this.v, this.zero);
    this.q.Set(0, 0, 0, 1);
    for (const { wheel } of handle.springs) wheel.SetAngularVelocity(0);
    if (handle.inWorld) this.bi.ActivateBody(handle.id);
    this.#keep(handle);
    handle.prev.set(handle.cur);
  }

  // The pedals and the wheel: forward -1..1 (the throttle; the gear says
  // which way), right -1..1 (+: toward the car's -x), brake and handBrake
  // 0..1; gear (-1 reverse, 0 neutral, 1.. forward) and clutch 0..1; turn
  // rad/s about up (+: toward +yaw), the body itself turned at that rate
  // every step whatever its tyres say, its way across the ground turned
  // with it (a body that turns as a creature, standing or under way; 0
  // leaves its turning to the tyres). An optional yawRate turns just the
  // chassis, preserving its linear momentum, pitch and roll. Tyres is a preset of
  // brake torque, longitudinal and front/rear lateral grip multipliers.
  // Omitting it restores the authored values on all wheels.
  drive(handle, { forward = 0, right = 0, brake = 0, handBrake = 0, gear = 0, clutch = 1, turn = 0, yawRate = 0, tyres = null, holdYaw = false }) {
    setTyres(handle, tyres);
    if (handle.settling && (forward || right || handBrake || turn)) setDamping(handle, 0);
    handle.controller.SetDriverInput(forward, right, brake, handBrake);
    handle.controller.GetTransmission().Set(gear, clutch);
    const stop = !turn && (handle.turn || holdYaw && !yawRate && handle.yawRate);
    if (stop && handle.inWorld) { handle.turn = handle.yawRate = 0; this.#turn(handle); }
    handle.turn = turn;
    handle.yawRate = yawRate;
    // Only the throttle or a turn wakes it: a parked one held on its brake sleeps.
    if (handle.inWorld && (forward || turn || yawRate) && !this.bi.IsActive(handle.id)) this.bi.ActivateBody(handle.id);
    if (turn || yawRate) this.#turn(handle);
  }

  #turn(h, step = 0) {
    const w = this.bi.GetAngularVelocity(h.id);
    this.v.Set(w.GetX(), h.turn || h.yawRate, w.GetZ());
    this.bi.SetAngularVelocity(h.id, this.v);
    if (!step || !h.turn) return;
    const u = this.bi.GetLinearVelocity(h.id), a = h.turn * step, c = Math.cos(a), s = Math.sin(a), x = u.GetX(), z = u.GetZ();
    this.v.Set(x * c + z * s, u.GetY(), z * c - x * s);
    this.bi.SetLinearVelocity(h.id, this.v);
  }

  // Turn it back upright: spun about the axis that takes its up to the
  // world's at `rate` rad/s (slowing over the last half radian, still once
  // within 0.1), given `lift` m/s up (once, as it starts: 0 after). Call each
  // frame until it returns under 0.1: the angle (rad) it is still off upright.
  upright(handle, rate, lift = 0) {
    const q = this.bi.GetRotation(handle.id), x = q.GetX(), y = q.GetY(), z = q.GetZ(), w = q.GetW();
    // Its up (0, 1, 0) turned by q.
    const ux = 2 * (x * y - w * z), uy = 1 - 2 * (x * x + z * z), uz = 2 * (y * z + w * x);
    const off = Math.acos(Math.max(-1, Math.min(1, uy)));
    // up × world up = (-uz, 0, ux); flat on its roof any horizontal axis does.
    let ax = -uz, az = ux;
    const l = Math.hypot(ax, az);
    if (l < 1e-4) { ax = 2 * (x * z + w * y); az = 1 - 2 * (x * x + y * y); } // about its nose
    const n = Math.hypot(ax, az) || 1, spin = off < 0.1 ? 0 : rate * Math.min(1, off / 0.5);
    this.v.Set(ax / n * spin, 0, az / n * spin);
    this.bi.SetAngularVelocity(handle.id, this.v);
    if (lift) {
      const u = this.bi.GetLinearVelocity(handle.id);
      this.v.Set(u.GetX(), Math.max(u.GetY(), lift), u.GetZ());
      this.bi.SetLinearVelocity(handle.id, this.v);
    }
    if (!this.bi.IsActive(handle.id)) this.bi.ActivateBody(handle.id);
    return off;
  }

  // An impulse (N·s) at a world point, or through the centre of mass.
  push(handle, impulse, at) {
    this.v.Set(impulse.x, impulse.y, impulse.z);
    if (!at) { this.bi.AddImpulse(handle.id, this.v); return; }
    this.r.Set(at.x, at.y, at.z);
    this.bi.AddImpulse(handle.id, this.v, this.r);
  }

  // Whether one is awake: the world must step.
  awake() {
    for (const h of this.all) if (h.inWorld && (h.settling || this.bi.IsActive(h.id))) return true;
    return false;
  }

  // After a world step: the step before becomes the last pose.
  stepped(step) {
    for (const h of this.all) {
      if (!h.inWorld) continue;
      h.prev.set(h.cur);
      this.#keep(h);
      h.fresh = false;
      if (h.settling > 0 && (h.settling -= step) <= 0) setDamping(h, 0);
      if (h.turn || h.yawRate) this.#turn(h, step); // held through the next step too
    }
  }

  #keep(h) {
    const p = this.bi.GetPosition(h.id), q = this.bi.GetRotation(h.id), v = this.bi.GetLinearVelocity(h.id);
    h.cur[0] = p.GetX(); h.cur[1] = p.GetY(); h.cur[2] = p.GetZ();
    h.cur[3] = q.GetX(); h.cur[4] = q.GetY(); h.cur[5] = q.GetZ(); h.cur[6] = q.GetW();
    h.vel[0] = v.GetX(); h.vel[1] = v.GetY(); h.vel[2] = v.GetZ();
  }

  // The pose alpha (0..1) of the way from the step before to the last one:
  // { x, y, z, yaw, pitch, roll, yawRate (rad/s), vx, vy, vz, speed (m/s along the nose) },
  // and lifts[i]: how far wheel i rides above its hub at rest (m).
  read(handle, alpha, out) {
    const a = handle.prev, b = handle.cur, t = Math.max(0, Math.min(1, alpha));
    out.x = a[0] + (b[0] - a[0]) * t; out.y = a[1] + (b[1] - a[1]) * t; out.z = a[2] + (b[2] - a[2]) * t;
    const dot = a[3] * b[3] + a[4] * b[4] + a[5] * b[5] + a[6] * b[6], s = dot < 0 ? -1 : 1;
    let qx = a[3] + (s * b[3] - a[3]) * t, qy = a[4] + (s * b[4] - a[4]) * t, qz = a[5] + (s * b[5] - a[5]) * t, qw = a[6] + (s * b[6] - a[6]) * t;
    const n = Math.hypot(qx, qy, qz, qw) || 1;
    qx /= n; qy /= n; qz /= n; qw /= n;
    const g = quatAngles(qx, qy, qz, qw, this.angles);
    out.yaw = g.yaw; out.pitch = g.pitch; out.roll = g.roll;
    out.vx = handle.vel[0]; out.vy = handle.vel[1]; out.vz = handle.vel[2];
    out.yawRate = this.bi.GetAngularVelocity(handle.id).GetY();
    out.speed = out.vx * g.nx + out.vy * g.ny + out.vz * g.nz;
    out.lifts ||= [];
    out.contacts = 0;
    // Casts were made at the start of this step. Remove the translation
    // along local up since the cast so tyres stay on the contact surface
    // even during rapid compression between two samples.
    const heave = (out.x - a[0]) * 2 * (qx * qy - qw * qz) + (out.y - a[1]) * (1 - 2 * (qx * qx + qz * qz))
      + (out.z - a[2]) * 2 * (qy * qz + qw * qx);
    for (let i = 0; i < handle.wheels; i++) {
      if (handle.fresh) {
        out.lifts[i] = handle.settling ? handle.unloaded[i] : 0;
        continue;
      }
      const { wheel, suspension } = handle.springs[i];
      const contact = wheel.HasContact();
      if (contact) out.contacts++;
      const length = wheel.GetSuspensionLength() + (contact ? heave : 0);
      out.lifts[i] = handle.rest[i] - Math.min(suspension.max, Math.max(suspension.min, length));
    }
    return out;
  }

  remove(handle) {
    this.enable(handle, false);
    this.all.delete(handle);
    this.J.destroy(handle.listener);
    handle.constraint.Release();
    this.bi.DestroyBody(handle.id);
    this.J.destroy(handle.id);
  }

  dispose() {
    for (const h of [...this.all]) this.remove(h);
    for (const o of [this.r, this.q, this.v, this.zero]) this.J.destroy(o);
  }
}
