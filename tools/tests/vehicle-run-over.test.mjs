import { CALLS } from "../../dist/js/content/calls.js";
import assert from 'node:assert/strict';
import test from 'node:test';
import { at, patrolWaves, raid, types } from './lib/field-raid.mjs';
import { still } from './lib/tps-shot.mjs';
import { unitRow } from './lib/tps-unit.mjs';
import { recordFallPush } from '../../dist/js/rules/simulation/fall-push.js';
import { driveVehicle, vehicleRecord, vehicleCollider } from '../../dist/js/rules/game/vehicle-drive.js';
import { vehicleWorld } from './lib/vehicle-world.mjs';
import { VEHICLES } from '../../dist/js/content/world/vehicles.js';
import { vehicleRuntimeMethods } from '../../dist/js/rules/game/vehicle-runtime.js';
import { ViewEvents } from "../../dist/js/rules/simulation/view-events.js";
import { Field } from "../../dist/js/content/maps/mapgen/field-kit.js";
import { stampParts } from "../../dist/js/content/maps/mapgen/hd2-field-parts.js";
import { CoopFrames } from "../../dist/js/rules/simulation/coop-frames.js";
import { CoopWire } from "../../dist/js/rules/simulation/coop-wire.js";
import { Vec3 } from "../../dist/js/engine/lib/math/vec3.js";
import { Enemy } from '../../dist/js/rules/ai/enemy.js';
import { ARMOR_MODELS } from '../../dist/js/rules/simulation/armor.js';
import { SHOULDER_GAME } from '../../dist/js/content/games/shoulder.js';
import { SHOULDER_BALANCE } from '../../dist/js/content/games/shoulder-balance.js';

// Getting out under way: the car rolls on and stops by itself, and she is
// run over as she steps out (knocked down to the driver's side, ahead).
// Stopped, she just steps out. An enemy the car meets under way is knocked
// down the same way, lies, and gets up.
const dt = 1 / 60, spec = VEHICLES.grandeur;
// The car on its wheels in physics, driven up to speed (backwards for a
// negative one; 0: parked) with her at the wheel.
let last;
const rig = async (speed, car_ = spec) => {
  last?.dispose();
  const { query, vehicles: [car], step } = last = await vehicleWorld({ cars: [{ spec: car_, at: [0, -60] }] });
  const command = { x: 0, z: -Math.sign(speed) };
  for (let i = 0; i < 900 && (speed > 0 ? car.speed < speed : speed < 0 ? car.speed > speed : i < 30); i++) {
    step(); driveVehicle(car, command, dt); query.poseVehicle(car); car.events.length = 0;
  }
  const player = { position: { x: car.x, y: 0, z: car.z }, cancelPath() {}, look() {},
    place(x, y, z) { Object.assign(this.position, { x, y, z }); }, view: { hide() {} } };
  const rt = Object.assign({ query, player, driving: car, input: { consume() {}, cancelButtons() {} },
    ai: { enemies: [], audio: null }, combat: { damage: { deal() {} }, grenades: { explode() {} } } }, vehicleRuntimeMethods);
  player.vehicle = car;
  const frame = () => { step(); if (rt.boarding) rt.board(dt); rt.tickVehicles(dt); };
  return { car, player, rt, frame };
};

{
  const { car, player, rt, frame } = await rig(15);
  rt.leaveVehicle();
  assert.ok(car.speed >= 15, 'the speed is kept as she lets go');
  let n = 0;
  for (; rt.boarding && n < 120; n++) frame();
  assert.equal(rt.boarding, null, 'out once the door is open, not waiting on it');
  assert.ok(n >= spec.doors[0].seconds * 60 - 2, `the door opened first (${n} frames)`);
  assert.ok(player.forced?.down > 0, 'run over: lying down a moment');
  assert.ok(player.forced.dir.z > 0.5 && player.forced.dir.x > 0.5, `thrown ahead and out to the driver's side (${JSON.stringify(player.forced.dir)})`);
  const at = car.z;
  for (let i = 0; i < 600 && Math.abs(car.speed) > 0.01; i++) frame();
  assert.ok(car.z - at > 10, `it rolled on (${(car.z - at).toFixed(1)} m)`);
  assert.ok(Math.abs(car.speed) <= 0.01, 'and stopped by itself');
}
{
  // Driver's side the other way round: the car going backwards throws her
  // behind it (a car that reverses fast enough: the Grandeur's 5 m/s is
  // under its run-over speed once the door is open).
  const { car, player, rt, frame } = await rig(-7, { ...spec, reverse: 8 });
  const was = car.speed;
  rt.leaveVehicle();
  for (let n = 0; rt.boarding && n < 120; n++) frame();
  assert.ok(player.forced?.dir.z < -0.5 && player.forced.dir.x > 0.5, 'reversing: thrown back and out');
  assert.ok(car.speed > was && car.speed <= 0);
}
{
  const { player, rt, frame } = await rig(0);
  rt.leaveVehicle();
  for (let n = 0; rt.boarding && n < 120; n++) frame();
  assert.equal(rt.boarding, null);
  assert.equal(player.forced, undefined, 'stopped: she just steps out');
}
{
  // The enemy: hurt and knocked down as the car comes in, lies, gets up.
  const { car, rt, frame } = await rig(12), hits = [];
  rt.combat.damage.deal = hit => { hits.push(hit); recordFallPush(hit.target, hit); };
  const events = new ViewEvents();
  const enemy = new Enemy({ role: 'guard' }, { events });
  const ex = car.x - 0.3, ez = car.z + 2.6;
  enemy.setMovementSpace({ resolveMove: (p, dx, dz) => ({ x: p.x + dx, y: 0, z: p.z + dz }) }, ex, ez);
  enemy.place(ex, 0, ez);
  rt.ai.enemies.push(enemy);
  rt.driving = null;
  const before = car.speed;
  rt.touch(car);
  assert.equal(hits.length, 1, 'the ram still hurts');
  // The squad leader now wears light plates (2). Only the tier 4 ram gets through the heavy.
  assert.equal(hits[0].tier, spec.ram.tier);
  const share = (tier, row) => ARMOR_MODELS.tier(SHOULDER_GAME.rules.armorRules, SHOULDER_BALANCE[row].armor,
    { position: { x: 0, z: 0 } }, { tier, from: { x: 0, z: 1 } }, {}).share;
  for (const car of ['grandeur', 'porter2', 'porter2Turret'])
    assert.deepEqual([share(VEHICLES[car].ram.tier, 'signaller'), share(VEHICLES[car].ram.tier, 'shredder')], [1, 0.6], car);
  assert.deepEqual([share(VEHICLES.speaki.ram.tier, 'signaller'), share(VEHICLES.speaki.ram.tier, 'shredder')], [1, 0]);
  assert.deepEqual([share(undefined, 'signaller'), share(undefined, 'shredder')], [0.6, 0], 'the default tier 2 matches the leader');
  assert.ok(enemy.forced?.down > 0 && enemy.downed, 'and knocks it down');
  frame();
  const lost = before - car.speed; // coasting alone loses under 0.1
  assert.ok(lost > 80 / spec.mass * before * 0.7, `the car lost a body's momentum (${lost.toFixed(2)} m/s)`);
  assert.ok(enemy.forced.dir.x < -0.5 && enemy.forced.dir.z > 0.5, 'ahead and out to its side of the middle');
  const from = { ...enemy.position }, travel = enemy.forced.speed * enemy.forced.push;
  for (let i = 0; i < 120 && enemy.forced; i++) enemy.updateForced(dt);
  assert.equal(enemy.forced, null, 'up again');
  assert.ok(Math.abs(Math.hypot(enemy.position.x - from.x, enemy.position.z - from.z) - travel) < 0.05, 'the full impulse travelled');
  const lies = events.records.filter(e => e.type === "actor.lie").map(e => e.values.roll / 1.48);
  assert.ok(Math.max(...lies) === 1 && lies.at(-1) === 0, 'laid down, then stood up');
}
{
  // The bumper still moves a walker under the launch threshold, without a fall.
  const { car, rt } = await rig(spec.runOver.from - 0.5);
  const enemy = { alive: true, position: { x: car.x, y: 0, z: car.z + 2 }, place() {} };
  rt.ai.enemies.push(enemy);
  rt.touch(car);
  assert.equal(enemy.forced.down, 0);
  assert.ok(enemy.forced.speed * enemy.forced.push < 1);
}
last.dispose();

test("bumper energy uses closing speed, car and body mass, and one hit per contact", async t => {
  const sim = await raid(t, { id: "shoulder-random" });
  // A coasting vehicle can overtake its last driver after they get out.
  const actor = sim.player;
  actor.place(0, .045, spec.d / 2 + .2);
  function impact(speed, walking = 0, mass = spec.mass) {
    const v = vehicleRecord({ ...spec, mass }, 0, 0, 0, 0);
    v.collider = vehicleCollider(v);
    v.lastDriver = actor;
    v.speed = speed;
    actor.velocity.z = walking;
    actor.forced = null;
    const hp = actor.vitals.health;
    sim.runtime.touch(v);
    const knock = actor.forced, damage = hp - actor.vitals.health;
    actor.forced = null; // even after standing up, a continuous overlap is a single hit
    sim.runtime.touch(v);
    assert.ok(!actor.forced && hp - actor.vitals.health === damage);
    return { damage, distance: knock ? knock.speed * knock.push : 0, down: knock?.down };
  }
  const slow = impact(3), medium = impact(10), fast = impact(20);
  assert.ok(!slow.damage && !slow.down && slow.distance > 0 && slow.distance < 1);
  assert.equal(medium.damage, (10 - spec.ram.from) * spec.ram.damage);
  assert.ok(medium.down > 0 && fast.distance > 3 * medium.distance && fast.distance > 10);
  assert.ok(impact(10, 3).distance < medium.distance && impact(10, -3).distance > medium.distance);
  assert.ok(impact(10, 0, 300).distance < medium.distance && impact(10, 0, 1900).distance > medium.distance);
  for (const [kmh, min, max] of [[30, 3.4, 3.7], [50, 9.5, 10], [70, 15, 16]]) {
    const { distance } = impact(kmh / 3.6);
    assert.ok(distance >= min && distance <= max, `${kmh} km/h: ${distance} m`);
  }
  assert.equal(impact(5, 6).distance, 0, "moving apart");
  assert.equal(impact(-10).damage, 0, "the car is reversing away");
  actor.place(spec.w / 2 + .3, .045, spec.d / 2 + .2);
  const graze = impact(10);
  assert.ok(graze.damage > 0 && graze.distance < medium.distance, "a grazing bumper transfers only the closing component");

  const car = vehicleRecord(spec, 0, 0, 0, 0);
  car.speed = 15;
  function throwEnemy(mass, pace = 0) {
    const enemy = still(sim, { role: "guard", profile: { ...unitRow("trooper"), health: 500, mass } }, 0, 3);
    enemy.moveHeading = { x: 0, z: 1 };
    enemy.actualMovementSpeed = pace;
    sim.runtime.runOver(car, enemy, { x: 0, z: 1 });
    return enemy.forced?.down ? enemy.forced.speed * enemy.forced.push : 0;
  }
  const infantry = throwEnemy(1), heavy = throwEnemy(3);
  assert.ok(heavy > 0 && infantry > heavy && infantry > throwEnemy(1, 3));
  assert.equal(throwEnemy(5), 0, "too heavy for an infantry knockdown");
});

async function dropTruck(t, colliders = []) {
  const sim = await raid(t, { id: "shoulder-random", players: [{}, {}, {}, {}], colliders });
  const truck = sim.query.vehicles.find(v => v.deployCall === "truckDrop");
  assert.ok(sim.combat.supportCalls.cast("truckDrop", { x: 0, z: 15 }));
  for (let i = 0; i < 710 && (!truck.sentryOwner || sim.combat.supportCalls.casts.length); i++) sim.step(dt);
  return { sim, truck };
}

test("a diving drone hits the empty or occupied hull once, unless the truck evades its locked dive", async t => {
  const { sim, truck } = await dropTruck(t);
  const crew = sim.playerStates, health = crew.map(({ combat }) => combat.vitals.health);
  for (const state of ["empty", "occupied", "driving", "evaded"]) {
    if (state === "occupied") for (const { runtime, index } of crew) runtime.stepIn(truck, index);
    if (state === "driving") {
      crew[0].input.active = truck.engineOn = true;
      crew[0].input.keys.add("KeyW");
      for (let i = 0; i < 35; i++) sim.step(dt);
    }
    const before = truck.collider.hp;
    const drone = at(sim, patrolWaves.oppositeCrossings.members[0], truck.x, truck.z + (state === "empty" ? 0 : 7.8));
    if (state === "empty") drone.noticeThreat({ x: truck.x, y: 1, z: truck.z }, "contact", false);
    else drone.face(Math.PI);
    // A dodged drone keeps the locked trajectory until it hits the
    // ground. It flies past the moving hull for another half second.
    const blasts = [], evaded=state==="evaded";
    for (let i = 0; i < (evaded ? 180 : 100); i++) {
      if (evaded && i===100) assert.ok(drone.alive && drone.position.y>.3 && !blasts.length);
      if (state === "evaded" && drone.aimTell > 0) crew[0].input.keys.add("KeyA");
      for (const { a, c } of types(sim.step(dt), "grenade.explode")) {
        assert.equal(a.y < .3, state === "evaded", state);
        blasts.push(c.damage);
      }
    }
    assert.deepEqual(blasts, [40], state);
    assert.equal(truck.collider.hp, before - (state === "evaded" ? 0 : 40), state);
    assert.deepEqual(crew.map(({ combat }) => combat.vitals.health), health, state);
  }
});

test("a four-player truck run throws surviving infantry, sends fatal falls once and leaves riders alone", async t => {
  const { sim, truck } = await dropTruck(t);
  const [host, ally, gunner, driver] = sim.playerStates;
  driver.runtime.stepIn(truck);
  gunner.runtime.stepIn(truck, 2);
  driver.input.active = true;
  driver.input.keys.add("KeyW");
  const survivor = still(sim, { role: "guard", profile: { ...unitRow("trooper"), health: 500 } }, 0, 40);
  const fallen = still(sim, { role: "guard", profile: unitRow("trooper") }, 0, 85);
  ally.player.place(0, .045, 26);
  host.player.place(0, .045, 63);
  host.combat.vitals.health = fallen.vitals.health = 2;
  const falls = [], before = [driver.combat.vitals.health, gunner.combat.vitals.health];
  for (let i = 0; i < 425; i++) {
    for (const e of sim.step(dt).events) if (e.type === "actor.animation" && e.values.push?.kind === "ram") {
      assert.ok(e.values.push.y > 0 && e.values.push.z > 0);
      if (e.values.signal === "fall") assert.ok(Math.hypot(e.values.push.x, e.values.push.z) > 10);
      falls.push([e.actor, e.values.signal]);
    }
  }
  assert.deepEqual(falls, [[ally.player.eventActor, "knock"], [survivor.eventActor, "knock"],
    [host.player.eventActor, "fall"], [fallen.eventActor, "fall"]]);
  assert.ok(ally.player.position.z > 27 && !ally.player.forced && !ally.player.dead);
  assert.ok(survivor.position.z > 43 && !survivor.forced && survivor.alive);
  assert.ok(host.player.dead && !fallen.alive);
  assert.deepEqual([driver.combat.vitals.health, gunner.combat.vitals.health], before);
});

test("a guest drives through a wire bay, then a blast opens only the next bay for the squad", async t => {
  const field = new Field({ width: 100, depth: 100 });
  stampParts(field, { stamps: [{ w: 6, h: 1, x0: 294, y0: 350, wire: true, grid: [Array.from("======")] }] });
  const { sim, truck } = await dropTruck(t, field.of("block").map(p => ({...p, kind:p.look, occludes:false})));
  const wire = sim.combat.cover.breakables.filter(b => b.breakable.collapse === "wire");
  assert.equal(wire.length, 3);
  assert.ok(!sim.query.canStand(0, 51, .42));
  const driver = sim.playerStates[3], frames = new CoopFrames(sim), guest = new CoopWire();
  const seen = [];
  const send = ({ index, buffer, size }) => {
    const bytes = new Uint8Array(buffer);
    if (index === 1 && bytes[0] === 1) {
      const frame = guest.decode(bytes,size);
      for (const e of types(frame,"cover.hide")) {
        const record = frame.state.resources.find(r => r.id === e.a);
        if (record.x === 0) assert.ok(e.d > 5, "guest sees the speed of the bumper through the bay");
        else assert.ok(!e.d, "a blast folds the fence without a passing chassis");
        seen.push([record.x, record.disabled, e.b]);
      }
    }
    frames.release(index, buffer);
  };
  driver.runtime.stepIn(truck);
  driver.input.active = true;
  driver.input.keys.add("KeyW");
  const hp = truck.collider.hp;
  for (let i=0; i<370; i++) {
    sim.step(dt);
    frames.tick(i,dt,[],send);
  }
  assert.ok(truck.z > 60, "the chassis does not stop on the previous physics box");
  assert.equal(truck.collider.hp, hp);
  assert.ok(sim.query.canStand(0,51,.42));
  assert.ok(!sim.query.canStand(-4,51,.42));
  assert.deepEqual(seen, [[0,true,1]]);
  for (let i=370; i<382; i++) {
    sim.step(dt, undefined, [], i===370 ? () => {
      driver.combat.grenades.explode({x:-4,y:1,z:52}, {damage:250, radius:2, tier:3, falloff:false});
    } : undefined);
    frames.tick(i,dt,[],send);
  }
  assert.deepEqual(seen, [[0,true,1],[-4,true,-1]]);
  assert.ok(sim.query.canStand(-4,51,.42));
  assert.ok(!sim.query.canStand(4,51,.42));
});

test("a workshop can be breached by successive blasts without consuming the road post or mission site", async t => {
  const field = new Field({ width:100, depth:100 });
  stampParts(field, { stamps:[
    { w:7,h:2,x0:293,y0:350,cx:300,cy:355,wire:true,grid:["www..pp","www..pp"].map(s=>Array.from(s)) },
    { w:1,h:1,x0:299,y0:343,cx:300,cy:345,grid:[["O"]] },
  ] });
  const blocks=field.of("block"), bay=blocks.find(p=>p.look==="service");
  assert.ok(Number.isFinite(bay.rotation));
  assert.equal(blocks.find(p=>p.look==="relay").breakable,undefined);
  const sim=await raid(t,{ id:"shoulder-random", players:[{},{},{},{}], colliders:blocks.map(p=>({...p,kind:p.look})) });
  const record=sim.combat.cover.breakables.find(b=>b.breakable.id===bay.id);
  assert.equal(sim.combat.cover.damage(record,900,"shot"),false);
  assert.equal(sim.combat.cover.damage(record,900,"ram"),false);
  const crew=sim.playerStates[2].combat;
  for (let i=0;i<2;i++) {
    assert.ok(!sim.query.canStand(bay.x,bay.z,.42));
    sim.step(dt,undefined,[],()=>crew.grenades.explode({x:bay.x,y:1.21,z:bay.z+bay.d/2+.2},
      {damage:225,radius:3,tier:3,falloff:false}));
  }
  assert.ok(record.disabled);
  assert.ok(sim.query.canStand(bay.x,bay.z,.42));
  assert.ok(!sim.query.canStand(5,52,.42));
  assert.ok(!sim.query.canStand(0,44,.42));
});

async function quarters(t, rotation=0,players) {
  const f=new Field({width:100,depth:100});
  stampParts(f,{stamps:[{w:5,h:3,x0:295,y0:335,cx:300,cy:360,wire:true,
    grid:Array.from({length:3},()=>Array.from("qqqqq"))}]});
  const site=f.of("block")[0];
  const sim=await raid(t,{id:"shoulder-random",players,colliders:[{...site,kind:site.look,rotation}]});
  const r=sim.combat.cover.breakables.find(b=>b.breakable.door);
  assert.deepEqual(r.breakable.door,{u:3.645,v:3});
  assert.equal(r.breakable.collapse, "building");
  assert.equal(r.breakable.wreck, undefined, "the bay cannot trigger a vehicle explosion");
  return {sim,r};
}

test("the narrow mullion still deflects a throw and the rear facade has no opening", async t => {
  const {sim,r}=await quarters(t,Math.PI/2), g=sim.combat.grenades;
  for (const sign of [1,-1]) {
    const origin=new Vec3(r.x+sign*6,1.94,r.z+(sign>0 ? 2 : 2.58));
    const velocity=new Vec3(-15*sign,0,0);
    sim.context.run(()=>assert.ok(g.launch("grenade",sim.combat.player,{origin,velocity})));
  }
  for(let i=0;i<24;i++) sim.step(dt);
  for (const ball of g.live) {
    assert.ok(ball.handle!=null);
    assert.ok(Math.abs(ball.current.x-r.x)>r.d/2);
  }
});

test("a hand grenade clears the open sash, keeps its fuse, and bursts inside a rotated barracks", async t => {
  const {sim,r}=await quarters(t,Math.PI/2), g=sim.combat.grenades;
  assert.equal(sim.combat.cover.damage(r,3000,"shot"),false);
  sim.context.run(()=>g.explode({x:r.x,y:1.56,z:r.z+6}));
  assert.ok(r.hp>0 && r.hp<r.breakable.hp, "a blast off the end wall weakens the bay");
  const incoming={origin:new Vec3(r.x+6,1.94,r.z+2.58),velocity:new Vec3(-15,0,0)};
  sim.context.run(()=>assert.ok(g.launch("grenade",sim.combat.player,incoming)));
  const ball=g.live.at(-1);
  for(let i=0;i<22 && !ball.landed;i++) sim.step(dt);
  assert.ok(ball.landed && ball.current.x<r.x+r.d/2);
  assert.equal(ball.fuse,g.frag.fuseAfterLanding);
  const entry=ball.current.clone();
  for(let i=0;i<6;i++) sim.step(dt);
  assert.ok(ball.current.x<entry.x && ball.current.y<entry.y && ball.current.y>ball.landed.y);
  for(let i=6;i<61;i++) sim.step(dt);
  assert.equal(ball.current.y,ball.landed.y);
  assert.ok(!r.disabled);
  const collapses=[],bursts=[];
  for(let i=0;i<25;i++) {
    const frame=sim.step(dt);
    collapses.push(...types(frame,"cover.hide").map(e=>e.d));
    bursts.push(...types(frame,"grenade.explode").map(e=>e.c.look));
  }
  assert.equal(collapses.length,1);
  assert.ok(collapses[0].pressure>0 && Math.abs(collapses[0].u+2.58)<.05 && collapses[0].height<1.4,"a blast carries its pressure onto the break event");
  assert.ok(!bursts.includes("wreck"));
  assert.ok(r.disabled && sim.query.canStand(r.x,r.z,.5));
});

test("one orbital strike reaches both buildings regardless of cover order, but stops doing damage at 30 m", async t => {
  const colliders=[23,37,13].map((z,i)=>({
    kind:"wall",x:0,z,w:8,d:4,height:4,
    breakable:{id:"bay-"+i,by:"blast",hp:650,collapse:"building"}
  }));
  const sim=await raid(t,{id:"shoulder-random",colliders});
  const bays=sim.combat.cover.breakables.filter(b=>b.breakable?.id?.startsWith("bay-"));
  const frame=sim.step(dt,undefined,[],()=>sim.combat.grenades.explode({x:0,y:1,z:5},CALLS.orbital118.blasts.blast));
  assert.equal(bays.length,3);
  assert.equal(types(frame,"cover.hide").length,2);
  for (const b of bays) assert.equal(b.hp<=0,b.z<37);
});

test("a second explosive through the window drops the first grenade with the sill", async t => {
  const {sim,r}=await quarters(t), g=sim.combat.grenades;
  const origin=new Vec3(r.x-2.58,1.94,r.z+6), velocity=new Vec3(0,0,-15);
  sim.context.run(()=>assert.ok(g.launch("grenade",sim.player,{origin,velocity})));
  const ball=g.live.at(-1);
  for(let i=0;i<28 && !ball.landed;i++) sim.step(dt);
  assert.ok(ball.landed && r.hp===r.breakable.hp);
  const direct={x:r.x-2.58,y:1.87,z:r.z+r.d/2};
  const frame=sim.step(dt,undefined,[],()=>g.explode(direct,{radius:2.5,damage:175,tier:3,falloff:false}));
  assert.ok(r.disabled);
  assert.equal(types(frame,"cover.hide").length,1);
  assert.equal(types(frame,"grenade.explode").filter(e=>e.c.look==="wreck").length,0);
  for(let i=0;i<56;i++) sim.step(dt);
  assert.ok(ball.current.y<r.minY+.1 && ball.fuse>0);
  for(let i=0;i<32;i++) assert.ok(!types(sim.step(dt),"grenade.explode").some(e=>e.c.look==="wreck"));
});

test("a supply pod retains its roof strike and leaves both packs on the open ground", async t => {
  const {sim,r}=await quarters(t), support=sim.combat.supportCalls;
  const origin=new Vec3(r.x,6,r.z), velocity=new Vec3(0,-10,0);
  sim.context.run(()=>assert.ok(sim.combat.grenades.launch("resupply",sim.player,{origin,velocity,time:0})));
  const ball=sim.combat.grenades.live.at(-1);
  for(let i=0;i<60 && !ball.called;i++) sim.step(dt);
  assert.ok(ball.called && ball.handle==null);
  assert.ok(Math.abs(ball.current.y-r.height-r.minY)<.18);
  for(let i=0;i<360 && !support.casts.length;i++) sim.step(dt);
  const cargo=support.casts.at(-1).cargo;
  assert.ok(Math.hypot(cargo.at.x-r.x,cargo.at.z-r.z)<.02);
  assert.ok(!r.disabled);
  let impact;
  for(let i=0;i<380 && !r.disabled;i++) impact=sim.step(dt);
  assert.ok(r.disabled && cargo.descent>0);
  const contact=types(impact,"cover.hide")[0].d;
  assert.ok(contact.vertical && Math.abs(contact.height-r.height)<.01);
  assert.ok(Math.abs(contact.drop-(r.maxY-cargo.at.y))<.002);
  assert.equal(types(impact,"grenade.explode").length,0,"never double the landing damage");
  let hits=0;
  let ticks=0;
  for(;ticks<60 && cargo.descent;ticks++) {
    const before=cargo.descent;
    hits+=types(sim.step(dt),"grenade.explode").length;
    assert.ok(cargo.descent<=before && cargo.descent>=0);
  }
  assert.ok(ticks>=12 && ticks<30,"the second impact follows a visible penetration");
  assert.equal(hits,1);
  assert.ok(!cargo.breach);
  assert.equal(cargo.packs.length,2);
  for(const p of [cargo.at,...cargo.packs]) {
    assert.ok(sim.query.canStand(p.x,p.z,.25));
    assert.equal(p.y,sim.query.floorAt(p.x,p.z).y);
    assert.ok(Math.abs(p.z-r.z)<.02);
  }
});

test("a diagonal dive outside a roof does not demolish it until the feet reach the wall",async t=>{
  const f=new Field({width:100,depth:100});
  stampParts(f,{stamps:[{w:2,h:2,x0:295,y0:335,cx:300,cy:360,wire:true,grid:[["N","N"],["N","N"]]}]});
  const site=f.of("block")[0];
  const sim=await raid(t,{id:"shoulder-random",players:[{},{}],colliders:[{...site,kind:site.look}]});
  const r=sim.combat.cover.breakables.find(b=>b.height>16);
  const support=sim.combat.supportCalls;
  const target={x:r.x,z:r.z-r.d/2+1};
  sim.playerStates[1].combat.vitals.health=0;
  sim.step(dt);
  assert.ok(support.cast("reinforce",target,{x:target.x,z:r.z+10}));
  const cargo=sim.deliveries.active.find(c=>c.call.reinforce);
  assert.ok(cargo.call.reinforce.dive && cargo.roof===r);
  let hit;
  for(let i=0;i<480&&!r.disabled;i++) {
    hit=sim.step(dt);
    if(cargo.descent>=.1/3) assert.ok(!r.disabled);
  }
  const at=types(hit,"cover.hide")[0].d;
  assert.ok(at.vertical && at.height<10 && at.height>4);
  assert.ok(at.v>=-r.d/2-.01 && at.v< -r.d/2+.6);
});

test("the fridge opens a path for the rider at impact, a near miss leaves the wall intact", async t => {
  const {sim,r}=await quarters(t,Math.PI/2,[{},{}]), support=sim.combat.supportCalls;
  const {combat,player}=sim.playerStates[1], call=support.callFor("reinforce");
  const miss={x:r.x+r.d/2+.21,y:1,z:r.z};
  sim.context.run(()=>sim.combat.grenades.explode(miss,call.impact));
  assert.equal(r.hp,r.breakable.hp);
  combat.vitals.health=0;
  sim.step(dt);
  assert.ok(support.cast("reinforce",{x:r.x,z:r.z},sim.player.position));
  const pod=sim.deliveries.active.find(c=>c.call.reinforce);
  assert.ok(pod.breach && !r.disabled && !sim.query.canStand(r.x,r.z,.45));
  for(let i=0;i<480 && !combat.reinforcing?.boarded;i++) sim.step(dt);
  assert.ok(combat.reinforcing?.boarded && r.disabled && !pod.breach);
  assert.ok(sim.query.canStand(r.x,r.z,.45));
  assert.equal(pod.at.y,sim.query.floorAt(r.x,r.z).y);
  for(let i=0;i<180 && player.dead;i++) sim.step(dt);
  assert.ok(!player.dead && sim.query.canStand(player.position.x,player.position.z,.45));
});

test("the pressure-only edge can shear wire and a gate arm, never a bunkhouse",async t=>{
  const defs=[["wire",1.4],["arm",1.85],["building",undefined]];
  const colliders=defs.map(([collapse,shear],i)=>({
    kind:"wall",x:(i-1)*16,z:31,w:4,d:.3,height:2,
    breakable:{id:"test-"+i,by:"blast",hp:700,collapse,shear}
  }));
  const sim=await raid(t,{id:"shoulder-random",colliders});
  const breakables=sim.combat.cover.breakables.filter(b=>b.breakable?.id?.startsWith('test-'));
  const blast=(radius,pushSpeed)=>sim.step(dt,undefined,[],()=>{
    for(const {x} of colliders) sim.combat.grenades.explode({x,y:.8,z:26.25},
      {radius,damage:1000,pushSpeed,falloff:false,tier:4});
  });
  blast(3,18);
  assert.equal(breakables.length,3);
  assert.ok(breakables.every(b=>b.hp===700));
  blast(4,2);
  assert.ok(breakables.every(b=>b.hp===700));
  blast(4,11);
  assert.deepEqual(breakables.map(b=>b.hp),[0,700,700]);
  blast(4.4,10);
  assert.deepEqual(breakables.map(b=>b.hp),[0,0,700]);
});
