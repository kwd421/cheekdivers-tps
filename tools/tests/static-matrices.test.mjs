import assert from "node:assert/strict";
import * as THREE from "three";
import { compileStaticWorld } from "../../dist/js/view/world/static-world.js";
import { animateMap } from "../../dist/js/view/world/map-animations.js";
import { attachOutlines } from "../../dist/js/engine/render/actors/outline.js";
import { registerInstanceDetail } from "../../dist/js/engine/render/model-lod.js";
import { batchStaticMeshes } from "../../dist/js/engine/core/static-batch.js";
import { finalizeStaticMatrices, freezeLateChild, isFixedWorldBranch, openWorldBranch, partitionInstances } from "../../dist/js/engine/core/static-world.js";
import { refreshWorld, SceneMatrices } from "../../dist/js/engine/core/scene-matrices.js";

const root = new THREE.Group(), fixed = new THREE.Group(), live = new THREE.Group();
const makeMesh = () => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
const fixedMesh = makeMesh(), child = makeMesh(), interactive = new THREE.Group();
interactive.userData.interactive = true;
const interactiveChild = makeMesh();
interactive.add(interactiveChild);
class SpecialGroup extends THREE.Group {}
const special = new SpecialGroup(), specialChild = makeMesh();
special.add(specialChild);
const rain = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 1);
rain.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 12, 0));
const rainChild = new THREE.Group();
rain.add(rainChild);
fixed.add(fixedMesh);
child.position.set(1, 2, 3);
live.add(child, interactive, special);
root.add(fixed, live, rain);
const map = { root, height: () => -100, animated: [
  { object: live, type: "wheel" }, { object: rain, type: "rain" },
] };
assert.equal(compileStaticWorld({
  root: map.root, height: map.height,
  animatedObjects: map.animated.map(animation => animation.object),
}, 6), undefined);
for (const o of [root, fixed, fixedMesh]) {
  assert.equal(o.matrixAutoUpdate, false);
  assert.equal(o.matrixWorldAutoUpdate, false);
}
for (const o of [live, child]) {
  assert.equal(o.matrixAutoUpdate, false);
  assert.equal(o.matrixWorldAutoUpdate, true);
}
assert.equal(live.userData.liveMatrix, true);
for (const o of [interactive, interactiveChild, special, specialChild, rain, rainChild]) {
  assert.equal(o.matrixAutoUpdate, true);
  assert.equal(o.matrixWorldAutoUpdate, true);
}
assert.equal(rain.userData.liveMatrix, undefined);
live.position.set(10, 20, 30);
live.updateMatrix();
root.updateMatrixWorld();
assert.deepEqual(child.matrixWorld.elements.slice(12, 15), [11, 22, 33]);
animateMap(map, 1 / 60);
assert.deepEqual(live.matrix.elements, new THREE.Matrix4().compose(
  live.position, live.quaternion, live.scale).elements);
assert.equal(live.matrixWorldNeedsUpdate, true);
assert.ok(rain.instanceMatrix.array[13] < 12);
const beacon = new THREE.Group();
compileStaticWorld({ root: beacon, height: () => -100,
  animatedObjects: [beacon] }, 6);
animateMap({ animated: [{ object: beacon, type: "beacon" }] }, 1 / 60);
assert.deepEqual(beacon.matrix.elements, new THREE.Matrix4().compose(
  beacon.position, beacon.quaternion, beacon.scale).elements);

// The actual outline factory must freeze only the identity-local twin.
const actor = new THREE.Group(), body = makeMesh();
body.castShadow = true;
actor.add(body);
attachOutlines(actor);
const twin = body.children.find(o => o.userData.outline);
assert.ok(twin);
assert.equal(twin.matrixAutoUpdate, false);
assert.equal(twin.matrixWorldAutoUpdate, true);
assert.deepEqual(twin.matrix.elements, new THREE.Matrix4().elements);
body.position.set(4, 5, 6);
actor.updateMatrixWorld();
assert.deepEqual(twin.matrixWorld.elements, body.matrixWorld.elements);
assert.equal(actor.matrixAutoUpdate, true);
assert.equal(body.matrixAutoUpdate, true);

// A rigid first vertex does not make a blended eyelid rigid. Clustering
// the whole hull in that case leaves the ink stuck on the wrong joint.
for (const blended of [false, true]) {
  const shell = new THREE.BoxGeometry(), n = shell.attributes.position.count;
  const joints = new THREE.Uint16BufferAttribute(new Uint16Array(4 * n), 4);
  const weights = new THREE.Float32BufferAttribute(new Float32Array(4 * n), 4);
  for (let i = 0; i < n; i++) weights.setX(i, 1);
  if (blended) {
    joints.setY(n - 1, 1);
    weights.setXY(n - 1, .5, .5);
  }
  shell.setAttribute("skinIndex", joints);
  shell.setAttribute("skinWeight", weights);
  const skin = new THREE.SkinnedMesh(shell, new THREE.MeshBasicMaterial());
  skin.castShadow = true;
  skin.bind(new THREE.Skeleton([new THREE.Bone(), new THREE.Bone()]));
  attachOutlines(skin);
  const ink = skin.children.find(o => o.userData.outline);
  assert.equal(ink.geometry === shell, blended);
  assert.equal(ink.skeleton, skin.skeleton);
}

// Cell-centred LODs keep placements even under a transformed parent.
const field = new THREE.Group(), grove = new THREE.Group();
grove.position.set(12, 0, -9);
grove.rotation.y = .7;
field.add(grove);
const foliage = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 2);
foliage.setMatrixAt(0, new THREE.Matrix4().makeTranslation(6, 1, 2));
foliage.setMatrixAt(1, new THREE.Matrix4().makeTranslation(7, 1, 2));
grove.add(foliage);
registerInstanceDetail(foliage, [new THREE.TetrahedronGeometry(), null], [0, 40, 96], 24);
const terrain = new THREE.Mesh(new THREE.PlaneGeometry(96, 96, 64, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial());
terrain.userData.visionTerrain = true;
field.add(terrain);
field.updateMatrixWorld(true);
const initial = new THREE.Matrix4().multiplyMatrices(grove.matrixWorld, new THREE.Matrix4().makeTranslation(6, 1, 2));
compileStaticWorld({ root: field, height: () => -100 }, 6);
batchStaticMeshes(field);
const lod = foliage.parent, coarse = lod.levels[1].object;
assert.equal(foliage.instanceMatrix, coarse.instanceMatrix);
assert.ok(isFixedWorldBranch(grove) && isFixedWorldBranch(lod), "a blank far level keeps the cell fixed");
const viewer = new THREE.PerspectiveCamera();
viewer.position.z = 180;
viewer.updateMatrixWorld();
lod.update(viewer);
assert.ok(!foliage.visible && !coarse.visible && lod.levels[2].object.visible);
assert.equal(lod.levels[2].object.children.length, 0);
viewer.position.z = 5;
viewer.updateMatrixWorld();
lod.update(viewer);
assert.ok(foliage.visible && !coarse.visible && !lod.levels[2].object.visible);
for (const level of [foliage, coarse]) {
  const instance = new THREE.Matrix4();
  level.getMatrixAt(0, instance);
  const actual = level.matrixWorld.clone().multiply(instance);
  assert.ok(actual.elements.every((value, i) => Math.abs(value - initial.elements[i]) < 1e-10));
}
const terrainChunks = [];
field.traverse(o => { if (o.userData.staticTerrainChunk) terrainChunks.push(o); });
assert.ok(terrainChunks.length > 1 && terrainChunks.every(o => !o.isBatchedMesh));
assert.equal(new Set(terrainChunks.map(o => o.geometry.attributes.position)).size, 1);
// A late model frozen under fixed scenery closes the ancestors its arrival
// opened (the renderer opens them on childadded), a late LOD too (Three picks
// its level while projecting); a live child keeps its branch open.
{
  const owner = new THREE.Group(), shelf = new THREE.Group(), prop = new THREE.Group(), lodProp = new THREE.Group();
  shelf.add(prop, lodProp, makeMesh());
  owner.add(shelf);
  finalizeStaticMatrices(owner, new Set());
  const scenery = owner.children[0];
  assert.ok(isFixedWorldBranch(scenery) && isFixedWorldBranch(prop));
  const late = (parent, object) => { parent.add(object); openWorldBranch(parent); freezeLateChild(parent, object); };
  late(prop, makeMesh());
  assert.ok(isFixedWorldBranch(prop) && isFixedWorldBranch(shelf) && isFixedWorldBranch(scenery));
  const lod = new THREE.LOD();
  lod.addLevel(makeMesh(), 0);
  late(lodProp, lod);
  late(lod.levels[0].object, makeMesh()); // its outline twin
  assert.ok(isFixedWorldBranch(lod.levels[0].object));
  assert.ok(isFixedWorldBranch(lod) && isFixedWorldBranch(lodProp) && isFixedWorldBranch(scenery), "a frozen LOD closes its branch");
  const moving = new THREE.Group();
  prop.add(moving);
  openWorldBranch(prop);
  freezeLateChild(prop, moving, true);
  late(prop, makeMesh());
  assert.ok(!isFixedWorldBranch(prop), "a live child keeps its branch open");
}
// A destructible prop only hides: frozen with the scenery, kept apart as
// hideable (own meshes, live shadow); a vehicle keeps live matrices.
{
  const yard = new THREE.Group(), bags = new THREE.Group(), truck = new THREE.Group();
  bags.userData.destructible = true;
  truck.userData.vehicle = true;
  bags.add(makeMesh());
  truck.add(makeMesh());
  yard.add(bags, truck);
  compileStaticWorld({ root: yard, height: () => -100 }, 6);
  assert.equal(bags.userData.hideable, true);
  assert.ok(isFixedWorldBranch(bags) && !bags.matrixWorldAutoUpdate && !bags.userData.liveMatrix);
  assert.equal(truck.userData.liveMatrix, true);
  assert.equal(truck.matrixWorldAutoUpdate, true);
  assert.equal(truck.userData.hideable, undefined);
}
// refreshWorld gives Three's updateWorldMatrix results through the scene
// update's change records, which then find nothing left to compose.
{
  const scene = new THREE.Scene(), rig = new THREE.Group(), arm = new THREE.Group(), hand = new THREE.Group(), tip = makeMesh();
  scene.add(rig); rig.add(arm); arm.add(hand); hand.add(tip);
  const matrices = new SceneMatrices();
  for (let i = 0; i < 20; i++) {
    rig.position.x = i % 3; arm.rotation.z = i * .1; if (i % 4) hand.position.y = i * .05;
    const parents = i % 2 === 0, children = i % 3 !== 1;
    refreshWorld(arm, parents, children);
    const ours = [arm, hand, tip].map(o => o.matrixWorld.clone());
    arm.updateWorldMatrix(parents, children);
    [arm, hand, tip].forEach((o, k) => { if (k === 0 || children) assert.deepEqual(ours[k].elements, o.matrixWorld.elements); });
    hand.position.z = i * .02;
    matrices.update(scene, null);
    const walked = tip.matrixWorld.clone();
    scene.updateMatrixWorld(true);
    assert.deepEqual(walked.elements, tip.matrixWorld.elements);
  }
}
// A wood's trunks split into cells keep their wood's place in their frozen
// world matrix (the world query reads their collision instances through it:
// with the identity they stood, unseen, round the map's middle).
{
  const field = new THREE.Group(), wood = new THREE.Group();
  wood.position.set(240, 0, 40);
  field.add(wood);
  const trunks = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 64);
  trunks.userData.collisionInstances = [];
  for (let i = 0; i < 64; i++) {
    const x = (i % 8) * 6 - 20, z = Math.floor(i / 8) * 6 - 20;
    trunks.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0, z));
    trunks.userData.collisionInstances.push({ x, z, s: 1 });
  }
  wood.add(trunks);
  compileStaticWorld({ root: field, height: () => -100 }, 6);
  const chunks = [];
  field.traverse(o => { if (o.isInstancedMesh && o.userData.collisionInstances) chunks.push(o); });
  assert.ok(chunks.length > 1);
  for (const chunk of chunks) {
    const at = new THREE.Vector3().setFromMatrixPosition(chunk.matrixWorld);
    assert.deepEqual([at.x, at.z], [240, 40], chunk.name);
  }
}
console.log("static-matrices ok (compileStaticWorld, propagation, animations, outline, late children, hideable, refreshWorld, cell chunks)");

// A map's drawCell (hd2-field.js): one draw a cell for every wood's trunks.
{
  const root = new THREE.Group(), geometry = new THREE.BoxGeometry(), material = new THREE.MeshBasicMaterial();
  root.position.set(5, 0, -3);
  const wood = (x, z, turned = false) => {
    const group = new THREE.Group(), mesh = new THREE.InstancedMesh(geometry, material, 3), placed = [];
    group.position.set(x, 1, z);
    if (turned) group.rotation.y = 1;
    for (let i = 0; i < 3; i++) {
      mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(i * 2, 0, i));
      placed.push({ x: i * 2, z: i, radius: 0.3 });
    }
    mesh.userData.collisionInstances = placed;
    mesh.userData.entity = `wood-${x}`;
    group.add(mesh);
    root.add(group);
    return mesh;
  };
  wood(10, 10); wood(20, 12);
  const alone = wood(30, 30, true);
  root.updateWorldMatrix(true, true);
  const worldOf = (mesh) => Array.from({ length: mesh.count }, (_, i) => {
    const m = new THREE.Matrix4();
    mesh.getMatrixAt(i, m);
    return new THREE.Vector3().setFromMatrixPosition(m.premultiply(mesh.matrixWorld)).toArray().map((v) => +v.toFixed(4)).join(",");
  });
  const before = [];
  root.traverse((o) => { if (o.isInstancedMesh && o !== alone) before.push(...worldOf(o)); });
  partitionInstances(root, new Set(), 96, { merge: true });
  const chunks = [];
  root.traverse((o) => { if (o.isInstancedMesh && o !== alone) chunks.push(o); });
  assert.equal(chunks.length, 1, "two woods in one cell are one draw");
  assert.equal(chunks[0].parent, root);
  assert.equal(chunks[0].userData.entity, undefined);
  assert.deepEqual(worldOf(chunks[0]).sort(), before.sort());
  const colliders = chunks[0].userData.collisionInstances.map((p) =>
    new THREE.Vector3(p.x, p.y || 0, p.z).applyMatrix4(chunks[0].matrixWorld).setY(0).toArray().map((v) => +v.toFixed(4)).join(","));
  assert.deepEqual(colliders.sort(), before.map((s) => s.replace(/,[^,]+,/, ",0,")).sort());
  assert.equal(alone.parent.rotation.y, 1, "a turned wood keeps its own mesh");
  assert.ok(alone.parent.parent === root && alone.count === 3);
}
