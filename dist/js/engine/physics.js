import initJolt from "jolt-physics/wasm-compat";
import { EffectPool } from "./lib/effect-pool.js";
import { physicsLayers, queryMask, groundMask } from "./physics-layers.js";
import { PhysicsRays, TERRAIN } from "./physics-rays.js";
import { PhysicsShapes } from "./physics-shapes.js";
import { recordShape, recordBodyY, roofBody, terrainBody } from "./physics-static.js";
import { contactListener } from "./physics-contacts.js";
import { PhysicsRagdolls } from "./physics-ragdoll.js";
import { PhysicsVehicles } from "./physics-vehicle.js";

export { TERRAIN };

// REEDLINE engine: rigid-body physics for props and throwables, on Jolt.
// Characters are not bodies in it: they stay kinematic and only ask it
// (overlapUpright, physics-shapes.js).
// The static scene is rebuilt from the same WorldQuery data: collider boxes
// (cylinders for shape "round", world.hulls' kinds for hull), a terrain heightfield, roof triangle sheets
// (world.roofs, engine/contracts/space.js RoofRecord) and the records that
// move (world.moving: door leaves, vehicles) as kinematic bodies that follow
// their records each step. options.queries names the ray queries and which
// records block each ({ sight: r => ..., bullet: r => ... }); ray(kind, ...)
// and rayAll(kind, ...) answer them (physics-layers.js, physics-rays.js),
// overlapUpright(kind, ...) a body's overlaps (physics-shapes.js).
// options.ragdollBodies keeps room for ragdolls (world.ragdolls, physics-ragdoll.js).
// addVehicle(record, plan) makes a moving record a wheeled vehicle (physics-vehicle.js).
let J = null;
let ready = null;
export function loadPhysics() {
  ready ||= initJolt().then((jolt) => {
    J = jolt;
    return J;
  }, (error) => {
    ready = null; // the next call tries again
    throw error;
  });
  return ready;
}
// loadPhysics() for a raid's start: a raid without physics still runs (rays
// and walking use their own checks, no grenades), so a failure only warns.
export function loadRaidPhysics() {
  return loadPhysics().catch((error) => {
    console.warn("[REEDLINE PHYSICS]", error);
    return null;
  });
}
// Whether loadPhysics() has resolved: a PhysicsWorld can be made right away.
export function physicsLoaded() { return J !== null; }

const ZERO = Object.freeze({ x: 0, y: 0, z: 0 });

function copyVec3(v, out) {
  out.x = v.GetX(); out.y = v.GetY(); out.z = v.GetZ();
  return out;
}
function copyQuat(q, out) {
  out.x = q.GetX(); out.y = q.GetY(); out.z = q.GetZ(); out.w = q.GetW();
  return out;
}

function clearTouching(contacts, bodyIdNum) {
  for (const other of contacts.values()) other.touching.delete(bodyIdNum);
}

export class PhysicsWorld {
  // Call after loadPhysics() resolved.
  constructor(world, { gravity = -9.81, terrainStep = 1, queries = {}, ragdollBodies = 0 } = {}) {
    this.world = world;
    this.disposed = false;
    this.bodies = new Set();
    this.handles = new Map();
    this.contacts = new Map();
    this.pendingImpacts = [];
    this.accumulator = 0;
    this.liveBalls = 0;
    this.step = 1 / 60;

    // Reusable Jolt scratch math objects (never allocated per step).
    this.vec = new J.Vec3();
    this.vec2 = new J.Vec3();
    this.zeroVec = new J.Vec3(0, 0, 0);
    this.rvec = new J.RVec3();
    this.quat = new J.Quat(0, 0, 0, 1);

    this.queryNames = Object.keys(queries);
    this.queries = queries;
    this.layers = physicsLayers(J, this.queryNames);
    this.groundMask = groundMask(this.queryNames, queries);
    const roofs = world.roofs ?? [];
    const maxBodies = Math.max(1024, world.records.length + world.moving.length + roofs.length + 256) + ragdollBodies;
    const settings = new J.JoltSettings();
    settings.mMaxWorkerThreads = 0;
    settings.mMaxBodies = maxBodies;
    settings.mMaxBodyPairs = Math.max(4096, maxBodies * 4);
    settings.mMaxContactConstraints = Math.max(4096, maxBodies * 4);
    settings.mObjectLayerPairFilter = this.layers.pairs;
    settings.mBroadPhaseLayerInterface = this.layers.broad;
    settings.mObjectVsBroadPhaseLayerFilter = this.layers.objectVsBroad;
    this.jolt = new J.JoltInterface(settings);
    J.destroy(settings);
    this.sys = this.jolt.GetPhysicsSystem();
    this.bi = this.sys.GetBodyInterfaceNoLock();
    this.vec.Set(0, gravity, 0);
    this.sys.SetGravity(this.vec);
    // Set with the first ball: a world without balls (ragdolls only) makes no JS call per contact.
    this.listener = contactListener(J, this);
    this.listening = false;
    this.ragdolls = new PhysicsRagdolls(J, this.sys, this.layers.ragdoll);
    this.vehicles = new PhysicsVehicles(J, this.sys);
    this.rays = new PhysicsRays(J, this.sys, this.layers.filters);
    this.shapes = new PhysicsShapes(J, this.sys, this.layers.filters, this.rays.owners, { queries, world, stale: () => this.#ballLive() });

    const batchAdd = new J.ArrayBodyID();
    this.boxes = world.records.map((r) => {
      const box = this._createBox(r, J.EMotionType_Static, false);
      const on = !r.disabled;
      if (on) batchAdd.push_back(box.rawId);
      return { r, on, id: box.id };
    });
    this.terrainId = this._addTerrain(world.map, terrainStep, batchAdd);
    this.roofIds = roofs.map(roof => this._addRoof(roof, batchAdd)).filter(Boolean);
    this.moving = [];
    for (const r of world.moving) this.#addMoving(r, batchAdd);
    if (!batchAdd.empty()) {
      const addState = this.bi.AddBodiesPrepare(batchAdd.data(), batchAdd.size());
      this.bi.AddBodiesFinalize(batchAdd.data(), batchAdd.size(), addState, J.EActivation_DontActivate);
    }
    J.destroy(batchAdd);

    this.syncMoving(true);
    this.sys.OptimizeBroadPhase();
    // The first step warms internal structures; run it while the raid loads.
    this.jolt.Step(this.step, 1);
  }

  _createBox(r, motionType, isMoving) {
    const h = Math.max(0.02, r.maxY - r.minY);
    const hx = Math.max(1e-3, r.w / 2);
    const hy = h / 2;
    const hz = Math.max(1e-3, r.d / 2);
    const layer = this.layers.layerOf(queryMask(this.queryNames, this.queries, r), isMoving);
    const hulls = isMoving ? null : this.world.hulls, shape = recordShape(J, r, hx, hy, hz, hulls, isMoving);
    this.rvec.Set(r.x, recordBodyY(r, hy, hulls), r.z);
    this.quat.Set(0, Math.sin(r.angle / 2), 0, Math.cos(r.angle / 2));
    const bcs = new J.BodyCreationSettings(shape, this.rvec, this.quat, motionType, layer);
    bcs.mFriction = 0.7;
    bcs.mRestitution = 0;
    const body = this.bi.CreateBody(bcs);
    J.destroy(bcs);
    shape.Release();
    const rawId = body.GetID();
    this.rays.own(rawId.GetIndexAndSequenceNumber(), r);
    return { id: new J.BodyID(rawId.GetIndexAndSequenceNumber()), rawId, h, layer };
  }

  _addRoof(roof, batchAdd) {
    const id = roofBody(J, this.bi, roof, this.layers.layerOf(this.groundMask, false), batchAdd);
    if (id) this.rays.own(id.GetIndexAndSequenceNumber(), { kind: "roof", owner: roof.owner });
    return id;
  }

  _addTerrain(map, step, batchAdd) {
    const id = terrainBody(J, this.bi, map, step, this.layers.layerOf(this.groundMask, false), batchAdd);
    this.rays.own(id.GetIndexAndSequenceNumber(), TERRAIN);
    return id;
  }

  // A moving record (kinematic body); added to the world now, or with batchAdd.
  #addMoving(r, batchAdd) {
    const box = this._createBox(r, J.EMotionType_Kinematic, true);
    const on = !r.disabled;
    if (on && batchAdd) batchAdd.push_back(box.rawId);
    else if (on) this.bi.AddBody(box.id, J.EActivation_DontActivate);
    const entry = { r, on, id: box.id };
    this.boxes.push(entry);
    this.moving.push({ r, id: box.id, h: box.h, box: entry, layer: box.layer, x: NaN, y: NaN, z: NaN, angle: NaN, moving: false });
  }

  // world.moving is the caller's live list (WorldQuery.dynamic): a record
  // pushed into it or spliced out at run time (a prop that stays a while)
  // joins or leaves the world here, keeping the list's order.
  #syncMovingSet() {
    const list = this.world.moving, moving = this.moving;
    let same = list.length === moving.length;
    for (let i = 0; same && i < list.length; i++) same = moving[i].r === list[i];
    if (same) return;
    const keep = new Set(list), by = new Map();
    for (const m of moving) {
      if (keep.has(m.r)) { by.set(m.r, m); continue; }
      this.boxes.splice(this.boxes.indexOf(m.box), 1);
      this.rays.disown(m.id.GetIndexAndSequenceNumber());
      if (m.box.vehicle) { this.vehicles.remove(m.box.vehicle); continue; }
      this.#drop(m.id);
    }
    moving.length = 0;
    for (const r of list) {
      if (by.has(r)) moving.push(by.get(r));
      else this.#addMoving(r, null);
    }
  }

  syncMoving(snap = false, step = this.step) {
    this.#syncMovingSet();
    this.syncEnabled();
    this.#moveRecords(snap, step);
  }

  // Records switched on or off (record.disabled) join or leave the world.
  syncEnabled() {
    for (const box of this.boxes) this.#enable(box);
  }

  #enable(box) {
    const want = !box.r.disabled;
    if (box.on === want) return;
    box.on = want;
    if (box.vehicle) this.vehicles.enable(box.vehicle, want, box.r);
    else if (want) {
      if (!this.bi.IsAdded(box.id)) this.bi.AddBody(box.id, J.EActivation_DontActivate);
    } else if (this.bi.IsAdded(box.id)) {
      this.bi.RemoveBody(box.id);
    }
  }

  // Before ray queries between steps: the moving records (doors, vehicles) as
  // they are now, switched on/off, placed, and in the query layers their
  // fields now give (a boarded vehicle stops blocking sight). While a ball
  // flies the next step moves them instead (kinematic, so balls are pushed).
  settle() {
    this.#syncMovingSet();
    if ((this.settlePending = this.#ballLive())) return; // done when the last ball leaves
    for (const moving of this.moving) this.#enable(moving.box);
    this.#moveRecords(true, this.step);
  }

  #ballLive() {
    return this.liveBalls > 0;
  }

  #moveRecords(snap, step) {
    for (const moving of this.moving) {
      const { r, id, h } = moving;
      const layer = this.layers.layerOf(queryMask(this.queryNames, this.queries, r), true, Boolean(r.trigger));
      if (layer !== moving.layer) {
        moving.layer = layer;
        this.bi.SetObjectLayer(id, layer);
      }
      if (moving.box.vehicle) continue; // it moves itself
      if (r.deployCall && moving.deployedAt === r.deployedAt) continue;
      moving.deployedAt = r.deployedAt;
      if (!r.deployCall && moving.x === r.x && moving.z === r.z && moving.y === r.minY && moving.angle === r.angle) {
        if (moving.moving) {
          this.bi.SetLinearAndAngularVelocity(id, this.zeroVec, this.zeroVec);
          moving.moving = false;
        }
        continue;
      }
      moving.x = r.x; moving.z = r.z; moving.y = r.minY; moving.angle = r.angle;
      this.rvec.Set(r.x, r.minY + h / 2, r.z);
      this.quat.Set(0, Math.sin(r.angle / 2), 0, Math.cos(r.angle / 2));
      if (snap || r.deployCall) {
        this.bi.SetPositionAndRotation(id, this.rvec, this.quat, J.EActivation_Activate);
        if (moving.moving) {
          this.bi.SetLinearAndAngularVelocity(id, this.zeroVec, this.zeroVec);
          moving.moving = false;
        }
      } else {
        this.bi.MoveKinematic(id, this.rvec, this.quat, step);
        moving.moving = true;
      }
    }
  }

  // A dynamic ball (grenade, can, debris); spin: its starting angular velocity (rad/s).
  addBall({ position, velocity, spin = null, radius = 0.05, restitution = 0.35, friction = 0.6, density = 1000,
    angularDamping = 1.5, linearDamping = 0.05, gravityFactor = 1 }) {
    if (!this.listening) { this.listening = true; this.sys.SetContactListener(this.listener); }
    const ss = new J.SphereShapeSettings(radius);
    ss.mDensity = density;
    const shapeResult = ss.Create(), shape = shapeResult.Get();
    this.rvec.Set(position.x, position.y, position.z);
    this.quat.Set(0, 0, 0, 1);
    const bcs = new J.BodyCreationSettings(shape, this.rvec, this.quat, J.EMotionType_Dynamic, this.layers.ball);
    bcs.mMotionQuality = J.EMotionQuality_LinearCast;
    bcs.mEnhancedInternalEdgeRemoval = true;
    bcs.mAllowSleeping = false;
    bcs.mRestitution = restitution;
    bcs.mFriction = friction;
    bcs.mGravityFactor = gravityFactor;
    bcs.mLinearDamping = linearDamping;
    bcs.mAngularDamping = angularDamping;
    bcs.mLinearVelocity.Set(velocity.x, velocity.y, velocity.z);
    if (spin) bcs.mAngularVelocity.Set(spin.x, spin.y, spin.z);
    const body = this.bi.CreateBody(bcs);
    for (const o of [bcs, shapeResult, ss]) J.destroy(o);
    const idNum = body.GetID().GetIndexAndSequenceNumber();
    const id = new J.BodyID(idNum);
    this.bi.AddBody(id, J.EActivation_Activate);

    const handle = Object.freeze({});
    const record = {
      handle, id, idNum, impacts: 0, listener: null, pool: null,
      enabled: true, supported: false, supportNormal: { ...ZERO }, touching: new Map(),
    };
    this.handles.set(handle, record);
    this.contacts.set(idNum, record);
    this.bodies.add(record);
    this.liveBalls++;
    return handle;
  }
  #record(handle) {
    const record = this.handles.get(handle);
    if (!record?.enabled) throw new Error("unknown physics handle");
    return record;
  }

  // Reserve one homogeneous family of balls while building the world.
  reserveBalls(count, options) {
    return new EffectPool((_, index) => {
      const poolOptions = { ...options, position: { x: index, y: -100, z: 0 }, velocity: ZERO };
      const handle = this.addBall(poolOptions);
      const record = this.#record(handle);
      if (this.bi.IsAdded(record.id)) this.bi.RemoveBody(record.id);
      record.enabled = false;
      this.liveBalls--;
      return record;
    }, count, { fixed: true });
  }

  takeBall(pool, position, velocity, spin) {
    const record = pool.take();
    if (!record) return null;
    const { id } = record;
    record.pool = pool;
    record.impacts = 0;
    record.supported = false;
    record.touching.clear();
    record.enabled = true;
    this.liveBalls++;
    this.rvec.Set(position.x, position.y, position.z);
    this.quat.Set(0, 0, 0, 1);
    this.vec.Set(velocity.x, velocity.y, velocity.z);
    const s = spin ?? ZERO;
    this.vec2.Set(s.x, s.y, s.z);
    this.bi.SetPositionRotationAndVelocity(id, this.rvec, this.quat, this.vec, this.vec2);
    if (!this.bi.IsAdded(id)) this.bi.AddBody(id, J.EActivation_Activate);
    return record.handle;
  }

  position(handle, out = {}) { return copyVec3(this.bi.GetPosition(this.#record(handle).id), out); }
  rotation(handle, out = {}) { return copyQuat(this.bi.GetRotation(this.#record(handle).id), out); }
  velocity(handle, out = {}) { return copyVec3(this.bi.GetLinearVelocity(this.#record(handle).id), out); }
  angularVelocity(handle, out = {}) { return copyVec3(this.bi.GetAngularVelocity(this.#record(handle).id), out); }

  setVelocity(handle, v) {
    const { id } = this.#record(handle);
    this.vec.Set(v.x, v.y, v.z);
    this.bi.SetLinearVelocity(id, this.vec);
    this.bi.ActivateBody(id);
  }

  setAngularVelocity(handle, w) {
    const { id } = this.#record(handle);
    this.vec.Set(w.x, w.y, w.z);
    this.bi.SetAngularVelocity(id, this.vec);
    this.bi.ActivateBody(id);
  }

  // Ray queries named in options.queries (physics-rays.js): nearest { t, record } or null / all hits.
  ray(kind, from, to, out, maxT) { return this.rays.ray(kind, from, to, out, maxT); }
  rayAll(kind, from, to, hits, maxT) { return this.rays.rayAll(kind, from, to, hits, maxT); }
  // Records an upright cylinder overlaps, with the sideways way out (physics-shapes.js).
  overlapUpright(kind, x, z, radius, minY, maxY, hits) { return this.shapes.overlapUpright(kind, x, z, radius, minY, maxY, hits); }

  impacts(handle) { return this.#record(handle).impacts; }
  onImpact(handle, fn, surface = null) { const r = this.#record(handle); r.listener = fn; r.surface = surface; }
  supportedOnSurface(handle, normalOut) {
    const r = this.#record(handle);
    if (normalOut && r.supported) Object.assign(normalOut, r.supportNormal);
    return r.supported;
  }

  remove(handle) {
    const record = this.handles.get(handle);
    if (!record?.enabled) return;
    if (--this.liveBalls === 0 && this.settlePending) this.settle();
    record.listener = record.surface = null;
    record.supported = false;
    record.touching.clear();
    clearTouching(this.contacts, record.idNum);
    if (record.pool) {
      record.enabled = false;
      if (this.bi.IsAdded(record.id)) this.bi.RemoveBody(record.id);
      record.pool.release(record);
      return;
    }
    this.handles.delete(handle);
    this.bodies.delete(record);
    this.contacts.delete(record.idNum);
    this.#drop(record.id);
  }

  // A collider added to the world after the build (WorldQuery.addCollider at run time).
  addRecord(r) {
    const box = this._createBox(r, J.EMotionType_Static, false);
    const on = !r.disabled;
    if (on) this.bi.AddBody(box.id, J.EActivation_DontActivate);
    this.boxes.push({ r, on, id: box.id });
  }

  // The moving record r becomes a wheeled vehicle (physics-vehicle.js plan,
  // posed at r's x/minY/z/angle): its body is the plan's, rays still answer r.
  // Returns the handle for this.vehicles (drive, read, place, push).
  addVehicle(r, plan) {
    this.#syncMovingSet();
    const m = this.moving.find(entry => entry.r === r);
    if (!m || m.box.vehicle) return m?.box.vehicle ?? null;
    this.rays.disown(m.id.GetIndexAndSequenceNumber());
    this.#drop(m.id);
    const handle = this.vehicles.add(plan, m.layer, this.layers.layerOf(this.layers.full, true), { x: r.x, y: r.minY, z: r.z, yaw: r.angle });
    m.id = m.box.id = handle.id;
    m.box.vehicle = handle;
    this.rays.own(handle.id.GetIndexAndSequenceNumber(), r);
    if (m.box.on) this.vehicles.enable(handle, true);
    return handle;
  }

  #drop(id) {
    if (this.bi.IsAdded(id)) this.bi.RemoveBody(id);
    this.bi.DestroyBody(id);
    J.destroy(id);
  }

  // The raid's fixed step: a full step while a ball or a vehicle is awake; otherwise
  // the moving records are only put where they are (no solver step), which is
  // all the ray queries need.
  advance(step = this.step) {
    if (this.#ballLive() || this.vehicles.awake()) return this.simulate(step);
    this.syncMoving(true, step);
  }

  // One fixed step (call from a Lifecycle fixedUpdate).
  simulate(step = this.step) {
    this.syncMoving(false, step);
    this.settlePending = false;
    for (const record of this.contacts.values()) record.supported = false;
    this.pendingImpacts.length = 0;
    this.jolt.Step(step, 1);
    this.vehicles.stepped(step);
    for (let i = 0; i < this.pendingImpacts.length; i++) this.impact(this.pendingImpacts[i]);
    this.pendingImpacts.length = 0;
  }

  impact(bodyIdNum) {
    const record = this.contacts.get(bodyIdNum);
    if (!record?.enabled) return;
    record.impacts++;
    record.listener?.(record.handle);
  }

  // Standalone use without a Lifecycle: fixed 60 Hz steps; returns how many ran.
  update(dt) {
    this.accumulator = Math.min(this.accumulator + dt, this.step * 5);
    let steps = 0;
    while (this.accumulator >= this.step) {
      this.simulate();
      this.accumulator -= this.step;
      steps++;
    }
    return steps;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.vehicles.dispose();
    for (const box of this.boxes) if (!box.vehicle) this.#drop(box.id);
    if (this.terrainId) this.#drop(this.terrainId);
    this.terrainId = null;
    for (const id of this.roofIds) this.#drop(id);
    this.roofIds.length = 0;
    for (const record of this.bodies) {
      record.listener = null;
      record.touching.clear();
      this.#drop(record.id);
    }
    this.ragdolls.dispose();
    for (const o of [this.vec, this.vec2, this.zeroVec, this.rvec, this.quat]) J.destroy(o);
    this.rays.dispose();
    this.shapes.dispose();
    J.destroy(this.jolt);
    J.destroy(this.listener);
    this.layers.dispose();
    this.boxes.length = 0;
    this.moving.length = 0;
    this.handles.clear();
    this.bodies.clear();
    this.contacts.clear();
    this.pendingImpacts.length = 0;
  }
}
