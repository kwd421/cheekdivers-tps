import assert from "node:assert/strict";
import { test } from "node:test";
import { CALLS } from "../../dist/js/content/calls.js";
import { SHOT_SECONDS } from "../../dist/js/content/combat/mortar.js";

const kind = "carrotMortar", call = CALLS[kind], spec = call.cover.sentry, dt = 1 / 60;

test("three planted feet support the moving mortar and both tube levels recoil along its bore", async () => {
  const { Vector3, Box3 } = await import("three");
  const { supportDeployableModel, aimDeployable } = await import("../../dist/js/view/combat/support-deployable-models.js");
  const make = () => supportDeployableModel(call.cover.look, spec);
  const model = make(), other = make(), barrel = model.elevationPivot;
  const stand = model.children.find(o => o.isLOD);
  const axis = new Vector3(), direction = new Vector3(), at = new Vector3(), after = new Vector3();
  const feet = stand.levels[0].object.geometry.attributes.position;
  const ground = new Set();
  for (let i = 0; i < feet.count; i++) {
    if (Math.abs(feet.getY(i)) > 1e-6) continue;
    ground.add(feet.getZ(i) < 0 ? "rear" : feet.getX(i) < 0 ? "left" : "right");
  }
  assert.equal(ground.size, 3);
  assert.equal(barrel.levels.length, 2);
  assert.equal(barrel.levels[0].object.geometry, other.elevationPivot.levels[0].object.geometry);
  const count = level => level.object.geometry.attributes.position.count;
  assert.ok(count(barrel.levels[1]) < count(barrel.levels[0]) / 3);
  const fixed = stand.matrixWorld.clone();
  for (const yaw of [0, 1.37, -2.61]) for (const elevation of [35, 55, 89]) {
    const a = elevation * Math.PI / 180;
    axis.set(Math.sin(yaw) * Math.cos(a), Math.sin(a), Math.cos(yaw) * Math.cos(a));
    aimDeployable(model, yaw, elevation);
    model.updateMatrixWorld(true);
    assert.ok(model.muzzle.getWorldDirection(direction).distanceTo(axis) < 1e-6);
    model.muzzle.getWorldPosition(at);
    model.recoil(1);
    model.updateMatrixWorld(true);
    assert.ok(model.muzzle.getWorldPosition(after).sub(at).addScaledVector(axis, .055).length() < 1e-6);
    assert.ok(barrel.levels.every(level => level.object.position.z === -.055));
    assert.ok(new Box3().setFromObject(barrel, true).min.y > .4);
    assert.deepEqual(stand.matrixWorld, fixed);
    model.recoil(0);
  }
  model.recoil(1);
  model.collapse(true);
  assert.equal(model.recoilAmount, 0);
  model.collapse(false);
  assert.equal(other.recoilAmount, 0);
  assert.ok(barrel.levels.every(level => !level.object.position.z));
  const spotter = model.getObjectByName("Mortar spotter");
  const round = spotter.getObjectByName("Mortar round");
  const { grenadeModel } = await import("../../dist/js/view/combat/grenade-models.js");
  const flying = grenadeModel(spec.shell).build().userData.grenade.model;
  assert.ok(round.visible);
  assert.equal(flying.geometry.type, "SphereGeometry");
  assert.equal(flying.geometry, round.geometry);
  assert.equal(flying.getObjectByName(spotter.name), undefined);
  const perch = spotter.position.clone();
  model.animate(.1);
  assert.ok(spotter.position.y < perch.y);
  model.animate(1.1);
  assert.ok(spotter.position.distanceTo(perch) < 1e-6);
  model.fire();
  model.animate(0);
  assert.equal(model.recoilAmount, 1);
  assert.ok(spotter.scale.x > 0 && !round.visible);
  model.animate(SHOT_SECONDS * .33);
  assert.ok(!round.visible && spotter.position.y > perch.y + .18);
  model.animate(SHOT_SECONDS * .27);
  assert.equal(model.recoilAmount, 0);
  assert.ok(spotter.position.y > perch.y && !round.visible);
  model.animate(SHOT_SECONDS * .4);
  assert.ok(round.visible && spotter.position.distanceTo(perch) < .04);
  assert.equal(other.recoilAmount, 0);
  model.collapse(true);
  assert.ok(spotter.parent.visible && !round.visible);
  model.animate(.5);
  assert.ok(spotter.position.y > perch.y + .5);
  model.animate(.5);
  const landing = spotter.position.y;
  model.animate(.16);
  assert.ok(landing < .25 && spotter.position.y > landing + .1);
  model.animate(.84);
  assert.ok(spotter.parent.visible && spotter.position.y < .2);
  model.collapse(false);
  assert.ok(round.visible && spotter.position.distanceTo(perch) < 1e-6);
});

test("the mortar crew's native clips hold at landing, recover and keep sleeves and joints intact", async t => {
  const { readFileSync } = await import("node:fs");
  const { createCanvas } = await import("@napi-rs/canvas");
  const { gltfLoader } = await import("../../dist/js/engine/render/gltf-loader.js");
  const { createMortarCrew } = await import("../../dist/js/view/combat/mortar-crew.js");
  globalThis.self = globalThis;
  globalThis.createImageBitmap = async () => createCanvas(1, 1);
  t.after(() => { delete globalThis.self; delete globalThis.createImageBitmap; });
  const bytes = readFileSync(new URL("../../dist/assets/props/canoa.glb", import.meta.url));
  const { scene, animations } = await gltfLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), "");
  for (const [name, duration] of Object.entries({ Idle: 1.2, Fire: 2/3, Burst: 2/3, Dead: 2, Look: 3.6 })) {
    assert.ok(Math.abs(animations.find(a => a.name === name)?.duration - duration) < 1e-6, name);
  }
  const crew = createMortarCrew(), mesh = scene.getObjectByName("Canoa");
  crew.add(scene);
  const { skinWeight, skinIndex } = mesh.geometry.attributes, { index } = mesh.geometry;
  assert.equal(mesh.material.userData.toonScatter, true);
  const mask = mesh.geometry.attributes._scatter;
  assert.deepEqual([mask.count, mask.itemSize, mask.normalized], [skinIndex.count, 4, true]);
  const joints = mesh.skeleton.bones, sleeve = new Set(), soles = [];
  for (let i = 0; i < skinIndex.count; i++) {
    if (mesh.geometry.attributes.position.getY(i) < .1) soles.push(i);
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      const joint = joints[skinIndex.getComponent(i, k)], w = skinWeight.getComponent(i, k);
      assert.ok(joint && w >= 0);
      if (w && /^(UpperArm|Forearm)_/.test(joint.name)) sleeve.add(i);
      sum += w;
    }
    assert.ok(Math.abs(sum - 1) < 1e-6);
  }
  assert.ok(sleeve.size);
  const points = () => {
    crew.updateMatrixWorld(true);
    const p = [];
    for (const i of sleeve) p[i] = mesh.getVertexPosition(i, mesh.position.clone());
    return p;
  };
  const rest = points(), bone = name => mesh.skeleton.getBoneByName(name);
  // Compare the actual player local transforms before any posing. Player
  // elbows/knees have non-identity bind axes, so test flexion in model space.
  const { playerBones } = await import("../props/common-rig.mjs");
  for (const ref of playerBones()) {
    const b = bone(ref.name);
    if (ref.parent) assert.equal(b.parent.name,ref.parent.name);
    assert.ok(b.position.distanceTo(ref.position) < 1e-6,ref.name);
    assert.ok(Math.abs(b.quaternion.dot(ref.quaternion)) > .999999,ref.name);
  }
  const basis = new Map(joints.map(b=>[b,b.getWorldQuaternion(mesh.quaternion.clone())]));
  const flexion = b => basis.get(b.parent).clone().multiply(b.quaternion).multiply(basis.get(b).clone().invert());
  crew.userData.modelSlot.filled(null, animations);
  const { pose } = crew.userData, hips = bone("Hips"), lid = bone("LidUpper_L");
  const ready = hips.position.clone(), open = lid.position.y;
  pose(1, .28);
  assert.ok(lid.position.y < open - .04 && hips.position.y > ready.y + .01);
  pose(.5, 0);
  const single = bone("Hand_L").getWorldPosition(mesh.position.clone());
  pose(.5, 0, -1, "Burst");
  assert.ok(bone("Hand_L").getWorldPosition(mesh.position.clone()).distanceTo(single) > .1);
  pose(1, 0, .48);
  assert.ok(hips.position.y > ready.y + .65);
  pose(1, 0, 1.04);
  const landing = hips.position.y;
  pose(1, 0, 1.28);
  assert.ok(hips.position.y > landing + .04);
  pose(1, 0, 2);
  const seated = hips.position.clone();
  assert.ok(seated.y < ready.y - .17);
  pose(.5, 10, 4.3, "Burst");
  assert.ok(hips.position.equals(seated));
  pose(1, 0);
  assert.ok(hips.position.equals(ready) && lid.position.y === open);
  // The elbow should trace both sides of the shoulder-to-glove line
  // without bending the actual joint backwards or skating on the floor.
  const world = n => bone(n).getWorldPosition(mesh.position.clone());
  for (const side of ["_R", "_L"]) {
    pose(1, 0);
    const at = n => world(n + side);
    const foot = at("Foot"), iris = bone("Iris" + side).quaternion.clone();
    const wave = [], lips = [];
    let gaze = 0;
    for (let i = 0; i < 216; i++) {
      pose(1, i / 60);
      const start = at("UpperArm"), e = at("Forearm").sub(start);
      const h = at("Hand").lerp(at("Middle1"), .66).sub(start);
      wave.push((h.x * e.y - h.y * e.x) / Math.hypot(h.x, h.y));
      lips.push(bone("Mouth").position.y);
      gaze = Math.max(gaze, iris.angleTo(bone("Iris" + side).quaternion));
      assert.ok(foot.distanceTo(at("Foot")) < .006);
    }
    assert.ok(Math.min(...wave) < -.04 && Math.max(...wave) > .04);
    assert.ok(Math.max(...lips) - Math.min(...lips) > .011 && gaze > .04);
    let hand;
    for (let i = 0; i < 160; i++) {
      pose(i % 40 / 40, i / 60, -1, i % 80 >= 40 ? "Burst" : "Fire");
      if (hand) assert.ok(hand.distanceTo(at("Hand")) < .07, "no snap between shots");
      hand = at("Hand");
    }
    // Include the exact cooldown boundary and a redraw at the same
    // time. Returning to a moving idle must not flip the arm.
    for (const offset of [0, 13, 43]) {
      pose(1, offset / 60);
      const arm = bone("UpperArm" + side).quaternion, prior = arm.clone();
      for (let i = 1; i <= 96; i++) {
        const apply = () => pose(((i - 1) % 40 + 1) / 40, (offset + i) / 60, -1, i > 80 ? "Idle" : i > 40 ? "Burst" : "Fire");
        apply();
        assert.ok(prior.angleTo(arm) < .56);
        prior.copy(arm);
        apply();
        assert.ok(prior.equals(arm));
      }
    }
    let previous;
    for (let i = 0; i <= 120; i++) {
      pose(1, i / 60, i / 60);
      const orientation = bone("UpperArm" + side).getWorldQuaternion(mesh.quaternion.clone());
      if (previous) assert.ok(previous.angleTo(orientation) < .55, "no twist flip on landing");
      previous = orientation;
    }
  }
  for (const clip of animations) for (const t of clip.tracks[0].times) {
    pose(t / clip.duration, t, clip.name === "Dead" ? t : -1, clip.name === "Look" || clip.name === "Reach" ? "Idle" : clip.name);
    const posed = points();
    if (clip.name !== "Dead" && clip.name !== "Salute") {
      const point = mesh.position.clone();
      assert.ok(Math.abs(Math.min(...soles.map(i => mesh.getVertexPosition(i, point).y))) < .01);
    }
    for (const side of ["_R", "_L"]) {
      const knee = flexion(bone("Calf" + side)), elbow = flexion(bone("Forearm" + side));
      assert.ok(knee.x >= -1e-6 && Math.hypot(knee.y,knee.z) < 1e-6 && knee.w > .35);
      assert.ok(elbow.x < 0 && Math.abs(elbow.z) < 1e-6 && elbow.w > .9);
      const chain = bone("Chain" + side).getWorldQuaternion(mesh.quaternion.clone());
      assert.ok(Math.abs(chain.w) > .998, "chains hang down as the arms swing");
    }
    for (let i = 0; i < index.count; i++) {
      const a = index.getX(i), b = index.getX(i % 3 === 2 ? i - 2 : i + 1);
      if (!rest[a] || !rest[b]) continue;
      const length = rest[a].distanceTo(rest[b]);
      if (length < .001) continue;
      const ratio = posed[a].distanceTo(posed[b]) / length;
      assert.ok(ratio > .69 && ratio < 1.21, `sleeve edge ${a}–${b} scaled by ${ratio}`);
    }
  }
});
