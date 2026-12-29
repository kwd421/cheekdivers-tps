import { poseBody } from "../../dist/js/rules/simulation/hit-pose.js";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createCourier } from "../../dist/js/view/actors/courier.js";
import { createHitPoseSource } from "../../dist/js/rules/simulation/hit-pose-source.js";
import { ENEMY_BODIES, PLAYER_BODY } from "../../dist/js/content/actors/simulation-body.js";
import { intersectPose, intersectActor, prepareFlightVolumes, intersectFlightActor } from "../../dist/js/engine/body-shapes.js";
import { BULLET_RADIUS } from "../../dist/js/rules/combat/projectile-flight.js";

const buffer = () => ({ matrix: Array(16).fill(0), center: [0, 0, 0],
  radii: [0, 0, 0], weakPoint: false, part: null });
const origin = { x: 0, y: 1, z: -3 }, direction = { x: 0, y: 0, z: 1 };
const reads = [];
// The query receives only plain numeric data, including nonuniform scale.
const values = [
  { matrix: [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,1,0,1],
    center: [0,0,0], radii: [0.5,0.5,0.5], weakPoint: false, part: null },
  { matrix: [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,1.8,0,1],
    center: [0,0,0], radii: [0.25,0.25,0.25], weakPoint: true, part: "head" },
];
const fake = {
  count: values.length,
  flightCount: values.length,
  origin(out) { Object.assign(out, { x: 0, y: 0, z: 0 }); },
  isWeakPoint(i) { return values[i].weakPoint; },
  readVolume(i, out) {
    reads.push(i);
    for (const key of ["matrix", "center", "radii"])
      for (let j = 0; j < values[i][key].length; j++) out[key][j] = values[i][key][j];
    out.weakPoint = values[i].weakPoint; out.part = values[i].part;
  },
  readFlightVolume(i, out) { this.readVolume(i, out); },
};
assert.equal(intersectPose(fake, origin, direction).distance, 2.5);
assert.deepEqual(reads.splice(0), [0, 1]);
assert.equal(intersectPose(fake, origin, direction, { weakOnly: true }), null);
assert.deepEqual(reads.splice(0), [1]);
const weak = intersectPose(fake, { ...origin, y: 1.8 }, direction, { weakOnly: true });
assert.deepEqual([weak.weakPoint, weak.part], [true, "head"]);
reads.length = 0;
assert.equal(intersectPose(fake, { ...origin, x: 10 }, direction), null);
assert.deepEqual(reads, []);
assert.equal(intersectPose(fake, origin, direction, { maxDistance: 1 }), null);
assert.deepEqual(reads, []);
const graze = { ...origin, x: 0.55 };
assert.equal(intersectPose(fake, graze, direction), null);
assert.ok(intersectPose(fake, graze, direction, { padding: 0.08 }));
const normal = new THREE.Vector3();
assert.equal(intersectPose(fake, origin, direction, { normalOut: normal }).normal, normal);
assert.deepEqual(normal.toArray(), [0, 0, -1]);
assert.equal(intersectActor({}, origin, direction), null);
assert.equal(intersectActor({ hitPose: fake }, origin, direction).distance, 2.5);

// Default appearance creates a real courier in Node without browser shims.
const courier = createCourier();
assert.ok(courier.root.isObject3D);
assert.equal(courier.hitPose.count, 4);
const source = createHitPoseSource(courier), out = buffer(), shared = buffer();
source.readVolume(0, out);
const before = out.matrix.slice();
Object.assign(courier.transform.position, { x: 2, y: 0.2, z: -1 });
courier.transform.rotation.y = 0.4;
courier.root.position.set(2, 0.2, -1);
courier.root.rotation.y = 0.4;
poseBody(courier.rig.pose, "crouch", 0, { flinch: 0.4 });
courier.setPose("crouch", 0, { flinch: 0.4 });
source.readVolume(0, out);
assert.notDeepEqual(out.matrix, before);
source.readVolume(1, shared);
assert.deepEqual(out.matrix, shared.matrix);
const position = {};
source.origin(position);
assert.deepEqual(position, { x: 2, y: 0.2, z: -1 });
// Scene mutations must never feed back into simulation hit coordinates.
courier.root.position.x = 99;
courier.root.rotation.y = -2;
source.origin(position);
assert.equal(position.x, 2);
assert.equal(source.root({}).ry, 0.4);
courier.root.position.x = 2;
courier.root.rotation.y = 0.4;
position.x = 100;
assert.equal(courier.root.position.x, 2);
out.matrix[0] = 100;
source.readVolume(0, out);
assert.notEqual(out.matrix[0], 100);

// Flight volumes are prepared once a tick, after the broad rejection.
const cache = { tick: -1, volumes: [] };
const record = { pose: source, cache, current: courier.root.position.clone(),
  movement: new THREE.Vector3() };
assert.equal(intersectFlightActor(record, new THREE.Vector3(100, 1, -3),
  new THREE.Vector3(100, 1, 3), 2), null);
assert.equal(cache.tick, -1, "broad rejection must precede preparation");
prepareFlightVolumes(source, cache, 1);
assert.equal(cache.tick, 1);
assert.equal(cache.volumes.length, source.flightCount);
// A numeric-only source also supports flight padding on each axis.
values[0].matrix[0] = 2; values[0].matrix[5] = 3; values[0].matrix[10] = 4;
prepareFlightVolumes(fake, cache, 4, BULLET_RADIUS);
const expected = new THREE.Matrix4().makeScale(1 + BULLET_RADIUS,
  1.5 + BULLET_RADIUS, 2 + BULLET_RADIUS).setPosition(0, 1, 0).invert();
cache.volumes[0].inverse.elements.forEach((v, k) => assert.ok(Math.abs(v - expected.elements[k]) < 1e-12, `padded element ${k}`));
const empty = createHitPoseSource({ transform: courier.transform, hitVolumes: [] });
prepareFlightVolumes(empty, cache, 5);
assert.equal(cache.volumes.length, 0);
assert.equal(intersectPose(empty, origin, direction), null);
prepareFlightVolumes(null, cache, 6);
assert.equal(cache.volumes.length, 0);
courier.dispose();

// Aim, regular flights and the exact TPS shape have distinct volume lists.
// In particular the raised Aegis belongs to the drawn set alone.
for (const [name, profile] of [["uros", PLAYER_BODY], ...["taida", "taidaCaller", "layze", "allet"].map(k => [k, ENEMY_BODIES[k]])]) {
  const model = createCourier({ bodyProfile: profile,
    appearanceFactory: () => ({ setPose() {}, setEquipment() {}, dispose() {} }) });
  model.root.updateMatrixWorld(true);
  for (const [use, pose, count, read] of [
    ["aim", model.hitPose, "count", "readVolume"],
    ["flight", model.hitPose, "flightCount", "readFlightVolume"],
    ["drawn", model.hitPose.drawn, "flightCount", "readFlightVolume"],
  ]) {
    const list = model.hitVolumes.filter(v => !v.use || v.use === use);
    assert.ok(list.length > 0);
    assert.equal(pose[count], list.length);
    assert.equal(list.filter(v => v.part === "shield").length, name === "allet" && use === "drawn" ? 4 : 0);
    for (const [i, v] of list.entries()) {
      pose[read](i, out);
      v.node.matrixWorld.elements.forEach((value, k) => assert.ok(Math.abs(out.matrix[k] - value) < 1e-12));
      assert.deepEqual(out.center, v.center.toArray());
      assert.deepEqual(out.radii, v.radii.toArray());
      assert.equal(out.weakPoint, Boolean(v.weakPoint));
      assert.equal(out.part, v.part ?? null);
    }
  }
  model.dispose();
}
console.log("hit-pose ok: numeric queries, Node courier, flight scale/cache");
