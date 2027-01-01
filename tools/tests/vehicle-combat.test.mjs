import assert from 'node:assert/strict';
import test from 'node:test';
import { dt, raid, loadoutWith } from './lib/field-raid.mjs';
import { createSimulation } from '../../dist/js/rules/simulation/create-simulation.js';
import { createKitSession } from '../../dist/js/rules/simulation/kit-session.js';
import { WorldQueryRules } from '../../dist/js/rules/game/world-query-rules.js';
import { unitRow } from './lib/tps-unit.mjs';
import { contacts, still } from './lib/tps-shot.mjs';
import { readySentry } from '../../dist/js/rules/combat/support-sentries.js';
import { SHOT_POLICIES } from '../../dist/js/rules/combat/shot-resolution.js';
import { CALLS } from '../../dist/js/content/calls.js';
import { Vec3 } from '../../dist/js/engine/lib/math/vec3.js';
import { closestBodyPoint } from '../../dist/js/engine/collision.js';
import { EnemyFire } from '../../dist/js/rules/combat/enemy-fire.js';
import { CoverSystem } from '../../dist/js/rules/combat/cover.js';
import { Grenades } from '../../dist/js/rules/combat/grenades.js';
import { SightRules } from '../../dist/js/rules/game/sight-rules.js';
import { vehicleRecord, vehicleCollider, vehicleSeatPoint } from '../../dist/js/rules/game/vehicle-drive.js';
import { vehicleRuntimeMethods } from '../../dist/js/rules/game/vehicle-runtime.js';
import { initStamina } from '../../dist/js/rules/simulation/player-stamina.js';
import { meleeTargetPosition, withinMeleeReach } from '../../dist/js/rules/simulation/enemy-melee.js';
import { visionContains } from '../../dist/js/rules/game/player-vision-rules.js';
import { VEHICLES } from '../../dist/js/content/world/vehicles.js';
import { wreckEvent } from '../../dist/js/rules/simulation/combat-events.js';
import { CoopFrames } from '../../dist/js/rules/simulation/coop-frames.js';
import { CoopWire } from '../../dist/js/rules/simulation/coop-wire.js';

// A rotated body is reached from its face, not its centre; height still matters.
const body = { x: 0, z: 0, w: 2, d: 6, angle: Math.PI / 2, minY: 0, maxY: 2, hp: 100 };
const closest = closestBodyPoint(body, { x: 4, y: 4, z: 0 });
assert.ok(Math.abs(closest.x - 3) < 1e-9 && closest.y === 2 && Math.abs(closest.z) < 1e-9);
const enemy = { alive: true, profile: { tactic: 'charge' }, position: new Vec3(4, 0, 0),
  state: 'combat', canSee: true, attackIntent: { type: 'melee' }, threat: { reacting: false }, signalAnimation() {} };
assert.equal(withinMeleeReach(enemy.position, meleeTargetPosition(enemy.position, new Vec3(), body)), true);
assert.equal(withinMeleeReach(new Vec3(4, 4, 0), meleeTargetPosition(new Vec3(4, 4, 0), new Vec3(), body)), false);
const player = { position: new Vec3(), damageBody: body }, hits = [];
const world = { records: [], staticRevision: 0 };
let obstruction = null;
const combat = { player, ai: { sight: { traceSolid: () => obstruction } },
  cover: new CoverSystem(world), damage: { deal: hit => hits.push(hit) } };
const fire = Object.assign(Object.create(EnemyFire.prototype), { combat, vitals: {},
  view: { hideWarning() {}, melee() {} }, records: [{ enemy, abilities: [], melee: true, cooldown: 0, aimTime: 0 }] });
const swing = () => { fire.records[0].cooldown = 0; fire.update(0.3); };
swing();
assert.equal(body.hp, 83, 'same melee windup damages a body at its surface');
assert.equal(hits.length, 0, 'the passenger is not struck through the body');
obstruction = { record: { kind: 'wall' }, t: 0.5 };
swing();
assert.equal(body.hp, 83, 'a wall stops the strike');
obstruction = null;
enemy.position.set(8, 0, 0);
swing();
assert.equal(body.hp, 83, 'out of surface reach');
player.damageBody = null;
enemy.position.set(1, 0, 0);
swing();
assert.equal(hits.length, 1, 'ordinary on-foot melee still lands');

// Boarding/driving take the same idle stamina step as resting on foot.
initStamina(player);
player.look = player.place = player.cancelPath = () => {};
player.stamina = 10; player.sprinting = true; player.recoveryDelay = 0.45;
const car = vehicleRecord(VEHICLES.grandeur, 0, 0, 0, 0);
car.collider = { ...body, hp: 300, disabled: false };
const blasts = [];
const rt = Object.assign({ player, input: { consume() {}, cancelButtons() {}, isDown: () => false },
  ai: { enemies: [] }, combat: { grenades: { explode: (...args) => blasts.push(args) } },
  query: { vehicles: [car] } }, vehicleRuntimeMethods);
rt.enterVehicle(car);
for (let i = 0; i < 240; i++) rt.board(1 / 60);
assert.equal(player.stamina, 100);
assert.equal(player.sprinting, false);
car.collider.hp = 0;
rt.tickVehicles(1 / 60);
rt.tickVehicles(1 / 60);
assert.equal(blasts.length, 1, 'zero HP triggers exactly one existing explosion');
assert.equal(blasts[0][1], car.spec.blast);
assert.equal(blasts[0][2].ignore, car.collider);
assert.equal(car.collider.disabled, false);
assert.equal(car.collider.trigger, false);

// A wall still stops a shot. Blast damage reaches across it.
const wall = { ...body, x: 6, w: 1, d: 2, angle: 0 };
const space = { dynamic: [body, wall], cells: new Map(), cellSize: 8, height: () => -10 };
const sight = new SightRules(space, () => []);
assert.equal(sight.traceSolid(new Vec3(0, 1, 0), new Vec3(10, 1, 0)).record, body);
assert.equal(sight.traceSolid(new Vec3(0, 1, 0), new Vec3(10, 1, 0), { skip: r => r === body }).record, wall);
const blastHits = [];
const blastCombat = { player: { position: new Vec3() }, quake: 0,
  ai: { enemies: [{ alive: true, position: new Vec3(4, 0, 0) }, { alive: true, position: new Vec3(8, 0, 0) }],
    sight, map: {}, world: { floorAt: () => ({ y: 0 }) }, audio: {} },
  damage: { deal: hit => blastHits.push(hit) } };
const grenades = new Grenades(blastCombat, null);
grenades.explode(new Vec3(0, 1, 0), { radius: 10, damage: 95, sound: false }, { ignore: body });
assert.equal(blastHits.length, 3, "blast reaches passenger and both enemies, including the one behind the wall");

const extra = { x: 0, z: 0, yaw: 0, range: 10, halfAngle: Math.PI / 6 };
const sees = (x, z, yaw = Math.PI) => visionContains(x, z, 0, 0, yaw, 2, 25, Math.PI / 6, extra);
assert.equal(sees(0, 9), true);
assert.equal(sees(0, 11), false);
assert.equal(sees(6, 6), false);
assert.equal(sees(0, -20), true);
assert.equal(sees(0, 20, 0), true);
console.log('vehicle combat: surface melee, wall/height/range, idle stamina, one blast, shot occlusion and combined vision passed');

test('a tank round hits the occupied truck once, and friendly explosives hit its hull', async t => {
  const sim = await raid(t, { id: 'shoulder-random' });
  const { grenades, supportCalls, shotResolution: shots, vitals } = sim.combat;
  const truck = sim.ai.world.vehicles.find(v => v.deployCall === 'truckDrop'), hull = truck.collider;
  assert.ok(supportCalls.cast('truckDrop', { x: 0, z: 15 }));
  for (let i = 0; i < 720 && (!truck.sentryOwner || supportCalls.casts.length); i++) sim.step(dt);
  assert.equal(truck.sentryOwner, sim.player);
  assert.equal(hull.hp, truck.spec.hp, 'landing never damages the dropped vehicle');
  truck.sentryOwner = null;
  sim.runtime.stepIn(truck);
  const driverHp = vitals.health, tank = still(sim, { role: 'guard', profile: unitRow('carrier') }, 18, 15);
  const rules = tank.profile.rangeAttack;
  assert.equal(rules.damage, 0, 'the shell relies entirely on the blast');
  const shot = shots.prepareShot({ shooter: tank, policy: SHOT_POLICIES.npc, rules, muzzle: { x: 17, y: 1, z: 15 } });
  shots.resolvePellet(shot, new Vec3(-1, 0, 0));
  shots.finishShot(shot);
  for (let i = 0; i < 6 && shots.flight.active.length; i++) sim.step(dt);
  assert.equal(hull.hp, truck.spec.hp - 90);
  assert.equal(vitals.health, driverHp);
  // The enemy tank keeps its authored front plate, unlike the truck's plain hull HP.
  tank.face(Math.PI);
  const front = new Vec3(tank.position.x, tank.position.y + 1, tank.position.z - .5), armorHp = tank.health;
  grenades.explode(front);
  assert.equal(tank.health, armorHp, 'tier 3 cannot pierce the front');
  grenades.explode(front, CALLS.eagleAirstrike.run.blast);
  assert.equal(tank.health, armorHp - 480, 'equal tier 5 delivers 60%');
  const inside = new Vec3(truck.x, truck.y + 1, truck.z);
  grenades.explode(inside);
  assert.equal(hull.hp, truck.spec.hp - 90 - grenades.frag.damage);
  grenades.explode(inside, CALLS.eagleAirstrike.run.blast);
  assert.ok(hull.hp <= 0);
  assert.equal(vitals.health, driverHp, 'no duplicate passenger damage from a hull hit');
  const wreckFrame = sim.step(dt);
  assert.ok(truck.broken && !hull.disabled, 'the wreck remains solid');
  assert.equal(truck.spec.blast.look, 'wreck');
  assert.equal(truck.spec.blast.muffin, false);
  assert.deepEqual(VEHICLES.grandeur.blast, truck.spec.blast);
  assert.deepEqual(wreckFrame.events.filter(e => e.type === 'grenade.explode').map(e => e.values.c), [truck.spec.blast]);
  assert.equal(wreckFrame.events.filter(e => e.type === 'audio.play' && e.values.name === 'explosion').length, 1);
  assert.ok(vitals.health < driverHp, 'the vehicle’s own explosion reaches the driver');
  const after = vitals.health;
  assert.equal(sim.step(dt).events.some(e => e.type === 'grenade.explode'), false);
  assert.equal(vitals.health, after, 'the vehicle explodes only once');
});

test('blast falloff follows the rotated surface and height through cover', () => {
  const hull = { ...body, hp: 1000 };
  const field = { ...space, records: [], dynamic: [hull, wall], vehicles: [{ collider: hull }], floorHeightAt: () => 0 };
  const blasts = new Grenades({ ...blastCombat, cover: new CoverSystem(field),
    ai: { ...blastCombat.ai, enemies: [], world: field, sight: new SightRules(field, () => []) },
    player: { position: new Vec3(40, 0, 40) } });
  const shell = unitRow('carrier').rangeAttack.blast;
  blasts.explode(new Vec3(-7.6, 1, 0), shell);
  blasts.explode(new Vec3(0, 6.6, 0), shell);
  blasts.explode(new Vec3(0, 1, 0), shell, { ignore: hull });
  assert.equal(hull.hp, 1000, 'missed or own blast');
  blasts.explode(new Vec3(7, 1, 0), shell); // wall at 6, hull edge at 3
  assert.equal(hull.hp,940,'pressure reaches the far side of the wall');
  blasts.explode(new Vec3(-7, 1, 0), shell);
  assert.equal(hull.hp, 880, '4m from the hull, 7m from the centre');
  blasts.explode(new Vec3(-3.5, 1, 0), shell);
  assert.equal(hull.hp, 790, 'inner radius at the nose');
});

test('a deployed mortar respects its grace period and takes tank splash at the edge', async t => {
  const sim = await raid(t, { id: 'shoulder-random' });
  const { supportCalls, grenades } = sim.combat;
  assert.equal(supportCalls.cast('carrotMortar', { x: 0, z: 15 }), 0);
  const slot = sim.ai.world.dynamic.find(r => r.deployCall === 'carrotMortar' && !r.disabled);
  const blast = unitRow('carrier').rangeAttack.blast;
  const near = new Vec3(slot.x + slot.w / 2 + .75, slot.minY + .5, slot.z);
  grenades.explode(near, blast);
  assert.equal(slot.hp, 400);
  for (let i = 0; i < 241; i++) sim.step(dt);
  grenades.explode(near, blast);
  assert.equal(slot.hp, 310);
});

// Four independent inputs, with the same physical vehicle and seat transforms
// used by traversal. An optional second car is a real obstacle across the lane.
async function seatedRaid(t, spec, second = false, count = 4) {
  const map = { id: 'shoulder-random', width: 90, depth: 90, spawn: { x: -12, z: 0 },
    height: () => 0, fullSight: true, loot: [], exits: [], patrols: [] };
  const world = new WorldQueryRules(map);
  const v = vehicleRecord(spec, 0, 0, 0, 0);
  const other = second && vehicleRecord(VEHICLES.grandeur, 6, 0, 0, 0);
  world.vehicles = other ? [v, other] : [v];
  for (const car of world.vehicles) {
    car.collider = vehicleCollider(car);
    world.dynamic.push(car.collider);
  }
  const players = Array.from({ length: count }, () => ({ session: createKitSession(map.id, loadoutWith('carbine')) }));
  const sim = createSimulation({ map, world, players });
  t.after(() => sim.dispose());
  await sim.ready;
  for (let i = 0; i < 24; i++) sim.step(dt);
  const states = sim.playerStates;
  for (const { index, runtime } of states) runtime.stepIn(v, index);
  return { sim, v, other, states };
}

test('a heavy side blast rolls the truck, mirrors the airborne crew and lets the chassis right itself', async t => {
  const { sim, v, states } = await seatedRaid(t, VEHICLES.porter2Turret);
  for (let i = 0; i < 45; i++) sim.step(dt);
  const heavy = CALLS.eagleAirstrike.run.blast;
  v.collider.hp = 1200; // Keep the test hull intact to measure the whole roll.
  states[3].combat.grenades.explode({ x: -1.4, y: .06, z: 0 }, heavy);
  let mirrored = 0, tipped = 0, lifted = 0;
  for (let i = 0; i < 360; i++) {
    sim.step(dt);
    tipped = Math.max(tipped, Math.abs(v.roll));
    lifted = Math.max(lifted, v.y);
    assert.ok(v.y > -.1, 'the chassis never falls through the terrain');
    if (!mirrored && Math.abs(v.roll) > 2 && v.y > .75) {
      const frames = new CoopFrames(sim);
      frames.tick(0, 0, [], ({ buffer, size }) => {
        const bytes = new Uint8Array(buffer);
        if (bytes[0] !== 1) return;
        const { world, actors } = new CoopWire().decode(bytes, size).state;
        assert.equal(world.vehicles[0].roll, v.roll);
        assert.equal(world.vehicles[0].y, v.y);
        assert.deepEqual(actors.slice(0, 4).map(a => a.vehicleSeat), [0, 1, 2, 3]);
        mirrored++;
      });
    }
  }
  assert.equal(mirrored, 3);
  assert.ok(tipped > 2.8 && lifted > 1.2 && v.x > 1);
  assert.ok(Math.abs(v.roll) < .05 && v.y < .1 && !v.righting);
  assert.equal(v.collider.hp, 1200 - heavy.damage);
  assert.ok(states.every(s => s.player.vehicle === v && s.combat.vitals.health === 100));
});

test('cover transmits pressure, light hits rock a parked car and a nearby tank wreck rolls it without damage', async t => {
  const { sim, v } = await seatedRaid(t, VEHICLES.grandeur, false, 1);
  sim.runtime.releaseVehicle();
  sim.player.place(-12, 0, 0);
  sim.query.addCollider({ kind: 'wall', x: 1.5, z: 0, w: .2, d: 8, minY: 0, height: 5 });
  const peak = frames => {
    let angle = 0;
    for (let i = 0; i < frames; i++) { sim.step(dt); angle = Math.max(angle, Math.abs(v.roll)); }
    return angle;
  };
  sim.combat.grenades.explode({ x: 2, y: 1, z: 0 });
  const through = peak(40);
  assert.ok(through > .02 && v.collider.hp < v.spec.hp);
  sim.combat.grenades.explode({ x: 1.1, y: 1, z: 0 }, unitRow('signaller').rangeAttack.blast);
  const tilt = peak(120), hp = v.collider.hp;
  assert.ok(tilt > .01 && tilt < .6 && hp < v.spec.hp);
  wreckEvent(sim.combat, { x: 1.2, y: 1, z: 0 }, 0, unitRow('carrier').wreck);
  assert.ok(peak(100) > 2.8 && v.x < -1);
  assert.equal(v.collider.hp, hp);
});

test('a chain of two wrecks stops after each hull breaks once', async t => {
  const { sim, v, other } = await seatedRaid(t, VEHICLES.grandeur, true, 1);
  sim.runtime.releaseVehicle();
  sim.player.place(-12, 0, 0);
  v.collider.hp = 0;
  other.collider.hp = 1;
  let blasts = 0;
  for (let i = 0; i < 40; i++) blasts += sim.step(dt).events.filter(e => e.type === 'grenade.explode').length;
  assert.ok(v.broken && other.broken);
  assert.equal(blasts, 2);
});

function aimFromSeat({ player, input }, direction, height) {
  input.active = input.pointer.inside = true;
  input.frame = { thirdPerson: true };
  input.camera = { yaw: Math.atan2(direction.x, direction.z) - Math.PI };
  const origin = new Vec3().copy(player.position).addScaledVector(direction, -3);
  origin.y += height;
  input.aimBeam = { perspective: true, origin, direction, dx: new Vec3(), dy: new Vec3() };
  input.buttons.add(2);
}
function pressTrigger({ input }) {
  input.buttons.add(0);
  input.singleFire = true;
  input.clicks.push({ button: 0 });
}

test('switching shoulders at an open window keeps the passenger in place even with free seats', async t => {
  const { sim, v, states } = await seatedRaid(t, VEHICLES.porter2Turret);
  for (const i of [2, 3]) states[i].runtime.stepOut(v);
  const rider = states[1], { input, combat, player } = rider;
  aimFromSeat(rider, new Vec3(0, 0, 1), 1.1);
  for (let i = 0; i < 24; i++) sim.step(dt);
  const before = combat.active.instance.rounds;
  pressTrigger(rider);
  sim.step(dt);
  assert.equal(combat.active.instance.rounds, before - 1);
  input.pressed.add('KeyE');
  for (let i = 0; i < 18; i++) sim.step(dt);
  assert.equal(player.vehicleSeat, 1);
  assert.equal(v.occupants[1], player);
  assert.ok(input.buttons.has(0));
  assert.ok(combat.active.instance.rounds < before - 1);
});

test('bed shots follow the moving muzzle when a later player drives and steers', async t => {
  const { sim, v, states } = await seatedRaid(t, VEHICLES.porter2Turret);
  const bed = states[0], driver = states[3];
  bed.runtime.stepOut(v);
  driver.runtime.stepOut(v);
  bed.runtime.stepIn(v, 3);
  driver.runtime.stepIn(v, 0);
  driver.input.active = v.engineOn = true;
  driver.input.keys.add('KeyW');
  aimFromSeat(bed, new Vec3(.3, 0, 1), 1.1);
  const beam = bed.input.aimBeam;
  let shots = 0;
  for (let i = 0; i < 160; i++) {
    if (i === 80) pressTrigger(bed);
    if (i === 90) driver.input.keys.add('KeyA');
    beam.origin.copy(bed.player.position).addScaledVector(beam.direction, -3).y += 1.1;
    for (const event of sim.step(dt).events) {
      if (event.type !== 'tracer.begin' || event.actor !== bed.combat.eventActor) continue;
      const seat = vehicleSeatPoint(v, v.spec.seats[3], new Vec3());
      const { position, lift } = event.values;
      const origin = new Vec3().copy(position);
      origin.y -= lift;
      assert.ok(seat.distanceTo(bed.player.position) < .001);
      assert.ok(seat.distanceTo(origin) < 1.5);
      assert.ok(origin.distanceTo(bed.combat.muzzle) < .001);
      shots++;
    }
  }
  assert.ok(shots >= 10 && Math.abs(v.speed) > 5);
  assert.equal(v.collider.hp, v.spec.hp);
});

test('a wreck reaches nearby players and loses strength in the existing blast rings', async t => {
  const { sim, v, states } = await seatedRaid(t, VEHICLES.grandeur);
  const points = [[2.5, 0], [-4, 0], [0, 5.5], [0, -7]];
  for (const { index, runtime, player } of states) {
    runtime.stepOut(v);
    const [x, z] = points[index];
    player.place(v.x + x, v.y, v.z + z);
  }
  v.collider.hp = 0;
  const { events } = sim.step(dt);
  assert.deepEqual(states.map(s => s.combat.vitals.health), [0, 16, 52, 100]);
  const falls = events.filter(e => e.type === 'actor.animation' && e.values.signal === 'fall');
  assert.deepEqual(falls.map(e => e.actor), [states[0].player.eventActor]);
  assert.ok(Math.abs(falls[0].values.push.x - 6.15) < .05 && falls[0].values.push.y > 0);
  for (let i = 0; i < 80; i++) sim.step(dt);
  const [, near, far, outside] = states.map(s => s.player.position);
  assert.ok(Math.abs(near.x + 7.65) < .05 && Math.abs(far.z - 7.875) < .05);
  assert.ok(outside.z < -7 && outside.z > -7.4); // 7 m is now in the pressure-only fringe.
});

test('a surviving driver leaves the wreck once, hits the next hull and cannot board while down', async t => {
  const { sim, v, other, states: [driver] } = await seatedRaid(t, VEHICLES.grandeur, true, 1);
  const { combat, player, input, runtime } = driver;
  combat.vitals.health = 200;
  input.active = true;
  v.collider.hp = 0;
  sim.step(dt);
  let knocks = 0;
  for (let i = 0; i < 70; i++) {
    input.pressed.add('KeyF');
    const { events } = sim.step(dt);
    knocks += events.filter(e => e.type === 'actor.animation' && e.values.signal === 'knock').length;
    assert.ok(player.downed && !player.vehicle && !runtime.boarding);
  }
  assert.equal(knocks, 1);
  assert.equal(combat.vitals.health, 80);
  assert.ok(player.position.x > 4 && player.position.x < other.x - other.spec.w / 2);
  for (let i = 0; i < 8; i++) sim.step(dt);
  assert.ok(!player.downed && !v.occupied && !other.occupied);
});

for (const [kind, seats] of [['grandeur', [1, 2, 3]], ['porter2Turret', [1, 3]]]) {
  for (const count of [1, 4]) test(kind + ' throws its crew clear of the wreck once (' + count + ')', async t => {
    const { sim, v, states } = await seatedRaid(t, VEHICLES[kind], false, count);
    assert.ok(states.every(s => s.combat.vitals.health === 100));
    v.collider.hp = 0;
    const { events } = sim.step(dt);
    const fall = e => e.type === 'actor.animation' && e.values.signal === 'fall';
    assert.equal(events.filter(e => e.type === 'grenade.explode').length, 1);
    assert.deepEqual(events.filter(e => e.type === 'damage.player').map(e => e.values.a.damage), Array(count).fill(120));
    assert.ok(states.every(s => s.combat.vitals.health === 0));
    assert.ok(!events.some(fall), 'the driver is still hidden in the cab');
    const exit = sim.step(dt).events, falls = exit.filter(fall);
    assert.deepEqual(falls.map(e => e.actor), states.map(s => s.player.eventActor));
    const show = exit.findIndex(e => e.type === 'game.hide' && !e.values.a);
    assert.ok(show >= 0 && show < exit.indexOf(falls[0]));
    for (const { player, index } of states) {
      const { push } = falls[index].values;
      assert.equal(player.vehicle, null);
      assert.equal(push.kind, 'blast');
      const speed = Math.hypot(push.x, push.z);
      assert.ok(speed > 6.4 && speed <= 10 && push.y < 6);
      if (!index) assert.ok(Math.abs(speed - 10) < 1e-10);
      assert.ok(push.y > 0 && push.x * (player.position.x - v.x) + push.z * (player.position.z - v.z) > 0);
    }
    assert.ok(!sim.step(dt).events.some(fall));
  });

  test(kind + ' all passengers hit the road centre ahead from their seats and reload only personal guns', async t => {
    const { sim, v, states } = await seatedRaid(t, VEHICLES[kind]);
    if (v.spec.sentry) readySentry(v, v.spec.sentry, states[0].player);
    const guard = still(sim, { role: 'guard', profile: unitRow('overseer') }, 0, 10);
    const hits = states.map(s => contacts(s, s.player));
    for (const state of states) {
      state.combat.active.instance.rounds--; // R would work in every seat if allowed.
      // The real window camera is a metre farther out than the passenger.
      // Both sides have to look slightly inward to hit the very same target.
      const seat = v.spec.seats[state.index], side = seat.role === 'window' ? Math.sign(seat.at[0]) : .57;
      const eye = new Vec3(state.player.position.x + side, 2.3, -3);
      aimFromSeat(state, new Vec3(0, 1.05, 10).sub(eye).normalize(), 0);
      state.input.aimBeam.origin.copy(eye);
      Object.defineProperty(state.combat.aim, 'coneDegrees', { value: 0 });
    }
    for (let i = 0; i < 50; i++) sim.step(dt);
    const before = states.map(({ combat }) => combat.active.instance.rounds);
    const muzzles = states.map(({ player, combat }) =>
      new Vec3().fromArray(combat.active.runtime.playerMuzzle([], player, player.bodyProfile.weaponMount)));
    for (const state of states) pressTrigger(state);
    const frame = sim.step(dt);
    for (const { index, player, combat, input } of states) {
      const firing = seats.includes(index);
      assert.equal(combat.active.instance.rounds, before[index] - Number(firing));
      assert.equal(combat.aim.ads > .95, firing || v.spec.seats[index].role === 'gunner');
      assert.equal(Boolean(combat.active.runtime.sight), firing);
      const shot = frame.events.find(e => e.actor === combat.eventActor && e.type === 'weapon.fire');
      assert.equal(Boolean(shot), firing);
      if (firing) {
        assert.ok(shot.values.b.pitch > .04 && shot.values.b.sighted);
        const trace = frame.events.find(e => e.actor === combat.eventActor && e.type === 'tracer.begin');
        assert.ok(muzzles[index].distanceTo(trace.values.position) < .03);
        assert.ok(muzzles[index].distanceTo(player.position) < 1.5);
        const seat = v.spec.seats[index];
        if (seat.role === 'window') assert.ok(muzzles[index].x * Math.sign(seat.at[0]) > v.spec.w / 2);
      }
      input.buttons.clear();
      input.pressed.add('KeyR');
    }
    for (let i = 0; i < 15; i++) sim.step(dt);
    assert.equal(hits[0].length, 0);
    for (const list of hits.slice(1)) assert.ok(list.length === 1 && list[0].target === guard);
    for (const list of hits) list.end();
    assert.ok(states.every(s => s.combat.vitals.health === 100));
    for (const { index, combat } of states) assert.equal(combat.active.runtime.reloading, seats.includes(index));
    for (let i = 0; i < 180; i++) sim.step(dt);
    for (const { index, combat } of states) assert.equal(combat.active.instance.rounds > before[index], seats.includes(index));
    assert.equal(v.collider.hp, v.spec.hp);
  });
}

test('passengers cannot shoot inward through either side of the cabin', async t => {
  const { sim, states, v } = await seatedRaid(t, VEHICLES.grandeur);
  const rounds = states.map(s => s.combat.active.instance.rounds);
  for (const rider of states.slice(1)) {
    const side = Math.sign(v.spec.seats[rider.index].at[0]);
    aimFromSeat(rider, new Vec3(-side, 0, 0), 1);
    pressTrigger(rider);
  }
  for (let i = 0; i < 35; ++i) sim.step(dt);
  assert.deepEqual(states.map(s => s.combat.active.instance.rounds), rounds);
  for (const rider of states.slice(1)) {
    assert.match(rider.runtime.vehiclePrompt(), /창밖/);
    const side = Math.sign(v.spec.seats[rider.index].at[0]);
    assert.ok(Math.sin(rider.player.yaw - v.yaw) * side > .99);
  }
});

for (const blocked of [false, true]) {
  test('a shot out the window passes its own car and hits ' + (blocked ? 'the other car' : 'a teammate on foot'), async t => {
    const { sim, v, states, other } = await seatedRaid(t, VEHICLES.grandeur, blocked);
    const [outside, , shooter, passenger] = states;
    outside.runtime.stepOut(v);
    outside.player.place(9, .045, shooter.player.position.z);
    aimFromSeat(shooter, new Vec3(1, 0, 0), .665 - shooter.player.position.y);
    for (let i = 0; i < 35; i++) sim.step(dt);
    const { aim } = shooter.combat;
    Object.defineProperty(aim, 'coneDegrees', { value: 0 });
    aim.refreshLanding();
    assert.ok(!aim.landing.shown);
    const point = aim.captureShotAim().point;
    assert.ok(blocked ? point.x > 5 && point.x < 6 : aim.aimedActor === outside.player);
    const hp = states.map(s => s.combat.vitals.health);
    pressTrigger(shooter);
    sim.step(dt);
    shooter.input.buttons.clear();
    for (let i = 0; i < 5; i++) sim.step(dt);
    assert.equal(v.collider.hp, v.spec.hp);
    assert.equal(passenger.combat.vitals.health, hp[2]);
    assert.equal(shooter.combat.vitals.health, hp[3]);
    assert.equal(outside.combat.vitals.health < hp[0], !blocked);
    if (other) assert.ok(other.collider.hp < other.spec.hp);
  });
}
