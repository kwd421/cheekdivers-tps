import assert from "node:assert/strict";
import { test } from "node:test";
import { Group, Vector3 } from "three";
import { MACHINE_GREY, MACHINE_SKINS } from "../../dist/js/content/actors/grey-machine.js";
import { greyAppearance } from "../../dist/js/view/actors/grey-appearance.js";
import { animateTracks } from "../../dist/js/view/world/vehicle-gait.js";
import { turretPoint } from "../../dist/js/rules/simulation/weapon-pose.js";
import { VEHICLES } from "../../dist/js/content/world/vehicles.js";
import { rectContact } from "../../dist/js/engine/lib/geometry/rotated-rect.js";
import { Vec3 } from "../../dist/js/engine/lib/math/vec3.js";
import { intersectActor } from "../../dist/js/engine/body-shapes.js";
import { loadPhysics } from "../../dist/js/engine/physics.js";
import { BodySeparation } from "../../dist/js/rules/ai/body-separation.js";
import { createSimulation } from "../../dist/js/rules/simulation/create-simulation.js";
import { WorldQuery } from "../../dist/js/view/game/world-query.js";
import { MovementPrediction } from "../../dist/js/view/net/coop-prediction.js";
import { aimAt, at, close, dt, types } from "./lib/field-raid.mjs";
import { duel, unitRow } from "./lib/tps-unit.mjs";

const { w, d, offset } = unitRow("carrier").chassis;
const nose = d / 2 + offset, rear = d / 2 - offset, side = w / 2 + .46;

test("a tracked hull separates walkers and other hulls without changing the armour or blocking shots", async t => {
  const { sim, enemy } = await duel(t, "carrier", 0, 0, { profile: { inert: true } });
  const p = sim.player.position, y = enemy.position.y;
  for (const yaw of [0, .72, -Math.PI / 2]) {
    enemy.face(yaw);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (const [x, z, stopX, stopZ] of [[0, 2, 0, nose + .46], [0, -2, 0, -rear - .46], [1, 0, side, 0],
      [-1, 0, -side, 0], [side + .01, 0, side + .01, 0], [0, 0, side, 0]]) {
      sim.player.place(c*x+s*z, y, c*z-s*x);
      sim.step(dt);
      close(p.x, c*stopX+s*stopZ); close(p.z, c*stopZ-s*stopX);
      close(enemy.position.x, 0); close(enemy.position.z, 0);
    }
  }
  sim.player.place(10, y, 10); enemy.face(0);
  sim.step(dt);
  const direction = new Vec3(1, 0, 0), origin = new Vec3(-4, y+.85, 0);
  assert.equal(sim.ai.sight.traceSolid(origin, new Vec3(4, y+.85, 0)), null);
  assert.ok(intersectActor(enemy, origin, direction, { whole: true, maxDistance: 8 }));
  origin.z = nose + .01;
  assert.equal(intersectActor(enemy, origin, direction, { whole: true, maxDistance: 8 }), null);
  const second = at(sim, { role: "guard", profile: { ...unitRow("carrier"), inert: true } }, 0, 3.3);
  second.face(0); sim.step(dt);
  close(second.position.z - enemy.position.z, d);
  const hull = second.chassis;
  second.arrival = { y, elapsed: 0, height: 4, descent: dt * 2 };
  sim.step(dt); assert.ok(hull.disabled);
  sim.step(dt); assert.ok(!hull.disabled);
  second.alive = false;
  sim.step(dt); assert.ok(hull.disabled && !sim.query.dynamic.includes(hull));
  sim.ai.despawn(second);
  const live = enemy.chassis;
  sim.ai.despawn(enemy); sim.step(dt);
  assert.ok(!sim.query.dynamic.includes(live));
  assert.ok(!sim.physics.physics.moving.some(m => m.r === live || m.r === hull));
});

test("the enlarged R41 keeps its tracks, rotating armour and firing socket together", async t => {
  const { enemy } = await duel(t, "carrier", 0, 0, { profile: { inert: true } });
  enemy.face(0);
  const root = new Group(), body = enemy.bodyProfile, skin = MACHINE_SKINS.carrier;
  new Group().add(root);
  root.position.copy(enemy.position);
  const model = greyAppearance(enemy.profile.appearance, MACHINE_GREY.carrier, body, skin).appearanceFactory({ root });
  t.after(() => model.dispose());
  animateTracks(dt, () => 0);
  close(w, 1.548 * 1.08); close(d, 3.814 * 1.08);
  const rims = root.getObjectByName("Road wheels").instanceMatrix.array;
  close(rims[12], -skin.tracks.offset * 1.08);
  close(rims[14], skin.tracks.wheels[0] * 1.08);
  const down = new Vec3(0, -1, 0);
  const drop = (x, z) => intersectActor(enemy, new Vec3(x, 3, z), down, { whole: true, flight: true });
  for (const z of [nose, -rear]) {
    assert.ok(drop(0, z * .995) && drop(.7, z * .95));
    assert.equal(drop(0, z * 1.005), null);
  }
  for (const gunYaw of [0, Math.PI / 2, Math.PI]) {
    enemy.setPose("idle", 0, { gunYaw });
    model.setPose("idle", 0, { gunYaw });
    const muzzle = model.fixedMuzzles[0].getWorldPosition(new Vector3());
    const [x, y, z] = turretPoint([], body.fixedWeapons[0].muzzle, body.turret, gunYaw);
    close(muzzle.x, x); close(muzzle.y, enemy.position.y + y); close(muzzle.z, z);
    const roof = drop(.95 * Math.sin(gunYaw), body.turret[1] + .95 * Math.cos(gunYaw));
    assert.ok(roof.part === "turret" && 3 - roof.distance > 1.5);
    const rearHit = (u,h) => {
      const start = turretPoint([], [u * 1.08,h * 1.08,-3.6], body.turret, gunYaw);
      return intersectActor(enemy, new Vec3(...start), new Vec3(Math.sin(gunYaw),0,Math.cos(gunYaw)),
        { whole: true, flight: true })?.part;
    };
    for (const h of [1.23,1.36,1.49]) assert.equal(rearHit(-.17,h),"exhaust");
    assert.equal(rearHit(.37,1.38),"turret","the number beside the grille is still armour");
    const deck = drop(0, 1);
    assert.ok(!deck.part && 3 - deck.distance > .98 && 3 - deck.distance < 1.10);
  }
  assert.equal(unitRow("carrier", "fixture").appearance, "carrier");
});

test("a guest walking into a tank stays outside its visible hull between host updates", async t => {
  const { sim, enemy } = await duel(t, "carrier", 0, 0, { profile: { inert: true } });
  enemy.face(0); sim.player.place(0, enemy.position.y, -rear - .46); sim.step(dt);
  const input = sim.commands[0], p = sim.player.snapshotRow, latest = sim.snapshot.data;
  const draw = latest.slice(), prediction = new MovementPrediction();
  input.active = true; input.keys.add("KeyS"); input.movement = { yaw: 0 };
  for (let i = 0; i < 45; i++) {
    if (i % 3 === 0) prediction.reconcile(sim, latest, Math.max(0, i - 6));
    prediction.display(draw, p, dt, sim);
    close(draw[p + 2], -rear - .46);
    prediction.advance(sim, input, i + 1, dt);
  }
});

test("both cars stop at a tracked hull and pass through the clear lane beside it", async () => {
  await loadPhysics();
  for (const spec of [VEHICLES.grandeur, VEHICLES.porter2Turret]) for (const x of [0, 1.8]) {
    const root = new Group(), car = new Group();
    car.userData.vehicle = spec; car.position.set(x, 0, -25); root.add(car);
    const map = { id: "shoulder-random", root, height: () => 0, width: 112, depth: 112,
      spawn: { x: 3, z: -24 }, patrols: [], exits: [], loot: [], supportCalls: [] };
    const world = new WorldQuery(map), v = world.vehicles[0], sim = createSimulation({ map, world });
    try {
      await sim.ready;
      const tank = at(sim, { role: "guard", profile: { ...unitRow("carrier"), inert: true } }, 0, 0);
      tank.face(Math.PI);
      if (!x) {
        // No Jolt step while parked. Walk the tank up to the sleeping car.
        for (let i = 0; i < 330; i++) {
          tank.place(0, tank.position.y, tank.position.z - 4 * dt);
          sim.step(dt);
        }
        close(tank.position.z - v.z, nose + spec.d / 2, .01);
        tank.place(0, tank.position.y, 0); sim.step(dt);
      }
      sim.runtime.stepIn(v);
      const input = sim.commands[0]; input.active = true; input.keys.add("KeyW");
      for (let i = 0; i < 270 && v.z < 10; i++) {
        sim.step(dt);
        assert.ok((rectContact(v.collider, tank.chassis)?.depth ?? 0) < .05);
      }
      if (x) assert.ok(v.z >= 10 && v.collider.hp === spec.hp);
      else {
        close(v.z, -nose - spec.d / 2, .05);
        assert.ok(Math.abs(v.speed) < .1 && v.collider.hp < spec.hp);
      }
      close(tank.position.x, 0); close(tank.position.z, 0);
    } finally { sim.dispose(); }
  }
});

test("TPS launchers close for a swing inside their minimum firing range", async t => {
  for (const role of ["shieldbearer", "signaller", "cannoneer"]) {
    const { sim, enemy } = await duel(t, role, 0, -1.4);
    let hit = false;
    for (let i = 0; i < 45 && !hit; i++) {
      const frame = sim.step(dt);
      assert.ok(enemy.position.z >= -1.4, role);
      assert.equal(types(frame, "tracer.begin").length, 0);
      hit = types(frame, "damage.player").length === 1;
    }
    assert.ok(hit, role);
  }
});

test("scaled shield carriers keep their actual spacing against a player and each other", async t => {
  const {sim,enemy}=await duel(t,"shieldbearer",0,1,{profile:{inert:true}});
  const r=enemy.bodyProfile.radius;
  assert.equal(r,.43*1.5);
  for(let i=0;i<10;i++) sim.step(dt);
  const distance=enemy.position.z-sim.player.position.z;
  assert.ok(distance>=r+.46 && distance<r+.47,"rest no more than one cm outside contact");
  const pair=[1,2].map(i=>({
    bodyProfile:enemy.bodyProfile, alive:true, position:{x:3.7,y:0,z:i*1.02},
    movementWorld:enemy.movementWorld,
    place(x,y,z){ Object.assign(this.position,{x,y,z}); },
  }));
  const separation=new BodySeparation();
  for(let i=0;i<12;i++) separation.run(pair,dt);
  close(pair[1].position.z-pair[0].position.z,2*r);
});

test("a running shield carrier does not spend the same step walking into a guard and being pushed back", async t => {
  const { enemy } = await duel(t, "shieldbearer", 0, 1, { profile: { inert: true } });
  const nav = enemy.navigator, r = enemy.bodyProfile.radius;
  const p = enemy.position, guard = { x: p.x, y: p.y, z: p.z + 2*r + .033 };
  const neighbors = Object.assign([guard], { mates: 1, actors: [{ bodyProfile: enemy.bodyProfile }] });
  nav.path = [{ x: p.x, z: p.z + 6 }];
  for (let i=0; i<60; i++) nav.walk(p, 4.5, neighbors, 1/60);
  close(guard.z-p.z, 2*r);
  nav.path = [{ x: p.x+3, z: p.z+4 }];
  nav.walk(p, 4.5, neighbors, 1/60);
  assert.ok(p.x > guard.x + .03 && p.z <= guard.z-2*r + 1e-5);
});

test("walking and punching into a planted fighter stops at contact but still allows sliding past", async t => {
  const { sim, enemy } = await duel(t, "trooper", 0, .96);
  const input = sim.commands[0], p = sim.player.position, q = enemy.position;
  aimAt(input, 0, 1, 5);
  sim.combat.holdMelee();
  input.buttons.add(0);
  input.keys.add("KeyS");
  const start = enemy.health;
  for (let i = 0; i < 34; i++) sim.step(dt);
  close(q.z, .96);
  close(q.z - p.z, .88);
  assert.ok(enemy.health < start);
  input.keys.add("KeyD");
  for (let i = 0; i < 50; i++) {
    sim.step(dt);
    assert.ok(Math.hypot(q.x - p.x, q.z - p.z) >= .88 - 1e-6);
  }
  assert.ok(p.x > 1 && p.z > q.z);
});

test("only the part of the contact correction blocked by a wall moves the standing body", async t => {
  const wall = { x: 0, z: -.62, w: 12, d: .2, angle: 0, minY: 0, maxY: 2, kind: "wall" };
  const { sim, enemy } = await duel(t, "trooper", 0, .71, { profile: { inert: true }, colliders: [wall] });
  sim.commands[0].active = true;
  sim.commands[0].keys.add("KeyS");
  for (let i = 0; i < 20; i++) sim.step(dt);
  assert.ok(sim.player.position.z >= -.06 && sim.player.position.z < -.05);
  close(enemy.position.z - sim.player.position.z, .88);
});

// The broadphase separation (rules/ai/body-separation.js) pushes the same
// pairs in the same order as the all-pairs loop it replaced, to the bit.
const SPACING = 0.88;
function allPairs(enemies, dt, budgets) {
  budgets.fill(Math.max(0, dt) * 1.5);
  for (let i = 0; i < enemies.length; i++) {
    const a = enemies[i];
    if (!a.alive || a.arrival || a.committedMotion) continue;
    for (let j = i + 1; j < enemies.length; j++) {
      const b = enemies[j];
      if (!b.alive || b.arrival || b.committedMotion || (a.remoteIdle && b.remoteIdle) || (!budgets[i] && !budgets[j])) continue;
      const pa = a.position, pb = b.position;
      if (Math.abs(pa.y - pb.y) > 1.2) continue;
      let dx = pb.x - pa.x, dz = pb.z - pa.z;
      const distance2 = dx * dx + dz * dz;
      if (distance2 >= SPACING * SPACING) continue;
      const distance = Math.sqrt(distance2);
      if (distance > 0.0001) { dx /= distance; dz /= distance; }
      else { dx = (i + j) % 2 ? 1 : -1; dz = 0; }
      const half = (SPACING - distance) * 0.5;
      const pushA = Math.min(half, budgets[i]), pushB = Math.min(half, budgets[j]);
      if (pushA > 0) {
        const next = a.movementWorld.resolveMove(pa, -dx * pushA, -dz * pushA, 0.42, 1.91);
        budgets[i] = Math.max(0, budgets[i] - Math.hypot(next.x - pa.x, next.z - pa.z));
        a.place(next.x, next.y, next.z);
      }
      if (pushB > 0) {
        const next = b.movementWorld.resolveMove(pb, dx * pushB, dz * pushB, 0.42, 1.91);
        budgets[j] = Math.max(0, budgets[j] - Math.hypot(next.x - pb.x, next.z - pb.z));
        b.place(next.x, next.y, next.z);
      }
    }
  }
}
function random(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// A crowd: clumps and loners, some down, some idle far off; `kick` makes the
// world throw a body further than it was pushed now and then (a step out of
// a wall), which sends the pass to all pairs.
function crowd(seed, n, kick, log) {
  const r = random(seed), world = {
    resolveMove(p, dx, dz) {
      const k = kick && r() < 0.2 ? 6 : 1;
      log.push(p.x, p.z, dx, dz);
      return { x: p.x + dx * k, y: p.y, z: p.z + dz * k };
    },
  };
  return Array.from({ length: n }, (_, i) => {
    const clump = i % 3 === 0 ? 40 : 6;
    const e = { alive: r() > 0.1, arrival: r() < 0.05, committedMotion: r() < 0.05, remoteIdle: r() < 0.3,
      position: { x: (r() - 0.5) * clump, y: r() < 0.1 ? 2 : 0, z: (r() - 0.5) * clump }, movementWorld: world,
      place(x, y, z) { this.position = { x, y, z }; } };
    if (i % 7 === 0 && i) e.position = { ...e.position, x: 0, z: 0 };
    return e;
  });
}
test("broadphase separation matches the all-pairs loop", () => {
  for (let seed = 1; seed <= 40; seed++) for (const kick of [false, true]) {
    const n = 10 + seed * 3, logA = [], logB = [];
    const a = crowd(seed, n, kick, logA), b = crowd(seed, n, kick, logB);
    const budgetsA = new Float32Array(n), budgetsB = new Float32Array(n), separation = new BodySeparation();
    for (let frame = 0; frame < 4; frame++) {
      const dt = [1 / 60, 0.05, 0, 1 / 144][frame];
      allPairs(a, dt, budgetsA);
      separation.run(b, dt, budgetsB);
      assert.deepEqual(logB, logA, `seed ${seed} kick ${kick} frame ${frame}: pushes`);
      assert.deepEqual([...budgetsB], [...budgetsA]);
      assert.deepEqual(b.map(e => e.position), a.map(e => e.position));
    }
    assert.ok(logA.length > 0);
  }
});
