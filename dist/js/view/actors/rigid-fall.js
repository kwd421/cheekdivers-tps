import * as THREE from "three";
import { ragdollStage, ragdollLooks } from "./ragdolls.js";

// A rigid model's fall (the air drone, content/anim/drone-fall.js): its own
// body as one Jolt body in the view's ragdoll world (ragdolls.js), no limbs.
// Downed, the model leaves where it flew with the velocity it flew at
// (tracked from its root), a share of the felling hit's push by kind, and a
// tumble as its lift goes (nose down across its flight, a little roll); the
// body's frame then places the model each frame, at rest it is held. Only a
// model the player sees, and only while its pool has one; otherwise the
// fall clip plays as before (the actor animator keeps the held cue).
// Per look (key: its model url): the plan, registered for the raid's pools.
export function rigidFallKind(key, spec) {
  let kind = ragdollLooks.get(key);
  if (!kind) ragdollLooks.set(key, kind = { count: 1, pool: spec.pool, plan: {
    parts: [{ parent: -1, at: [0, 0, 0], q: [0, 0, 0, 1], shape: spec.shape, density: spec.density }],
    friction: spec.friction, restitution: spec.restitution,
    linearDamping: spec.linearDamping, angularDamping: spec.angularDamping } });
  return kind;
}

const ONE = new THREE.Vector3(1, 1, 1);
export function createRigidFall({ key, spec, model, root }) {
  const entry = { body: null, handle: null, current: new Float64Array(7), previous: new Float64Array(7),
    velocity: new Float64Array(3), spin: new Float64Array(3), root, hold: Infinity, age: 0, n: 7,
    settleSeconds: spec.settleSeconds };
  // The root's last place and time (x, y, z, t), and the velocity between the last two.
  const shown = new Float64Array(7), walk = new Float64Array(7);
  const matrix = new THREE.Matrix4(), inverse = new THREE.Matrix4(), p = new THREE.Vector3(),
    q = new THREE.Quaternion(), scale = new THREE.Vector3(), side = new THREE.Vector3();
  let state = "off";
  // The model where the body's frame (world) is.
  function place(frame) {
    p.set(frame[0], frame[1], frame[2]);
    q.set(frame[3], frame[4], frame[5], frame[6]);
    matrix.compose(p, q, ONE);
    root.updateWorldMatrix(true, false);
    matrix.premultiply(inverse.copy(root.matrixWorld).invert());
    matrix.decompose(model.position, model.quaternion, scale);
  }
  const body = {
    get active() { return state !== "off"; },
    // The root's place now: the flight the fall carries on. A jump (the
    // rules setting a downed body on the floor) is not a speed.
    track(x, y, z, t) {
      const dt = t - walk[3];
      if (dt > 0.004 && dt < 0.5) {
        const vy = (y - walk[1]) / dt;
        if (Math.abs(vy) < 30) { walk[4] = (x - walk[0]) / dt; walk[5] = vy; walk[6] = (z - walk[2]) / dt; }
      } else if (dt >= 0.5) walk[4] = walk[5] = walk[6] = 0;
      walk[0] = x; walk[1] = y; walk[2] = z; walk[3] = t;
    },
    // Down from where it was drawn flying: its root's last tracked place
    // (the rules set a downed root on the floor, the view may have it there
    // already) with the model's rest offset (rest: the model's rest position);
    // values.push the felling hit. False: no body free.
    start(values, rest) {
      const stage = ragdollStage.current;
      if (state !== "off" || !stage || !root.visible) return false;
      model.position.copy(rest);
      model.updateWorldMatrix(true, false);
      model.matrixWorld.decompose(p, q, scale);
      if (walk[3] > 0) {
        side.setFromMatrixPosition(root.matrixWorld);
        p.x += walk[0] - side.x; p.y += walk[1] - side.y; p.z += walk[2] - side.z;
      } else p.y += values?.dropHeight ?? 0;
      const c = entry.current;
      c[0] = p.x; c[1] = p.y; c[2] = p.z; c[3] = q.x; c[4] = q.y; c[5] = q.z; c[6] = q.w;
      const speed = Math.hypot(walk[4], walk[5], walk[6]), k = spec.carry * Math.min(1, spec.carryMax / (speed || 1));
      const push = values?.push, share = (push && spec.push[push.kind]) || 0, v = entry.velocity;
      v[0] = walk[4] * k + (push ? push.x * share : 0);
      v[1] = walk[5] * k + (push ? push.y * share : 0);
      v[2] = walk[6] * k + (push ? push.z * share : 0);
      // Tumble: nose down about the axis across its flight (up x way), roll about the way.
      const h = Math.hypot(v[0], v[2]), w = entry.spin;
      if (h > 0.5) {
        const dx = v[0] / h, dz = v[2] / h;
        w[0] = dz * spec.pitch + dx * spec.roll; w[1] = 0; w[2] = -dx * spec.pitch + dz * spec.roll;
      } else {
        side.set(1, 0, 0).applyQuaternion(q);
        w[0] = side.x * spec.pitch; w[1] = side.y * spec.pitch; w[2] = side.z * spec.pitch;
      }
      entry.hold = Infinity;
      if (!stage.start(entry, key)) return false;
      state = "live";
      return true;
    },
    redraw() { if (state === "live" && ragdollStage.current) place(ragdollStage.current.frames(entry, shown)); },
    // At rest (its last frame in entry.current): held as it lies.
    rest() { state = "rest"; place(entry.current); },
    rise() { state = "off"; },
    reset() {
      if (state === "live") ragdollStage.current?.stop(entry);
      state = "off";
      walk.fill(0);
    },
  };
  entry.body = body;
  return body;
}
