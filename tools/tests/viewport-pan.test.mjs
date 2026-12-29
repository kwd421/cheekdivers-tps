// node tools/tests/viewport-pan.test.mjs
// A sound's stereo side (viewportPan, ui/game/player-hearing.js panOf) around
// a player facing -Z (right +X), with the top-down camera and the shoulder one.
import assert from "node:assert/strict";
import * as THREE from "three";
import { captureViewport, viewportPoint, viewportPan, viewportBearing, viewportBounds } from "../../dist/js/engine/lib/geometry/viewport.js";

const W = 1920, H = 1200, ear = { x: 0, y: 1, z: 0 };
const camera = (fov, near, position, look) => {
  const c = new THREE.PerspectiveCamera(fov, W / H, near, 1000);
  c.position.set(...position); c.lookAt(...look); c.updateMatrixWorld();
  return captureViewport(c, W, H, { viewportReady: true });
};
// Top-down: 93 m away, 60 degrees up, behind the player's back (+Z).
const el = Math.PI / 3, topDown = camera(20, 9, [0, Math.sin(el) * 93, Math.cos(el) * 93], [0, 0, 0]);
// Shoulder: 3 m behind, 0.6 m right, a little above, looking ahead (content/camera/tps.js).
const shoulder = camera(55, 0.1, [0.6, 1.7, 3], [0.6, 1.1, -10]);
// A screen is reused by patrol spawning and disclosure, independently for each player.
const cache = {}, stable = viewportBounds(shoulder), current = viewportBounds(shoulder, cache);
assert.equal(current(ear, 0, 1.7), false);
const back = camera(55, .1, [.6, 1.7, 3], [.6, 1.1, 10]);
assert.equal(viewportBounds(back, cache), current);
assert.equal(current(ear, 0, 1.7), true);
assert.equal(stable(ear, 0, 1.7), false);
assert.equal(viewportBounds(null, cache), null);
for (const frame of [topDown, shoulder, back]) {
  const outside = viewportBounds(frame, cache);
  const matrix = new THREE.Matrix4().multiplyMatrices(
    new THREE.Matrix4().fromArray(frame.projection.elements), new THREE.Matrix4().fromArray(frame.inverseWorld.elements));
  const planes = new THREE.Frustum().setFromProjectionMatrix(matrix).planes;
  for (let i = 0; i < 241; i++) {
    const p = new THREE.Vector3(i * .4 - 53, i % 7 - 3, Math.sin(i) * 75);
    const margin = (i % 4) * .6, height = i % 5;
    const expected = planes.some(face => face.distanceToPoint(p) + Math.max(0, height * face.normal.y)
      < -margin * Math.hypot(face.normal.x, face.normal.z));
    assert.equal(outside(p, margin, height), expected);
  }
}
const pan = (frame, x, z) => Math.max(-0.85, Math.min(0.85, viewportPan(frame, ear, { x, y: 1, z }, 1.5)));
const around = { front: [0, -1], back: [0, 1], left: [-1, 0], right: [1, 0],
  "front-left": [-0.7, -0.7], "back-left": [-0.7, 0.7], "front-right": [0.7, -0.7], "back-right": [0.7, 0.7] };

for (const frame of [topDown, shoulder]) for (const d of [3, 8, 20]) for (const [name, [x, z]] of Object.entries(around)) {
  const p = pan(frame, x * d, z * d), at = `${frame === topDown ? "top-down" : "shoulder"} ${name} ${d} m: ${p}`;
  if (x < 0) assert.ok(p < 0, at);
  else if (x > 0) assert.ok(p > 0, at);
  else assert.ok(Math.abs(p) < 1e-9, at);
}
// From the shoulder a sound is placed by direction: beside her is all the way over.
assert.equal(pan(shoulder, -8, 0), -0.85);
assert.ok(Math.abs(pan(shoulder, 14, 14) - Math.SQRT1_2) < 1e-6, "behind and right: sin 45 degrees");
// Top-down keeps the old screen pan: (sound's ndc x - player's) x 1.5.
const screen = (x, z) => {
  const a = viewportPoint(topDown, ear), b = viewportPoint(topDown, { x, y: 1, z });
  return Math.max(-0.85, Math.min(0.85, (b.ndcX - a.ndcX) * 1.5));
};
for (const [x, z] of [[3, 0], [-8, 0], [5.6, -5.6], [-5.6, 5.6], [20, 0], [2, 9]])
  assert.ok(Math.abs(pan(topDown, x, z) - screen(x, z)) < 0.05, `top-down ${x},${z}: ${pan(topDown, x, z)} vs screen ${screen(x, z)}`);
// The way to an attacker (the damage arrow, ui/combat/combat-hud.js): 0 ahead,
// clockwise, for every side, also behind the camera, whichever way it looks.
const quarter = Math.PI / 2, ways = { front: 0, right: quarter, back: 2 * quarter, left: -quarter,
  "front-right": quarter / 2, "back-right": 1.5 * quarter, "back-left": -1.5 * quarter, "front-left": -quarter / 2 };
for (const d of [2, 8, 40]) for (const [name, [x, z]] of Object.entries(around)) {
  const turn = viewportBearing(shoulder, ear, { x: x * d, y: 1, z: z * d }) - ways[name];
  assert.ok(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) < 1e-9, `${name} ${d} m: off by ${turn}`);
}
const turned = camera(55, 0.1, [-3, 1.7, 0.6], [10, 1.1, 0.6]); // looking along +X
assert.ok(Math.abs(viewportBearing(turned, ear, { x: 9, y: 1, z: 0 })) < 1e-9, "ahead of a turned camera");
assert.ok(Math.abs(viewportBearing(turned, ear, { x: 0, y: 1, z: 9 }) - quarter) < 1e-9, "to its right");
console.log(`viewport-pan ok: shoulder back-left 8 m ${pan(shoulder, -5.6, 5.6).toFixed(2)}, top-down left 8 m ${pan(topDown, -8, 0).toFixed(2)}`);
