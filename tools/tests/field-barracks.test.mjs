import { enemyThrowableSlots, spawnReserves } from "../../dist/js/rules/ai/patrol-waves.js";
import { rulesOf } from "../../dist/js/content/games/rules-of.js";
import assert from "node:assert/strict";
import test from "node:test";
import { hd2FieldDocument } from "../../dist/js/content/maps/mapgen/hd2-field.js";
import { WorldQueryRules } from "../../dist/js/rules/game/world-query-rules.js";
import { createSimulation } from "../../dist/js/rules/simulation/create-simulation.js";
import { createKitSession } from "../../dist/js/rules/simulation/kit-session.js";
import { defaultLoadout } from "../../dist/js/rules/simulation/loadout.js";
import { SHOULDER_GAME } from "../../dist/js/content/games/shoulder.js";
import { roomFor } from "../../dist/js/rules/ai/patrol-squads.js";
import { raid } from "./lib/field-raid.mjs";
import { shotTimes, unitRow } from "./lib/tps-unit.mjs";

const doc = hd2FieldDocument(79,{job:"mill",faction:"machine"});
const block = doc.entities.find(e => e.breakable?.door);
const {u,v} = block.breakable.door;

test("a rifleman stands and fires on any rotated deck, then falls through the breach", async t => {
  const {breakable,height,w,d}=doc.entities.find(e=>e.look==="guardDeck");
  assert.equal(breakable.wreck,undefined);
  for(const angle of [0,Math.PI/2,Math.PI,-Math.PI/2]) {
    const x=-18*Math.sin(angle),z=-18*Math.cos(angle);
    const sim=await raid(t,{id:SHOULDER_GAME.map,colliders:[
      {x,z,w,d,height,minY:0,angle,kind:"furniture",breakable}
    ]});
    const e=sim.ai.spawn({role:"scav",profile:unitRow("trooper"),
      points:[[x+8,z+3],[x+9,z+4]],watch:breakable.id});
    const b=e.watch, cv=sim.combat.cover;
    assert.equal(e.position.y,height);
    const shots=shotTimes(sim,4,()=>assert.equal(e.position.y,height));
    assert.ok(shots.length>0);
    sim.context.run(()=>{
      assert.equal(cv.damage(b,1e5,"shot"),false);
      assert.equal(cv.damage(b,breakable.hp,"blast",null,{x,y:1,z:z+1},10),true);
      assert.equal(cv.damage(b,1e5,"blast"),false);
    });
    assert.equal(shotTimes(sim,.6).length,0);
    assert.ok(e.downed && !e.watch && e.position.y>1 && e.position.y<height);
    assert.ok(Math.hypot(e.fallPush.x,e.fallPush.z)>0);
    shotTimes(sim,1.6);
    assert.ok(!e.deckFall && !e.downed && e.position.y<.1);
    assert.ok(Math.hypot(e.position.x-x,e.position.z-z)>d/2);
  }
});

test("the entrance arm can be rammed or blasted, exposing the lane in the same step",async t=>{
  const {breakable,height,w,d}=doc.entities.find(e=>e.look==="barrier");
  const sim=await raid(t,{id:SHOULDER_GAME.map,colliders:[-8,8].map((z,i)=>({
    x:0,z,w,d,height,minY:0,kind:"furniture",breakable:{...breakable,id:"arm-"+i}
  }))});
  const cv=sim.combat.cover;
  sim.context.run(()=>{
    for(const [i,kind] of ["blast","ram"].entries()){
      const b=cv.breakables[i],rev=cv.world.staticRevision;
      assert.equal(cv.damage(b,1e5,"shot"),false);
      assert.ok(cv.damage(b,breakable.hp,kind,null,{x:0,y:1,z:b.z+1},16));
      assert.ok(b.disabled && cv.world.staticRevision>rev);
      assert.ok(!cv.damage(b,1e5,kind));
    }
  });
});

async function yard(t, count, z=-26) {
  const map = {id:SHOULDER_GAME.map,width:340,depth:340,spawn:{x:0,z:0},patrols:[],loot:[],exits:[],
    height:()=>0,maxHealth:1000,startHealth:1000,fullSight:true,enemyRules:doc.enemyRules,
    patrolWaves:{...doc.patrolWaves,posts:[],walk:undefined}};
  const world = new WorldQueryRules(map);
  world.addCollider({x:-u,z:z-v,w:block.w,d:block.d,height:block.height,minY:0,kind:"furniture",breakable:block.breakable});
  const session = createKitSession(map.id,defaultLoadout(SHOULDER_GAME.kit));
  session.startRaid(map.id);
  const sim = createSimulation({map,world,session,players:Array.from({length:count},()=>({})),seed:42});
  t.after(()=>sim.dispose());
  await sim.ready;
  const waves = sim.ai.patrolWaves, cover = sim.combat.cover;
  waves.standard.remaining = waves.opposite.standard.remaining = 1e4;
  return {sim,waves,cover,record:cover.breakables.find(r=>r.breakable.door)};
}
for (const count of [1,4]) test(count+" nearby players share two discharges, even if the shield blocks the door briefly", async t => {
  const {sim,waves} = await yard(t,count);
  // A full ordinary roster must not trap the second shift indoors.
  if (count===4) waves.config={...waves.config,activeLimit:4};
  const openings=[], departed=[];
  sim.ai.onSpawn(actor=>{
    if (actor.route.group?.startsWith("barracks-")) {
      assert.equal(actor.position.x,0);
      assert.ok(actor.position.z<-26);
      departed.push(actor.profile.unit);
      assert.ok(!waves.squadByActor.has(actor));
    }
  });
  for (let i=0; i<44*60; ++i) {
    const frame=sim.step(1/60);
    if(frame.events.some(e=>e.type==="cover.open")) openings.push(i/60);
  }
  assert.equal(openings.length,2);
  assert.ok(openings[0]>=10 && openings[1]-openings[0]>=10);
  const squad=["signaller","shieldbearer","shieldbearer","cannoneer"];
  assert.deepEqual(departed,[...squad,...squad]);
  assert.equal(waves.departing,0);
  if (count===4) assert.equal(roomFor(waves,1),false);
});

test("the file fans out on this side of a blast wall, even if the far end is free",async t=>{
  const {sim,cover}=await yard(t,1);
  cover.world.addCollider({kind:"wall",x:0,z:-21,w:19,d:.7,minY:0,height:2.85});
  const exits=[];
  sim.ai.onSpawn(actor=>{
    if (!actor.route.group?.startsWith("barracks-")) return;
    const [from,to]=actor.route.points;
    assert.ok(to.z < -21 && actor.navigator.navigation.segment(from,to));
    exits.push(to.x);
  });
  for(let i=0;i<38*60 && exits.length<8;i++) sim.step(1/60);
  assert.equal(exits.length,8);
  assert.equal(new Set(exits.slice(0,4)).size,4);
  assert.ok(exits.some(x=>x<0) && exits.some(x=>x>0));
  for(const actor of sim.ai.enemies.filter(a=>a.route.group?.startsWith("barracks-")))
    assert.ok(actor.route.points.every(p=>p.z>-24.5 && p.z<-21));
});

test("a building beyond earshot stays shut and a collapse releases its reservation",async t=>{
  const {sim,cover,waves,record}=await yard(t,1,-65);
  const wait=(n)=>sim.context.run(()=>{ for(let j=0;j<n*4;j++) cover.update(.25); });
  wait(15);
  assert.equal(waves.departing,0);
  sim.player.place(0,0,-45);
  wait(10);
  assert.equal(waves.departing,4);
  assert.equal(cover.damage(record,1e5,"shot"),false);
  assert.equal(cover.damage(record,1e5,"blast"),true);
  wait(20);
  assert.equal(waves.departing,0);
  assert.equal(sim.ai.enemies.length,0);
});
test("nearby players, current fights and reservations share one activity limit",()=>{
  const position={x:0,z:0}, near={alive:true,position}, far={alive:true,position:{x:150,z:35}};
  const w={config:{activeLimit:40,reinforcement:{ships:2,count:6}},departing:4,
    ai:{activePlayers:[near,near,near,near],enemies:[...Array(24).fill(near),far]},drops:[{}]};
  assert.equal(roomFor(w,0),true);
  assert.equal(roomFor(w,1),false);
  far.state="combat";
  assert.equal(roomFor(w,0),false);
  w.drops[0]={loads:[Array(6),Array(6)], index:1};
  assert.equal(roomFor({oppositeOf:w},5),true);
  assert.equal(roomFor(w,6),false);
});

test("weapon, grenade and model reserves include both shifts at every real doorway",()=>{
  const rules = rulesOf(doc).patrolWaves;
  const without = {...rules,barracks:null};
  const houses=doc.entities.filter(e=>e.breakable?.door).length;
  assert.ok(houses>1);
  assert.equal(rules.barracks.houses,houses);
  assert.equal(enemyThrowableSlots(rules)-enemyThrowableSlots(without),2*houses);
  const bursts = config => spawnReserves(config).reduce((total,[members,slots]) =>
    total + slots * members.filter(m=>m.profile?.rangeAttack?.kind==="burst").length,0);
  assert.equal(bursts(rules) - bursts(without), 6*houses);
});

test("leaving after the officer exits preserves the three soldiers waiting behind him",async t=>{
  const {sim,waves}=await yard(t,1);
  const departures=[];
  sim.ai.onSpawn(actor=>{
    if (actor.route.group?.startsWith("barracks-")) departures.push([actor.route.group,actor.profile.unit]);
  });
  for(let i=0;i<15*60 && !departures.length;i++) sim.step(1/60);
  assert.equal(departures.length,1);
  sim.player.place(0,0,60);
  for(let i=0;i<4*60;i++) sim.step(1/60);
  assert.equal(waves.departing,0);
  assert.equal(departures.length,1);
  sim.player.place(0,0,0);
  for(let i=0;i<44*60;i++) sim.step(1/60);
  assert.equal(departures.length,8);
  for(const [index,[group,unit]] of departures.entries()){
    assert.equal(unit,["signaller","shieldbearer","shieldbearer","cannoneer"][index%4]);
    assert.equal(group,departures[index<4?0:4][0]);
  }
  assert.notEqual(departures[3][0],departures[4][0]);
});
