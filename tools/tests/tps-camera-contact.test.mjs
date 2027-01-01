// A worker can present one set of feet on two consecutive camera draws.
import assert from "node:assert/strict";
import test from "node:test";
import { Group } from "three";
import { InputState } from "../../dist/js/engine/game/input-state.js";
import { loadPhysics } from "../../dist/js/engine/physics.js";
import { createSimulation } from "../../dist/js/rules/simulation/create-simulation.js";
import { WorkerViewState } from "../../dist/js/rules/simulation/worker-state.js";
import { WorldQuery } from "../../dist/js/view/game/world-query.js";
import { VehicleMotion } from "../../dist/js/view/net/coop-prediction.js";
import { capturePlayerAim } from "../../dist/js/view/game/player-input.js";
import { intersectVolumeSegmentT, intersectVolumeRayDistance } from "../../dist/js/engine/lib/geometry/volume-query.js";
import { TpsCamera } from "../../dist/js/view/game/tps-camera.js";
import { VEHICLES } from "../../dist/js/content/world/vehicles.js";
import { SightQuery } from "../../dist/js/rules/game/sight.js";
import { solidPast } from "../../dist/js/rules/simulation/aim-ray.js";
import { reserveSupportCover } from "../../dist/js/rules/combat/support-cover.js";
import { vehicleWorld } from "./lib/vehicle-world.mjs";

globalThis.innerWidth = 1920;
globalThis.innerHeight = 1080;
const DEG = Math.PI / 180;

test("an aiming walker keeps its distance and clears its crown through a shoulder change and a trunk", () => {
  const spec = VEHICLES.bigwood, v = { x: 0, y: 0, z: 0, yaw: Math.PI, speed: 0, spec };
  const player = { vehicle: v, vehicleSeat: 0 }, input = new InputState();
  const render = { yaw: 0, camera: {}, target: { copy() {} }, updateCamera() {} };
  const tree = { kind: "tree", shape: "round", w: .85, x: -10, z: 3, minY: 0, maxY: 6 };
  const query = { nearby(x,z,r,out) { out.add(tree); } };
  const rig = new TpsCamera(render, { query });
  function draw(zoom, frames) {
    for (let i = 0; i < frames; i++) {
      rig.update(1/60, render, player, input);
      rig.updateZoom(render, input, zoom);
      assert.ok(rig.hand.y > spec.height, "the reticle clears the top of the suit");
      assert.ok(Math.abs(rig.reach - spec.walker.back) < .001);
    }
  }
  draw(0, 90);
  const before = rig.eye.clone(), wide = rig.fov;
  draw(1, 70);
  assert.ok(rig.fov < wide && before.distanceTo(rig.eye) < .01);
  // A quick tap can land entirely between two camera frames.
  input.keyDown(rig.n.shoulderKey);
  input.keyUp(rig.n.shoulderKey);
  draw(1, 90);
  assert.ok(rig.eye.x * before.x < 0);
  const shoulder = rig.eye.x;
  for (let i = 0; i <= 90; i++) {
    tree.x = shoulder - 3 + i/30;
    draw(1, 1);
    assert.ok(rig.hand.x - tree.x > tree.w/2, "pass the tree on the clear side");
  }
  assert.ok(rig.eye.x > shoulder);
});

test("the pitching machine stops an aiming ray but never shortens the shoulder arm", () => {
  const dynamic = [];
  reserveSupportCover({ id: "shoulder-random" }, { dynamic });
  const cage = dynamic.find(r => r.deployCall === "candyPitcher");
  const wall = { kind: "wall" };
  Object.assign(cage, { disabled:false });
  const owner = { ai: { sight: { traceSolid(_, __, {skip}) { return [cage,wall].find(r => !skip(r)); } } } };
  assert.equal(solidPast(owner)({},{}), cage);
  assert.equal(solidPast(owner,true)({},{}), wall);
});

test("the shoulder holds its clearance between foot samples at a bumper, wall, trunk and low rock", async t => {
  const spec = VEHICLES.porter2Turret;
  const colliders = [
    { x: -16, z: 0, w: 6, d: 4, minY: 0, height: 4, kind: "wall" },
    { x: 16, z: 0, w: .6, d: .6, minY: 0, height: 4, kind: "tree", shape: "round" },
    { x: 32, z: 0, w: 2, d: 2, minY: 0, height: 1, kind: "rock" },
  ];
  const world = await vehicleWorld({ cars: [{ spec, at: [0, 0] }], colliders, size: 100 });
  t.after(() => world.dispose());
  world.step();
  const sight = new SightQuery(world.query);
  const feet = { x: 0, y: 0, z: 0 }, player = { root: { position: feet } };
  const render = { yaw: 0, cameraDistance: 90, camera: {}, target: { copy() {} }, updateCamera() {} };
  const input = { pointer: { x: 960, y: 540 } }, solid = solidPast({ player, ai: { sight } });
  for (const physics of [world.raid, null]) {
    sight.physics = physics;
    for (const box of [{ ...spec, x: 0 }, ...colliders]) {
      const low = box.kind === "rock";
      for (const yaw of low ? [180] : [180, 5]) {
        const camera = new TpsCamera(render, { ground: () => 0, query: world.query, solid });
        camera.yaw = yaw * DEG;
        camera.pitch = (low ? -25 : 10) * DEG;
        let z, dz = 0;
        for (let i = 0; i <= 300; i++) {
          const time = Math.floor(i / 2) / 60;
          feet.x = box.x + (low ? -3.5 + time * 2.76 : 0);
          feet.z = box.d / 2 + (low ? .46 : Math.max(.46, 4 - time * 2.76));
          camera.update(1 / 120, render, player, input);
          camera.updateZoom(render, input, 0);
          const next = i ? camera.eye.z - z : 0;
          assert.ok(camera.reach > .20 && !solid(camera.hand, camera.eye));
          if (low) assert.ok(Math.abs(next) < .15, "see a low obstacle before the lens reaches it");
          else if (yaw === 5) assert.ok(camera.offset > .99, "do not fold a clear shoulder");
          else assert.ok(next * dz > -.00001, "no repeated push and pull along the wall");
          z = camera.eye.z;
          dz = next;
        }
      }
    }
    // Back against the parapet, looking up at the tower. A free shoulder
    // must not collapse onto the head when the wall shortens the boom.
    feet.x = -16; feet.z = 2.463;
    for (const side of [-1, 1]) {
      const sky = new TpsCamera(render, { ground: () => 0, query: world.query, solid });
      sky.side = side;
      sky.yaw = Math.PI + side * .057;
      for (let frame = 0; frame <= 60; frame++) {
        sky.pitch = -frame * DEG;
        sky.update(1 / 60, render, player, input);
        sky.updateZoom(render, input, 0);
        assert.ok(sky.eye.z > 2 && !solid(sky.hand, sky.eye), "the wall still stops the lens");
        if (frame >= 50) assert.ok(sky.offset * side > .78, "keep the centre clear of the head");
      }
    }
    // Dismount with the cab directly behind the lens. The post-exit view must
    // still contain the face, including a second render of the same pose.
    const rig = new TpsCamera(render, { ground: () => 0, query: world.query, solid });
    rig.yaw = -Math.PI / 2; rig.pitch = 12 * DEG;
    for (const vehicle of [null, world.vehicles[0], null]) {
      player.vehicle = vehicle; player.vehicleSeat = vehicle ? 0 : -1;
      feet.x = vehicle ? 0 : spec.w / 2 + 1.3; feet.z = vehicle ? 0 : spec.doors[0].exitZ;
      for (let i = 0; i < 120; i++) {
        rig.update(1 / 60, render, player, input);
        rig.updateZoom(render, input, 0);
      }
    }
    const angle = Math.atan2(rig.eye.y - 1.26, feet.x - rig.eye.x) - rig.pitch;
    assert.ok(Math.abs(angle) < .35 * rig.fov * DEG, "driver's head within the middle 70% of the frame");
    assert.ok(!solid({ ...feet, y: 1.26 }, rig.eye));
    // Cross the corner and slide past it. A lead point on the far face
    // must not swap the shoulder or let the cab cover the character.
    for (const yaw of [180, 199]) {
      const camera = new TpsCamera(render, { ground: () => 0, query: world.query, solid });
      camera.yaw = yaw * DEG;
      camera.pitch = (yaw === 180 ? 7 : 10) * DEG;
      let x;
      for (let i = 0; i <= 150; i++) {
        const time = i / 60;
        feet.x = yaw === 180 ? -.9 + 1.125 * time : -spec.w / 2 - 2.5 + 2.76 * time;
        feet.z = spec.d / 2 + (yaw === 180 ? Math.max(.46, 3.9 - 2.52 * time) : .46);
        camera.update(1 / 60, render, player, input);
        camera.updateZoom(render, input, 0);
        if (i && yaw === 180) assert.ok(Math.abs(camera.eye.x - x) < .08);
        assert.ok(!solid({ ...feet, y: 1.3 }, camera.eye));
        x = camera.eye.x;
      }
    }
    // Walk or back into the bumper. Let the movement solver slide the
    // feet past its corner, including repeated draws of one movement sample.
    for (const [yaw, x, hz, back] of [[22, -.6, 60], [0, -1.18, 120], [45, -1.18, 60, true], [-52, -.9, 60, true]]) {
      const camera = new TpsCamera(render, { ground: () => 0, query: world.query, solid });
      camera.yaw = yaw * DEG; camera.pitch = 10 * DEG;
      feet.x = x + Math.tan(camera.yaw) * 3.54; feet.z = spec.d / 2 + 4;
      const dx = -Math.sin(camera.yaw) * 2.76 / 60, dz = -Math.cos(camera.yaw) * 2.76 / 60;
      if (back) camera.yaw += Math.PI;
      let previous, movement;
      for (let i = 0; i < (back ? 3 : 2) * hz; i++) {
        if (i && i % (hz / 60) === 0) Object.assign(feet, world.query.resolveMove(feet, dx, dz, .46, 1.91));
        camera.update(1 / hz, render, player, input);
        camera.updateZoom(render, input, 0);
        const delta = camera.eye.clone().sub(previous ?? camera.eye);
        assert.ok(!movement || movement.dot(delta) > -.0001, "no centimetre-scale reversal");
        assert.ok(delta.length() * hz < 9 && !solid(camera.hand, camera.eye));
        assert.ok(!solid({ ...feet, y: 1.3 }, camera.eye));
        previous = camera.eye.clone(); movement = delta;
      }
    }
  }
});

test("the screen ray and boom in a worker mirror and a live world clear a rock's sloping edge", async t => {
  const angle = .67, c = Math.cos(angle), s = Math.sin(angle);
  const at = (x, y, z) => ({ x: 6 + x * c + z * s, y, z: -4 - x * s + z * c });
  const rock = { x: 6, z: -4, w: 4, d: 1, minY: .4, height: 3, angle, kind: "rock",
    triangles: new Float32Array([-2, -1.5, -.5, -2, 1.5, -.5, 2, -1.5, -.5,
      -2, -1.5, .5, 2, -1.5, .5, -2, 1.5, .5]) };
  const world = await vehicleWorld({ cars: [], colliders: [rock], size: 32 });
  t.after(() => world.dispose());
  const sight = new SightQuery(world.query), record = world.query.records[0];
  const input = { pointer: { x: 960, y: 540, inside: true } };
  for (const physics of [world.raid, null]) for (const x of [0, 1.65]) {
    sight.physics = physics;
    const clear = x > 0, origin = at(x, 1.75, 5), feet = at(x, 0, 3), direction = { x: -s, y: 0, z: -c };
    const player = { root: { position: feet }, viewFrame: { position: feet },
      view: { aimRay: () => ({ ...origin, dx: -s, dy: 0, dz: -c }) } };
    const aim = {}, mode = { player, players: [player], localPlayerIndex: 0, thirdPerson: true,
      commands: [{ aim }], input, ai: { sight } };
    capturePlayerAim(mode);
    const ray = intersectVolumeRayDistance(record, { origin, direction });
    assert.ok(clear ? ray === Infinity : Math.abs(ray - 4.5) < 1e-6);
    assert.equal(intersectVolumeSegmentT(record, origin, at(x, 1.75, 1), 0), null);
    const hit = intersectVolumeSegmentT(record, origin, at(x, 1.75, -3), 0);
    assert.ok(clear ? hit === null : Math.abs(hit * 8 - ray) < 1e-6);
    const render = { yaw: Math.PI + angle, cameraDistance: 90, camera: {}, target: { copy() {} }, updateCamera() {} };
    const camera = new TpsCamera(render, { ground: () => 0, query: world.query, solid: solidPast(mode) });
    const distance = Math.hypot(aim.x - origin.x, aim.z - origin.z);
    assert.ok(Math.abs(distance - Math.min(camera.n.aimReach, ray)) < .001);
    camera.pitch = 0;
    camera.update(1 / 60, render, player, input);
    assert.ok(Math.abs(camera.reach - (clear ? camera.n.distance : 2.5 - camera.n.radius)) < .001);
    Object.assign(camera.fall, { shot: true, elapsed: 0, angle: 0, lift: 0 });
    camera.place(render, 1 / 60);
    assert.equal(camera.fall.lift === 0, clear);
  }
});

test("a rock edge beside the shoulder cannot collapse the arm on approach or after stopping", async t => {
  const rock = { x: 2.5, z: 0, w: 3.5, d: .1, minY: 0, height: 4, kind: "rock",
    triangles: new Float32Array([-1.75,-2,0, 1.75,-2,0, 1.75,2,0, -1.75,-2,0, 1.75,2,0, -1.75,2,0]) };
  const world = await vehicleWorld({ cars: [], colliders: [rock], size: 32 });
  t.after(() => world.dispose());
  const sight = new SightQuery(world.query), feet = { x: 0, y: 0, z: 5 };
  const player = { root: { position: feet } }, solid = solidPast({ player, ai: { sight } });
  const render = { yaw: 60 * DEG, cameraDistance: 90, camera: {}, target: { copy() {} }, updateCamera() {} };
  const input = { pointer: { x: 960, y: 540 } };
  for (const physics of [world.raid, null]) {
    sight.physics = physics;
    const camera = new TpsCamera(render, { ground: () => 0, query: world.query, solid });
    camera.pitch = -10 * DEG;
    let previous;
    for (let i = 0; i < 240; i++) {
      feet.z = Math.max(.51, 5 - 2.76 * i / 60);
      camera.update(1 / 60, render, player, input);
      camera.updateZoom(render, input, 0);
      assert.ok(!previous || previous.distanceTo(camera.eye) < .25);
      assert.ok(!solid({ ...feet, y: 1.3 }, camera.eye) && !solid(camera.hand, camera.eye));
      previous = camera.eye.clone();
    }
  }
});

test("the camera, wheels and worker use the current fixed-step pair on a downhill drive", async () => {
  await loadPhysics();
  for (const spec of [VEHICLES.porter2Turret, VEHICLES.grandeur]) {
    const root = new Group(), mesh = new Group(), height = (x, z) => -.145 * z;
    mesh.userData.vehicle = spec;
    mesh.position.set(0, height(0, -60), -60);
    root.add(mesh);
    const map = { id: "shoulder-random", root, height, width: 260, depth: 260,
      spawn: { x: 0, z: -68 }, patrols: [], exits: [], loot: [], supportCalls: [] };
    const world = new WorldQuery(map), v = world.vehicles[0], sim = createSimulation({ map, world });
    try {
      await sim.ready;
      const worker = new WorkerViewState(sim), input = sim.commands[0];
      sim.runtime.stepIn(v);
      input.active = true; input.keys.add("KeyW");
      const render = { yaw: Math.PI, cameraDistance: 90, camera: {}, target: { copy() {} }, updateCamera() {} };
      const camera = new TpsCamera(render, { ground: height });
      const view = camera.viewSteps({ render, player: sim.player, input, commands: sim.commands, localPlayerIndex: 0, combat: sim.combat },
        { track: dt => camera.update(dt, render, sim.player, input, null, false, false, true), updateCamera() {} });
      const hz = [60, 30, 60, 90, 120, 55, 72, 65, 72, 80, 60, 120];
      let before, count = 0, slip = 0;
      for (let i = 0; i < 360; i++) {
        if (i === 240) { input.keys.add("Space"); input.keys.add("KeyA"); }
        if (i === 295) { input.keys.delete("KeyA"); input.keys.add("KeyD"); }
        if (i === 313) { input.keys.delete("KeyD"); input.keys.delete("Space"); }
        const yaw = camera.yaw;
        const dt = 1 / hz[i % hz.length];
        for (const _ of sim.steps(dt)) {
          for (const event of sim.events.records) {
            if (event.type === "game.track") view.track(dt);
            if (event.type === "game.vehicles") world.displayVehicles();
            if (event.type === "game.updateCamera") view.updateCamera();
          }
          sim.events.clear();
        }
        const z = mesh.matrixWorld.elements[14];
        if (i >= 240) {
          slip = Math.min(slip, camera.riding.slip);
          assert.ok(Math.abs(camera.yaw - yaw) / dt < 2, "countersteer without snapping the view");
        } else if (v.speed > 8) {
          const row = worker.fill().world.vehicles[0];
          assert.equal(row.z, z);
          assert.deepEqual(row.lifts, v.displayPose.lifts);
          assert.ok(Math.abs(camera.anchor.z - z) < 1e-6);
          assert.ok(Math.abs((z - before) / dt - v.body.vel[2]) < .5, "draw interval, not the preceding one");
          count++;
        }
        before = z;
      }
      assert.ok(count > 40);
      assert.ok(slip < -.1 && Math.abs(camera.riding.slip) < .05, "follow the actual slide and release");
      sim.runtime.stepOut(v);
      world.displayVehicles();
      assert.equal(mesh.matrixWorld.elements[14], v.z);
    } finally { sim.dispose(); }
  }
});

test("a guest draws a steady driving speed between uneven arrivals of 20 Hz samples", () => {
  const car = { spec: {}, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, steer: 0, speed: 20, occupied: true };
  const motion = new VehicleMotion(car, 6), query = { poseVehicleView() {} };
  const jitter = [0, 13, -8, 6, -9, 9, -6, 4];
  let packet = 0, z = 0;
  for (let frame = 0; frame < 240; frame++) {
    const now = frame * 1000 / 120;
    while (packet * 50 + jitter[packet % jitter.length] <= now) {
      car.z = packet;
      motion.push(car, packet * 50 + jitter[packet % jitter.length], packet / 20);
      packet++;
    }
    motion.display(query, now - 75);
    if (frame > 24) assert.ok(Math.abs((car.displayPose.z - z) * 120 - car.speed) < .5);
    z = car.displayPose.z;
  }
});

test("an uneven draw interval does not pump the driver's view on a steady grade", () => {
  for (const spec of [VEHICLES.porter2Turret, VEHICLES.grandeur]) for (const early of [false, true]) {
    const v = { spec, x: 0, y: 0, z: 0, pitch: Math.atan(.33), yaw: 0, speed: 19 };
    const player = { root: { position: v }, vehicle: v };
    const input = { pointer: { x: 960, y: 540 } };
    const render = { yaw: Math.PI, cameraDistance: 90, camera: {}, target: { copy() {} }, updateCamera() {} };
    const camera = new TpsCamera(render, { ground: (x, z) => -.33 * z });
    const view = camera.viewSteps({ render, player, input, commands: [{ pointer: {} }], localPlayerIndex: 0, combat: { input: {} } },
      { track: dt => camera.update(dt, render, player, input, null, false, false, true), updateCamera() {} });
    const move = seconds => { v.z += seconds * v.speed; v.y = -.33 * v.z; };
    for (let i = 0; i < 240; i++) {
      const dt = i < 180 ? 1 / [30, 120, 60, 90][i % 4] : 1 / 120;
      // On the final stretch the worker supplies a new position every other draw.
      const travel = i < 180 ? dt : i % 2 ? 0 : 2 * dt;
      if (early) move(travel);
      view.track(dt);
      if (!early) move(travel);
      view.updateCamera();
      if (i >= 120) assert.ok(Math.abs(camera.anchor.y - v.y - spec.height * camera.n.vehicle.look) < .001);
    }
    const y = camera.anchor.y;
    v.y += .25;
    view.track(1 / 60);
    assert.ok(camera.anchor.y > y && camera.anchor.y < y + .25, "vertical suspension travel stays damped");
  }
});

test("a grazing downhill view clears the road without a sudden zoom or seeing through a wall", () => {
  const ground = (x, z) => -.32 * Math.max(0, z);
  for (const spec of [VEHICLES.porter2Turret, VEHICLES.grandeur]) for (const early of [false, true]) {
    const v = { spec, x: 0, y: 0, z: -4, yaw: 0, speed: 20 };
    const player = { root: { position: v }, vehicle: v }, input = { pointer: { x: 960, y: 540 } };
    const render = { yaw: Math.PI, cameraDistance: 90, camera: {}, target: { copy() {} }, updateCamera() {} };
    const camera = new TpsCamera(render, { ground });
    const view = camera.viewSteps({ render, player, input, commands: [{ pointer: {} }], localPlayerIndex: 0, combat: { input: {} } },
      { track: dt => camera.update(dt, render, player, input, null, false, false, true), updateCamera() {} });
    const move = dt => { v.z += v.speed * dt; v.y = ground(0, v.z); };
    view.track(1 / 60); camera.pitch = 0;
    for (let i = 0; i < 60; i++) {
      const dt = 1 / [60, 30, 120, 90][i % 4], reach = camera.reach;
      if (early) move(dt);
      view.track(dt);
      if (!early) move(dt);
      view.updateCamera();
      assert.equal(camera.pitch, 0);
      assert.ok(camera.eye.y - ground(0, camera.eye.z) >= camera.n.radius - .001);
      assert.ok(Math.abs(camera.reach - reach) < .01, "keep the arm length as the ground rises behind");
    }
    camera.solid = (from, to) => from.z - to.z > 2.8 ? { t: 2.8 / (from.z - to.z) } : null;
    view.track(1 / 60);
    assert.ok(v.z - camera.eye.z <= 2.8 - camera.n.radius + .001);
  }
});
