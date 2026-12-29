import assert from "node:assert/strict";
import test from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import * as THREE from "three";
import { VEHICLES } from "../../dist/js/content/world/vehicles.js";
import { vehicleRecord } from "../../dist/js/rules/game/vehicle-drive.js";

globalThis.document = { createElement: () => createCanvas(64, 64) };
const { rigVehicle, animateVehicles } = await import("../../dist/js/view/world/vehicle-rig.js");
delete globalThis.document;

test("stowed and daylight lamps skip draws, a tilted car projects the same night beams", () => {
  const scene = new THREE.Scene(), parent = new THREE.Group(), car = new THREE.Group();
  scene.add(parent);
  parent.add(car);
  parent.rotation.set(.28, -.45, .08);
  parent.scale.set(1.08, .95, .9);
  car.position.set(4, 0, .1);
  car.rotation.set(.2, -.12, .09);
  const spec = VEHICLES.porter2;
  for (const w of spec.wheels) {
    const wheel = new THREE.Group();
    wheel.name = w.node;
    car.add(wheel);
  }
  rigVehicle(car, spec);
  const state = car.userData.vehicleState = vehicleRecord(spec, 0, 0, 0, 0);
  const { lamps, tail, head, pools } = car.userData.rig;
  let rays = 0;
  const height = (x, z) => Math.cos(z) * .38 + Math.sin(x) * .31;
  const ground = { height, blocked: () => (++rays, .5) };
  state.engineOn = state.stowed = true;
  animateVehicles(1/60, 0, ground);
  assert.equal(car.visible, false);
  assert.equal(rays, 0);
  state.stowed = false;
  animateVehicles(1/60, 1, ground);
  assert.ok(car.visible && lamps.every(m => !m.visible));
  assert.equal(rays, 0);
  state.braking = true;
  animateVehicles(1/60, 1, ground);
  assert.deepEqual(lamps.filter(m => m.visible), tail);
  assert.ok(tail.every(m => m.material.opacity === 1));
  state.braking = false;
  animateVehicles(1/60, 0, ground);
  assert.ok(lamps.every(m => m.visible) && head.every(m => m.material.opacity === 1));
  assert.ok(tail.every(m => m.material.opacity > 0 && m.material.opacity < 1));
  assert.equal(rays, pools.reduce((n, p) => n + p.reach.length, 0));
  for (const { mesh, local, beam, at, base, reach } of pools) {
    assert.ok(mesh.material.forceSinglePass && mesh.material.opacity === 1);
    const { position, color } = mesh.geometry.attributes;
    const y = car.localToWorld(new THREE.Vector3(...at)).y, point = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      const t = Math.floor(i / reach.length) / (position.count / reach.length - 1);
      car.localToWorld(point.set(local[i*3], 0, local[i*3 + 2]));
      point.y = THREE.MathUtils.lerp(y, height(point.x, point.z) + .06, THREE.MathUtils.smoothstep(t * beam.length, 0, beam.peak));
      assert.equal(position.getY(i), Math.fround(car.worldToLocal(point).y));
      assert.equal(color.getX(i), Math.fround(base[i] * THREE.MathUtils.smoothstep(.5 - t, 0, reach.length / (position.count - reach.length))));
    }
  }
  state.broken = true;
  animateVehicles(1/60, 0, ground);
  assert.ok(lamps.every(m => !m.visible));
  scene.clear();
});
