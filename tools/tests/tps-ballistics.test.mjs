// node --import ./tools/tests/register-assets.mjs --test tools/tests/tps-ballistics.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { Group, Vector3 } from "three";
import { MACHINE_GREY, MACHINE_SKINS } from "../../dist/js/content/actors/grey-machine.js";
import { greyAppearance } from "../../dist/js/view/actors/grey-appearance.js";
import { animateTracks } from "../../dist/js/view/world/vehicle-gait.js";
import { ACTOR_ROW } from "../../dist/js/rules/simulation/actor-snapshot.js";
import { CoopSnapshot } from "../../dist/js/rules/simulation/coop-snapshot.js";
import { Vec3 } from "../../dist/js/engine/lib/math/vec3.js";
import { groundSurfaceHeight } from "../../dist/js/engine/world/landscape-rules.js";
import { loadPhysics, PhysicsWorld } from "../../dist/js/engine/physics.js";
import { SHOT_POLICIES } from "../../dist/js/rules/combat/shot-resolution.js";
import { close, raid, dt, types } from "./lib/field-raid.mjs";
import { launch, still, shoot } from "./lib/tps-shot.mjs";
import { duel, SHOULDER, shotTimes } from "./lib/tps-unit.mjs";

test("Jolt covers the four corners and both triangles of every visible cell, including rectangular and odd grids", async () => {
  await loadPhysics();
  for (const [width, depth] of [[12, 12], [11, 9], [8, 13], [7, 4]]) {
    const height = (x, z) => .12*x - .083*z + 1.25*Math.sin(2*x + z)*Math.cos(2*z + x);
    const map = { width, depth, height };
    const physics = new PhysicsWorld({ map, records: [], moving: [] }, { queries: { bullet: () => true } });
    const vertex = i => height(i % (width + 1) - width/2, Math.floor(i / (width + 1)) - depth/2);
    try {
      for (let row = 0; row <= depth * 4; row++) for (let col = 0; col <= width * 4; col++) {
        const x = col/4 - width/2, z = row/4 - depth/2;
        const hit = physics.ray("bullet:static", { x, y: 5, z }, { x, y: -5, z });
        assert.equal(hit?.record.kind, "terrain", "missing surface at " + [width, depth, x, z]);
        const visible = groundSurfaceHeight(x, z, width, depth, width, depth, vertex);
        close(5 - 10*hit.t, visible, .0002);
      }
    } finally { physics.dispose(); }
  }
});

const ridge = (x, z) => Math.max(0, 1.25 * (1 - Math.abs(z - 6)));
const guard = { role: "guard", profile: { health: 100 } };
test("a one metre-high bullet cannot clear a 1.25 m crest in either direction, even with eyes above it", async t => {
  const sim = await raid(t, { id: SHOULDER, height: ridge });
  const foe = still(sim, guard, 0, 12);
  const ours = { x: 0, y: 1, z: .5 }, theirs = { x: 0, y: 1, z: 11.5 };
  for (const [a, b, who, expected] of [[ours, theirs, {}, 5.8], [theirs, ours, { policy: SHOT_POLICIES.npc, shooter: foe }, 6.2]]) {
    const hit = await shoot(sim, a, b, who);
    assert.ok(hit && !hit.target);
    close(hit.point.z, expected, .0002);
    close(hit.point.y, 1);
    assert.equal(hit.lift, 0);
  }
  const high = await shoot(sim, { ...ours, y: 1.3 }, { ...theirs, y: 1.3 });
  assert.equal(high.target, foe);
});

test("a slow bullet stays on its launch line over uneven ground for its whole flight", async t => {
  const sim = await raid(t, { id: SHOULDER, height: (x, z) => .3*Math.sin(z*.8) });
  const origin = new Vec3(.2, .8, .5), aim = new Vec3(9, 2, 46), direction = aim.clone().sub(origin).normalize();
  launch(sim, origin, aim, 27);
  const flight = sim.combat.shotResolution.flight;
  const total = Math.ceil(flight.active[0].shot.reach / (27 * dt));
  let count = 0;
  for (; flight.active.length && count <= total; count++) {
    const shot = flight.active[0];
    close(shot.position.distanceTo(origin.clone().addScaledVector(direction, shot.travelled)), 0, 1e-8);
    sim.step(dt);
  }
  assert.equal(count, total);
});

test("a visible friendly holds each NPC trigger until the muzzle lane is clear", async t => {
  for (const id of ["trooper", "shieldbearer", "carrier"]) {
    const { sim, enemy } = await duel(t, id, 0, -12);
    const ally = still(sim, guard, 0, -6);
    const gate = id === "carrier" ? 2.35 : 1.35;
    const early = shotTimes(sim, gate);
    assert.deepEqual(early, [], id);
    assert.ok(enemy.waitingForAlly, id);
    assert.equal(ally.health, 100);
    ally.place(5, ally.position.y, -6);
    const resumed = shotTimes(sim, .4);
    assert.ok(resumed.length > 0 && resumed[0] <= dt, id + " releases its prepared shot");
    assert.equal(ally.health, 100);
  }
});

test("a friend entering mid-burst stops the next shot, including a locked burst", async t => {
  const { sim, enemy } = await duel(t, "trooper", 0, -12, { profile: { rangeAttack: { spread: 0 } } });
  const ally = still(sim, guard, 4, -6);
  // Let the first round reach the player before the ally enters.
  assert.equal(shotTimes(sim, 1.05).length, 1);
  ally.place(0, ally.position.y, -6);
  assert.deepEqual(shotTimes(sim, .4), []);
  assert.equal(enemy.rangeAttack.rounds, 1);
  assert.equal(ally.health, 100);
  ally.place(-4, ally.position.y, -6);
  assert.equal(shotTimes(sim, .7).length, 4);
});

test("a friend entering after launch still takes the slow impact round", async t => {
  const { sim, enemy } = await duel(t, "shieldbearer", 0, -16);
  const ally = still(sim, { role: "scav", profile: { health: 500 } }, 4, -8);
  const { flight } = sim.combat.shotResolution;
  assert.equal(shotTimes(sim, 1).length, 1);
  const shot = flight.active.find(r => r.shot.shooter === enemy);
  assert.ok(shot);
  const at = new Vec3().copy(shot.position).addScaledVector(shot.direction, (-8 - shot.position.z) / shot.direction.z);
  ally.place(at.x, ally.position.y, at.z);
  shotTimes(sim, .6);
  assert.ok(ally.health < 500);
  assert.equal(sim.combat.vitals.health, sim.combat.vitals.maxHealth);
});

test("a blocked launcher sidesteps, and dispersed rounds wait for their own clear lane", async t => {
  for (const id of ["shieldbearer", "trooper"]) {
    const { sim, enemy } = await duel(t, id, 0, -12);
    const ally = still(sim, { role: "guard", profile: { health: 1000 } }, 0, -6);
    const times = shotTimes(sim, 5);
    assert.ok(times.length && times[0] > 1.6, id);
    assert.ok(Math.abs(enemy.position.x) > .1, id);
    assert.equal(ally.health, 1000);
  }
});

test("a raised shield launcher keeps tracking across the approach threshold but still shoves up close", async t => {
  for (const base of [8.03, 4.53]) {
    const { sim, enemy } = await duel(t, "shieldbearer", 0, -base);
    const shots = shotTimes(sim, 1.25, (_, time) => sim.player.place(0, sim.player.position.y, .2*Math.sin(5.4*time)));
    assert.equal(shots.length, 1, base + " m");
    close(shots[0], 1-dt);
    assert.ok(enemy.rangeAttack.spec.lockAim);
  }
  const { sim, enemy } = await duel(t, "shieldbearer", 0, -1.15);
  let shoved = false;
  const shots = shotTimes(sim, 1, () => { shoved ||= enemy.meleeWinding; });
  assert.ok(shoved);
  assert.equal(shots.length, 0);
});

test("the visible R41 socket, barrel axis and network pitch agree on a level road, slope and bank", async t => {
  for (const [slope, bank, yaw, bump = 0] of [[0,0,0], [-.25,0,0], [.18,-.12,.46], [.12,.07,Math.PI/2], [.06,-.1,.5,.22]]) {
    const height = (x,z) => bank*x + slope*z + bump*Math.max(0, 1 - Math.max(Math.abs(x), Math.abs(z+15)));
    const vertex = i => height(i%301 - 150, Math.floor(i/301) - 150);
    const surface = (x,z) => groundSurfaceHeight(x,z,300,300,300,300,vertex);
    const { sim, enemy } = await duel(t, "carrier", 0, -16, { height });
    enemy.face(yaw);
    const body = enemy.bodyProfile;
    const model = greyAppearance("r41", MACHINE_GREY.carrier, body, MACHINE_SKINS.carrier);
    const root = new Group();
    new Group().add(root);
    const rig = model.appearanceFactory({ root });
    try {
      const { flight } = sim.combat.shotResolution, launch = flight.launch;
      let captured = false;
      flight.launch = function(shot, direction, pellet) {
        const gun = enemy.rangeAttack.gun;
        root.position.copy(enemy.position);
        root.rotation.y = enemy.yaw;
        animateTracks(dt, surface);
        rig.setPose("idle", 0, { gunYaw: enemy.viewYaw-enemy.yaw, gunPitch: gun.mount.pitch });
        const tip = rig.fixedMuzzles[0];
        const muzzle = tip.getWorldPosition(new Vector3()), axis = tip.getWorldDirection(new Vector3());
        close(muzzle.distanceTo(shot.muzzle), 0, 1e-6);
        close(muzzle.distanceTo(shot.origin), 0, 1e-6);
        close(axis.distanceTo(direction), 0, 1e-6);
        close(new Vector3().subVectors(shot.muzzle, shot.chest).normalize().distanceTo(axis), 0, 1e-6);
        assert.equal(shot.lift, 0);
        const snapshot = enemy.snapshot.data.subarray(enemy.snapshotRow, enemy.snapshotRow + ACTOR_ROW.length);
        const sent = new CoopSnapshot(), got = new CoopSnapshot(), decoded = new Float64Array(ACTOR_ROW.length);
        const size = sent.encode(snapshot, 1, 3, 1, true);
        assert.ok(got.decode(sent.bytes, size, decoded, 3));
        close(decoded[ACTOR_ROW.gunPitch], gun.mount.pitch, .00051);
        captured = true;
        return launch.call(this,shot,direction,pellet);
      };
      for (let i = 0; i < 240 && !captured; i++) sim.step(dt);
      assert.ok(captured, "a clear, attainable angle must fire: " + [slope, bank, yaw]);
    } finally { rig.dispose(); }
  }
});

test("a tank unable to depress the barrel repositions and cannot fire through its own deck", async t => {
  // A 45% grade leaves the upper body visible over the lip but puts
  // the tracks on the flat. A steeper lip hides the target completely.
  const ledge = (x,z) => Math.min(3.5, Math.max(0, -.45*z));
  const shelf = await duel(t, "carrier", 0, -12, { height: ledge });
  assert.deepEqual(shotTimes(shelf.sim, 4), []);
  assert.ok(shelf.enemy.position.z < -13, "backs away to gain distance on a flat shelf");
  const height = (x,z) => Math.min(3.5, Math.max(0, -.35*z));
  const stuck = await duel(t, "carrier", 0, -12, { height, profile: { combatSpeed: 0, chase: 0, patrol: 0 } });
  assert.deepEqual(shotTimes(stuck.sim, 5), [], "no forced shot while the angle is impossible");
  const { sim, enemy } = await duel(t, "carrier", 0, -12, { height });
  let firingZ, pitch;
  const shots = shotTimes(sim, 4, frame => {
    if (!types(frame, "tracer.begin").length) return;
    firingZ = enemy.position.z;
    pitch = enemy.rangeAttack.gun.mount.pitch;
    assert.ok(!enemy.rangeAttack.gun.mount.blocked);
  });
  assert.ok(shots.length === 1 && shots[0] > 3 && firingZ > -11, "a ramp lets the hull tip into the shot");
  assert.ok(pitch <= 9*Math.PI/180 + 1e-6);
});

test("a crest above the bore and below the crew's sight blocks a shot until the hull clears it", async t => {
  const height = (x,z) => Math.max(0, 1.46*(1-Math.abs(z+8)/1.5));
  const { sim, enemy } = await duel(t, "carrier", 0, -16, { height });
  let obstruction = false;
  for (let i = 0; i < 150; i++) {
    const frame = sim.step(dt);
    obstruction ||= enemy.rangeAttack.gun.mount.obstructed;
    assert.equal(types(frame,"tracer.begin").length, 0);
  }
  assert.ok(obstruction);
  assert.ok(enemy.position.z > -15, "advances to the ridge");
});
