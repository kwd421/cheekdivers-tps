import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { SHOULDER_GAME } from "../../dist/js/content/games/shoulder.js";
import { VEHICLES } from "../../dist/js/content/world/vehicles.js";
import { vehicleCollider, vehicleRecord } from "../../dist/js/rules/game/vehicle-drive.js";
import { WorldQueryRules } from "../../dist/js/rules/game/world-query-rules.js";
import { knockedDown } from "../../dist/js/rules/simulation/knock.js";
import { createSimulation } from "../../dist/js/rules/simulation/create-simulation.js";
import { createKitSession } from "../../dist/js/rules/simulation/kit-session.js";
import { defaultLoadout } from "../../dist/js/rules/simulation/loadout.js";
import { CoopFrames } from "../../dist/js/rules/simulation/coop-frames.js";
import { CoopWire } from "../../dist/js/rules/simulation/coop-wire.js";
import { cargoDisplay } from "../../dist/js/view/world/site-cargo.js";

const { kit, map:id }=SHOULDER_GAME;
const origin={ x:4, z:6 };

// Small flat field with the normal commands, raid loop and four crew slots.
// Offset the site so a local/world mix-up at the dock is visible.
async function crew(t,job) {
  const map={ id, fullSight:true, spawn:{x:-8,z:15}, width:100, depth:140, height:()=>0,
    loot:[], patrols:[], exits:[], mission:{job, origin, objective:{x:4,z:10},
      branch:{x:-20,z:-30}, requireTransmit:true, transmit:true} };
  const world=new WorldQueryRules(map), spec=kit.jobs.find(j=>j.id===job).work.cargo;
  if (spec.escape) {
    const {x,z,model}=spec.escape, v=vehicleRecord(VEHICLES[model],origin.x+x,0,origin.z+z,0);
    v.collider=vehicleCollider(v);
    (world.vehicles??=[]).push(v);
    world.dynamic.push(v.collider);
  }
  const players=Array.from({length:4},()=>({session:createKitSession(id,defaultLoadout(kit))}));
  const sim=createSimulation({map,world,players,seed:3});
  t.after(()=>sim.dispose());
  await sim.ready;
  const states=sim.playerStates, [w]=states[0].mission.works, c=w.cargo, sounds=[];
  for (const {mission} of states) {
    const cue=mission.mode.cue;
    mission.mode.cue=(name,at,noise)=>{
      if (name===c.depositCue || name===w.finishCue) sounds.push({name,...at});
      cue(name,at,noise);
    };
  }
  const tick=(n=1)=>{for (let i=0;i<n;i++) sim.step(1/60);};
  const press=(i,point)=>{
    const {player,input}=states[i];
    player.place(point.x,0,point.z);
    input.active=true;
    input.pressed.add("KeyF");
  };
  tick();
  return {sim,states,w,c,truck:world.vehicles?.[c.truck],sounds,tick,press,frames:Math.round(c.handoff.seconds*60)};
}

test("paired rails admit simultaneous guest loads and report each carrier over the wire",async t=>{
  const {sim,states,w,c,sounds,tick,press,frames}=await crew(t,"statue");
  assert.equal(frames,48);
  press(1,c.goods[0]); press(3,c.goods[1]); tick(30);
  press(1,c.dock); press(3,c.dock); tick(1+frames/2);
  const wire=new CoopWire(), network=new CoopFrames(sim);
  let job;
  network.tick(0,0,[],({index,buffer,size})=>{
    const bytes=new Uint8Array(buffer);
    if (index===3 && bytes[0]===1)
      job=wire.decode(bytes,size).updates.find(e=>e.type==="mission.update").values.jobs[0];
    network.release(index,buffer);
  });
  assert.equal(job.carry,2);
  assert.equal(job.saved,0);
  for (const i of [1,3]) {
    assert.equal(job["carrier"+i],states[i].player.eventActor);
    assert.ok(Math.abs(job["handoff"+i]-.5)<.025);
    assert.equal(job["load"+i],c.loads[i]);
    assert.equal(states[i].combat.channel,null,"no countdown over the hands");
    states[i].input.pressed.add("KeyF");
  }
  tick(frames/2-1);
  assert.deepEqual(sounds,[]);
  assert.deepEqual(c.loads,[0,1,0,2]);
  tick();
  assert.equal(c.saved,3);
  assert.equal(w.mask,c.bit);
  assert.deepEqual(c.loads,[0,0,0,0]);
  assert.deepEqual(sounds.map(s=>s.x),c.goods.map(g=>origin.x+g.lane));
  assert.ok(sounds.every(s=>s.z===origin.z+c.handoff.z && s.name===c.depositCue));
  for (const i of [1,3]) assert.equal(states[i].mission.channel,null);
  tick(10);
  assert.equal(sounds.length,2);
});

for (const job of ["statue","press","eldmart"]) test(job+" E commits through movement, repeated input and a hit",async t=>{
  const {states,w,c,sounds,tick,press,frames}=await crew(t,job);
  const runner=states[3], {input,player}=runner;
  // Start at the handover stage, as a carrier who already took one item.
  w.progress=1;
  c.taken=c.loads[3]=1;
  input.keys.add("KeyD");
  press(3,c.escape ? {...c.dock,z:c.dock.z-.58} : c.dock); tick();
  assert.equal(runner.mission.channel?.handoff,c);
  const {x,z}=player.position;
  input.buttons.add(0);
  input.pressed.add("KeyG");
  input.clicks.push({button:0});
  tick();
  assert.equal(runner.combat.grenades.live.length,0);
  assert.ok(!runner.combat.grenades.canThrow && !runner.combat.grenades.held);
  input.pressed.add("KeyX");
  input.pressed.add("Space");
  input.pressed.add("Tab");
  tick(frames-2);
  assert.equal(c.saved,0);
  assert.ok(Math.hypot(player.position.x-x,player.position.z-z)<.05);
  input.pressed.add("KeyF");
  runner.combat.vitals.hurt(3,false,null,true);
  tick();
  assert.equal(runner.mission.channel,null);
  assert.equal(c.loads[3],0);
  assert.equal(c.saved,1);
  assert.ok(!player.vehicle);
  tick(30);
  assert.equal(sounds.filter(s=>s.name===c.depositCue).length,1);
});

test("a shield shove cannot recall a bag already thrown to the stationary truck",async t=>{
  const {states,w,c,tick,press,frames}=await crew(t,"eldmart");
  w.progress=1;
  c.taken=c.loads[3]=1;
  const {player,mission,combat}=states[3];
  press(3,{...c.dock,z:c.dock.z-.58});
  tick();
  assert.equal(mission.channel?.handoff,c);
  combat.vitals.hurt(20,false,null,true);
  player.forced=knockedDown({x:0,z:-1},{knock:1.5});
  tick(frames+2);
  assert.ok(c.dock.z-player.position.z>1.72 && !player.downed);
  assert.equal(c.saved,1);
  assert.equal(c.loads[3],0);
});

test("a fall or departure before contact returns the load for another carrier",async t=>{
  const {sim,states,c,sounds,tick,press,frames}=await crew(t,"statue");
  const runner=states[3];
  press(3,c.goods[0]); tick(30);
  press(3,c.dock); tick(frames);
  runner.player.dead=true; tick();
  assert.equal(c.taken,0);
  assert.equal(runner.mission.channel,null);
  press(1,c.goods[0]); tick(30); press(1,c.dock); tick(frames);
  new CoopFrames(sim).drop(1); tick();
  assert.equal(c.taken,0);
  assert.equal(c.saved,0);
  press(2,c.goods[0]); tick(30); press(2,c.dock); tick(frames+1);
  assert.equal(c.saved,1);
  assert.equal(sounds.length,1);
});

test("moving, out-of-range and freshly broken trucks cannot swallow a bag",async t=>{
  const {states,c,truck,tick,press,sounds,frames}=await crew(t,"eldmart");
  const runner=states[2];
  press(2,c.goods[0]); tick(30);
  const {x,z}=c.dock;
  runner.player.place(x,0,z);
  runner.input.keys.add("KeyF"); tick(60);
  assert.equal(runner.mission.channel,null,"a held sweep does not start a toss");
  runner.input.keys.clear();
  for (const stop of [()=>truck.speed=-2,()=>truck.x+=4,()=>truck.collider.hp=0]) {
    press(2,c.dock); tick(frames);
    assert.equal(runner.mission.channel?.handoff,c);
    stop(); tick();
    assert.equal(runner.mission.channel,null);
    assert.equal(c.loads[2],1);
    assert.equal(c.saved,0);
    assert.deepEqual(sounds,[]);
    tick(5);
  }
});

test("four simultaneous throws reach a parked bed once, without starting the escape",async t=>{
  const {states,c,w,truck,tick,press,sounds,frames}=await crew(t,"eldmart");
  for (let i=0;i<4;i++) press(i,c.goods[i]);
  tick(30);
  assert.deepEqual(c.loads,[1,2,4,8]);
  for (let i=0;i<4;i++) press(i,c.dock);
  tick(frames);
  assert.equal(c.saved,0);
  assert.equal(sounds.length,0);
  tick();
  assert.equal(c.saved,15);
  assert.equal(w.mask & c.bit,0);
  assert.equal(sounds.length,4);
  assert.ok(sounds.every(s=>s.name===c.depositCue && Math.abs(s.z-(truck.z+c.handoff.z))<.12));
  assert.ok(states.every(s=>!s.mission.channel));
});

test("news stays on the tray until the tower is online, then sounds there",async t=>{
  const {w,c,tick,press,sounds,frames}=await crew(t,"press");
  w.progress=1;
  w.mask=23;
  press(2,c.goods[0]); tick(30);
  press(2,c.dock); tick(frames);
  assert.equal(sounds.length,0);
  tick(10);
  assert.equal(w.finish,0);
  assert.equal(c.saved,1);
  assert.deepEqual(sounds.map(s=>s.name),[c.depositCue]);
  w.mask|=8;
  tick(2);
  assert.deepEqual(sounds.map(s=>s.name),[c.depositCue,w.finishCue]);
  assert.ok(sounds.every(s=>s.x===c.dock.x && Math.abs(s.z-c.dock.z)<1));
});

test("each load follows its material path, touches its receiver and clears its own grip",()=>{
  for (const {work:{cargo}} of kit.jobs) {
    if (!cargo) continue;
    const {handoff:h}=cargo, site=new THREE.Group(), live=site.userData.workLive=new THREE.Group();
    site.position.set(origin.x,2,origin.z);
    site.add(live);
    const actor={root:new THREE.Group(),view:{}}, mode={partyById:new Map([["guest",actor]])};
    actor.root.position.set(origin.x,2,origin.z+cargo.dock.z);
    actor.viewFrame={transform: {position: actor.root.position.clone()}};
    actor.root.rotation.y=1.2;
    const model={geometry:new THREE.BoxGeometry(),instanceMaterial:new THREE.MeshBasicMaterial()};
    const bags=[];
    cargoDisplay(site,cargo,Array(4).fill(model),()=>{
      const mesh=new THREE.Mesh(model.geometry,model.instanceMaterial);
      bags.push(mesh);
      return mesh;
    },h);
    const p={taken:1,saved:0,carrier3:"guest",load3:1,handoff3:0};
    const draw=(time,phase)=>{p.handoff3=phase; site.userData.moveGoods(time,p,mode);};
    draw(0,0); draw(.5,0);
    const bag=bags[3], count=live.children.length;
    assert.ok(bag.visible);
    if (h.motion==="push") assert.ok(bag.position.y>h.y,"on the shoulder");
    draw(.6,.3);
    assert.equal(actor.view.handwheel.part,bag);
    draw(.8,.7);
    if (h.motion==="toss") assert.ok(bag.position.y>h.y+.3,"over the sidewall");
    if (h.motion==="place") assert.ok(bag.position.y>h.y,"hold the bundle above the tray");
    if (h.motion==="push") assert.ok(bag.position.z<h.z && bag.position.y===h.y);
    const before=bag.position.clone();
    draw(.81,0);
    assert.equal(actor.view.handwheel,null,"interrupting frees the hands at once");
    assert.ok(bag.position.distanceTo(before)<1e-8,"no snap back across the screen");
    draw(1.1,0);
    assert.ok(bag.position.distanceTo(before)>.3);
    draw(1.9,1);
    assert.ok(bag.position.distanceTo(new THREE.Vector3(h.x+(cargo.goods[0].lane??0),h.y,h.z))<1e-8);
    if (h.motion!=="toss") {
      const receiver=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),h.motion==="push" ? Math.PI/2 : 0);
      assert.ok(bag.quaternion.angleTo(receiver)<1e-6,"no flip as the carrier lets go");
    }
    assert.equal(live.children.length,count);
    p.saved=1; p.load3=0;
    draw(1.91,0);
    assert.equal(actor.view.handwheel,null);
    assert.ok(!bag.visible);
    model.instanceMaterial.dispose();
    model.geometry.dispose();
  }
});
