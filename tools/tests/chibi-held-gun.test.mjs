// The shared skeleton under Uros and the R41 elves, with
// a gun in hand, through the arm path (chibi-arms.js): a one-handed gun's
// shot lays the pistol kick over the right arm and the gun rides the hand;
// a gun with hold poses takes them. Use a small stand-in for the arm
// checks and the project's actual common rig for fingertip positions.
import assert from "node:assert/strict";
import * as THREE from "three";
const { skins, fitHead, fitNeck } = await import("../../dist/js/view/actors/chibi-skins.js");
const BONES = [["Hips", null, [0, 0.48, 0]], ["Spine", "Hips", [0, 0.14, 0]], ["Chest", "Spine", [0, 0.16, 0]],
  ["Neck", "Chest", [0, 0.12, 0]], ["Head", "Neck", [0, 0.04, 0]], ["Hair1", "Head", [0, 0.1, -0.1]], ["Hair2", "Hair1", [0, -0.1, 0]],
  ["Tail1", "Hips", [0, 0, -0.1]], ["Tail2", "Tail1", [0, 0, -0.1]],
  ...["L", "R"].flatMap((s) => { const x = s === "L" ? 1 : -1; return [
    [`UpperArm_${s}`, "Chest", [x * 0.09, 0.07, 0]], [`Forearm_${s}`, `UpperArm_${s}`, [x * 0.1, -0.1, 0]], [`Hand_${s}`, `Forearm_${s}`, [x * 0.07, -0.07, 0]],
    [`Thigh_${s}`, "Hips", [x * 0.07, -0.05, 0]], [`Calf_${s}`, `Thigh_${s}`, [0, -0.2, 0]], [`Foot_${s}`, `Calf_${s}`, [0, -0.2, 0.03]]]; })];
function standIn() {
  const scene = new THREE.Group(), rig = new THREE.Group(), bones = new Map();
  rig.name = "CommonRig";
  for (const [name, parent, at] of BONES) {
    const bone = new THREE.Bone();
    bone.name = name; bone.position.fromArray(at);
    (parent ? bones.get(parent) : rig).add(bone);
    bones.set(name, bone);
  }
  const geometry = new THREE.BoxGeometry(0.2, 0.2, 0.2), count = geometry.attributes.position.count;
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(new Float32Array(count * 4).map((_, i) => (i % 4 ? 0 : 1)), 4));
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  scene.add(rig, mesh);
  scene.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton([...bones.values()]));
  const lift = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.6);
  const shot = new THREE.AnimationClip("Pistol_Shoot", 0.4, ["UpperArm_R", "Forearm_R"].map((name) =>
    new THREE.QuaternionKeyframeTrack(`${name}.quaternion`, [0, 0.1, 0.4], [0, 0, 0, 1, ...lift.toArray(), 0, 0, 0, 1])));
  const actions = ["Hit_Chest", "Hit_Head", "Ranged_2H_Reload"].map(name =>
    new THREE.AnimationClip(name, .4, shot.tracks.map(track => track.clone())));
  return { scene, clips: [shot, ...actions], pending: Promise.resolve() };
}
// The player's skin, ready before the appearance asks the loader for it.
skins.set(new URL("../../dist/assets/common-body.glb", import.meta.url).href, standIn());
const { createCourier } = await import("../../dist/js/view/actors/courier.js");
const { createChibiAppearance, BUTTER_ACTOR_PROFILE, COMMON } = await import("../../dist/js/view/actors/butter-appearance.js");
{
  const v = [1, .5, 1, 1, .5, 1, 1, 1, 1, 1, 0, 1];
  const j = [1, 2, 3, 0, 3, 4, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0];
  const w = [.6, .2, .2, 0, .3, .7, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
  fitNeck(v, j, w, 1, 2, { from: 0, to: 1, waist: .25, centre: [0, 0] });
  assert.deepEqual(w.slice(0, 8), [.4, .4, .2, 0, .3, .7, 0, 0]);
  assert.deepEqual(v, [.8, .5, .8, 1, .5, 1, 1, 1, 1, 1, 0, 1]);
  assert.equal(j[8 + w.slice(8, 12).indexOf(1)], 2);
  assert.equal(j[12 + w.slice(12).indexOf(1)], 1);
  const head = [.2, 1.15, .1, -.2, 1.15, .1, .1, .85, .1], paint = head.slice(0, 3);
  const n = [1, 0, 0, -1, 0, 0, 0, 0, 1], edge = n.slice();
  fitHead(head, n, COMMON.headFit, edge);
  fitHead(paint, null, COMMON.headFit);
  assert.deepEqual(head.slice(0, 3), paint);
  assert.equal(head[0], -head[3]);
  assert.deepEqual(head.slice(6), [.1, .85, .1]);
  assert.deepEqual(edge, n);
  for (let i = 0; i < n.length; i += 3) assert.ok(Math.abs(Math.hypot(...n.slice(i, i + 3)) - 1) < 1e-6);
}
{
  const { fitCollar } = await import("../../dist/js/view/actors/rig-skin.js");
  const shape = { width: [0, 1], height: [-1, 0], front: [0, 1], inset: .4 };
  const v = [.5, -.5, .5, -.5, -.5, .5, 1, 0, 1, 0, 0, -.25], n = Array(4).fill([0, 0, 1]).flat();
  const on = n.slice();
  fitCollar({ v, n, on }, shape);
  assert.deepEqual(v, [.5, -.5, .45, -.5, -.5, .45, 1, 0, 1, 0, 0, -.25]);
  assert.deepEqual(n, on);
  assert.equal(n[0], -n[3]);
  assert.equal(n[1], n[4]);
  assert.ok(Math.abs(n[0] / n[2] + .15) < 1e-6 && Math.abs(n[1] / n[2] - .15) < 1e-6);
  assert.ok(Math.abs(Math.hypot(...n.slice(0, 3)) - 1) < 1e-6);
}
const { createWeaponModel, createMeleeModel, prepareWeaponSight } = await import("../../dist/js/view/actors/weapon-models.js");
const { swayHold } = await import("../../dist/js/rules/simulation/weapon-pose.js");
const { shotPose } = await import("../../dist/js/rules/combat/combat-actions.js");
const { WEAPONS, weaponTraits } = await import("../../dist/js/content/weapons.js");
const common = () => createCourier({ appearanceFactory: ctx => createChibiAppearance(ctx, COMMON), bodyProfile: BUTTER_ACTOR_PROFILE });

// Check the eye in the rendered gun's local space, including the pose
// matrix and a same-frame yaw change. A pitch-only head nod cannot pass.
{
  const aim = { eye: [-.146, .098, .211], cheek: [-.14, -.056, .156], cant: .148, relief: .08, pistolRelief: .166 };
  const look = { ...COMMON, aim }, mount = BUTTER_ACTOR_PROFILE.weaponMount;
  const home = new THREE.Vector3(...mount.position), turn = new THREE.Vector3(...mount.rotation);
  for (const kind of ["carbine", "smg", "pistol"]) {
    const model = createCourier({ appearanceFactory: ctx => createChibiAppearance(ctx, look), bodyProfile: BUTTER_ACTOR_PROFILE });
    const gun = createWeaponModel(kind);
    if (gun.sight.rail != null) {
      assert.equal(gun.sightMount, null, "no custom sight on a prop");
      prepareWeaponSight(gun);
      assert.equal(gun.sightMount.visible, false);
    }
    model.setWeapon(gun);
    model.setPose("ready", 0, { gunPose: shotPose(1, 0) });
    for (const [ads, pitch] of [[0, 0], [1, 0], [1, -.32], [1, .23], [0, 0]]) {
      const held = swayHold({ position: [], rotation: [], ads, pitch, sighted: true, yaw: .6 }, home, turn,
        WEAPONS[kind].rules, { sight: gun.sight, aimShare: ads, pitch, kick: 0, reloadPhase: 0 });
      model.root.rotation.y = -1.2;
      model.snapFiringHold(gun, held);
      assert.equal(model.root.rotation.y, .6);
      if (gun.sightMount) assert.equal(gun.sightMount.visible, true);
      const inverse = gun.root.matrixWorld.clone().multiply(gun.hold.matrix).invert();
      const eye = new THREE.Vector3(...aim.eye).applyMatrix4(model.headBone().matrixWorld).applyMatrix4(inverse);
      const [x, y, z] = gun.sight.aperture;
      if (ads) {
        assert.ok(Math.hypot(eye.x - x, eye.y - y) < .001, `${kind} at ${pitch}: ${eye.toArray()}`);
        assert.ok(eye.z < z, "the eye stays behind the rear notch");
      } else assert.ok(eye.y > y + .05, "a hip shot leaves the sight below the eye");
    }
    model.dispose();
  }
}

// Keep the hold in charge of the barrel through a hit, even as the
// upper body reacts. A single-piece rifle can keep it for a reload too.
{
  const model = common(), gun = createWeaponModel("carbine"), aim = shotPose(9, 1);
  model.setWeapon(gun);
  model.setPose("ready", 0, { gunPose: aim });
  const upper = { gunPose: aim, clipTime: .08, clipUpper: true, holdInHand: true };
  const head = model.headBone(), before = head.quaternion.clone();
  for (const action of ["hitBody", "hitHead"]) {
    const motion = Object.freeze({ ...upper, action });
    model.setPose("ready", 0, motion);
    assert.equal(gun.posed, false);
    assert.ok(gun.root.visible && head.quaternion.angleTo(before) > .015);
    const reacting = head.quaternion.clone();
    model.snapFiringHold(gun, { position: gun.root.position.toArray(), rotation: gun.root.rotation.toArray() });
    assert.ok(head.quaternion.angleTo(reacting) < .01, "snapping to fire must not double a reaction");
    model.setPose("ready", 0, { ...motion, clipTime: .4 });
    assert.ok(head.quaternion.angleTo(before) < .01);
  }
  const reload = { ...upper, action: "reloadTwoHands" };
  gun.reloadPose.insert = new THREE.Vector3();
  gun.reloadPose.active = true; gun.reloadPose.phase = .5;
  model.setPose("ready", 0, reload);
  assert.ok(gun.reloadPose.insert.y < -.15, "magazine clears the well with the support hand");
  assert.ok(!gun.posed && gun.root.visible && head.quaternion.angleTo(before) > .04);
  assert.ok(gun.hold.grip.z < gun.gripPoint.z - .02, "tuck the rifle in");
  gun.reloadPose.active = false;
  model.setPose("ready", 0, { gunPose: aim });
  assert.equal(gun.reloadPose.insert.lengthSq(), 0, "cancel reseats the magazine");
  assert.ok(gun.hold.grip.distanceTo(gun.gripPoint) < 1e-9, "cancel goes back to its aim hold");
  model.setPose("ready", 0, reload);
  assert.ok(gun.posed, "a clip preview without a running reload still uses hand carry");
  // The aim can move before the return from a hand clip has finished.
  const now = performance.now;
  let ms = now.call(performance);
  try {
    performance.now = () => ms;
    const motion = { gunPose: { ...aim, brace: 1, sighted: true } };
    gun.rulesHold = { position: [-.12, .21, .35], rotation: [.1, 0, 0] };
    model.setPose("ready", 0, motion);
    assert.ok(gun.posed);
    gun.rulesHold.position[1] += .06;
    ms += 200;
    model.setPose("ready", 0, motion);
    assert.equal(gun.posed, false);
    assert.deepEqual(gun.root.position.toArray(), gun.rulesHold.position);
    assert.equal(gun.root.rotation.x, gun.rulesHold.rotation[0]);
  } finally { performance.now = now; }
  model.dispose();
}

for (const kind of Object.keys(WEAPONS).filter((k) => weaponTraits(k).hands === 1)) {
  const model = common(), gun = createWeaponModel(kind);
  model.setWeapon(gun);
  model.setPose("idle", 0, { gunPose: shotPose(9) });
  const rest = gun.root.position.clone();
  model.setPose("idle", 0, { gunPose: shotPose(0.1) });
  assert.ok(gun.handKick?.on, `${kind}: the shot's kick carries the gun`);
  assert.ok(gun.root.position.distanceTo(rest) > 1e-4, `${kind}: the gun moved with the kicked hand`);
  model.setPose("idle", 0, { gunPose: shotPose(9) });
  assert.ok(gun.handKick && !gun.handKick.live && !gun.handKick.on, `${kind}: the kick undone after the clip (its record kept for the next shot)`);
  const before = gun.root.position.clone();
  gun.handKick.reset();
  assert.ok(gun.root.position.equals(before), `${kind}: an idle kick lays nothing on the gun`);
  model.dispose();
}
// The common rig includes end bones. Compare those in the grip's frame,
// so an accurate wrist with fingers on the wrong side cannot pass.
{
  const { readFile } = await import("node:fs/promises");
  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
  const { WEAPON_HOLDS } = await import("../../dist/js/content/weapon-holds.js");
  const look = { ...COMMON, url: "test/fingered" };
  const file = await readFile(new URL("../../dist/assets/common-body.glb", import.meta.url));
  const data = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  const { scene, animations: clips } = await new GLTFLoader().parseAsync(data, "");
  await checkPassengerRig(scene, clips, readFile);
  skins.set(look.url, { scene, clips, pending: Promise.resolve() });
  const now = performance.now;
  let ms = 1000;
  try {
    performance.now = () => ms;
    await checkMelee(look, delta => { ms += delta; });
    for (const kind of Object.keys(WEAPON_HOLDS)) {
      const model = createCourier({ appearanceFactory: ctx => createChibiAppearance(ctx, look), bodyProfile: BUTTER_ACTOR_PROFILE });
      const gun = createWeaponModel(kind);
      model.setWeapon(gun);
      function sample(age) {
        ms += 1000 / 60;
        model.setPose("idle", 0, { gunPose: shotPose(age) });
      }
      function grip(age) {
        sample(age);
        model.root.updateMatrixWorld(true);
        const inverse = gun.root.matrixWorld.clone().multiply(gun.hold.matrix).invert();
        const point = name => model.root.getObjectByName(name + "_R")
          .getWorldPosition(new THREE.Vector3()).applyMatrix4(inverse).sub(gun.gripPoint);
        return { thumb: point("Thumb4"), index: point("Index2"), tip: point("Index4"), middle: point("Middle4") };
      }
      try {
        for (let i = 0; i < 45; i++) sample(9); // Let the hand close on the grip.
        const ready = grip(9), pressed = grip(0), kicked = grip(.1), released = grip(.24);
        for (const hand of [ready, pressed, kicked, released]) {
          assert.ok(hand.thumb.x > 0 && hand.index.x < 0, `${kind}: thumb across the grip from the trigger finger`);
          for (const tip of ["thumb", "middle"]) {
            assert.ok(hand[tip].distanceTo(ready[tip]) < .0005, `${kind}: ${tip} slipped on the grip`);
          }
        }
        if (gun.hands.R.trigger) assert.ok(pressed.tip.distanceTo(ready.tip) > .001, `${kind}: trigger never squeezed`);
        assert.ok(released.tip.distanceTo(ready.tip) < .0005, `${kind}: trigger never released`);
      } finally {
        model.dispose();
      }
    }
  } finally {
    performance.now = now;
    skins.delete(look.url);
  }
}

async function checkMelee(look, tick) {
  const { meleeStrike } = await import("../../dist/js/rules/simulation/melee.js");
  const { BUTTER_ACTION_DURATIONS } = await import("../../dist/js/content/actors/butter-profile.js");
  const { MELEE_WEAPONS } = await import("../../dist/js/content/weapons.js");
  const at = (model, name) => model.root.getObjectByName(name).getWorldPosition(new THREE.Vector3());
  for (const kind of ["fist", ...Object.keys(MELEE_WEAPONS)]) {
    const model = createCourier({ appearanceFactory: ctx => createChibiAppearance(ctx, look), bodyProfile: BUTTER_ACTOR_PROFILE });
    const strike = meleeStrike(kind), hand = MELEE_WEAPONS[kind]?.visual.hand, axe = hand && createMeleeModel(kind);
    if (hand) model.setHandItem(axe, hand);
    const edge = () => hand ? axe.localToWorld(new THREE.Vector3(0, .45, .15)) : at(model, "Middle1_R");
    const sample = seconds => {
      tick(20);
      const t = seconds / strike.cooldown;
      model.setPose("ready", 0, t >= 0 && t < 1 ? { action: strike.action, clipUpper: true,
        clipTime: (strike.clipFrom + t * (strike.clipUntil - strike.clipFrom)) * BUTTER_ACTION_DURATIONS[strike.action] } : {});
      model.root.updateMatrixWorld(true);
      return edge();
    };
    let load;
    for (let i = -12; i < Math.round(strike.land * 50); i++) {
      const p = sample(i / 50);
      if (i === 7) load = p;
    }
    const contact = sample(strike.land);
    assert.ok(contact.z > .6 && contact.z > load.z + .25, kind + " reaches forward on contact");
    if (hand) assert.ok(contact.y < load.y - .2 && Math.abs(contact.x) < .1, "blade drops ahead of the hand");
    for (let i = 1; i < 42; i++) sample(strike.land + i / 50);
    assert.ok(edge().z < contact.z - .3, kind + " recovers");
    model.dispose();
  }
  // The field shield now exercises both real model slots in r41-equipment.test.mjs.
}
// While the legs ease into a crouch, the visible grip should start at
// its previous location. Counting the chest step as sway drops it twice.
{
  const { simClock } = await import("../../dist/js/engine/core/sim-clock.js");
  const clock = simClock.time, model = common(), gun = createWeaponModel("carbine");
  const still = { gunPose: { ...shotPose(), sighted: true } };
  function sample(name) {
    simClock.time += 1 / 60;
    gun.root.position.fromArray(BUTTER_ACTOR_PROFILE.weaponMount.position);
    gun.root.rotation.fromArray(BUTTER_ACTOR_PROFILE.weaponMount.rotation);
    gun.root.updateMatrix();
    model.setPose(name, 0, still);
    return gun.root.localToWorld(gun.hold.supportPoint.clone());
  }
  try {
    model.setWeapon(gun);
    sample("idle");
    const start = sample("idle");
    assert.ok(sample("crouch").distanceTo(start) < .005, "no support hand jump on crouch");
    for (let i = 0; i < 15; i++) sample("crouch");
    const low = sample("crouch");
    assert.ok(low.y < start.y - .08, "the gun still follows the crouch");
    assert.ok(sample("idle").distanceTo(low) < .005, "no support hand jump on stand");
  } finally {
    simClock.time = clock;
    model.dispose();
  }
}

// With two pistols only the hand exchanging the magazine should turn.
{
  const model = common(), right = createWeaponModel("pistol"), left = createWeaponModel("pistol");
  model.setWeapon(right);
  model.setOffhand(left);
  const gunPose = { ...shotPose(9), offShot: 9, sighted: true };
  model.setPose("ready", 0, { gunPose });
  const barrel = gun => new THREE.Vector3().setFromMatrixColumn(gun.hold.matrix, 2).normalize();
  const still = barrel(right), ready = barrel(left);
  Object.assign(left.reloadPose, { active: true, phase: .48 });
  model.setPose("ready", 0, { gunPose, action: "reloadOffhand", hand: "L", clipUpper: true, holdInHand: true });
  assert.ok(still.angleTo(barrel(right)) < .04, "main hand stays ready");
  assert.ok(ready.angleTo(barrel(left)) > .55, "offhand turns its magazine well out");
  model.dispose();
}

// A gun with hold poses: standing lets go of the off hand, a shot brings the model to its aim hold.
const posed = Object.keys(WEAPONS).find((k) => WEAPONS[k].visual.poses?.stand);
if (posed) {
  const model = common(), gun = createWeaponModel(posed);
  model.setWeapon(gun);
  model.setPose("idle", 0, {});
  assert.equal(gun.hold.support, WEAPONS[posed].visual.poses.stand.support === false ? 0 : 1);
  model.setPose("idle", 0, { gunPose: shotPose(0) });
  assert.ok(gun.hold.grip.distanceTo(gun.gripPoint) < 1e-9, `${posed}: a shot holds it at its aim grip`);
  model.setWeapon(null);
  assert.ok(gun.modelSlot.matrixAutoUpdate && gun.hold === null, `${posed}: put away, its model as built`);
  model.dispose();
}

// Dress the common skeleton with the actual player's proportions. Measure
// both wrists in the rotating barrel's frame on a sloping, banked bed.
async function checkPassengerRig(scene, clips, readFile) {
  const { unpackPoints } = await import("../../dist/js/engine/render/actors/rig-file.js");
  const { preloadRigSkin } = await import("../../dist/js/view/actors/rig-skin.js");
  const { VEHICLES } = await import("../../dist/js/content/world/vehicles.js");
  const load = THREE.TextureLoader.prototype.load;
  let PlayerView, rigVehicle, animateVehicles;
  try {
    THREE.TextureLoader.prototype.load = () => new THREE.Texture();
    ({ PlayerView } = await import("../../dist/js/view/actors/player-view.js"));
    ({ rigVehicle, animateVehicles } = await import("../../dist/js/view/world/vehicle-rig.js"));
  } finally { THREE.TextureLoader.prototype.load = load; }
  const root = new URL("../../dist/assets/characters/uros/", import.meta.url);
  const rig = JSON.parse(await readFile(new URL("rig_fs.json", root), "utf8"));
  const data = await readFile(new URL("rig_fs.bin", root));
  unpackPoints(rig, data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
  rig.buffers = null;
  for (const m of rig.meshes) m.tex = null;
  const look = { url: "test/rider", idleArmSplay: .8, armDrop: 1.02 }, skeleton = { url: "test/rider-base" };
  skins.set(skeleton.url, { scene, clips, pending: Promise.resolve({ scene, clips }) });
  look.dress = { rig, scale: 1.5 / .866, floor: .514, skin: ["head", "body"], skeleton };
  await preloadRigSkin(look);
  const spec = VEHICLES.porter2Turret;
  const v = { spec, x: 5, y: 2, z: 8, pitch: -.18, roll: .08, yaw: .34, speed: 0, doors: [0, 0], steer: 0 };
  const stage = new THREE.Scene(), truck = new THREE.Group(), bed = new THREE.Group();
  stage.add(truck); truck.add(bed); bed.name = spec.body; truck.userData.vehicleState = v;
  truck.position.set(v.x, v.y, v.z); truck.rotation.set(v.pitch, v.yaw, v.roll, "YXZ");
  rigVehicle(truck, spec);
  const mount = truck.userData.rig, tube = mount.sentry.elevationPivot;
  // Two players and later sorties use the same invisible mesh for rolls.
  // Its material must keep the original compiler or the second shader declares fallPlane twice.
  let envelope;
  skins.get(look.url).scene.traverse(o => { if (o.userData.bodyShape) envelope = o; });
  assert.equal(envelope.visible, false);
  const compile = envelope.material.onBeforeCompile;
  const appearance = { appearanceFactory: c => createChibiAppearance(c, look), bodyProfile: BUTTER_ACTOR_PROFILE };
  const other = new PlayerView({}, null, appearance), view = new PlayerView({}, null, appearance);
  assert.ok(view.root.userData.fallPlane?.isVector4);
  assert.notEqual(view.root.userData.fallPlane, other.root.userData.fallPlane);
  assert.equal(envelope.material.onBeforeCompile, compile);
  other.dispose();
  const supports = new Map();
  view.root.traverse(node => {
    const bend = node.userData.placed?.uniforms;
    if (bend?.bendLow) supports.set(bend.bendLow.value, bend.bendUp.value);
  });
  const player = view.player = { vehicle: v, vehicleSeat: 2 };
  stage.add(view.root);
  view.model.setWeapon(createWeaponModel("carbine"));
  const point = (frame, bone) => frame.worldToLocal(view.root.getObjectByName(bone).getWorldPosition(new THREE.Vector3()));
  function step(yaw, elevation) {
    v.aimYaw = yaw; v.aimElevation = elevation;
    animateVehicles(1 / 60);
    view.pose("ready", 0, {});
    view.seatRider(spec.seats[player.vehicleSeat], mount, 1 / 60);
    stage.updateMatrixWorld(true);
  }
  try {
    for (const sign of [-1, 1]) {
      for (let n = 0; n < 81; n++) {
        step(sign * n * .16, 46.25 * Math.sin(n * Math.PI / 20) - 1.25);
        assert.equal(view.model.rig.torso.visible, false);
        for (const [i, side] of ["L", "R"].entries()) {
          const wrist = point(tube, "Hand_" + side).sub(new THREE.Vector3(...spec.sentry.model.grips[i]));
          assert.ok(Math.abs(wrist.x - (i ? -.016 : .016)) < .006 && Math.abs(wrist.z + .05) < .006);
          assert.ok(wrist.y > -.07 && wrist.y < 0, "the palm can slide only along the handle");
          assert.ok(Math.abs(point(view.root, "Foot_" + side).y - .0826) < .003);
        }
      }
      assert.ok(sign * point(view.root, "Hips").x > .065, "weight follows a reversal of the rotating gun");
    }
    player.vehicleSeat = 3;
    for (const yaw of [0, 1.57, 3.14, -1.57]) {
      view.root.rotation.set(0, v.yaw + yaw, 0);
      step(0, 0);
      for (const side of ["L", "R"]) assert.ok(Math.abs(point(truck, "Foot_" + side).y - spec.seats[3].at[1] - .0826) < .003);
    }
    player.vehicleSeat = 1;
    v.pitch = v.roll = 0; truck.rotation.set(0, v.yaw, 0, "YXZ");
    for (const yaw of [0, 1.57, 3.14, -1.57]) {
      view.root.rotation.set(0, v.yaw + yaw, 0);
      step(0, 0);
      assert.equal(view.model.rig.torso.visible, true);
      const hip = point(truck, "Hips");
      assert.ok(hip.x > -.75 && hip.y > 1.18 && hip.y < 1.25, "perched inside the sill");
      assert.ok(point(truck, "Head").x < -.9);
      for (const side of ["L", "R"]) assert.ok(point(truck, "Foot_" + side).x > -.55);
      // The drawn cloth and hair follow the sill. The skinned hands must
      // still reach the personal gun instead of sliding off its grip.
      let lifted = 0;
      for (const [low, up] of supports) {
        const height = (low.x / up.y + look.dress.floor) * look.dress.scale;
        if (up.y > .99) assert.ok(height < .04);
        else {
          lifted++;
          assert.ok(height > .6 && height < .68);
          assert.ok(up.x * view.rider.x + up.z * view.rider.z < -.35);
        }
      }
      assert.ok(lifted > 0 && lifted < supports.size);
    }
    player.vehicleSeat = 3;
    step(0, 0);
    for (const up of supports.values()) assert.ok(up.y > .999, "the sill is gone on the bed");

    // A reinforcement on a cross slope must plant both palms on the dirt
    // without widening the higher arm or sliding downhill during the push.
    const { ApostleDive } = await import("../../dist/js/view/combat/apostle-dive.js");
    const { APOSTLE_DIVE, REINFORCE_POD } = await import("../../dist/js/content/combat/support-pod.js");
    const dive = new ApostleDive(), call = { castSeconds: APOSTLE_DIVE.descentSeconds, reinforce: { ...REINFORCE_POD, ...APOSTLE_DIVE } };
    const actor = { root: view.root, model: view.model, view }, at = { x: 3, y: 2, z: 1 };
    player.vehicle = null;
    for (const grade of [-.43, 0, .43]) {
      for (const stood of [1, 1.12, 1.27, 1.34]) {
        dive.sample({ at, yaw: .6, stood, descent: 0, owner: 0 }, actor, call, x => at.y + (x - at.x) * grade);
        dive.present();
        for (const side of ["L", "R"]) {
          const wrist = point(dive.rim, "Hand_" + side);
          assert.ok(Math.abs(wrist.y - .17) < .012, "hand height relative to bank");
          assert.ok(Math.abs(Math.hypot(wrist.x, wrist.z) - .46) < .018, "both hands on the bank outside the hair");
        }
      }
      dive.sample({ at, yaw: .6, stood: APOSTLE_DIVE.emergeAt, descent: 0, owner: 0 }, actor, call);
      assert.equal(view.diving, false);
      assert.equal(view.root.rotation.z, 0);
      dive.clear();
    }
    dive.dispose();

    // A rider thrown downhill leaves the actor root and loot up on the road.
    // Check the shader plane, not just the bones, while flying and at rest.
    const { Ragdolls } = await import("../../dist/js/view/actors/ragdolls.js");
    const { loadPhysics } = await import("../../dist/js/engine/physics.js");
    await loadPhysics();
    const floor = x => 2 - THREE.MathUtils.clamp(.1 * x, 0, .8);
    const dolls = new Ragdolls({ records: [], dynamic: [], surfaceHeightAt: floor }, { width: 80, depth: 80, height: floor });
    try {
      dolls.prepare();
      player.vehicle = null;
      view.model.resetSpawn({ position: { x: 0, y: 2, z: 0 }, rotation: { x: 0, y: 0, z: 0 } });
      view.model.animate("fall", 0, { push: { kind: "blast", where: "all", x: 10, y: 6, z: 0 } });
      for (let i = 1; i <= 132; i++) {
        dolls.fixedUpdate(1 / 60);
        dolls.update(1 / 60, { alpha: .5, fixedStep: 1 / 60 });
        if (i !== 36 && i !== 132) continue;
        view.pose("death", i / 60, {});
        const hip = point(stage, "Hips");
        assert.equal(dolls.live.length, i === 36 ? 1 : 0);
        assert.ok(hip.x > 4);
        for (const [low, up] of supports) {
          const y = view.root.position.y + (low.x / up.y + look.dress.floor) * look.dress.scale;
          assert.ok(Math.abs(y - floor(hip.x)) < .04);
        }
      }
    } finally { dolls.onDestroy(); }
  } finally {
    view.dispose(); stage.remove(truck); animateVehicles(1 / 60);
    skins.delete(look.url); skins.delete(skeleton.url);
  }
}
console.log("chibi held guns ok: the pistol kick on the skinned appearance, hold poses");
