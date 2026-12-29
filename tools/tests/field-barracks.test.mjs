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

const doc = hd2FieldDocument(79,{job:"mill",faction:"machine"});
const block = doc.entities.find(e => e.breakable?.door);
const {u,v} = block.breakable.door;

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
