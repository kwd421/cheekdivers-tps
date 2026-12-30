import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Bone, Group, Mesh } from "three";
import { createMemoryStorage } from "../../dist/js/engine/platform/memory-storage.js";
import { physicsJiggle } from "../../dist/js/engine/core/settings.js";
import { initializeSettings, bodySize, setBodySize } from "../../dist/js/rules/settings/settings.js";
import { RENEWA_FIT } from "../../dist/js/content/games/body-fits.js";
import { bindBodyFit } from "../../dist/js/view/actors/body-fit.js";

function asset(path) {
  const bytes = readFileSync(new URL("../../design/r41/" + path, import.meta.url));
  return JSON.parse(bytes.subarray(20, 20+bytes.readUInt32LE(12)).toString());
}
const outfit = asset("characters/renewa.glb"), common = asset("common/common-body-armfit.glb");

function sample(glb, fit) {
  const model = new Group(), chest = new Bone(), parts = [];
  model.add(chest);
  for (const m of glb.meshes) {
    const names = m.extras?.targetNames;
    if (!names?.includes("ChestMedium")) continue;
    for (const p of m.primitives) {
      assert.equal(p.targets.length, names.length);
      const mesh = new Mesh();
      mesh.morphTargetDictionary = Object.fromEntries(names.map((name,i) => [name,i]));
      mesh.morphTargetInfluences = m.weights.slice();
      model.add(mesh);
      parts.push(mesh);
    }
  }
  const step = bindBodyFit(model, chest, fit);
  assert.ok(step);
  return { model, chest, step, parts };
}

test("the clothing, skin, trim and seam share one size without overwriting expressions or the baked clips", () => {
  initializeSettings(createMemoryStorage());
  const { parts, step } = sample(outfit, RENEWA_FIT);
  assert.equal(parts.length, 7);
  assert.equal(outfit.animations.length, 27);
  for (const clip of outfit.animations) for (const { target, sampler } of clip.channels) {
    if (target.path !== "weights") continue;
    const m = outfit.meshes[outfit.nodes[target.node].mesh], s = clip.samplers[sampler];
    assert.equal(outfit.accessors[s.output].count, m.weights.length * outfit.accessors[s.input].count);
  }
  for (const [size, medium, flat] of [[0,0,1], [25,.5,.5], [50,1,0], [75,.5,0], [100,0,0]]) {
    setBodySize(RENEWA_FIT, size, false);
    parts[0].morphTargetInfluences[0] = .8;
    step(1);
    for (const mesh of parts) {
      const w = mesh.morphTargetInfluences;
      assert.deepEqual(w.slice(0,8), Array(8).fill(0));
      assert.equal(w[mesh.morphTargetDictionary.ChestMedium], medium);
      assert.equal(w[mesh.morphTargetDictionary.CommonFlat], flat);
    }
  }
});

test("independent local fits persist and unsupported meshes leave the rig unchanged", () => {
  const store = createMemoryStorage(), other = { key: "test", defaultSize: 50 };
  initializeSettings(store);
  assert.equal(bodySize(RENEWA_FIT), 100);
  assert.equal(bodySize(other), 50);
  setBodySize(RENEWA_FIT, 34, true);
  setBodySize(other, -22, true);
  setBodySize(other, NaN, true);
  initializeSettings(store);
  assert.equal(bodySize(RENEWA_FIT), 34);
  assert.equal(bodySize(other), 0);
  assert.equal(bindBodyFit(new Group(), new Bone(), other), null);
  const base = sample(common, other);
  base.step(1);
  assert.equal(base.parts[0].morphTargetInfluences[1], 1);
  initializeSettings(createMemoryStorage({ "reedline-settings": "{" }));
  assert.equal(bodySize(RENEWA_FIT), 100);
});

test("secondary motion is bounded across frame rates, stops on pause, teleport or physics off and recovers", () => {
  initializeSettings(createMemoryStorage());
  for (const glb of [common, outfit]) {
    for (const fps of [30, 60, 120]) {
      const { chest, step, parts } = sample(glb, RENEWA_FIT);
      const weights = () => parts[0].morphTargetInfluences.slice(-3);
      const cycle = size => {
        setBodySize(RENEWA_FIT, size, false);
        let peak = 0;
        step(0,true);
        for (let i=1; i<=fps; i++) {
          chest.position.y = .03*Math.sin(i/fps*8*Math.PI);
          step(i/fps);
          peak = Math.max(peak, Math.hypot(...weights()));
          for (const m of parts) assert.deepEqual(m.morphTargetInfluences.slice(-3), weights());
        }
        return peak;
      };
      assert.equal(cycle(0), 0);
      const mid = cycle(50), full = cycle(100);
      assert.ok(mid > 0 && full > mid && full <= 1.500001);
      step(2);
      assert.equal(Math.hypot(...weights()), 0);
      chest.position.x += 2;
      step(2.02);
      assert.equal(Math.hypot(...weights()), 0);
      physicsJiggle.enabled = false;
      assert.equal(cycle(100), 0);
      physicsJiggle.enabled = true;
      assert.equal(cycle(100), full);
      for (let n=1; n<=fps; n++) step(1+n/fps);
      assert.ok(Math.hypot(...weights()) < .001);
    }
  }
});
