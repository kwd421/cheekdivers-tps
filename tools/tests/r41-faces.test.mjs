import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { FACE_POSES, GLB_EYES, RIG_FACES, requireRigFace, requireRigLook } from "../../dist/js/content/actors/rig-faces.js";
import { SHOULDER_ENEMIES } from "../../dist/js/content/games/shoulder-enemies.js";
import { simClock } from "../../dist/js/engine/core/sim-clock.js";
import { skins } from "../../dist/js/view/actors/chibi-skins.js";
import { dressEyes } from "../../dist/js/view/actors/rig-dress.js";

test("a new character cannot opt into an unrelated shader or omit a named expression", () => {
  assert.throws(() => requireRigLook({ name: "new", eyes: GLB_EYES }), /shared character/);
  assert.throws(() => requireRigLook({ name: "new", rigFace: {}, eyes: {} }), /shared character/);
  const keys = new Set([...FACE_POSES, ...GLB_EYES.x, ...GLB_EYES.y, ...GLB_EYES.blink]);
  requireRigFace("whole", keys, true);
  keys.delete("shout");
  assert.throws(() => requireRigFace("new", keys, false), /shout, dizzy/);
});

const dive = { dt: 1 / 60, time: -1.4, air: 1 };
test("Uros opens the mouth and both lids in the wind and braces for the landing", async () => {
  const profile = RIG_FACES["uros/rig_fs"];
  const surfaces = JSON.parse(await readFile("tools/rig/" + profile.topology));
  for (const part of ["head", "wall1", "wall-1", "lash1", "lash-1", "facedecal"]) {
    const { v, poses } = surfaces[part];
    assert.ok(Object.entries(poses.shout).some(([i, to]) => Math.abs(to[1] - v[3 * i + 1]) > .006), part);
  }
  const actor = { group: { id: 7 }, blink: {}, wink: {}, gaze: { value: new THREE.Vector2() },
    dizzy: { value: new THREE.Vector2() }, express() {} };
  const step = dressEyes(actor, GLB_EYES);
  assert.ok(step(1 / 60, { dive }, 0).shout > .8);
  assert.equal(actor.dizzy.value.x, 1);
  assert.equal(actor.blink.value, 0);
  const spin = actor.dizzy.value.y;
  step(.1, { dive: { ...dive, time: -1.3 } }, 0);
  assert.notEqual(actor.dizzy.value.y, spin);
  assert.equal(step(.1, { dive: { ...dive, wince: 1 } }, 0).shout, 0);
  assert.equal(actor.blink.value, 1);
  assert.equal(actor.dizzy.value.length(), 0);
  assert.equal(step(.1, { dive: { ...dive, takeoff: true } }, 0).shout, 0);
});

test("R41 near and far soldiers share the dressed shader and independent expressions on a pooled skin", async t => {
  const clock = simClock.time;
  simClock.time = 1;
  globalThis.self = globalThis;
  globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });
  t.after(() => { simClock.time = clock; skins.clear(); delete globalThis.self; delete globalThis.createImageBitmap; });
  t.mock.method(THREE.TextureLoader.prototype, "load", () => new THREE.Texture());
  t.mock.method(GLTFLoader.prototype, "loadAsync", async function (url) {
    return this.parseAsync(Uint8Array.from(await readFile(new URL(url))).buffer, "");
  });
  const { ENEMY_APPEARANCES } = await import("../../dist/js/view/actors/appearances.js");
  const { createCourier } = await import("../../dist/js/view/actors/courier.js");
  await ENEMY_APPEARANCES.taida.preload[0]();
  function soldier(role, id) {
    const skin = SHOULDER_ENEMIES.units[role].appearance;
    assert.equal(skin, id);
    const model = createCourier({ ...ENEMY_APPEARANCES[skin], appearanceContext: { skin } });
    t.after(() => model.dispose());
    const face = [], eyes = [], berets = [], far = [], distant = [];
    model.root.traverse(mesh => {
      if (!mesh.isMesh || !mesh.name.includes("_LOD")) return;
      if (mesh.name.startsWith("Beret_")) berets.push(mesh);
      if (mesh.name.endsWith("_LOD1")) far.push(mesh);
      if (mesh.name.endsWith("_LOD2")) distant.push(mesh);
      assert.ok(mesh.material.isShaderMaterial && mesh.material.userData.rigSurface, mesh.name);
      assert.match(mesh.material.vertexShader, /skinning_vertex/);
      assert.match(mesh.material.fragmentShader, /lookC\(c,n\)/);
      if (mesh.morphTargetDictionary?.shout != null) face.push(mesh);
      if (mesh.userData.iris) eyes.push(mesh);
    });
    assert.equal(berets.length, id === "taidaCaller" ? 3 : 0);
    if (berets.length) {
      const cap = level => berets.find(mesh => mesh.name.endsWith("_LOD" + level)).geometry;
      assert.deepEqual(cap(1).attributes.position.array, cap(2).attributes.position.array);
      assert.deepEqual(cap(1).index.array, cap(2).index.array);
    }
    if (id === "taidaCaller") {
      assert.ok(far.length <= 4, "pack facial layers into one ordered draw");
      assert.ok(far.reduce((n, mesh) => n + mesh.geometry.index.count / 3, 0) < 6000, "distant squad budget");
      assert.equal(distant.length, far.length);
      assert.ok(distant.reduce((n, mesh) => n + mesh.geometry.index.count / 3, 0) < 2700, "small silhouette");
    } else {
      assert.equal(distant.length, 0);
      const budget = { taida: 2700, allet: 5500, layze: 4300 }[id];
      assert.ok(far.reduce((n, mesh) => n + mesh.geometry.index.count / 3, 0) < budget, id);
      if (id === "taida") {
        for (const lod of [0, 1]) {
          const kit = model.root.getObjectByName("Elf_LOD" + lod).geometry;
          kit.computeBoundingBox();
          assert.ok(kit.boundingBox.max.x > .57, "the old infantry earphones remain at range");
        }
      }
    }
    assert.equal(eyes.length, id === "taidaCaller" ? 3 : 2);
    assert.equal(face.length, eyes.length);
    return { model, face, eyes };
  }
  const normal = soldier("trooper", "taida"), caller = soldier("signaller", "taidaCaller");
  const shield = soldier("shieldbearer", "allet"), red = soldier("cannoneer", "layze");
  const elite = soldier("overseer", "layze"), second = soldier("trooper", "taida");
  const draw = mesh => {
    mesh.onBeforeRender(null, null, null, null, mesh.material);
    return mesh.material.uniforms.dizzy.value.x;
  };
  const mouth = mesh => mesh.morphTargetInfluences[mesh.morphTargetDictionary.shout];
  for (const unit of [caller, shield, red, elite, second]) {
    unit.model.setPose("ready", 0, { dive });
    assert.ok(unit.face.every(mesh => mouth(mesh) > .8));
    assert.ok(unit.eyes.every(mesh => draw(mesh) === 1));
    assert.ok(normal.face.every(mesh => mouth(mesh) === 0));
    assert.ok(normal.eyes.every(mesh => draw(mesh) === 0));
    simClock.time += .2;
    unit.model.setPose("ready", 0, {});
    assert.ok(unit.face.every(mesh => mouth(mesh) === 0));
    assert.ok(unit.eyes.every(mesh => draw(mesh) === 0));
  }
  simClock.time += .1;
  caller.model.setPose("ready", 0, { signalWindup: .8 });
  assert.ok(caller.face.every(mesh => mouth(mesh) > .6));
});
