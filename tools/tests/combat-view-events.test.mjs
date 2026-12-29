import assert from "node:assert/strict";
import * as THREE from "three";
import { ViewEvents } from "../../dist/js/rules/simulation/view-events.js";
import { combatEvent, combatId } from "../../dist/js/rules/simulation/combat-events.js";
import { projectileEvent } from "../../dist/js/rules/simulation/projectile-events.js";
import { screenRay, groundRay, direction, rotateDirection, pelletFrame, kickScale, offScreen } from "../../dist/js/rules/simulation/combat-math.js";
import { applyCombatEvent } from "../../dist/js/view/combat/view-events.js";
import { HeldWeapon } from "../../dist/js/rules/combat/held-weapon.js";
import { createWeaponInstance } from "../../dist/js/rules/simulation/weapon-rules.js";
import { SHOULDER_ENEMIES } from "../../dist/js/content/games/shoulder-enemies.js";

const plain = v => {
  if (v === null || typeof v !== "object") { assert.notEqual(typeof v, "function"); return; }
  // Plain data: arrays, plain objects, or numbers as a Float64Array (positions, turns, matrices: view-events.js).
  if (v instanceof Float64Array) return;
  assert.ok(Array.isArray(v) || Object.getPrototypeOf(v) === Object.prototype);
  for (const x of Object.values(v)) plain(x);
};
const near = (a, b) => { for (const k of ["x", "y", "z"]) assert.ok(Math.abs(a[k] - b[k]) < 1e-11, `${k}: ${a[k]} != ${b[k]}`); };
for (const perspective of [false, true]) for (let i = 0; i < 150; i++) {
  const camera = perspective ? new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 300)
    : new THREE.OrthographicCamera(-12, 12, 7, -7, 0.1, 300);
  camera.position.set(8 + Math.sin(i) * 10, 12 + i / 20, -15);
  camera.lookAt(i % 4, 0, i % 7); camera.zoom = 0.7 + i / 200;
  camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  const input = { width: 1920, height: 1080, viewSize: 24, cameraZoom: camera.zoom,
    near: camera.near, far: camera.far, perspective,
    world: { elements: [...camera.matrixWorld.elements] }, inverseWorld: { elements: [...camera.matrixWorldInverse.elements] },
    projection: { elements: [...camera.projectionMatrix.elements] }, inverseProjection: { elements: [...camera.projectionMatrixInverse.elements] } };
  const x = (i * 137) % 1920, y = (i * 71) % 1080, raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(new THREE.Vector2(x / 1920 * 2 - 1, 1 - y / 1080 * 2), camera);
  const ray = screenRay(input, x, y);
  near(ray.origin, raycaster.ray.origin); near(ray.direction, raycaster.ray.direction);
  const ground = new THREE.Vector3(); raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.77), ground);
  near(groundRay(ray, 0.77), ground);
  const origin = new THREE.Vector3(3, 2, -4), at = new THREE.Vector3(Math.sin(i), 1, Math.cos(i));
  const forward = at.clone().sub(origin).normalize(), axis = new THREE.Vector3(0, 1, 0);
  near(direction(at, origin), forward);
  near(rotateDirection(forward, axis, i / 100), forward.clone().applyAxisAngle(axis, i / 100));
  const frame = pelletFrame(forward), right = new THREE.Vector3().crossVectors(forward, axis).normalize();
  near(frame.pelletRight, right); near(frame.pelletUp, new THREE.Vector3().crossVectors(right, forward).normalize());
  const projected = forward.clone().transformDirection(camera.matrixWorldInverse);
  assert.equal(kickScale(forward, input), 24 / (1080 * camera.zoom * Math.max(0.3, Math.hypot(projected.x, projected.y))));
  const screen = at.clone().add(new THREE.Vector3(0, 1, 0)).project(camera);
  assert.equal(offScreen(at, input), Math.abs(screen.x) > 1 || Math.abs(screen.y) > 1);
}

const combat = { events: new ViewEvents(), player: {}, ai: { actorsById: new Map() } };
const calls = [], weapon = { flash: { show: age => calls.push(age) } };
combat.view = { flash: (w, age) => w.flash.show(age) };
const id = combatId(combat, weapon);
combatEvent(combat, "weapon.flash", id, 0);
combatEvent(combat, "weapon.flash", id, 0.1);
assert.deepEqual(calls, []);
plain(combat.events.records);
const slots = [...combat.events.records];
for (const event of slots) applyCombatEvent(combat, event);
assert.deepEqual(calls, [0, 0.1]);
combat.events.clear(); combatEvent(combat, "weapon.flash", id, Infinity);
assert.equal(combat.events.records[0], slots[0]);
combat.events.clear();
const projectile = { eventId: 0, shot: { rules: { ammoKind: "pistolAmmo" }, policy: { tracerHitMode: "any-actor" } },
  position: { x: 1, y: 2, z: 3 }, direction: { x: 0, y: 0, z: 1 }, travelled: 2 };
projectileEvent(combat, "tracer.move", projectile);
const event = combat.events.records[0], position = event.values.position;
projectile.position.x = 99;
assert.equal(position.x, 1); plain(event);
combat.events.clear(); projectileEvent(combat, "tracer.move", projectile);
assert.equal(combat.events.records[0], event); assert.equal(event.values.position, position); assert.equal(position.x, 99);
combat.events.clear();
// A tracer reaches the whole party, but the plate cue belongs to the shooter.
// Exercise the same pooled end slot on the next wall and the enemy's fire.
{
  const { viewActor } = await import("../../dist/js/rules/simulation/coop-frames.js");
  const plate = { id: "plate", alive: true, health: 32 }, player = { eventActor: "player:2" };
  const hit = { point: { x: 10, y: 1, z: 6 }, target: plate, ricochet: true };
  const shot = { ...projectile.shot, sourceId: player.eventActor, shooter: player };
  const tracer = { ...projectile, shot };
  const effects = [], cues = [];
  const probe = { player, events: new ViewEvents(), eventActor: "combat:2",
    ai: { actorsById: new Map([[plate.id, plate]]) }, feedback: { compactHit: true },
    damage: { armorRules: { bounce: "impact" }, presentation: { ricochet(at, target) {
      near(at, hit.point); assert.equal(target, plate); cues.push(probe.player.eventActor);
    } } },
    tracers: { eventFlights: [], endProjectileVisual(p, h) { effects.push(h.ricochet); } } };
  function volley() {
    probe.player = player;
    projectileEvent(probe, "tracer.end", tracer, hit, true);
    const event = probe.events.records[0];
    plain(event);
    for (const index of [0, 1, 2, 3]) {
      probe.player = { eventActor: index ? "player:" + index : "player" };
      const actor = viewActor(event, index);
      assert.equal(actor, "combat");
      applyCombatEvent(probe, { ...structuredClone(event), actor });
    }
    probe.events.clear();
  }
  volley();
  hit.ricochet = false; volley();
  hit.ricochet = true; shot.marker = false; volley(); // sentry
  shot.marker = true; shot.shooter = plate; volley();
  shot.shooter = player; plate.health = 0; volley();
  plate.health = 32; plate.alive = false; volley();
  plate.alive = true; probe.feedback.compactHit = false; volley();
  assert.deepEqual(cues, ["player:2"]);
  assert.equal(effects.length, 28);
}
// The light shell's own burst supplies sparks. The streak must still stop
// at the contact, even across a worker snapshot and reuse of the end event.
{
  const shell = SHOULDER_ENEMIES.units.cannoneer.rangeAttack.blast;
  const wall = { wall: { record: {} } }, shield = { target: combat.player, shielded: true };
  const point = { x: 7, y: 1, z: -8 };
  const tracer = { ...projectile, shot: { ...projectile.shot, rules: {} } };
  const probe = { ...combat, tracers: { eventFlights: [], endProjectileVisual(p, hit, impact) {
    near(hit.point, point);
    this.impact = impact;
    this.shielded = hit.shielded;
  } } };
  for (const [blast, surface, expected] of [
    [shell, wall, false], [undefined, wall, true], [shell, wall, false],
    [shell, shield, true], [shell, { target: combat.player }, true], [{ radius: 5 }, wall, true],
  ]) {
    tracer.shot.rules.blast = blast;
    projectileEvent(probe, "tracer.end", tracer, { ...surface, point }, true);
    applyCombatEvent(probe, structuredClone(probe.events.records[0]));
    assert.equal(probe.tracers.impact, expected);
    assert.equal(probe.tracers.shielded, surface === shield);
    probe.events.clear();
  }
}
const runtime = new HeldWeapon(combat, weapon, createWeaponInstance("pistol", 20), { onShot() {} });
runtime.update(1 / 60);
const update = combat.events.records.at(-1); plain(update);
assert.equal(update.type, "weapon.update");
assert.equal(update.values.age, runtime.shotAge);
assert.deepEqual([...update.values.position], [...runtime.held.position]);
assert.ok(update.values.position instanceof Float64Array, "numbers three reads travel typed");
// Updating the mechanics after IK must not move that weapon a second time.
combat.events.clear();
combat.frameInput = { thirdPerson: true };
runtime.shotAge = .033;
runtime.publishHold(1);
runtime.update(1 / 60, runtime);
assert.equal(combat.events.records.length, 1);
assert.equal(combat.events.records[0].values.age, .033);
assert.equal(runtime.shotAge, .033 + 1 / 60);
assert.equal(runtime.held.brace, 1);
combat.events.clear();
for (const state of ["rolling", "vehicle"]) {
  combat.player[state] = true;
  assert.equal(runtime.sight, null);
  combat.player[state] = false;
}
combat.offhand = {};
assert.equal(runtime.sight, null);
combat.offhand = null;
combat.frameInput.thirdPerson = false;
runtime.publishHold(1);
assert.equal(runtime.held.brace, 0);
combat.events.clear();
console.log("combat events: 300 camera/math parity samples, ordered plain snapshots, hot slot/nested reuse and rule weapon stepping passed");

// Support snapshots omit actor/cast/fleet cycles and retain view-owned warp
// anchors and shell identity across pooled records.
const { SupportCalls } = await import("../../dist/js/rules/combat/support-calls.js");
const { CALLS } = await import("../../dist/js/content/calls.js");
const supportCombat = { events: new ViewEvents(), player: { dead: false, inventoryOpen: false },
  grenades: { live: [], held: null } };
let displayed;
const supportView = { update(dt, state) {
  displayed = state;
  for (const f of state.fleets) if (!f.dir) { f.at = { x: 7, y: 0, z: 9 }; f.dir = { x: 0, z: 1 }; f.from = f.age; }
} };
const support = new SupportCalls(supportCombat, { callHeld: false, callKeys: [] }, supportView);
const fleet = { kind: "sionFleet", call: CALLS.sionFleet, target: { x: 10, z: 20 }, age: 0 };
const cast = { kind: "sionFleet", call: CALLS.sionFleet, at: { x: 10, y: 0, z: 20 }, age: 0, fired: false,
  shells: [], fleet };
fleet.cast = cast;
support.fleets.push(fleet); support.casts.push(cast);
let fleetCopy;
for (let i = 0; i < 3; i++) {
  support.update(0.01);
  plain(supportCombat.events.records);
  for (const record of supportCombat.events.records) applyCombatEvent(supportCombat, record);
  if (i) assert.equal(displayed.fleets[0], fleetCopy);
  fleetCopy = displayed.fleets[0];
  assert.deepEqual(fleetCopy.at, { x: 7, y: 0, z: 9 });
  assert.equal(fleet.at, undefined);
  supportCombat.events.clear();
}
console.log("support snapshots: cyclic rule graph excluded, retained warp anchors and stable view identities passed");
