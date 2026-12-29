import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { createCanvas } from "@napi-rs/canvas";
// TextureLoader makes an <img>; the wrapper's art a canvas.
globalThis.document ??= {
  createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, style: {} }),
  createElement: () => createCanvas(1, 1),
};
const { ParticleEffect } = await import("../../dist/js/engine/particles.js");
const { CandyBurst } = await import("../../dist/js/view/fx/candy-burst.js");
const { WEAPONS } = await import("../../dist/js/content/weapons.js");
const { AMMO_RULES } = await import("../../dist/js/rules/combat/ammunition.js");
const { GAMES } = await import("../../dist/js/content/games/index.js");

const UP = new THREE.Vector3(0, 1, 0);

test("a mesh emitter draws one instanced solid per particle, tinted and tumbling", () => {
  const mesh = new THREE.BoxGeometry(1, 1, 1);
  const effect = new ParticleEffect([{ mesh, texture: "", tiles: [1, 1], blend: "alpha", rate: 0, life: 10, size: 0.1,
    speed: 1, spinRate: 10, color: [1, 1, 1, 1], max: 4, recycle: true, bounce: 0.3, rest: 0.1 }]);
  const [emitter] = effect.emitters;
  assert.equal(emitter.mesh.geometry.index.count, mesh.index.count, "the solid's own triangles");
  assert.ok(emitter.mesh.material.defines.SOLID !== undefined);
  assert.equal(emitter.mesh.material.depthWrite, true);
  emitter.burst(1, new THREE.Vector3(0, 1, 0), UP, 0, [1, 0.5, 0.25]);
  effect.update(1 / 60);
  const c = emitter.color.array;
  assert.deepEqual([c[0], c[1], c[2]], [1, 0.5, 0.25], "tinted by its burst");
  const a = emitter.axis.array;
  assert.ok(Math.abs(Math.hypot(a[0], a[1], a[2]) - 1) < 1e-6, "a unit tumble axis");
  effect.dispose();
});

test("a recycling emitter takes its oldest when every particle is out", () => {
  const effect = new ParticleEffect([{ mesh: new THREE.BoxGeometry(1, 1, 1), texture: "", tiles: [1, 1], blend: "alpha", rate: 0,
    life: 10, size: 0.1, speed: 0, color: [1, 1, 1, 1], max: 3, recycle: true }]);
  const [emitter] = effect.emitters;
  for (let i = 0; i < 3; i++) emitter.burst(1, new THREE.Vector3(i, 0, 0), UP);
  const first = emitter.live[0];
  emitter.burst(1, new THREE.Vector3(9, 0, 0), UP);
  assert.equal(emitter.liveCount, 3, "never past its reserve");
  assert.equal(emitter.live[2], first, "the oldest's record is the newest now");
  assert.equal(emitter.state[first + 5], 9);
  effect.dispose();
});

test("a wrapper lands, lies on the floor and fades out", () => {
  const scene = new THREE.Scene(), burst = new CandyBurst(scene);
  burst.wrap(new THREE.Vector3(0, 1.3, 0), new THREE.Vector3(-1, 1, 0).normalize(), AMMO_RULES.ammoRifle.wrapper, 0);
  const [emitter] = burst.wrappers.emitters, s = emitter.state, p = emitter.live[0];
  for (let i = 0; i < 120; i++) burst.update(1 / 60);
  assert.ok(Math.abs(s[p + 6] - 0.07 * 0.12) < 1e-6, "lying on its floor after two seconds");
  for (let i = 0; i < 120; i++) burst.update(1 / 60);
  assert.equal(emitter.liveCount, 0, "faded away within four seconds");
  burst.dispose();
});

test("data: every round has a wrapper colour; guns without an eject point keep theirs; on in every game", () => {
  for (const [id, ammo] of Object.entries(AMMO_RULES)) assert.equal(typeof ammo.wrapper, "number", id);
  for (const kind of ["pistol", "tt33", "smg", "carbine", "shotgun", "marksman", "theExit"])
    assert.equal(WEAPONS[kind].visual.eject.length, 3, kind);
  for (const kind of ["pm", "coltCobra", "polanMusket", "cannaCannon", "slingshot"]) assert.ok(!WEAPONS[kind].visual.eject, kind);
  for (const game of GAMES) assert.equal(game.rules.wrappers, true, game.id);
});

test("an actor contact splits a candy away from the surface, behind a single short flash", () => {
  const scene = new THREE.Scene(), burst = new CandyBurst(scene, true);
  const at = new THREE.Vector3(0, 1, -5), ray = new THREE.Vector3(0, 0, -1);
  const [flash] = burst.crack.emitters, [a, b] = burst.hits.macaron[0].emitters;
  burst.burst(at, ray, "macaron");
  assert.equal(flash.liveCount, 1);
  assert.ok(a.state[a.live[0] + 8] < 0 && b.state[b.live[0] + 8] > 0);
  for (const half of [a, b]) {
    const i = half.live[0];
    assert.ok(half.state[i + 7] > at.z && half.state[i + 10] > 0);
  }
  assert.equal(at.z, -5);
  for (let i = 0; i < 7; i++) burst.update(1 / 60);
  assert.equal(flash.liveCount, 0);
  assert.equal(a.liveCount + b.liveCount, 2);
  burst.burst(at, ray, "macaron", 0);
  assert.equal(flash.liveCount, 0, "cover has its own impact");
  for (let i = 0; i < 25; i++) burst.burst(at, UP, "star");
  assert.equal(flash.liveCount, 18);
  for (let i = 0; i < 35; i++) burst.update(1 / 60);
  assert.ok(burst.effects.every(e => e.emitters.every(m => m.liveCount === 0)));
  burst.dispose();
  assert.equal(scene.children.length, 0);
});
