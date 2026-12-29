import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { CinematicCamera } from "../../dist/js/engine/render/cinematic-camera.js";
import { REINFORCE_CAMERA } from "../../dist/js/content/camera/reinforce-cinematic.js";

// A scripted camera over the game's: keys by time relative to an anchor, eased,
// turned by the heading, faded by weight; untouched when its weight is 0.
const keys = [{ t: 0, at: [0, 1, 10], look: [0, 0, 0], fov: 60 }, { t: 2, at: [4, 1, 6], look: [0, 2, 0], fov: 40 }];
test("it holds the first key, passes the middle halfway and ends on the last", () => {
  const cam = new CinematicCamera(keys);
  cam.aim(new THREE.Vector3(100, 5, -20), 0, 0, 1);
  cam.sample(0);
  assert.deepEqual(cam.position.toArray(), [100, 6, -10]);
  cam.sample(1);
  assert.ok(Math.abs(cam.position.x - 102) < 1e-9 && Math.abs(cam.fov - 50) < 1e-9);
  cam.sample(9);
  assert.deepEqual(cam.position.toArray(), [104, 6, -14]);
  assert.equal(cam.fov, 40);
});
test("offsets turn with the heading", () => {
  const cam = new CinematicCamera(keys);
  cam.aim(new THREE.Vector3(), Math.PI / 2, 0, 1);
  cam.sample(0);
  assert.ok(Math.abs(cam.position.x - 10) < 1e-9 && Math.abs(cam.position.z) < 1e-9);
});
test("weight 0 leaves the game's camera alone; weight 1 takes it over and gives it back", () => {
  const cam = new CinematicCamera(keys), camera = new THREE.PerspectiveCamera(30, 1.7, 1, 1000);
  const render = { target: new THREE.Vector3(), resized: 0, resize() { this.resized++; } };
  camera.position.set(1, 2, 3);
  cam.aim(new THREE.Vector3(), 0, 0, 0);
  cam.apply(camera, render);
  assert.deepEqual(camera.position.toArray(), [1, 2, 3]);
  assert.equal(camera.fov, 30);
  cam.aim(new THREE.Vector3(), 0, 0, 1);
  cam.apply(camera, render);
  assert.deepEqual(camera.position.toArray(), [0, 1, 10]);
  assert.equal(camera.fov, 60);
  cam.aim(new THREE.Vector3(), 0, 0, 0);
  cam.apply(camera, render);
  assert.equal(camera.fov, 30);
  assert.equal(render.resized, 1);
});
test("a low landing clears the bank under the blended eye and stops sampling on release", () => {
  const samples = [], camera = new THREE.PerspectiveCamera();
  const shot = new CinematicCamera(keys, {
    ground: (x, z) => { samples.push([x, z]); return z === 6 ? 3 : undefined; },
    groundClearance: .6,
  });
  const render = { target: new THREE.Vector3(), resize() {} };
  camera.position.set(4, 1, 2);
  shot.aim(new THREE.Vector3(), 0, 0, .5);
  shot.apply(camera, render);
  assert.deepEqual(camera.position.toArray(), [2, 3.6, 6]);
  shot.aim(new THREE.Vector3(), 0, 0, 1);
  shot.apply(camera, render);
  assert.deepEqual(camera.position.toArray(), [0, 1, 10]);
  shot.weight = 0;
  shot.apply(camera, render);
  assert.deepEqual(samples, [[2, 6], [0, 10]]);
});
test("the reinforcement shots are ordered in time, inside the shot's length, and aim at known targets", () => {
  const { shots, length } = REINFORCE_CAMERA, targets = new Set(["anchor", "pod", "rider"]);
  for (let i = 1; i < shots.length; i++) assert.ok(shots[i].t > shots[i - 1].t);
  assert.ok(shots.at(-1).t < length);
  for (const shot of shots) {
    assert.ok(shot.at.length === 3 && shot.fov > 20 && shot.fov < 90);
    for (const name of [shot.follow, shot.look]) if (name) assert.ok(targets.has(name), name);
  }
});

test("a shot hides what it is told to (label layers, marked materials) and gives them back", () => {
  const mark = { visible: true }, cam = new CinematicCamera(keys, { hideLayers: [7], hideMaterials: () => [mark] });
  const camera = new THREE.PerspectiveCamera(30, 1.7, 1, 1000);
  camera.layers.enable(7);
  const render = { target: new THREE.Vector3(), resize() {} };
  cam.aim(new THREE.Vector3(), 0, 0, 1);
  cam.apply(camera, render);
  assert.equal(camera.layers.isEnabled(7), false);
  assert.equal(mark.visible, false);
  cam.aim(new THREE.Vector3(), 0, 0, 0);
  cam.apply(camera, render);
  assert.equal(camera.layers.isEnabled(7), true);
  assert.equal(mark.visible, true);
});
