import assert from "node:assert/strict";
import test from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import { Group, Scene, ShaderLib, Vector3 } from "three";
import { MACHINE_GREY, MACHINE_SKINS } from "../../dist/js/content/actors/grey-machine.js";
import { ENEMY_BODIES } from "../../dist/js/content/actors/simulation-body.js";
import { rulesOf } from "../../dist/js/content/games/rules-of.js";
import { lookMaterial, releaseLook, variantBase, writeInstanceLook } from "../../dist/js/engine/render/instance-look.js";
import { ViewEvents } from "../../dist/js/rules/simulation/view-events.js";
import { greyAppearance } from "../../dist/js/view/actors/grey-appearance.js";
import { prepareRuntimeObjects, disposeRuntimeObjects } from "../../dist/js/view/core/runtime-objects.js";
import { dt, patrolWaves } from "./lib/field-raid.mjs";
import { unitRow } from "./lib/tps-unit.mjs";

async function aiViewFor(t) {
  globalThis.document = {
    createElement: () => createCanvas(1, 1),
    createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, style: {} }),
  };
  t.after(() => { delete globalThis.document; });
  // AISystemView also imports the player preload. No character is needed here.
  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
  t.mock.method(GLTFLoader.prototype, "loadAsync", async () => ({ scene: new Group(), animations: [], userData: {} }));
  const { AISystemView } = await import("../../dist/js/view/ai/system-view.js");
  return AISystemView;
}

test("reinforcement gates share hardware but keep their own timing when the flare record is reused", async t => {
  const AISystemView = await aiViewFor(t);
  const scene = new Scene(), warm = new Group(), view = new AISystemView({ scene });
  const ai = { map: { id: "shoulder-random", patrolWaves }, enemies: [], pulses: [] };
  t.after(() => disposeRuntimeObjects(scene));
  await prepareRuntimeObjects(scene, warm, { ai });
  warm.clear();
  const events = new ViewEvents();
  for (const x of [-9, 10]) {
    events.clear();
    events.emit("ai.signalFlare", "ai", { duration: 0, flights: [{ x, y: 15, z: 32, yaw: 0, time: 5 }] });
    view.signalFlare(ai, events.records[0].values);
    view.updatePulses(ai, 1);
  }
  assert.deepEqual(ai.pulses.map(p => p.mesh.position.x), [-9, 10]);
  const [a, b] = ai.pulses;
  assert.equal(a.mesh.visible, false);
  assert.ok(a.mesh.position.y < 15 - rulesOf(ai.map).patrolWaves.reinforcement.formation.clearance);
  view.updatePulses(ai, 2);
  assert.equal(a.mesh.visible, true);
  assert.equal(a.mesh.children[0].geometry, b.mesh.children[0].geometry);
  assert.notEqual(a.metal.emissiveMap.offset.x, b.metal.emissiveMap.offset.x);
  assert.equal(a.aperture.material.uniforms.phase.value, a.metal.emissiveMap.offset);
  view.updatePulses(ai, 2);
  assert.deepEqual(ai.pulses.map(p => p.mesh.position.x), [10]);
  assert.ok(b.light.radius > 0);
  view.updatePulses(ai, .7);
  assert.equal(b.light.radius, 0);
  view.updatePulses(ai, 10);
  assert.equal(ai.pulses.length, 0);
  assert.equal(scene.children.length, 0);

  // A blocked flank sends both loads through one site 1.25 s apart.
  const at = { x: 3, y: 18, z: -4, yaw: 0, time: 5 };
  view.signalFlare(ai, { duration: 0, flights: [at, { ...at, time: 6.25 }] });
  assert.equal(ai.pulses.length, 1);
  view.updatePulses(ai, 6.25);
  assert.equal(ai.pulses[0].mesh.visible, true);
  assert.equal(ai.pulses[0].aperture.material.uniforms.charge.value, 0);
  view.updatePulses(ai, 1);
  assert.equal(scene.children.length, 0);

  // Two distinct but close points must never put the metal rims through
  // each other. Pool reuse also clears the previous release light.
  view.signalFlare(ai, { duration: 0, flights: [at, { ...at, x: 11, time: 6.25 }] });
  assert.equal(ai.pulses.length, 2);
  assert.ok(ai.pulses.every(p => !p.light.radius && !p.mesh.visible));
  view.updatePulses(ai, 4.8);
  assert.ok(ai.pulses.every(p => p.mesh.visible));
  assert.ok(ai.pulses[0].radius + ai.pulses[1].radius < 8);
  view.updatePulses(ai, 4);
  assert.equal(scene.children.length, 0);
});

test("wreck settles muzzle down, chars and smokes once, then restores the same rig for reuse", async t => {
  const AISystemView = await aiViewFor(t);
  const { createCourier } = await import("../../dist/js/view/actors/courier.js");
  const { createGunFlash } = await import("../../dist/js/view/fx/muzzle-flashes.js");
  const scene = new Scene(), view = new AISystemView({ scene, actorRoots: new Set(), worldUI: { detach() {} } });
  const ai = { map: { id: "shoulder-random", patrolWaves }, world: {}, enemies: [], pulses: [] };
  view.initialize(ai);
  t.after(() => { ai.graves.dispose(); view.smoke.material.map.dispose(); view.smoke.dispose(); });
  const bodyProfile = ENEMY_BODIES.carrier;
  const model = createCourier({ ...greyAppearance("carrier", MACHINE_GREY.carrier, bodyProfile, MACHINE_SKINS.carrier), optimize: true });
  const { root } = model, flash = createGunFlash();
  model.setFixedFlash(0, flash);
  t.after(() => model.dispose());
  const enemy = { id: "tank", root, model, profile: unitRow("carrier"), bodyProfile, view: {}, cue: {}, nameLabel: {} };
  const tracks = root.getObjectByName("Track shoes"), material = tracks.material, color = material.color.clone();
  const tip = model.fixedMuzzles[0], muzzle = new Vector3(), gunYaw = Math.PI / 2;
  const plate = tip.parent.children.find(o => o.material?.userData.charredMetal);
  const base = plate.material, packed = { array: new Float32Array(4) };
  ai.graves.prepareBody(root);
  model.setPose("idle", 0, { gunYaw });
  const y = tip.getWorldPosition(muzzle).y;
  flash.show(.01);
  assert.ok(flash.root.visible);
  // The main thread has no new bearing. A later guest row can carry a
  // different one (a frozen hull turned before the gun was posed).
  model.setPose("death");
  assert.equal(tip.parent.rotation.y, gunYaw);
  model.setPose("death", 0, { gunYaw: 0, swayLean: .5 });
  assert.equal(tip.parent.rotation.y, gunYaw);
  assert.equal(flash.root.visible, false);
  assert.ok(tip.getWorldPosition(muzzle).y < y - .5 && muzzle.y > .75 && muzzle.x > 2.8);
  assert.ok(Math.abs(tip.parent.rotation.z)>.2 && !tip.parent.parent.rotation.z && !root.rotation.z, "only the turret lists");
  view.grave(ai, enemy, root.position, true);
  ai.graves.update(.3);
  view.updatePulses(ai, dt);
  assert.equal(enemy.nameLabel.visible, false);
  assert.equal(enemy.cue.hidden, true);
  assert.equal(ai.graves.marks.length + ai.graves.surrender.length, 0);
  assert.equal(tracks.material.opacity, 1);
  assert.deepEqual(tracks.material.color, color.clone().multiplyScalar(enemy.profile.wreck.tint));
  // Live batches read the colour of the intact plate, not the fade's copy.
  assert.equal(variantBase(plate.material),base);
  writeInstanceLook(packed,0,plate.material);
  assert.equal(packed.array[0],Math.fround(enemy.profile.wreck.tint));
  const shader = { ...ShaderLib.toon, uniforms:{} };
  lookMaterial(base,true).onBeforeCompile(shader);
  assert.match(shader.fragmentShader,/totalEmissiveRadiance = reedLook.rgb/);
  assert.match(shader.fragmentShader,/float soot = .*totalEmissiveRadiance.r/);
  releaseLook(base);
  assert.deepEqual(material.color, color);
  assert.ok(view.smoke.count > 0);
  ai.graves.update(enemy.profile.wreck.hold + .6);
  view.updatePulses(ai, dt);
  view.visible(enemy, true);
  assert.equal(root.visible, false);
  assert.equal(view.smoke.count, 0);
  assert.equal(tracks.material, material);
  model.resetSpawn(model.transform);
  assert.equal(tip.getWorldPosition(muzzle).y, y);
  assert.equal(plate.material, base);
  assert.equal(plate.material.emissive.getHex(),0);
  assert.equal(tip.parent.rotation.z,0);
  assert.ok(root.visible);
  let released = 0;
  view.mode = { combat: { feedback: { resetActor() {} }, meleeCues: { remove() {} }, enemyFire: { byId: new Map() } } };
  view.spawnModels = { release: entry => { assert.equal(entry.model, model); released++; } };
  const next = { ...enemy, cue: null, view: { pooled: { model } } };
  view.grave(ai, next, root.position, true);
  ai.graves.update(enemy.profile.wreck.hold + 1);
  assert.equal(released, 1);
  assert.equal(next.model, null);
  assert.equal(tracks.material, material);
});
