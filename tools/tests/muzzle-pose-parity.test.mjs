import { poseBody } from "../../dist/js/rules/simulation/hit-pose.js";
// W2 parity: the held gun's muzzle computed from numbers (root, pose numbers,
// the gun as last held; rules/simulation/weapon-pose.js) against the muzzle
// node's getWorldPosition, for every gun on every body in use, the poses W1
// samples, turned and knocked down, at rest, kicked, reloading and aiming,
// akimbo and each R41 field kit on its own body mount.
import assert from "node:assert/strict";
import * as THREE from "three";
const { createCourier } = await import("../../dist/js/view/actors/courier.js");
const { createWeaponModel, prepareWeaponSight } = await import("../../dist/js/view/actors/weapon-models.js");
const { HeldWeapon } = await import("../../dist/js/rules/combat/held-weapon.js");
const { combatActionMethods, shotPose } = await import("../../dist/js/rules/combat/combat-actions.js");
const { ViewEvents } = await import("../../dist/js/rules/simulation/view-events.js");
const { bindRuntime } = await import("../../dist/js/view/combat/view-events.js");
const { applyWeaponEvent } = await import("../../dist/js/view/combat/weapon-events.js");
// Exercise the live rule runtime and its ordered model consumer together.
class WeaponRuntime extends HeldWeapon {
  constructor(instance, model, options = {}) {
    const combat = { events: new ViewEvents(), player: { bodyProfile: options.profile ?? PLAYER_BODY } };
    super(combat, null, instance, options);
    bindRuntime(this, model);
  }
  update(dt) {
    this.posed = Boolean(this.model.posed);
    super.update(dt);
    for (const event of this.combat.events.records) applyWeaponEvent(this.combat, event);
    this.combat.events.clear();
  }
}
const { createWeaponInstance } = await import("../../dist/js/rules/simulation/weapon-rules.js");
const { WEAPONS } = await import("../../dist/js/content/weapons.js");
const { weaponMuzzle } = await import("../../dist/js/content/actors/weapon-builder-rules.js");
const { muzzlePoint } = await import("../../dist/js/rules/simulation/weapon-pose.js");
const { PLAYER_BODY, ENEMY_BODIES } = await import("../../dist/js/content/actors/simulation-body.js");
const { enemyWeaponKind } = await import("../../dist/js/rules/ai/archetypes.js");
const { enemyMuzzle } = await import("../../dist/js/rules/combat/ballistics.js");
const { SHOULDER, unitRow } = await import("./lib/tps-unit.mjs");
const { FALLEN_POSE } = await import("../../dist/js/rules/simulation/enemy-death.js");

const TOLERANCE = 1e-5;
const KINDS = Object.keys(WEAPONS);
const bare = () => ({ setPose() {}, setEquipment() {}, dispose() {} });
const root = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, out = [0, 0, 0], node = new THREE.Vector3();
let worst = 0, compared = 0;
function check(model, gun, runtime, label) {
  // The node path as the rules read it before W2 (WeaponRuntime.fire).
  gun.root.updateWorldMatrix(true, true);
  gun.muzzle.getWorldPosition(node);
  const tip = runtime.look ? enemyMuzzle({ id: SHOULDER }, gun.kind, runtime.look) : weaponMuzzle(gun.kind);
  muzzlePoint(out, model.hitPose.root(root), model.hitPose.pose, runtime.held, tip);
  for (let i = 0; i < 3; i++) {
    const error = Math.abs(out[i] - node.getComponent(i));
    worst = Math.max(worst, error);
    assert.ok(error < TOLERANCE, `${label} axis ${i}: ${out[i]} vs ${node.getComponent(i)}`);
  }
  compared++;
}

// W1's pose samples (hit-pose-parity.test.mjs).
const POSES = [["idle", 0, {}], ["ready", 1.1, {}], ["crouch", 0, {}], ["roll", 0.4, { walking: true }],
  ["ready", 0.3, { duck: 0.5 }], ["ready", 0, { duck: 1.4 }]];
for (const phase of [0, 0.7, 1.6, 2.9, 4.4])
  for (const stride of [0.18, 0.22, 0.25, 0.3]) {
    POSES.push(["walk", phase, { stride }]);
    POSES.push(["ready", phase, { walking: true, stride }]);
  }
for (const flinch of [0.2, 0.5, 0.9]) {
  POSES.push(["idle", 0, { flinch }]);
  POSES.push(["crouch", 0, { flinch, duck: 0.3 }]);
  POSES.push(["walk", 2.2, { flinch, stride: 0.3 }]);
}
const ROOTS = [[0, 0, 0, 0, 0], [2, 0.2, -1, 0.8, 0], [-5, 1.3, 7, -2.3, 0], [1, 0, 1, Math.PI, 0],
  // Knocked down (enemy-view lie) and the player's fall (player-death-view).
  [3, FALLEN_POSE.floorOffset * 0.3, 2, 0.6, FALLEN_POSE.roll * 0.3], [3, FALLEN_POSE.floorOffset, 2, -1.2, FALLEN_POSE.roll],
  [0, 0, 0, 2.1, 1.48]];
const place = (model, [x, y, z, yaw, roll]) => { Object.assign(model.transform.position, { x, y, z }); Object.assign(model.transform.rotation, { x: 0, y: yaw, z: roll });
  model.root.position.set(x, y, z); model.root.rotation.set(0, yaw, roll); };
// The gun's own state, set as a frame leaves it before WeaponRuntime.update.
const STATES = {
  rest: () => {},
  kicked: (r) => { r.kick = 0.7; r.shake = { x: 0.6, y: -0.8 }; r.shotAge = 0.031; },
  reloading: (r) => { r.reloading = true; r.reloadDuration = 2; r.reloadRemaining = 1.3; },
  aiming: (r) => { r.aimShare = 0.6; r.kick = 0.2; r.shake = { x: -1, y: 0 }; r.shotAge = 0.2; },
};
function arm(model, kind) {
  const gun = createWeaponModel(kind);
  model.setWeapon(gun);
  return { gun, runtime: new WeaponRuntime(createWeaponInstance(kind, 40), gun, { actorMode: "npc" }) };
}
function sample(model, gun, runtime, rootAt, [pose, phase, motion], state, label) {
  place(model, rootAt);
  poseBody(model.rig.pose, pose, phase, motion);
  model.setPose(pose, phase, motion);
  STATES[state](runtime);
  runtime.update(0);
  check(model, gun, runtime, label);
}

const bodies = {
  courier: () => createCourier(),
  uros: () => createCourier({ bodyProfile: PLAYER_BODY, appearanceFactory: bare }),
};
for (const [name, make] of Object.entries(bodies)) for (const kind of KINDS) {
  const model = make(), { gun, runtime } = arm(model, kind);
  for (const rootAt of ROOTS) for (const pose of POSES) for (const state of Object.keys(STATES))
    sample(model, gun, runtime, rootAt, pose, state, `${name} ${kind} ${state} ${pose[0]} ${JSON.stringify(pose[2])} ${rootAt}`);
  model.dispose();
}

// Akimbo (the player's two pistols): each gun from its own hold.
for (const kind of KINDS.filter(k => WEAPONS[k].family === "pistol")) {
  const model = bodies.uros(), main = arm(model, kind), second = createWeaponModel(kind);
  model.setOffhand(second);
  const off = { gun: second, runtime: new WeaponRuntime(createWeaponInstance(kind, 40), second, { actorMode: "npc" }) };
  // WeaponEquipmentView.captureHome after the offhand moves the main gun.
  main.runtime.home.copy(main.gun.root.position);
  for (const rootAt of ROOTS) for (const pose of POSES.slice(0, 12)) for (const { gun, runtime } of [main, off])
    sample(model, gun, runtime, rootAt, pose, "kicked", `akimbo ${kind} ${gun === second ? "left" : "right"} ${rootAt}`);
  model.dispose();
}

// R41 gun variants share gameplay kinds but each has its own socket.
const tips = {
  kiteOriginal: [0,.071,.581], kiteNova: [0,.067,.581], helios: [0,.104,.5835],
  shortLauncher: [0,-.087,.473], shieldLauncher: [0,-.087,.473],
};
const kits = { trooper: "kiteOriginal", signaller: "helios", cannoneer: "shortLauncher",
  overseer: "kiteNova", shieldbearer: "shieldLauncher" };
for (const [unit, weaponLook] of Object.entries(kits)) {
  const row = unitRow(unit), profile = ENEMY_BODIES[row.appearance];
  assert.equal(row.weaponLook, weaponLook);
  const kind = enemyWeaponKind(row, { role: unit === "trooper" ? "scav" : "guard" });
  const model = createCourier({ bodyProfile: profile, appearanceFactory: bare });
  const gun = createWeaponModel(kind, [], false, { weaponLook });
  model.setWeapon(gun);
  const runtime = new WeaponRuntime(createWeaponInstance(kind, 40), gun, { actorMode: "npc", profile });
  runtime.look = weaponLook;
  const ring = gun.modelSlot.localToWorld(new THREE.Vector3(...tips[weaponLook]));
  assert.ok(ring.distanceTo(gun.muzzle.getWorldPosition(node)) < TOLERANCE, weaponLook + " bore");
  for (const rootAt of ROOTS) for (const pose of POSES) for (const state of Object.keys(STATES))
    sample(model, gun, runtime, rootAt, pose, state, [unit, weaponLook, pose[0], state, rootAt].join(" "));
  model.dispose();
}
console.log(`muzzle-pose parity ok: ${compared} muzzle reads, ${KINDS.length} guns, max error ${worst.toExponential(2)}`);

// W4b player: attachment data agrees with the built node. Once a hand clip
// takes the visual away, the firing point remains the numeric torso hold.
const { MOD_RULES } = await import("../../dist/js/rules/combat/weapon-mods.js");
for (const kind of KINDS) {
  const parts = Object.keys(MOD_RULES).map(kind => ({ kind }));
  const model = createCourier({ bodyProfile: PLAYER_BODY, appearanceFactory: bare });
  const gun = createWeaponModel(kind, parts), instance = createWeaponInstance(kind, 40);
  instance.parts = parts;
  model.setWeapon(gun);
  const runtime = new WeaponRuntime(instance, gun);
  place(model, ROOTS[2]);
  poseBody(model.rig.pose, "walk", 1.1, { stride: 0.28 });
  model.setPose("walk", 1.1, { stride: 0.28 });
  STATES.kicked(runtime);
  runtime.update(0);
  const point = runtime.playerMuzzle([], { hitPose: model.hitPose }, PLAYER_BODY.weaponMount, null);
  gun.muzzle.getWorldPosition(node);
  assert.ok(Math.hypot(...point.map((v, i) => v - node.getComponent(i))) < TOLERANCE, kind);
  gun.root.position.set(8, -4, 2);
  gun.root.rotation.set(1, 2, 3);
  assert.deepEqual(runtime.playerMuzzle([], { hitPose: model.hitPose }, PLAYER_BODY.weaponMount, null), point);
  model.dispose();
}
console.log("player muzzle: all guns, compatible attachments, independent of visual hand placement passed");

// A trigger can arrive on the frame a reload ends, while the visual is
// still dipping and the actor is turning. The shot owns the whole sample.
for (const kind of KINDS) {
  const model = bodies.uros(), { gun, runtime } = arm(model, kind);
  const combat = runtime.combat;
  combat.player.hitPose = model.hitPose;
  combat.frameInput = { thirdPerson: true };
  combat.input = { aimBeam: { direction: { x: 0, y: .52, z: 1 } } };
  place(model, ROOTS[1]);
  poseBody(model.rig.pose, "ready", 0, {});
  model.setPose("ready", 0, {});
  STATES.reloading(runtime);
  for (const ads of [0, 1]) {
    combat.aim = { ads };
    runtime.aimShare = ads;
    const point = runtime.playerMuzzle([], combat.player, PLAYER_BODY.weaponMount, null);
    const held = runtime.firingHeld;
    assert.ok(held.sighted && held.pitch < -.3, kind);
    assert.equal(combatActionMethods.gunPose.call({ active: { runtime }, aim: combat.aim }).sighted, held.sighted, kind);
    assert.equal(held.brace, gun.sight ? ads : 0, kind);
    model.root.rotation.y = -2;
    model.snapFiringHold(gun, held);
    gun.muzzle.getWorldPosition(node);
    assert.ok(Math.hypot(...point.map((v, i) => v - node.getComponent(i))) < TOLERANCE, kind);
  }
  model.dispose();
}

// The cannon stays across the belt when switching between a rifle and pistol.
{
  const { WeaponEquipmentView } = await import("../../dist/js/view/combat/weapon-equipment-view.js");
  const model = bodies.uros(), equipment = {}, weapons = new Map();
  for (const [id, kind] of [["primary", "carbine"], ["sidearm", "tt33"], ["support", "cannaCannon"]]) {
    const instance = equipment[id] = { id, kind };
    weapons.set(id, { instance, model: createWeaponModel(kind) });
  }
  const gear = new WeaponEquipmentView({ player: { model }, session: { equipment }, weapons, view: { render: {} } });
  const gun = weapons.get("support").model;
  prepareWeaponSight(gun);
  assert.equal(gun.sight, null);
  assert.equal(gun.sightMount, null);
  let fixed;
  for (const active of ["primary", "sidearm", null]) {
    model.setWeapon(weapons.get(active)?.model ?? null);
    gear.updateStowed(active);
    model.setPose("idle");
    const tip = gun.muzzle.getWorldPosition(new THREE.Vector3());
    const axis = gun.root.getWorldDirection(new THREE.Vector3());
    assert.ok(Math.abs(axis.x) > .999 && Math.abs(Math.abs(tip.x) - WEAPONS[gun.kind].visual.length / 2) < .001, "horizontal and centred");
    assert.ok(tip.y > .4 && tip.y < .65 && tip.z < -.3, "behind the hips");
    fixed ??= tip;
    assert.ok(tip.distanceTo(fixed) < TOLERANCE, "changing slots keeps the same sling");
  }
  const window = { rider: { seat: { role: "window" } } };
  for (const role of ["driver", "gunner", "bed", "window"]) {
    model.setPose("ready", 0, { rider: { seat: { role } } });
    model.refreshAttachments();
    assert.equal(gun.root.visible, false, role + " hides the stowed barrel");
    assert.ok(weapons.get("primary").model.root.visible);
  }
  model.setWeapon(gun, .6);
  gear.updateStowed("support");
  model.setPose("ready", 0, window);
  assert.ok(gun.root.visible && !gun.posed && gun.root.parent === model.rig.torso, "draw directly at the window");
  model.setWeapon(null);
  gear.updateStowed(null);
  assert.equal(gun.root.visible, false, "put away inside the car");
  model.setPose("ready", 0, window);
  model.setPose("idle");
  assert.ok(gun.root.visible && gun.muzzle.getWorldPosition(node).distanceTo(fixed) < TOLERANCE, "back at the belt on exit");
  // The left arm stays clear of the torso until the gun leaves its sling.
  const { holdPose } = await import("../../dist/js/view/actors/weapon-hold-poses.js");
  const rifle = weapons.get("primary").model;
  model.setWeapon(rifle, .6);
  gear.updateStowed("primary");
  model.setPose("ready");
  assert.ok(rifle.posed);
  assert.equal(holdPose(rifle, {}, false).support, 0);
  const runtime = new WeaponRuntime(createWeaponInstance(rifle.kind, 40), rifle);
  runtime.playerMuzzle([], { hitPose: model.hitPose }, PLAYER_BODY.weaponMount, null);
  model.snapFiringHold(rifle, runtime.firingHeld);
  assert.equal(holdPose(rifle, {}, false).support, 1, "interrupting the draw restores both hands");
  model.dispose();
}

// A gun with hold poses (view/actors/weapon-hold-poses.js) fired from its
// stand pose: the shot snaps the drawn gun to the aim pose on that frame, so
// its drawn muzzle (the model's barrel end, moved by the pose) is the rules'.
{
  const { holdPose } = await import("../../dist/js/view/actors/weapon-hold-poses.js");
  const { simClock } = await import("../../dist/js/engine/core/sim-clock.js");
  // Every gun with a stand pose fires from the rules' muzzle; at least one of them stands well away from the aim.
  let tested = null;
  for (const kind of Object.keys(WEAPONS).filter((k) => WEAPONS[k].visual.poses?.stand && WEAPONS[k].visual.model)) {
    const model = bodies.uros(), { gun, runtime } = arm(model, kind), glb = WEAPONS[kind].visual.model;
    const barrel = new THREE.Vector3(...glb.muzzle.map((v, i) => (v - glb.at[i]) / glb.scale));
    place(model, ROOTS[1]);
    poseBody(model.rig.pose, "idle", 0, {});
    model.setPose("idle", 0, {});
    runtime.update(0);
    const drawn = () => { gun.root.updateWorldMatrix(true, true); return barrel.clone().applyMatrix4(gun.modelSlot.matrixWorld); };
    for (let i = 0; i < 30; i++) { simClock.time += 0.05; holdPose(gun, {}, false); }
    const standing = drawn();
    STATES.kicked(runtime);
    runtime.update(0);
    holdPose(gun, { gunPose: shotPose(runtime.shotAge) }, false);
    muzzlePoint(out, model.hitPose.root(root), model.hitPose.pose, runtime.held, weaponMuzzle(kind));
    const fired = drawn();
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(out[i] - fired.getComponent(i)) < TOLERANCE, `${kind} fired from stand, axis ${i}: ${out[i]} vs ${fired.getComponent(i)}`);
    if (!tested && standing.distanceTo(new THREE.Vector3(...out)) > 0.3) tested = kind;
    model.dispose();
  }
  assert.ok(tested, "a gun whose stand pose holds it well away from the aim");
  const kind = tested;
  console.log(`hold poses: ${kind} fired from its stand pose draws its muzzle at the rules' muzzle`);
}
