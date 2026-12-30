// Same project body with different hand proportions, joint frames and
// head landmarks. No fixtures, exported meshes or hold edits required.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { Bone, Box3, Object3D, Quaternion, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { skins } from "../../dist/js/view/actors/chibi-skins.js";
import { MIXAMO_NAMES } from "../../dist/js/content/actors/mixamo-bones.js";
import { addShoulderPivots } from "../../dist/js/view/actors/chibi-binding.js";
import { FINGERS } from "../../dist/js/content/anim/chibi-humanoid.js";
import { WEAPON_HOLDS } from "../../dist/js/content/weapon-holds.js";
import { WEAPONS } from "../../dist/js/content/weapons.js";
import { simClock } from "../../dist/js/engine/core/sim-clock.js";
import { shotPose } from "../../dist/js/rules/combat/combat-actions.js";
import { muzzlePoint, swayHold } from "../../dist/js/rules/simulation/weapon-pose.js";
import { aimRaise, weaponMuzzle } from "../../dist/js/content/actors/weapon-builder-rules.js";

const url = new URL("../../dist/assets/common-body.glb", import.meta.url);
const file = await readFile(url);
const raw = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
const { scene: body, animations: clips } = await new GLTFLoader().parseAsync(raw, "");
skins.set(url.href, { scene: body, clips });
const { createCourier } = await import("../../dist/js/view/actors/courier.js");
const { createChibiAppearance, BUTTER_ACTOR_PROFILE, COMMON } = await import("../../dist/js/view/actors/butter-appearance.js");
const { createWeaponModel } = await import("../../dist/js/view/actors/weapon-models.js");

function replacement(name, size, roll, marker, empty = false) {
  const scene = clone(body);
  scene.traverse(b => {
    if (/^Hand_[LR]$/.test(b.name)) b.scale.multiplyScalar(size);
    if (!roll || !/^(Thumb|Middle|Third|Index|Ring)[123]_/.test(b.name)) return;
    // Change the bone's axes but leave all joint positions unchanged.
    const k = b.name.charCodeAt(1) * b.name.charCodeAt(b.name.length - 3);
    const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.sin(k) * 2.9)
      .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.cos(k) * .9));
    b.quaternion.multiply(q);
    q.invert();
    for (const child of b.children) {
      child.quaternion.premultiply(q);
      child.position.applyQuaternion(q);
    }
  });
  if (marker) {
    const head = scene.getObjectByName("Head");
    const q = head.getWorldQuaternion(new Quaternion()).invert();
    for (const s of empty ? [-1] : [-1, 1]) {
      const pupil = empty ? new Object3D() : new Bone();
      pupil.name = empty ? "AimEye" : s < 0 ? "Pupil_R" : "Pupil_L";
      pupil.position.set(s * .142, marker, .209).applyQuaternion(q);
      head.add(pupil);
    }
  }
  scene.updateMatrixWorld(true);
  const look = { ...COMMON, url: "test/" + name };
  skins.set(look.url, { scene, clips });
  return look;
}

const mount = BUTTER_ACTOR_PROFILE.weaponMount;
const home = new Vector3(...mount.position), turn = new Vector3(...mount.rotation);
const near = (a, b, label, tolerance = .0001) => {
  const mm = a.distanceTo(b) * 1000;
  assert.ok(mm < tolerance * 1000, label + " (" + mm + " mm)");
};
function checkPad(gun, point, label, mirror = false) {
  const at = new Vector3().fromArray(gun.hands.R.triggerRest);
  if (mirror) at.x *= -1;
  const hinge = point("Index3"), last = point("Index4").sub(hinge);
  const fraction = at.clone().sub(hinge).dot(last) / last.lengthSq();
  const pad = hinge.addScaledVector(last, Math.min(1, Math.max(FINGERS.indexLimit.padStart, fraction)));
  // A small hand can run out of reach. Leave a gap instead of stretching.
  near(at, pad, label + " trigger", .0026);
}
function exercise(look, kind, tick) {
  const model = createCourier(look.appearanceFactory ? look :
    { appearanceFactory: ctx => createChibiAppearance(ctx, look), bodyProfile: BUTTER_ACTOR_PROFILE });
  const gun = createWeaponModel(kind);
  model.setWeapon(gun);
  model.setFloor(() => 0);
  const bone = name => model.root.getObjectByName(name) ||
    (MIXAMO_NAMES[name] && model.root.getObjectByName(MIXAMO_NAMES[name]));
  const pos = name => bone(name).getWorldPosition(new Vector3());
  const forearm = pos("Forearm_R"), upper = pos("UpperArm_R").distanceTo(forearm), lower = pos("Hand_R").distanceTo(forearm);
  const label = look.url + " " + kind;
  function sample(ads, age = 9) {
    const held = swayHold({ position: [], rotation: [], ads, pitch: 0, sighted: true, yaw: 0 }, home, turn,
      WEAPONS[kind].rules, { sight: gun.sight, aimShare: ads, aimRaise: aimRaise(kind, true), pitch: 0, kick: 0, reloadPhase: 0 });
    const motion = { gunPose: { ...shotPose(age, ads), ads, shot: age, pitch: 0, brace: held.brace, sighted: true } };
    for (let i = 0; i < (age === 9 ? 50 : 1); i++) {
      tick();
      if (age === 0) model.snapFiringHold(gun, held);
      else {
        gun.rulesHold = held;
        gun.root.position.fromArray(held.position);
        gun.root.rotation.set(...held.rotation);
        gun.root.updateMatrix();
        gun.handKick?.reset();
        model.setPose("idle", 0, motion);
      }
    }
    model.root.updateMatrixWorld(true);
    for (const [length, joint] of [[upper, "UpperArm_R"], [lower, "Hand_R"]])
      assert.ok(Math.abs(pos(joint).distanceTo(pos("Forearm_R")) - length) < 1e-6, label + " stretched " + joint);
    const inverse = gun.root.matrixWorld.clone().multiply(gun.hold.matrix).invert();
    const point = name => pos(name).applyMatrix4(inverse).sub(gun.gripPoint);
    const thumb = point("Thumb4_R"), index = point("Index2_R");
    assert.ok(thumb.x >= FINGERS.thumbClearance - .0001 && index.x < 0, label + " grip crossed");
    if (ads && age === 9) checkPad(gun, k => point(k + "_R"), label);
    const pupil = bone("AimEye") || bone("Pupil_R");
    if (ads && pupil && !gun.sight) assert.ok(!held.brace && point(pupil.name).y > .2, label + " clear of the face");
    if (ads && pupil && gun.sight) {
      const eye = pos(pupil.name).applyMatrix4(inverse), [x, y, z] = gun.sight.aperture;
      assert.ok(Math.hypot(eye.x - x, eye.y - y) < .001 && eye.z < z, label + " lost sight line " + eye.toArray());
    }
    const fingers = [];
    for (const side of ["L", "R"]) for (const digit of FINGERS.names)
      for (let i = 1; i <= 4; i++) fingers.push(point(digit + i + "_" + side));
    return { thumb, tip: point("Index4_R"), right: point("Middle1_R"),
      left: gun.hold.support >= .999 ? point("Middle1_L") : null, fingers, muzzle: gun.muzzle.getWorldPosition(new Vector3()) };
  }
  try {
    const frames = [sample(0), sample(1), sample(1, 0), sample(1, .067), sample(1, .24), sample(1, 1)];
    const [, ready, fired, , released, recovered] = frames;
    for (const frame of frames.slice(2)) near(ready.thumb, frame.thumb, label + " thumb drift");
    if (gun.hands.R.trigger) assert.ok(fired.tip.distanceTo(ready.tip) > .001, label + " no trigger motion");
    near(ready.tip, released.tip, label + " late release");
    near(ready.tip, recovered.tip, label + " held trigger");
    return frames;
  } finally { model.dispose(); }
}

// A second pistol is mirrored about its own grip. Neither hand may
// inherit the other pistol's trigger time or point of contact.
function paired(look, tick) {
  const model = createCourier({ appearanceFactory: ctx => createChibiAppearance(ctx, look), bodyProfile: BUTTER_ACTOR_PROFILE });
  const main = createWeaponModel("pistol"), off = createWeaponModel("tt33");
  model.setWeapon(main);
  model.setOffhand(off);
  function sample(shot, offShot) {
    tick();
    model.setPose("idle", 0, { gunPose: { ...shotPose(shot, 0), shot, offShot } });
    model.root.updateMatrixWorld(true);
    return [main, off].map((gun, i) => {
      const side = i ? "L" : "R", sign = i ? -1 : 1;
      // Undo the actual rendered slot on each pistol, including its own walking/shot motion.
      const slot = gun.modelSlot, inverse = slot.matrixWorld.clone().invert();
      inverse.premultiply(slot.matrix.clone().compose(slot.position, slot.quaternion, slot.scale));
      const point = k => model.root.getObjectByName(k + "_" + side).getWorldPosition(new Vector3())
        .applyMatrix4(inverse).sub(gun.gripPoint);
      const thumb = point("Thumb4"), index = point("Index2");
      assert.ok(thumb.x * sign > 0 && index.x * sign < 0, look.url + " " + side + " crossed the second grip");
      if (shot && offShot) checkPad(gun, point, look.url + " " + side, i === 1);
      return point("Index4");
    });
  }
  try {
    for (let i = 0; i < 50; i++) {
      tick();
      model.setPose("idle", 0, { gunPose: { ...shotPose(1, 0), shot: 1, offShot: 1 } });
    }
    const ready = sample(1, 1), right = sample(0, 1), left = sample(1, 0);
    near(ready[0], left[0], "left shot moved right index");
    near(ready[1], right[1], "right shot moved left index");
    assert.ok(ready[0].distanceTo(right[0]) > .001 && ready[1].distanceTo(left[1]) > .001);
  } finally { model.dispose(); }
}

test("the same holds retarget to resized hands, rotated joints and replacement eye positions", () => {
  const normal = replacement("standard", 1), rotated = replacement("rolled", 1, true);
  const renamed = replacement("mixamo-digits", 1, true);
  skins.get(renamed.url).scene.traverse(node => {
    if (/^(Thumb|Index|Middle|Ring|Third)[1-4]_[LR]$/.test(node.name)) node.name = MIXAMO_NAMES[node.name];
  });
  const sizes = [.72, .78, 1.15, 1.25].map(k => replacement("scale-" + k, k));
  const eyes = [replacement("pupil", 1, false, .088), replacement("empty", 1, false, .121, true)];
  const now = performance.now, clock = simClock.time;
  let ms = 1000;
  const tick = () => { ms += 1000 / 60; simClock.time += 1 / 60; };
  try {
    performance.now = () => ms;
    function compare(look, kind) {
      ms = 1000;
      simClock.time = 0;
      return exercise(look, kind, tick);
    }
    for (const kind of Object.keys(WEAPON_HOLDS)) {
      const frames = compare(normal, kind);
      for (const look of [rotated, renamed, ...sizes]) {
        const other = compare(look, kind);
        for (const [i, f] of frames.entries()) {
          const g = other[i], label = kind + " " + look.url + " frame " + i;
          // During recoil the existing pistol animation carries the gun with
          // its hand. The shot origin and the recovered hold must match.
          const sameSize = look === rotated || look === renamed;
          if (i <= 2 || i === frames.length - 1 || sameSize) near(f.muzzle, g.muzzle, label + " muzzle");
          if (sameSize) f.fingers.forEach((v, j) => near(v, g.fingers[j], label + " joint " + j));
          if (i === 0) continue; // The idle offhand may hang free.
          near(f.right, g.right, label + " grip");
          if (f.left) near(f.left, g.left, label + " support");
        }
      }
    }
    for (const look of eyes) compare(look, "carbine");
    for (const look of [normal, rotated, ...sizes]) paired(look, tick);
  } finally {
    performance.now = now;
    simClock.time = clock;
    for (const l of [normal, rotated, renamed, ...sizes, ...eyes]) skins.delete(l.url);
  }
});

test("adding missing shoulder pivots preserves the bind pose and never adds one side alone", () => {
  const chest = new Bone(), arms = [-1, 1].map(x => {
    const arm = new Bone();
    arm.name = x < 0 ? "UpperArm_R" : "UpperArm_L";
    arm.position.set(.12 * x, .07, -.01);
    return arm;
  });
  chest.name = "Chest";
  chest.add(arms[0]);
  addShoulderPivots(chest);
  assert.equal(arms[0].parent, chest);
  chest.add(arms[1]);
  chest.rotation.y = .6;
  const points = arms.map(a => a.getWorldPosition(new Vector3()));
  addShoulderPivots(chest);
  addShoulderPivots(chest);
  arms.forEach((a, i) => {
    assert.equal(a.parent.name, "Shoulder_" + a.name.at(-1));
    assert.equal(a.parent.parent, chest);
    near(points[i], a.getWorldPosition(new Vector3()), "rest moved", 1e-8);
  });
});

test("Uros drives the live face, cab controls, grips and sights on the retargeted common body", async t => {
  skins.delete(url.href);
  const { installRigAssets } = await import("./asset-hooks.mjs");
  const { UROS_FILES } = await import("../../dist/js/view/actors/uros-files.js");
  const { RIG_FACES } = await import("../../dist/js/content/actors/rig-faces.js");
  await installRigAssets(t, UROS_FILES);
  const { playerAppearance, raidPreloads, PLAYER_APPEARANCES } = await import("../../dist/js/view/actors/appearances.js");
  const { PlayerView } = await import("../../dist/js/view/actors/player-view.js");
  const game = { player: "uros" }, selected = playerAppearance(game, "uros");
  const { SHOULDER_GAME } = await import("../../dist/js/content/games/shoulder.js");
  const playable = SHOULDER_GAME.kit.players.filter(p => !p.retired).map(p => p.id);
  assert.deepEqual(Object.keys(PLAYER_APPEARANCES), playable);
  assert.equal(playerAppearance(game, "unknown"), selected);
  assert.equal(playerAppearance(game), selected);
  assert.equal(selected.bodyProfile, BUTTER_ACTOR_PROFILE);
  const { patrolWaves } = await import("./lib/field-raid.mjs");
  const { loads, roster } = raidPreloads({ id: "shoulder-random", patrols: [], patrolWaves }, [selected, selected]);
  assert.ok(roster);
  assert.equal(loads.filter(load => load === selected.preload[0]).length, 1);
  for (const id of playable) if (id !== game.player)
    assert.ok(!loads.includes(PLAYER_APPEARANCES[id].preload[0]), "an Uros-only party should not preload " + id);
  t.after(() => skins.clear());
  const skin = await selected.preload[0]();
  assert.ok(skin.rig, "Uros must not fall back to the common mannequin");
  const common = skin.scene.getObjectByProperty("isSkinnedMesh", true).skeleton;
  const clock = simClock.time;
  t.after(() => { simClock.time = clock; });
  let ms = 1000;
  t.mock.method(performance, "now", () => ms);
  const tick = () => { ms += 1000 / 60; simClock.time += 1 / 60; };
  const view = new PlayerView({}, () => 0, selected), other = new PlayerView({}, () => 0, selected);
  t.after(() => { view.dispose(); other.dispose(); });
  const layers = player => player.root.getObjectByName("Rig actor").getObjectsByProperty("isMesh", true);
  const lids = player => layers(player).filter(m => m.material.uniforms?.blink);
  const eyes = lids(view), blinkValue = eyes[0].material.uniforms.blink;
  assert.ok(eyes.length > 1 && eyes.every(o => o.userData.outlined && o.material.uniforms.blink === blinkValue));
  assert.notEqual(blinkValue, lids(other)[0].material.uniforms.blink);
  // Uros expresses eye travel as texture offsets. Normalize both axes.
  const gaze = layers(view).find(m => m.material.uniforms?.gaze).material.uniforms.gaze.value;
  const bodyParts = view.root.getObjectsByProperty("isSkinnedMesh", true).filter(m => m.userData.bodyShape);
  assert.equal(bodyParts.length, 1);
  const bone = name => view.root.getObjectByName(name);
  const { aim } = RIG_FACES["uros/rig_fs"];
  const head = skin.scene.getObjectByName("Head");
  const eye = head.worldToLocal(head.getWorldPosition(new Vector3()).add(new Vector3(...aim.eye)));
  const pos = name => name === "AimEye" ? view.model.headBone().localToWorld(eye.clone()) : bone(name).getWorldPosition(new Vector3());
  for (const action of ["roll", "throw", "reloadTwoHands", "reloadOffhand"]) assert.ok(view.model.hasAction(action));
  // Measure flexion between adjacent segments. Raw local rotations
  // also include the twist of a hand around a rifle grip.
  const fixed = common.bones.filter(b => /^(Hand|Forearm|Calf|Foot)_/.test(b.name));
  function joints() {
    for (const joint of fixed) {
      const posed = bone(joint.name);
      near(posed.position, joint.position, joint.name + " socket");
      assert.ok(Math.abs(1 - posed.quaternion.lengthSq()) < 1e-4, joint.name);
      if (view.rider.gun) assert.ok(posed.quaternion.angleTo(joint.quaternion) < 2.65, joint.name + " twist");
    }
    for (const side of ["_L", "_R"]) {
      const at = name => pos(name + side);
      const wrist = at("Hand"), finger = at("Middle1").sub(wrist), arm = wrist.sub(at("Forearm"));
      assert.ok(finger.angleTo(arm) < Math.PI / 2, side + " folded wrist");
    }
  }
  let blink = false;
  for (let i = 0; i < 270; i++) {
    tick();
    view.pose("idle", 0, {});
    joints();
    assert.ok(blinkValue.value >= 0 && blinkValue.value <= 1);
    if (blinkValue.value > .99) blink = true;
  }
  assert.ok(blink);
  const floor = (x, z) => .24 * x + .16 * z;
  view.model.setFloor(floor);
  for (let i = 0; i < 45; i++) { tick(); view.pose("idle", 0, {}); joints(); }
  view.root.updateMatrixWorld(true);
  const low = [Infinity, Infinity], vertex = new Vector3();
  for (const mesh of bodyParts) {
    for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
      mesh.getVertexPosition(i, vertex).applyMatrix4(mesh.matrixWorld);
      const side = Number(vertex.x > 0);
      low[side] = Math.min(low[side], vertex.y - floor(vertex.x, vertex.z));
    }
  }
  for (const y of low) assert.ok(y > -.005 && y < .02, "sole on slope " + y);
  view.model.setFloor(() => 0);
  for (const sign of [1, -1]) {
    let side = 0;
    for (let i = 0; i < 48; i++) {
      tick();
      view.root.position.x += sign * .05;
      view.pose("walk", i * .16, { walking: true, direction: { x: sign, z: 0 }, stride: .28 });
      joints();
      side = Math.max(side, sign * gaze.x / .029);
    }
    assert.ok(side > .9);
  }
  const pistols = ["hipR", "hipL"].map(place => ({ place, model: createWeaponModel("pistol") }));
  view.model.setStowed(pistols);
  for (let i = 0; i < 25; i++) { tick(); view.pose("idle", 0, {}); }
  for (const [i, side] of ["R", "L"].entries()) {
    const holster = pistols[i].model.root.position;
    const neutral = skin.scene.getObjectByName("Hips").localToWorld(bone("Hips").worldToLocal(holster.clone()));
    near(neutral, new Vector3(i ? .15 : -.15, .71, .02), "fitted belt socket", 1e-5);
    assert.ok(Math.abs(holster.x) > Math.abs(pos("Thigh_" + side).x));
    assert.ok(Math.abs(holster.x) < Math.abs(pos("Hand_" + side).x));
  }
  view.model.setStowed([]);
  const gun = createWeaponModel("carbine");
  view.model.setWeapon(gun);
  const running = swayHold({ position: [], rotation: [], ads: 0, pitch: 0, sighted: true, yaw: 0 }, home, turn,
    WEAPONS.carbine.rules, { sight: gun.sight, aimShare: 0, pitch: 0, kick: 0, reloadPhase: 0 });
  let support;
  for (let i = 0; i < 145; i++) {
    tick();
    gun.rulesHold = running;
    gun.root.position.fromArray(running.position); gun.root.rotation.set(...running.rotation); gun.root.updateMatrix();
    // Slow to a walk, swing left, then reverse through the previous heading.
    const heading = i < 85 ? 0 : Math.sin((i - 85) * Math.PI / 20) * Math.PI / 2;
    const walking = i < 125;
    view.pose(walking ? "walk" : "ready", i * Math.PI / 20, { walking,
      direction: { x: Math.sin(heading), z: Math.cos(heading) }, stride: i < 85 ? .28 : .22,
      gunPose: { ...shotPose(9, 0), pitch: 0, brace: running.brace, sighted: true } });
    joints();
    if (i < 45) continue;
    const wrist = pos("Hand_L").applyMatrix4(gun.root.matrixWorld.clone().multiply(gun.hold.matrix).invert());
    support ??= wrist;
    near(wrist, support, "support through a turn and stop", .001);
  }
  for (const pitch of [0, -.42, .5]) {
    const held = swayHold({ position: [], rotation: [], ads: 1, pitch, sighted: true, yaw: 0 }, home, turn,
      WEAPONS.carbine.rules, { sight: gun.sight, aimShare: 1, pitch, kick: 0, reloadPhase: 0 });
    for (let i = 0; i < 45; i++) {
      tick();
      gun.rulesHold = held;
      gun.root.position.fromArray(held.position); gun.root.rotation.set(...held.rotation); gun.root.updateMatrix();
      view.pose("ready", 0, { gunPose: { ...shotPose(9, 1), pitch, brace: held.brace, sighted: true } });
      joints();
    }
    view.root.updateMatrixWorld(true);
    const sight = pos("AimEye").applyMatrix4(gun.root.matrixWorld.clone().multiply(gun.hold.matrix).invert());
    const [x, y, z] = gun.sight.aperture;
    assert.ok(Math.hypot(sight.x - x, sight.y - y) < .001 && sight.z < z, "pupil behind the notch");
    assert.ok(Math.hypot(gaze.x / .029, gaze.y / .022) < .001, "irises steady while sighted");
  }
  const roll = view.roll({ root: view.root, model: view.model });
  roll.state = { elapsed: 0, rules: { duration: .55 } }; roll.toss = { active: false };
  for (const carried of [gun, createWeaponModel("cannaCannon")]) {
    view.model.setWeapon(carried);
    for (let i = 0; i <= 33; i++) {
      tick();
      roll.state.elapsed = i / 60;
      roll.pose();
      joints();
      if (i === 8) assert.ok(roll.lowestPoint() > .29, "chest and heels clear the ground");
      if (i === 13) assert.ok(pos("Hand_L").y < .22 && pos("Hand_L").y < pos("Head").y, "plant palm before face");
      if (i === 18) assert.ok(pos("Foot_R").y > pos("Head").y, "heels over shoulder");
      if (i === 33) assert.ok(Math.abs(roll.lowestPoint()) < .06, "step out on a foot");
      const right = pos("Hand_R"), left = pos("Hand_L");
      near(right, carried.root.localToWorld(carried.gripPoint.clone()), "roll grip", .001);
      const fore = carried.root.localToWorld(carried.supportPoint.clone());
      if (i >= 1 && i < 19) {
        if (i === 10) assert.ok(left.distanceTo(fore) > .1, "let go for contact");
        continue;
      }
      near(left, fore, "roll support", .001);
      const centre = bone("Chest").worldToLocal(right.lerp(left, .5));
      centre.applyQuaternion(body.getObjectByName("Chest").getWorldQuaternion(new Quaternion()));
      assert.ok(centre.y > 0 && centre.z > .24, "grips clear of lap during roll");
    }
    roll.cancel();
  }
  view.model.setWeapon(gun);
  const { VEHICLES } = await import("../../dist/js/content/world/vehicles.js");
  const spec = VEHICLES.porter2Turret, car = VEHICLES.grandeur, aimPivot = new Object3D(), elevationPivot = new Object3D();
  const vehicle = { spec, x: 0, y: 0, z: 0, yaw: 0 };
  aimPivot.position.fromArray(spec.sentry.at);
  aimPivot.add(elevationPivot);
  const mount = { sentry: { aimPivot, elevationPivot } };
  for (const [cab, path] of [[spec, "field/porter2"], [car, "showcase/grandeur"]]) {
    const raw = await readFile(new URL("../../dist/assets/props/" + path + ".glb", import.meta.url));
    const asset = JSON.parse(raw.toString("utf8", 20, 20 + raw.readUInt32LE(12)));
    assert.equal(asset.materials.find(m => m.name === "CabGlass").alphaMode, "BLEND");
    const body = new Object3D(), wheel = new Object3D(), driver = cab.seats[0];
    const column = asset.nodes.find(n => n.name === "column");
    body.add(wheel); wheel.position.fromArray(column.translation);
    wheel.userData = asset.nodes.find(n => n.name === driver.steering).extras;
    for (let i=0; i<21; i++) { tick(); view.pose("idle", 0, {}); } // .35 s opening the door
    view.player = { vehicle: { ...vehicle, spec: cab }, vehicleSeat: 0 };
    for (const steer of [0, .75, -.75]) {
      tick(); wheel.quaternion.fromArray(column.rotation); wheel.rotateZ(steer);
      view.pose("ready", 0, {}); view.seatRider(driver, { body, steering: wheel }, 1 / 60);
      view.root.updateMatrixWorld(true); joints();
      const { x, y } = new Box3().setFromObject(bodyParts[0], true).max;
      assert.ok(!view.model.rig.torso.visible && (cab === spec ? x < .735 && y < 1.80 : x < .64 && y < 1.44), "ears inside cab");
      for (const [i, side] of ["L","R"].entries())
        near(pos("Hand_" + side).lerp(pos("Middle1_" + side), .5), wheel.localToWorld(new Vector3(...wheel.userData.grips[i])), "palm on wheel", .033);
    }
    view.player = null; view.pose("idle", 0, {}); view.root.rotation.set(0, 0, 0);
    assert.ok(view.model.rig.torso.visible && view.root.scale.x === 1 && view.model.headBone().scale.x === 1);
  }
  // Shoot along both doors and out of the window. Swap from carry to ADS
  // and back without resetting the rig or moving the muzzle to fit the hands.
  for (const [vehicleSpec, vehicleSeat, yaw] of [[spec, 1, -1.2], [car, 1, 0], [car, 2, Math.PI / 2], [car, 3, -Math.PI]]) {
    const seat = vehicleSpec.seats[vehicleSeat];
    view.player = { vehicle: { ...vehicle, spec: vehicleSpec }, vehicleSeat };
    view.root.rotation.y = yaw;
    for (const [ads, pitch, age = 9] of [[0, 0], [0, -1.2, .12], [0, 1.3, .12], [1, .06], [1, .28], [1, -.42], [1, .5], [0, 0]]) {
      const held = swayHold({ position: [], rotation: [], ads, pitch, sighted: true, yaw: 0 }, home, turn,
        WEAPONS.carbine.rules, { sight: gun.sight, aimShare: ads, pitch, kick: 0, reloadPhase: 0 });
      for (let i = 0; i < 35; i++) {
        tick();
        gun.rulesHold = held;
        gun.root.position.fromArray(held.position); gun.root.rotation.set(...held.rotation); gun.root.updateMatrix();
        view.pose("ready", 0, { gunPose: { ...shotPose(age, ads), pitch, brace: held.brace, sighted: true } });
        view.seatRider(seat, mount, 1 / 60);
      }
      joints();
      view.root.updateMatrixWorld(true);
      near(view.root.position, new Vector3(...seat.at), "seat anchor");
      assert.ok(Math.abs(pos("Hips").x) < vehicleSpec.w / 2 && Math.abs(pos("Head").x) > vehicleSpec.w / 2);
      const up = new Vector3(0, 1, 0).applyQuaternion(body.getObjectByName("Head").getWorldQuaternion(new Quaternion()).invert());
      assert.ok(up.applyQuaternion(bone("Head").getWorldQuaternion(new Quaternion())).y > 0, "head tipped past vertical");
      const gunSpace = gun.root.matrixWorld.clone().multiply(gun.hold.matrix).invert();
      near(pos("Hand_L").applyMatrix4(gunSpace), support, "window fore-end", .001);
      if (ads) {
        checkPad(gun, k => pos(k + "_R").applyMatrix4(gunSpace).sub(gun.gripPoint), "window");
        const eye = pos("AimEye").applyMatrix4(gunSpace), [x, y, z] = gun.sight.aperture;
        assert.ok(Math.hypot(eye.x - x, eye.y - y) < .001 && eye.z < z - .03, "window eye relief");
      }
      const root = { ...view.root.position, rx: 0, ry: yaw, rz: 0 };
      const tip = muzzlePoint([], root, view.model.rig.pose, held, weaponMuzzle(gun.kind));
      near(gun.muzzle.getWorldPosition(new Vector3()), new Vector3(...tip), "window muzzle");
    }
  }
  for (const vehicleSeat of [1, 3, 2]) {
    view.player = { vehicle, vehicleSeat };
    for (let i = 0; i < 70; i++) {
      tick();
      if (vehicleSeat === 1) view.root.rotation.y = Math.PI * (i / 69 - 1);
      aimPivot.rotation.y = i * .1;
      elevationPivot.rotation.x = (i * 92.5 / 69 - 45) * Math.PI / 180;
      view.pose("ready", 0, {});
      view.seatRider(spec.seats[vehicleSeat], mount, 1 / 60);
      joints();
      if (vehicleSeat === 1) assert.ok(pos("Calf_L").distanceTo(pos("Calf_R")) > .2, "knees apart inside door");
      if (vehicleSeat === 2) for (const [j, side] of ["L", "R"].entries()) {
        const palm = pos("Hand_" + side).lerp(pos("Middle1_" + side), .5);
        const at = elevationPivot.worldToLocal(palm).sub(new Vector3(...spec.sentry.model.grips[j]));
        assert.ok(Math.hypot(at.x, at.z) < .032 && Math.abs(at.y) < .04, "palm left grip");
      }
    }
    if (vehicleSeat === 1) assert.ok(pos("Hips").x > -.8 && pos("Head").x < -.9);
  }
  for (const kind of Object.keys(WEAPON_HOLDS)) exercise({ ...selected, url: "uros" }, kind, tick);
});
