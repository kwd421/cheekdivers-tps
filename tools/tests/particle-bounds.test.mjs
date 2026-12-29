import assert from "node:assert/strict";
import * as THREE from "three";
// TextureLoader makes an <img>: an inert one is enough here.
globalThis.document ??= { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, style: {} }) };
const { ParticleEffect } = await import("../../dist/js/engine/particles.js");

// Emitters draw only with live particles, culled by a sphere that holds
// every quad (camera-facing reach and stretch included).
const def = { texture: "", tiles: [1, 1], blend: "add", rate: 0, life: 10, size: 2, speed: 3, color: [1, 1, 1, 1], max: 8, stretch: 0.5 };
const effect = new ParticleEffect([def]), [emitter] = effect.emitters, mesh = emitter.mesh;
assert.equal(mesh.visible, false, "no particle: not drawn");
const streams = [emitter.offset, emitter.color, emitter.data, emitter.velocity];
effect.update(1 / 60);
assert.equal(mesh.visible, false);
assert.deepEqual(streams.map(stream => stream.version), [0, 0, 0, 0], "an empty reserve uploads nothing");
emitter.burst(4, new THREE.Vector3(5, 1, -2), new THREE.Vector3(0, 1, 0));
effect.update(0.5);
assert.equal(mesh.visible, true);
assert.equal(mesh.frustumCulled, true);
for (const stream of streams)
  assert.deepEqual(stream.updateRanges, [{ start: 0, count: 4 * stream.itemSize }], "only the live prefix uploads");
const sphere = mesh.geometry.boundingSphere;
// The uploaded centres and velocities are what the quads draw from.
const at = emitter.offset.array, speedOf = emitter.velocity.array;
assert.equal(emitter.liveCount, 4);
for (let i = 0; i < emitter.liveCount; i++) {
  const speed = Math.hypot(speedOf[i * 3], speedOf[i * 3 + 1], speedOf[i * 3 + 2]), reach = Math.hypot(2 + speed * 0.5, 2) / 2;
  assert.ok(sphere.distanceToPoint(new THREE.Vector3(at[i * 3], at[i * 3 + 1], at[i * 3 + 2])) <= -reach + 1e-6, "every quad inside the bounds");
}
// Long past every particle's life.
effect.update(1e3);
assert.equal(mesh.visible, false, "played out: hidden again");
assert.deepEqual(streams.map(stream => stream.version), [1, 1, 1, 1]);
effect.dispose();
console.log("particle bounds: hidden when empty, culled by its particles' reach");
