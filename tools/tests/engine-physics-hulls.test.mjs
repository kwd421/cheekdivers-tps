// node tools/tests/engine-physics-hulls.test.mjs
// Records naming a hull kind are the drawn model's convex hull in Jolt: rays
// meet the drawn stone (three's own mesh here) and pass where its box did not.
import assert from "node:assert/strict";
import * as THREE from "three";
import { loadPhysics, PhysicsWorld } from "../../dist/js/engine/physics.js";
import { hullStats } from "../../dist/js/engine/physics-static.js";
import { hullPoints } from "../../dist/js/engine/lib/geometry/hull-points.js";
import { HULLS } from "../../dist/js/content/world/collider-hulls.js";
import { stoneRecords } from "../../dist/js/content/maps/map-field-rules.js";
import { rockCollider, STONE } from "../../dist/js/content/maps/geometry/landscape-rules.js";
await loadPhysics();

for (const [id, points] of Object.entries(HULLS)) assert.ok(points.length % 3 === 0 && points.length / 3 <= 32, id);
// The reduction keeps at most max points, each a point of the cloud, and the cloud's bounds.
const cloud = new THREE.SphereGeometry(1, 24, 16).attributes.position.array, few = hullPoints(Array.from(cloud), 32);
assert.ok(few.length / 3 <= 32 && few.length / 3 > 20, "points " + few.length / 3);
assert.equal(Math.max(...few.filter((_, i) => i % 3 === 1)), 1);

// Two "stones" parts ([x, z, size, height, turn, solid]) on flat ground and one rock().
const parts = [[0, 0, 1.4, 0, 0.6, true], [10, 0, 1, 3, -1.1, true]];
const stones = stoneRecords(parts, () => 0).map(r => ({ ...r, maxY: r.minY + r.height }));
const s = 1.6, rc = rockCollider(s), rockRecord = { ...rc, x: 20, z: 0, minY: rc.minY, maxY: rc.minY + rc.height };
const world = { map: { width: 80, depth: 80, height: () => -5 }, records: [...stones, rockRecord], moving: [], hulls: HULLS };
const physics = new PhysicsWorld(world, { queries: { bullet: () => true } });
assert.deepEqual([hullStats.kinds.stone, hullStats.kinds.rock], [20, 20], "one shape per kind");

// The drawn stones, as landscape.js rockBatch and rock() place them.
const drawn = [];
const add = (matrix) => { const g = new THREE.DodecahedronGeometry(1, 0).applyMatrix4(matrix); drawn.push(new THREE.Mesh(g)); };
parts.forEach(([x, z, size, height, turn]) => {
  const tall = height ? Math.max(1, height / (size * 1.3)) : 1, group = new THREE.Object3D(), stone = new THREE.Object3D();
  group.position.set(x, -size * 0.2, z); group.rotation.y = turn; group.scale.y = tall; group.updateMatrix();
  stone.position.y = size * STONE.lift; stone.rotation.set(...STONE.turn); stone.scale.set(...STONE.squash).multiplyScalar(size); stone.updateMatrix();
  add(group.matrix.clone().multiply(stone.matrix));
});
{
  const stone = new THREE.Object3D();
  stone.position.set(20, s * STONE.lift, 0); stone.rotation.set(...STONE.turn); stone.scale.set(...STONE.squash).multiplyScalar(s); stone.updateMatrix();
  add(stone.matrix);
}
for (const m of drawn) m.material.side = THREE.DoubleSide;
const caster = new THREE.Raycaster();
// Rays from every side at every height: Jolt meets each stone within 1 cm of the drawn one, or both miss.
let compared = 0, hits = 0;
for (const [cx] of [[0], [10], [20]]) for (let a = 0; a < 16; a++) for (let y = -0.2; y < 3.4; y += 0.15) for (const off of [-0.9, -0.4, 0, 0.4, 0.9]) {
  const yaw = a * Math.PI / 8, dir = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw)), side = new THREE.Vector3(-dir.z, 0, dir.x);
  const from = new THREE.Vector3(cx, y, 0).addScaledVector(dir, -4).addScaledVector(side, off), to = from.clone().addScaledVector(dir, 8);
  caster.set(from, dir); caster.far = 8;
  const seen = caster.intersectObjects(drawn)[0]?.distance, hit = physics.ray("bullet", from, to);
  const got = hit && hit.record.hull ? hit.t * 8 : undefined;
  compared++;
  if (seen === undefined) { assert.equal(got, undefined, `stone ${cx}: ray at ${y.toFixed(2)} m, ${a}/16, ${off} passes the drawn stone`); continue; }
  hits++;
  assert.ok(got !== undefined && Math.abs(got - seen) < 0.01, `stone ${cx}: ${got} vs drawn ${seen} at ${y.toFixed(2)} m`);
}
assert.ok(hits > compared / 5, `hits ${hits} of ${compared}`);
// The case the boxes got wrong: just over a stone's shoulder, under its box top.
const first = stones[0], over = new THREE.Vector3(0.95, first.maxY - 0.25, -4), past = over.clone().setZ(4);
caster.set(over, new THREE.Vector3(0, 0, 1)); caster.far = 8;
assert.equal(caster.intersectObjects(drawn).length, 0, "the line clears the drawn stone");
assert.equal(physics.ray("bullet", over, past), null, "and its collider");
physics.dispose();
console.log("engine physics hulls: ok", { compared, hits, ms: Number(hullStats.ms.toFixed(2)) });
