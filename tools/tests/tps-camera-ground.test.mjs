import assert from "node:assert/strict";
import { test } from "node:test";
globalThis.innerWidth = 1920; globalThis.innerHeight = 1080;
const { TpsCamera } = await import("../../dist/js/view/game/tps-camera.js");
const { TPS_CAMERA: N } = await import("../../dist/js/content/camera/tps.js");

// The third-person arm over the drawn ground (docs/tps-camera.md). No solid is
// given: the ground alone holds the camera here.
const DEG = Math.PI / 180, DT = 1 / 60;
test("a guest aim update cannot turn fresh locked counts into a backward kick", async () => {
  const { InputState } = await import("../../dist/js/engine/game/input-state.js");
  const { applyAimPointer } = await import("../../dist/js/view/game/player-input.js");
  const cx = innerWidth / 2, cy = innerHeight / 2, input = new InputState(cx, cy);
  const command = { pointer: { x: cx, y: cy }, aimPointer: { x: cx + 1, y: cy - 2 } };
  const camera = new TpsCamera({ yaw: 0, cameraDistance: 90 });
  const mode = { input, commands: [command], localPlayerIndex: 0, thirdPerson: true, replayInput: true,
    aimFollowCamera: camera, combat: { aim: {} } };
  camera.fov = camera.n.fov;
  camera.smoothLook = false;
  input.active = input.locked = true;
  input.buttonDown(0);
  for (let i = 1; i <= 9; i++) {
    input.moveLocked(4, 0, innerWidth, innerHeight);
    if (i % 3 === 0) applyAimPointer(mode);
    camera.look(null, input, false, false, DT);
    assert.ok(Math.abs(camera.yaw + i * 4 * camera.mouseGain()) < 1e-10);
  }
  assert.equal(input.aimPointer, command.aimPointer);
  // An aim update received while unlocked must not kick on the next lock.
  input.locked = false;
  const before = camera.pitch;
  mode.combat.aim = { anglesKick: true, recoilPitch: DEG, recoilYaw: 0 };
  applyAimPointer(mode);
  input.locked = true;
  applyAimPointer(mode);
  assert.equal(camera.pitch, before);
  // Local rules can still push the camera with the gun. The top-down
  // guest retains its ordinary pointer, too.
  for (const [thirdPerson, replayInput] of [[true, false], [false, true]]) {
    command.pointer.y = cy - 3;
    applyAimPointer({ ...mode, thirdPerson, replayInput });
    assert.equal(input.pointer.y, cy - 3);
    const pitch = camera.pitch;
    camera.look(null, input, false, false, DT);
    assert.ok(camera.pitch < pitch);
  }
});
const makeRig = (ground, pitch, yaw = 0) => {
  const render = { yaw, cameraDistance: 90, camera: {}, target: { copy() {} }, updateCamera() {} };
  const camera = new TpsCamera(render, { ground }), feet = { x: 0, y: ground(0, 0), z: 0 };
  camera.yaw = yaw; camera.pitch = pitch * DEG;
  const player = { root: { position: feet }, crouched: false, sprinting: false, moving: true };
  const input = { pointer: { x: 960, y: 540 }, keys: new Set() };
  const frame = (x = feet.x, z = feet.z) => { feet.x = x; feet.z = z; feet.y = ground(x, z); camera.update(DT, render, player, input, null); return camera.reach; };
  // The camera: `reach` m behind the hand on the line through the screen's centre.
  const eye = () => { const c = Math.cos(camera.pitch), r = camera.reach, h = camera.hand;
    return { x: h.x + Math.sin(yaw) * c * r, y: h.y + Math.sin(camera.pitch) * r, z: h.z + Math.cos(yaw) * c * r }; };
  return { camera, render, player, feet, frame, eye, input, settle: () => { for (let i = 0; i < 240; i++) frame(); } };
};

test("a sortie keeps its lock through the first draw and discards only loading motion", async () => {
  const { GameInput } = await import("../../dist/js/view/game/input.js");
  const win = globalThis.window, doc = globalThis.document;
  globalThis.window = globalThis.document = new EventTarget();
  class Input extends GameInput {
    initializePolicy() { this.haptics = { stop() {} }; this.callHeld = false; }
  }
  try {
    for (const movedUnderShield of [false, true]) {
      let exits = 0;
      const canvas = document.pointerLockElement = {};
      document.exitPointerLock = () => { exits++; document.pointerLockElement = null; };
      const { camera, render, player } = makeRig(() => 0, 10);
      const input = new Input(canvas);
      const warp = { movementX: 250, movementY: -75 };
      try {
        input.active = false;
        camera.prepareDraw({ render, player, input });
        assert.equal(exits, 0);
        assert.ok(camera.placed && input.locked && input.centredPointer);
        if (movedUnderShield) {
          input.move(warp);
          input.move({ movementX: 60, movementY: 12 });
        }
        input.resetInput(true);
        input.active = true;
        camera.update(DT, render, player, input, null);
        assert.equal(camera.yaw, 0);
        assert.equal(camera.pitch, 10 * DEG);
        if (!movedUnderShield) input.move(warp);
        input.move({ movementX: 2, movementY: 1 });
        assert.deepEqual(input.lockedCounts, { x: 2, y: 1 });
        camera.update(DT, render, player, input, null);
        assert.ok(camera.yaw < 0 && camera.pitch > 10 * DEG);
        assert.equal(exits, 0);
        player.dead = true;
        input.active = false;
        input.resetInput(true);
        input.down({ code: "ControlLeft", ctrlKey: true });
        input.down({ code: "ArrowUp", ctrlKey: true });
        assert.equal(input.callHeld, false, "no call while waiting");
        camera.update(DT, render, player, input, null);
        assert.equal(exits, 0, "a waiting rider keeps the sortie lock");
        player.dead = false;
        input.active = true;
        camera.update(DT, render, player, input, null);
        assert.equal(exits, 0, "no second click to aim after redeploying");
        camera.update(DT, render, player, input, null, true);
        assert.equal(exits, 1);
      } finally { input.dispose(); }
    }
  } finally { globalThis.window = win; globalThis.document = doc; }
});
test("Esc closes once, including a quick second press, a late lock and a fall under the menu", async t => {
  const { GameInput } = await import("../../dist/js/view/game/input.js");
  const { PauseMenu } = await import("../../dist/js/ui/game/pause-menu.js");
  const win = globalThis.window, doc = globalThis.document;
  const activation = Object.getOwnPropertyDescriptor(navigator, "userActivation");
  const element = () => ({ children: [], dataset: {}, querySelector: element, remove() {},
    append(child) { this.children.push(child); this.lastChild = child; } });
  globalThis.window = new EventTarget();
  globalThis.document = Object.assign(new EventTarget(), { createElement: element, body: element() });
  Object.defineProperty(navigator, "userActivation", { configurable: true, value: { isActive: true } });
  t.after(() => {
    globalThis.window = win; globalThis.document = doc;
    if (activation) Object.defineProperty(navigator, "userActivation", activation);
    else delete navigator.userActivation;
  });
  class Input extends GameInput {
    initializePolicy() { this.haptics = { stop() {}, onChange() {} }; this.callHeld = false; }
  }
  let requests = 0;
  const canvas = document.pointerLockElement = { requestPointerLock() { requests++; } };
  document.exitPointerLock = () => { document.pointerLockElement = null; };
  const input = new Input(canvas);
  input.active = true;
  const mode = { input, player: {}, mission: {}, inventory: { ui: {} }, sendRuleCommand() {},
    combat: { ai: { audioView: { hold() {} } } } };
  const menu = new PauseMenu(mode);
  input.onLockLost = () => menu.open();
  const change = target => {
    document.pointerLockElement = target;
    document.dispatchEvent(new Event("pointerlockchange"));
  };
  const key = (type, repeat = false) => Object.assign(new Event(type, { cancelable: true }), { code: "Escape", repeat });
  const up = () => window.dispatchEvent(key("keyup")), down = () => window.dispatchEvent(key("keydown"));
  try {
    const queued = key("keydown");
    change(null);
    window.dispatchEvent(queued);
    assert.ok(mode.paused && menu.menu.opened);
    up(); down();
    assert.ok(!mode.paused && input.active);
    input.holdLock(true);
    assert.equal(requests, 0, "wait until the closing key is released");
    window.dispatchEvent(key("keydown", true));
    change(canvas); // a late grant, then the release it triggers
    assert.equal(document.pointerLockElement, null);
    change(null);
    assert.ok(!mode.paused);
    up();
    input.holdLock(true);
    assert.equal(requests, 1);
    change(canvas);
    assert.ok(input.locked);
    mode.coop = true;
    down(); change(null); up(); // key delivered first, programmatic release second
    assert.ok(mode.paused);
    mode.player.dead = true;
    down(); up();
    assert.ok(!mode.paused && !input.active && !menu.menu.opened);
    change(canvas); // a grant while the rider still has no controls
    mode.player.dead = false;
    input.active = true;
    input.holdLock(true);
    assert.ok(input.locked && !mode.paused, "on return use an existing lock without a second click");
    assert.equal(requests, 1);
  } finally { menu.dispose(); input.dispose(); }
});

const seen = (ground, from, to) => {
  for (let i = 1; i < 200; i++) { const t = i / 200, x = from.x + (to.x - from.x) * t, z = from.z + (to.z - from.z) * t;
    if (ground(x, z) > from.y + (to.y - from.y) * t) return false; }
  return true;
};

test("on a slope going up, down or sideways the camera stays the radius over the ground and sees her", () => {
  const slope = 0.9;
  // yaw 0: the camera is on +z of her, looking towards -z.
  for (const [name, ground] of [["up", (x, z) => -slope * z], ["down", (x, z) => slope * z], ["right side up", x => slope * x], ["left side up", x => -slope * x]])
    for (const pitch of [-20, 0, 12, 40]) {
      const rig = makeRig(ground, pitch); rig.settle();
      const eye = rig.eye(), where = `${name}, pitch ${pitch}`;
      assert.ok(eye.y - ground(eye.x, eye.z) >= N.radius - 0.02, `${where}: ${(eye.y - ground(eye.x, eye.z)).toFixed(2)} m over the ground`);
      assert.ok(seen(ground, eye, { x: 0, y: rig.feet.y + N.bodySeen, z: 0 }), `${where}: she shows`);
    }
});

test("a crest between a low camera and her brings the camera in, eased, on its own line", () => {
  // A ridge 1 m high across the way, 1.5 m behind her; the ground behind it is low enough for the whole arm.
  const ground = (x, z) => 1.0 * Math.exp(-((z - 1.5) ** 2) / 0.08) - Math.max(0, z - 1.7) * 0.6;
  const rig = makeRig(ground, -4), knee = { x: 0, y: N.bodySeen, z: 0 };
  const { hand } = rig.camera; rig.frame();
  const line = { ...hand }, first = rig.camera.reach;
  assert.ok(!seen(ground, { x: hand.x, y: hand.y - Math.sin(4 * DEG) * N.distance, z: hand.z + N.distance }, knee), "the ridge hides her from the whole arm");
  assert.ok(N.distance - first < 0.6, `not at once (${first.toFixed(2)} m after one frame)`);
  rig.settle();
  assert.ok(rig.camera.reach < N.distance - 0.2 && rig.camera.reach > N.minDistance, `in past the ridge (${rig.camera.reach.toFixed(2)} m)`);
  assert.ok(seen(ground, rig.eye(), knee), "she shows");
  assert.deepEqual([hand.x, hand.y, hand.z].map(v => v.toFixed(4)), [line.x, line.y, line.z].map(v => v.toFixed(4)), "the line through the screen's centre has not moved");
});

test("the anchor eases a stride but starts at the new site after an abrupt placement", () => {
  const { camera, frame } = makeRig(x => x > 100 ? 12 : 0, 10);
  frame();
  frame(.12);
  assert.ok(camera.anchor.x > 0 && camera.anchor.x < .12);
  camera.clear = .4;
  frame(327, 12);
  assert.deepEqual(camera.anchor.toArray(), [327, 12 + N.pivot, 12]);
  assert.equal(camera.reach, N.distance);
  frame(327, 12.1);
  assert.ok(camera.anchor.z > 12 && camera.anchor.z < 12.1);
});

test("running over small bumps the arm does not move", () => {
  const ground = (x, z) => 0.15 * Math.sin(z * 2.1) + 0.1 * Math.sin(x * 3 + z);
  for (const [pitch, most] of [[12, 0], [0, 0], [-10, 0.05]]) {
    const rig = makeRig(ground, pitch); rig.settle();
    let last = rig.camera.reach, jump = 0;
    for (let i = 0; i < 600; i++) { const reach = rig.frame(0, -i * 5 * DT); jump = Math.max(jump, Math.abs(reach - last)); last = reach; }
    assert.ok(jump <= most + 1e-9, `pitch ${pitch}: ${jump.toFixed(3)} m in one frame`);
  }
});

test("at the wheel: widen with speed, keep manual view until the driver requests alignment", async () => {
  const { VEHICLES } = await import("../../dist/js/content/world/vehicles.js");
  const V = N.vehicle, flat = () => 0;
  const ride = (spec, speed, yaw = 0) => {
    const rig = makeRig(flat, 5, 0.3), car = { spec, x: 0, y: 0, z: 0, yaw, speed };
    const player = { root: { position: rig.feet }, vehicle: car, crouched: false };
    const render = { yaw: 0, cameraDistance: 90, camera: {}, target: { copy() {} }, updateCamera() {} };
    const input = { pointer: { x: 960, y: 540 }, keys: new Set(), lockedCounts: { x: 0, y: 0 } };
    const step = (n) => { for (let i = 0; i < n; i++) rig.camera.update(DT, render, player, input, null); };
    return { camera: rig.camera, input, step, car };
  };
  for (const kind of ["grandeur", "porter2"]) {
    const car = VEHICLES[kind], at = ride(car, 0);
    at.step(240);
    // Its back spans `fill` of the width (a camera without a shape: 16:9),
    // the car a little less: it is at the minimum distance.
    const up = V.up * car.d, back = Math.sqrt(at.camera.reach ** 2 - up ** 2);
    const tilt = at.camera.pitch, depth = (back - car.d / 2) * Math.cos(tilt) + (up - car.height / 2) * Math.sin(tilt);
    const share = car.w / (2 * depth * Math.tan((N.fov + V.fov) * DEG / 2) * 16 / 9);
    assert.ok(Math.abs(share - V.fill) < 0.005 || (Math.abs(back - V.minBack) < 0.01 && share < V.fill), `a car: ${at.camera.reach.toFixed(2)} m out, ${share.toFixed(3)} of the width`);
    assert.ok(Math.abs(at.camera.pitch - Math.atan2(up - car.height * V.look, back)) < 0.01, "looking down at it");
    assert.ok(Math.abs(Math.atan2(Math.sin(at.camera.yaw - Math.PI), Math.cos(at.camera.yaw - Math.PI))) < 0.01, "behind its heading");
    assert.ok(Math.abs(at.camera.fov - ((N.fov) + V.fov)) < 0.01, "wider than on foot");
  }
  const car = VEHICLES.grandeur, at = ride(car, 0); at.step(240);
  const small = ride(VEHICLES.speaki, 0); small.step(240);
  assert.ok(small.camera.reach >= Math.hypot(V.minBack, V.minUp) - 0.01, "a small mount: no closer than the minimum");
  const fast = ride(car, car.speed); fast.step(240);
  assert.ok(fast.camera.reach > at.camera.reach * 1.09 && fast.camera.fov > at.camera.fov + V.speedFov * 0.95, "farther and wider at top speed");
  for (const speed of [0, 5, car.speed, -3]) {
    const look = ride(car, speed); look.step(240);
    look.camera.yaw += 1; look.camera.pitch = .13;
    const away = look.camera.yaw;
    look.step(600);
    assert.equal(look.camera.yaw, away);
    assert.equal(look.camera.pitch, .13);
    look.input.keys.add(N.shoulderKey); look.step(1); look.input.keys.clear(); look.step(120);
    assert.ok(Math.abs(look.camera.yaw - Math.PI) < .005);
    assert.equal(look.camera.side, 1);
  }
});

test("boarding and exit ease the arm, shoulder and lens together at 30–120 Hz", async () => {
  const { VEHICLES } = await import("../../dist/js/content/world/vehicles.js");
  for (const hz of [30, 60, 120]) {
    const { camera, render, feet, player, settle } = makeRig(() => 0, 12, Math.PI);
    const v = { spec: VEHICLES.porter2Turret, x: 0, y: 0, z: 0, yaw: 0, speed: 0 };
    const step = () => camera.update(1 / hz, render, player, { keys: new Set(), pointer: {} });
    feet.x = 1.4;
    settle();
    for (const riding of [true, false]) {
      player.vehicle = riding ? v : null;
      for (let i = 0; i < hz; i++) {
        const arm = camera.reach, fov = camera.fov, hand = camera.hand.x;
        step();
        assert.ok(Math.abs(fov - camera.fov) * hz < 32 && Math.abs(arm - camera.reach) * hz < 7);
        assert.ok(Math.abs(hand - camera.hand.x) * hz < 5, "no one-frame shoulder flip");
      }
      assert.equal(camera.fov, N.fov + (riding ? N.vehicle.fov : 0));
    }
    v.x = 70;
    player.vehicle = v;
    step();
    assert.equal(camera.anchor.x, v.x, "never blend across a respawn");
    assert.equal(camera.fov, N.fov + N.vehicle.fov);
  }
});

test("exiting an actual truck clears its door, including a network zoom before tracking", async () => {
  const { vehicleWorld } = await import("./lib/vehicle-world.mjs");
  const { VEHICLES } = await import("../../dist/js/content/world/vehicles.js");
  const { solidPast } = await import("../../dist/js/rules/simulation/aim-ray.js");
  const { SightQuery } = await import("../../dist/js/rules/game/sight.js");
  const world = await vehicleWorld({ cars: [{ spec: VEHICLES.porter2Turret, at: [0, 0] }] });
  try {
    const v = world.vehicles[0], sight = new SightQuery(world.query);
    sight.physics = world.raid;
    world.step();
    for (const yaw of [0, Math.PI, Math.PI / 2, -Math.PI / 2]) {
      const rig = makeRig(() => 0, 15, yaw), { camera, player, render, feet } = rig;
      camera.solid = solidPast({ player, ai: { sight } });
      feet.x = 1.79;
      rig.settle();
      for (const enter of [true, false]) {
        player.vehicle = enter ? v : null;
        feet.x = enter ? 0 : v.spec.w / 2 + .6;
        let eye = rig.eye();
        camera.updateZoom(render, {}, 0);
        for (let i = 0; i < 100; i++) {
          rig.frame();
          const current = rig.eye();
          const step = Math.hypot(eye.x - current.x, eye.y - current.y, eye.z - current.z);
          assert.ok(step < .32, `direction ${yaw}, enter ${enter}, frame ${i}, step ${step}`);
          eye = current;
        }
      }
      assert.ok(camera.reach > N.distance * .95);
      assert.equal(camera.side, 1);
      assert.equal(camera.solid({ x: 2, y: 1, z: 0 }, { x: -2, y: 1, z: 0 })?.record, v.collider);
    }
  } finally { world.dispose(); }
});

test("a bend leaves space in the turning direction and clears during free look and reverse", async () => {
  const { VEHICLES } = await import("../../dist/js/content/world/vehicles.js");
  for (const dir of [-1, 1]) {
    const { camera, render, player, settle } = makeRig(() => 0, 12, Math.PI);
    const v = player.vehicle = { spec: VEHICLES.porter2Turret, x: 0, y: 0, z: 0, yaw: 0, speed: 11 };
    settle();
    const input = { pointer: {}, keys: new Set(), lockedCounts: { x: 0, y: 0 } };
    const steer = (look = false) => {
      v.yaw += dir * .8 * DT;
      if (look) input.lockedCounts.x = 1;
      camera.update(DT, render, player, input);
      const side = camera.hand.x * Math.cos(camera.yaw) - camera.hand.z * Math.sin(camera.yaw);
      assert.ok(Math.abs(side) <= N.vehicle.lookAhead + 1e-6);
      return -dir * side;
    };
    for (let i = 0; i < 60; i++) steer();
    assert.ok(steer() > .2);
    const free = camera.yaw;
    for (let i = 0; i < 60; i++) steer(true);
    assert.ok(Math.abs(steer()) < .001 && camera.yaw === free);
    v.speed = -5;
    for (let i = 0; i < 180; i++) steer();
    assert.ok(Math.abs(steer()) < .001 && camera.yaw === free);
  }
});

test("a changing frame interval does not pull the chase camera away from the drawn truck", async () => {
  const { VEHICLES } = await import("../../dist/js/content/world/vehicles.js");
  for (const early of [false, true]) {
    const { camera, feet } = makeRig(() => 0, 10, Math.PI);
    const truck = { spec: VEHICLES.porter2Turret, x: 0, y: 0, z: 0, yaw: 0, speed: 23 };
    const player = { root: { position: feet }, vehicle: truck };
    const render = { camera: {}, target: { copy() {} }, updateCamera() {} };
    const input = { pointer: { x: 960, y: 540 }, keys: new Set() };
    const view = camera.viewSteps({ render, player, input, commands: [{ pointer: {} }], localPlayerIndex: 0, combat: { input: {} } },
      { track: dt => camera.update(dt, render, player, input, null, false, false, true), updateCamera: () => {} });
    const step = dt => {
      if (early) truck.z += dt * truck.speed; // worker mirror
      view.track(dt);
      if (!early) truck.z += dt * truck.speed; // local drive
      view.updateCamera();
      return truck.z - (camera.hand.z + Math.cos(camera.yaw) * Math.cos(camera.pitch) * camera.reach);
    };
    for (let i = 0; i < 360; i++) step(1 / 60);
    const back = step(1 / 60);
    for (let i = 0; i < 120; i++) {
      const d = step(1 / [120, 30, 60, 90][i % 4]);
      assert.ok(Math.abs(d - back) < .001, `fixed speed, varying dt, snapshot first ${early}`);
    }
    const y = camera.anchor.y;
    truck.y += .3;
    step(1 / 60);
    assert.ok(camera.anchor.y > y && camera.anchor.y < y + .3, "vertical travel remains damped");
    const once = camera.anchor.y;
    view.updateCamera();
    assert.equal(camera.anchor.y, once, "reapplying a camera kick does not advance suspension twice");
  }
});

test("the shoulder slides along truck, wall and round trunk without a hit or a full-arm jump", async () => {
  const { vehicleWorld } = await import("./lib/vehicle-world.mjs");
  const { VEHICLES } = await import("../../dist/js/content/world/vehicles.js");
  const { solidPast } = await import("../../dist/js/rules/simulation/aim-ray.js");
  const { SightQuery } = await import("../../dist/js/rules/game/sight.js");
  const spec = VEHICLES.porter2Turret, width = spec.w / 2 + .5;
  const world = await vehicleWorld({ cars: [{ spec, at: [0, 0] }], colliders: [
    { kind: "wall", x: -14, z: 0, w: spec.w, d: spec.d, minY: 0, height: 4 },
    { kind: "tree", shape: "round", x: 14, z: 0, w: .6, d: .6, minY: 0, height: 4 },
  ] });
  try {
    world.step();
    const sight = new SightQuery(world.query);
    const walk = (hz, speed, path, shortest = 0) => {
      const { camera, render, player, feet, input } = makeRig(() => 0, 12);
      camera.solid = solidPast({ player, ai: { sight } });
      camera.query = world.query;
      let previous;
      for (let i = 0; i <= hz * 3; i++) {
        const [x, z, yaw, pitch = 12] = path(i / hz);
        feet.x = x; feet.z = z;
        camera.yaw = yaw * DEG; camera.pitch = pitch * DEG;
        camera.update(1 / hz, render, player, input);
        camera.updateZoom(render, {}, 0);
        const eye = camera.eye.clone(), where = `${hz} Hz, ${i}, x=${x}, z=${z}, yaw=${yaw}`;
        if (previous) assert.ok(camera.reach >= shortest && previous.distanceTo(eye) * hz < speed, where);
        assert.ok(!camera.solid(camera.hand, eye), where);
        assert.ok(!camera.solid({ x, y: 1.3, z }, eye), where);
        assert.equal(camera.yaw, yaw * DEG); assert.equal(camera.side, 1);
        previous = eye;
      }
    };
    for (const physics of [world.raid, null]) {
      sight.physics = physics;
      for (const hz of [30, 60, 120]) {
        for (const x of [width, -14 + width, 14.8]) walk(hz, 9, t => [x, .3, 180 + 9 * Math.sin(8 * t)]);
        // Strafe past the end of the wall with the view turning as the shoulder clears it.
        walk(hz, 5, t => [-14 - spec.w / 2 + 1.1 - 2.44 * t, -spec.d / 2 - .46 + 1.28 * Math.max(t - .45, 0), 197 + Math.min(12, 22 * t), -2.5]);
        walk(hz, 3, t => [-3 + 2.76 * t, spec.d / 2 + .45, 0, 10]);
        walk(hz, 9, t => [-3 + 2.76 * t, spec.d / 2 + .48, 180, 6]);
        walk(hz, 6, t => [0, spec.d / 2 + Math.max(.45, 4 - 2.76 * t), 180, 10], .23);
        walk(hz, 3, t => [-.9 + 1.125 * t, spec.d / 2 + Math.max(.46, 3.9 - 2.52 * t), -.42 / DEG, 7]);
        walk(hz, 18, t => [width, -5 + 5.8 * t, 240, 0]);
        walk(hz, 18, t => [14.8, -6 + 4 * t, 187]);
        walk(hz, 18, t => [5 - 3 * t, -spec.d / 2 - .5, 0, 2]);
        walk(hz, 18, t => [0, spec.d / 2 + .5, 90 * t]);
      }
    }
    sight.physics = world.raid;
    for (const [yaw, pitch] of [[180, -30], [225, -15], [270, 0], [270, 12]]) {
      const rig = makeRig(() => 0, pitch, yaw * DEG), { camera, render, player, feet } = rig;
      camera.solid = solidPast({ player, ai: { sight } });
      camera.query = world.query;
      feet.x = width + .1;
      rig.settle();
      let eye = rig.eye();
      const input = { keys: new Set(), pointer: {}, lockedCounts: { x: 0, y: 0 } };
      for (const enter of [true, false]) {
        player.vehicle = enter ? world.vehicles[0] : null;
        feet.x = enter ? 0 : width + .1;
        camera.updateZoom(render, {}, 0);
        for (let i = 0; i < 60; i++) {
          input.lockedCounts.x = 1; // keep the driver's chosen pitch through the transition
          camera.update(DT, render, player, input);
          camera.updateZoom(render, {}, 0);
          const current = rig.eye();
          assert.ok(Math.hypot(eye.x - current.x, eye.y - current.y, eye.z - current.z) < .31);
          assert.ok(!sight.traceSolid(current, { ...current, y: current.y + .01 }));
          if (!enter && camera.riding.mix === 0)
            assert.ok(!camera.solid({ ...feet, y: 1.3 }, current));
          eye = current;
        }
      }
      for (let i = 0; i < 240; i++) rig.frame(Math.min(8, feet.x + .08));
      assert.equal(camera.yaw, yaw * DEG);
      assert.equal(camera.side, 1);
      assert.ok(camera.reach > N.distance * .99 || pitch < 0);
    }
  } finally { world.dispose(); }
});
test("passengers keep aim and clear the drawn cab on a change of seats, even looking up on a slope", async () => {
  const { VEHICLES } = await import("../../dist/js/content/world/vehicles.js");
  const { Euler } = await import("three");
  for (const spec of [VEHICLES.porter2Turret, VEHICLES.grandeur]) for (const yaw of [15, 105, 165, 315]) {
    const { camera, player, input, frame, settle } = makeRig(() => 0, -45, yaw * DEG);
    const displayPose = { spec, x: 0, y: 0, z: 0, yaw: 0, speed: 0, pitch: .19, roll: -.08 };
    player.vehicle = { spec, speed: 0, collider: { x: 5, z: 0, w: spec.w, d: spec.d }, displayPose };
    const upright = new Euler(-displayPose.pitch, 0, -displayPose.roll, "ZXY");
    player.vehicleSeat = 1; settle();
    const side = camera.riding.side; input.keys.add(N.shoulderKey); frame(); input.keys.clear();
    assert.equal(camera.riding.side, -side, "shoulder swap works at rest without changing the seat");
    for (const seat of [2, 3, 1]) for (let i = 0; i < 60; i++) {
      const p = camera.eye.clone();
      player.vehicleSeat = seat; frame();
      assert.equal(camera.yaw, yaw * DEG);
      assert.ok(camera.eye.distanceTo(p) <= 18 * DT + 1e-6);
      for (let j = i === 59 ? 0 : 20; j <= 20; j++) {
        p.lerpVectors(camera.hand, camera.eye, j / 20).applyEuler(upright);
        assert.ok(Math.abs(p.x) >= spec.w / 2 || Math.abs(p.z) >= spec.d / 2 || p.y > spec.height);
      }
    }
  }
});
