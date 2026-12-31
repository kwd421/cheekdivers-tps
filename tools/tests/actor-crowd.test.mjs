import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { SceneMatrices, poseByQuaternion } from "../../dist/js/engine/core/scene-matrices.js";
import { LiveInstances } from "../../dist/js/engine/render/live-instances.js";
import { ActorCrowd } from "../../dist/js/engine/render/crowd/actor-crowd.js";
import { posedSkeleton } from "../../dist/js/engine/render/crowd/posed-skeleton.js";
import { registerMaterialVariant } from "../../dist/js/engine/render/instance-look.js";
import { bindInstanceRig } from "../../dist/js/engine/render/instance-appearance.js";
import { InstancedSkin } from "../../dist/js/engine/render/actors/instanced-skin.js";
import { PlayerVision } from "../../dist/js/view/game/player-vision.js";

// The actor crowd (engine/render/crowd) draws actor roots as data: its
// matrices, flat skeletons, skin palettes and instance looks give what the
// scene graph and three's own skinning give.
const geometry = new THREE.BoxGeometry(), material = new THREE.MeshStandardMaterial();
const close = (a, b, eps = 1e-9) => a.every((v, i) => Math.abs(v - b[i]) < eps);

// A unit: anchors and a mesh, plus a skin on posed bones with something
// hanging on a bone (Allet's visor rides her head bone).
function skinnedGeometry() {
  const g = new THREE.BoxGeometry(1, 2, 1, 1, 2, 1), count = g.attributes.position.count;
  const index = new Uint16Array(count * 4), weight = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const y = g.attributes.position.getY(i);
    index[i * 4] = y > 0 ? 1 : 0; index[i * 4 + 1] = 2;
    weight[i * 4] = 0.75; weight[i * 4 + 1] = 0.25;
  }
  g.setAttribute("skinIndex", new THREE.BufferAttribute(index, 4));
  g.setAttribute("skinWeight", new THREE.BufferAttribute(weight, 4));
  return g;
}
const skinGeometry = skinnedGeometry(), skinMaterial = new THREE.MeshToonMaterial();
function unit(x) {
  const root = new THREE.Group(), torso = new THREE.Group(), arm = new THREE.Group(), body = new THREE.Mesh(geometry, material);
  root.position.x = x;
  root.add(torso);
  torso.add(arm, body);
  arm.add(new THREE.Mesh(geometry, material));
  const wrapper = new THREE.Group(), rig = new THREE.Object3D();
  wrapper.scale.setScalar(1.2);
  const hips = new THREE.Bone(), spine = new THREE.Bone(), head = new THREE.Bone();
  hips.add(spine); spine.add(head);
  spine.position.y = 0.8; head.position.y = 0.6;
  const bones = [hips, spine, head];
  for (const bone of bones) poseByQuaternion(bone);
  rig.add(hips);
  const skin = new THREE.SkinnedMesh(skinGeometry, skinMaterial);
  rig.add(skin);
  wrapper.add(rig);
  root.add(wrapper);
  rig.updateMatrixWorld(true);
  skin.bind(new THREE.Skeleton(bones));
  const visor = new THREE.Mesh(geometry, material);
  visor.position.z = 0.3;
  head.add(visor);
  return { root, torso, arm, body, rig, bones, skin, visor };
}

test("crowd walks give three's world matrices; posed bones are flat and only what hangs on them is written", () => {
  const scene = new THREE.Scene(), units = new Set(), crowd = new ActorCrowd(units), matrices = new SceneMatrices(units);
  const a = unit(0), b = unit(3), loose = unit(-3);
  scene.add(a.root, b.root, loose.root);
  units.add(a.root).add(b.root);
  const hand = new THREE.Group();
  for (let i = 0; i < 24; i++) {
    a.root.position.z = i * .1; a.torso.rotation.y = i * .2; b.arm.position.y = i % 3;
    loose.arm.rotation.x = i * .3;
    a.bones[1].quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), i * .1);
    if (i % 3 === 0) b.bones[2].quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), i * .05);
    if (i === 5) a.arm.add(hand);           // structure changes rebuild the plan
    if (i === 9) b.torso.add(hand);
    if (i === 12) hand.removeFromParent();
    b.torso.visible = i % 4 !== 1;          // a hidden branch keeps its last matrices
    matrices.update(scene, null);
    crowd.update(scene, null);
    const ours = [];
    scene.traverseVisible(o => { if (!o.isBone) ours.push([o, o.matrixWorld.clone()]); });
    const rigs = [a, b].map(u => {
      const posed = posedSkeleton(u.skin.skeleton), rig = u.rig.matrixWorld.clone();
      return u.bones.map((_, k) => new THREE.Matrix4().fromArray(posed.model, k * 16).premultiply(rig));
    });
    scene.updateMatrixWorld(true);
    for (const [o, m] of ours) assert.ok(close(m.elements, o.matrixWorld.elements), `${i}: ${o.type}`);
    [a, b].forEach((u, k) => u.bones.forEach((bone, j) =>
      assert.ok(close(rigs[k][j].elements, bone.matrixWorld.elements), `${i}: bone ${j}`)));
  }
  assert.ok(crowd.skipped > 0);
});

test("a posed skeleton's palette is three's skinning, and is not recomputed when the actor only moves", () => {
  const scene = new THREE.Scene(), units = new Set(), crowd = new ActorCrowd(units), u = unit(1);
  scene.add(u.root); units.add(u.root);
  const skin = new InstancedSkin(3, 2), expected = new THREE.Matrix4(), got = new THREE.Matrix4();
  const check = () => {
    crowd.update(scene, null);
    skin.write(0, u.skin, 1);
    scene.updateMatrixWorld(true);
    u.skin.skeleton.bones.forEach((bone, k) => {
      expected.multiplyMatrices(u.skin.bindMatrixInverse, bone.matrixWorld)
        .multiply(u.skin.skeleton.boneInverses[k]).multiply(u.skin.bindMatrix);
      got.fromArray(skin.data, k * 16);
      assert.ok(close(got.elements, expected.elements, 1e-5), `bone ${k}`);
    });
  };
  u.bones[1].quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), .4);
  check();
  const posed = posedSkeleton(u.skin.skeleton), revision = posed.revision;
  u.root.position.set(4, 0, -2);
  u.root.rotation.y = 1;
  check();
  assert.equal(posed.revision, revision);
  u.bones[2].quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), .7);
  check();
  assert.equal(posed.revision, revision + 1);
});

function camera() {
  const view = new THREE.PerspectiveCamera(60, 1, .1, 80);
  view.position.z = 12;
  view.updateMatrixWorld();
  return view;
}

test("units drawn only through batches leave three's traversal; an open unit's batched parts leave its draw", () => {
  const scene = new THREE.Scene(), units = new Set(), crowd = new ActorCrowd(units), batches = new LiveInstances(scene, crowd);
  const view = camera(), a = unit(-1), b = unit(1), hidden = unit(0), lit = unit(2);
  lit.torso.add(new THREE.PointLight());      // three must still see the light
  hidden.root.visible = false;
  for (const u of [a, b, hidden, lit]) { scene.add(u.root); units.add(u.root); }
  batches.begin(view);
  assert.deepEqual([a, b, hidden, lit].map(u => u.root.visible), [false, false, false, true]);
  assert.equal(batches.batchedUnits, 2);
  // What hangs on a flat skeleton's bone receives ground marks like the rest.
  assert.equal(batches.records.get(a.visor).receiver, true);
  assert.equal(lit.body.layers.mask, 0);
  assert.equal(a.body.layers.mask, 1);
  batches.end();
  assert.deepEqual([a, b, hidden, lit].map(u => u.root.visible), [true, true, false, true]);
  assert.equal(lit.body.layers.mask, 1);
  // A part alone in its batch still batches (the visor of only one unit).
  const solo = new THREE.Mesh(new THREE.SphereGeometry(), material);
  a.torso.add(solo);
  batches.begin(view);
  assert.equal(a.root.visible, false);
  batches.end();
  batches.dispose();
});

test("flash and fade copies batch with their base and carry their own emissive and opacity", () => {
  const scene = new THREE.Scene(), units = new Set(), crowd = new ActorCrowd(units), batches = new LiveInstances(scene, crowd);
  const view = camera(), a = unit(-1), b = unit(1);
  for (const u of [a, b]) { scene.add(u.root); units.add(u.root); }
  const flash = skinMaterial.clone();
  flash.emissive.set(1, 0.5, 0.25); flash.emissiveIntensity = 2;
  registerMaterialVariant(flash, skinMaterial);
  b.skin.material = flash;
  batches.begin(view);
  const skins = batches.batches.filter(batch => batch.skin && batch.mesh.count);
  assert.equal(skins.length, 1);
  assert.equal(skins[0].mesh.count, 2);
  const looks = [0, 1].map(i => Array.from(skins[0].look.array.slice(i * 4, i * 4 + 4)));
  assert.ok(looks.some(l => close(l, [2, 1, 0.5, 1], 1e-6)) && looks.some(l => close(l, [0, 0, 0, 1], 1e-6)));
  assert.deepEqual([a.root.visible, b.root.visible], [false, false]);
  batches.end();
  const fade = skinMaterial.clone();
  fade.transparent = true; fade.opacity = 0.4;
  registerMaterialVariant(fade, skinMaterial);
  b.skin.material = fade;
  batches.begin(view);
  const drawn = batches.batches.filter(batch => batch.skin && batch.mesh.count);
  assert.equal(drawn.length, 2);
  const seeThrough = drawn.find(batch => batch.mesh.material.transparent);
  assert.ok(Math.abs(seeThrough.look.array[3] - 0.4) < 1e-6);
  assert.equal(b.root.visible, false);
  batches.end();
  batches.dispose();
});

test("units walking in and out of a building find room in both shades' batches, reserved at load", () => {
  const scene = new THREE.Scene(), units = new Set(), crowd = new ActorCrowd(units), batches = new LiveInstances(scene, crowd);
  const view = camera(), a = unit(-1), b = unit(1), c = unit(2), sample = unit(0);
  const house = { x: 2, z: 0, c: 1, s: 0, hw: 0.5, hd: 1, floor: -1, roof: 3 };
  const player = new THREE.Group();
  const vision = Object.assign(Object.create(PlayerVision.prototype),
    { indoorRooms: [house], actorIndoor: new WeakMap(), player: { root: player }, render: { actorRoots: units } });
  for (const u of [a, b, c]) {
    u.root.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
    scene.add(u.root); units.add(u.root);
  }
  sample.root.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  vision.eachShade([sample.root], () => batches.prepare([], [sample.root]));
  assert.deepEqual([a, b, c].map(u => u.skin.receiveShadow), [true, true, false], "each as it stands");
  scene.add(sample.root); units.add(sample.root); // Sent out during the raid.
  const reserved = batches.batches.map(batch => [batch, batch.capacity, batch.mesh.geometry]);
  const draw = (...at) => {
    [a, b, c, sample].forEach((u, i) => { u.root.position.x = at[i]; vision.updateActorIndoor(u.root); });
    batches.begin(view);
    assert.deepEqual([a, b, c, sample].map(u => u.root.visible), [false, false, false, false], "all in batches");
    batches.end();
    assert.equal(batches.batches.length, reserved.length, "no batch made in play");
    for (const [batch, capacity, shell] of reserved) {
      assert.equal(batch.capacity, capacity, "nor grown");
      assert.equal(batch.mesh.geometry, shell);
    }
  };
  draw(-1, 1, 2, 0);
  draw(-2, -1, 0, 1);
  draw(2, 2.2, 1.8, 2.1);
  batches.dispose();
});

test("a root's beforeDraw runs once a frame, before its matrices", () => {
  const scene = new THREE.Scene(), units = new Set(), crowd = new ActorCrowd(units), u = unit(0);
  scene.add(u.root); units.add(u.root);
  let calls = 0;
  u.root.userData.beforeDraw = () => { calls++; u.torso.position.y = 2; };
  crowd.update(scene, null);
  assert.equal(calls, 1);
  assert.equal(u.body.matrixWorld.elements[13], 2);
});

test("a posed skeleton's chain gives a bone's rig matrix from its current locals, mid-pose", () => {
  const scene = new THREE.Scene(), u = unit(0);
  scene.add(u.root);
  const posed = posedSkeleton(u.skin.skeleton), rigInverse = new THREE.Matrix4();
  u.bones[1].quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), .3);
  u.bones[2].position.y = 0.7;
  scene.updateMatrixWorld(true);
  rigInverse.copy(u.rig.matrixWorld).invert();
  const live = posed.chain(2), expected = new THREE.Matrix4().multiplyMatrices(rigInverse, u.bones[2].matrixWorld);
  assert.ok(close(Array.from(live.slice(32, 48)), expected.elements, 1e-9));
});

test("a branch marked worldOnRead is left to its readers while it draws nothing, and walked once a mesh joins it", () => {
  const scene = new THREE.Scene(), units = new Set(), crowd = new ActorCrowd(units), u = unit(0);
  const slide = new THREE.Group(), inner = new THREE.Group();
  slide.userData.worldOnRead = true;
  slide.add(inner);
  u.torso.add(slide);
  scene.add(u.root); units.add(u.root);
  crowd.update(scene, null);
  const walked = crowd.walked, before = slide.matrixWorld.clone();
  u.root.position.x = 2;
  slide.position.z = 0.1;
  crowd.update(scene, null);
  assert.equal(crowd.walked, walked);
  assert.ok(close(slide.matrixWorld.elements, before.elements));
  // A reader refreshes it: three's world matrix.
  slide.updateWorldMatrix(true, false);
  const read = slide.matrixWorld.clone();
  scene.updateMatrixWorld(true);
  assert.ok(close(read.elements, slide.matrixWorld.elements));
  inner.add(new THREE.Mesh(geometry, material));
  u.root.position.x = 3;
  crowd.update(scene, null);
  assert.equal(crowd.walked, walked + 3);
  const ours = slide.children[0].children[0].matrixWorld.clone();
  scene.updateMatrixWorld(true);
  assert.ok(close(ours.elements, slide.children[0].children[0].matrixWorld.elements));
});

test("the camera and shadow walk see only this frame's batches, in warmup order", () => {
  const scene = new THREE.Scene(), roots = new Set(), crowd = new ActorCrowd(roots);
  const live = new LiveInstances(scene, crowd), view = camera();
  for (const u of [unit(0), unit(2)]) { scene.add(u.root); roots.add(u.root); }
  live.prepare([], [...roots]);
  const all = [...live.root.children];
  assert.ok(all.length);
  live.end();
  for (const showing of [true, false, true]) {
    for (const root of roots) root.visible = showing;
    live.begin(view);
    const active = all.filter(mesh => mesh.visible);
    assert.equal(active.length > 0, showing);
    assert.ok(active.length < all.length, "reserved fades stay out of the draw");
    assert.deepEqual(live.root.children.map(m => m.id), active.map(m => m.id));
    live.end();
    assert.equal(live.root.visible, false);
    assert.ok(all.every(m => m.parent === live.root && !m.visible));
    assert.equal(live.root.children.length, all.length);
  }
  live.dispose();
  assert.equal(live.root.children.length, 0);
});

test("a shared rig keeps each face, blink and muzzle light on its own row, including a reused row", () => {
  const scene = new THREE.Scene(), roots = new Set(), live = new LiveInstances(scene, new ActorCrowd(roots));
  const view = camera(), geo = skinnedGeometry(), shared = { value: new THREE.Vector4() };
  geo.morphAttributes.position = [geo.attributes.position.clone()];
  geo.morphTargetsRelative = true;
  const mat = new THREE.ShaderMaterial({ uniforms: { flashAt: shared, dizzy: { value: new THREE.Vector2() } } });
  mat.userData.rigSurface = {};
  const a = unit(-1), b = unit(1);
  for (const [i, u] of [a, b].entries()) {
    const mesh = u.skin;
    mesh.geometry = geo;
    mesh.material = mat;
    mesh.userData.iris = true;
    mesh.updateMorphTargets();
    mesh.morphTargetInfluences[0] = i + .25;
    mesh.onBeforeRender = () => {};
    u.flash = new THREE.Vector4(i, 3, -4, 1 - i);
    u.eyes = new THREE.Vector2(i, -1);
    bindInstanceRig(mesh, u.flash, u.eyes);
    scene.add(u.root);
    roots.add(u.root);
  }
  live.prepare([], [...roots]);
  const batch = live.root.children.find(o => o.material.defines?.REED_RIG);
  assert.equal(batch.material.uniforms.flashAt, shared);
  assert.equal(batch.material.defines.REED_EYES, 1);
  assert.equal(mat.defines.REED_RIG, undefined);
  const tex = batch.morphTexture;
  assert.equal(tex.image.height, 2);
  live.end();
  const check = units => {
    live.begin(view);
    assert.equal(batch.count, units.length);
    for (const [i, u] of units.entries()) {
      const attr = batch.geometry.attributes;
      assert.deepEqual(new THREE.Vector4().fromBufferAttribute(attr.reedInstanceLook, i), u.flash);
      assert.deepEqual(new THREE.Vector2().fromBufferAttribute(attr.reedEyes, i), u.eyes);
      assert.equal(tex.image.data[i * 2 + 1], u.skin.morphTargetInfluences[0]);
    }
    live.end();
  };
  check([a, b]);
  a.root.visible = false;
  b.eyes.set(.5, 1);
  b.flash.set(-1, -2, -3, 1);
  b.skin.morphTargetInfluences[0] = .375;
  check([b]);
  a.root.visible = true;
  a.skin.onBeforeRender = () => {};
  assert.equal(live.record(a.skin, true), null, "unregistered hooks draw individually");
  check([b]);
  live.dispose();
  assert.equal(batch.morphTexture, null);
});

test("skin uploads share identical poses only, never reordered limbs, stale frames or different binds", () => {
  const pages = new WeakMap(), body = new InstancedSkin(3, 12, pages), kit = new InstancedSkin(3, 12, pages);
  const a = unit(-1).skin, b = unit(2).skin, c = unit(0).skin;
  const draw = (skin, parts, frame) => {
    parts.forEach((m, i) => skin.write(i, m, frame));
    skin.upload(parts.length);
    return skin.uniform.value;
  };
  const source = draw(body, [a, b], 1);
  assert.equal(source.image.height, 12, "pool capacity stays on the GPU");
  assert.equal(source.userData.streamRows, 2, "only active skeletons are sent");
  const version = source.version;
  assert.equal(draw(kit, [a, b], 1), source);
  assert.equal(source.version, version, "no second transfer");
  draw(body, [a, b], 2);
  assert.notEqual(draw(kit, [b, a], 2), source);
  draw(body, [a, b], 3);
  assert.notEqual(draw(kit, [a, c], 3), source);
  draw(body, [a, b], 4);
  assert.equal(draw(kit, [a], 4), source);
  assert.notEqual(draw(kit, [a], 5), source, "the first draw in a new frame must refresh its own rows");
  draw(body, [a], 6);
  assert.notEqual(draw(kit, [a, b], 6), source, "the last row cannot come from a prior frame");
  draw(body, [a, b], 7);
  b.bindMatrix.makeTranslation(0, 1, 0);
  assert.notEqual(draw(kit, [a, b], 7), source);
  assert.equal(draw(kit, [a, b], 8), kit.texture);
  assert.equal(draw(body, [a, b], 8), kit.texture);
  let freed = 0;
  kit.texture.addEventListener("dispose", () => freed++);
  body.dispose();
  assert.equal(freed, 0, "borrowing the palette does not transfer ownership");
  kit.dispose();
  assert.equal(freed, 1);
});

test("unchanged instance streams keep pending uploads as a crowd shrinks and grows", () => {
  const scene = new THREE.Scene(), batch = new LiveInstances(scene);
  const a = new THREE.Mesh(geometry, material), b = new THREE.Mesh(geometry, material);
  const camera = new THREE.PerspectiveCamera(60, 1, .1, 100);
  camera.position.z = 8;
  camera.updateMatrixWorld();
  scene.add(a, b);
  batch.prepare();
  const [{ mesh, look }] = batch.batches, matrix = mesh.instanceMatrix;
  function draw(n) {
    scene.updateMatrixWorld();
    batch.begin(camera);
    assert.equal(mesh.count, n);
    batch.end();
    return [matrix.version, look.version];
  }
  const first = draw(2);
  b.visible = false;
  assert.deepEqual(draw(1), first);
  assert.equal(matrix.updateRanges[0].count, 2 * matrix.itemSize);
  matrix.clearUpdateRanges();
  b.visible = true;
  b.position.x = 1;
  const moved = draw(2);
  assert.deepEqual(moved, [first[0] + 1, first[1]]);
  assert.equal(matrix.getComponent(1, 12), 1);
  assert.deepEqual(draw(2), moved);
  // While hidden from the shadow and colour passes the pending range can
  // shrink. The old second slot must be submitted again on re-entry.
  a.position.x = -1;
  b.visible = false;
  const short = draw(1);
  assert.equal(matrix.updateRanges[0].count, matrix.itemSize);
  b.visible = true;
  assert.deepEqual(draw(2), [short[0] + 1, short[1]]);
  assert.equal(matrix.updateRanges[0].count, matrix.array.length);
  batch.dispose();
});

test("gathered loose parts agree with a fresh walk, including custom transforms and projection exclusions", () => {
  const scene = new THREE.Scene(), matrices = new SceneMatrices(), batch = new LiveInstances(scene);
  const rig = new THREE.Group(), spot = new THREE.Group(), skip = new THREE.Group(), custom = new THREE.Group();
  spot.userData.groundProjectionReceiver = false;
  skip.renderOrder = 1;
  custom.updateMatrixWorld = function (force) { THREE.Group.prototype.updateMatrixWorld.call(this, force); };
  const add = (parent, x) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.x = x;
    parent.add(mesh);
    return mesh;
  };
  scene.add(rig, spot, skip, custom);
  const first = add(rig, 1), other = add(custom, 2), excluded = add(spot, 3), own = add(skip, 4);
  add(spot, -3);
  const spare = add(rig, -1);
  spare.visible = false;
  batch.prepare();
  const camera = new THREE.PerspectiveCamera(60, 1, .1, 100);
  camera.position.z = 8;
  camera.updateMatrixWorld();
  function snapshot(gather) {
    matrices.update(scene, camera, gather);
    batch.begin(camera, null, null, null, gather ? matrices : null);
    try {
      assert.equal(own.layers.mask, 1);
      assert.equal(excluded.layers.mask, 0);
      return batch.batches.map(({ mesh }) => [mesh.userData.groundProjectionReceiver,
        ...Array.from({ length: mesh.count }, (_, i) => mesh.instanceMatrix.getComponent(i, 12))]);
    } finally { batch.end(); }
  }
  const regular = snapshot(false);
  assert.deepEqual(snapshot(true), regular);
  assert.deepEqual(regular.map(row => row.slice(1)), [[1, 2], [3, -3]]);
  first.visible = false;
  spare.visible = true;
  other.position.y = .25;
  assert.deepEqual(snapshot(true), snapshot(false));
  custom.visible = false;
  assert.deepEqual(snapshot(true), snapshot(false));
  assert.ok([first, spare, other, excluded].every(o => o.layers.mask === 1));
  batch.dispose();
});
