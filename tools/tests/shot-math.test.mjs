// Oracle: installed three r187. Object.is preserves signed zero and NaN.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { REVISION, Vector3, Matrix4, Quaternion, Line3, Euler } from "three";
import { Vec3, Segment3 } from "../../dist/js/engine/lib/math/vec3.js";
import { Mat4 } from "../../dist/js/engine/lib/math/mat4.js";
import { ShotResolution } from "../../dist/js/rules/combat/shot-resolution.js";

assert.equal(REVISION, "187", "Revalidate shot math when upgrading three");
assert.equal(JSON.parse(readFileSync(new URL("../../node_modules/three/package.json", import.meta.url), "utf8")).version,
  "0.187.0", "Revalidate shot math against the pinned three version");
let seed = 0xe7b10001, comparisons = 0;
const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
const value = () => (random() - 0.5) * 40;
function equal(a, b, label) {
  const aa = Array.isArray(a) ? a : a?.elements || (a?.toArray ? a.toArray() : [a]);
  const bb = Array.isArray(b) ? b : b?.elements || (b?.toArray ? b.toArray() : [b]);
  assert.equal(aa.length, bb.length, label);
  for (let i = 0; i < aa.length; i++) {
    assert.ok(Object.is(aa[i], bb[i]), `${label}[${i}]: ${aa[i]} / ${bb[i]}`);
    comparisons++;
  }
}
const edge = [[0, -0, 0], [-0, -0, -0], [NaN, 1, 0], [Infinity, -Infinity, 0],
  [Number.MIN_VALUE, -Number.MIN_VALUE, 1], [1e200, 1e-200, -1e200]];
for (let i = 0; i < 4096; i++) {
  const a = edge[i] || [value(), value(), value()], b = edge[i + 1] || [value(), value(), value()];
  const v = new Vec3().fromArray(a), t = new Vector3().fromArray(a),
    other = { x: b[0], y: b[1], z: b[2] }, scalar = i < 4 ? [0, -0, Infinity, NaN][i] : value();
  equal(v, t, "fromArray");
  equal(v.clone(), t.clone(), "clone");
  assert.notEqual(v.clone(), v);
  for (const name of ["length", "lengthSq"]) equal(v[name](), t[name](), name);
  for (const name of ["dot", "distanceTo", "distanceToSquared"]) equal(v[name](other), t[name](other), name);
  const operations = [["set", ...b], ["copy", other], ["add", other], ["sub", other],
    ["addScaledVector", other, scalar], ["lerp", other, scalar], ["normalize"],
    ["divideScalar", scalar], ["multiplyScalar", scalar], ["subVectors", other, v],
    ["fromArray", [99, ...b, 77], 1]];
  for (const [name, ...args] of operations) equal(v.clone()[name](...args), t.clone()[name](...args), name);
  equal(v.clone().set(1, 2), t.clone().set(1, 2), "set omitted z");
  equal(v.toArray([7, 8, 9, 10, 11], 1), t.toArray([7, 8, 9, 10, 11], 1), "toArray offset");

  let m = new Matrix4().compose(new Vector3(value(), value(), value()),
    new Quaternion().setFromEuler(new Euler(value(), value(), value())),
    new Vector3(i % 7 === 0 ? 0 : value(), value(), value()));
  if (i % 3 === 0) m = new Matrix4().fromArray(Array.from({ length: 16 }, value));
  if (i % 11 === 0) { m.elements[3] = 0; m.elements[7] = 0; m.elements[11] = 0; m.elements[15] = 0; }
  const n = new Mat4().fromArray(m.elements), p = new Matrix4().makeScale(...b).setPosition(...a),
    q = new Mat4().makeScale(...b).setPosition(...a);
  equal(q, p, "makeScale/setPosition");
  equal(new Mat4(), new Matrix4(), "constructor");
  equal(n.copy(m), m, "copy");
  equal(new Mat4().fromArray([123, ...m.elements], 1), m, "matrix fromArray offset");
  equal(n.determinant(), m.determinant(), "determinant");
  equal(new Mat4().multiplyMatrices(n, q), new Matrix4().multiplyMatrices(m, p), "multiplyMatrices");
  equal(new Mat4().copy(n).multiplyMatrices(n, q), new Matrix4().copy(m).multiplyMatrices(m, p), "multiply copy");
  const aliasA = new Mat4().copy(n), aliasB = m.clone();
  equal(aliasA.multiplyMatrices(aliasA, q), aliasB.multiplyMatrices(aliasB, p), "multiply alias left");
  const aliasC = new Mat4().copy(q), aliasD = p.clone();
  equal(aliasC.multiplyMatrices(n, aliasC), aliasD.multiplyMatrices(m, aliasD), "multiply alias right");
  equal(new Mat4().copy(n).invert(), m.clone().invert(), "invert");
  equal(v.clone().applyMatrix4(n), t.clone().applyMatrix4(m), "applyMatrix4 including w=0");
  const scale = new Vector3();
  m.decompose(new Vector3(), new Quaternion(), scale);
  equal(n.scaleOf(new Vec3()), scale, "scaleOf/decompose");

  const line = new Segment3().set(v, other), oracle = new Line3().set(t, other),
    point = { x: scalar, y: 0, z: scalar };
  for (const clamp of [false, true]) {
    equal(line.closestPointToPointParameter(point, clamp), oracle.closestPointToPointParameter(point, clamp), "segment parameter");
    equal(line.closestPointToPoint(point, clamp, new Vec3()), oracle.closestPointToPoint(point, clamp, new Vector3()), "segment point");
  }
}
// Explicit singular inverse and degenerate segment, including signed zero.
equal(new Mat4().makeScale(0, 2, -3).invert(), new Matrix4().makeScale(0, 2, -3).invert(), "singular zero matrix");
for (const clamp of [false, true]) equal(new Segment3().closestPointToPoint(new Vec3(), clamp, new Vec3()),
  new Line3().closestPointToPoint(new Vector3(), clamp, new Vector3()), "zero segment");
// Public impact entry and diagnostic output accept plain numeric points too.
const player = { position: new Vec3() }, point = { x: 2, y: 1, z: -0 }, vitals = { health: 100 }, entries = [];
const resolver = new ShotResolution({ player, vitals, elapsed: 1, ai: { diagnostics: true, enemies: [] },
  damage: { apply() { vitals.health -= 8; return 8; } } });
const shot = { id: 1, shooter: player, sourceId: "player", origin: { x: 0, y: 1, z: 0 },
  launchTime: 0, weakPointAimed: false, damageFactor: 1,
  rules: { damage: 8, range: 20, penetration: 0, projectileSpeed: 68 }, feedbackHits: new Map() };
const info = console.info;
try {
  console.info = message => entries.push(message);
  resolver.contact(shot, { target: player, point, direction: { x: 1, y: 0, z: 0 }, travelledDistance: 2 });
} finally { console.info = info; }
equal(shot.feedbackHits.get("player").point, new Vec3().copy(point), "plain impact point");
assert.notEqual(shot.feedbackHits.get("player").point, point);
assert.deepEqual(JSON.parse(entries[0].slice(entries[0].indexOf("{"))).point, [2, 1, 0]);
console.log(`shot-math ok: seed 0xe7b10001, 4096 cases, ${comparisons} Object.is comparisons`);
