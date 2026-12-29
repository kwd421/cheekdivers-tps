import assert from "node:assert/strict";
import { test } from "node:test";
import { updateLocalPlayerSight } from "../../dist/js/rules/ai/system-players.js";
import { showsEnemy } from "../../dist/js/rules/game/player-vision-rules.js";
import { captureViewport } from "../../dist/js/engine/lib/geometry/viewport.js";
import { PerspectiveCamera } from "three";
import { raid as fieldRaid, at, dt } from "./lib/field-raid.mjs";
import { unitRow } from "./lib/tps-unit.mjs";
import { ActorMarks } from "../../dist/js/view/ai/actor-marks.js";

// Who is shown, and what is drawn over an enemy (docs/tps-camera.md, 12-12):
// in third person no sight ray decides it, in the top-down games as before.
const thirdPerson = { id: "shoulder-random" }, topDown = { id: "neutral" };

function raid(map, exposed) {
  let rays = 0;
  const enemy = { id: 1, alive: true, position: { x: 0, y: 0, z: 10 } };
  const ai = {
    map, perceptionClock: 0, enemies: [enemy], activePlayers: [], players: [],
    player: { position: { x: 0, y: 0, z: 0 } }, playerVision: { contains: () => true },
    sight: { hasExposure: () => (rays++, exposed) },
  };
  return { ai, enemy, rays: () => rays };
}

test("third person shows an enemy behind a wall without a sight ray; the fan's games ask the ray", () => {
  const tps = raid(thirdPerson, false);
  updateLocalPlayerSight(tps.ai, 1);
  assert.equal(tps.enemy.visibleToPlayer, true);
  assert.equal(tps.rays(), 0);
  for (const exposed of [false, true]) {
    const top = raid(topDown, exposed);
    updateLocalPlayerSight(top.ai, 1);
    assert.equal(top.enemy.visibleToPlayer, exposed);
    assert.equal(top.rays(), 1);
  }
  assert.equal(showsEnemy(topDown, { hasExposure: () => false }, {}, {}), false);
});

test("third person still hides a cloaked enemy", () => {
  const { ai, enemy } = raid(thirdPerson, true);
  enemy.cloaked = true;
  updateLocalPlayerSight(ai, 1);
  assert.equal(enemy.visibleToPlayer, false);
});

// One hit volume, a 0.3 m ball 1 m up at the actor; a wall covers x < edge.
function marks(map, edge) {
  let rays = 0;
  const render = { camera: { position: { x: 0, y: 1, z: -5 } }, renderer: { info: { render: { frame: 1 } } } };
  const sight = { clear: (from, to) => (rays++, to.x > edge) };
  const actor = { hitPose: { flightCount: 1, readFlightVolume(i, out) {
    [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1, 0, 1].forEach((v, k) => { out.matrix[k] = v; });
    for (let k = 0; k < 3; k++) { out.center[k] = 0; out.radii[k] = 0.3; }
  } } };
  return { view: new ActorMarks(map, sight, render), actor, render, rays: () => rays };
}

test("a mark hides only when the camera sees none of the body, asked once a frame", () => {
  const behind = marks(thirdPerson, 1);
  assert.equal(behind.view.covered(behind.actor), true);
  const half = marks(thirdPerson, 0.1);
  assert.equal(half.view.covered(half.actor), false);
  const asked = half.rays();
  half.view.covered(half.actor);
  assert.equal(half.rays(), asked);
  half.render.renderer.info.render.frame++;
  half.view.covered(half.actor);
  assert.equal(half.rays(), asked * 2);
});

test("the body asked about is the one drawn, where there is one", () => {
  // The drawn body reaches .4 m farther right than the shared ball: only it shows past the wall.
  const { view, actor } = marks(thirdPerson, 0.5), ball = actor.hitPose;
  assert.equal(view.covered(actor), true);
  const drawn = { flightCount: 1, readFlightVolume(i, out) { ball.readFlightVolume(i, out); out.center[0] = 0.4; } };
  assert.equal(view.covered({ hitPose: { ...ball, drawn } }), false);
});

test("the top-down games cast no ray for marks", () => {
  for (const map of [topDown]) {
    const top = marks(map, 1);
    assert.equal(top.view.covered(top.actor), false);
    assert.equal(top.rays(), 0);
  }
});

// The camera at the player, looking along +z or away from it.
function look(sim, z) {
  const camera = new PerspectiveCamera(60, 1.6, 0.1, 500);
  camera.position.set(0, 2, 0);
  camera.lookAt(0, 1, z);
  camera.updateMatrixWorld();
  sim.player.input.frame = Object.assign(captureViewport(camera, 1600, 1000), { viewportReady: true });
}

test("a placed squad beyond 90 m leaves promptly, walks smoothly in view and keeps going off camera", async t => {
  const patrol = (x, z, group) => ({ role: "scav", profile: unitRow("trooper"), group,
    points: [[x, z], [x, z - 7], [x, z - 38]] });
  // A global spawn index used to add seven seconds of waiting here.
  const patrols = Array.from({ length: 40 }, (_, i) => patrol(-100 + 4 * i, -105, null));
  for (const x of [-3, 0, 3]) patrols.push(patrol(x, 125, "road"));
  const sim = await fieldRaid(t, { id: thirdPerson.id, patrols });
  const squad = sim.ai.enemies.slice(-3);
  look(sim, 10);
  let moving = 0;
  for (let i = 0; i < 4 * 60; i++) {
    const before = squad[0].position.z;
    sim.step(dt);
    if (squad[0].position.z < before) moving++;
  }
  assert.ok(moving > 180, `moved in ${moving} of 240 frames`);
  assert.ok(squad.every(unit => unit.position.z < 116 && !unit.remoteIdle));
  assert.ok(sim.ai.enemies[0].remoteIdle, "off-camera posts still sleep");
  look(sim, -10);
  const start = squad[0].position.z;
  for (let i = 0; i < 2 * 60; i++) sim.step(dt);
  assert.ok(squad[0].position.z < start - 3);
  // Their return leg turns them through 180 degrees. A tiny forward step
  // halfway round must not leave them facing across the road.
  look(sim, 10);
  for (let i = 0; i < 14 * 60; i++) sim.step(dt);
  assert.ok(squad.every(unit => unit.position.z > 97 && !unit.navigator.failedPaths));
});

test("sixteen long patrol paths use the idle combat slice within the shared path budget", async t => {
  const patrols = Array.from({ length: 16 }, (_, i) => {
    const x = -43 + i * 2;
    return { role: "scav", profile: unitRow("trooper"), group: "road" + Math.floor(i / 4), once: true,
      points: [[x, 120], [x, -10]] };
  });
  const sim = await fieldRaid(t, { id: thirdPerson.id, patrols });
  sim.ai.decisionPolicy = "scheduled";
  look(sim, 10);
  let pending = 0, peak = 0;
  for (let i = 0; i < 2 * 60; i++) {
    sim.step(dt);
    pending = Math.max(pending, sim.ai.pendingPaths);
    peak = Math.max(peak, sim.ai.pathWorkMs);
  }
  assert.equal(pending, patrols.length);
  assert.ok(peak < 2.2, `path work ${peak}`); // 1.5 + .55 and clock reads
  assert.ok(sim.ai.enemies.every(e => e.position.z < 119 && !e.navigator.failedPaths));
});

test("a tank turns beside an occupied post and reaches it on the next circuit when free", async t => {
  const patrols = [
    { role: "guard", profile: unitRow("carrier"), points: [[0, 50], [0, 58]], group: "post",
      area: { shape: "round", x: 0, z: 54, radius: 10 } },
    { role: "scav", profile: unitRow("trooper"), points: [[0, 58]], group: "post" },
  ];
  const sim = await fieldRaid(t, { id: thirdPerson.id, patrols });
  const [tank, mate] = sim.ai.enemies;
  sim.ai.freeze(mate);
  for (let i = 0; i < 3 * 60; i++) sim.step(dt);
  assert.equal(tank.patrolIndex, 0);
  assert.ok(tank.position.z > 55 && tank.position.z < 57);
  mate.place(7, mate.position.y, 58);
  let returned = false, reached = false;
  for (let i = 0; i < 14 * 60; i++) {
    sim.step(dt);
    if (tank.position.z < 51) returned = true;
    if (returned && tank.position.z > 57.7) reached = true;
  }
  assert.ok(reached && !tank.navigator.failedPaths);
});

test("an enemy that falls off camera lies there when the player turns back, and no one shows it again", async t => {
  const sim = await fieldRaid(t), spawn = (x, z) => at(sim, { role: "marksman" }, x, z);
  const seen = spawn(0, 40), cloaked = spawn(6, 40), log = [];
  cloaked.cloaked = true;
  for (const enemy of [seen, cloaked]) enemy.profile.inert = true;
  const step = (frames, first) => {
    for (let i = 0; i < frames; i++) for (const { type, actor, values } of sim.step(dt, undefined, undefined, i ? undefined : first).events)
      if (actor === seen.id || actor === cloaked.id) {
        if (type === "actor.visible") log.push([actor, Number(values.visible)]);
        else if (type === "actor.animation" && values.signal === "fall") log.push([actor, "fall"]);
      }
  };
  const last = enemy => log.filter(([id]) => id === enemy.id).at(-1)?.[1];
  look(sim, 10); step(12);
  assert.equal(last(seen), 1);
  assert.equal(last(cloaked), 0);
  look(sim, -10); step(12);
  assert.equal(last(seen), 0);
  log.length = 0;
  step(12, () => { for (const enemy of [seen, cloaked]) sim.combat.shotResolution.fellEnemy(enemy); });
  assert.deepEqual(log.filter(([id]) => id === seen.id), [[seen.id, 1], [seen.id, "fall"]]);
  assert.ok(!log.some(([id, what]) => id === cloaked.id && what === 1));
  // Its fade (view/game/graves.js) ends the body: nothing after the fall touches it.
  log.length = 0;
  look(sim, 10); step(900);
  assert.deepEqual(log, []);
});

// Host and guest use the same camera. The guest keeps its own player at
// index zero while the snapshot data keeps the host's original row order.
async function waitingCamera(guest, map = thirdPerson) {
  const { ActorSnapshot } = await import("../../dist/js/rules/simulation/actor-snapshot.js");
  const { ReinforceCamera } = await import("../../dist/js/view/combat/reinforce-camera.js");
  const { REINFORCE_DESCENT } = await import("../../dist/js/content/camera/reinforce-cinematic.js");
  const { TpsCamera } = await import("../../dist/js/view/game/tps-camera.js");
  const { InputState } = await import("../../dist/js/engine/game/input-state.js");
  const { Vector3 } = await import("three");
  const players = [1, 2, 3, 4].map(id => {
    const position = new Vector3(14 * id, 0, -2 * id);
    return { id, position, viewYaw: .23 * id, pose: { roll: null }, root: { visible: true, position: position.clone() },
      motion: { transform: { position, rotation: { y: .4, z: 0 } } },
      view: { aimRay() { assert.fail("the waiting player must never sample a teammate's sight"); } } };
  });
  const snapshot = new ActorSnapshot();
  snapshot.reset(players, []);
  if (guest) [players[2], players[0]] = [players[0], players[2]];
  const player = players[0], input = new InputState(innerWidth / 2, innerHeight / 2);
  input.locked = true;
  const render = { camera: new PerspectiveCamera(), yaw: -.83, cameraDistance: 80, target: new Vector3(), updateCamera() {} };
  const camera = new TpsCamera(render, { ground: () => 0 }), pod = new ReinforceCamera(render, REINFORCE_DESCENT);
  const combat = { input: {}, supportCalls: { view: { deliveries: { cinema: pod } } } };
  const command = { pointer: {}, movement: {}, camera: {}, aim: { hit: true } };
  const mode = { map, render, input, player, players, localPlayerIndex: 0, commands: [command],
    combat, aimFollowCamera: camera, thirdPerson: true };
  const steps = camera.viewSteps(mode, { track: step => camera.update(step, render, player, input), updateCamera() {} });
  const frame = (age, step = 1 / 60, afterSnapshot) => {
    combat.deathAge = age;
    snapshot.fill();
    afterSnapshot?.();
    steps.track(step);
    assert.ok(Number.isFinite(render.size) && render.size > 0);
  };
  frame(0);
  return { camera, mode, player, input, players, frame, render, command, pod, combat };
}

test("the fall stays at the casualty before following a survivor, then restores the player's aim for the pod", async () => {
  const { capturePlayerAim } = await import("../../dist/js/view/game/player-input.js");
  const { VEHICLES } = await import("../../dist/js/content/world/vehicles.js");
  const { vehicleSeatPoint } = await import("../../dist/js/rules/game/vehicle-drive.js");
  const w = globalThis.innerWidth, h = globalThis.innerHeight;
  globalThis.innerWidth = 1600; globalThis.innerHeight = 900;
  try {
    for (const guest of [false, true]) {
      const { camera, mode, player, input, players, frame, render, command, pod, combat } = await waitingCamera(guest);
      const [, first, driver, last] = players;
      const { pitch, yaw, side } = camera, fallen = player.position.clone(), delay = camera.fall.delay;
      assert.equal(delay, 3);
      camera.zoom.value = camera.adsGoal = 1;
      player.lying = guest ? 1 : 0; player.crouched = !guest;
      player.dead = combat.dead = combat.reinforcing = true;
      frame(0);
      player.root.position.set(-35, -50, -212);
      for (let i = 1; i < 60 * delay; i++) {
        input.moveLocked(9, 0, 1600, 900);
        frame(i / 60);
        assert.equal(camera.spectating, null);
      }
      assert.equal(camera.yaw, yaw);
      assert.ok(camera.reach > camera.n.distance + .9);
      assert.ok(render.target.distanceTo(fallen.setY(.5)) < .02);
      frame(delay - 1e-12); // 180 additions of 1/60 can round a little below 3
      assert.equal(camera.spectating, first);
      assert.equal(camera.anchor.x, first.position.x);
      const initial = camera.yaw;
      input.moveLocked(20, 0, 1600, 900);
      input.keys.add("KeyE");
      frame(delay + .1);
      assert.ok(camera.yaw < initial);
      assert.equal(mode.player, player);
      assert.equal(first.viewYaw, .23 * first.id);
      capturePlayerAim(mode);
      assert.deepEqual(command.camera, { yaw, elevation: pitch });
      assert.equal(command.aim.hit, false);
      assert.equal(camera.side, side);
      first.dead = true;
      driver.root.visible = false;
      const spec = VEHICLES.porter2Turret;
      const displayPose = { spec, x: 43, y: .5, z: -3, yaw: .9, speed: 0 };
      const vehicle = driver.vehicle = { spec, x: 66, z: 10, speed: 0, displayPose };
      driver.vehicleSeat = 0;
      frame(delay + .4);
      assert.equal(camera.spectating, driver);
      assert.equal(camera.anchor.x, displayPose.x);
      first.dead = false;
      driver.vehicleSeat = 2;
      for (let n = 0; n < 40; n++) frame(delay + .4 + n / 60);
      assert.equal(camera.spectating, driver, "a teammate's return does not steal the camera");
      assert.equal(camera.riding.car, vehicle);
      assert.equal(camera.anchor.x, vehicleSeatPoint(displayPose, spec.sentry, {}).x);
      driver.extracted = true;
      frame(delay + 1.2);
      assert.equal(camera.spectating, last);
      first.dead = true; last.snapshotVisible = false;
      frame(delay + 1.3);
      assert.equal(camera.spectating, null);
      assert.equal(camera.anchor.x, fallen.x);
      last.snapshotVisible = undefined;
      // A worker's scalar mirror can retain the old false after the pod
      // opens. The fresh actor row owns visibility on the host and guest.
      frame(delay + 1.4, 1 / 60, () => { last.snapshotVisible = false; });
      assert.equal(camera.spectating?.id, last.id);
      last.snapshotVisible = undefined;
      pod.drive({ x: 1, y: 0, z: 3 }, 1, 0, 5);
      assert.equal(pod.camera.heading, yaw, "the first pod frame uses our own heading");
      frame(delay + 1.5);
      assert.equal(camera.spectating, null);
      assert.equal(camera.yaw, yaw);
      assert.equal(camera.pitch, pitch);
      input.moveLocked(50, 18, 1600, 900);
      frame(delay + 2);
      player.root.position.copy(player.position.set(1, 0, 3));
      player.dead = combat.dead = combat.reinforcing = false;
      input.moveLocked(50, 18, 1600, 900);
      frame(0);
      assert.equal(camera.yaw, yaw);
      assert.equal(camera.pitch, pitch);
      assert.equal(camera.anchor.x, 1);
      assert.equal(camera.fall.active, false);
      assert.equal(camera.spectating, null);
    }
    for (const hz of [30, 60, 120]) {
      const { camera, players, player, combat, frame, pod } = await waitingCamera(false);
      players.length = 1;
      const car = player.vehicle = { spec: VEHICLES.grandeur, x: 14, y: 0, z: -2, yaw: 0, speed: 0 };
      player.vehicleSeat = 0;
      for (let i = 0; i < hz; i++) frame(0, 1 / hz);
      const { yaw, pitch } = camera;
      player.dead = combat.dead = combat.reinforcing = true;
      frame(0, 1 / hz);
      player.vehicle = null; player.vehicleSeat = -1;
      player.position.x += 2.2;
      player.root.position.set(0, -50, 0);
      for (let i = 1; i <= hz * camera.fall.delay; i++) {
        car.x -= 8 / hz;
        frame(i / hz, 1 / hz);
        assert.equal(camera.spectating, null);
      }
      assert.ok(Math.abs(camera.anchor.x - player.position.x) < .01);
      pod.drive({ x: 20, y: 0, z: 7 }, 1, 0, 5);
      frame(camera.fall.delay, 1 / hz);
      assert.equal(camera.yaw, yaw);
      assert.equal(camera.pitch, pitch);
      assert.ok(camera.anchor.y > 0, "the stowed root is never a camera target");
    }
    const other = await waitingCamera(false, topDown);
    other.player.dead = true;
    other.frame(3);
    assert.equal(other.camera.spectating, null, "the optional third-person lens leaves other games alone");
  } finally { globalThis.innerWidth = w; globalThis.innerHeight = h; }
});

// Repeat the 0.6 s and 2.2 s shots of a rider thrown clear of a wreck.
// The actor stays by the loot. Only the view's interpolated hips travel.
test("a fatal throw follows the drawn hips through flight and rest without borrowing their spin", async () => {
  const { Ragdolls } = await import("../../dist/js/view/actors/ragdolls.js");
  const { VEHICLES } = await import("../../dist/js/content/world/vehicles.js");
  const w = globalThis.innerWidth, h = globalThis.innerHeight;
  globalThis.innerWidth = 1296; globalThis.innerHeight = 648;
  try {
    for (const hz of [30, 60, 120]) {
      const { camera, mode, player, players, combat, render, frame } = await waitingCamera(hz === 120);
      const car = player.vehicle = { spec: VEHICLES.grandeur, x: player.position.x, y: 0, z: player.position.z, yaw: 0, speed: 0 };
      player.vehicleSeat = 0;
      for (let i = 0; i < hz; i++) frame(0, 1 / hz);
      const yaw = camera.yaw = 0;
      const stage = mode.ragdolls = new Ragdolls({}, {});
      const body = { root: player.root, previous: [], current: [], hold: Infinity };
      const other = { ...body, root: players[1].root, previous: [105, 80, 60], current: [103, 76, 62] };
      stage.live.push(other, body);
      stage.alpha = .5;
      player.dead = combat.dead = true;
      player.vehicle = null; player.vehicleSeat = -1;
      player.position.x += 2;
      const loot = player.position.clone(), at = loot.clone(), ndc = loot.clone();
      const place = (out, t) => {
        out[0] = loot.x + 16 * Math.min(t, 1.25);
        out[1] = Math.max(.12, .6 + 5.8 * t - 4.9 * t * t);
        out[2] = loot.z;
        out[3] = Math.sin(17 * t); out[6] = Math.cos(17 * t);
      };
      render.camera.aspect = 2;
      render.camera.updateProjectionMatrix();
      for (let i = 0; i < hz * camera.fall.delay; i++) {
        const t = i / hz;
        place(body.previous, t - 1 / 120); place(body.current, t + 1 / 120);
        if (t === 2) stage.live.pop();
        frame(t, 1 / hz);
        assert.equal(camera.yaw, yaw);
        assert.ok(camera.pitch > 0 && camera.pitch <= 24 * Math.PI / 180 + 1e-6);
        if (![.6, 2.2].includes(t)) continue;
        render.camera.position.copy(camera.eye);
        render.camera.lookAt(render.target);
        render.camera.updateMatrixWorld();
        at.fromArray(body.previous).lerp(ndc.fromArray(body.current), stage.alpha);
        ndc.copy(at).project(render.camera);
        assert.ok(Math.abs(ndc.x) < .5 && Math.abs(ndc.y) < .5,
          `${hz} Hz at ${t}s, body outside centre: ${ndc.x}, ${ndc.y}`);
      }
      assert.deepEqual(player.position, loot);
      assert.ok(camera.anchor.x > loot.x + 19);
      frame(camera.fall.delay);
      assert.equal(camera.spectating, players[1]);
      stage.live.length = 0;
      stage.onDestroy();
    }
  } finally { globalThis.innerWidth = w; globalThis.innerHeight = h; }
});

test("a fall beside a wall keeps the body in view down a drop and holds its last good position", async () => {
  const w = globalThis.innerWidth, h = globalThis.innerHeight;
  globalThis.innerWidth = 1280; globalThis.innerHeight = 720;
  try {
    const { camera, mode, player, players, combat, render, frame } = await waitingCamera(false);
    const wallZ = player.position.z + 1.6, ground = -18;
    camera.yaw = 0;
    camera.ground = () => ground;
    camera.solid = (a, b) => a.z < wallZ && b.z > wallZ ? { t: (wallZ - a.z) / (b.z - a.z) } : null;
    const at = player.position.clone(), ndc = at.clone();
    const shadow = at.clone();
    render.followSun = point => shadow.copy(point);
    mode.ragdolls = { fallPosition(root, out) { return out.copy(at); } };
    player.dead = combat.dead = true;
    render.camera.aspect = 16 / 9;
    render.camera.updateProjectionMatrix();
    for (let i = 0; i < 120; i++) {
      const t = i / 60;
      at.y = Math.max(ground + .12, .6 - 4.9 * t * t);
      frame(t);
      assert.ok(camera.eye.z < wallZ && camera.eye.y > ground);
      assert.deepEqual(shadow, camera.anchor);
      if (t < 1) continue;
      render.camera.position.copy(camera.eye);
      render.camera.lookAt(render.target);
      render.camera.updateMatrixWorld();
      ndc.copy(at).project(render.camera);
      assert.ok(Math.abs(ndc.y) < .86, `body outside the shot at ${t}s: ${ndc.y}`);
    }
    const end = camera.fall.at.clone();
    at.set(0, -500, 0);
    frame(2.1);
    at.set(NaN, NaN, NaN);
    frame(2.2);
    assert.deepEqual(camera.fall.at, end);
    mode.ragdolls.fallPosition = () => assert.fail("only sample the local body during its fall");
    frame(camera.fall.delay);
    assert.equal(camera.spectating, players[1]);
    assert.deepEqual(shadow, camera.anchor);
  } finally { globalThis.innerWidth = w; globalThis.innerHeight = h; }
});

test("a fall against cover keeps a clear view even with the shoulder already pressed against it", async () => {
  const { Vector4 } = await import("three");
  const w = globalThis.innerWidth, h = globalThis.innerHeight;
  globalThis.innerWidth = 1296; globalThis.innerHeight = 648;
  try {
    for (const hz of [30, 60, 120]) for (const wall of [false, true]) {
      const { camera, mode, player, players, combat, frame, render } = await waitingCamera(hz === 120);
      const tree = { kind: wall ? "wall" : "tree", x: player.position.x, z: player.position.z - (wall ? 1.2 : .75),
        w: wall ? 22 : .7, d: .7, minY: 0, maxY: 3.7 };
      const face = tree.z + tree.d / 2, canopyFocus = new Vector4(0, 0, 0, 0);
      mode.visibility = { canopyFocus };
      camera.query = { nearby(x, z, radius, out) { out.add(tree); } };
      camera.solid = (a, b) => a.z > face && b.z <= face ? { t: (face - a.z) / (b.z - a.z) } : null;
      const yaw = camera.yaw = Math.PI - (wall ? 1.15 : 0);
      const initial = camera.pitch = (wall ? camera.n.startPitch : camera.n.pitchMin) * Math.PI / 180;
      if (wall) { camera.placed = false; frame(0, 1 / hz); }
      const hips = player.position.clone().setY(wall ? .85 : .3), point = hips.clone();
      mode.ragdolls = { fallPosition(root, out) { return out.copy(hips); } };
      player.dead = combat.dead = true;
      for (let i = 0; i < hz * camera.fall.delay; i++) {
        const before = camera.pitch;
        if (wall) hips.z = Math.max(face + .14, player.position.z - 10 * i / hz);
        frame(i / hz, 1 / hz);
        assert.equal(camera.yaw, yaw);
        assert.ok(Math.abs(camera.pitch - before) * hz <= 165 * Math.PI / 180 + 1e-6);
        if (wall) assert.ok(camera.eye.distanceTo(hips) > 1.35 && camera.eye.z > face, `${hz} Hz at ${i}, eye inside the body or wall`);
        if (i < (wall ? .55 : 1.5) * hz) continue;
        assert.equal(canopyFocus.w, 1);
        if (i >= 1.5 * hz) assert.ok(camera.eye.z > face && camera.reach > 3.5);
        render.camera.position.copy(camera.eye);
        render.camera.lookAt(render.target);
        render.camera.updateMatrixWorld();
        point.copy(hips).project(render.camera);
        assert.ok(Math.abs(point.y) < .6 && point.z < 1, `${hz} Hz, ${i}, hip projection ${point.y}`);
      }
      frame(camera.fall.delay, 1 / hz);
      assert.equal(camera.spectating, players[1]);
      assert.equal(canopyFocus.w, 0);
      player.dead = combat.dead = false;
      frame(0, 1 / hz);
      assert.equal(camera.pitch, initial);
    }
  } finally { globalThis.innerWidth = w; globalThis.innerHeight = h; }
});
