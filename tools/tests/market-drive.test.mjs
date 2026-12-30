import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { FIELD_JOBS } from "../../dist/js/content/campaign/field-jobs.js";
import { hd2FieldDocument } from "../../dist/js/content/maps/mapgen/hd2-field.js";
import { gridHeight } from "../../dist/js/engine/world/height-grid.js";
import { stoneRecords, trunkBoxes } from "../../dist/js/content/maps/map-field-rules.js";
import { SHOULDER_GAME } from "../../dist/js/content/games/shoulder.js";
import { WorldQueryRules } from "../../dist/js/rules/game/world-query-rules.js";
import { createSimulation } from "../../dist/js/rules/simulation/create-simulation.js";
import { createKitSession } from "../../dist/js/rules/simulation/kit-session.js";
import { defaultLoadout } from "../../dist/js/rules/simulation/loadout.js";
import { vehicleCollider, vehicleRecord, availableSeat, seatFree } from "../../dist/js/rules/game/vehicle-drive.js";
import { VEHICLES } from "../../dist/js/content/world/vehicles.js";
import { fieldWorks } from "../../dist/js/rules/campaign/mission-rules.js";
import { cargoRoute } from "../../dist/js/view/campaign/cargo-route.js";
import { eldmart } from "../../dist/js/view/world/eldmart.js";

const { kit, map: id }=SHOULDER_GAME;
const fields=new Map();

// Retain the generated metre grid, gates and obstacles around the truck.
// Exclude patrols. Only the origin changes. No teleport after boarding.
async function yard(t,job,size,seed=3) {
  const key=job+seed;
  if (!fields.has(key)) fields.set(key,hd2FieldDocument(seed,{job}));
  const doc=fields.get(key), index=doc.mission.job==="eldmart"?0:1;
  const {x,z}=(index ? doc.mission.second : doc.mission).origin;
  const local=p=>({...p,x:p.x-x,z:p.z-z});
  const task=m=>({...m,origin:local(m.origin),objective:local(m.objective),
    branch:m.branch && local(m.branch),warp:m.warp && local(m.warp),departure:m.departure?.map(local)});
  const height=(a,b)=>gridHeight(doc.terrain.heights,doc.width,doc.depth,a,b);
  const map={id,fullSight:true,width:140,depth:140,spawn:{x:-9,z:12},loot:[],patrols:[],
    exits:[{id:"pad",x:55,z:35,type:"free"}],height:(a,b)=>height(a+x,b+z),
    mission:{...task(doc.mission),second:task(doc.mission.second)}};
  const world=new WorldQueryRules(map);
  for (const e of doc.entities) if (e.kind==="block") {
    const records=e.look==="woods"?trunkBoxes(e.parts):e.look==="stones"?stoneRecords(e.parts,height):[e];
    for (const r of records) if (Math.abs(r.x-x)<=54 && Math.abs(r.z-z)<=60) world.addCollider({
      x:r.x-x,z:r.z-z,w:r.w,d:r.d,height:r.height,kind:r.shape?"tree":"wall",angle:r.rotation??r.angle??0,
      shape:r.shape,minY:r.minY??r.y??height(r.x,r.z),breakable:r.breakable,
    });
  }
  const prop=local(doc.entities.find(e=>e.model==="porter2"));
  const v=vehicleRecord(VEHICLES[prop.model],prop.x,map.height(prop.x,prop.z),prop.z,prop.rotation);
  v.collider=vehicleCollider(v);
  (world.vehicles??=[]).push(v);
  world.dynamic.push(v.collider);
  const players=Array.from({length:size},()=>({session:createKitSession(id,defaultLoadout(kit))}));
  const sim=createSimulation({map,world,players,seed});
  t.after(()=>sim.dispose());
  await sim.ready;
  const states=sim.playerStates, driver=states.at(-1), w=driver.mission.works[index], c=w.cargo;
  const tick=(n=1)=>{ for(let i=0;i<n;i++) sim.step(1/60); };
  const view=fieldWorks(map.mission)[index];
  function guide(state=driver) {
    const frame=sim.events.records.find(e=>e.type==="mission.update" && e.actor===state.mission.eventActor).values;
    const route={};
    cargoRoute(view,frame,frame.jobs[index],route,world.vehicles);
    return route.first;
  }
  const press=state=>{ state.input.active=true; state.input.pressed.add("KeyF"); };
  function board(state,i) {
    const seat=v.spec.seats[i];
    state.player.place(v.x+Math.sign(seat.entry[0])*1.65,v.y,v.z+seat.entry[2]);
    assert.equal(availableSeat(v,state.player.position),i);
    press(state);
  }
  // The existing field-jobs tests cover collecting and throwing the bags.
  c.saved=c.taken=(1<<c.goal)-1;
  tick(30);
  return {world,v,w,c,states,driver,tick,guide,view,press,board};
}

// The market is either the first or second site. Check both directions
// through the bends, including a warp behind the truck as it leaves.
for (const [job,size,seed] of [["eldmart",1,3],["eldmart",4,79],["press",2,3],["press",3,930],["press",2,120],["press",4,79],
  // Crest followed by a steep bank, and a narrow compound with a turn before the rocks.
  ["eldmart",3,23],["press",1,34]])
test("drive through the generated "+job+" yard "+seed+" with "+size,async t=>{
  const {world,v,w,c,states,driver,tick,guide,view,board}=await yard(t,job,size,seed);
  const {x,y,z,radius}=c.dock;
  assert.equal(availableSeat(v,{x,y,z:z+radius}),-1,"even the front of the throw zone is clear of the side seats");
  assert.equal(guide(),view.cargo.dock);
  assert.equal(availableSeat(v,view.cargo.dock),0,"the bearing moved to the driver's door");
  for (const seat of [2,3]) assert.ok(!seatFree(v,seat));
  for(let i=0;i<Math.min(size,2);i++) board(states[(i+size-1)%size],i);
  tick(105);
  assert.ok(driver.player.vehicle===v);
  assert.equal(v.occupants.filter(Boolean).length,Math.min(size,2));
  assert.equal(guide(),view.departure.find(point=>point.z>v.z+2));
  const {input}=driver;
  const exit=view.departure.at(-1);
  const arm=world.records.find(r=>r.breakable?.collapse==="arm" && Math.abs(r.x-exit.x)<1 && Math.abs(r.z-exit.z)<12);
  assert.ok(arm && !arm.disabled);
  // Digital keys, updated at 150 ms intervals from the on-screen bearing.
  // When the warp is behind the driver, follow the turn past the gate
  // instead of steering back through the wall. Otherwise cross the apron.
  const corner=view.cargo.turn;
  if (view.cargo.warp.z<exit.z) assert.ok(corner);
  for(let i=0;i<72 && (corner || v.z<50);i++){
    const target=guide();
    if(v.z-v.spec.d/2<exit.z) assert.notEqual(target,view.cargo.warp,"rear wheels are still in the gate");
    if(corner && target===view.cargo.warp) break;
    const turn=(target && target!==view.cargo.warp ? Math.atan2(target.x-v.x,target.z-v.z):0)-v.yaw;
    input.keys.clear();
    if(!corner || v.speed<8 || v.z<exit.z+2) input.keys.add("KeyW");
    if(Math.abs(turn)>.09) input.keys.add(turn>0?"KeyA":"KeyD");
    tick(9);
  }
  assert.ok(arm.disabled,"the truck must snap the actual arm");
  if (corner) {
    assert.ok(Math.abs(v.x-corner.x)<v.spec.d && Math.abs(v.z-corner.z)<v.spec.d);
    assert.ok(v.z>exit.z+v.spec.d);
  } else assert.ok(v.z>=50);
  assert.ok(!(w.mask&c.bit),"leaving the district cannot dispatch cargo");
  assert.equal(guide(),view.cargo.warp);
  assert.ok(Math.hypot(c.warp.x,c.warp.z)>140);
  assert.equal(v.collider.hp,v.spec.hp,"no collision on the descent or between the gatehouses");
  input.keys.clear();
  input.keys.add("Space");
  tick(Math.ceil(w.finishSeconds*60)+1);
  assert.equal(w.finish,0);
  assert.ok(states.every(s=>s.session.raid && !s.session.raid.transmitted && !s.player.extracted),
    "dispatching the cargo leaves the other mission and squad extraction open");
});

test("the bed opens to two riders after removing the last bag",async t=>{
  const {v,c,states,tick,press,board}=await yard(t,"eldmart",4);
  c.parking.x=v.x; c.parking.z=v.z; c.arrived=true;
  tick();
  for(let i=0;i<3;i++) {
    const runner=states[i];
    runner.player.place(c.dock.x,v.y,c.dock.z);
    press(runner); tick(2);
    runner.player.place(v.x+6,v.y,v.z+i);
    assert.equal(seatFree(v,2),i===2);
  }
  board(states[2],2); board(states[3],3);
  tick(80);
  assert.ok(v.occupants[2]===states[2].player && v.occupants[3]===states[3].player);
  // Disconnecting after handoff returns a carton to the tail, never a rider to the road.
  const returned=c.loads[1];
  states[1].session.raid=null;
  tick(3);
  assert.ok(returned && v.bedLoaded && !(c.unloaded&returned) && !c.loads[1]);
  assert.ok(v.occupants[2]===states[2].player && v.occupants[3]===states[3].player);
  press(states[2]);tick(90);
  assert.ok(!v.occupants[2] && !seatFree(v,2));
});

for(const wreck of [false,true]) test("three bags fly together without recall or loss, wrecked="+wreck,async t=>{
  const {v,w,c,states,tick,guide,view,press}=await yard(t,"eldmart",4);
  const shop=states[3], runners=states.slice(0,3);
  // Move only the gate into the small test map, still 10 m from the tailgate.
  c.warp.x=c.parking.x=v.x;
  c.warp.z=c.parking.z=v.z-12;
  c.warp.minY=v.y-3;
  c.warp.maxY=v.y+3;
  c.arrived=!wreck;
  shop.player.place(v.x+7,v.y,v.z);
  if (wreck) { v.collider.hp=0; tick(114); }
  tick(2);
  assert.equal(!!v.broken,wreck);
  assert.ok(c.parked);
  press(shop);
  for (const runner of runners) {
    runner.player.place(c.dock.x,v.y,c.dock.z);
    press(runner);
    tick(2);
    runner.player.place(c.warp.x,v.y,c.warp.z+5);
  }
  assert.ok(c.parked && c.unloaded===c.saved);
  if (!wreck) for(const seat of [2,3]) assert.ok(seatFree(v,seat));
  assert.equal(c.loads[0]|c.loads[1]|c.loads[2],c.saved);
  for(const runner of runners) {
    runner.input.camera={yaw:0,elevation:0};
    press(runner);
  }
  tick(24);
  assert.ok(c.flights.filter(Boolean).length===3 && !c.sent && !w.finish);
  for(const runner of runners) assert.ok(Math.cos(runner.player.yaw)<-.99);
  assert.equal(guide(runners[0]),view.cargo.warp);
  assert.match(view.haul,/보내는 중/);
  runners[0].player.dead=true;
  tick(39);
  assert.equal(c.sent,c.saved);
  assert.ok((w.mask&c.bit) && !c.flights.some(Boolean));
});

test("cartons follow the physical manifest while the portal stays at the field gate",t=>{
  t.mock.method(THREE.TextureLoader.prototype,"load",()=>new THREE.Texture());
  const {cargo,finishSeconds}=FIELD_JOBS.find(j=>j.id==="eldmart").work;
  const v=vehicleRecord(VEHICLES[cargo.escape.model],0,0,11,0), body=new THREE.Group();
  const mode={query:{vehicles:[v],vehicleViews:new Map([[v,body]])}};
  const store=eldmart(new THREE.Group(),{},0,cargo,{x:0,z:0},{h:()=>2},{x:0,z:162,angle:Math.PI});
  const gate=store.getObjectByName("return-gate");
  const saved=(1<<cargo.goal)-1, p={truck:0,saved,taken:saved};
  // A guest should see the grip anticipate, release continuously, and
  // finish in free flight even if the thrower is no longer in the packet.
  const runner=new THREE.Vector3(0,2,156);
  const actor={root:new THREE.Group(),view:{},viewFrame:{transform:{position:runner}}};
  actor.root.position.set(0,2,156);
  mode.partyById=new Map([["guest",actor]]);
  const first=(1<<cargo.escape.bundle)-1;
  const draw=(at,patch)=>store.userData.moveGoods(at,Object.assign(p,patch),mode);
  draw(1,{unloaded:first,load2:first,carrier2:"guest",sent:0});
  const bag=actor.view.parcel.part, start=bag.position.clone();
  draw(1.17,{handoff2:.2});
  assert.ok(bag.position.y < start.y-.075 && Math.abs(bag.position.x)>Math.abs(start.x));
  assert.ok(actor.view.handwheel && !actor.view.parcel);
  runner.z+=.44; // Root still at 156. The thrower ran on while winding up.
  draw(1.34,{handoff2:.4});
  const release=bag.position.clone(), flight={x:0,y:2,z:runner.z,load:first,t:0};
  assert.ok(release.y > start.y+.35 && bag.scale.y>bag.scale.x);
  draw(1.34,{load2:0,handoff2:0,flight2:flight});
  assert.ok(bag.position.distanceTo(release)<.02);
  runner.z+=.6;
  draw(1.39,{flight2:{...flight,t:.08}});
  assert.ok(!actor.view.handwheel, "follow-through must not drag a runner back");
  mode.partyById.clear();
  draw(1.34+cargo.escape.flight*.5,{flight2:{...flight,t:.5}});
  assert.ok(bag.visible && bag.position.z>156 && bag.position.z<162);
  assert.ok(bag.position.y>(release.y+gate.position.y)/2+.41);
  const halfway=bag.position.y;
  draw(1.34+cargo.escape.flight*.86,{flight2:{...flight,t:.86}});
  assert.ok(bag.position.y>halfway && bag.position.y<gate.position.y);
  assert.ok(bag.scale.x>0 && bag.scale.x<.58 && gate.material.uniforms.receipt.value<0);
  draw(1.34+cargo.escape.flight,{flight2:null,sent:first});
  const wave=gate.material.uniforms.receipt;
  assert.ok(!bag.visible && !actor.view.handwheel);
  assert.equal(wave.value,0);
  draw(1.64+cargo.escape.flight,{});
  assert.ok(wave.value>.4 && wave.value<.6);
  draw(2.06+cargo.escape.flight,{});
  assert.equal(wave.value,1);

  const feet=v.spec.seats.filter(s=>s.role==="bed").map(s=>new THREE.Vector3(...s.at));
  for (let i=0;i<=3;i++) {
    p.unloaded=p.sent=(1<<(6*i))-1;
    p.finish=i===3 ? finishSeconds : 0;
    v.z+=35;
    store.userData.moveGoods(10+p.finish,p,mode);
    assert.ok(gate.position.z===162 && gate.position.y===2+cargo.escape.height);
    const [bed]=body.children, crates=bed.children;
    assert.equal(crates.filter(c=>c.visible).length,6-i*2);
    const boxes=crates.filter(c=>c.visible).map(c=>new THREE.Box3().setFromObject(c));
    if (!i) {
      assert.ok(bed.visible);
      assert.equal(boxes.length,cargo.escape.boxes);
      for (const {min,max} of boxes) assert.ok(min.x>=-.8 && max.x<=.8 && min.z>=-2.53 && max.z<=.31);
    }
    for (const [j,box] of boxes.entries()) {
      for (const foot of feet) assert.ok(box.distanceToPoint(foot)>.4);
      for (let k=0;k<j;k++) assert.ok(!box.intersectsBox(boxes[k]));
    }
    if (p.finish>=finishSeconds) assert.equal(boxes.length,0);
  }
});
