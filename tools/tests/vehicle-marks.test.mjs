import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { GrassBend } from '../../dist/js/engine/render/grass-bend.js';
import { VEHICLES } from '../../dist/js/content/world/vehicles.js';
import { driveVehicle } from '../../dist/js/rules/game/vehicle-drive.js';
import { animateVehicles, rigVehicle } from '../../dist/js/view/world/vehicle-rig.js';
import { TyreMarks } from '../../dist/js/view/world/vehicle-marks.js';
import { VehicleMotion } from '../../dist/js/view/net/coop-prediction.js';
import { vehicleWorld, DT } from './lib/vehicle-world.mjs';

async function setup(specs) {
  const world = await vehicleWorld({ cars: specs.map((spec, i) => ({ spec, at: [4 * i, -80] })) });
  const { query, vehicles } = world, scene = new THREE.Scene();
  scene.add(query.map.root);
  for (const v of vehicles) {
    const group = query.vehicleViews.get(v);
    for (const { node, at } of v.spec.wheels) {
      const wheel = new THREE.Group();
      wheel.name = node;
      wheel.position.set(...at);
      group.add(wheel);
    }
    rigVehicle(group, v.spec);
  }
  const counts = { ground: 0, dust: 0, fan: 0 };
  const height = query.surfaceHeightAt.bind(query);
  query.surfaceHeightAt = (x, z) => { counts.ground++; return height(x, z); };
  const movingRoots = new Set();
  const marks = new TyreMarks({ scene, movingRoots }, query, (_at, x, z, slip) => {
    counts.dust++;
    if (slip > .65 && x*x + z*z > 2) counts.fan++;
  });
  for (const group of query.vehicleViews.values()) assert.ok(movingRoots.has(group));
  const frame = () => animateVehicles(DT, 1, { marks });
  function dispose() {
    marks.onDestroy();
    assert.equal(movingRoots.size, 0);
    query.map.root.removeFromParent();
    world.dispose();
    assert.equal(scene.children.length, 0);
  }
  return { world, query, vehicles, counts, marks, frame, dispose };
}

for (const spec of [VEHICLES.grandeur, VEHICLES.porter2Turret]) test(spec.body + ' marks only a slide or braking', async () => {
  const { world, query, vehicles: [v], counts, marks, frame, dispose } = await setup([spec]);
  function drive(x, z, handbrake) {
    world.step();
    driveVehicle(v, { x, z, handbrake, arcade: true }, DT);
    query.poseVehicle(v);
    frame();
  }
  try {
    query.map.stepAt = () => 'stepHard';
    for (let i = 0; i < 600 && v.speed < 70 / 3.6; i++) drive(0, -1, false);
    for (let i = 0; i < 120; i++) drive(-1, -1, false);
    assert.equal(marks.mesh.count, 0);
    assert.equal(counts.ground, 0);
    assert.equal(marks.scrub.has(v), false);
    query.map.stepAt = () => 'stepEarth';
    for (let i = 0; i < 60; i++) drive(0, -1, false);
    assert.ok(counts.dust > 16 && counts.dust < 60);
    assert.equal(marks.mesh.count, 0);
    assert.equal(marks.scrub.has(v), false);
    const rolling = counts.dust;
    let peak = 0;
    for (let i = 0; i < 120; i++) {
      drive(-1, -1, true);
      peak = Math.max(peak, marks.scrub.get(v) ?? 0);
    }
    assert.ok(peak > .7);
    assert.ok(counts.fan > 8, 'sliding fans debris out from the furrow');
    const before = marks.mesh.count;
    assert.ok(before > 30 && counts.dust - rolling > 24 && counts.dust - rolling <= 108);
    const dust = counts.dust;
    query.map.stepAt = () => 'stepHard';
    for (let i = 0; i < 150; i++) drive(0, 0, true);
    assert.ok(marks.mesh.count > before + 10 && v.braking && Math.abs(v.speed) < .1);
    assert.equal(counts.dust, dust);
    assert.equal(marks.scrub.has(v), false);
    const samples = counts.ground, version = marks.mesh.instanceMatrix.version;
    for (let i = 0; i < 30; i++) drive(0, 0, true);
    assert.equal(marks.mesh.instanceMatrix.version, version);
    for (let i = 0; i < 540; i++) drive(0, 0, true);
    assert.equal(counts.ground, samples);
    assert.equal(marks.mesh.visible, false);
    for (let i = 0; i < 600 && v.speed < 70 / 3.6; i++) drive(0, -1, false);
    assert.equal(marks.mesh.count, 0);
    for (let i = 0; i < 120; i++) drive(0, 1, false);
    assert.ok(marks.mesh.count > 30 && v.speed < 0);
  } finally { dispose(); }
});

test('front rims kick soil only at their own grounded contacts without doubling the rear skid marks', async () => {
  const {query,marks,dispose}=await setup([VEHICLES.grandeur]);
  const wheels=VEHICLES.grandeur.wheels.map((spec,index)=>({
    index,spec,track:spec.steer ? null : new THREE.Vector3(),dustTravel:0,marking:false,
  }));
  const rig={group:new THREE.Group(),steer:0,wheels,last:{along:.445,across:0,yaw:0,turn:0}};
  const motion={speed:26.7,lifts:wheels.map(w=>w.spec.radius-w.spec.at[1])};
  const front=wheels.filter(w=>w.spec.steer);
  const spots=[];
  marks.dust=p=>spots.push([p.x,p.z]);
  query.map.stepAt=(_x,z)=>z>0 ? "stepEarth" : "stepHard";
  try {
    for(let i=0;i<48;i++) marks.record(rig,motion,DT);
    assert.deepEqual(new Set(spots.map(p=>p[0])),new Set(front.map(w=>w.spec.at[0])));
    assert.ok(spots.length>6 && spots.every(p=>p[1]>0));
    motion.lifts[front[0].index]+=.24;
    spots.length=0;
    for(let i=0;i<48;i++) marks.record(rig,motion,DT);
    assert.ok(spots.length>2 && spots.every(p=>p[0]===front[1].spec.at[0]));
    assert.equal(marks.mesh.count,0);
    spots.length=0;
    rig.last.jumped=true;
    for(let i=0;i<48;i++) marks.record(rig,motion,DT);
    assert.equal(spots.length,0);
  } finally {dispose()}
});

test('buffered cars leave independent paired tracks, breaking contact across jumps and recalls', async () => {
  const { query, vehicles, counts, marks, frame, dispose } = await setup([VEHICLES.grandeur, VEHICLES.porter2]);
  const motion = vehicles.map(v => new VehicleMotion(v, 3));
  const [v, truck] = vehicles;
  const bend = new GrassBend(query.map.root);
  const { grassActorCount, grassHeads, grassTails } = bend.uniforms;
  const at = new THREE.Vector3();
  function tracks() {
    at.set(v.x, v.y, v.z);
    bend.begin(v, at);
    marks.bendGrass(bend, at, v);
    bend.step(DT);
    return grassActorCount.value - 1;
  }
  let t = 0;
  function move(step = .6) {
    t += 33;
    for (const m of motion) {
      const car = m.vehicle;
      car.z += step;
      m.push(car, t);
      m.display(query, t);
    }
    frame();
  }
  try {
    for (const car of vehicles) Object.assign(car, { speed: 18, braking: true });
    move(); move();
    // The newest packet has released the pedal while the displayed one
    // is still braking. Both tracks should reach the displayed rear axle.
    for (const m of motion) {
      m.vehicle.z += .6; m.push(m.vehicle, t + 33);
      m.vehicle.z += .6; m.vehicle.braking = false; m.push(m.vehicle, t + 66);
      m.display(query, t + 33);
    }
    frame();
    t += 66;
    for (const car of vehicles) car.braking = true;
    assert.equal(marks.mesh.count, 4);
    const xs = [];
    const matrix = new THREE.Matrix4();
    for (let i = 0; i < 4; i++) {
      marks.mesh.getMatrixAt(i, matrix);
      xs[i] = +matrix.elements[12].toFixed(2);
    }
    assert.deepEqual(xs.sort((a, b) => a - b), [-.75, .75, 3.3, 4.7]);
    assert.equal(tracks(), 2);
    assert.ok(grassHeads.value.slice(0, 2).every(p => Math.abs(p.x) < 1 && p.w === 1));
    truck.speed = 0;
    move(12); move();
    assert.equal(marks.mesh.count, 4);
    v.y = 2;
    move(); move();
    v.y = 0;
    move();
    assert.equal(marks.mesh.count, 4);
    v.lifts[2] = .35;
    move();
    assert.equal(marks.mesh.count, 5);
    tracks();
    assert.ok(Math.abs(grassHeads.value[0].z - grassTails.value[0].z) < 1);
    v.lifts[2] = 0;
    for (const key of ['carried', 'stowed', 'broken', 'tipped']) {
      v[key] = true; move(); move();
      v[key] = false; move();
      assert.equal(marks.mesh.count, 5);
    }
    const mesh = marks.mesh;
    for (let i = 0; i < 260; i++) move();
    assert.equal(marks.mesh, mesh);
    assert.equal(mesh.count, marks.capacity);
    assert.equal(tracks(), 2);
    const span = grassHeads.value[0].z - grassTails.value[0].z;
    assert.ok(span > 6 && span <= 7);
    assert.equal(marks.tint.getW(0), 0);
    const samples = counts.ground, fresh = marks.tint.getW(mesh.count - 1);
    marks.draw(2.4);
    assert.equal(tracks(), 2);
    assert.ok(grassHeads.value[0].w > 0 && grassHeads.value[0].w < 1);
    marks.draw(4.6);
    assert.equal(tracks(), 0);
    const faded = marks.tint.getW(mesh.count - 1);
    assert.ok(faded > 0 && faded < fresh);
    marks.draw(3);
    assert.equal(counts.ground, samples);
    assert.equal(mesh.count, 0);
  } finally { dispose(); }
});
