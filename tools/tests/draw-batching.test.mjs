import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { createCanvas } from "@napi-rs/canvas";
import { LiveInstances } from "../../dist/js/engine/render/live-instances.js";
import { seeShadowProxies } from "../../dist/js/engine/render/shadow-proxy.js";
import { registerInstanceCell, registerInstanceDetail, installInstanceDetails, createModelLod, prepareProjectedLods, installProjectedLods } from "../../dist/js/engine/render/model-lod.js";
import { SpatialInstances } from "../../dist/js/engine/render/spatial-instances.js";
import { createNameLabel, disposeNameLabels } from "../../dist/js/engine/ui/actors/name-label.js";
import { FlashEffect } from "../../dist/js/engine/flash-effect.js";
import { PlayerVision } from "../../dist/js/view/game/player-vision.js";
import { TextureAtlas } from "../../dist/js/engine/render/texture-atlas.js";

function camera() {
  const view = new THREE.PerspectiveCamera(60, 1, .1, 80);
  view.position.z = 10;
  view.updateMatrixWorld();
  return view;
}

test("live batches consume only attached leases and preserve transforms, UVs and original draws", () => {
  const scene = new THREE.Scene(), batches = new LiveInstances(scene), view = camera();
  const geometry = new THREE.PlaneGeometry(), material = new THREE.MeshBasicMaterial({ transparent: true });
  const root = new THREE.Group(), held = new THREE.Group();
  const a = new THREE.Mesh(geometry, material.clone()), b = new THREE.Mesh(geometry, material.clone());
  const tint = new THREE.Color(.2, .4, .6), rect = new THREE.Vector4(.25, .5, .1, .2);
  a.material.instanceAppearance = { material };
  const original = b.material;
  original.instanceAppearance = { material, color: tint, uv: rect, opacity: .75 };
  root.add(a);
  held.add(b);
  scene.add(root);
  batches.prepare([held]);
  const [{ mesh }] = batches.batches;
  const translate = new THREE.Matrix4();
  assert.ok(mesh.isInstancedMesh);
  const draw = count => {
    scene.updateMatrixWorld();
    batches.begin(view);
    assert.equal(mesh.count, count);
  };
  draw(1);
  assert.equal(a.layers.mask, 0);
  batches.end();
  assert.equal(a.layers.mask, 1);
  assert.equal(mesh.visible, false);

  b.position.set(2, 1, -2);
  scene.add(held);
  draw(2);
  mesh.getMatrixAt(0, translate); // Transparent: farther entry goes first.
  assert.deepEqual(translate.elements.slice(12, 15), [2, 1, -2]);
  assert.equal(mesh.geometry.attributes.reedInstanceUv.getX(0), .25);
  assert.equal(mesh.geometry.attributes.reedInstanceTint.getW(0), .75);
  batches.end();

  // A fade or another material override uses the original scene draw.
  b.material = material.clone();
  draw(1);
  assert.equal(b.layers.mask, 1);
  batches.end();
  b.material = original;
  held.visible = false;
  draw(1);
  batches.end();
  held.visible = true;
  held.removeFromParent();
  draw(1);
  batches.end();
  scene.add(held);
  b.userData.renderPipeline = false;
  draw(1);
  batches.end();
  batches.dispose();
  assert.equal(mesh.parent, null);
});

test("still and deployed props keep separate program selections with the same look and lifetime", () => {
  const scene = new THREE.Scene(), batches = new SpatialInstances(scene);
  const material = new THREE.MeshToonMaterial(), live = new THREE.Mesh(new THREE.BoxGeometry(), material);
  material.userData.sharedLook = true; // SceneLook's scene-owned shared variant.
  material.onBeforeCompile = shader => { shader.fragmentShader += "// tint"; };
  material.customProgramCacheKey = () => "tint";
  scene.add(live);
  const world = new THREE.Group();
  scene.add(world);
  world.matrixWorldAutoUpdate = false;
  world.userData.hideable = true;
  for (const geometry of [live.geometry, new THREE.PlaneGeometry()]) {
    for (let i = 0; i < 2; ++i) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.matrixWorldAutoUpdate = false;
      world.add(mesh);
    }
  }
  batches.prepare(world);
  assert.equal(batches.batches.length, 2);
  const copy = batches.batches[0].mesh.material;
  assert.notEqual(copy, live.material);
  assert.equal(copy, batches.batches[1].mesh.material);
  assert.equal(copy.onBeforeCompile, material.onBeforeCompile);
  assert.equal(copy.customProgramCacheKey(), "tint");
  let disposed = 0;
  copy.addEventListener("dispose", () => ++disposed);
  batches.dispose();
  assert.equal(disposed, 0);
  material.dispose();
  assert.equal(disposed, 1);
});

test("ordinary compatible opaque meshes batch during preparation without feature registration", () => {
  const scene = new THREE.Scene(), batches = new LiveInstances(scene), view = camera();
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshStandardMaterial();
  const a = new THREE.Mesh(geometry, material), b = new THREE.Mesh(geometry, material);
  const different = new THREE.Mesh(geometry, material.clone());
  scene.add(a, b, different);
  scene.updateMatrixWorld();
  batches.prepare();
  batches.begin(view);
  assert.deepEqual(batches.batches.map(({ mesh }) => mesh.count), [2]);
  assert.deepEqual([a, b, different].map(mesh => mesh.layers.mask), [0, 0, 1]);
  batches.dispose();
  assert.deepEqual([a, b, different].map(mesh => mesh.layers.mask), [1, 1, 1]);
});

test("a live batch draws only its sun casters in that shadow pass and restores the shared draw", () => {
  const scene = new THREE.Scene(), view = camera(), sun = camera(), batches = new LiveInstances(scene);
  seeShadowProxies(sun, view);
  const shade = { intersectsSphere: ({ center }) => center.x > 0 };
  const sample = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshToonMaterial());
  sample.castShadow = true;
  const parts = [-3, 1, -2].map(x => {
    const copy = sample.clone();
    copy.position.x = x;
    scene.add(copy);
    return copy;
  });
  scene.updateMatrixWorld();
  batches.prepare([]);
  const [{ mesh }] = batches.batches;
  const mat = new THREE.Matrix4();
  const check = (camera, expected) => {
    assert.equal(mesh.count, parts.length);
    mesh.onBeforeShadow(null, mesh, view, camera);
    assert.equal(mesh.count, expected.length);
    for (const [index, x] of expected.entries()) {
      mesh.getMatrixAt(index, mat);
      assert.equal(mat.elements[12], x);
    }
    mesh.onAfterShadow();
    assert.equal(mesh.count, parts.length);
  };
  batches.begin(view, shade, null, sun);
  check(sun, [1]);
  check(view, [1, -3, -2]);
  batches.end();
  parts[1].position.x = 20; // Shadow-only, beyond the player's frustum.
  scene.updateMatrixWorld();
  batches.begin(view, shade, null, sun);
  check(sun, [20]);
  assert.ok(mesh.layers.test(view.layers));
  batches.end();
  parts[0].position.x = 21;
  parts[2].position.x = 22;
  scene.updateMatrixWorld();
  batches.begin(view, shade, null, sun);
  check(sun, [21,20,22]);
  assert.ok(!mesh.layers.test(view.layers) && mesh.layers.test(sun.layers));
  batches.end();
  parts[0].position.x = -3;
  parts[2].position.x = -2;
  parts[1].position.x = -1;
  scene.updateMatrixWorld();
  batches.begin(view, shade, null, sun);
  check(sun, []);
  assert.ok(mesh.layers.test(view.layers));
  batches.end();
  batches.dispose();
});

// Allet's visor: rigid, with two detail levels that fade into each other.
test("rigid parts with detail levels batch per level and keep the levels' own shadow materials", () => {
  const scene = new THREE.Scene(), batches = new LiveInstances(scene), model = new THREE.Group();
  for (const level of [0, 1]) {
    const part = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshToonMaterial());
    part.name = `visor_LOD${level}`;
    part.castShadow = true;
    model.add(part);
  }
  prepareProjectedLods(model, [0.068, 0.105]);
  const copies = [model.clone(), model.clone(), model.clone()];
  for (const copy of copies) {
    installProjectedLods(copy);
    scene.add(copy);
  }
  scene.updateMatrixWorld();
  batches.prepare([]);
  assert.equal(batches.batches.length, 2);
  let disposed = 0;
  for (const { mesh } of batches.batches) {
    const own = copies[0].getObjectByName(mesh.name.split(" / ")[1]);
    assert.ok(own.customDepthMaterial);
    assert.equal(mesh.customDepthMaterial, own.customDepthMaterial);
    own.customDepthMaterial.addEventListener("dispose", () => disposed++);
  }
  batches.dispose();
  assert.equal(disposed, 0); // the model's, not the batch's
});

test("a pooled gun's flash keeps its load-time batch when its holder enters the raid", t => {
  t.mock.method(THREE.TextureLoader.prototype, "load", () => new THREE.Texture());
  const layer = { type: "along", texture: "flash", size: [1, 1], count: 4, scale: [1, 1], curve: [[0, 0, 1], [1, 1, 1]] };
  const spec = { life: 1, colors: ["#ffffff", "#ffffff"], layers: [layer], glow: { radius: .1, height: .2, at: .1, fade: 1 } };
  const scene = new THREE.Scene(), batches = new LiveInstances(scene), root = new THREE.Group(), flash = new FlashEffect(spec);
  root.add(flash.root);
  batches.prepare([], [root]);
  const made = batches.batches.map(({ key, capacity }) => [key, capacity]);
  assert.equal(made.length, 2);
  Object.assign(Object.create(PlayerVision.prototype), { indoorAt: () => false, actorIndoor: new Map() }).updateActorIndoor(root);
  scene.add(root);
  flash.show(0);
  scene.updateMatrixWorld();
  batches.begin(camera());
  assert.deepEqual(batches.batches.map(({ key, capacity }) => [key, capacity]), made);
  batches.dispose();
});

test("grass and crown layers keep their projection flags when coalesced with identical geometry", () => {
  const scene = new THREE.Scene(), root = new THREE.Group(), spatial = new SpatialInstances(scene);
  const shape = new THREE.BoxGeometry(), material = new THREE.MeshBasicMaterial();
  scene.add(root);
  for (const flags of [{}, { grass: true }, { foliage: true }]) for (let i = 0; i < 2; i++) {
    const cell = new THREE.InstancedMesh(shape, material, 1);
    Object.assign(cell.userData, flags);
    registerInstanceCell(cell);
    root.add(cell);
  }
  scene.updateMatrixWorld();
  root.traverse(o => { o.matrixWorldAutoUpdate = false; });
  spatial.prepare(root);
  assert.deepEqual(spatial.batches.map(({ mesh: { userData } }) => [!!userData.grass, !!userData.foliage]),
    [[false, false], [true, false], [false, true]]);
});

test("fixed placement batches exchange complementary detail without streaming their matrices again", () => {
  const scene = new THREE.Scene(), root = new THREE.Group(), spatial = new SpatialInstances(scene), view = camera();
  scene.add(root);
  const high = new THREE.BoxGeometry(), low = new THREE.PlaneGeometry(), material = new THREE.MeshToonMaterial();
  for (const count of [1, 2]) {
    const cell = new THREE.InstancedMesh(high, material, count);
    registerInstanceDetail(cell, [low], [0, 52], 24, true);
    root.add(cell);
  }
  installInstanceDetails(root);
  scene.updateMatrixWorld(true);
  root.traverse(o => { o.matrixWorldAutoUpdate = false; });
  spatial.prepare(root);
  const [near, far] = spatial.batches;
  assert.equal(spatial.batches.length, 2);
  assert.ok(!high.attributes.cellFade && !low.attributes.cellFade, "shared geometry stays intact");
  for (const batch of [near, far]) {
    const shader = { ...THREE.ShaderLib.toon, uniforms: {} };
    batch.mesh.material.onBeforeCompile(shader);
    assert.doesNotMatch(shader.vertexShader, /cellCentre|mix\(transformed/);
    assert.match(shader.vertexShader, /vCellFade = cellFade/);
    assert.match(shader.fragmentShader, /vCellPlane \* gl_FragCoord.w/);
    assert.match(shader.fragmentShader, /vCellFade > 0\.\) == .*>= abs\(vCellFade\).*discard/);
  }
  const draw = z => {
    view.position.z = z;
    view.updateMatrixWorld();
    spatial.begin(view);
    const n = near.count, f = far.count;
    assert.deepEqual([n, f], z <= 46.8 ? [3, 0] : z >= 52 ? [0, 3] : [3, 3]);
    if (n && f) for (let i = 0; i < n; i++) {
      assert.equal(near.fade.array[i], -far.fade.array[i]);
      assert.ok(near.fade.array[i] > 0 && near.fade.array[i] < 127);
    }
    spatial.end();
    return near.fade.array[0];
  };
  draw(52);
  const q = draw(51), version = near.mesh.instanceMatrix.version, changes = near.fade.version;
  assert.equal(draw(51), q);
  assert.equal(near.fade.version, changes, "no repeated uploads at rest");
  assert.ok(draw(49) > q && near.fade.version > changes);
  assert.equal(near.mesh.instanceMatrix.version, version);
  draw(46.8);
  assert.equal(draw(51), q);
  draw(52);
  spatial.dispose();
});

test("spatial groups draw the selected LOD and honor culling and source counts", () => {
  const scene = new THREE.Scene(), root = new THREE.Group(), spatial = new SpatialInstances(scene), view = camera();
  const high = new THREE.BoxGeometry(), low = new THREE.BoxGeometry(), material = new THREE.MeshBasicMaterial();
  const cells = [0, 3, 100].map(x => {
    const levels = [high, low].map(geometry => {
      const cell = new THREE.InstancedMesh(geometry, material, 2);
      cell.computeBoundingSphere();
      registerInstanceCell(cell);
      return cell;
    });
    const lod = createModelLod(levels, [0, 15]);
    lod.position.x = x;
    root.add(lod);
    return levels;
  });
  scene.add(root);
  scene.updateMatrixWorld();
  root.traverse(object => { object.matrixWorldAutoUpdate = false; });
  spatial.prepare(root);
  spatial.begin(view, null);
  assert.deepEqual(spatial.batches.map(({ mesh }) => mesh.count), [4, 0]);
  assert.equal(cells[0][0].layers.mask, 0);
  spatial.end();
  assert.equal(cells[0][0].layers.mask, 1);
  cells[0][0].count = 1;
  spatial.begin(view, null);
  assert.deepEqual(spatial.batches.map(({ mesh }) => mesh.count), [3, 0]);
  spatial.end();
  view.position.z = 19;
  view.updateMatrixWorld();
  spatial.begin(view, null);
  assert.deepEqual(spatial.batches.map(({ mesh }) => mesh.count), [0, 4]);
  spatial.end();
  // A hidden ancestry clears its entries; shown again, they count again.
  root.visible = false;
  spatial.begin(view, null);
  assert.deepEqual(spatial.batches.map(({ mesh }) => mesh.count), [0, 0]);
  assert.equal(cells[0][1].layers.mask, 1);
  spatial.end();
  root.visible = true;
  spatial.begin(view, null);
  assert.deepEqual(spatial.batches.map(({ mesh }) => mesh.count), [0, 4]);
  spatial.dispose();
  assert.equal(cells[0][1].layers.mask, 1);
});

test("a blank far level prunes its cells until zoom, distance or manual visibility brings them back", () => {
  const scene = new THREE.Scene(), root = new THREE.Group(), spatial = new SpatialInstances(scene), view = camera();
  const geo = new THREE.BoxGeometry(), mat = new THREE.MeshBasicMaterial();
  const lods = Array.from({ length: 2 }, () => {
    const mesh = new THREE.InstancedMesh(geo, mat, 2);
    registerInstanceCell(mesh);
    const lod = createModelLod([mesh, new THREE.Group()], [0, 15]);
    root.add(lod);
    return lod;
  });
  scene.add(root);
  scene.updateMatrixWorld();
  root.traverse(o => { o.matrixWorldAutoUpdate = false; });
  spatial.prepare(root);
  const place = spatial.visitEntry;
  let visits = 0;
  spatial.visitEntry = (...a) => { visits++; place(...a); };
  function draw(z, zoom, count, visited) {
    view.position.z = z;
    view.zoom = zoom;
    view.updateProjectionMatrix();
    view.updateMatrixWorld();
    visits = 0;
    spatial.begin(view, null);
    assert.equal(spatial.batches[0].mesh.count, count);
    assert.equal(visits, visited);
    spatial.end();
    assert.ok(lods.every(l => l.visible && l.children[0].layers.mask === 1));
  }
  draw(10,1,4,2);
  draw(16,1,0,0);
  draw(20,1,0,0);
  draw(14,1,0,0); // 10% hysteresis from the empty level
  draw(13,1,4,2);
  draw(20,1,0,0);
  draw(20,2,4,2);
  draw(20,1,0,0);
  root.visible = false;
  draw(10,1,0,0);
  root.visible = true;
  draw(10,1,4,2);
  draw(20,1,0,0);
  lods[0].autoUpdate = false;
  lods[0].children[0].visible = true;
  draw(20,1,2,1);
  spatial.dispose();
});

test("atlas tiles share the page image; mutable labels retain a reserved texture and batch", () => {
  const previous = globalThis.document;
  globalThis.document = { createElement: () => createCanvas(1, 1) };
  try {
    const atlas = new TextureAtlas("test", { size: 64 });
    const red = atlas.reserve(8, 8), blue = atlas.reserve(8, 8);
    red.paint(ctx => { ctx.fillStyle = "#f00"; ctx.fillRect(0, 0, 8, 8); });
    blue.paint(ctx => { ctx.fillStyle = "#00f"; ctx.fillRect(0, 0, 8, 8); });
    const a = red.view(), b = blue.view();
    assert.equal(a.source, b.source);
    assert.notEqual(a.offset.x, b.offset.x);
    assert.deepEqual([...red.page.context.getImageData(red.x, red.y, 1, 1).data], [255, 0, 0, 255]);
    assert.deepEqual([...blue.page.context.getImageData(blue.x, blue.y, 1, 1).data], [0, 0, 255, 255]);
    atlas.dispose();

    const scene = new THREE.Scene(), batches = new LiveInstances(scene);
    const top = createNameLabel("DPS 0.0", { scene, reserve: "DPS 000000.0", depthTest: false });
    const lower = createNameLabel("누적 0.0", { scene, row: 1, depthTest: false });
    scene.add(top, lower);
    batches.prepare();
    const original = top.material.map, width = original.repeat.x;
    top.userData.setText("DPS 1234.0");
    assert.equal(top.material.map, original);
    assert.equal(top.material.map.source, lower.material.map.source);
    assert.ok(original.repeat.x > width);
    scene.updateMatrixWorld();
    batches.begin(camera());
    const [{ mesh }] = batches.batches;
    assert.equal(mesh.count, 2);
    assert.equal(mesh.material.depthTest, false);
    batches.dispose();
    top.userData.dispose();
    lower.userData.dispose();
    disposeNameLabels(scene);
  } finally { globalThis.document = previous; }
});

// Three's walk leaves a LOD out while its batches draw every level it shows
// (spatial-instances.js hideWholeLods); a level drawing as itself keeps it in.
test("a LOD drawn wholly by batches leaves three's walk for the draw only", () => {
  const scene = new THREE.Scene(), root = new THREE.Group(), spatial = new SpatialInstances(scene), view = camera();
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshBasicMaterial();
  const lods = [0, 3].map(x => {
    const cell = new THREE.InstancedMesh(geometry, material, 2);
    cell.computeBoundingSphere();
    registerInstanceCell(cell);
    const lod = createModelLod([cell], [0]);
    lod.position.x = x;
    root.add(lod);
    return lod;
  });
  scene.add(root);
  scene.updateMatrixWorld();
  root.traverse(object => { object.matrixWorldAutoUpdate = false; });
  spatial.prepare(root);
  spatial.begin(view, null);
  assert.deepEqual(lods.map(lod => lod.visible), [false, false]);
  spatial.end();
  assert.deepEqual(lods.map(lod => lod.visible), [true, true]);
  const level = lods[1].levels[0].object, own = material.clone();
  level.material = own; // drawn as itself (place: not ready)
  spatial.begin(view, null);
  assert.deepEqual(lods.map(lod => lod.visible), [false, true]);
  assert.equal(level.layers.mask, 1);
  spatial.end();
  spatial.dispose();
});

test("a frozen world cell borrows its placement buffer, other poses share only equal transforms", () => {
  const scene = new THREE.Scene(), root = new THREE.Group(), spatial = new SpatialInstances(scene);
  const geometry = new THREE.BoxGeometry(), mat = new THREE.MeshBasicMaterial();
  const source = new THREE.InstancedMesh(geometry, mat, 2);
  source.setMatrixAt(0, new THREE.Matrix4().makeTranslation(.1, .2, .3));
  source.setMatrixAt(1, new THREE.Matrix4().makeTranslation(.4, .5, .6));
  const cells = [0, 1, 1, 2].map(x => {
    const cell = new THREE.InstancedMesh(geometry, mat, 0);
    cell.instanceMatrix = source.instanceMatrix;
    cell.count = x === 2 ? 1 : 2;
    cell.position.x = x;
    registerInstanceCell(cell);
    root.add(cell);
    return cell;
  });
  scene.add(root);
  scene.updateMatrixWorld();
  root.traverse(object => { object.matrixWorldAutoUpdate = false; });
  spatial.prepare(root);
  const [{ entries, mesh }] = spatial.batches;
  const [home, a, b, c] = entries;
  assert.equal(home.transforms, source.instanceMatrix.array);
  assert.notEqual(home.transforms, a.transforms);
  assert.equal(a.transforms, b.transforms);
  assert.notEqual(a.transforms, c.transforms);
  const view = camera();
  spatial.begin(view, null);
  assert.equal(mesh.count, 7);
  const read = new THREE.Matrix4();
  for (const [i, x] of [.1, .4, 1.1, 1.4, 1.1, 1.4, 2.1].entries()) {
    mesh.getMatrixAt(i, read);
    assert.ok(Math.abs(read.elements[12] - x) < 1e-6);
  }
  spatial.end();
  cells[2].visible = false;
  spatial.begin(view, null);
  assert.equal(mesh.count, 5);
  assert.equal(b.count, 0);
  spatial.dispose();
});
