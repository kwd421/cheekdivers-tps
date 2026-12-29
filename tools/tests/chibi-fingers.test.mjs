import test from "node:test";
import assert from "node:assert/strict";
import { Euler, Quaternion } from "three";
import { createChibiProcedural } from "../../dist/js/view/actors/chibi-procedural.js";
import { FINGERS } from "../../dist/js/content/anim/chibi-humanoid.js";
import { readHolds, holdsText } from "../../dist/js/tools/editor/hold-file.js";
import { fitHands } from "../../dist/js/tools/editor/hold-hands.js";
import { WEAPON_HOLDS } from "../../dist/js/content/weapon-holds.js";
import { installRigAssets } from "./asset-hooks.mjs";

const fit = {
  thumb: { spread: -.65, roll: -.48 },
  trigger: [.015, .06, .025],
  curl: { Thumb: [.12, .56, .35], Index: [.47, .54, .85] },
};

test("the thumb opposes the trigger finger, mirrors on a second grip and releases with the hand", () => {
  const names = ["Thumb1_R", "Index1_R", "Thumb2_R", "Thumb1_L"];
  const bind = new Quaternion().setFromEuler(new Euler(.35, -.12, .9));
  const rest = { q: Float64Array.from(names.flatMap(() => bind.toArray())) };
  const rig = { rest, index: name => names.indexOf(name) }, pose = { q: rest.q.slice() };
  const proc = createChibiProcedural({}, rig, {});
  const expect = (i, x, y = 0, z = 0) => {
    const target = bind.clone().multiply(new Quaternion().setFromEuler(new Euler(x, y, z, "ZXY")));
    const actual = new Quaternion().fromArray(pose.q, 4 * i);
    assert.ok(Math.abs(1 - actual.dot(target)) < 1e-12, names[i]);
  };
  for (const t of [1, .5, 0]) {
    proc.curl(pose, [t, t], true, { R: fit });
    const mix = (name, k) => FINGERS.rest[name][k] * (1 - t) + fit.curl[name][k] * t;
    expect(0, mix("Thumb", 0), fit.thumb.roll * t, fit.thumb.spread * t);
    expect(1, mix("Index", 0));
    expect(2, mix("Thumb", 1));
    expect(3, mix("Thumb", 0), -fit.thumb.roll * t, -fit.thumb.spread * t);
  }
  proc.curl(pose, [1, 1], false, { R: fit, L: { thumb: { spread: .2 } } });
  expect(3, FINGERS.support.Thumb[0], 0, .2);
  proc.curl(pose, [1, 1], false);
  expect(0, FINGERS.grip.Thumb[0]);
  expect(3, FINGERS.support.Thumb[0]);
});

test("each trigger follows its own gun, leaving support fingers and the other grip alone", () => {
  const names = ["Index1_R", "Index2_R", "Index3_R", "Middle2_R", "Index2_L"];
  const rest = { q: Float64Array.from(names.flatMap(() => [0, 0, 0, 1])) };
  const proc = createChibiProcedural({}, { rest, index: name => names.indexOf(name) }, {});
  const pose = { q: rest.q.slice() };
  const left = { curl: { Index: [.35, .28, .24] }, trigger: [.01, .05, .03] };
  const bend = i => 2 * Math.atan2(pose.q[4 * i], pose.q[4 * i + 3]);
  const check = (i, angle) => assert.ok(Math.abs(bend(i) - angle) < 1e-10, names[i]);
  const hands = { R: fit, L: left }, other = { R: left };
  const fire = (shot, offShot, both = true) =>
    proc.curl(pose, [1, 1], both, hands, { shot, offShot }, other);
  fire(0, Infinity);
  for (let j = 0; j < 3; j++) check(j, fit.curl.Index[j] + fit.trigger[j]);
  check(3, FINGERS.grip.Middle[1]);
  check(4, left.curl.Index[1]);
  fire(FINGERS.triggerHold + .5 * FINGERS.triggerRelease, 0);
  check(1, fit.curl.Index[1] + .5 * fit.trigger[1]);
  check(4, left.curl.Index[1] + left.trigger[1]);
  fire(1, 0, false);
  check(1, fit.curl.Index[1]);
  check(4, left.curl.Index[1]);
});

test("a preview refit and save keep thumb opposition and reserve space for index travel", () => {
  const triggerRest = [-.005, .01, .035];
  const gun = { hands: { R: { ...fit, triggerRest } } };
  const { hands } = fitHands({ gun, measure: { insideOf: () => 0 }, pose() {}, sides: ["R"] });
  const saved = readHolds(holdsText({ sample: { hands } }));
  assert.deepEqual(saved.sample.hands.R.thumb, fit.thumb);
  assert.deepEqual(saved.sample.hands.R.triggerRest, triggerRest);
  assert.deepEqual(saved.sample.hands.R.trigger, fit.trigger);
  const pressed = hands.R.curl.Index.map((angle, j) => angle + fit.trigger[j]);
  [1.5, 1.6, 1.3].forEach((limit, j) => assert.ok(Math.abs(pressed[j] - limit) < 1e-10));
});

test("the Uros and R41 officer finger frames preserve all fitted holds through a trigger cycle", async t => {
  const { UROS_FILES } = await import("../../dist/js/view/actors/uros-files.js");
  await installRigAssets(t, UROS_FILES);
  const { skins } = await import("../../dist/js/view/actors/chibi-skins.js");
  const { PLAYER_APPEARANCE } = await import("../../dist/js/view/actors/appearances.js");
  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
  const { Texture } = await import("three");
  t.after(() => skins.clear());
  const uros = await PLAYER_APPEARANCE.preload[0]();
  assert.ok(uros.rig && uros.authoredFingerAxes);
  const loader = new GLTFLoader().register(() => ({ name: "bonesOnly", loadTexture: async () => new Texture() }));
  const officer = await loader.loadAsync(new URL("../../dist/assets/elves/taida-r41.glb", import.meta.url));
  const digits = FINGERS.names.flatMap(name => [0,1,2].map(k => [name,k]));
  assert.equal(digits.length, 15);
  assert.equal(Object.keys(WEAPON_HOLDS).length, 11);
  for (const { scene } of [uros, officer]) {
    const bones = scene.getObjectByProperty("isSkinnedMesh", true).skeleton.bones;
    const index = name => bones.findIndex(b => b.name === name);
    const rest = { q: Float64Array.from(bones.flatMap(b => b.quaternion.toArray())) };
    const proc = createChibiProcedural({}, { rest, index }, {}), pose = { q: rest.q.slice() };
    for (const [kind, { hands }] of Object.entries(WEAPON_HOLDS)) {
      const { thumb, trigger, curl } = hands.R;
      for (const [shot, pressed] of [[0,1], [FINGERS.triggerHold + .5 * FINGERS.triggerRelease,.5], [1,0]]) {
        proc.curl(pose, [1,1], true, hands, { shot, offShot: Infinity });
        for (const side of ["L","R"]) for (const [name,k] of digits) {
          const id = name + (k + 1) + "_" + side, i = index(id);
          assert.ok(i >= 0, id);
          const x = (curl[name] ?? FINGERS.grip[name])[k] + (side === "R" && name === "Index" ? trigger[k] * pressed : 0);
          const mirror = name === "Thumb" && k === 0 ? side === "L" ? -1 : 1 : 0;
          const delta = new Euler(x, mirror * thumb.roll, mirror * thumb.spread, "ZXY");
          const expected = bones[i].quaternion.clone().multiply(new Quaternion().setFromEuler(delta)).normalize();
          const actual = new Quaternion().fromArray(pose.q, 4 * i).normalize();
          assert.ok(Math.abs(1 - actual.dot(expected)) < 1e-12, kind + " " + id);
        }
      }
    }
  }
});
