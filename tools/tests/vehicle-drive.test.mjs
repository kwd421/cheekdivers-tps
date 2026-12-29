import { canonicalCode } from "../../dist/js/rules/settings/settings.js";
import { ViewEvents } from "../../dist/js/rules/simulation/view-events.js";
import { audioEvents } from "../../dist/js/rules/simulation/audio-events.js";
import { WorkerWire } from "../../dist/js/rules/simulation/worker-wire.js";
import { drainViewFrame } from "../../dist/js/view/game/view-events.js";
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SceneLook } from '../../dist/js/engine/core/scene-look.js';
import { finalizeStaticMatrices, fixedPlacementRevision } from '../../dist/js/engine/core/static-world.js';
import { vehicleRecord, driveVehicle, tickVehicle, shoveVehicle, availableSeat, vehicleEntryPoint } from '../../dist/js/rules/game/vehicle-drive.js';
import { vehiclePlan } from '../../dist/js/rules/game/vehicle-body.js';
import { rectContact } from '../../dist/js/engine/lib/geometry/rotated-rect.js';
import { rigVehicle, animateVehicles } from '../../dist/js/view/world/vehicle-rig.js';
import { VEHICLES } from '../../dist/js/content/world/vehicles.js';
import { vehicleRuntimeMethods } from '../../dist/js/rules/game/vehicle-runtime.js';
import { publishVehicleEvents, VEHICLE_EVENTS } from '../../dist/js/rules/game/vehicle-events.js';
import { VEHICLE_SOUNDS } from '../../dist/js/content/audio/vehicle-sounds.js';
import { vehicleWorld, DT as dt } from './lib/vehicle-world.mjs';

// Cars drive on their wheels in Jolt (rules/game/vehicle-body.js): what the
// data asks of them, and the rules around the body.
const spec = { ...VEHICLES.grandeur, hp: 100 };
const W = { x: 0, z: -1 }, S = { x: 0, z: 1 }, idle = { x: 0, z: 0 };
const inBox = (v, r) => rectContact({ x: v.x, z: v.z, w: v.spec.w, d: v.spec.d, angle: v.yaw }, r);
const wall = { x: 0, z: 200, w: 40, d: 0.3, minY: 0, height: 3, kind: 'wall' };
const drive = async (cars, colliders = [], height, size) => {
  const world = await vehicleWorld({ cars, colliders, height, size });
  const run = (v, command, frames, after = () => {}) => {
    for (let i = 0; i < frames; i++) {
      world.step();
      driveVehicle(v, command, dt);
      world.query.poseVehicle(v);
      after(i);
      v.events.length = 0; // published each frame (vehicle-events.js)
    }
  };
  return { ...world, run };
};

// No physics yet: it does not move (no other way to drive).
{
  const v = vehicleRecord(spec, 0, 0, 0, 0);
  assert.equal(driveVehicle(v, W, dt), 0);
  assert.equal(v.z, 0);
}

// The data as a Jolt vehicle: four wheels, two axles with a differential and
// an anti-roll bar each, the front ones steering at steer.max.
{
  const plan = vehiclePlan(spec);
  assert.equal(plan.wheels.length, 4);
  assert.equal(plan.antiRoll.length, 2);
  assert.equal(plan.differentials.length, 2);
  assert.deepEqual(plan.wheels.map(w => w.steer), [spec.steer.max, spec.steer.max, 0, 0]);
  assert.ok(plan.reverse[0] < 0, 'Jolt reverse ratios are negative');
}

// Four gears up and never hunting, each shift cutting the drive; the top
// speed and the time to it (12-15 s for the Grandeur since its speed doubled,
// 2026-12-19); the model follows the record; then into a wall ahead: it
// stops at its face (no overlap), loses its speed and takes damage.
{
  const far = { ...wall, z: 340 }; // a long run to its top speed (41.6 m/s)
  const { query, vehicles: [v], run, dispose } = await drive([{ spec, at: [0, -340] }], [far], undefined, 720);
  const mesh = query.vehicleViews.get(v);
  const hub = new THREE.Group();
  mesh.add(hub);
  hub.position.y = 1;
  const revision = fixedPlacementRevision();
  const history = [];
  let cut = 0, top = 0, toTop = null;
  run(v, W, 60 * 16, (i) => {
    // A support truck can arrive after map finalization. A preloaded
    // vehicle is finalized with a manual local matrix and a live world.
    if (i === 480) finalizeStaticMatrices(mesh, new Set([mesh]));
    assert.ok(Math.abs(mesh.matrixWorld.elements[14] - v.z) < 1e-6);
    assert.ok(Math.abs(hub.matrixWorld.elements[14] - v.z - mesh.matrixWorld.elements[6]) < 1e-6);
    if (history.at(-1) !== v.gear) history.push(v.gear);
    if (v.shifting > 0) cut++;
    top = Math.max(top, v.speed);
    if (toTop === null && v.speed >= spec.speed * 0.98) toTop = (i + 1) * dt;
  });
  assert.equal(fixedPlacementRevision(), revision, 'driving leaves the static ground receiver index reusable');
  assert.deepEqual(history, [1, 2, 3, 4], 'up through the gears, no hunting');
  assert.ok(cut > 0, 'an upshift holds the drive');
  assert.ok(Math.abs(top - spec.speed) < 0.3, `top speed ${top.toFixed(2)} as the data's ${spec.speed}`);
  assert.ok(toTop > 12 && toTop < 15, `to top speed in ${toTop.toFixed(2)} s`);
  assert.ok(Math.abs(mesh.getWorldPosition(new THREE.Vector3()).z - v.z) < 1e-6);
  assert.equal(query.canStand(0, -340), true, 'old parking spot must be clear');
  let blows = 0, deepest = 0;
  run(v, W, 420, () => {
    if (v.events.includes('crash')) blows++;
    deepest = Math.max(deepest, inBox(v, query.records[0])?.depth ?? 0);
  });
  // Jolt's contact slop (2 cm) and a 40 m/s blow sink it a few cm for a step.
  assert.ok(deepest < 0.05, `never in the wall: ${deepest.toFixed(3)} m deep at most`);
  assert.ok(v.z + spec.d / 2 > far.z - 1 && v.z + spec.d / 2 < far.z, `nose ${v.z + spec.d / 2} stopped at the wall`);
  assert.ok(Math.abs(v.speed) < 2, 'it lost its speed');
  assert.ok(blows >= 1, 'a crash');
  assert.ok(v.collider.hp < spec.hp, 'the crash hurt the car');
  dispose();
}

// Braking through zero, then reverse at the data's reverse speed; the brake
// lamps on while braking; let go, it coasts to a stop by itself.
{
  const { vehicles: [box], run } = await drive([{ spec, at: [0, 0] }]);
  run(box, W, 300);
  run(box, S, 1);
  assert.equal(box.braking, true);
  let stop = 0;
  run(box, S, 300, () => { if (box.speed > 0.05) stop++; });
  assert.ok(stop * dt < 2.5, `stopped in ${(stop * dt).toFixed(2)} s`);
  assert.equal(box.gear, -1);
  assert.ok(Math.abs(box.speed + spec.reverse) < 0.3, `reverse ${box.speed}`);
  run(box, idle, 200);
  assert.ok(Math.abs(box.speed) < 0.05, 'coasted to a stop');
}

// Steering: the wheels turn first, the nose follows (A turns left, +yaw);
// the handbrake slows it.
{
  const turn = async (handbrake) => {
    const { vehicles: [c], run } = await drive([{ spec, at: [0, 0] }]);
    run(c, W, 120);
    const from = c.yaw;
    run(c, { x: -1, z: -1, handbrake }, 60);
    return { c, turned: c.yaw - from };
  };
  const plain = await turn(false), sliding = await turn(true);
  assert.ok(plain.c.steer > 0 && plain.turned > 0.3, `A steers and turns left (${plain.turned.toFixed(2)})`);
  assert.ok(sliding.c.speed < plain.c.speed - 2, 'the handbrake slows it');
  // A car does not turn standing.
  const { vehicles: [still], run } = await drive([{ spec, at: [0, 0] }]);
  run(still, idle, 30); const at = still.yaw;
  run(still, { x: -1, z: 0 }, 60);
  assert.ok(Math.abs(still.yaw - at) < 0.01, 'a car does not turn on the spot');
}

// steer.turn (a creature): the body turns itself, on the spot as under way,
// and keeps its speed through the turn (its way turns with it).
{
  const creature = VEHICLES.speaki, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const { vehicles: [c], run } = await drive([{ spec: creature, at: [0, 0] }]);
  run(c, idle, 30); const x = c.x, z = c.z, at = c.yaw;
  run(c, { x: -1, z: 0 }, 60);
  const standing = wrap(c.yaw - at);
  assert.ok(standing > 2.6 && standing < 3.3, `A turns her left on the spot (${standing.toFixed(2)} rad in 1 s)`);
  assert.ok(Math.hypot(c.x - x, c.z - z) < 0.05, 'on the spot');
  run(c, { x: 1, z: 0 }, 90);
  assert.ok(wrap(c.yaw - at) < standing - 1, 'D turns her back');
  run(c, W, 150); const from = c.yaw;
  run(c, { x: -1, z: -1 }, 60);
  const going = wrap(c.yaw - from);
  assert.ok(going > 2.6 && going < 3.3, `under way too (${going.toFixed(2)} rad in 1 s)`);
  assert.ok(c.speed > creature.speed * 0.9 && Math.abs(c.roll) < 0.05, `keeps her speed (${c.speed.toFixed(2)}) upright`);
}

// A hard corner at full speed does not tip a truck (its weight sits low
// enough for its grip); laid on its side or roof it rolls back onto its
// wheels once it has lain there UPRIGHT.after s.
{
  const truck = VEHICLES.porter2;
  const { vehicles: [t], run, dispose } = await drive([{ spec: truck, at: [0, 0] }]);
  run(t, W, 480);
  let worst = 0;
  run(t, { x: -1, z: -1 }, 240, () => { worst = Math.max(worst, Math.abs(t.roll)); });
  run(t, { x: 1, z: -1 }, 240, () => { worst = Math.max(worst, Math.abs(t.roll)); });
  assert.ok(worst < 0.2, `full-lock corners at ${truck.speed} m/s keep it on its wheels (roll ${worst.toFixed(2)})`);
  dispose();
  for (const lay of [Math.PI / 2, Math.PI * 0.97]) {
    const { vehicles: [v], run: go, dispose: done } = await drive([{ spec: truck, at: [0, 0] }]);
    const { system, id } = v.body, J = system.J, q = new J.Quat(0, 0, Math.sin(lay / 2), Math.cos(lay / 2)), at = new J.RVec3(0, 1.2, 0);
    system.bi.SetPositionAndRotation(id, at, q, J.EActivation_Activate);
    J.destroy(q); J.destroy(at);
    let seen = 0, began = null;
    go(v, idle, 300, (i) => { seen = Math.max(seen, Math.abs(v.roll)); if (v.righting && began === null) began = i * dt; });
    assert.ok(seen > lay - 0.3, `it reads as laid over (${seen.toFixed(2)} rad, past 90° too)`);
    assert.ok(began > 1.9 && began < 2.3, `it starts to right itself after 2 s (${began})`);
    assert.ok(Math.abs(v.roll) < 0.05 && Math.abs(v.pitch) < 0.05 && !v.righting, `back on its wheels (${lay.toFixed(2)}: roll ${v.roll.toFixed(2)} pitch ${v.pitch.toFixed(2)} righting ${v.righting})`);
    assert.equal(v.collider.hp, truck.hp, 'righting itself does not hurt it');
    done();
  }
}

// Up a 20° hill that twists under it (as the third-person map's do) the
// truck keeps its wheels down and pulls from a stop: stiff anti-roll bars
// lifted a front and a rear wheel and it stalled 7 m up.
{
  const t = Math.tan(20 * Math.PI / 180), height = (x, z) => Math.max(0, z) * t
    + 0.2 * Math.sin(x * 0.9 + z * 0.3) * Math.sin(z * 0.6 - x * 0.2) * Math.min(1, Math.max(0, z) / 5);
  const { vehicles: [v], run, dispose } = await drive([{ spec: VEHICLES.porter2, at: [0, 10] }], [], height);
  v.engineOn = true;
  run(v, W, 60 * 12);
  assert.ok(v.z > 25, `up the twisting hill (${v.z.toFixed(1)} m in 12 s)`);
  dispose();
}

// On hills it rides its springs: the body pitches over the crests and
// lands again, and across a slope it rolls with the ground.
{
  const bumps = (x, z) => z > 10 ? 1.2 * Math.sin((z - 10) / 6) ** 2 : 0;
  const { vehicles: [v], run } = await drive([{ spec, at: [0, 0] }], [], bumps);
  let lowest = 0, highest = 0;
  run(v, W, 60 * 6, () => { lowest = Math.min(lowest, v.pitch); highest = Math.max(highest, v.pitch); });
  assert.ok(lowest < -0.1 && highest > 0.1, `pitched ${lowest.toFixed(2)}..${highest.toFixed(2)}`);
  assert.ok(Math.abs(v.roll) < 0.05 && v.z > 40, 'upright and on its way');
  const slope = await drive([{ spec, at: [0, 0] }], [], (x) => x * 0.15);
  slope.run(slope.vehicles[0], idle, 60);
  assert.ok(Math.abs(slope.vehicles[0].roll - Math.atan(0.15)) < 0.02, 'rolled with the slope');
  assert.ok(Math.abs(slope.vehicles[0].x) < 0.05, 'and parked on it');
}

// Doors swing open and shut; the starter runs out; 0 HP breaks it.
const d = vehicleRecord(spec, 0, 0, 0, 0);
d.collider = { hp: 5, disabled: false };
d.doorOpen[0] = 0.5;
for (let i = 0; i < 25; i++) tickVehicle(d, dt);
assert.equal(d.doors[0], 1);
for (let i = 0; i < 40; i++) tickVehicle(d, dt);
assert.equal(d.doors[0], 0);
d.collider.hp = 0; d.collider.disabled = true; d.engineOn = true;
tickVehicle(d, dt);
assert.equal(d.broken, true); assert.equal(d.engineOn, false);
assert.equal(d.collider.disabled, false, 'a wreck stays solid');

// The interaction point and the box rotate with the body on a banked road.
for (const car of [VEHICLES.grandeur, VEHICLES.porter2Turret]) {
  const v = vehicleRecord(car, -6, 3, 12, .91);
  v.pitch = -.14; v.roll = .13;
  for (const [i, seat] of car.seats.entries()) {
    const at = vehicleEntryPoint(v, seat, {});
    const side = seat.rear ? 0 : Math.sign(seat.entry[0]) * 1.18, back = seat.rear ? 1.18 : 0;
    const p = { x: at.x + side * Math.cos(v.yaw) - back * Math.sin(v.yaw), y: at.y - 1,
      z: at.z - side * Math.sin(v.yaw) - back * Math.cos(v.yaw) };
    assert.equal(availableSeat(v, p), i);
    assert.equal(availableSeat(v, { ...p, y: at.y + 3 }), -1);
    v.occupants[i] = {};
    assert.equal(availableSeat(v, p), -1);
    v.occupants[i] = null;
  }
}

// Getting in and out goes by the door: it opens, she passes, it shuts, then
// the engine starts; a car with no door has no wait.
const boardWith = (vspec, hidden = false) => {
  const car = vehicleRecord(vspec, 0, 0, 0, 0), log = [];
  car.collider = { hp: 100 };
  const rt = Object.assign({
    events: new ViewEvents(),
    player: { cancelPath() {}, look() {}, place() {}, view: { hide: (h) => {
      log.push(h);
      if (car.doors.length) assert.equal(car.doors[0], 1, 'through an open door');
    } } },
    input: { consume() {}, cancelButtons() {} }, ai: { enemies: [] }, query: { findStandable: (x, z) => ({ x, y: 0, z }) },
  }, vehicleRuntimeMethods);
  const step = () => { rt.board(dt); drainViewFrame(rt); tickVehicle(car, dt); };
  const frames = (until) => { let n = 0; for (; until() && n < 300; n++) step(); return n; };
  rt.enterVehicle(car);
  const opening = frames(() => rt.boarding && !rt.boarding.through);
  assert.deepEqual(log, [hidden]);
  assert.equal(car.engineOn, !rt.boarding, 'no engine until the door shuts');
  const shutting = frames(() => rt.boarding);
  assert.equal(car.engineOn, true); assert.equal(rt.driving, car);
  rt.leaveVehicle();
  assert.equal(car.engineOn, false);
  frames(() => rt.boarding && !rt.boarding.through && (assert.equal(rt.driving, car, 'still in while the door opens'), true));
  assert.deepEqual(log, [hidden, false]);
  frames(() => rt.boarding);
  assert.equal(rt.driving, null); assert.equal(rt.boarding, null);
  return opening + shutting;
};
assert.ok(boardWith(spec) >= 2 * spec.doors[0].seconds * 60 - 2, 'the door opens and shuts before she drives');
assert.ok(boardWith({ ...spec, seats: undefined, doors: undefined }, true) <= 2, 'closed cab, no door, no wait');

// The Grandeur's driver's door is a separate GLB part. Its front hinge
// must follow the body through a jolt, including on a preloaded model.
{
  const { readFileSync } = await import('node:fs');
  const raw = readFileSync(new URL('../../dist/assets/props/showcase/grandeur.glb', import.meta.url));
  const asset = JSON.parse(raw.toString('utf8', 20, 20 + raw.readUInt32LE(12)));
  const node = asset.nodes.find(n => n.name === spec.doors[0].node);
  const scene = new THREE.Scene(), group = new THREE.Group(), door = new THREE.Group(), body = new THREE.Group();
  door.name = node.name; door.position.fromArray(node.translation); body.name = spec.body;
  const wheel = new THREE.Object3D();
  wheel.name = spec.seats[0].steering;
  body.add(wheel);
  scene.add(group); group.add(door, body);
  group.rotation.set(.1, .9, -.15, 'YXZ');
  const car = group.userData.vehicleState = vehicleRecord(spec, 0, 0, 0, 0);
  rigVehicle(group, spec);
  finalizeStaticMatrices(group, new Set([group]));
  const hinge = new THREE.Vector3(...node.translation), local = new THREE.Matrix4();
  car.impact = 1;
  for (const progress of [0, .5, 1, .5, 0]) {
    car.doors[0] = progress;
    car.steer = progress - .5;
    animateVehicles(dt); scene.updateMatrixWorld(true);
    assert.ok(Math.abs(wheel.rotation.z + group.userData.rig.steer * 1.25) < 1e-6);
    assert.ok(Math.abs(wheel.matrix.elements[1] - Math.sin(wheel.rotation.z)) < 1e-6);
    local.copy(body.matrixWorld).invert().multiply(door.matrixWorld);
    assert.ok(new THREE.Vector3().setFromMatrixPosition(local).distanceTo(hinge) < 1e-6);
    const edge = new THREE.Vector3(0, 0, -1).applyMatrix4(local);
    assert.ok(Math.abs(edge.x - hinge.x - Math.sin(progress)) < 1e-6, 'swings outward on the hinge');
  }
  scene.clear(); animateVehicles(0);
}

// Under way the box is a trigger to characters: one in its path stays where
// it stands and is hit once, as it comes in. Stopped, the box is solid and
// one caught inside steps out; she does not push the car.
{
  const { query, vehicles: [car], run, step } = await drive([{ spec, at: [20, -40] }]);
  const hits = [];
  const enemy = { alive: true, position: { x: 20.3, y: 0, z: 6 }, moves: 0,
    place(x, y, z) { Object.assign(this.position, { x, y, z }); this.moves++; } };
  const rt = Object.assign({ ai: { enemies: [enemy] }, query, player: {},
    combat: { damage: { deal: (hit) => hits.push(hit) } } }, vehicleRuntimeMethods);
  run(car, W, 60 * 7, () => rt.touch(car));
  assert.ok(car.z > 12, `it drove through (${car.z})`);
  assert.equal(enemy.moves, 0, 'the character was not pushed');
  assert.equal(hits.length, 1, 'hit once, as it came in');
  assert.equal(hits[0].target, enemy);
  run(car, idle, 60 * 6, () => rt.touch(car));
  assert.ok(Math.abs(car.speed) < 0.05, 'stopped');
  // Stopped on top of someone: solid, and she steps out; the car stays put.
  enemy.position.x = car.x; enemy.position.z = car.z + 1;
  const parked = { x: car.x, z: car.z };
  rt.touch(car);
  run(car, idle, 30);
  assert.equal(car.collider.trigger, false);
  assert.ok(Math.hypot(car.x - parked.x, car.z - parked.z) < 0.02, 'not pushed');
  assert.equal(enemy.moves, 1, 'caught inside, she steps out');
  assert.equal(query.canStand(enemy.position.x, enemy.position.z), true);
  assert.equal(query.canStand(car.x, car.z), false, 'a stopped car is solid');
  assert.equal(hits.length, 1, 'no second hit');
}

// Events go out by name, once a frame, each with a sound entry. The engine
// starts once, when she is in; a car that breaks never starts again nor
// drives, though a later crash is still heard and the horn stays dead.
{
  const heard = [], keys = new Set();
  const { query, vehicles: [car], step } = await drive([{ spec: { ...spec, hp: 30, crash: { from: 5, damage: 10 } }, at: [0, 10] }],
    [{ x: 0, z: 60, w: 20, d: 0.3, minY: 0, height: 3, kind: 'wall' }]);
  const rt = Object.assign({ query,
    player: { cancelPath() {}, look() {}, place() {}, view: { hide() {} } },
    input: { consume() {}, cancelButtons() {}, isDown: (...codes) => codes.some((c) => keys.has(c)) },
    ai: { enemies: [], sounds: { emit() {} }, audio: { vehicle: (name) => heard.push(name), vehicleEngine() {} } },
    combat: { grenades: { explode() {} }, damage: { deal() {} } } }, vehicleRuntimeMethods);
  const frame = () => { step(); rt.boarding ? rt.board(dt) : rt.drive(dt); rt.tickVehicles(dt); };
  const starts = () => heard.filter((name) => name === 'start').length;
  rt.enterVehicle(car);
  for (let i = 0; i < 300 && rt.boarding; i++) frame();
  assert.equal(starts(), 1, 'one start once she is in');
  keys.add(canonicalCode("KeyT")); frame(); keys.clear();
  assert.equal(car.horn, false);
  keys.add(canonicalCode("KeyF")); frame(); frame();
  assert.equal(car.horn, true);
  keys.clear(); frame();
  assert.deepEqual(heard.filter(s => s.startsWith("horn")), ["hornOn","hornOff"]);
  keys.add('KeyW');
  for (let i = 0; i < 1200 && !car.broken; i++) {
    frame();
    // Back off the wall and at it again.
    if (Math.abs(car.speed) < 0.05 && car.z > 50) car.body.system.place(car.body, { x: 0, y: 0, z: 20, yaw: 0 });
  }
  assert.ok(car.broken && heard.includes('crash') && heard.at(-1) === 'broken', `crashed until broken (${heard})`);
  for (let i = 0; i < 120; i++) frame();
  assert.ok(Math.abs(car.speed) < 0.3, 'a broken car does not drive');
  const after = heard.length;
  keys.add('KeyT');
  car.body.system.place(car.body, { x: 0, y: 0, z: 50, yaw: 0 });
  shoveVehicle(car, 0, spec.mass * 10); // shoved at the wall
  for (let i = 0; i < 60; i++) frame();
  assert.ok(heard.slice(after).includes('crash'), 'a crash after breaking is heard');
  assert.equal(starts(), 1, 'no start after breaking');
  assert.ok(!heard.slice(after).includes('hornOn'), 'no horn on a broken car');
  assert.equal(car.events.length, 0, 'published and cleared');
  for (const name of VEHICLE_EVENTS) assert.ok(VEHICLE_SOUNDS.car.events[name], `${name} has a sound entry`);
  assert.ok(heard.every((name) => VEHICLE_EVENTS.includes(name)));
}

// The sound set ID survives pooled event reuse and reaches the same view in both modes.
for (const worker of [false, true]) {
  const events = new ViewEvents(), audio = audioEvents(events);
  const writer = new WorkerWire(), reader = new WorkerWire();
  const heard = [];
  const mode = { events: new ViewEvents(), ai: { audioView: {
    vehicle: (name, detail) => heard.push([name, detail.vehicle]),
    vehicleEngine: (detail) => heard.push(['engine', detail.vehicle]),
  } } };
  const frame = (v, name) => {
    v.events.push(name);
    publishVehicleEvents(audio, [v]);
    const records = worker ? reader.decode(writer.encode({ records: events.records }), writer.added).records : events.records;
    mode.events.records.push(...records);
    drainViewFrame(mode);
    events.clear();
  };
  const car = vehicleRecord({ ...spec, startIdle: 2 }, 0, 0, 0, 0);
  car.engineOn = true;
  frame(car, 'start');
  car.engineOn = false;
  frame(car, 'stop');
  const mount = vehicleRecord(VEHICLES.speaki, 0, 0, 0, 0);
  mount.engineOn = true;
  frame(mount, 'start');
  assert.deepEqual(heard.map(([name, v]) => [name, v.spec.sounds, v.spec.startIdle]), [
    ['start', 'car', 2], ['engine', 'car', 2], ['stop', 'car', 2],
    ['start', 'speaki', undefined], ['engine', 'speaki', undefined],
  ]);
  assert.equal(heard[0][1], heard[1][1]);
  assert.equal(heard[0][1], heard[2][1]);
  assert.equal(heard[3][1], heard[4][1]);
  assert.notEqual(heard[0][1], heard[3][1]);
}

// The GLB's paint is shared. Both an early rig and a late model slot
// must retain the scene shader that was drawn behind the loading shield.
{
  const scene = new THREE.Scene(), look = new SceneLook();
  const paint = new THREE.MeshToonMaterial({ color: 0xe09c56 }), base = paint.color.clone();
  paint.userData.shared = true;
  paint.customProgramCacheKey = () => 'test-paint';
  const truck = () => {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(undefined, paint), new THREE.Mesh(undefined, paint));
    group.userData.vehicleState = vehicleRecord(spec, 0, 0, 0, 0);
    scene.add(group);
    rigVehicle(group, spec);
    return group;
  };
  const a = truck();
  look.configure({ midtones: 0, shadows: 0, highlights: 0, strength: 0, saturation: 1,
    haze: { opacity: 0, color: 0 } }, scene);
  const b = truck();
  look.apply(b);
  const mat = a.children[0].material, key = mat.customProgramCacheKey(), version = mat.version;
  assert.match(key, /test-paint.*scene-look/);
  for (const broken of [true, false, true]) {
    a.userData.vehicleState.broken = broken;
    animateVehicles(dt);
    assert.equal(a.children[0].material, mat);
    assert.equal(a.children[1].material, mat);
    assert.equal(mat.customProgramCacheKey(), key);
    assert.equal(mat.version, version);
    assert.ok(mat.color.equals(base.clone().multiplyScalar(broken ? .35 : 1)));
    assert.ok(b.children[0].material.color.equals(base) && paint.color.equals(base));
  }
  look.configure(null);
  scene.clear();
}

// The rig: any group carrying the model rolls its wheels by how far it
// moved and steers them by how it turned, with no rules record at all
// (an enemy pattern's hazard).
const model = new THREE.Group(), scene = new THREE.Scene();
for (const w of spec.wheels) {
  const node = new THREE.Mesh(new THREE.CylinderGeometry(w.radius, w.radius, 0.2), new THREE.MeshBasicMaterial());
  node.name = w.node;
  node.position.set(...w.at);
  model.add(node);
}
scene.add(model);
rigVehicle(model, spec);
const wheel = model.getObjectByName('wheel_fl'), rear = model.getObjectByName('wheel_rl');
animateVehicles(dt);
for (let i = 0; i < 30; i++) { model.position.z += 0.1; animateVehicles(dt); }
assert.ok(Math.abs(wheel.rotation.x - 3 / spec.wheels[0].radius) < 1e-6, 'rolled 3 m');
// Faster, a frame turns it at most 0.3 of its rim's repeat (never seeming to stop or turn back).
const slow = wheel.rotation.x;
model.position.z += 1; animateVehicles(dt);
assert.ok(Math.abs(wheel.rotation.x - slow - 0.3 * 2 * Math.PI / spec.spokes) < 1e-6, 'capped');
for (let i = 0; i < 30; i++) {
  model.rotation.y += 0.01;
  model.position.x += Math.sin(model.rotation.y) * 0.2;
  model.position.z += Math.cos(model.rotation.y) * 0.2;
  animateVehicles(dt);
}
assert.ok(wheel.rotation.y > 0.05, 'front wheels steer into a left turn');
assert.equal(rear.rotation.y, 0, 'rear wheels do not steer');
model.position.set(500, 0, 500);
const before = wheel.rotation.x;
animateVehicles(dt);
assert.equal(wheel.rotation.x, before, 'a jump to a new place does not spin the wheels');
console.log('vehicle drive (Jolt): gears, top speed, wall crash, brakes, reverse, coast, steering, creature turn, no tipping, righting, twisting hill, handbrake, hills, doors, boarding, hit and run, HP, events, rig passed');
