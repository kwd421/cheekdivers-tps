import { ACTOR_ROW } from "../../dist/js/rules/simulation/actor-snapshot.js";
import { fieldCombat } from "../../dist/js/content/maps/mapgen/field-combat.js";
import assert from "node:assert/strict";
import test from "node:test";
import { FIELD_FACTIONS } from "../../dist/js/content/maps/mapgen/factions/index.js";
import { hd2FieldDocument } from "../../dist/js/content/maps/mapgen/hd2-field.js";
import { WorldQueryRules, actorMovementSpace } from "../../dist/js/rules/game/world-query-rules.js";
import { Navigation } from "../../dist/js/engine/game/navigation.js";
import { Vec3 } from "../../dist/js/engine/lib/math/vec3.js";
import { patrolRegion } from "../../dist/js/rules/ai/spawn-placement.js";
import { CoopFrames } from "../../dist/js/rules/simulation/coop-frames.js";
import { CoopWire } from "../../dist/js/rules/simulation/coop-wire.js";
import { SHOULDER, unitRow, duel } from "./lib/tps-unit.mjs";
import { at, close, dt, grenadeRules, patrolWaves, raid, types } from "./lib/field-raid.mjs";

// The air drone is the user's own design, not an HD1 unit (user rule 2026-11-19; 2026-11-20
// "공중드론 같은 내가 만든 건 놔두고"). These values must not be replaced by wiki values:
// squads of 3, a kamikaze ram that destroys the drone, damage 40, blast radius 30% under the
// field's player grenade, crossing opposite the patrols every 7 s, every faction. Its attack run
// is about twice its cruise and dives from its flight height (user, 2026-12-17).

test("the ground escort runs at double patrol pace and hits once at the airborne headbutt", async t => {
  for (const [z, kind] of [[17, "strike"], [2.1, "strike"], [1.07, "melee"]]) {
    const { sim, enemy } = await duel(t, "hound", 0, z, { role: "groundDrone" });
    const { profile, motion, rangeAttack } = enemy;
    let run = 0, cues = 0, hits = 0, landed = 0, height = 0;
    const hp = sim.combat.vitals.health;
    for (let i = 0; i < 200 && !landed; i++) {
      const frame = sim.step(dt);
      if (enemy.position.z > profile.rangeAttack.range) run = Math.max(run, enemy.actualMovementSpeed);
      cues += types(frame, "actor.animation").filter(e => e.signal === "melee").length;
      const lift = motion.transform.position.y - enemy.position.y;
      assert.ok(lift - height < .1, "the feet leave the floor continuously, including at minimum range");
      height = lift;
      if (!hits && sim.combat.vitals.health < hp) {
        hits++;
        close(lift, rangeAttack.spec.jump.height, .01);
        close(enemy.snapshot.data[enemy.snapshotRow + 5], lift);
        assert.equal(enemy.committedMotion, null);
      }
      if (hits && lift === 0) landed++;
    }
    if (z === 17) close(run, 2 * profile.patrol);
    assert.deepEqual([cues, hits, landed], [1, 1, 1]);
    close(hp - sim.combat.vitals.health, rangeAttack.spec[kind].damage);
  }
});

test("every faction's field sends the user's drone squads", () => {
  for (const id of Object.keys(FIELD_FACTIONS)) {
    const { oppositeCrossings: drones } = fieldCombat(FIELD_FACTIONS[id]).patrolWaves;
    assert.equal(drones.interval, 7, id);
    assert.equal(drones.members.length, 3, id);
    for (const { role, profile } of drones.members) {
      assert.equal(role, "airDrone", id);
      assert.equal(profile.rangeAttack.dashSpeed, profile.combatSpeed * 2, id);
      assert.ok(profile.rangeAttack.diveRadius > 0 && profile.rangeAttack.diveRadius < profile.movement.clearance, id);
      assert.equal(profile.unarmed, true, id);
      assert.equal(profile.rangeAttack.kind, "ram", id);
      assert.equal(profile.rangeAttack.blast.damage, 40, id);
      close(profile.rangeAttack.blast.radius, grenadeRules.radius * .7);
    }
  }
});

test("the ground drone folds its claws as the housing loads, pitches and settles", async t => {
  const THREE = await import("three");
  const { readFile } = await import("node:fs/promises");
  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
  const { skins } = await import("../../dist/js/view/actors/chibi-skins.js");
  const { WINDUP_TELLS } = await import("../../dist/js/content/combat/windup-tells.js");
  globalThis.self = globalThis;
  t.after(() => { skins.clear(); delete globalThis.self; });
  let now = 1;
  t.mock.method(performance, "now", () => now * 1000);
  t.mock.method(THREE.TextureLoader.prototype, "load", () => new THREE.Texture());
  t.mock.method(GLTFLoader.prototype, "loadAsync", async function (url) {
    this.register(() => ({ name: "geometryOnly", loadTexture: () => Promise.resolve(new THREE.Texture()) }));
    return this.parseAsync(Uint8Array.from(await readFile(new URL(url))).buffer, "");
  });
  const { ENEMY_APPEARANCES } = await import("../../dist/js/view/actors/appearances.js");
  const { createCourier } = await import("../../dist/js/view/actors/courier.js");
  const spec = ENEMY_APPEARANCES.groundDrone;
  await spec.preload[0]();
  const actor = createCourier({ ...spec, appearanceContext: { skin: "groundDrone" } });
  t.after(() => actor.dispose());
  const body = actor.root.getObjectByName("body"), point = new THREE.Vector3();
  const rest = body.position.clone();
  actor.animate("melee", .4);
  for (const frame of [0, 4, 7, 9, 16, 24, 39, 42, 45]) {
    now = 1 + frame * dt;
    actor.setPose("walk", frame * .14, { time: now });
    actor.windup(frame < 13 ? frame / 13 : 0, WINDUP_TELLS.rush, null);
    actor.root.updateMatrixWorld(true);
    if (frame === 16) { assert.ok(body.rotation.x < -.18); continue; }
    if (frame === 24) { assert.ok(body.rotation.x > .3 && body.position.z > rest.z + .1); continue; }
    if (frame === 7 || frame === 39) assert.ok(body.position.y < rest.y - .04);
    let bottom = Infinity;
    actor.root.traverse(mesh => {
      if (!mesh.isSkinnedMesh) return;
      for (let i = 0; i < mesh.geometry.attributes.position.count; i++)
        bottom = Math.min(bottom, mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld).y);
    });
    assert.ok(Math.abs(bottom) < .012, `feet ${frame}: ${bottom}`);
  }
  const start = now, rig = body.parent, leg = actor.root.getObjectByName("hip_FL");
  actor.setPose("death");
  const pose = t => {
    now = start + t;
    actor.updateAnimation();
    actor.root.updateMatrixWorld(true);
    return body.getWorldPosition(point).y;
  };
  assert.ok(pose(.32) > 1.3);
  actor.animate("fall");
  assert.ok(pose(.6) < .5 && rig.quaternion.z < -.98);
  pose(.7);
  const kick = leg.quaternion.clone(), roll = rig.quaternion.clone();
  pose(.83);
  assert.ok(kick.angleTo(leg.quaternion) > .35 && roll.angleTo(rig.quaternion) > .14);
  pose(unitRow("hound").wreck.hold);
  assert.ok(rig.quaternion.z < -.98, "the held clip never wraps to standing");
});

test("a ground wreck emits one fall and keeps its inverted pose in the snapshot", async t => {
  const { sim, enemy } = await duel(t, "hound", 0, -7, { role: "groundDrone" });
  sim.step(dt);
  const frame = sim.step(dt, undefined, [], () =>
    sim.combat.grenades.explode(new Vec3().copy(enemy.position), { radius: 2, damage: 500, tier: 4, falloff: false }));
  const cues = types(frame, "actor.animation").filter(e => e.signal === "fall");
  assert.equal(cues.length, 1);
  assert.equal(enemy.snapshot.header.poses[enemy.snapshot.data[enemy.snapshotRow + ACTOR_ROW.pose]], "death");
});

test("a sprint across the pack's approach can lose three ground drones together", async t => {
  const sim = await raid(t, { id: SHOULDER, weapon: "carbine" });
  const profile = unitRow("hound");
  const pack = [-1, 0, 1].map(x => sim.ai.spawn({ role: "groundDrone", profile, group: "road",
    points: [[x, 10], [x, 100]], once: true }));
  for (const drone of pack) drone.face(Math.PI);
  const input = sim.commands[0];
  input.active = true;
  for (let tick = 0; tick < 36 * 60; tick++) {
    if (tick === 12) { input.keys.add("KeyD"); input.pressed.add("ShiftLeft"); }
    sim.step(dt);
    if (tick === 60) assert.ok(pack.every(d => d.state === "combat"));
    if (tick === 18 * 60) assert.ok(pack.every(d => !d.canSee && sim.player.position.x - d.position.x > 22));
  }
  assert.ok(pack.every(d => !d.canSee && d.state !== "combat" && d.lastSeen.x < sim.player.position.x - 40));
});

test("a coastal crossing finds a connected start for every drone without restricting flight", async t => {
  const sim = await raid(t, { id: SHOULDER, waves: true });
  const waves = sim.ai.patrolWaves, drones = waves.opposite;
  // The first side is cut off below a cliff from z = 80 onwards.
  const width = 320, depth = 320;
  const bits = btoa("\xff".repeat(width * 240 / 8) + "\0".repeat(width * 80 / 8));
  drones.region = patrolRegion({ ...drones.config, walk: { width, depth, bits } });
  waves.entry = { x: 0, z: -34 };
  const view = { position: sim.player.position, heading: 0, speed: 0 };
  const near = { x: 70, z: 60 }, far = { x: 70, z: 100 };
  assert.equal(drones.formation({ x: 0, z: 60 }, far, Math.PI / 2, [view]), null, "too close to a player");
  assert.equal(drones.formation(far, near, Math.PI / 2, [view]), null);
  assert.equal(drones.formation(near, far, Math.PI / 2, [view]).length, 3);
  const routes = sim.context.run(() => drones.patrolRoute([view], drones.config.members));
  assert.equal(routes.length, 3);
  for (const { points: [[x, z]] } of routes) assert.ok(drones.reachable({ x, z }));
  sim.context.run(() => drones.send(routes, 0));
  for (let i = 0; i < 3 * 60; i++) sim.step(dt);
  for (const actor of drones.squads[0].actors)
    assert.ok(actor.navigator.completedPaths && actor.actualMovementSpeed > 0 && !actor.navigator.failedPaths);
});

const diveSounds = frame => types(frame, "audio.play")
  .filter(e => e.name === "cue" && e.args[0] === "dive:impact").map(e => e.args[1].at);

test("the drone rams the player and blows itself up for 40", async t => {
  const sim = await raid(t);
  const drone = at(sim, patrolWaves.oppositeCrossings.members[0], 0, -4);
  let blasts = 0, damage = [];
  for (let i = 0; i < 120 && drone.alive; i++) {
    const events = sim.step(dt);
    for (const { a, b, c } of types(events, "grenade.explode")) {
      blasts++;
      close(c.radius, grenadeRules.radius * .7);
      assert.ok(a.y > b && c.look === "impact" && c.fragments === 3);
      assert.equal(types(events, "tracer.pop").length, 0);
      assert.equal(types(events, "damage.confirm").length, 0, "a ram is not a shootdown");
      assert.equal(types(events, "audio.play").filter(e => e.name === "explosion").length, 0);
      assert.deepEqual(diveSounds(events), [a]);
      damage = types(events, "damage.player").map(hit => hit.a.damage);
    }
  }
  assert.equal(blasts, 1);
  assert.deepEqual(damage, [40]);
  assert.equal(drone.alive, false, "kamikaze: the ram destroys the drone");
});

test("the first drone warning fixes the dive line, even if the target exits range or another is closer", async t => {
  for (const offset of [3, 16]) {
    const sim = await raid(t, { id: SHOULDER, waves: true, players: [{}, {}] });
    const other = sim.playerStates[1].player;
    Object.assign(other.position, { x: 25, z: 0 });
    const drone = at(sim, sim.ai.patrolWaves.opposite.config.members[0], 0, -6);
    for (let i = 0; i < 80 && !(drone.aimTell > 0); i++) sim.step(dt);
    assert.ok(drone.aimTell > 0);
    const { x, z } = sim.player.position;
    sim.player.position.x += offset;
    Object.assign(other.position, { x: -3, z: -5 });
    const impacts = [];
    for (let i = 0; i < 85 && drone.alive; i++) {
      const events = sim.step(dt);
      for (const { a } of types(events, "grenade.explode")) impacts.push({ ...a });
      if (offset === 16) assert.equal(types(events, "damage.player").length, 0);
    }
    assert.equal(impacts.length, 1);
    close(impacts[0].x, x, .05);
    assert.ok(impacts[0].z > z + .5, "it flies through the vacated point");
    close(impacts[0].y, drone.profile.rangeAttack.diveRadius, .06);
  }
});

test("a locked dive stops at the first wall or squadmate crossing its line", async t => {
  for (const wall of [true, false]) {
    const sim = await raid(t, { id: SHOULDER, players: [{}, {}] });
    const other = sim.playerStates[1].player;
    const health = sim.playerStates.map(({ combat }) => combat.vitals.health);
    other.place(25, .045, 0);
    const drone = at(sim, patrolWaves.oppositeCrossings.members[0], 0, -6);
    drone.face(0);
    sim.step(dt);
    assert.ok(drone.aimTell > 0);
    if (wall) sim.query.addCollider({ x: 0, z: -2, w: 4, d: .2, minY: 0, maxY: 5, kind: "wall" });
    else {
      sim.player.place(6, .045, 0);
      other.place(0, .045, -1);
    }
    const hits = [];
    for (let i = 0; i < 120 && drone.alive; i++) {
      const frame = sim.step(dt);
      for (const { a } of types(frame, "grenade.explode")) hits.push({ ...a });
    }
    assert.equal(hits.length, 1);
    assert.ok(hits[0].z < (wall ? -2.1 : -1));
    assert.equal(sim.playerStates[0].combat.vitals.health, health[0]);
    assert.equal(sim.playerStates[1].combat.vitals.health, health[1] - (wall ? 0 : 40));
  }
});

test("a drone leads a moving player once, then flies straight through a dodge", async t => {
  for (const id of [SHOULDER, "fixture"]) for (const dodge of [false, true]) {
    const sim = await raid(t, { id, height: x => -.13 * x });
    const { input, player } = sim.playerStates[0];
    input.active = true;
    input.keys.add("KeyD");
    input.keys.add("ShiftLeft");
    input.pressed.add("ShiftLeft");
    for (let i = 0; i < 60; i++) sim.step(dt);
    const start = player.position.x;
    const drone = at(sim, patrolWaves.oppositeCrossings.members[0], start, -6);
    drone.face(0);
    sim.step(dt);
    assert.ok(drone.aimTell > 0);
    if (dodge) { input.keys.delete("KeyD"); input.keys.add("KeyA"); }
    const impacts = [];
    let aim, previous;
    for (let i = 0; i < 120 && drone.alive; i++) {
      const frame = sim.step(dt);
      if (drone.committedMotion) {
        aim ??= drone.committedMotion.goal;
        const { x, y, z } = drone.position;
        const step = (aim.x - x) / (aim.z - z);
        if (previous) {
          close(step, previous.step);
          close(Math.hypot(x - previous.x, y - previous.y, z - previous.z), 16 * dt);
        }
        previous = { x, y, z, step };
      }
      for (const { a, b } of types(frame, "grenade.explode")) {
        impacts.push(a);
        assert.deepEqual(diveSounds(frame), [a]);
        assert.deepEqual(types(frame, "damage.player").map(hit => hit.a.damage), dodge ? [] : [40]);
        if (dodge) { assert.ok(a.z > aim.z); close(a.y - b, .22, .07); }
        else { assert.ok(a.z < aim.z && a.y > b + .5); close(a.x, player.position.x, .5); }
      }
    }
    assert.ok(aim.x > start + 5, "sprinting when warned leads beyond the windup alone");
    assert.equal(impacts.length, 1);
  }
});

test("a guest shoots down a drone at flight height and both peers see the same fall and flash", async t => {
  const sim = await raid(t, { id: SHOULDER, waves: true, players: [{}, {}] });
  const member = sim.ai.patrolWaves.opposite.config.members[0];
  const drone = at(sim, member, 0, -12), wing = at(sim, member, 1.5, -12);
  sim.ai.freeze(drone, true);
  sim.ai.freeze(wing, true);
  const health = wing.health;
  sim.step(dt);
  const frames = new CoopFrames(sim), wire = new CoopWire(), host = [], guest = [];
  const read = (frame, out) => {
    assert.deepEqual(diveSounds(frame), []);
    for (const { type, actor, values: e } of frame.events) {
      if (type === "actor.animation" && actor === drone.id) out.push([e.signal, e.dropHeight]);
      if (type === "grenade.explode") out.push([e.c.look, e.c.fragments, e.c.damage, e.a.y, e.b]);
      if (type === "audio.play" && e.name === "explosion") out.push([e.args[2], e.args[1].y]);
      if (type === "damage.enemy") out.push([actor, e.a, e.b.marker, e.b.killed]);
      if (type === "damage.confirm") out.push([actor, e.a, e.b]);
      if (type === "tracer.pop") out.push(type);
    }
  };
  const send = ({ index, buffer, size }) => {
    const bytes = new Uint8Array(buffer);
    if (bytes[0] === 1) read(wire.decode(bytes, size), guest);
    frames.release(index, buffer);
  };
  frames.tick(0, 0, [], send);
  const { combat, player } = sim.playerStates[1], shots = combat.shotResolution;
  const start = drone.position.y, center = start + drone.bodyProfile.aimHeight;
  const shot = shots.prepareShot({ shooter: player, muzzle: new Vec3(0, center, -10.8), policy: combat.shotInput.policy,
    rules: { damage: 100, tier: 4, range: 60, projectileSpeed: 120, pellets: 1, distanceFalloff: false } });
  shots.resolvePellet(shot, new Vec3(0, 0, -1));
  shots.finishShot(shot);
  for (let i = 1; i <= 8; i++) {
    read(sim.step(dt), host);
    frames.tick(i, dt, [], send);
  }
  assert.ok(!drone.alive && wing.alive);
  assert.equal(wing.health, health);
  const floor = drone.position.y;
  assert.deepEqual(host, [["fall", start - floor], ["impact", 3, undefined, center, floor],
    [combat.eventActor, drone.id, true, true], [combat.eventActor, true, true]]);
  // The guest receives its own personal combat events under the local actor name.
  assert.deepEqual(guest, [...host.slice(0, 2), ["combat", drone.id, true, true], ["combat", true, true]]);
});

test("an incoming blast supplies its sound once and retiring a flight leaves no wreck", async t => {
  const sim = await raid(t, { id: SHOULDER, waves: true }), member = sim.ai.patrolWaves.opposite.config.members[0];
  const drone = at(sim, member, 0, -6), retired = at(sim, member, 16, -26);
  for (let i = 0; i < 60 && !drone.aimTell; i++) sim.step(dt);
  assert.ok(drone.aimTell > 0);
  const { x, y, z } = drone.position;
  const wings = [-1, 1].map(dx => at(sim, member, x + dx, z));
  const frame = sim.step(dt, undefined, [], () => {
    sim.combat.grenades.explode(new Vec3(x, y + .28, z), { radius: 2, damage: 100, tier: 4, falloff: false });
    sim.ai.despawn(retired);
  });
  assert.ok(!drone.alive && !drone.aimTell && wings.every(a => !a.alive));
  assert.deepEqual(diveSounds(frame), []);
  assert.equal(types(frame, "audio.play").filter(e => e.name === "explosion").length, 1);
  assert.deepEqual(types(frame, "grenade.explode").map(e => e.c.damage), [undefined, undefined, undefined, 100]);
});

test("a flight breaks into metal at its actual height in the shared blast batches", async t => {
  const { createCanvas } = await import("@napi-rs/canvas"), THREE = await import("three");
  globalThis.document = { createElement: () => createCanvas(128, 128) };
  t.after(() => { delete globalThis.document; });
  t.mock.method(THREE.TextureLoader.prototype, "load", () => new THREE.Texture());
  const { GrenadesView } = await import("../../dist/js/view/combat/grenades-view.js");
  const { PuffBlastFX } = await import("../../dist/js/view/combat/puff-blast-fx.js");
  const fx = new PuffBlastFX(new THREE.Scene(), 3);
  t.after(() => fx.dispose());
  const view = Object.assign(Object.create(GrenadesView.prototype), { fx, heightAt: () => 0, blastAt: new THREE.Vector3() });
  const metal = fx.particles.effect.emitters.find(e => e.axis), buffer = metal.offset.array;
  const drone = patrolWaves.oppositeCrossings.members[0].profile;
  for (const x of [-3, 0, 3]) view.explode({ x, y: 4, z: 0 }, 0, x ? drone.wreck.blast : drone.rangeAttack.blast);
  fx.update(dt);
  assert.equal(fx.sparkles.flash.mesh.count, 3);
  assert.equal(fx.scorch.mesh.count + fx.muffins.mesh.count + fx.chips.mesh.count, 0);
  assert.ok(fx.blasts.every(b => b.at.y === 4));
  assert.equal(metal.liveCount, 9);
  for (let i = 0; i < metal.liveCount; i++) assert.ok(metal.offset.getY(i) > 3.9);
  fx.update(1.5);
  assert.equal(fx.blasts.length, 3);
  assert.ok(fx.plume.mesh.count > 0 && !fx.cloud.mesh.count && !metal.liveCount, "only translucent smoke lingers after metal falls");
  fx.update(.6);
  assert.equal(fx.blasts.length + metal.liveCount, 0);
  assert.equal(metal.offset.array, buffer);
  view.explode({ x: 0, y: 2, z: 0 }, 0, drone.wreck.blast);
  fx.update(.24);
  view.explode({ x: .3, y: 2, z: 0 }, 0, drone.wreck.blast);
  fx.update(.11);
  assert.equal(fx.sparkles.flash.mesh.count, 1, "the second flier gets its own flash");
  assert.equal(fx.plume.mesh.count, 7 + 3, "one smoke column with a separate new burst");
  fx.update(.55);
  assert.equal(fx.plume.mesh.count, 7);
  assert.equal(fx.blasts.length, 1);
});

test("the fallen air drone chars in its skinned batch and returns once with the original paint", async t => {
  const { createCanvas } = await import("@napi-rs/canvas"), THREE = await import("three");
  const { readFileSync } = await import("node:fs");
  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
  globalThis.document = { createElement: () => createCanvas(1, 1) };
  globalThis.self = globalThis;
  globalThis.createImageBitmap = async () => createCanvas(1, 1);
  t.after(() => { delete globalThis.document; delete globalThis.self; delete globalThis.createImageBitmap; });
  t.mock.method(THREE.TextureLoader.prototype, "load", () => new THREE.Texture());
  t.mock.method(GLTFLoader.prototype, "loadAsync", async function (url) {
    if (!url.includes("air-drone")) return { scene: new THREE.Group(), animations: [], userData: {} };
    return this.parseAsync(Uint8Array.from(readFileSync(new URL(url))).buffer, "");
  });
  const { ENEMY_APPEARANCES } = await import("../../dist/js/view/actors/appearances.js");
  const { Graves } = await import("../../dist/js/view/game/graves.js");
  const { LiveInstances } = await import("../../dist/js/engine/render/live-instances.js");
  const { writeInstanceLook } = await import("../../dist/js/engine/render/instance-look.js");
  const scene = new THREE.Scene(), root = new THREE.Group(), graves = new Graves({ scene }, {});
  const instances = new LiveInstances(scene), appearance = ENEMY_APPEARANCES.airDrone;
  const { profile } = patrolWaves.oppositeCrossings.members[0];
  await appearance.preload[0]();
  const model = appearance.appearanceFactory({ root, animator: { sample: () => null } });
  t.after(() => { instances.dispose(); graves.dispose(); model.dispose(); });
  scene.add(root);
  graves.prepareBody(root);
  instances.prepare([], [root]);
  const body = root.getObjectByProperty("isSkinnedMesh", true), base = body.material;
  const batch = instances.batches.find(b => b.skin && b.material === base && b.mesh.material.transparent);
  const shader = { ...THREE.ShaderLib.toon, uniforms: {} }, look = { array: new Float32Array(4) };
  batch.mesh.material.onBeforeCompile(shader);
  assert.match(shader.fragmentShader, /totalEmissiveRadiance = reedLook.rgb/);
  assert.match(shader.fragmentShader, /float soot = .*totalEmissiveRadiance.r/);
  let returned = 0;
  graves.fadeAway(root, true, profile.wreck.hold, () => returned++, { profile });
  graves.update(.3);
  writeInstanceLook(look, 0, body.material);
  assert.equal(look.array[0], Math.fround(profile.wreck.tint));
  assert.equal(base.emissive.getHex(), 0);
  graves.update(profile.wreck.hold + .6);
  assert.equal(returned, 1);
  assert.equal(root.visible, false);
  assert.equal(body.material, base);
});

test("before its dash the drone holds still in the air for its windup, the tell rising, then goes", async t => {
  const sim = await raid(t);
  const drone = at(sim, patrolWaves.oppositeCrossings.members[0], 0, -6);
  const { windup, dashSpeed } = drone.profile.rangeAttack;
  assert.ok(windup >= .6 && windup <= .8, `windup ${windup}`);
  let held = 0, tell = 0, start = null, dashAt = null;
  for (let i = 0; i < 120 && drone.alive && dashAt === null; i++) {
    const before = { x: drone.position.x, z: drone.position.z };
    sim.step(dt);
    if (drone.aimTell > 0) {
      start ??= i;
      assert.ok(drone.aimTell >= tell - 1e-9, "the tell only rises");
      tell = drone.aimTell;
      assert.ok(Math.hypot(drone.position.x - before.x, drone.position.z - before.z) < 1e-6, "held in place");
      held += dt;
    }
    if (drone.committedMotion) dashAt = i;
  }
  assert.notEqual(dashAt, null, "it dashed");
  close(held, windup, dt * 1.5);
  assert.ok(dashSpeed > 0 && tell > .9);
});

// The field drone flies its height over the ground, not set to the floor
// under it at each step (rules/game/world-query-rules.js flightEnvelope; 2026-12-18: its height
// jumped with every bank, and a 3.8 m bank under the field's bay held drones
// in the water for good, heard and never come).
const { movement } = patrolWaves.oppositeCrossings.members[0].profile;
const { slope } = movement.terrainFollowing;
// A 6 m hill at z 20, a 3.8 m bank at z 50 (the seed-1 bay's) and a 30 m
// cliff at z 90 (the field's rim past its edge), flat between, on a 1 m height grid read bilinearly as the field's is.
const node = z => 6 * Math.exp(-(((z - 20) / 3) ** 2)) + (z > 50 ? 3.8 : 0) + (z > 90 ? 30 : 0);
const ground = (_x, z) => { const i = Math.floor(z), f = z - i; return node(i) * (1 - f) + node(i + 1) * f; };
const world = () => new WorldQueryRules({ id: "flight", width: 200, depth: 200, height: ground, spawn: { x: 0, z: 0 } });

function fly(space, from, to, step = 8 / 60) {
  const p = { ...from, y: space.floorAt(from.x, from.z).y }, track = [{ ...p }];
  for (let i = 0; i < 2000 && p.z < to; i++) {
    Object.assign(p, space.resolveMove(p, 0, step, .49, .53));
    track.push({ ...p });
    if (track.at(-2).z === p.z) break;
  }
  return track;
}

test("the drone keeps its height over flat ground, rises before a hill and a bank, and never steps", () => {
  const w = world(), space = actorMovementSpace(w, movement, 0, -20);
  const track = fly(space, { x: 0, z: -20 }, 88);
  assert.ok(track.at(-1).z >= 88, `it got past the bank (stopped at z ${track.at(-1).z.toFixed(2)})`);
  for (let i = 1; i < track.length; i++) {
    const a = track[i - 1], b = track[i], run = Math.hypot(b.x - a.x, b.z - a.z);
    assert.ok(Math.abs(b.y - a.y) <= slope * run + 1e-3, `step at z ${b.z.toFixed(2)}: ${(b.y - a.y).toFixed(3)} m over ${run.toFixed(3)} m`);
    assert.ok(b.y >= w.floorHeightAt(b.x, b.z) + movement.clearance - 1e-6, `under its clearance at z ${b.z.toFixed(2)}`);
  }
  const at = z => track.reduce((best, p) => Math.abs(p.z - z) < Math.abs(best.z - z) ? p : best);
  for (const z of [-15, 35, 65, 75]) assert.ok(Math.abs(at(z).y - (w.floorHeightAt(0, z) + movement.clearance)) < .02, `its own clearance at z ${z}`);
  assert.ok(at(85).y > w.floorHeightAt(0, 85) + movement.clearance + 1, "and before the cliff");
  assert.ok(at(13).y > w.floorHeightAt(0, 13) + movement.clearance + .5, "it climbs before the hill");
});

test("its cruise route finds a way up the bank and maintains clearance", () => {
  const w = world(), space = actorMovementSpace(w, movement, 0, 40);
  const start = space.findStandable(0, 40, .49);
  assert.equal(new Navigation(space).segment(start, { x: 0, z: 60 }), true);
  const y = space.floorAt(0, -10).y;
  assert.ok(Math.abs(y - (w.floorHeightAt(0, -10) + movement.clearance)) < 1e-6);
});
