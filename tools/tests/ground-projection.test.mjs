import assert from "node:assert/strict";
import * as THREE from "three";
import { projectGround, groundDecalGeometry, GROUND_PROJECTION_LAYER, GroundDecalBatch } from "../../dist/js/engine/render/ground-projection.js";
import { receiverCells } from "../../dist/js/engine/render/ground-receivers.js";
import { GroundLevels } from "../../dist/js/engine/render/ground-projection-levels.js";
import { GroundProjectionPass } from "../../dist/js/engine/render/ground-projection-pass.js";
import { finalizeStaticMatrices, updateStaticPlacement } from "../../dist/js/engine/core/static-world.js";
import { glowing, FX_LAYER, SCENE_DEPTH, PROJECTING_GLOW } from "../../dist/js/engine/core/bloom-pipeline.js";

// Exercise the real pass with Three scene graphs. Only the GPU is replaced:
// the checks inspect the state at each render, including an interrupted pass.
class Renderer {
  constructor() {
    this.autoClear = false;
    this.shadowMap = { autoUpdate: true, needsUpdate: true };
    this.target = null;
    this.color = new THREE.Color(0x123456);
    this.alpha = 0.7;
    this.viewport = new THREE.Vector4(2, 3, 400, 300);
    this.scissor = new THREE.Vector4(4, 5, 200, 100);
    this.scissorTest = true;
    this.calls = [];
  }
  getRenderTarget() { return this.target; }
  setRenderTarget(v) { this.target = v; }
  getClearColor(v) { return v.copy(this.color); }
  getClearAlpha() { return this.alpha; }
  setClearColor(v, a) { this.color.set(v); this.alpha = a; }
  getViewport(v) { return v.copy(this.viewport); }
  setViewport(v) { this.viewport.copy(v); }
  getScissor(v) { return v.copy(this.scissor); }
  setScissor(v) { this.scissor.copy(v); }
  getScissorTest() { return this.scissorTest; }
  setScissorTest(v) { this.scissorTest = v; }
  getDrawingBufferSize(v) { return v.set(800, 600); }
  clear() {}
  render(scene, camera) {
    this.calls.push(this.target);
    this.inspect?.(scene, camera, this.calls.length);
  }
}
const mesh = (material = new THREE.MeshBasicMaterial()) => new THREE.Mesh(new THREE.BoxGeometry(), material);
const scene = new THREE.Scene(), r = new Renderer(), pass = new GroundProjectionPass(r);
const camera = new THREE.PerspectiveCamera(40, 4 / 3, 0.1, 200);
camera.position.set(8, 12, 10); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
const focus = new THREE.Vector3();
pass.prepare(scene, camera, focus);
assert.equal(r.calls.length, 0, "no artwork: no captures");
const source = projectGround(mesh(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.5 })));
const additive = projectGround(mesh(new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending })));
const solid = mesh(), actorRoot = new THREE.Group(), actor = mesh();
const sharedSolid = mesh(solid.material);
actorRoot.userData.groundProjectionReceiver = false;
actorRoot.add(actor);
const glass = mesh(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.4 }));
const hidden = new THREE.Group(), hiddenMark = projectGround(mesh());
hidden.visible = false; hidden.add(hiddenMark);
const sun = new THREE.DirectionalLight();
scene.add(solid, sharedSolid, actorRoot, source, additive, glass, hidden, sun);
const original = [solid.material.colorWrite, source.material.blending, source.material.depthTest, glass.visible];
r.inspect = (s, c, n) => {
  assert.equal(pass.overlay.visible, false, "never capture the composite recursively");
  if (n < 4) {
    assert.equal(c, camera, "receiver eligibility uses the same full-resolution camera depth");
    assert.equal(source.visible, false);
    assert.equal(glass.visible, false);
    assert.equal(solid.material.colorWrite, false);
    assert.equal(sharedSolid.visible, true, "every mesh using a shared material remains a receiver");
    assert.equal(actor.visible, true, "actor occludes camera ink");
    if (n === 1) {
      // One lights state with the main draw: three keeps one per scene object.
      assert.equal(s, scene, "the capture draws through the main scene");
      assert.ok(s.children.includes(sun), "with the main draw's lights");
      assert.equal(s.background, null);
    }
    if (n === 2) {
      assert.equal(s, scene, "only opted-out surfaces mark where they are nearest");
      assert.ok(s.children.includes(sun));
      assert.ok(s.children.includes(actor) && !s.children.includes(solid));
      assert.equal(actor.material.depthFunc, THREE.EqualDepth);
      assert.equal(actor.material.stencilWrite, true);
      assert.equal(actor.material.colorWrite, false);
    }
    if (n === 3) assert.equal(s, pass.farScene, "marked pixels go to the far plane: no foot shadow on the actor");
  } else {
    assert.equal(source.visible, true);
    assert.equal(c.layers.mask, 1 << GROUND_PROJECTION_LAYER);
    assert.equal(source.material.depthTest, false);
    assert.equal(source.material.blendSrcAlpha, THREE.OneFactor);
    assert.equal(additive.material.blendSrcAlpha, THREE.ZeroFactor, "light does not erase the world with alpha");
  }
};
pass.prepare(scene, camera, focus);
assert.deepEqual(r.calls, [pass.view, pass.view, pass.view, pass.art]);
assert.equal(actor.material.depthFunc, THREE.LessEqualDepth);
assert.equal(actor.material.stencilWrite, false);
assert.ok(scene.children.includes(solid) && scene.children.includes(sun), "the main scene keeps its children");
assert.equal(pass.overlay.visible, true);
assert.equal(hidden.visible, false);
assert.deepEqual([solid.material.colorWrite, source.material.blending, source.material.depthTest, glass.visible], original);
assert.deepEqual(r.viewport.toArray(), [2, 3, 400, 300]);
assert.deepEqual(r.scissor.toArray(), [4, 5, 200, 100]);
assert.equal(r.scissorTest, true);
assert.equal(r.getClearAlpha(), 0.7);
assert.equal(r.color.getHex(), 0x123456);
assert.equal(r.autoClear, false);
assert.deepEqual(r.shadowMap, { autoUpdate: true, needsUpdate: true });
assert.equal(r.target, null);
assert.equal(pass.captureScene.children.length, 0);
// Projected points on one projection ray share UVs across receiver heights.
const matrix = pass.overlay.material.uniforms.projector.value;
const a = new THREE.Vector3(0, 0, 0).applyMatrix4(matrix);
const b = new THREE.Vector3(0.7, 2, 0.5).applyMatrix4(matrix);
assert.ok(Math.abs(a.x - b.x) < 1e-8 && Math.abs(a.y - b.y) < 1e-8);
assert.ok(b.z < a.z);
glowing(additive, 1.2);
assert.equal(additive.layers.isEnabled(FX_LAYER), false, "no flat duplicate in the main/bloom draw");
r.calls.length = 0;
r.inspect = (_s, _c, n) => {
  if (n === 5) {
    assert.equal(source.visible, false, "ordinary rings never enter bloom");
    assert.equal(additive.visible, true);
    assert.equal(SCENE_DEPTH.on.value, 1);
    assert.equal(PROJECTING_GLOW.value, 1);
  }
};
pass.prepare(scene, camera, focus);
assert.equal(r.calls[4], pass.glowArt);
assert.equal(SCENE_DEPTH.on.value, 0);
assert.equal(PROJECTING_GLOW.value, 0);
for (const failAt of [1, 2, 3, 4, 5]) {
  r.calls.length = 0;
  r.inspect = (_s, _c, n) => { if (n === failAt) throw new Error("capture failure"); };
  assert.throws(() => pass.prepare(scene, camera, focus), /capture failure/);
  assert.equal(pass.overlay.visible, false);
  assert.equal(actor.visible, true);
  assert.equal(source.visible, true);
  assert.equal(r.target, null);
  assert.deepEqual([solid.material.colorWrite, source.material.blending, source.material.depthTest, glass.visible], original);
  assert.equal(pass.camera.layers.mask, 1 << GROUND_PROJECTION_LAYER);
  assert.equal(SCENE_DEPTH.on.value, 0);
  assert.equal(PROJECTING_GLOW.value, 0);
}
source.visible = additive.visible = false;
r.calls.length = 0;
pass.prepare(scene, camera, focus);
assert.equal(r.calls.length, 0);
// Loading must exercise the real artwork path even before an emitter has
// particles or a fleet has faded in. No gameplay state is changed to do so.
source.visible = true;
source.material.opacity = 0;
source.geometry.instanceCount = 0;
r.inspect = null;
pass.prepare(scene, camera, focus);
assert.equal(r.calls.length, 0, "dormant artwork skips captures during play");
additive.visible = true;
r.inspect = (_s, _c, n) => {
  if (n >= 4) assert.equal(source.visible, false, "dormant artwork cannot draw an unprepared material variant");
};
pass.prepare(scene, camera, focus);
assert.equal(source.visible, true, "dormant source visibility is restored");
additive.visible = false;
r.calls.length = 0;
r.inspect = null;
pass.prepare(scene, camera, focus, { warmup: true });
assert.equal(r.calls[3], pass.art, "loading submits dormant artwork");
assert.equal(pass.overlay.visible, true, "composite is ready for the loading draw");
assert.equal(source.material.opacity, 0);
assert.equal(source.geometry.instanceCount, 0);
assert.equal(source.layers.mask, 1 << GROUND_PROJECTION_LAYER);
assert.deepEqual([solid.material.colorWrite, source.material.blending, source.material.depthTest, glass.visible], original);
// Registered artwork: a removed root drops out, and projects again once added back.
const holder = new THREE.Group(), held = projectGround(mesh(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.5 })));
holder.add(held);
const captures = () => { r.calls.length = 0; pass.prepare(scene, camera, focus); return r.calls.length; };
r.inspect = null;
assert.equal(captures(), 0, "only dormant artwork shown");
scene.add(holder);
assert.ok(captures() > 0);
holder.removeFromParent();
assert.equal(captures(), 0, "a detached root no longer projects");
scene.add(holder);
assert.ok(captures() > 0, "re-added root projects again");
held.material.dispose();
assert.equal(captures(), 0, "disposed artwork leaves the list");
holder.removeFromParent();
const attached = mesh(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.5 }));
scene.add(attached);
assert.equal(captures(), 0, "a regular mesh is never artwork");
projectGround(attached);
const lod = new THREE.LOD();
const fadedLevel = mesh(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.5 }));
lod.addLevel(fadedLevel, 0);
scene.add(lod);
r.inspect = (capture, camera) => {
  if (capture !== scene) return;
  if (lod.autoUpdate) lod.update(camera);
  assert.equal(fadedLevel.visible, false, "the capture must not draw a faded actor's LOD");
};
assert.ok(captures() > 0);
assert.equal(lod.autoUpdate, true);
assert.equal(fadedLevel.visible, true, "the main color draw still shows the faded actor");
lod.removeFromParent();
r.inspect = null;
assert.ok(captures() > 0, "projectGround registers a mesh already in the scene");
const other = new THREE.Scene();
other.add(attached);
assert.equal(captures(), 0, "reparenting across scenes deregisters the old source immediately");
scene.add(attached);
assert.ok(captures() > 0, "a live source can return from a different scene");
attached.removeFromParent();
// A camera that looks level: the maps' widths hang on the reach, never on its
// angle, and each mark is drawn in the levels it shows in alone.
const level = new THREE.PerspectiveCamera(55, 1.6, 0.5, 700), stand = (pitch) => {
  const a = THREE.MathUtils.degToRad(pitch);
  level.position.set(0, Math.sin(a) * 3, Math.cos(a) * 3); level.lookAt(0, 0, 0); level.updateMatrixWorld();
  return level;
};
const levels = new GroundLevels(), widths = () => [...levels.halves].slice(0, levels.count).join();
assert.equal(levels.count, 1);
assert.deepEqual([levels.width, levels.height], [2048, 2048], "a camera looking down keeps its one map");
levels.frame(camera, focus);
assert.equal(levels.frames[0].w, 0, "which does not fade at its edge");
levels.setReach(210);
const reached = widths();
assert.equal(reached, "16,32,64,128,256", "nested out to the reach");
for (let pitch = -10; pitch <= 60; pitch += 2) { levels.frame(stand(pitch), focus); assert.equal(widths(), reached); }
assert.ok(levels.texel(0) < 0.016, "sharp by the player");
assert.deepEqual([0, 1, 2].map(k => levels.shows(k, -1, -1, 1, 1)), [true, false, false], "a near mark: the base level alone");
assert.deepEqual([0, 1, 2].map(k => levels.shows(k, 14.8, -1, 15.6, 1)), [true, true, false], "in the blended share: both");
assert.deepEqual([0, 1, 2, 3].map(k => levels.shows(k, 40, -1, 44, 1)), [false, false, true, false]);
const cells = levels.cells.slice(0, levels.count).map(c => c.toArray());
for (const [i, a] of cells.entries()) for (const b of cells.slice(i + 1))
  assert.ok(a[0] + a[2] <= b[0] || b[0] + b[2] <= a[0] || a[1] + a[3] <= b[1] || b[1] + b[3] <= a[1], "levels do not overlap in the atlas");
const placed = projectGround(mesh(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.5 })));
scene.add(placed);
pass.setReach(210);
assert.deepEqual([pass.art.width, pass.art.height], [4096, 2048]);
for (const target of [pass.lightArt, pass.glowArt]) {
  assert.deepEqual([target.width, target.height], [2048, 1024]);
  for (let k = 0; k < levels.count; k++) {
    const bounds = new THREE.Vector4(), f = levels.cells[k];
    assert.ok(pass.region.cropLevel(target, bounds, new THREE.Vector4(-512, -512, 512, 512), levels, k));
    assert.deepEqual(target.scissor.toArray(), [f.x * target.width, f.y * target.height, f.z * target.width, f.w * target.height]);
    assert.deepEqual(bounds.toArray(), [f.x + .5 / target.width, f.y + .5 / target.height,
      f.x + f.z - .5 / target.width, f.y + f.w - .5 / target.height]);
  }
}
assert.equal(levels.pad(-1, -1, 1, 1, true), 2 * levels.pad(-1, -1, 1, 1));
for (const [z, want] of [[0, 1], [-45, 1], [-74, 2]]) for (const pitch of [0, 12, 24, 28]) {
  placed.position.z = z; placed.updateMatrixWorld();
  r.calls.length = 0;
  pass.prepare(scene, stand(pitch), focus);
  assert.equal(r.calls.filter(t => t === pass.art).length, want, `${z} m at ${pitch} degrees: ${want} level(s)`);
}
placed.removeFromParent();
pass.setReach(0);
assert.equal(pass.art.width, 2048);
assert.equal(pass.lightArt.width, 2048);
assert.equal(pass.lightArt.height, 2048);
const g = groundDecalGeometry(4, Math.PI / 2);
assert.equal(g.attributes.position.count, 4);
assert.ok([...g.attributes.position.array].every(Number.isFinite));
g.dispose();
// With marks held for several seconds, catch light changes on the next
// draw without rescanning the map, and reject a distant packed group.
const fresh = new THREE.Scene(), lamp = new THREE.PointLight(), root = new THREE.Group();
const group = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 1);
group.frustumCulled = false;
const fixedCells = [new THREE.Sphere(new THREE.Vector3(100, 0, 100), 1)];
receiverCells.set(group, fixedCells);
root.add(lamp);
fresh.add(group);
const stamps = new GroundDecalBatch(fresh, new THREE.MeshBasicMaterial({ transparent: true }), 2);
stamps.stamp(focus, 1.5, new THREE.Color(0xff0000), 1);
stamps.flush();
stamps.group.scale.set(2, 1, 0.4);
stamps.group.rotation.set(0.2, 1.3, 0.1);
fresh.updateMatrixWorld();
const captured = () => {
  let seen;
  r.inspect = s => { if (s === fresh && !seen) seen = s.children.slice(); };
  pass.prepare(fresh, camera, focus);
  return seen;
};
assert.deepEqual(captured(), []);
const box = pass.region.footprints[0].clone();
stamps.mesh.userData.groundProjectionStamp = false;
captured();
assert.ok(box.clone().sub(pass.region.footprints[0]).length() < 1e-6, "stamp's affine extent matches transformed corners");
fixedCells[0].center.set(0, 0, 0);
fresh.add(root);
assert.deepEqual(captured(), [group, lamp]);
root.visible = false;
assert.deepEqual(captured(), [group]);
root.visible = true;
root.removeFromParent();
assert.deepEqual(captured(), [group]);
stamps.dispose();
// A scorch on a fixed map with a rotating prop and an opening door. The
// projection may reuse spatial results, never the camera's old depth.
{
  const field = new THREE.Scene(), here = new THREE.Vector3();
  const eye = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
  eye.position.set(6, 12, 13); eye.lookAt(here); eye.updateMatrixWorld();
  const block = () => {
    const owner = new THREE.Group();
    for (let i = 0; i < 32; i++) {
      const item = mesh();
      item.position.x = i * 4;
      owner.add(item);
    }
    field.add(owner);
    finalizeStaticMatrices(owner);
    return owner.children[0];
  };
  const street = block(), garden = block(), door = street.children[1], floor = garden.children[0];
  const prop = new THREE.Group(), part = mesh();
  prop.add(part); prop.position.x = 20;
  const flash = projectGround(mesh(new THREE.MeshBasicMaterial({ transparent: true })));
  flash.position.x = 4;
  const ink = projectGround(mesh(new THREE.MeshBasicMaterial({ transparent: true })));
  field.add(prop, flash, ink);
  pass.setReach(200);
  pass.primeReceivers(field);
  const index = pass.branches, query = index.query;
  let visits = 0, draws = 0;
  index.query = function (...args) { visits++; return query.apply(this, args); };
  const capture = () => {
    let result;
    r.inspect = s => {
      if (!result && s === field && r.target === pass.view) {
        result = new Set(s.children);
        draws++;
      }
    };
    pass.prepare(field, eye, here);
    return result;
  };
  const lit = capture(), firstVisits = visits;
  assert.ok(lit.has(door) && lit.has(floor));
  flash.visible = false;
  const initial = capture();
  assert.ok(initial.has(floor) && !initial.has(door) && !initial.has(part));
  assert.ok(firstVisits > 0);
  assert.equal(visits, firstVisits, "expiring light leaves a fixed scorch without a new search");
  const fixed = index.parts(garden), road = index.parts(street);
  here.set(0.8, 0, 0.6);
  eye.position.set(-5, 9, 12); eye.lookAt(here); eye.updateMatrixWorld();
  ink.material.opacity = 0.3;
  assert.deepEqual(capture(), initial, "camera movement and fading keep fixed candidates");
  assert.equal(draws, 3, "redraw the camera depth");
  floor.visible = false;
  prop.position.x = 0;
  updateStaticPlacement(prop);
  const live = capture();
  assert.ok(!live.has(floor) && live.has(part), "check visibility and moving geometry each frame");
  floor.visible = true;
  floor.layers.disableAll();
  assert.ok(!capture().has(floor));
  floor.layers.set(0);
  floor.material.transparent = true;
  assert.ok(!capture().has(floor));
  floor.material.transparent = false;
  updateStaticPlacement(new THREE.Group());
  assert.ok(capture().has(floor));
  assert.equal(visits, firstVisits, "no new search for a live placement or another scene");

  // Only the changed leaf and its ancestors need new bounds. Multiple
  // placements before the next frame use the final transform.
  for (const x of [8, 10, 0]) { door.position.x = x; updateStaticPlacement(door); }
  assert.ok(capture().has(door), "door enters an unchanged mark");
  assert.equal(index.parts(street), road, "refit the tree without rebuilding it");
  assert.equal(index.parts(garden), fixed, "keep the other static branch");
  assert.ok(visits > firstVisits);
  door.position.x = 10;
  updateStaticPlacement(door);
  assert.ok(!capture().has(door), "door leaves an unchanged mark");
  const afterDoor = visits;
  const reach = index.reach(prop), radius = reach.radius;
  for (let i = 1; i <= 20; i++) {
    prop.rotation.y += 0.1;
    part.position.x = i;
    updateStaticPlacement(prop);
    assert.equal(index.reach(prop), reach, "moving parts reuse their cached reach record");
    assert.ok(Math.abs(reach.radius - (radius + i)) < 1e-6, "the reused radius follows the moving part");
    ink.position.x = i * 0.02;
    capture();
    if (i === 4) assert.equal(visits, afterDoor, "small shifts stay within the cached window");
  }
  assert.ok(visits > afterDoor, "motion relative to the saved search eventually leaves its margin");
  ink.position.x = 10;
  eye.lookAt(ink.position); eye.updateMatrixWorld();
  const next = capture();
  assert.ok(next.has(door) && !next.has(floor), "a moved mark gets new candidates");
  street.removeFromParent();
  assert.ok(!capture().has(door));
  street.position.x = -10;
  updateStaticPlacement(street);
  field.add(street);
  assert.ok(!capture().has(door), "reattaching a moved branch forgets old world bounds");
  street.position.x = 0;
  updateStaticPlacement(street);
  assert.ok(capture().has(door), "moving a whole branch refreshes descendant bounds");

  // A leading mark expires while a broad pool of light contracts. Keep the
  // original search area, but only draw receivers under the current light.
  flash.visible = true;
  ink.position.x = 0;
  ink.scale.set(26, 1, 26);
  eye.lookAt(here); eye.updateMatrixWorld();
  const wide = capture(), searched = visits, distant = garden.children[7];
  assert.equal(pass.region.count, 2);
  assert.ok(wide.has(door) && !wide.has(distant));
  flash.visible = false;
  ink.scale.set(3, 1, 3);
  const small = capture();
  assert.ok(small.has(floor) && !small.has(door));
  part.position.x = 0;
  updateStaticPlacement(prop);
  assert.ok(capture().has(part), "a moving part can enter while the fixed search stays cached");
  prop.visible = false;
  assert.ok(!capture().has(part), "hiding a moving root takes effect immediately");
  prop.removeFromParent();
  prop.visible = true;
  assert.ok(!capture().has(part), "a detached moving root does not return with the light");
  ink.scale.set(24, 1, 24);
  assert.ok(capture().has(door), "re-expansion inside the saved footprint keeps its candidates");
  assert.equal(visits, searched, "shrinking and regrowing use the earlier broad search");
  ink.scale.set(2, 1, 2);
  floor.position.x = 9;
  updateStaticPlacement(floor);
  assert.ok(!capture().has(floor));
  assert.ok(visits > searched, "a terrain refit still invalidates its fixed candidates");
  ink.scale.set(24, 1, 24);
  assert.ok(capture().has(floor), "a refit under a small pool queries the entire saved area");
  const refitted = visits;
  ink.scale.set(66, 1, 66);
  assert.ok(capture().has(distant) && visits > refitted, "growth beyond the saved area finds new receivers");
  index.query = query;
}
pass.dispose();
assert.equal(pass.overlay.parent, null);
console.log("ground projection: camera-space receivers, actor exclusion, blending, hidden/disposed sources and error restoration passed");
