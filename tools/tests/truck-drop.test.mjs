import assert from "node:assert/strict";
import test from "node:test";
import { Group, Scene, Vector3 } from "three";
import { applyWeaponEvent } from "../../dist/js/view/combat/weapon-events.js";
import { rigVehicle, animateVehicles } from "../../dist/js/view/world/vehicle-rig.js";
import { CALLS } from "../../dist/js/content/calls.js";
import { VEHICLES } from "../../dist/js/content/world/vehicles.js";
import { SHOULDER_GAME } from "../../dist/js/content/games/shoulder.js";
import { CASTS } from "../../dist/js/rules/combat/call-casts.js";
import { planeAt } from "../../dist/js/rules/combat/flyover-cast.js";
import { actorAimHeight } from "../../dist/js/rules/combat/aim-rig.js";
import { lowestElevation as lowestPitch, sentryRounds } from "../../dist/js/rules/combat/support-sentries.js";
import { takeCallVehicle } from "../../dist/js/rules/combat/support-cover.js";
import { tickVehicle } from "../../dist/js/rules/game/vehicle-drive.js";
import { FIELD_FACTIONS } from "../../dist/js/content/maps/mapgen/factions/index.js";
import { aimAt, dt, raid } from "./lib/field-raid.mjs";
import { unitRow } from "./lib/tps-unit.mjs";
import { contacts, shoot, still } from "./lib/tps-shot.mjs";

const call = CALLS.truckDrop, turret = VEHICLES.porter2Turret.sentry;
const { trooper } = FIELD_FACTIONS.machine.roles;

async function armed(t, z, count = 1) {
  const sim = await raid(t, { id: "shoulder-random", weapon: "carbine", players: Array.from({ length: count }, () => ({})) });
  const { supportCalls: calls } = sim.combat;
  const truck = sim.ai.world.vehicles.find(v => v.deployCall === "truckDrop");
  assert.ok(calls.cast("truckDrop", { x: 0, z }));
  for (let i = 0; i < 720 && (!truck.sentryOwner || calls.casts.length); i++) sim.step(dt);
  assert.equal(truck.sentryOwner, sim.player);
  return { sim, truck };
}
function tankAt(sim, x, z, dx = 0) {
  return sim.ai.spawn({ role: "guard", profile: unitRow("carrier"), group: "post",
    area: { shape: "round", x, z, radius: 8 }, points: [[x, z], [x + dx, z + (dx ? 0 : 5)]] });
}

test("a single rear ricochet turns the turret, then the gun sees, aims and fires", async t => {
  const sim = await raid(t, { id: "shoulder-random", weapon: "carbine" });
  const tank = tankAt(sim, 0, 32), health = tank.health, initial = tank.viewYaw;
  const hit = await shoot(sim, new Vector3(0, 1, 0), new Vector3(0, 1, 32));
  assert.ok(hit.target === tank && hit.damage === 0 && tank.health === health);
  assert.equal(tank.state, "combat");
  assert.ok(!tank.canSee && !tank.combatPlayer && !tank.aimTell);
  let seen = false, glow = 0, fired = false;
  for (let i = 0; i < 13 * 60 && !fired; i++) {
    const frame = sim.step(dt);
    if (i === 60) assert.ok(Math.abs(tank.viewYaw - initial) > .25 && !tank.canSee);
    seen ||= tank.canSee;
    if (tank.aimTell) { assert.ok(seen); glow++; }
    fired = frame.events.some(e => e.type === "tracer.begin");
  }
  assert.ok(fired && glow > 110, "a live shell after its two-second windup");
});

test("a gunner draws tank shells with the caller driving, on foot or hidden", async t => {
  for (const state of ["occupied", "beside", "behind", "away"]) {
    const { sim, truck } = await armed(t, 15, 2);
    const gunner = sim.playerStates[1];
    if (state === "away") sim.player.place(50, .045, -48);
    else {
      sim.runtime.enterVehicle(truck);
      for (let i = 0; i < 60; i++) sim.step(dt);
      if (state !== "occupied") {
        sim.runtime.leaveVehicle();
        for (let i = 0; i < 60; i++) sim.step(dt);
      }
    }
    assert.equal(Boolean(sim.player.vehicle), state === "occupied");
    const tank = tankAt(sim, truck.x + (state === "behind" ? -18 : 18), truck.z + 1, 5);
    gunner.runtime.stepIn(truck, 2);
    aimAt(gunner.input, tank.position.x, tank.position.y + 1.2, tank.position.z);
    gunner.input.buttons.add(0);
    let bounces = 0, struck = null, incoming = null;
    const hp = gunner.combat.vitals.health;
    for (const { combat: { shotResolution: resolver } } of sim.playerStates) {
      const { contact } = resolver;
      resolver.contact = function (shot, hit) {
        const result = contact.call(this, shot, hit);
        if (shot.shooter === gunner.player && shot.ignore === truck.collider && hit.target === tank && hit.ricochet) bounces++;
        if (shot.shooter === tank) struck = hit.wall?.record ?? hit.target?.damageBody ?? hit.target;
        return result;
      };
    }
    for (let i = 0; i < 15 * 60 && !struck; i++) {
      sim.step(dt);
      if (bounces && !incoming) incoming = tank.combatTarget;
    }
    assert.ok(bounces && incoming && Math.abs(incoming.x - truck.x) < 3, state);
    assert.ok(struck === truck.collider && tank.focusPlayer?.damageBody === truck.collider, state);
    assert.equal(truck.collider.hp, truck.spec.hp - 90, "one shell, one blast to the truck");
    assert.equal(gunner.combat.vitals.health, hp, "no duplicate hit on the gunner");
  }
});

test("a gunner outside firing range approaches the occupied truck and opens fire", async t => {
  const { sim, truck } = await armed(t, -15);
  sim.runtime.enterVehicle(truck);
  for (let i = 0; i < 60; i++) sim.step(dt);
  assert.equal(sim.player.vehicle, truck);
  const enemy = sim.ai.spawn({ role: "scav", profile: unitRow("trooper"), points: [[truck.x, truck.z - 39]] });
  enemy.face(0);
  enemy.noticeThreat({ x: truck.x, y: 1, z: truck.z }, "reported", false);
  let fired = false;
  for (let i = 0; i < 240 && !fired; i++) fired = sim.step(dt).events.some(e => e.type === "tracer.begin");
  assert.ok(fired && truck.z - enemy.position.z <= 35);
});
test("the gunner can hit the caller on foot but not a passenger of the same truck", async t => {
  const { sim, truck } = await armed(t, -15, 2);
  const gunner = sim.playerStates[1], guard = still(sim, { role: "guard", profile: unitRow("overseer") }, truck.x, truck.z + 18);
  guard.face(Math.PI);
  gunner.runtime.stepIn(truck, 2);
  aimAt(gunner.input, sim.player.position.x, sim.player.position.y + .95, sim.player.position.z);
  gunner.input.buttons.add(0);
  const hp = sim.combat.vitals.health, hits = contacts(gunner, gunner.player);
  for (let i = 0; i < 50 && hits.length < 2; i++) sim.step(dt);
  assert.ok(hits.some(hit => hit.target === sim.player) && hits.every(hit => !hit.target || hit.target === sim.player));
  assert.ok(sim.combat.vitals.health < hp);
  sim.runtime.stepIn(truck, 1);
  hits.length = 0;
  aimAt(gunner.input, guard.position.x, guard.position.y + actorAimHeight(guard), guard.position.z);
  for (let i = 0; i < 25; i++) sim.step(dt);
  assert.ok(hits.length && hits.every(hit => hit.target === guard));
  assert.equal(guard.health, 1500, "its armour still bounces every round");
  hits.end();
});

test("the four-seat truck takes only its gunner's aim and trigger, with no automatic fire or release burst", async t => {
  const { sim, truck } = await armed(t, 15, 4), [driver, window, bed, gunner] = sim.playerStates;
  const guard = still(sim, { role: "guard", profile: unitRow("trooper") }, truck.x, truck.z + 15);
  const rounds = () => sim.step(dt).events.filter(e => e.type === "weapon.sentryShot");
  const original = truck.aimYaw;
  for (let i = 0; i < 60; i++) assert.equal(rounds().length, 0);
  assert.equal(truck.aimYaw, original);
  driver.runtime.stepIn(truck, 0);
  window.runtime.stepIn(truck, 1);
  bed.runtime.stepIn(truck, 3);
  aimAt(driver.input, guard.position.x, 1, guard.position.z);
  driver.input.buttons.add(0);
  for (let i = 0; i < 12; i++) assert.equal(rounds().length, 0);
  gunner.runtime.stepIn(truck, 2);
  const { input } = gunner;
  aimAt(input, truck.x + 15, 3, truck.z);
  assert.equal(rounds().length, 0);
  assert.ok(truck.aimYaw > 1.4 && truck.aimElevation > 0);
  input.buttons.add(0);
  const ticks = [];
  for (let i = 0; i < 28; i++) {
    if (i === 1) aimAt(input, truck.x - 15, 1.2, truck.z);
    for (const e of rounds()) { assert.equal(e.actor, "combat:3"); ticks.push(i); }
    if (i === 1) assert.ok(truck.aimYaw < -1.4 && truck.aimElevation < 0, "tracks during cooldown");
  }
  assert.deepEqual(ticks, [0, 6, 12, 18, 24]);
  input.buttons.clear();
  for (let i = 0; i < 24; i++) assert.equal(rounds().length, 0);
  input.clicks.push({ button: 0 });
  const tap = rounds();
  assert.equal(tap.length, 1, "a tap between steps still fires");
  // A mirror has its own vehicle records, not the host's combat objects.
  const vehicles = sim.query.vehicles.map(() => ({})), mirroredTruck = vehicles[sim.query.vehicles.indexOf(truck)];
  let links = 0;
  const sentry = { feed() { links++; }, eject: {} };
  const vehicleViews = new Map([[mirroredTruck, { userData: { rig: { sentry } } }]]);
  applyWeaponEvent({ ai: { world: { vehicles, vehicleViews } },
    weaponView: { ejectFrom(point) { assert.equal(point, sentry.eject); } } }, tap[0]);
  assert.equal(links, 1);
  for (let i = 0; i < 8; i++) assert.equal(rounds().length, 0);
  input.buttons.add(0);
  input.uiBlocked = true;
  assert.equal(rounds().length, 0);
  input.uiBlocked = false;
  gunner.runtime.stepOut(truck);
  for (let i = 0; i < 12; i++) assert.equal(rounds().length, 0);
  assert.ok(guard.alive);
});

test("without a reticle pick the gun tracks the camera and a dead gunner cannot fire", async t => {
  const { sim, truck } = await armed(t, 15), input = sim.commands[0];
  sim.runtime.stepIn(truck, 2);
  input.active = true;
  input.camera = { yaw: -Math.PI / 2, elevation: -.25 };
  sim.step(dt);
  assert.ok(Math.abs(truck.aimYaw - Math.PI / 2) < .02 && Math.abs(truck.aimElevation - .25 * 180 / Math.PI) < 1);
  input.buttons.add(0);
  sim.combat.dead = true;
  sim.combat.supportCalls.sentries.update(dt);
  assert.equal(truck.nextShot, 0);
});

test("the gunner's offset reticle converges on the first body, not the ground behind it", async t => {
  const { sim, truck } = await armed(t, 15), input = sim.commands[0], { combat } = sim;
  sim.runtime.stepIn(truck, 2);
  const enemy = still(sim, { role: "guard", profile: unitRow("trooper") }, truck.x + 7, truck.z);
  for (let i = 0; i < 30 && !combat.seesEnemy(enemy); i++) sim.step(dt);
  const eye = new Vector3(truck.x - 2, truck.y + turret.at[1] + .28, truck.z + .55);
  const direction = new Vector3().copy(enemy.position).add(new Vector3(0, 1.25, 0)).sub(eye).normalize();
  const far = eye.clone().addScaledVector(direction, 50);
  aimAt(input, far.x, far.y, far.z);
  input.aimBeam = { perspective: true, origin: eye, direction, dx: new Vector3(), dy: new Vector3() };
  combat.frameInput.thirdPerson = true;
  combat.supportCalls.sentries.update(dt);
  assert.ok(combat.aim.aimedActor === enemy);
  assert.ok(Math.abs(truck.aimYaw - Math.atan2(7, -turret.at[2])) < .02, "the line meets the soldier 7 m from the bed");
});

test("on a banked hill the round leaves the rendered muzzle and the mount moves with the bed", async t => {
  const { sim, truck } = await armed(t, 15);
  const model = new Group(), scene = new Scene(), bed = new Group();
  bed.name = truck.spec.body;
  model.add(bed); scene.add(model);
  model.userData.vehicleState = truck;
  rigVehicle(model, truck.spec);
  const gun = model.userData.rig.sentry;
  const { shotResolution: resolver, supportCalls: calls } = sim.combat;
  const guard = still(sim, { role: "guard", profile: unitRow("overseer") }, truck.x + 17, truck.z + 6);
  sim.runtime.stepIn(truck, 2);
  aimAt(sim.commands[0], guard.position.x, guard.position.y + actorAimHeight(guard), guard.position.z);
  sim.commands[0].buttons.add(0);
  let shots = 0, settled = 0;
  resolver.resolvePellet = (shot, direction) => {
    animateVehicles(dt);
    const muzzle = gun.muzzle.getWorldPosition(new Vector3()), pivot = gun.aimPivot.getWorldPosition(new Vector3());
    assert.ok(muzzle.distanceTo(shot.origin) < 1e-5 && pivot.distanceTo(shot.chest) < 1e-5);
    const barrel = muzzle.sub(pivot).normalize();
    assert.ok(barrel.angleTo(new Vector3().copy(direction)) <= turret.scatter * Math.PI / 360 + 1e-8);
    const target = new Vector3().copy(guard.position);
    target.y += actorAimHeight(guard);
    if (++settled > 4) assert.ok(barrel.dot(target.sub(pivot).normalize()) > .999);
    shots++;
  };
  truck.engineOn = false;
  truck.impact = truck.starting = 0;
  model.position.set(truck.x, truck.y, truck.z);
  for (const side of [1, -1]) {
    Object.assign(truck, { pitch: side * .15, yaw: -.16, roll: side * .11 });
    model.rotation.set(truck.pitch, truck.yaw, truck.roll, "YXZ");
    settled = 0;
    const before = shots;
    for (let i = 0; i < 140; i++) calls.sentries.update(dt);
    assert.ok(shots > before + 4);
  }
  // The barrel and the simulation must agree during each source of shake,
  // even when the view and the gun advance at different rates.
  truck.engineOn = true;
  for (const [starting, impact] of [[1, 0], [0, 0], [0, 1]]) {
    Object.assign(truck, { starting, impact });
    const before = shots, pitch = bed.rotation.x;
    for (let i = 0; i < 12; i++) {
      tickVehicle(truck, dt);
      calls.sentries.update(dt);
    }
    assert.ok(shots > before);
    assert.notEqual(bed.rotation.x, pitch);
  }
  assert.ok(Math.abs(bed.rotation.x) + Math.abs(bed.rotation.z) > 0);
  assert.ok(gun.getWorldPosition(new Vector3()).distanceTo(bed.localToWorld(new Vector3(turret.at[0], turret.floor, turret.at[2]))) < 1e-6);
  const before = shots;
  gun.feed();
  animateVehicles(dt);
  assert.ok(gun.elevationPivot.position.z < -.035);
  assert.ok(gun.elevationPivot.rotation.x < -truck.aimElevation * Math.PI / 180);
  animateVehicles(turret.interval);
  assert.equal(gun.elevationPivot.position.length(), 0);
  assert.ok(Math.abs(gun.elevationPivot.rotation.x + truck.aimElevation * Math.PI / 180) < 1e-8);
  truck.roll = Math.PI;
  for (let i = 0; i < 40; i++) calls.sentries.update(dt);
  assert.equal(shots, before, "a capsized truck cannot keep firing underground");
  for (const broken of [true, false]) {
    truck.broken = broken;
    animateVehicles(dt);
    assert.equal(gun.visible, !broken, "the same mount returns with the replacement truck");
  }
  scene.remove(model);
  animateVehicles(dt);
});

// Does the line from the turret's pivot at local yaw a and pitch p pass
// through a clear box of its own body (model frame), to 12 m out?
function meetsBody(a, p) {
  const [px, py, pz] = turret.at;
  for (let t = 0; t <= 12; t += 0.01) {
    const x = px + Math.sin(a) * t, z = pz + Math.cos(a) * t, y = py + Math.tan(p) * t;
    for (const box of turret.clear)
      if (x >= box.x[0] && x <= box.x[1] && z >= box.z[0] && z <= box.z[1] && y < box.top) return { x, y, z };
  }
  return null;
}

test("Armed truck: the third-person game's call, the heavy attacker's, a gun against light armour", () => {
  assert.ok(SHOULDER_GAME.kit.calls.includes("truckDrop") && SHOULDER_GAME.rules.supportCalls.includes("truckDrop"));
  assert.equal(call.plane.model, "eagleAttacker");
  assert.equal(call.run.vehicle, "porter2Turret");
  // Tier 2: light armour penetration (60% on light, off medium and up).
  assert.equal(sentryRounds(turret, { id: "shoulder-random" }).tier, 2);
  // The pivot stands over the cab roof, and over every box of its body.
  for (const box of turret.clear) assert.ok(turret.at[1] > box.top + turret.margin);
  assert.equal(VEHICLES.porter2Turret.seats[2].role, "gunner");
});

test("Armed truck: its lowest line at every heading keeps over its own body", () => {
  for (let degree = -180; degree < 180; degree += 0.5) {
    const a = degree * Math.PI / 180, low = lowestPitch(turret, a);
    // Rounds stray at most half the scatter cone off the barrel.
    const worst = low - turret.scatter / 2 * Math.PI / 180;
    assert.equal(meetsBody(a, worst), null, `${degree} degrees`);
  }
  // Ahead it cannot aim down much (the cab); to the side far more.
  assert.ok(lowestPitch(turret, 0) > -0.25 && lowestPitch(turret, Math.PI / 2) < -0.8);
});

test("Armed truck: the plane stops over the beacon, lets the truck fall onto it and leaves", () => {
  const c = { call, at: { x: 0, y: 0, z: 0 }, dir: { x: 0, z: 1 } }, p = { x: 0, y: 0, z: 0 };
  assert.ok(Math.abs(planeAt(c, call.plane.over, p).z) < 1e-9);
  assert.ok(Math.abs(planeAt(c, call.plane.over + call.plane.hover.seconds, p).z) < 1e-9);
  assert.ok(planeAt(c, 0, p).z < -100, "far off at the start");
  assert.ok(planeAt(c, CASTS.flyover.length(call), p).z >= call.plane.away - 1e-6, "gone at the end");
  const land = CASTS.flyover.firstHit(call);
  assert.ok(Math.abs(land - (call.plane.over + call.run.hold + Math.sqrt(2 * 5.5 / 9.81))) < 1e-9);
});

test("Armed truck: thrown, dropped on the beacon; its gun hits an enemy ahead and never its own truck", async t => {
  // A rock-sized block 30 m off (the map's own ground is flat and empty).
  const rock = { x: 30, z: 30, w: 4, d: 4, minY: 0, maxY: 3, kind: "wall" };
  const sim = await raid(t, { weapon: "pistol", id: "shoulder-random", colliders: [rock] });
  const support = sim.combat.supportCalls, grenades = sim.combat.grenades, input = sim.commands[0];
  const truck = sim.world?.vehicles?.find(v => v.deployCall === "truckDrop") ?? sim.combat.ai.world.vehicles.find(v => v.deployCall === "truckDrop");
  assert.ok(truck?.stowed && truck.collider.disabled, "held at load, stowed");
  // No room at a beacon by something solid (a wall, a building, a rock): out unspent.
  assert.equal(support.cast("truckDrop", { x: rock.x + 3, z: rock.z }), false, "no landing on the rock");
  assert.match(sim.playerStates[0].runtime.message, /무장 트럭.*빈 곳/);
  assert.ok(truck.stowed && !support.cooldowns.has("truckDrop"), "the truck stays, the call unspent");
  grenades.hold("truckDrop", "call");
  aimAt(input, 0, 0, 14);
  input.buttons.add(2); input.clicks.push({ button: 0 });
  sim.step(dt); input.buttons.clear();
  let cast = null, carried = false, under = null, twice = true;
  for (let i = 0; i < 1200; i++) {
    sim.step(dt);
    cast ??= support.casts.find(c => c.kind === "truckDrop");
    // An enemy where it lands; another call for it while it is on its way.
    if (cast && !under) {
      under = sim.ai.spawn({ role: "guard", profile: trooper, points: [[cast.at.x, cast.at.z], [cast.at.x, cast.at.z + 1]] });
      sim.ai.freeze(under, true);
    }
    if (truck.carried) twice &&= takeCallVehicle(sim.combat, "truckDrop", cast.at) !== null;
    carried ||= truck.carried && truck.y > 3;
    if (cast && !support.casts.includes(cast)) break;
  }
  assert.ok(cast && carried, "carried in under the plane");
  assert.equal(twice, false, "not taken again on its way");
  assert.match(sim.playerStates[0].runtime.message, /무장 트럭.*수송 중/);
  assert.ok(!under.alive, "what it landed on was crushed (its blast)");
  assert.ok(!truck.stowed && !truck.carried && !truck.collider.disabled, "on the ground, solid");
  const beacon = cast.at;
  // On its wheels in physics: it settles on its springs a few cm.
  assert.ok(Math.hypot(truck.x - beacon.x, truck.z - beacon.z) < 0.05 && Math.abs(truck.y - beacon.y) < 0.05, "on the beacon");
  assert.equal(truck.collider.hp, VEHICLES.porter2Turret.hp, "its landing did not hurt it");
  assert.ok(support.cooldowns.get("truckDrop") > 0);
  // An enemy 15 m ahead of its nose (it faces along the throw, +z).
  const fired = [], resolver = sim.combat.shotResolution, resolve = resolver.resolvePellet.bind(resolver);
  resolver.resolvePellet = (shot, direction, pellet) => {
    if (shot.ignore === truck.collider) fired.push([{ ...shot.origin }, { ...direction }]);
    return resolve(shot, direction, pellet);
  };
  const ahead = sim.ai.spawn({ role: "guard", profile: trooper, points: [[truck.x, truck.z + 2.6 + 15], [truck.x, truck.z + 20]] });
  sim.ai.freeze(ahead, true);
  const start = ahead.vitals.health;
  sim.runtime.stepIn(truck, 2);
  aimAt(input, ahead.position.x, ahead.position.y + actorAimHeight(ahead), ahead.position.z);
  input.buttons.add(0);
  const feedback = [];
  for (let i = 0; i < 180; i++)
    for (const e of sim.step(dt).events) if (e.type === "damage.confirm" || e.type === "damage.enemy") feedback.push([e.type, e.values.b?.marker]);
  assert.ok(fired.length >= 3, `it fired (${fired.length})`);
  assert.ok(feedback.some(([type, marker]) => type === "damage.enemy" && marker), "the gunner gets hit feedback");
  assert.ok(!ahead.alive || ahead.vitals.health < start, "the enemy ahead was hit");
  assert.equal(truck.collider.hp, VEHICLES.porter2Turret.hp, "never its own truck");
  // Every round's line, in the truck's frame, keeps over its body.
  const c = Math.cos(truck.yaw), s = Math.sin(truck.yaw);
  for (const [o, d] of fired) {
    const lx = c * (o.x - truck.x) - s * (o.z - truck.z), lz = s * (o.x - truck.x) + c * (o.z - truck.z);
    const ly = o.y - truck.y, dx = c * d.x - s * d.z, dz = s * d.x + c * d.z;
    for (let k = 0; k <= 1200; k++) {
      const u = k * 0.01, x = lx + dx * u, y = ly + d.y * u, z = lz + dz * u;
      for (const box of turret.clear)
        assert.ok(!(x >= box.x[0] && x <= box.x[1] && z >= box.z[0] && z <= box.z[1] && y < box.top), "a round met the truck");
    }
  }
  // An enemy lower than the line over the cab: the barrel stops at the limit.
  const close = sim.ai.spawn({ role: "guard", profile: trooper, points: [[truck.x, truck.z + 2.6 + 3], [truck.x, truck.z + 4]] });
  sim.ai.freeze(close, true);
  input.buttons.clear();
  aimAt(input, close.position.x, close.position.y, close.position.z);
  sim.step(dt);
  assert.ok(Math.abs(truck.aimElevation * Math.PI / 180 - lowestPitch(turret, truck.aimYaw)) < 1e-6);
});

test("Armed truck: lands on a slope a vehicle can sit on, square to it; not on a steeper one, water's edge or a rock", async () => {
  const { vehicleWorld } = await import("./lib/vehicle-world.mjs");
  const { vehicleSeat } = await import("../../dist/js/rules/combat/support-cover.js");
  const spec = VEHICLES.porter2Turret;
  const seat = async (deg, colliders = []) => {
    const t = Math.tan(deg * Math.PI / 180);
    const { query, dispose } = await vehicleWorld({ cars: [], height: (x, z) => z * t, colliders });
    const up = vehicleSeat(query, spec, { x: 0, z: 0 });
    dispose();
    return up;
  };
  const up = await seat(20);
  assert.ok(up && Math.abs(Math.acos(up.y) * 180 / Math.PI - 20) < 0.5 && up.z < 0, "a 20° hill: square to it");
  assert.equal(await seat(35), null, "too steep");
  assert.equal(await seat(10, [{ x: 1.5, z: 0, w: 1.5, d: 1.5, minY: -1, height: 3, kind: "rock" }]), null, "a rock in its body");
});

test("a dropped chassis compresses and rebounds on its own wheels, then returns to its driving setup", async t => {
  const { WorkerViewState } = await import("../../dist/js/rules/simulation/worker-state.js");
  for (const kind of ["truckDrop", "grandeurDrop"]) for (const slope of [0, .3]) {
    const height = (x, z) => slope * (.6 * x + .8 * z);
    const sim = await raid(t, { id: "shoulder-random", height });
    const vehicles = sim.ai.world.vehicles, car = vehicles.find(v => v.deployCall === kind);
    const body = car.body, lifts = car.lifts, damp = body.constraint.GetWheel(0).GetSettings().mSuspensionSpring;
    const driving = damp.mDamping, worker = new WorkerViewState(sim, 0, true);
    const scene = new Scene(), group = new Group(), bed = new Group();
    scene.add(group); group.add(bed);
    bed.name = car.spec.body;
    group.userData.vehicleState = car;
    for (const w of car.spec.wheels) {
      const hub = new Group();
      hub.name = w.node; hub.position.set(...w.at);
      hub.matrixAutoUpdate = false;
      group.add(hub);
    }
    rigVehicle(group, car.spec);
    const { wheels, sentry } = group.userData.rig;
    const contact = group.userData.rig.contact = new Group();
    contact.position.y = .02;
    contact.matrixAutoUpdate = false;
    group.add(contact);
    const step = () => {
      sim.step(dt);
      group.position.set(car.x, car.y, car.z);
      group.rotation.set(car.pitch, car.yaw, car.roll, "YXZ");
      animateVehicles(dt);
    };
    try {
      const calls = sim.combat.supportCalls;
      assert.ok(calls.cast(kind, { x: 0, z: 15 }));
      let pitch, roll;
      for (let i = 0; car.carried && i < 400; i++) {
        pitch = car.pitch; roll = car.roll;
        step();
        assert.equal(wheels[0].node.rotation.x, 0, "no tyre spin under the aircraft");
      }
      assert.ok(!car.carried && car.impact > 0);
      const level = [], up = car.collider.up;
      for (let i = 0; i <= 75; i++) {
        if (i) step();
        if (i < 3) assert.ok(Math.abs(car.pitch - pitch) + Math.abs(car.roll - roll) < .005, "no tilt cut");
        level.push(car.y - height(car.x, car.z));
        assert.ok(Math.abs(car.collider.minY - car.y) < 1e-6);
        const shadow = contact.getWorldPosition(new Vector3());
        assert.ok(Math.abs((shadow.y - height(shadow.x, shadow.z)) * up.y - .02) < .015);
        for (const w of wheels) {
          const hub = w.node.getWorldPosition(new Vector3());
          const gap = (hub.y - height(hub.x, hub.z)) * up.y - w.spec.radius;
          assert.ok(Math.abs(gap) < .015, `${kind} frame ${i} tyre gap ${gap}`);
        }
        if (sentry) {
          const spec = car.spec.sentry;
          const socket = bed.localToWorld(new Vector3(spec.at[0], spec.floor, spec.at[2]));
          assert.ok(sentry.getWorldPosition(new Vector3()).distanceTo(socket) < 1e-6);
        }
        if (i === 6) {
          assert.ok(damp.mDamping < driving && lifts[0] > .05);
          const copy = worker.fill().world.vehicles[vehicles.indexOf(car)];
          assert.deepEqual(copy.lifts, lifts);
          assert.notEqual(copy.lifts, lifts);
        }
      }
      const low = Math.min(...level), rest = level.at(-1), high = Math.max(...level.slice(12, 26));
      assert.ok(level[0] - low > .1 && level[0] - low < .2);
      assert.ok(high - rest > .015 && Math.min(...level.slice(26, 36)) < rest);
      assert.ok(level.slice(45).every(h => Math.abs(h - rest) < .003));
      assert.equal(damp.mDamping, driving);
      assert.equal(car.collider.hp, car.spec.hp);
      assert.ok(Math.abs(car.x) + Math.abs(car.z - 15) < .1);
      assert.equal(takeCallVehicle(sim.combat, kind, { x: 0, z: 30 }), car);
      assert.equal(car.body, body);
      assert.equal(car.impact, 0);
      assert.equal(car.lifts, lifts);
      assert.deepEqual(lifts, body.unloaded);
    } finally { scene.clear(); animateVehicles(dt); }
  }
});
