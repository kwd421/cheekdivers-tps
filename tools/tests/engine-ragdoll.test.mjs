// Ragdolls (engine/physics-ragdoll.js on the chibi rig, engine/anim/ragdoll-rig.js
// with content/anim/chibi-ragdoll.js) on the real skins: a body dropped from
// its stance lies on the ground (no part under it, none flung away, the
// pelvis low), a wall stops a thrown one, the knees bend only back and the
// elbows only forward, and the pose put back from the bodies is the pose
// they were captured from. Node cannot load GLBs: bones from the GLB's JSON.
import assert from "node:assert/strict";
import fs from "node:fs";
import * as THREE from "three";
import { loadPhysics, PhysicsWorld } from "../../dist/js/engine/physics.js";
import { rigFromBones } from "../../dist/js/engine/anim/rig.js";
import { PoseBuffer } from "../../dist/js/engine/anim/pose-buffer.js";
import { createRigOps } from "../../dist/js/engine/anim/rig-ops.js";
import { createRagdollRig } from "../../dist/js/engine/anim/ragdoll-rig.js";
import { CHIBI_RAGDOLL } from "../../dist/js/content/anim/chibi-ragdoll.js";
import { ARMS, SIDES } from "../../dist/js/content/anim/chibi-humanoid.js";
import { chibiRagdollKind, createChibiRagdoll } from "../../dist/js/view/actors/chibi-ragdoll.js";
import { ragdollLooks, Ragdolls } from "../../dist/js/view/actors/ragdolls.js";

const ROOT = new URL("../../", import.meta.url);
function skin(file) {
  const buffer = fs.readFileSync(new URL(`dist/assets/${file}`, ROOT));
  const json = JSON.parse(buffer.subarray(20, 20 + buffer.readUInt32LE(12)).toString());
  const joints = new Set(json.skins[0].joints);
  const nodes = json.nodes.map((n, i) => {
    const o = joints.has(i) ? new THREE.Bone() : new THREE.Object3D();
    o.name = n.name || "";
    if (n.translation) o.position.fromArray(n.translation);
    if (n.rotation) o.quaternion.fromArray(n.rotation);
    if (n.scale) o.scale.fromArray(n.scale);
    return o;
  });
  json.nodes.forEach((n, i) => (n.children || []).forEach((c) => nodes[i].add(nodes[c])));
  const top = new THREE.Group();
  for (const i of json.scenes[0].nodes) top.add(nodes[i]);
  const mesh = json.meshes[0].primitives[0], height = json.accessors[mesh.attributes.POSITION].max[1];
  return { rig: rigFromBones(json.skins[0].joints.map((j) => nodes[j]), top, { sides: SIDES }), height };
}

await loadPhysics();
const wall = { x: 3, z: 0, w: 0.4, d: 8, angle: 0, minY: 0, maxY: 3 };
for (const file of ["common-body.glb", "elves/taida-field-r41.glb", "elves/taida-r41.glb",
  "elves/layze-r41.glb", "elves/allet-r41.glb"]) {
  const { rig, height } = skin(file), ops = createRigOps(rig);
  const doll = createRagdollRig(rig, ops, CHIBI_RAGDOLL.spec, { top: height });
  const physics = new PhysicsWorld({ map: { width: 20, depth: 20, height: () => 0 }, records: [wall], moving: [] },
    { ragdollBodies: doll.count * 2 });
  const pool = physics.ragdolls.reserve(doll.plan, 2);
  const n = doll.count, frames = new Float64Array(n * 7), velocity = new Float64Array(n * 3);
  // The model stands at (0, 0, 0); the world matrix moves it to x, turned yaw.
  const place = (x, yaw) => new THREE.Matrix4().compose(new THREE.Vector3(x, 0, 0),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1)).elements;

  // Captured and put back: the same pose.
  const posed = new PoseBuffer(rig.count).copy(rig.rest), back = new PoseBuffer(rig.count).copy(rig.rest);
  const world = place(1, 0.7), inverse = new THREE.Matrix4().fromArray(world).invert().elements;
  posed.q.set([0.3, 0, 0, Math.sqrt(1 - 0.09)], rig.index("Spine") * 4);
  doll.capture(posed, world, frames);
  doll.apply(back, frames, inverse);
  for (let i = 0; i < rig.count; i++) {
    const dot = [0, 1, 2, 3].reduce((s, k) => s + back.q[i * 4 + k] * posed.q[i * 4 + k], 0);
    assert.ok(Math.abs(dot) > 1 - 1e-6, `${file}: ${rig.names[i]} turned back`);
    assert.ok(Math.hypot(...[0, 1, 2].map((k) => back.p[i * 3 + k] - posed.p[i * 3 + k])) < 1e-6, `${file}: ${rig.names[i]} placed back`);
  }

  // Dropped standing, falling forward at 2 m/s: lies on the ground.
  doll.capture(rig.rest, place(-4, 0), frames);
  for (let k = 0; k < n; k++) velocity[k * 3 + 2] = 2;
  const a = physics.ragdolls.take(pool, frames, velocity);
  // Thrown into the wall at 9 m/s: the wall stops every part.
  doll.capture(rig.rest, place(1.5, Math.PI / 2), frames);
  velocity.fill(0);
  for (let k = 0; k < n; k++) velocity[k * 3] = 9;
  const b = physics.ragdolls.take(pool, frames, velocity);
  assert.equal(physics.ragdolls.take(pool, frames, velocity), null, "a pool of two gives two");
  let steps = 0, maxX = -Infinity;
  const out = new Float64Array(n * 7);
  for (; steps < 600 && (physics.ragdolls.awake(a) || physics.ragdolls.awake(b)); steps++) {
    physics.simulate();
    physics.ragdolls.read(b, out);
    for (let k = 0; k < n; k++) maxX = Math.max(maxX, out[k * 7]);
  }
  physics.ragdolls.read(a, out);
  const ys = Array.from({ length: n }, (_, k) => out[k * 7 + 1]), xs = Array.from({ length: n }, (_, k) => out[k * 7]);
  assert.ok(Math.min(...ys) > -0.02, `${file}: no part under the ground ${Math.min(...ys)}`);
  assert.ok(ys[0] < 0.25, `${file}: the pelvis lies low ${ys[0]}`);
  assert.ok(Math.max(...xs) - Math.min(...xs) < 1.2, `${file}: the parts stay together`);
  assert.ok(maxX < wall.x - wall.w / 2 + 0.02, `${file}: the wall stops a thrown body ${maxX}`);
  assert.ok(steps < 600, `${file}: the bodies come to rest (${steps} steps)`);
  // The joints as built: knee and elbow hinge limits, in the plan.
  const calf = doll.plan.parts[doll.part("Calf_L")].joint.hinge, forearm = doll.plan.parts[doll.part("Forearm_L")].joint.hinge;
  assert.ok(calf.min < -2 && calf.max < 0.1, "knees bend back");
  assert.ok(forearm.max > 2 && forearm.min > -0.1, "elbows bend forward");
  physics.ragdolls.release(a);
  physics.ragdolls.release(b);
  assert.equal(physics.ragdolls.live, 0);
  console.log("engine-ragdoll ok", file, { steps, pelvis: +ys[0].toFixed(3), lowest: +Math.min(...ys).toFixed(3), wallMaxX: +maxX.toFixed(2) });
  physics.dispose();
  checkAirborneArms(file, rig, ops, height);
}

// Compare the final skin with the same physics frames, including while
// the body tumbles and the two hands switch places several times.
function checkAirborneArms(file, rig, ops, height) {
  const look = {}, kind = chibiRagdollKind(look, rig, ops, height, true);
  const root = new THREE.Group(), wrapper = new THREE.Group();
  root.add(wrapper);
  const floor = () => 2;
  root.position.y = floor();
  const stage = new Ragdolls({ records: [], dynamic: [], surfaceHeightAt: floor }, { width: 80, depth: 80, height: floor });
  stage.prepare();
  const mesh = new THREE.SkinnedMesh(), home = new THREE.Vector3().fromArray(ops.modelPosition(rig.rest, rig.index("Hips"), [], 0));
  mesh.scale.setScalar(.8);
  mesh.rotation.y = 1.1;
  wrapper.add(mesh);
  root.updateMatrixWorld(true);
  const origin = home.applyMatrix4(mesh.matrix.clone().invert());
  const sphere = mesh.boundingSphere = new THREE.Sphere(origin.clone(), 1.5);
  const body = createChibiRagdoll({ look, kind, rig, ops, root, wrapper });
  const pose = new PoseBuffer(rig.count), raw = new PoseBuffer(rig.count), frames = new Float64Array(kind.count * 7);
  const inverse = new THREE.Matrix4().makeTranslation(0, -floor(), 0).elements;
  const bone = name => new THREE.Vector3().fromArray(ops.modelPosition(pose, rig.index(name), [], 0));
  const wrist = side => bone("Hand_" + side).sub(bone("UpperArm_" + side));
  function step(entry) {
    stage.fixedUpdate(1 / 60);
    stage.update(1 / 60, { alpha: 0.75, fixedStep: 1 / 60 });
    assert.ok(body.drive(pose));
    kind.apply(raw.copy(rig.rest), stage.frames(entry, frames), inverse);
    assert.deepEqual(pose.p, raw.p);
  }
  for (const [reason, x, y, seconds, waves] of [
    ["blast", 6, 3.6, 1.1, true], ["ram", 10, 3, undefined, true],
    ["shot", 6, 3.6, undefined, false], ["melee", 6, 3.6, undefined, false], ["ram", 0, 0.02, undefined, false],
  ]) {
    assert.ok(body.start(rig.rest, { push: { kind: reason, where: "all", x, y, z: 0, tip: 0.5 } }, seconds));
    const entry = stage.live[0], turns = [], moved = new Set();
    for (let frame = 0; frame < 60; frame++) {
      step(entry);
      if (!waves || frame >= 54) assert.deepEqual(pose.q, raw.q, file + " " + reason + " stays physical on the ground");
      for (let i = 0; i < pose.q.length; i++) {
        if (Math.abs(pose.q[i] - raw.q[i]) > 0.02) moved.add(rig.names[Math.floor(i / 4)]);
      }
      if (!waves || frame >= 32) continue;
      const chest = new THREE.Quaternion().fromArray(ops.modelRotation(pose, rig.index("Chest"), [], 0));
      const difference = wrist("L").sub(wrist("R")).applyQuaternion(chest.invert()).y;
      if (Math.abs(difference) > 0.14 && Math.sign(difference) !== turns.at(-1)) turns.push(Math.sign(difference));
    }
    assert.deepEqual(moved, new Set(waves ? ARMS : []), file + " " + reason + " moves only the arms and wrists");
    if (waves) assert.ok(turns.length >= 3, file + " " + reason + " alternates the hands in chest space");
    if (seconds) {
      assert.ok(body.start(pose, { push: { kind: "ram", where: "all", x: 5, y: 3.5, z: 0 } }, 1.1));
      for (let i = 0; i < 9; i++) step(entry);
      assert.notDeepEqual(pose.q, raw.q, "a second throw starts the arms again");
    }
    body.reset();
  }
  // Survivors stay near their recovery point. A fatal throw keeps its
  // momentum until the floor slows the body, leaving the loot in place.
  assert.ok(body.start(rig.rest, { push: { kind: "blast", where: "all", x: 6, y: 3.6, z: 0 } }, 1.1));
  for (let frame = 0; frame < 42; frame++) stage.fixedUpdate(1 / 60);
  assert.ok(stage.live[0].current[0] < 2);
  assert.equal(stage.fallPosition(root, new THREE.Vector3()), null, "a survivor is not a fallen player");
  body.reset();
  assert.ok(body.start(rig.rest, { push: { kind: "ram", where: "all", x: 16, y: 5.8, z: 0 } }));
  const thrown = stage.live[0], start = thrown.current[1];
  for (let frame = 0; frame < 36; frame++) stage.fixedUpdate(1 / 60);
  assert.ok(thrown.current[0] > 8 && thrown.current[1] > start + 1);
  const hips = stage.fallPosition(root, new THREE.Vector3());
  assert.deepEqual(hips.toArray(), Array.from(stage.frames(thrown, frames).subarray(0, 3)));
  function checkBounds() {
    assert.ok(body.drive(pose));
    assert.equal(mesh.boundingSphere, sphere, "the outline keeps the same sphere");
    assert.equal(mesh.frustumCulled, true);
    const centre = sphere.center.clone().applyMatrix4(mesh.matrixWorld);
    assert.ok(centre.distanceTo(bone("Hips").applyMatrix4(wrapper.matrixWorld)) < .001);
  }
  checkBounds();
  for (let frame = 36; frame < 125; frame++) stage.fixedUpdate(1 / 60);
  assert.equal(stage.live.length, 0);
  assert.equal(stage.fallPosition(root, hips), null);
  assert.ok(thrown.current[0] > 16 && thrown.current[1] >= floor() && root.position.x === 0);
  checkBounds();
  body.reset();
  assert.deepEqual(sphere.center, origin, "reusing a fallen skin restores its bind bounds");
  // A large blast over a ledge can outlast both the pose and fade timers.
  root.position.y += 6;
  root.updateMatrixWorld(true);
  assert.ok(body.start(rig.rest, { push: { kind: "blast", where: "all", x: 8, y: 14, z: 0, tip: .5 } }));
  const flying = stage.live[0];
  for (let tick = 0; tick < 241 && stage.live.length; tick++) {
    stage.fixedUpdate(1 / 60);
    body.drive(pose);
    if (flying.age > CHIBI_RAGDOLL.lieSeconds && flying.current[1] > floor() + 1)
      assert.ok(root.userData.awaitLanding, "the fade waits for the landing");
  }
  assert.equal(stage.live.length, 0);
  assert.ok(flying.age > 3 && flying.age < 4 && flying.current[1] < floor() + .65);
  assert.ok(!root.userData.awaitLanding);
  body.reset();
  stage.onDestroy();
  ragdollLooks.delete(look);
}
