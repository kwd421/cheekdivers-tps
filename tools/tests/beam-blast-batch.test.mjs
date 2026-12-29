import assert from "node:assert/strict";
import { createCanvas } from "@napi-rs/canvas";
import "./register-assets.mjs";
import * as THREE from "three";
import { EffectPool } from "../../dist/js/engine/lib/effect-pool.js";
import { MeshEffectBatch, RibbonEffectBatch } from "../../dist/js/engine/render/effect-batch.js";
import { shaftMaterial } from "../../dist/js/view/combat/beam-blast-shader.js";
import { GROUND_PROJECTION_LAYER } from "../../dist/js/engine/render/ground-projection.js";
import { fxMaterials, FX_LAYER } from "../../dist/js/engine/core/bloom-pipeline.js";
import { CALLS } from "../../dist/js/content/calls.js";
import { CASTS } from "../../dist/js/rules/combat/call-casts.js";
import { SupportCalls } from "../../dist/js/rules/combat/support-calls.js";

globalThis.document = { createElement: () => createCanvas(128, 128) };
const { BeamBlastFX, BEAM_PARTS, FIZZLE_PARTS, CHARGE_PARTS } = await import("../../dist/js/view/combat/beam-blast-fx.js");
const { PuffBlastFX } = await import("../../dist/js/view/combat/puff-blast-fx.js");
const { SupportCallsView } = await import("../../dist/js/view/combat/support-calls-view.js");
const { FleetShadows } = await import("../../dist/js/view/combat/fleet-shadows.js");
const { SupportMarks } = await import("../../dist/js/view/combat/support-marks.js");
const { RUN, runIn, runOut } = await import("../../dist/js/view/combat/fleet-run.js");
const { GATE } = await import("../../dist/js/view/combat/warp-gate.js");

// All shells draw through the same appearance batches; their buffers and
// programs survive expiry and are released with the raid.
const load = THREE.TextureLoader.prototype.load;
THREE.TextureLoader.prototype.load = () => new THREE.Texture();
try {
  const scene = new THREE.Scene(), before = fxMaterials.size, at = new THREE.Vector3();
  const fx = new BeamBlastFX(scene), meshes = fx.batches.map(batch => batch.mesh);
  const geometries = meshes.map(mesh => mesh.geometry);
  const materials = meshes.map(mesh => mesh.material);
  let samples = 0;
  const level = () => { samples++; return 0; };
  const disposed = new Set();
  for (const resource of [...geometries, ...materials])
    resource.addEventListener("dispose", () => disposed.add(resource));
  for (let i = 0; i < 40; i++) {
    at.x = i;
    fx.spawn(at, 2, false, undefined, level, BEAM_PARTS);
  }
  fx.spawn(at, 2, false, undefined, level, FIZZLE_PARTS);
  fx.spawn(at, 2, false, undefined, level, { ...CHARGE_PARTS, hold: 2 });
  assert.equal(fx.impact.mesh.count, 40, "impact flash is visible on spawn, for shells only");
  assert.equal(fx.impact.data.getX(39), 0);
  fx.update(0.12);
  assert.equal(fx.impact.mesh.count, 40);
  assert.ok(fx.impact.data.getX(39) > 0);
  assert.equal(fx.ball.mesh.count, 41);
  assert.equal(fx.rings.mesh.count, 82);
  assert.equal(fx.scorch.mesh.count, 40);
  assert.ok(fx.scorch.mesh.layers.isEnabled(GROUND_PROJECTION_LAYER));
  assert.ok(fx.core.mesh.layers.isEnabled(FX_LAYER));
  assert.ok(fx.sparks.mesh.layers.isEnabled(FX_LAYER));
  assert.ok(!fx.arcGlow.mesh.layers.isEnabled(FX_LAYER));
  assert.ok(fx.core.mesh.material.forceSinglePass && fx.arcGlow.mesh.material.forceSinglePass);
  assert.ok(fx.core.count > 0);
  assert.equal(fx.core.mesh.geometry.drawRange.count, fx.core.count * 6 * 6);
  assert.equal(fx.core.count, fx.arcGlow.count);
  assert.ok(fx.core.color.getW(0) > fx.arcGlow.color.getW(0));
  assert.equal(fx.sparks.mesh.count, 40 * BEAM_PARTS.count + FIZZLE_PARTS.count + CHARGE_PARTS.count);
  const counts = fx.batches.map(batch => batch.count);
  fx.update(1.6);
  assert.equal(fx.blasts.length, 1, "charge holds after the escorts expire");
  assert.equal(fx.ball.mesh.count, 1);
  assert.equal(fx.scorch.mesh.count, 0);
  const last = fx.blasts[0];
  fx.update(0.5);
  assert.equal(fx.blasts.length, 0);
  assert.ok(fx.batches.every(batch => !batch.mesh.visible));
  assert.equal(samples, 42 * 25, "one local patch each, including the charge and the fizzle with a floor");
  fx.spawn(at, 2, false, undefined, level, BEAM_PARTS, 0.55);
  assert.equal(fx.blasts[0], last, "reuse the expired slot");
  fx.update(0.12);
  assert.equal(fx.ball.mesh.count, 1);
  assert.equal(fx.impact.mesh.count, 1);
  fx.update(0.41);
  assert.equal(fx.ball.mesh.count, 1, "the slow plasma remains after the short impact");
  assert.equal(fx.impact.mesh.count, 0);
  assert.equal(fx.impact.mesh.visible, false);
  assert.deepEqual(fx.batches.map(batch => batch.mesh), meshes);
  assert.deepEqual(meshes.map(mesh => mesh.geometry), geometries);
  assert.deepEqual(meshes.map(mesh => mesh.material), materials);
  assert.equal(disposed.size, 0);
  assert.ok(counts.filter(Boolean).length >= 7);
  fx.update(3);
  fx.spawn(at, 2, false, undefined, (x, z) => x / 4 - z / 2, BEAM_PARTS);
  for (let i = 0; i < 12; i++) {
    fx.update(1 / 60);
    const b = fx.blasts[0];
    for (const bolt of b.bolts.slice(0, BEAM_PARTS.arcs ?? 4)) if (bolt.on) {
      for (const path of [bolt.main, bolt.twig]) {
        const p = path.points.at(-1);
        assert.ok(Math.abs(p.y - ((p.x + at.x) / 4 - (p.z + at.z) / 2 - at.y + .05)) < .00001);
      }
    }
  }
  fx.dispose();
  assert.equal(disposed.size, 2 * meshes.length);
  assert.equal(fxMaterials.size, before);
  assert.equal(scene.children.length, 0);
} finally { THREE.TextureLoader.prototype.load = load; }
console.log("beam blasts: forty shells, charge, fizzle, pooled resources and disposal passed");

{
  const scene = new THREE.Scene(), batch = new RibbonEffectBatch(scene, 3, 2, new THREE.MeshBasicMaterial(), 1, { fixed: true });
  const path = [new THREE.Vector3(1, 2, 1), new THREE.Vector3(2, 3, 1), new THREE.Vector3(3, 5, 1)];
  const eye = new THREE.Vector3(1, 2, -10);
  for (let i = 0; i < 3; i++) batch.addFacing(path, eye, .1, .5);
  batch.flush();
  assert.equal(batch.count, 2);
  assert.equal(batch.color.getW(0), .5);
  assert.equal(batch.color.getW(5), 0);
  const a = new THREE.Vector3().fromBufferAttribute(batch.position, 0);
  const b = new THREE.Vector3().fromBufferAttribute(batch.position, 1);
  assert.ok(a.lerp(b, .5).distanceTo(path[0]) < 1e-6);
  batch.clear(); batch.flush();
  assert.equal(batch.mesh.visible, false);
  batch.dispose();
  assert.equal(scene.children.length, 0);
}

// One mark per round in a catch-up frame. The gun emitters are shared.
THREE.TextureLoader.prototype.load = () => new THREE.Texture();
try {
  const { run } = CALLS.eagleStrafe, { blast } = run;
  const scene = new THREE.Scene(), fx = new PuffBlastFX(scene, run.count);
  const at = new THREE.Vector3(), flying = () => fx.particles.effect.emitters.reduce((n, e) => n + e.liveCount, 0);
  const fire = () => fx.spawn(at, blast.drawn, blast.muffin, undefined, null, blast.scorch, blast.look);
  for (let i = 0; i < run.count; i++) { at.z = i * 2; fire(); }
  fx.update(1 / 60);
  assert.deepEqual([fx.scorch.mesh.count, fx.sparkles.flare.mesh.count], [run.count, run.count]);
  assert.equal(fx.cloud.mesh.count + fx.plume.mesh.count + fx.muffins.mesh.count + fx.chips.mesh.count, 0);
  assert.equal(flying(), run.count * 15, "one upward soil plume per hit, no second landing emitter");
  assert.ok(fx.blasts.every(b => !b.muffin.visible));
  fx.update(0.5);
  assert.equal(fx.hot.mesh.count + fx.sparkles.flash.mesh.count, 0);
  assert.equal(fx.scorch.mesh.count, run.count);
  fx.update(2.3);
  assert.equal(flying() + fx.blasts.length, 0);
  fx.spawn(at, 6.5);
  fx.update(0.12);
  assert.ok(fx.cloud.mesh.count > 0 && fx.blasts[0].muffin.visible, "a normal grenade reuses the slot with its full look");
  assert.equal(fx.muffins.mesh.count, 1);
  fx.update(.55);
  assert.equal(fx.muffins.mesh.count, 1, "cream is still breaking up after the flash");
  fx.update(.5);
  assert.equal(fx.muffins.mesh.count, 0, "the face has dissolved");
  fx.update(.6);
  assert.ok(fx.cloud.mesh.count > 0 && !fx.blasts[0].muffin.visible, "the cloud lingers after the face");
  fx.update(3);
  for (const [run, n, weight] of [[CALLS.eagleAirstrike.run, 24, 2], [CALLS.eagleRockets.run, 6, 0]]) {
    const { blast, spacing = 0 } = run, clouds = weight ? fx.plume : fx.cloud;
    for (let i = 0; i < n; i++) fx.spawn(at.setX(i * spacing), blast.radius, blast.muffin, undefined, null, blast.scorch, blast.look, blast.cookoff, blast.weight);
    fx.update(.12);
    assert.equal(fx.muffins.mesh.count, n, "four bombing runs or a scout salvo, one muffin per hit");
    assert.ok(fx.blasts.every(b => b.weight === weight), "pooled bursts cannot lend soot to rockets");
    assert.equal(fx.blasts.filter(b => b.shared).length, weight ? 16 : 0, "close bombs share long smoke, rockets do not");
    assert.ok(clouds.mesh.count <= (weight ? 8 * 12 + 16 * 2 : n * 12) && clouds.mesh.geometry.attributes.position.count <= (weight ? 240 : 540));
    assert.equal(flying(), n * 44, "same particle budget before delayed smoke");
    assert.equal(blast.sound, "muffin", "shared muffin recording");
    fx.update(.26);
    assert.equal(fx.muffins.mesh.count, weight ? 8 : n, "only the overlapping follow-ups peel away early");
    fx.update(.84);
    assert.ok(fx.muffins.mesh.count === 0 && clouds.mesh.count > 0);
    fx.update(1.6);
    assert.equal(clouds.mesh.count > 0, !!weight, "only heavy plumes linger");
    fx.update(2);
    if (weight) {
      assert.ok(clouds.mesh.count >= 8 && clouds.mesh.count < 8*12);
      assert.equal(fx.scorch.mesh.count, 8, "the long scar belongs to the eight leading craters");
      assert.equal(fx.muffins.mesh.count + fx.sparkles.flash.mesh.count, 0);
      fx.update(6);
    }
    assert.equal(fx.blasts.length + clouds.mesh.count + fx.scorch.mesh.count, 0);
  }
  // Four pods and their pressure fronts follow the slope in three preloaded batches.
  const slope = new THREE.Vector3(-.4, 1, .25).normalize(), p = new THREE.Vector3();
  const emitters = fx.particles.effect.emitters, buffers = emitters.map(e => e.offset);
  at.set(0, 0, 0);
  for (let i = 0; i < 4; i++) fx.particles.gust(at, slope);
  const front = emitters.find(e => e.liveCount);
  fx.update(.1);
  for (let i = 0; i < front.liveCount; i++)
    assert.ok(p.fromBufferAttribute(front.offset, i).projectOnPlane(slope).length() < 1, "pressure hugs the pod");
  for (let i = 0; i < 4; i++) {
    fx.particles.dust(at, slope, CALLS.reinforce.impact.puffs);
    fx.particles.slam(at, slope);
  }
  for (let i = 0; i < 6; i++) fx.update(1 / 60);
  assert.equal(emitters.filter(e => e.liveCount).length, 3);
  assert.equal(flying(), 4 * 56);
  assert.equal(emitters.find(e => e.liveCount && e.axis).liveCount, 4 * 12, "tumbling solid clods");
  const skirt = emitters.find(e => e.liveCount && e.def.stretch);
  for (let i = 0; i < skirt.liveCount; i++) {
    p.fromBufferAttribute(skirt.offset, i);
    assert.ok(p.dot(slope) > 0 && p.dot(slope) < 1);
    assert.ok(p.projectOnPlane(slope).length() > .8, "spray reaches beyond the fridge within a tenth of a second");
  }
  fx.update(CALLS.reinforce.reinforce.opensAt - .2);
  assert.equal(flying(), 0);
  assert.ok(emitters.every((e, i) => e.offset === buffers[i]));
  const normal = new THREE.Vector3(0, 1, 0);
  at.set(0, 1.65, 0);
  fx.impact(at, 2, normal, 0);
  const first = flying();
  for (const x of [.1, -.2, .3, 3]) fx.impact(at.setX(x), 2, normal, 0);
  assert.ok(first > 0 && flying() > first * 2, "nearby hits still throw their own sparks");
  fx.update(.04);
  assert.equal(fx.cloud.mesh.count, 8, "two distinct contacts, four lobes each");
  assert.ok(fx.blasts.every(b => b.at.y === 1.65), "burst at the vehicle, not below its wheels");
  assert.equal(fx.scorch.mesh.count + fx.hot.mesh.count + fx.muffins.mesh.count, 0);
  fx.update(.5);
  assert.equal(fx.cloud.mesh.count, 8, "the short flash leaves a longer plume");
  fx.update(.4);
  assert.equal(fx.blasts.length + fx.cloud.mesh.count, 0);
  const wreck = CALLS.carrotMortar.cover.breakable.wreck.blast;
  fx.spawn(at, wreck.radius, wreck.muffin, normal, at.y, wreck.scorch, wreck.look);
  fx.update(.12);
  assert.equal(fx.muffins.mesh.count + fx.chips.mesh.count, 0);
  assert.equal(emitters.find(e => e.axis).liveCount, 3, "a wreck reuses the landing solids");
  fx.update(3);
  fx.sparkle(at);
  fx.update(0.1);
  assert.equal(fx.scorch.mesh.count, 0);
  assert.ok(fx.sparkles.star.mesh.count > 0);
  fx.dispose();
  assert.equal(scene.children.length, 0);
} finally { THREE.TextureLoader.prototype.load = load; }

// Use the real salvo schedule and view lifecycle: a charge's sky beam must
// survive alongside the held ground blast, without spawning it repeatedly.
{
  const scene = new THREE.Scene(), charges = [], world = { floorAt: () => ({ y: 0 }) },
    combat = { ai: { world, audio: {}, audioView: {} }, grenades: { view: { beamFx: { spawn: (...args) => charges.push(args) } } } },
    call = CALLS.sionFleet, at = new THREE.Vector3(),
    shells = CASTS.salvo.salvo({ combat }, call, at), shell = shells.find(s => s.grow),
    view = Object.assign(Object.create(SupportCallsView.prototype), {
      combat, render: { scene, camera: { position: new THREE.Vector3(0, 10, 10), quaternion: new THREE.Quaternion() } },
      flow: Object.assign(new THREE.Texture(), { repeat: new THREE.Vector2(2, 3) }), lasers: new Map(), charged: new Set(),
      coreGeometry: new THREE.CylinderGeometry(), sleeveGeometry: new THREE.CylinderGeometry(),
      streakGeometry: new THREE.PlaneGeometry(), streakMaterial: new THREE.MeshBasicMaterial(), pools: {},
      materials: { strike: { core: new THREE.MeshBasicMaterial(), sleeve: new THREE.MeshBasicMaterial() } },
      frame: 0, marks: { update() {} }, snaps: [], chargeAt: new THREE.Vector3(),
      chargeParts: new Map([["sionFleet", { ...CHARGE_PARTS, hold: shell.time - shell.hit }]]),
      floorAt: () => 0,
      glowGeometry: new THREE.PlaneGeometry(), glowMaterial: new THREE.MeshBasicMaterial(),
    }), c = { kind: "sionFleet", call, at, age: 0, shells: [shell] };
  view.beams = new MeshEffectBatch(new THREE.Scene(), new THREE.PlaneGeometry(), shaftMaterial(view.flow), 2,
    { fixed: true, data: true });
  view.shaftPools = Object.fromEntries(["laser", "flagship"].map(kind =>
    [kind, new EffectPool(() => view.buildShaft(kind), 1, { fixed: true })]));
  const frame = age => { c.age = age; view.updateLasers([c]); return view.lasers.get(shell); };
  assert.equal(frame(shell.hit - shell.warn - 0.01), undefined);
  const beam = frame(shell.hit - shell.warn / 2);
  assert.ok(beam && beam.scale.x > 0 && beam.quaternion.x !== 0);
  assert.equal(view.beams.mesh.count, 1);
  assert.equal(view.beams.data.getX(0), 1);
  const stream = beam.userData.stream, matrix = new THREE.Matrix4();
  assert.ok(stream.mesh.isInstancedMesh);
  // Check travel in world space too: the beam leans toward its impact.
  stream.particles[0].phase = 0.3;
  view.updateStream(beam, 0);
  stream.mesh.getMatrixAt(0, matrix);
  const before = beam.localToWorld(new THREE.Vector3().setFromMatrixPosition(matrix));
  view.updateStream(beam, 0.1);
  stream.mesh.getMatrixAt(0, matrix);
  const after = beam.localToWorld(new THREE.Vector3().setFromMatrixPosition(matrix));
  assert.ok(after.y < before.y && after.distanceTo(shell.at) < before.distanceTo(shell.at));
  assert.ok(Math.abs(after.distanceTo(before) - 100 * 0.1) < 1e-5, "sparks match sleeve texture travel");
  let released = false;
  stream.mesh.addEventListener("dispose", () => { released = true; });
  for (const offset of [0, 0.3, 1, call.flagship.grow - 0.001]) {
    assert.equal(frame(shell.hit + offset), beam, "one continuous beam throughout the charge");
    assert.ok(beam.scale.x >= 3.5 && beam.scale.y === 1, "full beam before the burst");
  }
  assert.equal(charges.length, 1);
  assert.equal(charges[0][5].hold, shell.time - shell.hit);
  assert.equal(frame(shell.time), beam);
  const fullWidth = beam.scale.x;
  assert.equal(frame(shell.time + 0.1), beam);
  assert.ok(beam.scale.x > 0 && beam.scale.x < fullWidth);
  assert.equal(frame(shell.time + 0.3), undefined);
  assert.equal(beam.parent, null);
  assert.equal(released, false, "instance buffers survive release");

  // A delayed frame after the burst must not start a fresh charge.
  view.charged.clear();
  assert.equal(frame(shell.time + 0.1), beam, "later beams reuse the GPU buffers");
  assert.equal(charges.length, 1);
  view.updateLasers([]);
  assert.equal(scene.children.length, 0);

  // Escorts still flash briefly; their beams do not inherit the held life.
  const escort = shells.find(s => !s.grow);
  c.shells = [escort]; c.age = escort.time;
  view.updateLasers([c]);
  assert.ok(view.lasers.has(escort));
  assert.equal(view.beams.data.getX(0), 0);
  assert.equal(view.lasers.get(escort).userData.stream, undefined);
  c.age += 0.3;
  view.updateLasers([c]);
  assert.equal(view.lasers.size, 0);
  assert.equal(view.beams.mesh.visible, false);
  view.beams.dispose();
  assert.equal(charges.length, 1);
  stream.mesh.dispose();
  stream.glow.dispose();
  assert.ok(released);
  view.glowGeometry.dispose();
  view.glowMaterial.dispose();
  view.flow.dispose();
  for (const k of ["coreGeometry", "sleeveGeometry", "streakGeometry", "streakMaterial"]) view[k].dispose();
  for (const m of Object.values(view.materials)) { m.core.dispose(); m.sleeve.dispose(); }
}
console.log("salvo beams: held through burst, short escorts and cleanup passed");

// Beacon landing and warp are several seconds apart. Moving before the
// gate opens must change the heading; moving after it must not.
THREE.TextureLoader.prototype.load = () => new THREE.Texture();
try {
  const scene = new THREE.Scene(), fleet = new FleetShadows(scene), call = CALLS.sionFleet,
    player = new THREE.Vector3(0, 0, 0), beacon = new THREE.Vector3(10, 0, 0), g = { call: "sionFleet", drawn: beacon },
    support = Object.assign(Object.create(SupportCalls.prototype), {
      combat: { player: { position: player }, ai: { audio: {}, audioView: {} }, grenades: {
        live: [g], view: { live: new Map([[g, { mesh: { position: beacon } }]]) },
      } }, fleets: [], calls: CALLS,
    });
  support.started(g);
  const f = support.fleets[0];
  f.age = call.warps[0] + GATE.open - 0.01;
  fleet.update([f], player);
  assert.equal(fleet.fleets.size, 0);
  player.set(10, 0, 10);
  f.age += 0.02;
  fleet.update([f], player);
  assert.deepEqual(f.dir, { x: 0, z: -1 });
  assert.deepEqual(f.at, { x: 10, y: 0, z: 10 });
  const { group, ships } = fleet.fleets.get(f), heading = group.rotation.y;
  assert.equal(ships.length, call.warps.length);
  const shadows = new Set(ships.map(s => s.shadow));
  group.traverse(o => {
    if (o.isMesh) assert.equal(!!o.userData.groundProjection, shadows.has(o), "only actual ship shadows project; warp stays flat");
  });
  const warm = fleet.warmMeshes();
  assert.equal(warm.filter(o => o.userData.groundProjection).length, 1, "warmup projects only the ship shadow sample");
  assert.ok(warm.slice(1).every(o => o.layers.isEnabled(0)), "warp samples warm the ordinary camera path");
  for (const [i, s] of ships.entries()) {
    assert.equal(s.turn, 0, "every hull and its warp share the player-to-beacon heading");
  }
  const escorts = ships.slice(1).map((s) => s.ink);
  assert.ok(Math.max(...escorts) / Math.min(...escorts) <= (1.15 / 0.85) ** 2 + 1e-6, "escorts match by inked area, whatever their shape");
  assert.ok(ships[0].ink > Math.max(...escorts) * 2, "the flagship is the biggest hull by area");
  for (const [i, a] of ships.entries()) for (const b of ships.slice(0, i))
    assert.ok(Math.abs(a.x - b.x) >= a.half.x + b.half.x || Math.abs(a.z - b.z) >= a.half.z + b.half.z, "no two hulls overlap");
  player.set(-30, 0, -30);
  f.age += 1;
  fleet.update([f], player);
  assert.equal(group.rotation.y, heading);
  assert.deepEqual(f.dir, { x: 0, z: -1 });
  assert.equal(group.position.x, 10);
  assert.ok(group.position.z < 10);
  fleet.update([], player);
  assert.equal(scene.children.length, 0);
  // A beacon underfoot still produces a finite, stable heading.
  const coincident = { kind: "sionFleet", call, target: { x: player.x, z: player.z }, age: call.warps[0] };
  fleet.update([coincident], player);
  assert.deepEqual(coincident.dir, { x: 0, z: -1 });
  fleet.dispose();
  assert.equal(scene.children.length, 0);
} finally { THREE.TextureLoader.prototype.load = load; }
console.log("fleet: warp-time heading, larger hulls and cleanup passed");

// Where calls happen in the world (rules callsInWorld) the fleet is its
// shadows alone, all of them gone by the time it is let go.
try {
  THREE.TextureLoader.prototype.load = () => new THREE.Texture();
  const scene = new THREE.Scene(), fleet = new FleetShadows(scene, null, true, true), call = CALLS.sionFleet;
  const sheet = fleet.slots.get("sionFleet").free[0].sheet;
  assert.ok(scene.getObjectById(sheet.mesh.id) && !sheet.mesh.visible, "real projected buffers are present during warmup");
  assert.equal(sheet.mesh.layers.mask, 1 << GROUND_PROJECTION_LAYER);
  const f = { kind: "sionFleet", call, age: call.warps[0] + 1 / 60, target: { x: 0, z: 9 } }, player = new THREE.Vector3();
  fleet.update([f], player);
  const { group, ships } = fleet.fleets.get(f);
  assert.equal(group.children.length, 1, "one sheet for every ship in the call");
  assert.equal(sheet.mesh.count, 1, "only the flagship has arrived");
  assert.equal(fleet.warmMeshes().length, 0, "world shadows need no throwaway sample");
  f.age = call.warps.at(-1) + RUN.seconds + RUN.settleSeconds;
  fleet.update([f], player);
  assert.equal(sheet.mesh.count, ships.length);
  const matrix = new THREE.Matrix4();
  for (const [i, s] of ships.entries()) {
    sheet.mesh.getMatrixAt(i, matrix);
    const e = matrix.elements;
    assert.ok(Math.abs(e[12] - s.x) < 1e-4 && Math.abs(e[14] - s.z) < 1e-4);
    assert.ok(Math.abs(e[0] - s.half.x) < 1e-4 && Math.abs(e[10] - s.half.z) < 1e-4);
    assert.deepEqual(Array.from(sheet.data.array.subarray(i * 4, i * 4 + 4)), s.cell.slice(1, 5).map(Math.fround));
    assert.ok(sheet.tint.getW(i) > 0);
  }
  f.age = 12; f.out = call.warpOut;
  fleet.update([f], player);
  assert.equal(sheet.mesh.count, 0, "every shadow is gone");
  fleet.update([], player);
  f.age = call.warps[0] + .1; delete f.out;
  fleet.update([f], player);
  assert.equal(fleet.fleets.get(f).sheet, sheet);
  assert.ok(sheet.mesh.visible);
  fleet.update([], player);
  assert.ok(!sheet.mesh.visible, "interruption leaves no ghost ships");
  fleet.dispose();
  assert.equal(scene.children.length, 0);
} finally { THREE.TextureLoader.prototype.load = load; }

// Four different owners, one local kit without any of their aircraft.
// A catch-up frame can deliver all impacts before the next draw.
THREE.TextureLoader.prototype.load = () => new THREE.Texture();
try {
  const { GrenadesView } = await import("../../dist/js/view/combat/grenades-view.js");
  const { FlyoverView } = await import("../../dist/js/view/combat/flyover-view.js");
  const { applyCombatEvent } = await import("../../dist/js/view/combat/view-events.js");
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  const world = { floorAt: () => ({ y: 0 }), floorHeightAt: () => 0, vehicles: [] };
  const combat = { ai: { world, map: { id: "shoulder-random" }, players: Array(4) }, view: { render: { scene, camera } },
    eventObjects: new Map(), supportCalls: { mapCalls: [] } };
  const g = new GrenadesView(combat), planes = new FlyoverView(scene, 4), warnings = new SupportMarks(scene, g.glowTexture, 4);
  const owners = [0, 1, 2, 3], ids = owners.map(owner => owner * 0x1000000 + 1);
  const view = combat.supportCalls.view = Object.assign(Object.create(SupportCallsView.prototype), {
    combat, shafts: new Map(), deliveries: {}, materials: {}, pools: {}, update(dt, state) { this.updateShafts(dt, state.live); },
  });
  view.shaftPools = { strike: new EffectPool(() => view.buildShaft("strike"), 4, { fixed: true }) };
  combat.grenades = { view: g };
  for (const id of ids) {
    g.live.set(id, { mesh: { position: new THREE.Vector3(id, 0, 0) } });
    applyCombatEvent(combat, { type: "support.beam", values: { a: id, b: "eagleStrafe" } });
  }
  const update = live => applyCombatEvent(combat, { type: "support.update", values: { a: .2, b: { live, casts: [], fleets: [], cooldowns: [] } } });
  update(ids);
  for (const id of ids) assert.equal(view.shafts.get(id).group.position.x, id);
  update(ids.slice(1));
  assert.equal(view.shafts.size, 3);
  update([]);
  assert.equal(view.shaftPools.strike.free.length, 4);
  g.live.clear();
  const casts = owners.map(owner => ({ owner, at: new THREE.Vector3(owner * 20, 0, 0), dir: { x: 0, z: 1 } }));
  for (const kind of ["eagleStrafe", "eagleAirstrike", "sionFleet"]) {
    const call = CALLS[kind];
    for (const c of casts) {
      c.kind = kind; c.call = call; c.age = call.marks ? 6 : kind === "eagleAirstrike" ? 1.42 : 1.33;
      c.shells = call.marks ? CASTS.salvo.salvo({ combat }, call, c.at) : CASTS.flyover.shells({ combat }, c);
    }
    planes.update(casts, camera);
    warnings.update(casts);
    assert.equal(planes.planes.filter(m => m.visible).length, call.plane ? 4 : 0);
    assert.equal(planes.wakes.count, call.plane ? 8 : 0);
    assert.equal(planes.bombs.filter(m => m.visible).length, kind === "eagleAirstrike" ? 24 : 0);
    assert.equal(planes.streaks.filter(s => s.mesh.visible).length, kind === "eagleStrafe" ? 12 : 0);
    for (const c of casts) for (const shell of c.shells) g.explode(shell.at, 0, shell.blast);
  }
  g.fx.update(.1); g.beamFx.update(.1);
  assert.equal(g.fx.scorch.mesh.count, 100 + 24);
  assert.equal(g.fx.muffins.mesh.count, 24);
  assert.equal(g.beamFx.impact.mesh.count, 164);
  const { mesh } = warnings;
  assert.ok(mesh.layers.isEnabled(GROUND_PROJECTION_LAYER));
  assert.equal(mesh.count, 160);
  assert.equal(mesh.geometry.index.count, 6);
  casts[0].age = casts[0].shells[0].time;
  warnings.update(casts);
  assert.equal(mesh.count, 159);
  assert.equal(mesh.instanceMatrix.updateRanges[0].count, 159 * 16);
  assert.ok(Math.abs(mesh.instanceMatrix.array[12] - casts[0].shells[1].at.x) < 1e-5);
  warnings.update([]);
  assert.ok(!mesh.visible);
  warnings.dispose(); planes.dispose(); g.dispose();
  assert.equal(scene.children.length, 0);
} finally { THREE.TextureLoader.prototype.load = load; delete globalThis.document; }

// A ship's warp: its shadow sets out at the beat from far back, long; its
// front only ever moves ahead, braking, and the tail catches up as it stops.
{
  const at = (t) => ({ ...runIn(t, {}) }), front = (p) => p.shift - p.length / 2, tail = (p) => p.shift + p.length / 2;
  assert.equal(at(-0.01).presence, 0);
  const first = at(0.02), stop = at(RUN.seconds), steps = [];
  assert.ok(front(first) > RUN.from / 2 && first.length > 4 && first.width < 1, "far back, long and thin");
  for (let t = 0; t < RUN.seconds; t += 1 / 60) steps.push(at(t));
  for (let i = 1; i < steps.length; i++) {
    assert.ok(front(steps[i]) <= front(steps[i - 1]) + 1e-9 && tail(steps[i]) < tail(steps[i - 1]), "it travels ahead all the way");
    assert.ok(steps[i].length < steps[i - 1].length + 1e-9, "contracting");
    if (i > 1) assert.ok(tail(steps[i - 1]) - tail(steps[i]) < tail(steps[i - 2]) - tail(steps[i - 1]) + 1e-9, "braking");
  }
  assert.ok(Math.abs(stop.length - 1) < 1e-9 && Math.abs(stop.shift) < 1e-9 && stop.presence === 1, "stopped where the ship stands");
  const squeeze = at(RUN.seconds + RUN.settleSeconds / 2), rest = at(RUN.seconds + RUN.settleSeconds);
  assert.ok(squeeze.length < 1 && squeeze.length >= 1 - RUN.settle && Math.abs(rest.length - 1) < 1e-9, "a very small settle");
  // Leaving: from rest, the same run mirrored, on ahead.
  const still = { ...runOut(0, {}) }, going = { ...runOut(RUN.seconds - 0.1, {}) }, came = at(0.1);
  assert.ok(Math.abs(still.length - 1) < 1e-9 && Math.abs(still.shift) < 1e-9);
  assert.ok(Math.abs(going.length - came.length) < 1e-9 && Math.abs(going.shift + came.shift) < 1e-9);
  assert.equal(runOut(10, {}).presence, 0);
}
console.log("fleet run: travel, braking, contraction, settle and the mirrored leaving passed");
