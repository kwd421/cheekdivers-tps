import test from "node:test";
import assert from "node:assert/strict";
import { SHOULDER_GAME } from "../../dist/js/content/games/shoulder.js";
import { hd2FieldDocument } from "../../dist/js/content/maps/mapgen/hd2-field.js";
import { units } from "../../dist/js/rules/campaign/job-cargo.js";
import { cargoRoute } from "../../dist/js/view/campaign/cargo-route.js";
import { vehicleCollider, vehicleRecord } from "../../dist/js/rules/game/vehicle-drive.js";
import { VEHICLES } from "../../dist/js/content/world/vehicles.js";
import { WorldQueryRules } from "../../dist/js/rules/game/world-query-rules.js";
import { createSimulation } from "../../dist/js/rules/simulation/create-simulation.js";
import { createKitSession } from "../../dist/js/rules/simulation/kit-session.js";
import { defaultLoadout, encodeLoadout, decodeLoadout } from "../../dist/js/rules/simulation/loadout.js";
import { CoopFrames } from "../../dist/js/rules/simulation/coop-frames.js";
import { CoopWire } from "../../dist/js/rules/simulation/coop-wire.js";

function checkGuests(sim,states,check) {
  const frames = new CoopFrames(sim), wires = states.map(()=>new CoopWire()), seen = new Set();
  frames.tick(0,0,[],({index,buffer,size}) => {
    const bytes = new Uint8Array(buffer);
    if (bytes[0] === 1) {
      const update = wires[index].decode(bytes,size).updates.find(u=>u.type==="mission.update");
      if (update) {
        check(update.values);
        seen.add(index);
      }
    }
    frames.release(index,buffer);
  });
  assert.deepEqual([...seen].sort(),[1,2,3]);
}

function run(tick,w,stage) {
  const r=w.runs[stage], total=w.runs.length;
  assert.ok(r.seconds>=24 && r.seconds<=32);
  assert.ok(r.phases.length>1);
  const left=(stage+1-w.progress*total)*r.seconds;
  tick(Math.ceil(Math.max(0,left)*60)+1);
  assert.ok(w.progress>=(stage+1)/total,r.phases[0]);
}

const { kit, map: id } = SHOULDER_GAME;
test("each host job survives a guest's previous character pick", () => {
  for (const job of kit.jobs) for (const { id: player } of kit.players) {
    const pick = { ...defaultLoadout(kit), job: job.id, player, ready: true };
    const code = encodeLoadout(kit, pick);
    assert.match(code, /^[a-zA-Z0-9_-]{1,40}$/);
    assert.deepEqual(decodeLoadout(kit, code), pick);
  }
  assert.equal(decodeLoadout(kit, "000-8999-109"), null);
});

// Use the generated job and its real solid dimensions, without a 600m world
// or patrols. Translate (don't scale) the site to a small level test field.
const sites = new Map();
async function worksite(t, job, size, pair = false) {
  if (!sites.has(job)) sites.set(job,hd2FieldDocument(3, { job }).mission);
  const mission=sites.get(job);
  const map = { id, fullSight: true, spawn: { x: -8, z: 15 }, width: 100, depth: 410, height: () => 0,
    mission: { ...mission, second: pair ? { ...mission.second, origin:{x:25,z:-20}, objective:{x:25,z:-16} } : undefined, origin: { x: 0, z: 0 }, objective: { x: 0, z: 4 },
      ...(mission.branch && { branch: { x: 19, z: -30 }, warp:{x:0,z:162,angle:Math.PI} }) },
    loot: [], patrols: [], exits: [{ id: "pad", x: 22, z: 20, type: "free" }] };
  assert.equal(mission.job, job);
  if (job === "eldmart") {
    assert.ok(Math.hypot(mission.branch.x - mission.objective.x, mission.branch.z - mission.objective.z) >= 125);
  }
  const world = new WorldQueryRules(map);
  for (const m of [map.mission,map.mission.second]) if (m?.job==="eldmart") {
    const van=vehicleRecord(VEHICLES.porter2,m.origin.x,0,m.origin.z+11,0);
    van.collider=vehicleCollider(van);
    (world.vehicles??=[]).push(van);
    world.dynamic.push(van.collider);
  }
  const players = Array.from({ length: size }, () => ({ session: createKitSession(id, defaultLoadout(kit)) }));
  const sim = createSimulation({ map, world, players, seed: 3 });
  t.after(() => sim.dispose());
  await sim.ready;
  const states = sim.playerStates, { mission: first } = states[0];
  const [w] = first.works;
  const tick = (n = 1) => { for (let i = 0; i < n; i++) sim.step(1 / 60); };
  function go(index, bit, w = first.works[0]) {
    const p = w.points.find(o => o.bit === bit) ?? map.exits[0];
    states[index].player.place(p.x, 0, p.z);
  }
  function press(index) {
    sim.commands[index].active = true;
    sim.commands[index].pressed.add("KeyF");
  }
  tick();
  assert.equal(first.exitReady(first.exits[0]), false);
  first.transmit();
  assert.equal(first.channel, null, "the old relay cannot skip the job");
  function move(index, x, y) {
    const cmd = sim.commands[index];
    cmd.uiBlocked = true;
    Object.assign(cmd.pointer, { x, y });
  }
  function start(index,bit,site=w) {
    sim.commands[index].uiBlocked=false;
    go(index,bit,site); press(index); tick();
    assert.equal(states[index].mission.channel?.workPoint?.bit, bit, "station "+bit);
  }
  function drag(index,x,y,n=2) { move(index,x,y); tick(n); }
  function pull(index,bit,site=w) {
    start(index,bit,site);
    const p=states[index].mission.channel.workPoint;
    const beats = p.strokes ?? 1;
    drag(index,0,-1);
    for (let i=0;i<beats;i++) drag(index,0,i%2 ? -1 : 1,Math.ceil(p.travel*60)+1);
    assert.ok(site.mask & bit);
  }
  function wheel(index,bit,site=w) {
    start(index,bit,site);
    drag(index,0,-1); drag(index,0,1);
    assert.equal(states[index].mission.channel.remaining,1,"jumping across a diameter cannot turn a wheel");
    for(let k=0;k<=48;k++) drag(index,Math.sin(k*Math.PI/12),-Math.cos(k*Math.PI/12),4);
    assert.ok(site.mask & bit);
  }
  function tune(index,bit,site=w) {
    start(index,bit,site);
    const p=states[index].mission.channel.workPoint;
    drag(index,p.targetX,0,68);
    assert.equal(site.mask&bit,0,"bearing alone cannot acquire a higher mast");
    drag(index,p.targetX,p.targetY,64);
    assert.ok(site.mask & bit);
  }
  function balance(index,site=w) {
    start(index,8,site);
    const { dial }=site;
    for(let k=0;k<195 && site.turn<dial.loads.length;k++)
      drag(index,2*dial.loads[site.turn]-1,0,4);
    assert.equal(site.turn,dial.loads.length);
    assert.ok(site.mask & 8);
  }
  function get(index,i) {
    const g=w.cargo.goods[i];
    states[index].player.place(g.x+1.21,0,g.z);
    sim.commands[index].uiBlocked=false;
    press(index); tick(6);
    assert.ok(w.cargo.loads[index]&g.flag, "item "+i);
  }
  function store(index) {
    const {x,z}=w.cargo.dock;
    const load=w.cargo.loads[index], saved=w.cargo.saved;
    assert.ok(load);
    states[index].player.place(x,0,z);
    tick(5);
    assert.equal(w.cargo.loads[index],load,"passing the dock cannot take the player's cargo");
    assert.equal(w.cargo.saved,saved);
    press(index); tick();
    assert.equal(w.cargo.saved,saved,"E starts a handoff, the dock has not received anything");
    tick(Math.ceil(w.cargo.handoff.seconds*60)-1);
    assert.equal(w.cargo.loads[index],load,"the carrier still owns the load until contact");
    tick();
    assert.equal(states[index].mission.channel,null,"combat resumes at contact");
    assert.equal(w.cargo.loads[index],0);
    assert.equal(w.cargo.saved,saved|load);
  }
  function drive(index, untilDeparture = false) {
    const v=world.vehicles[w.cargo.truck], driver=states[index];
    assert.ok(v?.body?.inWorld && !v.deployCall);
    tick(90);
    assert.equal(w.mask & 8,0,"bags in a parked truck are still in town");
    driver.player.place(v.x+1.67,0,v.z+1.41);
    press(index);tick(100);
    assert.ok(driver.player.vehicle===v && v.engineOn);
    driver.input.keys.add("KeyW");
    for(let i=0;i<1400 && v.z<143;i++) {
      tick();
      if (untilDeparture && w.cargo.departed) { driver.input.keys.clear(); return; }
    }
    const c=w.cargo; driver.input.keys.clear(); driver.input.keys.add("KeyS"); for(let i=0;i<260 && v.speed>1;i++) tick();
    driver.input.keys.clear(); driver.input.keys.add("Space"); tick(120);
    assert.ok(c.parked && !(w.mask&8),"truck stopped, no automatic transfer at "+v.z);
    driver.input.keys.clear();press(index);tick(98);
    for(let j=0;j<3;j++) {
      driver.player.place(c.dock.x,0,c.dock.z); press(index);tick(3);
      assert.equal(units(c.loads[index]),6);
      driver.player.place(0,0,158);driver.input.camera={yaw:Math.PI,elevation:0};
      press(index);tick(36);
      assert.ok(c.flights[index] && units(c.sent)===6*j);
      tick(24);
    }
  }
  return { sim,world,w,states,first,tick,go,press,move,start,drag,pull,wheel,tune,balance,get,store,drive };
}

for (const size of [1, 2, 3, 4]) test("statue handoff, overlapping work, two turns and shared exit with " + size, async t => {
  const { sim,w,states,first,tick,go,press,start,drag,pull,get,store }=await worksite(t,"statue",size);
  const guest=size-1;
  go(0,2);press(0);tick(60);
  assert.equal(w.mask,0,"start the cutter first");
  start(0,1);
  tick(75);
  assert.equal(w.mask,0,"holding interact cannot start the cutter");
  drag(0,0,-1);drag(0,0,1,54);drag(0,0,-1,22);
  go(0,2); tick();
  assert.equal(first.channel,null);
  assert.equal(w.points[0].value,0,"aborting before the switch latches releases it");
  pull(guest,1);
  assert.equal(w.mask,1);
  tick(132);
  assert.ok(w.progress>0 && w.progress<.25);
  get(0,0); store(0);
  run(tick,w,0);
  assert.equal(w.progress,.25,"warmed up, still missing wood");
  get(guest,1);store(guest);
  assert.equal(w.mask,33);
  start(0,2);
  drag(0,-.9,-.55,9);drag(0,.9,-.55,9);
  assert.ok(w.points[1].value<.04,"a single snap cannot polish a strip");
  for (const y of [-.55,0,.55]) for(let j=0;j<29;j++) drag(0,j%2 ? .8 : -.8,y,4);
  assert.equal(w.mask,35);
  go(guest,16);press(guest);tick(60);
  assert.equal(states[guest].mission.channel,null,"early input cannot latch the wheel");
  run(tick,w,1);
  assert.equal(w.progress,.5,"cutter waits at the turntable");
  for (let i=0;i<size;i++) { go(i,16);press(i); }
  tick(15);
  assert.equal(states.filter(s=>s.mission.channel).length,1);
  assert.equal(first.channel.remaining,1);
  const circle = (from,to) => {
    for(let i=from;i<=to;i++) drag(0,Math.sin(i*Math.PI/12),-Math.cos(i*Math.PI/12),4);
  };
  circle(0,24);
  const updates=sim.events.records.filter(e=>e.type==="mission.update");
  assert.equal(updates.length,size);
  for(const {values} of updates) {
    const [job]=values.jobs;
    assert.equal(job.crankBy,"player");
    assert.ok(job.crank>.4 && job.crank<.6);
  }
  circle(25,48);
  assert.equal(w.mask,51);
  start(guest,4);
  for (const y of [-.55,0,.55]) for(let j=0;j<29;j++) drag(guest,j%2 ? .8 : -.8,y,4);
  assert.equal(w.mask,55);
  assert.ok(w.progress>.5 && w.progress<.75,"the second cutter pass runs while polishing");
  run(tick,w,2);run(tick,w,3);
  assert.equal(w.progress,1);
  start(guest,8);
  tick(22);
  const cord=states[guest].mission.channel.workPoint;
  assert.ok(!cord.gesture && cord.value>0 && cord.value<1 && !(w.mask & 8));
  tick(16);
  assert.equal(w.mask,63,"a single interaction pulls the cord, no repeated input");
  assert.ok(states.every(s=>!s.session.raid.transmitted),"the curtain is still moving");
  tick(160);
  for(const s of states) {
    go(s.index,0);
    assert.ok(s.session.raid.transmitted);
    assert.ok(s.mission.extractionCommand());
  }
  if (size===4) checkGuests(sim,states,({jobs,transmitted}) => {
    assert.equal(jobs[0].workMask,63);
    assert.ok(transmitted);
  });
});

for (const side of [2,4]) test("water reaches only the selected bed, gate "+side,async t=>{
  const {w,wheel,balance,states,tick,go,press,start,drag}=await worksite(t,"mill",2);
  const {x,z}=w.points[0];
  states[0].combat.grenades.explode({x,y:.4,z});
  tick(60);
  assert.equal(w.mask,0);
  wheel(0,1);
  start(0,6-side);
  const losing=states[0].mission.channel.workPoint;
  for (let k=0;k<=27;k++) drag(0,Math.sin(k*Math.PI/12),-Math.cos(k*Math.PI/12),4);
  assert.ok(losing.value>0 && losing.value<1);
  wheel(1,side);
  tick(); // Slot 0 steps before the operator who just finished the other gate.
  assert.equal(losing.value,0,"the first fully opened gate closes the other gate");
  assert.equal(states[0].mission.channel,null,"free the operator of the other gate");
  assert.ok(w.progress<.5);
  go(0,6-side); press(0); tick();
  assert.equal(states[0].mission.channel,null,"the other branch is now locked");
  go(0,8);press(0);tick();
  assert.equal(states[0].mission.channel,null,"no power yet");
  run(tick,w,0);
  wheel(1,16);
  run(tick,w,1);
  start(1,8);
  drag(1,1,0,100);
  assert.equal(w.turn,0,"passing through rated speed at full throttle cannot connect a feeder");
  drag(1,w.dial.loads[0]*2-1,0,120);
  assert.equal(w.turn,1);
  assert.ok(w.rpm<.3,"the added load pulls shaft speed below the mark");
  press(1); tick();
  assert.equal(w.turn,1,"the first feeder stays connected for the next operator");
  balance(0);
  assert.equal(w.mask,25+side);
  assert.ok(states.every(s=>!s.session.raid.transmitted));
  tick(191);
  assert.ok(states.every(s=>s.session.raid.transmitted));
});

test("two hands cannot steal one bundle, lost cargo returns, alarms are optional",async t=>{
  const {sim,w,states,tick,store,press,drive}=await worksite(t,"eldmart",4);
  const {goods}=w.cargo, [g]=goods;
  for (let i=0;i<2;i++) { states[i].player.place(g.x+(i?1.14:-1.14),0,g.z); press(i); }
  tick(7);
  assert.equal(w.cargo.taken,1);
  assert.equal(w.cargo.loads[0]+w.cargo.loads[1],1);
  assert.ok(w.cargo.alarmAt>0);
  const owner=w.cargo.loads.findIndex(Boolean);
  sim.players[owner].dead=true;
  tick();
  assert.equal(w.cargo.taken,0);
  const runner=states[2];
  runner.player.place(g.x+1.46,0,g.z);
  sim.commands[2].active=true;
  sim.commands[2].keys.add("KeyF");
  tick(180);
  assert.equal(w.cargo.loads[2],1,"standing still cannot empty an aisle");
  for(let i=1;i<6;i++) { runner.player.place(g.x+1.46,0,goods[i].z); tick(6); }
  assert.equal(w.cargo.loads[2],63);
  store(2);
  assert.equal(w.cargo.saved,63);
  assert.equal(w.mask,0);
  // With the first row empty, sweep between the two inner shelves a little
  // off centre. A closer but unreachable packet must not mask the far shelf.
  const [left,right]=[goods[6].x,goods[12].x];
  for(let i=0;i<6;i++) {
    runner.player.place((left+right)/2+.48,0,goods[i].z);
    tick(11);
    assert.equal(units(w.cargo.loads[2]),(i+1)*2);
  }
  store(2);
  assert.equal(units(w.cargo.saved),18);
  drive(3);
  assert.ok(w.mask & w.cargo.bit);
});

test("loading protects the parked truck, a wreck at the depot retains all three bags",async t=>{
  const {sim,w,world,states,tick,get,store,press}=await worksite(t,"eldmart",4);
  const c=w.cargo, v=world.vehicles[c.truck];
  assert.equal(v.spec.hp,800);
  for(let i=0;i<12;i++) get(0,i);
  store(0);
  states[0].player.place(-15,0,-12);
  const [side,,front]=v.spec.seats[0].entry;
  states[2].player.place(v.x+Math.sign(side)*1.65,0,v.z+front);
  press(2); tick(60);
  assert.ok(!v.occupied && !v.boardingPlayer);
  sim.context.run(()=>sim.combat.cover.damage(v.collider,900,"blast"));
  tick();
  assert.equal(v.collider.hp,800);
  states[2].player.place(-10,0,-11);
  for(let i=12;i<18;i++) get(1,i);
  store(1);
  assert.ok(!v.loading && v.bedLoaded && !c.arrived);
  sim.context.run(()=>sim.combat.cover.damage(v.collider,900,"blast"));
  tick(121);
  assert.ok(v.broken && c.parked && !c.arrived);
  const route={}, carry={saved:c.saved,taken:c.taken,truck:c.truck,truckSeat:-1,parked:1,workMask:w.mask,progress:0};
  cargoRoute(w,{x:120,z:0},carry,route,world.vehicles);
  assert.equal(route.first,c.dock);
  assert.match(w.haul,/파손된 짐칸/);
  states[3].player.place(c.dock.x,0,c.dock.z);
  press(3); tick();
  assert.equal(units(c.loads[3]),c.escape.bundle);
  assert.ok(v.broken && !w.finish && !(w.mask&c.bit));
});

test("losing a loaded truck outside the lot resolves the job without granting its completion", async t=>{
  const {sim,w,world,states,first,tick,get,store,drive}=await worksite(t,"eldmart",4);
  for (let i=0;i<18;i++) { get(0,i); if (i===11 || i===17) store(0); }
  drive(1,true);
  assert.ok(w.cargo.departed && !w.cargo.arrived);
  const v=world.vehicles[w.cargo.truck];
  sim.context.run(()=>sim.combat.cover.damage(v.collider,900,"blast"));
  tick(100);
  assert.ok(v.broken && w.failed && !w.finish && !w.cargo.parked);
  assert.equal(first.awaitingReport,false);
  checkGuests(sim,states,({jobs})=>assert.deepEqual([jobs[0].failed,jobs[0].done],[1,0]));
});

for(const size of [1,4]) for(const job of ["eldmart","press","relay"])
test(job+" manual operation with "+size,async t=>{
  const {w,states,tick,go,press,start,drag,move,tune,wheel,pull,get,store,drive}=await worksite(t,job,size);
  const guest=size-1;
  const dispatch=[];
  if(job==="eldmart") for (const s of states) {
    const m=s.mission.mode, cue=m.cue; m.cue=(name,at,radius)=>{
      if (["tool:dispatch","tool:parcel","tool:receipt"].includes(name)) dispatch.push({name,z:at.z});
      cue(name,at,radius);
    };
  }
  if(job==="relay") {
    if(guest) {
      for(const [i,p] of [[0,w.points[0]],[guest,w.points[1]]]) {
        start(i,p.bit); move(i,p.targetX,p.targetY);
      }
      tick(90);
      assert.equal(w.mask,3,"both antennas latch independently");
    } else {
      tune(0,2);
      go(0,8);press(0);tick();
      assert.equal(states[0].mission.channel,null);
      tune(0,1);
    }
    run(tick,w,0);
    pull(guest,8);
    run(tick,w,1);
  } else {
    const scan=index=>{
      const p=states[index].mission.channel.workPoint;
      drag(index,(p.lanes[1]-1)*.65,-1);drag(index,(p.lanes[1]-1)*.65,1,80);
      assert.equal(p.value,0,"only the lit lane can be scanned");
      for (const n of p.lanes) { drag(index,(n-1)*.65,-1);drag(index,(n-1)*.65,1,84); }
    };
    start(guest,2);
    if(guest && job==="press")start(0,1);
    tick(100);
    assert.equal(w.mask,0,"idle time never completes a gesture");
    if(job==="press") {
      drag(guest,-.75,0);
      assert.equal(w.edition%3,0,"the story window previews the line before stamping");
      if(guest) {
        drag(0,-.82,0);
        assert.equal(w.edition,0,"both cases can move independently");
      }
      drag(guest,.8,0);drag(guest,.8,1,60);
      assert.equal(w.mask,2);
      if(!guest) start(0,1);
      drag(0,.9,0);drag(0,.9,1,60);
      assert.equal(w.edition,8);
      run(tick,w,0);
      wheel(guest,4);
      run(tick,w,1);
      pull(0,16);
      assert.equal(w.mask,23,"printing still needs to go on air");
      go(guest,8);press(guest);tick(90);
      assert.equal(w.mask,23,"no broadcast without a physical issue");
      assert.ok(w.progress<1);
      run(tick,w,2);
      assert.equal(w.progress,1);
      assert.equal(w.finish,0,"powering up does not deliver a newspaper");
      get(guest,0);
      tick(82);
      assert.equal(w.finish,0);
      store(guest);
      assert.equal(w.finish,0,"the operator still has to flip the transmitter");
      start(guest,8);tick(17);
      assert.ok(w.points.at(-1).value>0 && w.points.at(-1).value<1);
      tick(16);
    } else {
      scan(guest);
      assert.equal(w.mask,2);
      for(let i=0;i<12;i++) get(0,i);
      assert.equal(w.cargo.alarmAt,undefined);
      assert.equal(units(w.cargo.loads[0]),12);
      store(0);
      assert.equal(w.mask,2);
      for(let i=12;i<18;i++) get(guest,i);
      assert.equal(units(w.cargo.saved),12);
      assert.equal(w.mask,2);
      store(guest);
      assert.equal(units(w.cargo.saved),18);
      drive(guest);
    }
  }
  assert.ok(w.mask & 8);
  assert.ok(states.every(s=>!s.session.raid.transmitted));
  tick(Math.ceil(w.finishSeconds*60)+2);
  assert.ok(states.every(s=>s.session.raid.transmitted));
  if(job==="eldmart") {
    assert.deepEqual(dispatch.map(e=>e.name),["tool:dispatch",...Array(3).fill("tool:parcel"),"tool:receipt"]);
    assert.ok(dispatch.every(e=>e.z===w.cargo.warp.z),"impacts at the gate");
  }
});

for (const size of [1,4]) test("two independent worksites, extraction gated by both, squad size " + size, async t => {
  const { sim, states, first, tick, tune, wheel, balance, pull } = await worksite(t, "relay", size, true);
  const [radio, water] = first.works, other = size-1, relay = kit.jobs.find(row => row.id === "relay");
  assert.equal(relay.work?.revealPatrols, undefined);
  assert.doesNotMatch([relay.brief, ...relay.steps].join(" "), /순찰/);
  assert.equal(water.index,1);
  wheel(other,1,water);
  const began=first.clock;
  tune(0,1);
  assert.equal(water.mask,1);
  assert.equal(radio.mask,1);
  assert.ok(Math.abs(water.progress-(first.clock-began)/water.runs[0].seconds/water.runs.length)<.01,"one clock per site");
  function power() { wheel(other,2,water); run(tick,water,0); wheel(other,16,water); run(tick,water,1); balance(other,water); tick(190); }
  function send() { tune(other,2); run(tick,radio,0); pull(0,8); run(tick,radio,1); tick(135); }
  if (size===4) send(); else power();
  assert.ok(states.every(s => !s.session.raid.transmitted));
  assert.equal(first.exitReady(first.exits[0]),false);
  if (size===4) checkGuests(sim,states,({jobs,transmitted}) => {
    assert.deepEqual(jobs.map(j=>[j.done,j.workMask]),[[1,11],[0,1]]);
    assert.equal(transmitted,0,"every guest receives the patrol report before extraction unlocks");
  });
  if (size===4) power(); else send();
  assert.ok(states.every(s => s.session.raid.transmitted));
});
