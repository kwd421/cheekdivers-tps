import assert from 'node:assert/strict';
import test from 'node:test';
import { VEHICLES } from '../../dist/js/content/world/vehicles.js';
import { coastVehicle, driveVehicle } from '../../dist/js/rules/game/vehicle-drive.js';
import { rectContact } from '../../dist/js/engine/lib/geometry/rotated-rect.js';
import { vehicleWorld, DT } from './lib/vehicle-world.mjs';

const cruise = 70 / 3.6, cars = [VEHICLES.porter2Turret, VEHICLES.grandeur];
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const speed = v => Math.hypot(v.velocity.x, v.velocity.z);
const slip = v => wrap(v.yaw - Math.atan2(v.velocity.x, v.velocity.z));

// One real fixed-step physics world. The driver may sample it more or less
// often, just as the frame clock can run faster or slower than Jolt.
async function rig(spec, hz = 60, height) {
  const world = await vehicleWorld({ cars: [{ spec, at: [0, -180] }], size: 650, height });
  const [v] = world.vehicles;
  let elapsed = 0;
  function frame(x = 0, z = -1, handbrake = false, sprint = false) {
    elapsed += 60 / hz;
    while (elapsed >= 1) { world.step(); elapsed--; }
    driveVehicle(v, { x, z, handbrake, sprint }, 1 / hz);
    world.query.poseVehicle(v);
  }
  function reach(goal) {
    let ticks = 0;
    while (v.speed < goal && ticks++ < hz * 20) frame();
    assert.ok(v.speed >= goal);
    return ticks / hz;
  }
  for (let i = 0; i < hz / 2; i++) frame(0, 0, false, false);
  return { v, frame, reach, dispose: world.dispose };
}

async function stop(spec, space) {
  const { v, frame, reach, dispose } = await rig(spec);
  try {
    const launch = reach(1);
    reach(cruise);
    const z = v.z;
    let stopped, reverse;
    for (let i = 1; i <= 210; i++) {
      frame(0, space ? 0 : 1, space);
      if (!stopped && speed(v) < .25) stopped = { seconds: i * DT, metres: v.z - z };
      if (!reverse && v.speed < -.25) reverse = i * DT;
    }
    assert.ok(stopped && !v.events.includes("crash"));
    if (space) assert.ok(!reverse && speed(v) < .05 && v.braking);
    else assert.ok(reverse && v.speed < -2);
    return { ...stopped, reverse, launch };
  } finally { dispose(); }
}

async function corner(spec, hz, at, slide) {
  const { v, frame, reach, dispose } = await rig(spec, hz);
  try {
    reach(at);
    const from = v.yaw;
    let peak = 0, min = v.speed, response, sideways = 0;
    for (let i = 0; i < 2 * hz; i++) {
      frame(-1, -1, slide);
      assert.ok(v.body.springs.every(({ wheel }) => wheel.HasContact()));
      assert.ok(Math.abs(v.roll) < .15);
      // Track speed along the actual path. A sideways car's speed along
      // its nose falls with the cosine of slip even at constant velocity.
      min = Math.min(min, speed(v));
      peak = Math.max(peak, Math.abs(slip(v)));
      sideways += Math.abs(Math.sin(slip(v))) * speed(v) / hz;
      if (i + 1 === hz / 2) response = wrap(v.yaw - from);
    }
    const yaw = wrap(v.yaw - from);
    assert.ok(min > .85 * at && yaw > .5 && yaw < 2.7, JSON.stringify({ at, min, yaw, peak, hz }));
    // Countersteer, straighten, then let the wheels settle.
    for (let i = 0; i < hz / 2; i++) frame(1, -1, slide);
    assert.ok(wrap(v.yaw - from) < yaw && slip(v) < .05);
    for (let i = 0; i < hz; i++) frame();
    assert.ok(Math.abs(slip(v)) < .03 && Math.abs(v.steer) < .01 && !v.events.includes("crash"));
    return { peak, yaw, min, response, sideways };
  } finally { dispose(); }
}

for (const car of cars) {
  test(`${car.body}: head-on contact stays within five centimetres across impact frames`, async () => {
    // Offset the launch by fractions of one 60 Hz step to catch a nose that
    // levers up over the bottom edge of the bumper after the first contact.
    for (const offset of [.11, .43, .5, .67]) {
      const wall = { x: 0, z: 340, w: 40, d: .3, minY: 0, height: 3, kind: 'wall' };
      const world = await vehicleWorld({ cars: [{ spec: car, at: [0, -340 + offset] }], colliders: [wall], size: 720 });
      const [v] = world.vehicles;
      let peak = 0, depth = 0;
      try {
        for (let i = 0; i < 1600; i++) {
          world.step();
          driveVehicle(v, { x: 0, z: -1 }, DT);
          world.query.poseVehicle(v);
          peak = Math.max(peak, v.speed);
          const box = { x: v.x, z: v.z, w: car.w, d: car.d, angle: v.yaw };
          depth = Math.max(depth, rectContact(box, world.query.records[0])?.depth ?? 0);
        }
        assert.ok(peak > car.speed * .98 && v.z + car.d / 2 > wall.z - 1 && Math.abs(v.speed) < 2);
        assert.ok(depth < .05, `offset ${offset} m, depth ${depth} m`);
      } finally { world.dispose(); }
    }
  });

  test(`${car.body}: Shift does not drift, Space brakes then slides when steering`, async () => {
    for (const space of [true, false]) {
      const { v, frame, reach, dispose } = await rig(car);
      try {
        reach(25 / 3.6);
        for (let i = 0; i < 6; i++) frame(0, -1, space, !space);
        assert.equal(v.braking, space);
        for (let i = 0; i < 60; i++) frame(1, -1, space, !space);
        if (space) assert.ok(-slip(v) > .52 && -slip(v) < .7 && !v.braking);
        else assert.ok(!v.drift && v.body.tyres === car.arcade.road, JSON.stringify({slip:slip(v), drift:v.drift}));
        for (let i = 0; i < 15; i++) frame(-1);
        assert.ok(Math.abs(slip(v)) < .23);
        for (let i = 0; i < 30; i++) frame();
        assert.ok(Math.abs(slip(v)) < .03);
      } finally { dispose(); }
    }
  });

  test(`${car.body}: keep sliding on two or three wheels, no yaw assist in the air`, async () => {
    // The aligned metre grid keeps the sedan on three or four wheels
    // over mild bumps. Add a rough run so both chassis lose contact.
    const seen = new Set();
    for (const rise of [.18, .30]) {
      const bumps = (x, z) => rise * Math.sin(Math.max(0, z + 164) / 1.85) ** 2 * (1 + .4 * Math.sin(.8 * x));
      const { v, frame, reach, dispose } = await rig(car, 60, bumps);
      try {
        reach(40 / 3.6);
        for (let i = 0; i < 110; i++) {
          frame(-1, -1, true);
          const count = v.body.springs.filter(({ wheel }) => wheel.HasContact()).length;
          seen.add(count);
          assert.equal(v.body.tyres === car.arcade.drift, count >= 2);
          if (count < 2) assert.equal(v.body.yawRate, 0);
        }
      } finally { dispose(); }
    }
    for (const n of [1, 2, 3, 4]) assert.ok(seen.has(n), `no frame on ${n} wheels`);
  });

  test(`${car.body}: ordinary turns, short slides on both sides and a coasting slide are distinct`, async () => {
    for (const side of [-1, 1]) {
      const { v, frame, reach, dispose } = await rig(car);
      try {
        reach(40 / 3.6);
        for (let i = 0; i < 18; i++) frame(side, -1, true);
        assert.ok(-side * slip(v) > .26 && !v.braking, "rear slides out within .3s");
        for (let i = 0; i < 12; i++) frame(side, 0, true);
        assert.ok(-side * slip(v) > .32 && !v.braking, "lifting off the accelerator keeps the slide");
        for (let i = 0; i < 60; i++) frame();
        assert.ok(Math.abs(slip(v)) < .03 && v.body.yawRate === 0);
      } finally { dispose(); }
    }
  });

  test(`${car.body}: lifting W with Space held through the speed threshold never slams the brakes`, async () => {
    const { v, frame, reach, dispose } = await rig(car);
    try {
      reach(25 / 3.6);
      for (let i = 0; i < 60; i++) {
        frame(-1, 0, true);
        assert.equal(v.braking, false);
      }
      assert.ok(speed(v) > 4 && v.speed < car.arcade.driftFrom);
      frame(0, 0, true);
      assert.ok(v.braking && !v.body.yawRate, 'straightening with Space held brakes again');
    } finally { dispose(); }
  });

  test(`${car.body}: Space stops all wheels from 70 km/h and S waits before reverse`, async () => {
    const hard = await stop(car, true), back = await stop(car, false);
    assert.ok(hard.launch < .5 && hard.launch > .1);
    assert.ok(hard.metres > 10 && hard.metres < 23);
    assert.ok(hard.seconds > 1 && hard.seconds < 1.7);
    assert.ok(Math.abs(back.metres - hard.metres) < .5 && back.reverse - back.seconds > .2);
  });

  test(`${car.body}: powered slide, countersteer and recovery at different control rates`, async () => {
    const grip = await corner(car, 60, cruise, false), drift = await corner(car, 60, cruise, true);
    assert.ok(grip.response > .14 && grip.yaw > .65);
    assert.ok(grip.sideways < 1 && drift.sideways > 8);
    assert.ok(grip.peak < .08 && drift.peak > .52 && drift.peak < .70);
    for (const hz of [30, 120]) {
      const result = await corner(car, hz, cruise, true);
      assert.ok(Math.abs(result.yaw - drift.yaw) < .05 && Math.abs(result.peak - drift.peak) < .05);
    }
    for (const speed of [10, car.speed - 1]) {
      const slide = await corner(car, 60, speed, true);
      if (speed === 10) assert.ok(slide.peak > .4 && slide.peak < .60);
      else assert.ok(slide.peak > .23 && slide.peak < .4, JSON.stringify(slide));
    }
  });
}

test("all four tyres and brake torques reset on releasing Space, dismount and placement", async () => {
  const { v, frame, reach, dispose } = await rig(VEHICLES.porter2);
  const values = () => v.body.springs.map(({ settings: w }) => [w.mMaxBrakeTorque, w.mMaxHandBrakeTorque,
    w.mLongitudinalFriction.GetValue(.06), w.mLateralFriction.GetValue(3)]);
  try {
    coastVehicle(v, DT);
    const stock = values();
    reach(cruise);
    frame(-1, -1, true);
    const slide = values();
    assert.ok(slide[0][3] > stock[0][3] && slide[2][3] < stock[2][3]);
    frame(0, 0, true);
    assert.ok(values().every(([brake], i) => brake > stock[i][0]));
    frame(0, -1);
    assert.equal(v.body.tyres, v.spec.arcade.road);
    frame(-1, -1, true);
    coastVehicle(v, DT);
    assert.equal(v.body.yawRate, 0);
    assert.deepEqual(values(), stock);
    frame(-1, -1, true);
    v.body.system.place(v.body, v);
    assert.equal(v.body.yawRate, 0);
    assert.deepEqual(values(), stock);
  } finally { dispose(); }
});
