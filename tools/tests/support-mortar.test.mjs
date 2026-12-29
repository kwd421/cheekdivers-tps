import { enemyRules, loadoutWith } from "./lib/field-raid.mjs";
import { createKitSession } from "../../dist/js/rules/simulation/kit-session.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { CALLS } from "../../dist/js/content/calls.js";
import { WorldQueryRules } from "../../dist/js/rules/game/world-query-rules.js";
import { createSimulation } from "../../dist/js/rules/simulation/create-simulation.js";
import { CoopFrames } from "../../dist/js/rules/simulation/coop-frames.js";
import { CoopWire } from "../../dist/js/rules/simulation/coop-wire.js";

const kind = "carrotMortar", call = CALLS[kind], spec = call.cover.sentry, dt = 1 / 60;
const events = (frame, type) => frame.events.filter(event => event.type === type).map(event => event.values);
const shells = frame => events(frame, "grenade.create").filter(e => e.b === spec.shell);
const wrecks = frame => events(frame, "grenade.explode").filter(e => e.c.look === "wreck");

test("field mortar deploys, lobs pooled shells, and expires on destruction, timeout or empty ammo", async t => {
  const map = { id: "shoulder-random", spawn: { x: 0, z: 0 }, width: 160, depth: 140, height: () => 0,
    supportCalls: [kind], enemyRules: enemyRules,
    enemyArmor: false, maxHealth: 1000, startHealth: 1000 };
  const world = new WorldQueryRules(map);
  world.addCollider({ x: 5, z: 8, w: .45, d: 7, minY: 0, maxY: 3, kind: "wall" });
  const session = createKitSession("shoulder-random", loadoutWith("pistol"));
  assert.equal(session.startRaid(map.id), "");
  const sim = createSimulation({ map, world, session, players: [{}, { spawn: { x: 0, z: -15 } }] });
  t.after(() => sim.dispose());
  await sim.ready;
  const { combat, commands: [input], players: [player, ally] } = sim;
  for (const state of sim.playerStates) state.session.equipment.vest = state.session.equipment.helmet = null;
  const support = combat.supportCalls, slots = world.dynamic.slice();
  assert.deepEqual(call.code, ["left", "down", "up", "right", "right", "down"]);
  assert.deepEqual([call.callSeconds, call.cooldown, call.uses, spec.interval, spec.minRange, spec.range, spec.lifetime, spec.hpGrace, spec.ammo],
    [7.75, 180, 3, 3, 8, 70, 120, 4, 36]);
  assert.deepEqual([spec.blast.damage, spec.blast.innerDamage, spec.blast.radius, spec.blast.innerRadius], [250, 600, 6, 2.5]);
  assert.equal(support.cast(kind, { x: 5, z: 8 }), false, "a blocked placement preserves the use");
  assert.equal(support.usesLeft(kind), 3);
  input.callHeld = true;
  input.callKeys.push(...call.code);
  assert.equal(events(sim.step(dt), "support.update")[0].b.rows.find(r => r.kind === kind).uses, 3);
  assert.equal(combat.grenades.held, kind);
  input.callHeld = false;
  input.active = input.pointer.inside = true;
  input.aim = { x: 0, y: 0, z: 8, hit: true };
  input.aimBeam = { perspective: false, origin: { x: 0, y: 30, z: 8 }, direction: { x: 0, y: -1, z: 0 },
    dx: { x: .02, y: 0, z: 0 }, dy: { x: 0, y: 0, z: .02 } };
  input.buttons.add(2);
  input.clicks.push({ button: 0 });
  assert.equal(events(sim.step(dt), "grenade.create")[0].b, kind);
  input.buttons.clear();
  let turret;
  for (let i = 0; i < 720 && !turret; i++) {
    sim.step(dt);
    turret = slots.find(r => !r.disabled);
  }
  assert.ok(turret);
  assert.equal(turret.hp, 400);
  assert.equal(support.usesLeft(kind), 2);
  assert.ok(support.cooldowns.get(kind) >= 180 - dt);
  assert.equal(combat.cover.damage(turret, 400), false);
  assert.equal(turret.hp, 400);
  assert.equal(world.canStand(turret.x, turret.z), false);

  const enemyAt = (role, x, z) => {
    const enemy = sim.ai.spawn({ role, points: [[x, z]], profile: { health: 3000, armor: { default:0 } } });
    sim.ai.freeze(enemy, true);
    return enemy;
  };
  const beyondRange = turret.x + spec.range + .1;
  const foreman = enemyAt("foreman", beyondRange, turret.z);
  const beforeImpact = foreman.health;
  const near = enemyAt("scav", turret.x - 7.9, turret.z);
  for (let i = 0; i < 60; i++) assert.equal(shells(sim.step(dt)).length, 0, "no targets in range");
  foreman.place(turret.x + 11, foreman.position.y, turret.z);
  assert.ok(combat.ai.sight.traceSolid({ x: turret.x, y: 1.5, z: turret.z },
    { x: foreman.position.x, y: 1, z: foreman.position.z }), "the cannon has no direct shot");
  player.place(turret.x + 11, foreman.position.y, turret.z + 2.95);
  ally.place(turret.x + 10, foreman.position.y, turret.z - 1);
  const records = combat.grenades.records.free.slice(), fired = [];
  let blast;
  for (let i = 0; i < 210 && !blast; i++) {
    const frame = sim.step(dt);
    if (shells(frame).length) {
      fired.push(i);
      assert.equal(events(frame, "cover.aim").filter(e => e.d === true).length, 1);
      const shell = combat.grenades.live.at(-1), v = combat.grenades.physics.velocity(shell.handle);
      assert.ok(records.includes(shell));
      const elevation = Math.atan2(v.y, Math.hypot(v.x, v.z)) * 180 / Math.PI;
      assert.ok(elevation >= 35 && elevation <= 89 && elevation > 65);
    }
    blast = events(frame, "grenade.explode").find(e => e.c.innerDamage === 600);
  }
  assert.ok(blast && blast.a.x > 10, "the shell clears the wall and hits near the target");
  const first = Math.ceil(spec.aimSeconds / dt) - 1;
  assert.deepEqual(fired, [first], "a nearby enemy inside the minimum range does not screen the foreman");
  assert.equal(beforeImpact - foreman.health, spec.blast.innerDamage);
  assert.equal(player.vitals.health, 750);
  assert.equal(ally.vitals.health, 400);

  foreman.place(beyondRange, foreman.position.y, turret.z);
  while (turret.invulnerabilityLeft > 1e-8) sim.step(dt);
  const start = sim.events.records.length;
  combat.grenades.explode({ x: turret.x, y: turret.minY + .5, z: turret.z }, spec.blast);
  const hit = { events: sim.events.records.slice(start) };
  assert.deepEqual(wrecks(hit).map(e => e.c), [call.cover.breakable.wreck.blast]);
  assert.equal(events(hit, "audio.play").filter(e => e.name === "explosion").length, 1, "the shell supplies the blast recording");
  assert.equal(turret.disabled, true);
  assert.equal(world.canStand(turret.x, turret.z), true);
  assert.equal(support.ready(kind), false);
  support.update(180);
  assert.equal(support.cast(kind, { x: -12, z: 8 }), 0);
  assert.ok(slots.includes(turret) && !turret.disabled);
  support.update(119.99);
  assert.equal(turret.disabled, false);
  support.update(.01);
  assert.equal(turret.disabled, true);
  assert.equal(wrecks({ events: sim.events.records.slice(start) }).length, 1, "expiry adds no wreck");
  support.update(60);
  assert.equal(support.cast(kind, { x: -12, z: 8 }), 0);
  assert.equal(turret.shellsLeft, 36);
  near.place(-30, near.position.y, -30);
  foreman.place(turret.x + 32, foreman.position.y, turret.z);
  foreman.health = 100000;
  player.place(30, player.position.y, -30);
  ally.place(30, ally.position.y, -30);
  let total = 0, startCycle, afterEmpty = false;
  for (let i = 0; i < 6500 && !afterEmpty; i++) {
    // Keep this shot-count target at a fixed range, independent of blast knockback.
    foreman.place(turret.x + 32, foreman.position.y, turret.z);
    const frame = sim.step(dt);
    if (shells(frame).length) {
      if (!total) { assert.ok(i >= first && i <= first + 60); startCycle = i; }
      else assert.equal(i, startCycle + total * 180);
    }
    total += shells(frame).length;
    assert.equal(wrecks(frame).length, 0, "empty ammo is not destruction");
    if (turret.disabled && events(frame, "grenade.explode").some(e => e.c.innerDamage === 600)) afterEmpty = true;
  }
  assert.equal(total, 36, JSON.stringify({ hp: turret.hp, disabled: turret.disabled, left: turret.shellsLeft,
    target: foreman.position, health: foreman.health, alive: foreman.alive, at: [turret.x, turret.z] }));
  assert.equal(turret.shellsLeft, 0);
  assert.equal(turret.disabled, true);
  assert.equal(afterEmpty, true, "airborne shells land after the mortar packs up");
  support.update(180);
  assert.equal(support.usesLeft(kind), 0);
  assert.equal(support.ready(kind), false);
  assert.equal(support.cast(kind, { x: -12, z: 8 }), false);
  assert.deepEqual(world.dynamic, slots);
});

test("a guest mortar breaks once for both players without a second damage pass", async t => {
  const map = { id: "shoulder-random", width: 80, depth: 80, spawn: { x: 0, z: 0 },
    height: () => 0, patrols: [], loot: [], exits: [] };
  const sim = createSimulation({ map, world: new WorldQueryRules(map), players: [{}, {}] });
  t.after(() => sim.dispose());
  await sim.ready;
  const { combat } = sim.playerStates[1], frames = new CoopFrames(sim), wire = new CoopWire();
  const guest = [], host = [];
  const read = (frame, out) => {
    for (const e of frame.events) {
      if (e.type === "cover.hide") {
        if (frame.state) {
          const broken = frame.state.resources.find(r => r.id === e.values.a);
          assert.ok(broken.hp <= 0);
          assert.deepEqual(broken.breakable.wreck, call.cover.breakable.wreck);
        }
        out.push("hide");
      }
      if (e.type === "grenade.explode") out.push([e.values.c.look, e.values.a.x, e.values.a.z, e.values.b]);
      if (e.type === "audio.play" && e.values.name === "explosion") out.push(e.values.args[2]);
    }
  };
  const send = ({ index, buffer, size }) => {
    const bytes = new Uint8Array(buffer);
    if (bytes[0] === 1) read(wire.decode(bytes, size), guest);
    frames.release(index, buffer);
  };
  sim.step(dt, undefined, [], () => assert.equal(combat.supportCalls.cast(kind, { x: 4, z: 5 }), 0));
  frames.tick(0, 0, [], send);
  const slot = sim.ai.world.dynamic.find(r => r.deployCall === kind && !r.disabled);
  sim.player.place(slot.x + 1, slot.minY, slot.z);
  const health = sim.combat.vitals.health;
  for (let tick = 1; tick <= 8; tick++) {
    read(sim.step(dt, undefined, [], tick === 1 ? () => {
      assert.equal(combat.cover.damage(slot, slot.hp), false, "grace period");
      slot.invulnerabilityLeft = 0;
      assert.equal(combat.cover.damage(slot, 1), false);
      assert.equal(combat.cover.damage(slot, slot.hp, "melee"), true);
      assert.equal(combat.cover.damage(slot, 10), false);
    } : undefined), host);
    frames.tick(tick, dt, [], send);
  }
  assert.deepEqual(host, ["hide", "blast", ["wreck", 4, 5, slot.minY]]);
  assert.deepEqual(guest, host);
  assert.equal(sim.combat.vitals.health, health);
});

test("the pooled mortar collapses and chars only at zero HP, even if another call reuses a fading slot", async t => {
  const { createCanvas } = await import("@napi-rs/canvas"), THREE = await import("three");
  globalThis.document = { createElement: () => createCanvas(128, 128) };
  t.after(() => { delete globalThis.document; });
  t.mock.method(THREE.TextureLoader.prototype, "load", () => new THREE.Texture());
  const { Graves } = await import("../../dist/js/view/game/graves.js");
  const { CoverView } = await import("../../dist/js/view/combat/cover-view.js");
  const { supportDeployableModel } = await import("../../dist/js/view/combat/support-deployable-models.js");
  const { finalizeStaticMatrices } = await import("../../dist/js/engine/core/static-world.js");
  const { LiveInstances } = await import("../../dist/js/engine/render/live-instances.js");
  const scene = new THREE.Scene(), map = new THREE.Group(), camera = new THREE.PerspectiveCamera(55, 1.5, .1, 100);
  const view = new CoverView(map), graves = new Graves({ scene }, {}), instances = new LiveInstances(scene);
  t.after(() => { instances.dispose(); graves.dispose(); });
  scene.add(map);
  camera.position.set(0, 4, 10);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const { look, breakable, capacity } = call.cover;
  const slots = Array.from({ length: capacity }, (_, i) => {
    const object = supportDeployableModel(look, spec);
    object.visible = false;
    object.userData.supportCover = object.userData.liveMatrix = true;
    map.add(object);
    return { object, breakable, hp: breakable.hp, aimYaw: i * 1.4, aimElevation: 35 + 18 * i, angle: 0 };
  });
  view.bind([], slots);
  finalizeStaticMatrices(map);
  view.prepareWrecks(graves, slots);
  instances.prepare();
  instances.end();
  const batches = instances.batches.length, slot = slots[0], tube = slot.object.elevationPivot;
  const barrel = tube.children[0], original = barrel.material;
  for (const [i, r] of slots.entries()) view.place(r, i * 2 - 3, 0, 0);
  const bounds = new THREE.Box3(), barrelPose = tube.matrix.clone();
  const spotter = slot.object.getObjectByName("Mortar spotter"), skin = spotter.material;
  for (const r of slots) {
    assert.ok(bounds.setFromObject(r.object).max.y > 1.3);
    r.hp = 0;
    view.hide(r);
    assert.ok(bounds.setFromObject(r.object).max.y > 1.3, "the fall begins at the aimed pose");
  }
  view.animate(.3);
  graves.update(.3);
  instances.begin(camera);
  assert.equal(instances.batches.length, batches);
  assert.ok(barrel.layers.mask, "the barrel uses the dark fade material directly");
  assert.deepEqual(barrel.material.color, original.color.clone().multiplyScalar(breakable.wreck.tint));
  assert.ok(spotter.parent.visible && spotter.layers.mask);
  assert.deepEqual(spotter.material.color, skin.color);
  instances.end();
  view.animate(breakable.wreck.hold - .3);
  for (const r of slots) {
    r.object.updateMatrixWorld(true);
    assert.ok(bounds.setFromObject(r.object).max.y < .65);
    assert.ok(r.object.elevationPivot.position.x < -1, "the tube clears the base on the side opposite its operator");
  }
  graves.update(breakable.wreck.hold + .2);
  assert.ok(barrel.material.opacity > 0 && barrel.material.opacity < 1);
  assert.equal(spotter.material.opacity, barrel.material.opacity);
  slot.hp = breakable.hp;
  view.place(slot, 1, 0, 1);
  graves.update(1);
  assert.equal(graves.fading.length, 0);
  assert.ok(slot.object.visible && slots.slice(1).every(r => !r.object.visible));
  assert.equal(barrel.material, original);
  assert.equal(spotter.material, skin);
  assert.deepEqual(tube.matrix, barrelPose);
  view.hide(slot);
  assert.ok(!slot.object.visible && !graves.fading.length, "an intact, expired sentry packs up");
});

test("a sentry with no target turns round clockwise and levels its barrel", async () => {
  const { SupportSentries } = await import("../../dist/js/rules/combat/support-sentries.js");
  const sweep = (spec, slot, seconds) => {
    for (let i = Math.round(seconds / dt); i > 0; i--) SupportSentries.prototype.sweep.call({}, { slot, cover: false, attack: { spec } }, dt);
    return slot;
  };
  const spec = { at: [0, 1, 0], rest: 0, elevation: { min: -40, max: 45 }, idle: { yaw: 30, pitch: 30 } };
  const slot = sweep(spec, { aimYaw: 0, aimElevation: 20 }, 1);
  assert.ok(Math.abs(slot.aimYaw + Math.PI / 6) < 1e-6, "clockwise from above: its yaw goes down at its idle rate");
  assert.ok(Math.abs(slot.aimElevation) < 1e-6, "its barrel is back at level");
  sweep(spec, slot, 11);
  assert.ok(Math.abs(slot.aimYaw) < 1e-6, "a full turn in 12 s, round and round");
});
