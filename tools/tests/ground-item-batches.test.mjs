import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { LiveInstances } from "../../dist/js/engine/render/live-instances.js";
import { StaticShadowCache, asHeld, prepareStaticShadow } from "../../dist/js/engine/core/shadow-cache.js";
import { finalizeStaticMatrices, partitionInstances } from "../../dist/js/engine/core/static-world.js";
import { installInstanceDetails, registerInstanceDetail } from "../../dist/js/engine/render/model-lod.js";
import { seeShadowProxies } from "../../dist/js/engine/render/shadow-proxy.js";
import { disposeWorld } from "../../dist/js/engine/game/world-lifecycle.js";
import { PlayerOcclusionReveal } from "../../dist/js/view/game/player-occlusion-reveal.js";
import { prepareBlockers } from "../../dist/js/view/game/occlusion-stencil.js";

// Items lying on the floor (world/geometry/ground-items.js) come from pools
// and draw in batches. A batch or material first needed when one drops would
// be made in a live raid frame, so the pools are readied as they will lie.
const geometry = new THREE.BoxGeometry();
const reveal = () => Object.assign(Object.create(PlayerOcclusionReveal.prototype), { materials: new Map(), originals: [] });

test("nearby shadows survive a whole stand switching to and from billboards", t => {
  const scene = new THREE.Scene(), root = new THREE.Group(), wood = new THREE.Group();
  scene.add(root); root.add(wood);
  wood.position.set(125, 3, -31);
  const near = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial(), 3);
  near.castShadow = true;
  near.customDepthMaterial = new THREE.MeshDepthMaterial();
  for (let i = 0; i < 3; i++) near.setMatrixAt(i, new THREE.Matrix4().makeTranslation(0, 7, 15 * i));
  registerInstanceDetail(near, [new THREE.PlaneGeometry()], [0, 52], 24);
  wood.add(near);
  const hideable = new THREE.InstancedMesh(geometry, near.material, 1);
  const fading = new THREE.InstancedMesh(geometry, near.material, 1);
  hideable.castShadow = fading.castShadow = true;
  hideable.userData.hideable = true;
  registerInstanceDetail(hideable, [new THREE.PlaneGeometry()], [0, 52], 24);
  registerInstanceDetail(fading, [new THREE.PlaneGeometry(), null], [0, 52, 70], 24);
  wood.add(hideable, fading);
  partitionInstances(root, new Set(), 24, { merge: true });
  installInstanceDetails(root);
  finalizeStaticMatrices(root, new Set());
  const sun = new THREE.DirectionalLight(), eye = new THREE.PerspectiveCamera();
  seeShadowProxies(sun.shadow.camera, eye);
  let seen = 0, fail = false;
  const shadowMap = { enabled: true, render(lights, group) {
    group.traverseVisible(o => { if (o.userData.shadowProxy) seen += o.count; });
    if (fail) throw new Error("interrupted shadow pass");
  } };
  const cache = new StaticShadowCache({ scene, sun, renderer: { shadowMap } }, { root });
  t.after(() => cache.dispose());
  const [proxies] = cache.group.children, [caster] = proxies.children, lod = near.parent;
  assert.equal(cache.group.children.length, 1);
  assert.equal(proxies.children.length, 1);
  assert.equal(proxies.visible, false, "the camera skips the whole branch");
  assert.equal(cache.copy.material.colorWrite, false);
  assert.equal(cache.copy.material.depthWrite, false);
  assert.ok(hideable.castShadow && fading.castShadow, "visibility-dependent levels still cast live");
  assert.ok(caster.castShadow && !caster.layers.test(eye.layers) && caster.layers.test(sun.shadow.camera.layers));
  assert.equal(caster.geometry, near.geometry);
  assert.equal(caster.customDepthMaterial, near.customDepthMaterial);
  assert.equal(caster.instanceMatrix, near.instanceMatrix);
  assert.ok(caster.matrixWorld.equals(near.matrixWorld));
  for (const [z, level] of [[53, 1], [46.81, 1], [46.79, 0], [51.99, 0], [52.01, 1]]) {
    eye.position.setFromMatrixPosition(lod.matrixWorld).z += z;
    eye.updateMatrixWorld();
    lod.update(eye);
    assert.equal(lod.getCurrentLevel(), level);
    assert.ok(lod.levels.every(({ object }) => !object.castShadow));
    assert.equal(caster.count, 3);
  }
  cache.suspended = true;
  shadowMap.render([sun], scene, eye);
  assert.equal(seen, 3, "the live fallback sees the fixed tree shapes");
  assert.equal(proxies.visible, false);
  fail = true;
  assert.throws(() => shadowMap.render([sun], scene, eye), /interrupted shadow pass/);
  assert.equal(proxies.visible, false, "even a failed fallback restores camera visibility");
});

test("the sun bakes only nearby cells at every quality and the world owns their buffers", () => {
  const scene = new THREE.Scene(), root = new THREE.Group(), sun = new THREE.DirectionalLight();
  const shape = new THREE.BoxGeometry(), material = new THREE.MeshBasicMaterial();
  const wood = new THREE.InstancedMesh(shape, material, 64);
  wood.castShadow = true;
  for (let i = 0; i < 64; i++) wood.setMatrixAt(i, new THREE.Matrix4().makeTranslation(i < 32 ? 0 : 144, 0, i % 16));
  registerInstanceDetail(wood, [new THREE.PlaneGeometry()], [0, 52], 24);
  root.add(wood);
  scene.add(root);
  partitionInstances(root, new Set(), 24);
  installInstanceDetails(root);
  finalizeStaticMatrices(root, new Set());
  const sunOffset = new THREE.Vector3(0, 66, -88), eye = new THREE.PerspectiveCamera();
  sun.position.copy(sunOffset);
  sun.updateMatrixWorld();
  seeShadowProxies(sun.shadow.camera, eye);
  Object.assign(sun.shadow.camera, { left: -36, right: 36, top: 36, bottom: -36, near: 1, far: 250 });
  const passes = [], shadowMap = { enabled: true, render(lights, group) {
    sun.shadow.updateMatrices(sun);
    let count = 0;
    group.traverseVisible(o => {
      if (o.userData.shadowProxy && o.intersectsFrustum(sun.shadow.getFrustum())) count += o.count;
    });
    passes.push(count);
  } };
  const render = { scene, sun, sunOffset, shadowCenter: new THREE.Vector3(), sunStep: 0,
    shadowRight: new THREE.Vector3(-1, 0, 0), shadowUp: new THREE.Vector3(0, .8, .6),
    renderer: { shadowMap, renderLists: { dispose() {} }, getContext: () => ({ isContextLost: () => true }) } };
  const cache = new StaticShadowCache(render, { root });
  let meshesFreed = 0, geometriesFreed = 0;
  let copies = 0;
  cache.group.traverse(mesh => {
    if (!mesh.userData.shadowProxy) return;
    copies++;
    mesh.addEventListener("dispose", () => meshesFreed++);
  });
  assert.equal(copies, 2);
  shape.addEventListener("dispose", () => geometriesFreed++);
  try {
    for (const [size, target] of [[1024, 1536], [2048, 3072], [4096, 4096]]) {
      sun.shadow.mapSize.set(size, size);
      shadowMap.render([sun], scene, eye);
      assert.equal(cache.target.width, target);
      cache.group.traverseVisible(mesh => assert.ok(!mesh.userData.shadowProxy, "bake leaves the branch closed"));
      assert.equal(cache.texelExact(), size !== 4096);
      assert.equal(cache.half, 54);
      render.shadowCenter.x = 17.9;
      shadowMap.render([sun], scene, eye);
      assert.deepEqual(passes.splice(0), [32, 0, 0], "one cell baked once, none drawn live");
      render.shadowCenter.x = 18;
      assert.ok(cache.stale());
      render.shadowCenter.x = 0;
    }
    // The 4096 cache covers 108 m and the live map covers 72 m. Moving
    // the focus one live texel must not change the cached sampling phase.
    const point = new THREE.Vector3(), texel = 72 / 4096;
    for (const index of [-1025, 0, 1025]) {
      render.shadowCenter.copy(render.shadowRight).multiplyScalar(index * texel)
        .addScaledVector(render.shadowUp, -index * texel);
      sun.target.position.copy(render.shadowCenter);
      sun.position.copy(render.shadowCenter).add(sunOffset);
      sun.target.updateMatrixWorld(); sun.updateMatrixWorld();
      cache.bake(eye);
      point.set(0, 0, 0).applyMatrix4(cache.viewProjection);
      for (const ndc of [point.x, point.y]) {
        const phase = (ndc * .5 + .5) * cache.target.width;
        assert.ok(Math.abs(phase % 1 - .5) < 1e-7);
      }
      assert.equal(sun.shadow.camera.left, -36);
      assert.equal(sun.shadow.camera.right, 36);
    }
  } finally { cache.dispose(); }
  assert.equal(meshesFreed, 0);
  disposeWorld(render, { root });
  assert.equal(meshesFreed, 2);
  assert.equal(geometriesFreed, 1);
});

test("a fresh sun cache can move along the light while a reused one keeps its depths", () => {
  const sun = new THREE.DirectionalLight(), shadowCenter = new THREE.Vector3();
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 250 });
  sun.shadow.camera.updateProjectionMatrix();
  const sunOffset = new THREE.Vector3(0, 66, -88), axis = sunOffset.clone().normalize();
  const render = { sun, shadowCenter, sunOffset, sunStep: 0, shadowRight: new THREE.Vector3(1, 0, 0),
    shadowUp: new THREE.Vector3(0, .8, .6) };
  const cache = Object.assign(Object.create(StaticShadowCache.prototype), {
    render, center: shadowCenter.clone(), axis: axis.clone(), held: [], depthOrigin: 0, step: 0, half: 33, target: { width: 1536 },
  });
  const move = (along, across = 0) => {
    shadowCenter.copy(axis).multiplyScalar(along).setX(across);
    sun.target.position.copy(shadowCenter);
    sun.position.copy(shadowCenter).add(sunOffset);
    sun.updateMatrixWorld(); sun.target.updateMatrixWorld();
    cache.alignDepthForBlit();
    sun.shadow.updateMatrices(sun);
    assert.ok(sun.shadow.getFrustum().containsPoint(shadowCenter), "the actor remains in the live shadow");
    assert.ok(sun.position.clone().sub(sun.target.position).distanceTo(sunOffset) < 1e-8);
  };
  move(3);
  assert.equal(cache.stale(), false);
  assert.ok(sun.target.position.length() < 1e-8);
  move(140);
  assert.equal(cache.stale(), true);
  assert.ok(sun.target.position.distanceTo(shadowCenter) < 1e-8);
  cache.center.copy(shadowCenter);
  cache.depthOrigin = axis.dot(sun.target.position);
  move(141, 2);
  assert.equal(cache.stale(), false);
  assert.ok(Math.abs(axis.dot(sun.target.position) - 140) < 1e-8);
  move(146, 24);
  assert.equal(cache.stale(), true);
  assert.ok(sun.target.position.distanceTo(shadowCenter) < 1e-8);
});

test("a dropped item draws in the batch and material its pool was given at load", () => {
  const scene = new THREE.Scene(), batches = new LiveInstances(scene), raid = { reveal: reveal() };
  const material = new THREE.MeshToonMaterial(), camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  camera.position.z = 10;
  camera.updateMatrixWorld();
  const pool = Array.from({ length: 3 }, () => {
    const root = new THREE.Group(), mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    prepareStaticShadow(root);
    return root;
  });
  prepareBlockers(pool, raid);
  asHeld(pool, () => batches.prepare(pool));
  assert.ok(pool.every(root => root.children[0].castShadow), "the pooled ones cast as before");
  const made = batches.batches.map(b => [b, b.capacity, b.mesh.geometry]), copies = raid.reveal.materials.size;

  const cache = Object.assign(Object.create(StaticShadowCache.prototype), { group: new THREE.Group(), held: [] });
  for (let round = 0; round < 2; round++) { // Dropped, picked up, dropped again.
    pool.forEach((root, i) => { root.position.x = i; scene.add(root); raid.reveal.registerBlockers(root); cache.hold(root); });
    scene.updateMatrixWorld(true);
    batches.begin(camera);
    assert.equal(batches.batches.reduce((n, b) => n + b.mesh.count, 0), pool.length, "all in batches");
    batches.end();
    assert.deepEqual(batches.batches.map(b => [b, b.capacity, b.mesh.geometry]), made, "none made or grown");
    assert.equal(raid.reveal.materials.size, copies, "no material made");
    for (const root of pool) { raid.reveal.unregisterBlockers(root); cache.releaseHeld(root); root.removeFromParent(); }
  }
  batches.dispose();
});

test("a card lying flat keeps its own material, so every kind of card shares one batch", () => {
  const own = reveal(), card = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ transparent: true }));
  card.userData.liesFlat = true;
  const before = card.material;
  own.registerBlockers(card);
  assert.equal(card.material, before);
  assert.equal(own.materials.size, 0);
});

test("unloading a map releases the placed rig's palette without releasing a shared one", () => {
  const scene = new THREE.Scene(), root = new THREE.Group();
  const palettes = [new THREE.Skeleton([new THREE.Bone()]), new THREE.Skeleton([new THREE.Bone()])];
  const released = [];
  scene.add(root);
  for (const skeleton of palettes) {
    skeleton.computeBoneTexture();
    skeleton.boneTexture.addEventListener("dispose", () => released.push(skeleton));
    for (let i = 0; i < 2; i++) {
      const mesh = new THREE.SkinnedMesh();
      mesh.bind(skeleton);
      root.add(mesh);
    }
  }
  const [placed, shared] = palettes;
  shared.userData = { shared: true };
  const original = shared.boneTexture;
  disposeWorld({ scene, renderer: {
    renderLists: { dispose() {} }, getContext: () => ({ isContextLost: () => true }),
  } }, { root });
  assert.deepEqual(released, [placed]);
  assert.equal(placed.boneTexture, null);
  assert.equal(shared.boneTexture, original);
  shared.dispose();
});
