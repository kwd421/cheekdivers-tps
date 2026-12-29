import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Box3, Matrix4, Scene, Texture, TextureLoader, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { CALLS } from "../../dist/js/content/calls.js";
import { CASTS } from "../../dist/js/rules/combat/call-casts.js";

await import("./register-assets.mjs");
const { OrbitalDrop } = await import("../../dist/js/view/combat/orbital-drop.js");
const { MODEL_PROPS } = await import("../../dist/js/content/world/model-props.js");
const { MODEL_PRELOADS, modelPreloads } = await import("../../dist/js/content/world/model-preloads.js");
const call = CALLS.orbital118, at = new Vector3(0, 6, 0), eye = new Vector3(0, 7, 20);
const shells = CASTS[call.cast].salvo({ combat: { ai: {} } }, call, at);
const [{ hit, time }] = shells;

test("the square-faced payload settles at the top of the calves with crossed forearms", async () => {
  const drop = new OrbitalDrop(new Scene(), call.orbital);
  const slot = drop.group.userData.modelSlot;
  assert.ok(!MODEL_PRELOADS.includes(slot.id));
  assert.ok(modelPreloads([], { calls: ["orbital118"] }).includes(slot.id));
  const url = new URL(MODEL_PROPS[slot.id].url);
  assert.equal(url.pathname.split("/").at(-1), "ceo-drop.glb");
  const data = await readFile(url);
  const loader = new GLTFLoader().register(() => ({ name: "no-textures", loadTexture: async () => new Texture() }));
  const { scene, animations } = await loader.parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), "");
  drop.group.add(scene);
  assert.equal(animations.length, 0);
  const [mesh, ...others] = scene.getObjectsByProperty("isMesh", true);
  assert.ok(mesh && !mesh.isSkinnedMesh && !others.length);
  const vertex = new Vector3();
  // Named vertex spans in the baked prop replace runtime bones as landmarks.
  function bounds(name) {
    const [start, count] = mesh.userData.regions[name], box = new Box3();
    for (let i = start; i < start + count; i++) {
      box.expandByPoint(mesh.getVertexPosition(i, vertex).applyMatrix4(mesh.matrixWorld).sub(at));
    }
    assert.ok(!box.isEmpty(), name);
    return box;
  }
  drop.update({ id: 1, age: 0, shells }, eye);
  assert.equal(drop.group.position.y, at.y + call.orbital.height);
  assert.equal(call.orbital.size, 2.5);
  for (const elapsed of [0, .016, .035, .04, .09, .16, 1]) {
    drop.update({ id: 1, age: hit + elapsed, shells }, eye);
    drop.group.updateMatrixWorld(true);
    for (const side of ["L", "R"]) {
      const thigh = bounds("Thigh_" + side);
      const knee = (bounds("Calf_" + side).max.y + thigh.min.y) / 2;
      assert.ok(knee > 0 && thigh.min.y > 0);
    }
  }
  assert.ok(Math.abs(drop.group.position.y - at.y + .475) < 1e-6);
  const gap = bounds("Calf_L").min.x - bounds("Calf_R").max.x;
  assert.ok(gap > 0 && gap < .05);
  const head = bounds("Head");
  assert.ok(head.max.y > 2 && head.max.y < 2.05);
  for (const side of ["L", "R"]) {
    const calf = bounds("Calf_" + side);
    assert.ok(calf.min.y < 0 && calf.max.y > 0 && calf.max.y < .03);
    assert.ok(bounds("Foot_" + side).max.y < 0);
    const hand = bounds("Hand_" + side).getCenter(new Vector3());
    const elbow = bounds("Forearm_" + side).getCenter(new Vector3());
    assert.ok(elbow.y > 0 && hand.y > elbow.y);
    assert.ok(hand.x * elbow.x < 0 && hand.z > bounds("Chest").max.z);
    assert.ok(head.min.y > hand.y);
  }
  drop.dispose();
  assert.equal(drop.group.parent, null);
});

test("a cast keeps its facing, kicks dust once and bridges the first flash frame", () => {
  const drop = new OrbitalDrop(new Scene(), call.orbital), dust = [];
  const particles = { dust: p => dust.push(p) }, side = new Vector3(5, 0, 0);
  drop.update({ id: 1, age: hit - .1, shells }, eye, particles);
  assert.ok(drop.group.visible && drop.group.position.y > at.y);
  assert.equal(dust.length, 0);
  for (const age of [hit, hit + .03, hit + .1, time - .01]) {
    drop.update({ id: 1, age, shells }, side, particles);
    assert.ok(drop.group.visible);
    assert.equal(drop.group.rotation.y, 0);
  }
  assert.deepEqual(dust, [at]);
  const fired = [{ ...shells[0], fired: true }];
  drop.update({ id: 1, age: time, shells: fired }, eye, particles);
  assert.ok(drop.group.visible);
  drop.update({ id: 1, age: time + 1 / 60, shells: fired }, eye, particles);
  assert.ok(!drop.group.visible);
  drop.update({ id: 2, age: hit + 1, shells }, side, particles);
  assert.equal(drop.group.rotation.y, Math.PI / 2);
  assert.equal(dust.length, 1, "no stale dust when joining mid-line");
  drop.update({ id: 2, age: time + .1, shells: fired }, eye, particles);
  assert.ok(!drop.group.visible, "a stalled frame goes straight to the blast");
  drop.update({ id: 3, age: time - .01, shells }, eye, particles);
  drop.update({ id: 4, age: time, shells: fired }, eye, particles);
  assert.ok(!drop.group.visible, "a remote detonation cannot borrow another cast's pose");
  drop.update({ id: 5, age: time - .01, shells }, eye, particles);
  drop.update({ id: 5, age: time + .04, shells: fired }, eye, particles);
  assert.ok(!drop.group.visible, "a 20 Hz snapshot already spans a flash frame");
  drop.dispose();
});

test("the fuse opens at the face, follows the shell and never goes dark before the flash", () => {
  const drop = new OrbitalDrop(new Scene(), call.orbital), rays = [];
  const batch = { addFacing(path) { rays.push(path[0].clone()); } }, glow = { add() {} };
  function sample(age, fired = false) {
    rays.length = 0;
    drop.update({ id: 8, age, shells: [{ ...shells[0], fired }] }, eye, null, batch, null, glow);
    return rays.length;
  }
  assert.equal(sample(hit + .2), 0);
  assert.equal(sample(time - 1.2), 4);
  const before = rays[0].clone();
  at.x += 2;
  try {
    assert.equal(sample(time - .01), 12);
    assert.ok(Math.abs(rays[0].x - before.x - 2) < .001);
    assert.equal(sample(time, true), 12);
    assert.equal(sample(time + .02, true), 0);
  } finally {
    at.x -= 2;
    drop.dispose();
  }
});

test("the heavy plume outlasts its flash and clears without a lingering hit sprite", async t => {
  const { createCanvas } = await import("@napi-rs/canvas");
  globalThis.document = { createElement: () => createCanvas(128, 128) };
  t.after(() => { delete globalThis.document; });
  t.mock.method(TextureLoader.prototype, "load", () => new Texture());
  const { PuffBlastFX } = await import("../../dist/js/view/combat/puff-blast-fx.js");
  const fx = new PuffBlastFX(new Scene());
  t.after(() => fx.dispose());
  const heavy = call.blasts.blast;
  fx.spawn(at, heavy.radius, true, undefined, null, heavy.scorch, heavy.look, 0, heavy.weight);
  // Condensation should travel ahead of the core without dragging the
  // ground mark (the two passes share scratch vectors).
  const world = new Matrix4();
  const front = () => {
    const plume = fx.plume.mesh, p = new Vector3();
    let radius = 0;
    for (let i = 0; i < plume.count; i++) {
      plume.getMatrixAt(i, world);
      p.setFromMatrixPosition(world);
      radius = Math.max(radius, Math.hypot(p.x - at.x, p.z - at.z));
    }
    return radius;
  };
  fx.update(.1);
  const first = front();
  fx.update(.16);
  assert.ok(front() > first && fx.plume.mesh.count <= fx.plume.capacity);
  fx.scorch.mesh.getMatrixAt(0, world);
  const ground = new Vector3().setFromMatrixPosition(world);
  assert.ok(Math.hypot(ground.x - at.x, ground.z - at.z) < .01);
  fx.update(5.74);
  const stem = fx.blasts[0].parts.find(p => p.kind === "puff" && !p.layer.ring);
  assert.ok(stem.life > 11 && fx.plume.mesh.count >= 2 && !fx.muffins.mesh.count);
  assert.equal(fx.sparkles.flash.mesh.count, 0);
  fx.update(7);
  assert.equal(fx.blasts.length + fx.plume.mesh.count, 0);
});
