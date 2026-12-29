import assert from "node:assert/strict";
import test from "node:test";
import { CinematicAtmosphere } from "../../dist/js/engine/render/cinematic-atmosphere.js";
import { REINFORCE_CAMERA } from "../../dist/js/content/camera/reinforce-cinematic.js";

// The look of a scripted shot: keys of numbers, a channel a key leaves out keeps the key before's.
const spec = { ground: { size: 10, shadow: .5 }, sun: [0, 1, 0], keys: [
  { t: 0, fogNear: 10, fogFar: 100, sunK: 1, fogC: [0, 0, 0], skyTop: [0, 0, 0], skyMid: [0, 0, 0], skyLow: [0, 0, 0], sunC: [1, 1, 1],
    glare: 0, haze: 0, ambK: 1, exposure: 1, rigTint: [1, 1, 1], rimC: [1, 1, 1], rimK: 0, rigFogK: 0, groundC: [1, 1, 1], wall: 0 },
  { t: 2, fogNear: 0 }] };
test("it eases between keys and carries an omitted channel over", () => {
  const a = new CinematicAtmosphere(spec);
  a.sample(1);
  assert.ok(Math.abs(a.v.fogNear - 5) < 1e-9);
  assert.equal(a.v.fogFar, 100);
  a.sample(9);
  assert.equal(a.v.fogNear, 0);
});
test("the reinforcement shot's atmosphere has every channel on every key and its parts for the scene", () => {
  const a = new CinematicAtmosphere(REINFORCE_CAMERA.atmosphere);
  for (const key of a.keys) for (const v of Object.values(key)) assert.notEqual(v, undefined);
  assert.equal(a.parts.length, 4);
});
