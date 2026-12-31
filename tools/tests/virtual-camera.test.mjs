import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { VirtualCameraBrain } from "../../dist/js/engine/render/virtual-camera.js";

// Virtual cameras: a shot follows and aims at targets the scene moves, trails
// them by its damping, cuts or blends between shots, and a step back in time
// puts it straight back on its targets.
const spec = { length: 4, shots: [
  { name: "a", t: 0, follow: "pod", at: [0, 2, 5], look: "pod", fov: 40 },
  { name: "b", t: 1, at: [10, 1, 0], look: "anchor", fov: 60, damping: .5 },
  { name: "c", t: 2, blend: 1, at: [0, 1, 10], look: "anchor", fov: 30 },
] };
test("a shot rides with the target it follows and looks at it", () => {
  const cam = new VirtualCameraBrain(spec), pod = cam.point("pod");
  cam.aim(new THREE.Vector3(), 0, 0, 1);
  pod.set(0, 20, 0); cam.sample(0);
  assert.deepEqual(cam.position.toArray(), [0, 22, 5]);
  assert.deepEqual(cam.target.toArray(), [0, 20, 0]);
  pod.set(0, 10, 0); cam.sample(.5);
  assert.deepEqual(cam.position.toArray(), [0, 12, 5]);
});
test("a cut lands on the new shot at once; its damping then trails a moving target", () => {
  const cam = new VirtualCameraBrain(spec), anchor = new THREE.Vector3();
  cam.aim(anchor, 0, 0, 1);
  cam.sample(.9); cam.sample(1);
  assert.equal(cam.shotName, "b");
  assert.deepEqual(cam.position.toArray(), [10, 1, 0]);
  cam.aim(anchor.set(1, 0, 0), 0, 1.1, 1); cam.sample(1.1);
  assert.ok(cam.position.x > 10 && cam.position.x < 11);
});
test("a blend eases from the shot before, and stepping back snaps to the targets", () => {
  const cam = new VirtualCameraBrain(spec);
  cam.aim(new THREE.Vector3(), 0, 0, 1);
  for (let t = 1; t <= 2.5; t += .05) cam.sample(t);
  assert.ok(cam.position.x > 0 && cam.position.x < 10 && cam.fov > 30 && cam.fov < 60);
  for (let t = 2.5; t <= 3.2; t += .05) cam.sample(t);
  assert.deepEqual(cam.position.toArray(), [0, 1, 10]);
  cam.sample(1.2);
  assert.deepEqual(cam.position.toArray(), [10, 1, 0]);
});

test("shared explosions kick each viewer's draw, saturate by blast size and leave aiming steady", async t => {
  const { createCanvas } = await import("@napi-rs/canvas");
  const doc = globalThis.document;
  globalThis.document = { createElement: () => createCanvas(1, 1),
    createElementNS: () => ({ style: {}, addEventListener() {}, removeEventListener() {} }) };
  t.after(() => { globalThis.document = doc; });
  const { CombatView } = await import("../../dist/js/view/combat/combat-view.js");
  const { RenderSystem } = await import("../../dist/js/engine/core/renderer.js");
  const { applyViewEvent } = await import("../../dist/js/view/game/view-events.js");
  const { CALLS } = await import("../../dist/js/content/calls.js");
  const { settings: { general } } = await import("../../dist/js/rules/settings/settings.js");
  const { cameraShake, motionSicknessRelief, tpsBlastStrength } = general;
  t.after(() => Object.assign(general, { cameraShake, motionSicknessRelief, tpsBlastStrength }));
  general.cameraShake = true; general.motionSicknessRelief = false;
  const target = new THREE.Vector3(), camera = new THREE.PerspectiveCamera(55, 16 / 9, .08, 600);
  const render = Object.assign(Object.create(RenderSystem.prototype), {
    camera, target, yaw: 0, elevation: .2, size: 4, cameraOffsetScale: .04, cameraOffset: new THREE.Vector3(),
    impulseAngles: new THREE.Vector2(), steadyRotation: new THREE.Quaternion(), worldUI: { update() {} },
    hideOffViewActors() {}, showOffViewActors() {},
  });
  const pod = CALLS.reinforce.impact, bomb = CALLS.eagleAirstrike.run.blast, gun = CALLS.eagleStrafe.run.blast;
  const impulse = (blast, distance, count = 1) => {
    const view = new CombatView(render), angles = new THREE.Vector2();
    for (let i = 0; i < count; i++) view.blastKick(target, blast, { x: distance, z: 0 }, 0);
    return view.sampleImpulse(angles, .04) ? angles.length() : 0;
  };
  const full = impulse(bomb, 0), near = impulse(pod, 5);
  assert.ok(full > near && near > impulse(pod, 20) && impulse(pod, 20) > 0);
  assert.equal(impulse(pod, 40), 0);
  assert.ok(impulse(gun, 0, 25) < near && impulse(gun, 0, 25) > impulse(gun, 0));
  assert.ok(impulse(bomb, 0, 25) <= full);
  const { TPS_GRENADE: frag } = await import("../../dist/js/content/combat/tps-weapons.js");
  const heavy = CALLS.orbital118.blasts.blast;
  assert.ok(impulse(frag, 5) < full && impulse(frag, 8) > 0);
  assert.equal(impulse(frag, 15), 0);
  assert.ok(impulse(heavy, 35) > full && impulse(heavy, 55) > impulse(bomb, 10));
  assert.equal(impulse(heavy, 110), 0);
  // Right and left are relative to the eye. Opposite blasts on a tick
  // cancel laterally before saturation and zoom never magnifies a kick.
  const screen = (blast, sides, fov = 55, yaw = 0) => {
    const view = new CombatView({ camera:{fov}, yaw }), out = new THREE.Vector2();
    for (const x of sides) view.blastKick({x,y:0,z:-4},blast,target,0);
    view.sampleImpulse(out,.036);
    return out.multiplyScalar(1 / Math.tan(fov * Math.PI / 360));
  };
  assert.equal(screen(bomb,[-5,5]).y,0);
  assert.equal(screen(bomb,[5,-5]).y,0);
  assert.ok(screen(bomb,[0],55,Math.PI/2).y > 0);
  assert.ok(screen(bomb,[0],55,-Math.PI/2).y < 0);
  assert.ok(screen(frag,[1],42).distanceTo(screen(frag,[1])) < 1e-8);
  const peak = blast => {
    const view = new CombatView({camera, yaw:0}), angle = new THREE.Vector2();
    view.blastKick(target,blast,target,0);
    let time=0, max=0;
    for (let ms=0;ms<=90;ms++) {
      view.sampleImpulse(angle,ms/1000);
      if (angle.x > max) { max=angle.x; time=ms; }
    }
    return time;
  };
  const times = [gun,frag,bomb,heavy].map(peak);
  assert.ok(times.every((p,i) => !i || p > times[i-1]));
  const shot = kind => {
    const view = new CombatView({camera}), angle = new THREE.Vector2();
    view.shotKick(0,kind);
    view.sampleImpulse(angle,.018);
    return angle.x;
  };
  assert.ok(shot("slingshot") < shot("carbine") && shot("carbine") < shot("shotgun"));
  const punch = new CombatView(render), jolt = new THREE.Vector2();
  punch.blastKick(target, heavy, target, 0);
  assert.ok(punch.sampleImpulse(jolt,0) && jolt.length() === 0);
  punch.sampleImpulse(jolt,1/144);
  assert.ok(jolt.x > 0 && jolt.x < .055, "the first frame is still winding up");
  assert.ok(punch.sampleImpulse(jolt,.04) && jolt.x > .12);
  const crest = jolt.x;
  assert.ok(punch.sampleImpulse(jolt,.17) && jolt.x < -.2 * crest);
  assert.ok(punch.sampleImpulse(jolt,.33) && jolt.length() < .16 * crest);
  // Repeated blasts do not teleport the camera, even on a sparse client.
  const traces = [30,60,144].map(hz => {
    const view = new CombatView(render), angles = new THREE.Vector2();
    view.blastKick(target, bomb, target, 0);
    for (let i=1; i/hz < .114; i++) view.sampleImpulse(angles, i/hz);
    view.sampleImpulse(angles,.114);
    const before = angles.clone();
    view.blastKick(target, heavy, target,.114);
    view.sampleImpulse(angles,.114);
    assert.ok(before.equals(angles));
    for (let i=1; .114+i/hz < .33; i++) view.sampleImpulse(angles,.114+i/hz);
    view.sampleImpulse(angles,.33);
    return angles;
  });
  assert.ok(traces.every(a => a.distanceTo(traces[0]) < 1e-9));
  general.tpsBlastStrength = 35;
  assert.ok(Math.abs(impulse(bomb,0)/full - .35) < 1e-8);
  general.tpsBlastStrength = 0;
  assert.equal(impulse(heavy,0),0);
  punch.shotKick(.36);
  assert.ok(punch.sampleImpulse(jolt,.378) && jolt.x > .003 && jolt.x < .006);
  general.tpsBlastStrength = 100;
  general.motionSicknessRelief = true;
  assert.ok(Math.abs(impulse(pod, 5) / near - .2) < 1e-8);
  general.cameraShake = false;
  assert.equal(impulse(bomb, 0), 0);
  general.cameraShake = true; general.motionSicknessRelief = false;
  const rifle = new CombatView(render), offset = new THREE.Vector2();
  rifle.shotKick(0);
  assert.ok(rifle.sampleImpulse(offset, .018) && offset.x > .003 && offset.x < near);
  const first = offset.x;
  assert.ok(rifle.sampleImpulse(offset, .06) && offset.x < 0);
  for (let n = 1; n <= 10; n++) rifle.shotKick(n / 10);
  assert.ok(rifle.sampleImpulse(offset, 1.018) && Math.abs(offset.x - first) < .0006);
  general.motionSicknessRelief = true;
  assert.ok(rifle.sampleImpulse(offset, 1.018) && Math.abs(offset.x / first - .2) < .025);
  general.motionSicknessRelief = false;
  assert.equal(rifle.sampleImpulse(offset, 1.25), false);
  const event = { actor: "combat", type: "grenade.explode", values: { a: target, b: 0, c: pod } };
  const view = new CombatView(render), player = { snapshotRow: 0, snapshot: { data: [50, 0, 0] }, viewFrame: { position: {} } };
  const mode = { player, thirdPerson: true, combat: { view, grenades: { view: { explode() {} } } } };
  applyViewEvent(mode, event);
  assert.equal(render.cameraImpulse, null);
  player.snapshot.data[0] = 5;
  applyViewEvent(mode, event);
  assert.equal(typeof render.cameraImpulse, "function");
  render.updateCamera();
  const steady = camera.matrixWorldInverse.clone();
  render.renderView = () => { assert.ok(!camera.matrixWorldInverse.equals(steady)); throw Error("end draw"); };
  assert.throws(() => render.render(), /end draw/);
  assert.ok(camera.matrixWorldInverse.equals(steady));
  assert.equal(view.sampleImpulse(render.impulseAngles, performance.now() / 1000 + 1.1), false);
  assert.equal(render.cameraImpulse, null);
});

test("the local descent jolts on impact and scales with the same comfort settings", async t => {
  const { ReinforceCamera } = await import("../../dist/js/view/combat/reinforce-camera.js");
  const { REINFORCE_DESCENT } = await import("../../dist/js/content/camera/reinforce-cinematic.js");
  const { REINFORCE_POD } = await import("../../dist/js/content/combat/support-pod.js");
  const { settings: { general } } = await import("../../dist/js/rules/settings/settings.js");
  const { cameraShake, motionSicknessRelief } = general;
  t.after(() => Object.assign(general, { cameraShake, motionSicknessRelief }));
  const cinema = new ReinforceCamera({ yaw: 0 }, REINFORCE_DESCENT), pod = new THREE.Vector3();
  const sample = (shake, relief, age) => {
    general.cameraShake = shake; general.motionSicknessRelief = relief;
    cinema.drive(pod, 0, age, REINFORCE_POD.descentSeconds);
    cinema.camera.sample(cinema.time);
    return cinema.camera.target.clone();
  };
  const rest = sample(false, false, 0), kick = sample(true, false, 0).distanceTo(rest);
  assert.ok(kick > .01);
  assert.ok(Math.abs(sample(true, true, 0).distanceTo(rest) / kick - .2) < 1e-8);
  assert.ok(sample(true, false, .6).distanceTo(rest) < .1 * kick);
});

test("the bare dive keeps the landing in frame and gives the field its fog back", async t => {
  const { ApostleDive } = await import("../../dist/js/view/combat/apostle-dive.js");
  const { ReinforceCamera } = await import("../../dist/js/view/combat/reinforce-camera.js");
  const { APOSTLE_DESCENT } = await import("../../dist/js/content/camera/reinforce-cinematic.js");
  const { REINFORCE_POD, APOSTLE_DIVE } = await import("../../dist/js/content/combat/support-pod.js");
  const { settings: { general } } = await import("../../dist/js/rules/settings/settings.js");
  const { motionSicknessRelief } = general;
  t.after(() => { general.motionSicknessRelief = motionSicknessRelief; });
  const call = { castSeconds: APOSTLE_DIVE.descentSeconds, reinforce: { ...REINFORCE_POD, ...APOSTLE_DIVE } };
  const dive = new ApostleDive(), at = new THREE.Vector3(-134, 3.2, 57);
  // A rider has a wake all the way round, even with no active camera.
  const xyz = dive.trail.geometry.attributes.position;
  const sectors = new Set();
  for (let i = 0; i < xyz.count; i++) {
    if (xyz.getY(i) < .4 || xyz.getY(i) > 1.6) continue;
    const x = xyz.getX(i), z = xyz.getZ(i);
    if (Math.hypot(x,z) > .75) sectors.add(Math.floor(4 * (1 + Math.atan2(x,z) / Math.PI)) % 8);
  }
  assert.equal(sectors.size, 8);
  const fog = new THREE.Fog(0xbbccff, 73, 177);
  const render = { yaw: 0, scene: new THREE.Scene(), target: at.clone(),
    camera: new THREE.PerspectiveCamera(55, 4 / 3, .1, 1000), resize() {} };
  render.scene.fog = fog;
  const shot = new ReinforceCamera(render, APOSTLE_DESCENT);
  t.after(() => { dive.dispose(); shot.dispose(); });
  for (const steady of [false, true]) {
    general.motionSicknessRelief = steady;
    const yaw = steady ? 1.4 : -2.1;
    const sample = descent => {
      dive.sample({ at, yaw, descent, stood: 0, owner: 0 }, null, call);
      shot.drive(at, descent, 0, call.castSeconds, dive.position, at, yaw);
      shot.end();
      shot.camera.apply(render.camera, render);
      render.camera.updateMatrixWorld();
    };
    sample(1);
    assert.equal(call.castSeconds, 3);
    assert.equal(dive.trail.visible, !steady);
    assert.ok(Math.abs(dive.feet.y - at.y - 360) < 1e-5);
    const high = fog.far;
    assert.ok(high > 360);
    assert.ok(dive.seat.root.visible && dive.motion.dive.seated===1);
    sample(.63);
    assert.ok(dive.seat.root.visible && dive.motion.dive.seated===1);
    sample(.49);
    assert.ok(dive.seat.root.position.y > dive.feet.y && dive.motion.dive.seated<.5);
    sample(2 / 3);
    assert.ok(Math.abs(dive.feet.y - at.y - 264) < 1e-5);
    sample(1 / 3);
    assert.ok(Math.abs(dive.feet.y - at.y - 144) < 1e-5);
    sample(1);
    assert.equal(fog.far, high);
    shot.end(); // A cancelled drop has no last touchdown sample.
    assert.deepEqual([fog.near, fog.far], [73, 177]);
    for (let i = 150; i >= 0; i--) {
      sample(i / 150);
      const p = at.clone().project(render.camera);
      assert.ok(Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && Math.abs(p.z) < 1, "landing at " + i);
    }
    assert.deepEqual([fog.near, fog.far], [73, 177]);
    assert.equal(dive.trail.visible, false);
    // Feet clear the rim after the hands let go, then settle back on grade.
    let peak = 0;
    for (let i = 0; i <= 120; i++) {
      dive.sample({ at, yaw, descent: 0, stood: i * call.reinforce.emergeAt / 120, owner: 0 }, null, call);
      const height = dive.feet.y - at.y;
      if (height > .28) {
        assert.equal(dive.motion.dive.plant, 0);
        assert.ok(dive.position.y - at.y < .18, "the camera must leave room to see the hop");
        assert.ok(dive.motion.dive.spread > .2, "lift the arms clear of the rim");
      }
      peak = Math.max(peak, height);
    }
    assert.ok(peak > .39 && peak < .61);
    assert.ok(Math.abs(dive.feet.y - at.y) < .001);
    assert.equal(dive.motion.dive.follow, 0);
    dive.clear();
  }
});

test("the last pod's blend out cannot swallow a new fall camera", async () => {
  const { frameFall } = await import("../../dist/js/view/game/camera-framing.js");
  const { ReinforceCamera } = await import("../../dist/js/view/combat/reinforce-camera.js");
  const { REINFORCE_DESCENT } = await import("../../dist/js/content/camera/reinforce-cinematic.js");
  const { REINFORCE_POD: rule } = await import("../../dist/js/content/combat/support-pod.js");
  const cinema = new ReinforceCamera({ yaw: 0 }, REINFORCE_DESCENT), pod = new THREE.Vector3();
  const player = { dead: true, root: new THREE.Group() };
  const combat = { supportCalls: { view: { deliveries: { cinema } } } };
  const rig = { mode: { players: [player], combat }, horizontal: { reset() {} }, vertical: { reset() {} },
    fall: { delay: 3, at: new THREE.Vector3() }, n: { fall: { ease: .4, pitch: 25 } }, yaw: 0, pitch: 0, spectating: null };
  cinema.drive(pod, 0, rule.emergeAt + rule.walkSeconds * .7, rule.descentSeconds);
  assert.ok(cinema.camera.weight > 0);
  frameFall(rig, player, .02);
  assert.ok(rig.fall.shot && !rig.fall.pod);
  cinema.drive(pod, .98, 0, rule.descentSeconds);
  frameFall(rig, player, .02);
  assert.ok(!rig.fall.shot && rig.fall.pod);
});

test("only the rider's obstructing shell fades, reversibly and without tinting the next occupant", async t => {
  const { createCanvas } = await import("@napi-rs/canvas"), doc = globalThis.document;
  globalThis.document = { createElement: () => createCanvas(1, 1) };
  t.after(() => { globalThis.document = doc; });
  await import("./register-assets.mjs");
  t.mock.method(THREE.TextureLoader.prototype, "load", () => new THREE.Texture());
  const { CALLS } = await import("../../dist/js/content/calls.js");
  const { SupportDeliveriesView } = await import("../../dist/js/view/combat/support-deliveries-view.js");
  const { REINFORCE_LOOK: look } = await import("../../dist/js/content/fx/reinforce-pod.js");
  const { Graves } = await import("../../dist/js/view/game/graves.js");
  const { SHADOW_LAYER } = await import("../../dist/js/engine/render/shadow-proxy.js");
  const call = CALLS.reinforce, rule = call.reinforce, body = new THREE.Group(), original = new THREE.MeshBasicMaterial();
  const shell = new THREE.Mesh(new THREE.BoxGeometry(), original), fade = new Graves({ scene: new THREE.Scene() }, {});
  t.after(() => { fade.dispose(); shell.geometry.dispose(); original.dispose(); });
  body.add(shell); fade.prepareBody(body);
  const slot = { body, call, look, fade, group: {}, pod: { pose() {} }, packs: [], stood: rule.emergeAt };
  const position = new THREE.Vector3(0, 3, -2), player = { snapshot: { data: [0, 0, 1.4] }, snapshotRow: 0, viewFrame: { position: {} } };
  const view = { slots: [slot], frame: 0, combat: { player }, cinema: { render: { camera: { position } }, drive() {}, end() {} } };
  const draw = (walk, mine = true) => SupportDeliveriesView.prototype.update.call(view, [
    { slot: 0, at: new THREE.Vector3(), descent: 0, stood: rule.emergeAt + rule.walkSeconds * walk, mine },
  ]);
  draw(.1); assert.equal(shell.material, original);
  draw(.45); const copy = shell.material;
  assert.ok(copy.transparent && copy.opacity > 0 && copy.opacity < 1);
  assert.equal(original.opacity, 1);
  draw(.9); assert.equal(shell.layers.mask, 1 << SHADOW_LAYER);
  position.x = 6; draw(1);
  assert.equal(shell.layers.mask, 1); assert.equal(shell.material, original);
  position.x = 0; draw(.45); assert.equal(shell.material, copy);
  draw(.45, false); assert.equal(shell.material, original);
});
