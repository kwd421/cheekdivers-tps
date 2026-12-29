import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aimThroughWorld } from '../../dist/js/rules/simulation/aim-ray.js';

// Third person (docs/tps-camera.md): the centre ray starts where it passes
// the body, so a wall between the camera and the player is not aimed at.
test('third-person aim skips what stands between the camera and the body', () => {
  const body = { x: 0, y: 1, z: 0 }, out = {};
  // Camera 3 m behind the body looking +z; a wall at z -1.5 (behind) and +6.
  const walls = [-1.5, 6];
  const solid = (from, to) => {
    for (const w of walls) {
      const t = (w - from.z) / (to.z - from.z);
      if (t >= 0 && t <= 1) return { t };
    }
    return null;
  };
  const start = aimThroughWorld(0, 1, -3, 0, 0, 1, body, solid, 100, out);
  assert.equal(start, 3);
  assert.deepEqual(out, { x: 0, y: 1, z: 6 });
  // Nothing met: the far end of the reach.
  aimThroughWorld(0, 1, -3, 0, 0, 1, body, () => null, 100, out);
  assert.equal(out.z, 97);
});

// The mouse turns the camera linearly: twice the counts is twice the turn,
// in one frame or split over two, on any window size.
test('third-person mouse turn is linear in counts and the same on any window', async () => {
  globalThis.innerWidth = 1920; globalThis.innerHeight = 1080;
  const { TpsCamera } = await import('../../dist/js/view/game/tps-camera.js');
  const { TPS_CAMERA } = await import('../../dist/js/content/camera/tps.js');
  const { InputState } = await import('../../dist/js/engine/game/input-state.js');
  const turn = (counts, width, height) => {
    globalThis.innerWidth = width; globalThis.innerHeight = height;
    const camera = new TpsCamera({ yaw: 0, cameraDistance: 90 });
    camera.fov = TPS_CAMERA.fov;
    let yaw = 0;
    for (const dx of counts) {
      // The game's own input: the pointer stops at the window's edge, the counts do not.
      const input = new InputState(width / 2, height / 2);
      input.locked = true;
      input.moveLocked(dx, 0, width, height);
      camera.look(null, input, false, false);
      assert.equal(input.pointer.x, width / 2);
    }
    return camera.yaw - yaw;
  };
  const one = turn([100], 1920, 1080);
  assert.ok(Math.abs(one + 100 * TPS_CAMERA.radiansPerCount) < 1e-9);
  assert.ok(Math.abs(turn([800], 1920, 1080) - 8 * one) < 1e-9);
  assert.ok(Math.abs(turn([400, 400], 1920, 1080) - 8 * one) < 1e-9);
  assert.ok(Math.abs(turn([100], 2880, 1800) - one) < 1e-9);
  // A flick past the window's half width in one frame is not cut.
  assert.ok(Math.abs(turn([1600], 1920, 1080) - 16 * one) < 1e-9);
});

// The body faces the camera's way while a button is held or an act begun
// still needs it, else the way she runs; never the near point under the crosshair.
test('third-person body faces the camera way only while engaged', async () => {
  const { PlayerController } = await import('../../dist/js/rules/actors/player-controller.js');
  const buttons = new Set();
  const player = { yaw: 0, position: { x: 0, y: 0, z: 0 }, aimTarget: { copy() {} }, aiming: false, sprinting: false,
    input: { frame: { thirdPerson: true }, pointer: { inside: true }, camera: { yaw: 0 }, buttons,
      aim: { hit: true, x: 3, y: 0, z: 0.1 } },
    character: { aim(yaw) { player.yaw = yaw; } } };
  const look = (dt, heading) => PlayerController.prototype.look.call(player, dt, heading);
  const settle = (heading) => { for (let i = 0; i < 200; i++) look(1 / 60, heading); return player.yaw; };
  // Not engaged, running +x: faces +x (heading), not the camera.
  assert.ok(Math.abs(settle(Math.PI / 2) - Math.PI / 2) < 1e-3);
  // Standing: stays.
  assert.ok(Math.abs(settle(null) - Math.PI / 2) < 1e-3);
  // Fire held: faces the camera's forward (camera yaw 0 looks toward -z: yaw pi), not the point at +x.
  buttons.add(0);
  assert.ok(Math.abs(Math.abs(settle(Math.PI / 2)) - Math.PI) < 1e-3);
  // A click with no button held (pressed and let go within one step) turns her too, at once.
  buttons.delete(0); settle(Math.PI / 2);
  player.input.clicks = [0]; look(1 / 60, null); player.input.clicks = [];
  assert.ok(Math.abs(Math.abs(player.yaw) - Math.PI) < 1e-6);
  buttons.add(0); settle(null);
  // Let go: she starts turning to the run in that very step, no time kept.
  buttons.delete(0);
  look(1 / 60, Math.PI / 2);
  assert.ok(Math.abs(Math.abs(player.yaw) - Math.PI) > 0.1);
  // An act begun that goes where she faces (a buffered click, a strike not
  // landed, a throw's clip) keeps her on the camera's way until it is done.
  player.combat = { facesAim: true };
  assert.ok(Math.abs(Math.abs(settle(Math.PI / 2)) - Math.PI) < 1e-3);
  player.combat.facesAim = false;
  assert.ok(Math.abs(settle(Math.PI / 2) - Math.PI / 2) < 1e-3);
});

// The third-person game's guns scatter less and reach farther by its own
// rule (content/games/shoulder.js gunView); the other games keep the gun
// table's numbers, also when watched from the shoulder (?tps).
test('the shoulder game gives its guns its own shares of scatter and reach', async () => {
  const { AimRig } = await import('../../dist/js/rules/combat/aim-rig.js');
  const { SHOULDER_GAME } = await import('../../dist/js/content/games/shoulder.js');
  const { thirdPersonView } = await import('../../dist/js/view/game/tps-camera.js');
  const rig = { combat: { frameInput: { thirdPerson: true }, player: { crouched: false }, ai: { map: { id: 'fixture' } },
    active: { runtime: { syncHandling() {}, handling: { scatterDegrees: 8 } } } } };
  const get = (name) => Object.getOwnPropertyDescriptor(AimRig.prototype, name).get;
  for (const name of ['gunView', 'reachShare']) Object.defineProperty(rig, name, { get: get(name) });
  const scatter = () => get('angularScatterDegrees').call(rig);
  assert.equal(rig.gunView, null);
  assert.equal(scatter(), 8);
  assert.equal(rig.reachShare, 1);
  rig.combat.ai.map = { id: 'shoulder-random' };
  const shares = SHOULDER_GAME.rules.gunView;
  assert.equal(rig.gunView, shares);
  assert.equal(scatter(), 8 * shares.scatter);
  assert.equal(rig.reachShare, shares.range);
  // The game plays from the shoulder; the field game only on trial.
  assert.equal(thirdPersonView('shoulder-random', ''), true);
  assert.equal(thirdPersonView({ id: 'shoulder-random' }, ''), true);
  assert.equal(thirdPersonView('fixture', ''), false);
  assert.equal(thirdPersonView('fixture', '?tps'), true);
});

test('TPS spreads sparse motion over one more draw and preserves total turn', async () => {
  globalThis.innerWidth = 1280; globalThis.innerHeight = 800;
  const { TpsCamera, rawCameraInput } = await import('../../dist/js/view/game/tps-camera.js');
  const { InputState } = await import('../../dist/js/engine/game/input-state.js');
  const cam = new TpsCamera({ yaw: 0, cameraDistance: 90 });
  cam.fov = cam.n.fov;
  cam.smoothLook = true;
  const input = new InputState(640, 400), k = cam.n.radiansPerCount;
  input.locked = true;
  const step = (x, y = 0, dt = 1 / 60, blocked = false) => {
    const yaw = cam.yaw, pitch = cam.pitch;
    input.moveLocked(x, y, 1280, 800);
    cam.look(null, input, false, blocked, dt);
    return [(yaw - cam.yaw) / k, (cam.pitch - pitch) / k].map(v => +v.toFixed(6));
  };
  for (const x of [2, 0, 2, 0]) assert.deepEqual(step(x, -x), [1, -1]);
  assert.deepEqual(step(0), [0, 0]);
  assert.deepEqual(step(1600), [1600, 0]);
  assert.deepEqual(step(2, 0, .05), [2, 0]);
  step(2);
  assert.deepEqual(step(-2), [-1, 0]);
  step(2);
  input.buttonDown(0);
  assert.deepEqual(step(2), [3, 0]);
  input.buttonUp(0);
  step(2);
  cam.mapHeld = true;
  let drag;
  cam.dragMap = (x, y) => { drag = [x, y]; };
  assert.deepEqual(step(7, 3, 1 / 60, true), [0, 0]);
  assert.deepEqual(drag, [7, 3]);
  assert.deepEqual(step(0), [0, 0]);
  cam.smoothLook = false;
  assert.deepEqual(step(2), [2, 0]);
  assert.equal(rawCameraInput(new URLSearchParams('rawlook=0')), false);
  assert.equal(rawCameraInput(new URLSearchParams('rawlook=1')), true);
});

test('TPS fine corrections at the trigger edge do not jump further in the old direction', async () => {
  const { TpsCamera } = await import('../../dist/js/view/game/tps-camera.js');
  const { InputState } = await import('../../dist/js/engine/game/input-state.js');
  const { settings } = await import('../../dist/js/rules/settings/settings.js');
  globalThis.innerWidth = 1440; globalThis.innerHeight = 900;
  const saved = settings.general.tpsSensitivity;
  try {
    for (const sensitivity of [10, 20]) for (const sign of [1, -1]) for (const fps of [60, 120, 144]) {
      settings.general.tpsSensitivity = sensitivity;
      const c = new TpsCamera({ yaw: 0, cameraDistance: 90 }), i = new InputState(720, 450);
      i.locked = c.smoothLook = true; c.fov = settings.general.tpsFov ?? c.n.fov;
      const step = dx => {
        i.moveLocked(sign * dx, 0, 1440, 900);
        c.look(null, i, false, false, 1 / fps);
        i.endFrame();
        return -sign * c.yaw / (c.n.radiansPerCount * sensitivity);
      };
      for (let f = 0; f < fps; f++) step(Math.floor((f + 1) * 120 / fps) - Math.floor(f * 120 / fps));
      const before = -sign * c.yaw / (c.n.radiansPerCount * sensitivity);
      assert.ok(before >= 119 - 1e-6 && before <= 120 + 1e-6);
      i.click(0);
      const shot = step(-1);
      assert.ok(shot <= before + 1e-6 && Math.abs(shot - 119) < 1e-6);
      assert.equal(step(0), shot);
    }
  } finally { settings.general.tpsSensitivity = saved; }
});

test('TPS continues a sweep after an empty reserve but starts fresh after a flick', async () => {
  const { TpsCamera } = await import('../../dist/js/view/game/tps-camera.js');
  const { InputState } = await import('../../dist/js/engine/game/input-state.js');
  const { settings } = await import('../../dist/js/rules/settings/settings.js');
  globalThis.innerWidth = 1440; globalThis.innerHeight = 900;
  const saved = settings.general.tpsSensitivity;
  try {
    for (const sensitivity of [10, 20]) for (const sign of [1, -1]) {
      settings.general.tpsSensitivity = sensitivity;
      const c = new TpsCamera({ yaw: 0, cameraDistance: 90 }), i = new InputState(720, 450);
      i.locked = c.smoothLook = true; c.fov = settings.general.tpsFov ?? c.n.fov;
      const step = (dx, blocked = false) => {
        const prev = c.yaw;
        i.moveLocked(sign * dx, 0, 1440, 900);
        c.look(null, i, false, blocked, 1 / 120);
        i.endFrame();
        return sign * (prev - c.yaw) / (c.n.radiansPerCount * sensitivity);
      };
      let total = 0;
      for (let f = 0; f < 60; f++) total += step(3);
      i.click(0);
      const turn = step(-2);
      assert.ok(turn <= 1e-6 && Math.abs(total + turn - 178) < 1e-6);
      for (let f = 0; f < 24; f++) step(3);
      step(1); // drain the reserve
      assert.ok(step(3) > 2, 'a short report must not restart the sweep');
      assert.ok(step(50) >= 50 - 1e-6);
      const fine = step(1);
      assert.ok(fine > 0 && fine < 1, 'a fast flick must not disable fine motion');
      step(0, true);
      assert.ok(Math.abs(step(1) - fine) < 1e-6, 'UI clears both the reserve and the old speed');
    }
  } finally { settings.general.tpsSensitivity = saved; }
});

test('TPS automatic filtering, high sensitivity and ADS preserve motion and separate recoil', async () => {
  const { TpsCamera, rawCameraInput } = await import('../../dist/js/view/game/tps-camera.js');
  const { InputState } = await import('../../dist/js/engine/game/input-state.js');
  const { settings } = await import('../../dist/js/rules/settings/settings.js');
  globalThis.innerWidth = 1280; globalThis.innerHeight = 800;
  const camera = new TpsCamera({ yaw: 0, cameraDistance: 90 });
  const input = new InputState(640, 400), k = camera.n.radiansPerCount * 10;
  input.locked = true; camera.fov = camera.n.fov;
  const step = (x, dt = 1 / 60, recoil = 0) => {
    const before = camera.yaw;
    input.moveLocked(x, 0, 1280, 800);
    input.pointer.x += recoil;
    camera.look(null, input, false, false, dt);
    return +((before - camera.yaw) / k).toFixed(6);
  };
  const general = { ...settings.general }, controls = { ...settings.controls };
  try {
    settings.general.tpsSensitivity = 10;
    assert.equal(settings.controls.tpsSmooth, 'auto');
    camera.autoSmooth = false;
    assert.equal(step(2), 2);
    camera.autoSmooth = true;
    for (const x of [2, 0, 2, 0]) assert.equal(step(x, 1 / 120), 1);
    const turn = [-6, -9, 4, 4, 0].map(x => step(x));
    assert.ok(turn[2] > 0, 'the first reversed macOS sample changes direction');
    assert.equal(+turn.reduce((a, b) => a + b, 0).toFixed(5), -7);
    for (const fps of [30, 60, 120, 144, 240]) {
      let actual = 0, expected = 0;
      for (const x of [1, 3, -1, -.1, 0, .7, 19, 2, 6, -3, -6, .5, 111, 2000, 0]) {
        actual += step(x, 1 / fps); expected += x;
      }
      assert.ok(Math.abs(actual - expected) < .00001);
    }
    settings.controls.tpsRaw = false;
    assert.equal(rawCameraInput(new URLSearchParams()), false);
    assert.equal(rawCameraInput(new URLSearchParams('rawlook=1')), true);
    settings.controls.tpsSmooth = false;
    camera.zoom.value = 1;
    settings.general.tpsAdsScale = .5;
    const kick = step(0, 1 / 60, 8);
    assert.equal(step(2), 1);
    settings.general.tpsSensitivity = 20;
    assert.equal(step(2), 2);
    assert.equal(step(0, 1 / 60, 8), kick);
  } finally {
    Object.assign(settings.general, general); Object.assign(settings.controls, controls);
  }
});

test('a slow draw between fast ones does not push a burst of mouse movement into the next draw', async () => {
  const { TpsCamera } = await import('../../dist/js/view/game/tps-camera.js');
  const { InputState } = await import('../../dist/js/engine/game/input-state.js');
  const { settings } = await import('../../dist/js/rules/settings/settings.js');
  globalThis.innerWidth = 1440; globalThis.innerHeight = 900;
  const saved = settings.general.tpsSensitivity;
  try {
    settings.general.tpsSensitivity = 10;
    // A mouse reporting every 8 ms. Measure error against the distance
    // expected over the actual frame interval, including a missed draw.
    for (const gaps of [[4, 4, 4, 4, 22], [4, 4, 4, 22, 22, 4, 4], [16, 33, 16, 16, 16]]) {
      const camera = new TpsCamera({ yaw: 0, cameraDistance: 90 });
      const input = new InputState(720, 450), rad = camera.n.radiansPerCount * 10;
      input.locked = true; camera.smoothLook = true; camera.fov = camera.n.fov;
      let ms = 0, total = 0, rawError = 0, shownError = 0;
      for (let i = 0; i < 240; i++) {
        const gap = gaps[i % gaps.length], before = camera.yaw;
        ms += gap;
        const x = 3 * Math.floor(ms / 8) - total;
        total += x;
        input.moveLocked(x, 0, 1440, 900);
        camera.look(null, input, false, false, gap / 1000);
        const shown = (before - camera.yaw) / rad;
        rawError += (x - gap * 3 / 8) ** 2;
        shownError += (shown - gap * 3 / 8) ** 2;
        assert.ok(shown >= 0);
      }
      // Let the last 125 Hz report cover its two 4 ms draws. In particular,
      // don't dump the whole balance from a 22 ms frame into a 4 ms draw.
      for (let j = 0; j < 2; j++) {
        const before = camera.yaw;
        camera.look(null, input, false, false, .004);
        assert.ok((before - camera.yaw) / rad <= 2.001);
      }
      assert.ok(Math.abs(-camera.yaw / rad - total) < .00001);
      assert.ok(shownError < rawError, `intervals ${gaps} show ${shownError} vs ${rawError}`);
    }
  } finally {
    settings.general.tpsSensitivity = saved;
  }
});

test('TPS high-gain tracking stays smooth during a burst, stops and conserves every report', async () => {
  globalThis.innerWidth = 1440; globalThis.innerHeight = 900;
  const { TpsCamera } = await import('../../dist/js/view/game/tps-camera.js');
  const { InputState } = await import('../../dist/js/engine/game/input-state.js');
  const { settings } = await import('../../dist/js/rules/settings/settings.js');
  const saved = settings.general.tpsSensitivity;
  try {
    for (const sensitivity of [10, 20]) for (const fps of [60, 120, 144, 240]) for (const rate of [50, 125, 375]) {
      settings.general.tpsSensitivity = sensitivity;
      const c = new TpsCamera({ yaw: 0, cameraDistance: 90 });
      c.smoothLook = true; c.fov = c.n.fov;
      const i = new InputState(720, 450), k = sensitivity * c.n.radiansPerCount;
      i.locked = true;
      const step = dx => {
        const yaw = c.yaw;
        i.moveLocked(dx, 0, 1440, 900);
        c.look(null, i, false, false, 1 / fps);
        i.endFrame();
        return (yaw - c.yaw) / k;
      };
      let total = 0;
      for (const burst of [false, true]) {
        if (burst) {
          i.buttonDown(0); i.click(0);
          assert.ok(Math.abs(step(3) - 3) < 1e-6);
          total += 3;
        }
        let n = 0, raw = 0, shown = 0;
        for (let f = 1; f <= fps * 3; f++) {
          const count = Math.floor(Math.floor(f * 125 / fps) * rate / 125);
          const dx = count - n, d = step(dx);
          assert.ok(d >= 0 && -c.yaw <= (total + count) * k + 1e-6);
          if (f > fps / 4) {
            raw += (dx - rate / fps) ** 2;
            shown += (d - rate / fps) ** 2;
          }
          n = count;
        }
        assert.ok(shown < raw * .45, `gain ${sensitivity}, ${fps} Hz at ${rate}/s, burst=${burst}`);
        total += n;
        for (let f = 0; f < Math.ceil(.022 * fps); f++) step(0);
        assert.ok(Math.abs(-c.yaw / k - total) < 1e-6);
        assert.equal(step(0), 0);
      }
      i.buttonUp(0);
      total += step(1);
      i.reset(); i.pointer.x = 720;
      assert.equal(step(0), 0, 'new lock never inherits a turn');
      const partial = step(1);
      i.click(0);
      assert.ok(Math.abs(partial + step(3) - 4) < 1e-6);
      assert.ok(Math.abs(-c.yaw / k - total - 4) < 1e-6);
    }
  } finally {
    settings.general.tpsSensitivity = saved;
  }
});

test('direct look consumes each report now and scales ADS only once', async () => {
  const { TpsCamera, rawCameraInput } = await import('../../dist/js/view/game/tps-camera.js');
  const { InputState } = await import('../../dist/js/engine/game/input-state.js');
  const { settings } = await import('../../dist/js/rules/settings/settings.js');
  const saved = structuredClone(settings);
  globalThis.innerWidth = 1440; globalThis.innerHeight = 900;
  try {
    settings.general.tpsSensitivity = 20;
    settings.controls.tpsRaw = true;
    for (const fps of [30, 60, 120, 144, 240]) {
      settings.controls.tpsDirect = false;
      const cam = new TpsCamera({ yaw: 0, cameraDistance: 90 }), i = new InputState(720, 450);
      cam.autoSmooth = i.locked = true; cam.fov = cam.n.fov;
      const step = x => { i.moveLocked(x, 0, 1440, 900); cam.look(null, i, false, false, 1 / fps); };
      step(1); // A previous profile may have a pending turn.
      settings.controls.tpsDirect = true;
      assert.equal(rawCameraInput(), false);
      for (const [x, zoom] of [[0, 0], [1, 0], [0, 0], [-2, .5], [11, 1], [-1200, 1], [0, 0]]) {
        const yaw = cam.yaw;
        cam.zoom.value = zoom; cam.fov = 55 - 13 * zoom;
        step(x);
        assert.ok(Math.abs(yaw - cam.yaw - x * .0021 * (1 - .4 * zoom)) < 1e-9);
        assert.equal(cam.horizontal.pending, 0);
      }
      settings.controls.tpsDirect = false;
      assert.equal(rawCameraInput(), true);
    }
  } finally { Object.assign(settings, saved); }
});

test('Chrome relock drops only the warp and consumes a grouped pointermove once', async () => {
  const { GameInput, lockDuringGesture } = await import('../../dist/js/engine/input/input.js');
  const win = globalThis.window, doc = globalThis.document;
  const active = Object.getOwnPropertyDescriptor(navigator, 'userActivation');
  globalThis.window = globalThis.document = new EventTarget();
  globalThis.innerWidth = 800; globalThis.innerHeight = 600;
  class Input extends GameInput {
    initializePolicy() {}
    bindKeys() { this.down = this.up = () => {}; }
    resetInput() { this.reset(); }
    holdCall() {}
  }
  const locks = [];
  let error = 'NotSupportedError';
  const canvas = { requestPointerLock(o) {
    locks.push(o?.unadjustedMovement || false);
    if (o) return Promise.reject(new DOMException('', error));
  } };
  const i = new Input(canvas);
  try {
    Object.defineProperty(navigator, 'userActivation', { configurable: true, value: { isActive: true } });
    lockDuringGesture(canvas, true); await Promise.resolve();
    error = 'NotAllowedError';
    lockDuringGesture(canvas, true); await Promise.resolve();
    assert.deepEqual(locks, [true, false, true]);
    i.active = i.centredPointer = true;
    document.pointerLockElement = canvas;
    i.lockChange();
    const packet = { movementX: 253, movementY: 17, getCoalescedEvents: () =>
      [{ movementX: 250, movementY: 10 }, { movementX: 1, movementY: 3 }, { movementX: 2, movementY: 4 }] };
    i.move(packet);
    assert.deepEqual(i.lockedCounts, { x: 3, y: 7 });
    i.move(packet);
    assert.deepEqual(i.lockedCounts, { x: 256, y: 24 });
    i.reset();
    assert.deepEqual(i.lockedCounts, { x: 0, y: 0 });
  } finally {
    i.dispose();
    if (active) Object.defineProperty(navigator, 'userActivation', active);
    else delete navigator.userActivation;
    globalThis.window = win; globalThis.document = doc;
  }
});

test('TPS ADS and firing keep a pitched, unnormalised sight on target and the long muzzle above the feet', async () => {
  const { sightPitch, swayHold, muzzlePoint, holdPlacement } = await import('../../dist/js/rules/simulation/weapon-pose.js');
  const { createHitPose, poseBody } = await import('../../dist/js/rules/simulation/hit-pose.js');
  const { attachedMuzzle } = await import('../../dist/js/rules/combat/weapon-mods.js');
  const { aimRaise, sightReach, SIGHT_HOLD } = await import('../../dist/js/content/actors/weapon-builder-rules.js');
  const { BUTTER_ACTOR_PROFILE } = await import('../../dist/js/content/actors/butter-profile.js');
  const { HOLD_EASE } = await import('../../dist/js/content/actors/hold-ease.js');
  const { WEAPONS } = await import('../../dist/js/content/weapons.js');
  for (const kind of ['carbine', 'pistol']) {
    assert.equal(aimRaise(kind), 1);
    assert.ok(aimRaise(kind, true) < aimRaise(kind));
  }
  const pose = createHitPose(), player = { bodyProfile: BUTTER_ACTOR_PROFILE, hitPose: { pose } };
  const direction = { x: 0, y: 6, z: 8 };
  const combat = { frameInput: { thirdPerson: true }, input: { aimBeam: { direction } }, player, aim: { ads: 0 } };
  const close = (actual, want) => assert.ok(Math.abs(actual - want) < 1e-8, actual + ' vs ' + want);
  const up = -Math.atan2(6, 8);
  close(sightPitch(combat), 0);
  close(sightPitch(combat, Infinity, true), up);
  close(sightPitch(combat, HOLD_EASE.linger + .5 * SIGHT_HOLD.dropTime), up * .5);
  combat.aim.ads = .5;
  close(sightPitch(combat), up * .5);
  for (const key of ['rolling', 'vehicle']) {
    player[key] = true;
    close(sightPitch(combat, 0), 0);
    player[key] = false;
  }
  combat.frameInput.thirdPerson = false;
  close(sightPitch(combat, 0), 0);
  combat.frameInput.thirdPerson = true;
  const root = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
  const hold = { position: [], rotation: [] }, vec = a => ({ x: a[0], y: a[1], z: a[2] });
  for (const kind of Object.keys(WEAPONS)) {
    const reach = sightReach(kind, true);
    assert.equal(sightReach(kind), 0);
    assert.ok(Number.isFinite(reach) && reach >= 0);
    const mount = holdPlacement({ position: [], rotation: [] }, player.bodyProfile.weaponMount, kind);
    const tip = attachedMuzzle({ kind, parts: [{ kind: 'suppressorLight' }, { kind: 'suppressorRifle' }] });
    const fitted = WEAPONS[kind].visual.sight;
    for (const sight of fitted ? [null, fitted] : [null])
    for (const state of ['idle', 'crouch']) for (const ads of [0, .25, .5, .75, 1]) for (const degrees of [-70, -30, 0, 15, 48, 75]) {
      poseBody(pose, state, 0, {});
      const angle = degrees * Math.PI / 180;
      direction.y = -3 * Math.sin(angle); direction.z = 3 * Math.cos(angle);
      combat.aim.ads = ads;
      const pitch = sightPitch(combat, Infinity, true, tip, reach, sight);
      close(sightPitch(combat, 0, false, tip, reach, sight), pitch);
      if (degrees <= 0 || (kind === 'carbine' && degrees <= 15)) close(pitch + pose.torsoX, angle);
      swayHold(hold, vec(mount.position), vec(mount.rotation), WEAPONS[kind].rules,
        { pitch, reach, sight, kick: 0, reloadPhase: 0, aimShare: ads, aimRaise: aimRaise(kind, true) });
      close(hold.brace, sight ? ads * ads * (3 - 2 * ads) : 0);
      const [, y] = muzzlePoint([], root, pose, hold, tip);
      assert.ok(y >= SIGHT_HOLD.groundClearance - 1e-5, [kind, state, ads, degrees, y].join(' '));
    }
  }
});
