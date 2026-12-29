import test from "node:test";
import assert from "node:assert/strict";
import { SHOULDER_GAME } from "../../dist/js/content/games/shoulder.js";
import { WorldQueryRules } from "../../dist/js/rules/game/world-query-rules.js";
import { createSimulation } from "../../dist/js/rules/simulation/create-simulation.js";
import { createKitSession } from "../../dist/js/rules/simulation/kit-session.js";
import { defaultLoadout } from "../../dist/js/rules/simulation/loadout.js";

const { kit, map: id } = SHOULDER_GAME;

test("one TPS portal admits all four together or on separate ticks, including after the host", async t => {
  const dt = 1/60;
  for (const { together, left } of [{ together: true }, { together: false }, { left: true }]) {
    const map = { id: "shoulder-random", spawn: { x: 0, z: 0 }, width: 100, depth: 100,
      height: () => 0, patrols: [], exits: [{ id: "pad", type: "free", name: "귀환 지점", x: 0, z: 0 }] };
    const exits = [];
    const sim = createSimulation({ map, world: new WorldQueryRules(map), seed: 31, players: [{}, {}, {}, {}],
      onExit: index => exits.push(index) });
    t.after(() => sim.dispose());
    await sim.ready;
    const states = sim.playerStates;
    sim.step(dt);
    for (const [i, { player }] of states.entries()) player.place(i * 4, 0, 0);
    const caller = states[left ? 3 : 0].mission;
    if (left) states[3].player.place(0, 0, 0);
    assert.equal(caller.extraction.portal, true);
    caller.extractionCommand().complete();
    for (const [i, { mission, player }] of states.entries()) {
      assert.equal(mission.channel.remaining, 120);
      mission.channel.remaining = .4;
      if (together) player.place((i % 2) * 2 - 1, 0, i < 2 ? 1 : -1);
    }
    if (left) {
      states[3].disconnected = true;
      states[3].session.raid = null;
    }
    const frame = sim.step(dt);
    const openingSound = e => e.type === "audio.play" && e.values.args?.[0] === "tool:dispatch";
    assert.equal(frame.events.filter(openingSound).length, 1);
    if (left) {
      assert.ok(!sim.step(dt).events.some(openingSound));
      continue;
    }
    const opening = frame.events.filter(e => e.type === "mission.update");
    assert.equal(opening.length, 4);
    assert.ok(opening.every(e => e.values.portal > 0 && e.values.portal < 1));
    for (let n = 0; n < 25; ++n) sim.step(dt);
    await Promise.resolve();
    if (!together) {
      assert.deepEqual(exits, [0]);
      const first = states[0].player;
      assert.equal(first.launchSeat,0);
      assert.equal(first.vitals.hurt(2000,false,null,true),0, "a latched rider also ignores burn damage");
      assert.equal(states[0].runtime.canAct,false);
      for (let j=0; j<180; j++) sim.step(dt);
      assert.equal(first.launchSeat,0);
      assert.deepEqual(exits,[0]);
      for (let i = 1; i < 4; i++) {
        states[i].player.place(0, 0, 0);
        sim.step(dt);
        await Promise.resolve();
        assert.equal(exits.length, i + 1);
      }
    }
    assert.deepEqual(exits.sort(), [0, 1, 2, 3]);
    assert.deepEqual(states.map(s=>s.player.launchSeat).sort(), [0, 1, 2, 3]);
  }
});

for (const size of [1,4]) test("first deployment uses the squad flight without spending lives or dropping loadouts " + size, async t => {
  const map = { id, spawn:{x:0,z:0,dive:true,rotation:.43}, width:80, depth:80, height:(x,z)=>size===1?0:.32*z,
    loot:[], patrols:[], exits:[], supportCalls:["reinforce","resupply"] };
  const players = Array.from({length:size}, () => ({session:createKitSession(id,defaultLoadout(kit))}));
  const world = new WorldQueryRules(map);
  const sim = createSimulation({map,world,players,seed:17});
  t.after(()=>sim.dispose());
  await sim.ready;
  const spawns = sim.players.map(p=>({...p.position}));
  const guns = players.map(p=>p.session.equipment.primary.id);
  const { deliveries } = sim;
  sim.step(1/60);
  assert.equal(deliveries.reserves,5*size);
  assert.equal(deliveries.active.length,size);
  for(const row of deliveries.active) {
    assert.ok(row.call.reinforce.dive && row.descent>.99);
    assert.equal(row.call.castSeconds,3);
    assert.equal(row.at.x,spawns[row.owner].x);
    assert.equal(row.at.z,spawns[row.owner].z);
    assert.ok(Math.abs(row.yaw-.43)<.001);
  }
  const packets = sim.events.records.filter(e=>e.type==="support.update");
  assert.equal(packets.length,size);
  for(const {values} of packets) {
    assert.deepEqual(values.b.deliveries.map(p=>p.owner),spawns.map((_,i)=>i));
    assert.equal(values.b.deliveries.filter(p=>p.mine).length,1);
  }
  let frames = 1;
  const emerged = new Set();
  while (sim.playerStates.some(s => s.player.dead || s.player.forced) && frames < 360) {
    sim.step(1/60);
    for (const p of sim.players) if (!p.dead && !emerged.has(p)) {
      const { x,y,z } = p.position;
      assert.ok(Math.abs(y - world.floorHeightAt(x,z)) < .001, "first visible step starts at the lip's height");
      emerged.add(p);
    }
    frames++;
  }
  assert.equal(emerged.size,size);
  assert.ok(Math.abs(frames/60 - 5.7) <= 2/60);
  for (const p of sim.players) {
    assert.ok(Math.abs(p.phase - Math.PI) < .01, "clear the rim with one step");
    assert.ok(!p.moving, "finished stepping before control returns");
  }
  for (let i=0;i<118;i++) sim.step(1/60);
  for(const {player,combat,index,session} of sim.playerStates) {
    assert.ok(!player.dead && !combat.reinforcing && combat.vitals.invulnerable);
    assert.equal(guns[index],session.equipment.primary.id);
    assert.equal(combat.damage.apply({target:player,raw:15}),0);
    assert.equal(combat.vitals.health,100);
  }
  for (let i=0;i<4;i++) sim.step(1/60);
  for (const {player,combat} of sim.playerStates)
    assert.ok(!combat.vitals.invulnerable && combat.damage.apply({target:player,raw:15}) > 0);
  assert.equal(deliveries.reserves,5*size);
});
test("a recall intercepts the live flight without moving or resizing it, or opens under a settled pose", async () => {
  const { Scene, Group, Vector4 } = await import("three");
  const { Ragdolls } = await import("../../dist/js/view/actors/ragdolls.js");
  const { Recall } = await import("../../dist/js/view/combat/warp-gate.js");
  const root = new Group(), actor = { root, dead: true, view: { hide(b) { root.visible = !b; } } };
  root.userData.fallPlane = new Vector4(0,0,0,1);
  const live = [{ root, hold: Infinity, previous:[1,4,2], current:[1.2,4,2] }];
  const ragdolls = Object.assign(Object.create(Ragdolls.prototype), { live, step:.02, alpha:.5 });
  const mode = { ragdolls, map:{}, query:{floorAt:()=>({y:0})}, player:actor, combat:{} };
  const r = new Recall(new Scene(), actor);
  function advance(age) { mode.combat.deathAge = age; r.update(mode, .02, 3); }
  advance(1.86);
  assert.ok(r.air);
  assert.equal(live.length,1);
  const plane = r.gate.position.clone();
  assert.ok(Math.abs(plane.x-4.7)<1e-6);
  assert.ok(plane.y<4);
  for(let i=1;i<25;i++) {
    const row=live[0];
    row.previous = row.current;
    row.current = [1.2+i*.20,4-4.905*(.02*i)**2,2];
    advance(1.86+.02*i);
    assert.ok(r.gate.position.equals(plane));
    assert.deepEqual(root.scale.toArray(),[1,1,1]);
    assert.deepEqual(root.position.toArray(),[0,0,0]);
  }
  assert.ok(r.crossed);
  assert.equal(live.length,1);
  actor.view.diving=true; advance(3);
  assert.ok(!r.gate.visible && root.visible);
  actor.view.diving=false;
  live.length=0;
  root.position.set(2,0,3);
  advance(1.87); advance(2.42);
  assert.deepEqual(r.gate.position.toArray(),[2,.065,3]);
  assert.ok(root.position.y<-.3);
  assert.deepEqual(root.scale.toArray(),[1,1,1]);
  assert.deepEqual([root.position.x,root.position.z],[2,3]);
  r.gate.geometry.dispose(); r.gate.material.dispose();
});

test("an early arrival waits for the whole crew and leaves with the three empty seats", async () => {
  const { Group, Scene, Vector4 } = await import("three");
  const { Recall, drawGate, returnGate } = await import("../../dist/js/view/combat/warp-gate.js");
  const { LaunchRing } = await import("../../dist/js/view/game/homecoming.js");
  const scene = new Scene(), pad = returnGate(scene, 2.6);
  const root = new Group(), plane = root.userData.fallPlane = new Vector4(0,0,0,1);
  const { applyWorkerState } = await import("../../dist/js/view/game/worker-mirror.js");
  const actor = { root, view:{}, model:{ setPose(_id,t,m) { assert.equal(m.dive.time,t); } } };
  const mirror = { snapshot:{}, player:actor, partyById:new Map([[2,actor]]), combat:{} };
  // The local traveller can be the second member. No party weapon view
  // has to be present to see our own step while the other player fights.
  applyWorkerState(mirror, {header:{players:2}, rows:[], state:{
    actors:[], players:[{id:1,extracted:false},{id:2,extracted:true,launchSeat:0}],
  }}, true);
  assert.equal(actor.extracted,true);
  root.position.set(0,0,2.58);
  const ring = new LaunchRing(scene,pad);
  ring.pose(0);
  const r = new Recall(scene,actor,ring);
  const advance = dt => {
    const t=r.exitMotion.dive.time+dt;
    ring.pose(t);
    r.depart(t);
  };
  drawGate(pad, 7, 1);
  r.update({}, .23, 3, pad);
  assert.ok(root.visible && root.position.z < 2.5 && r.exitMotion.dive.stride);
  assert.equal(r.exitMotion.dive.seated,0);
  r.update({}, .28, 3, pad);
  for(let i=0;i<200;++i) r.update({},.1,3,pad);
  assert.equal(r.exitMotion.dive.time,.48);
  assert.ok(ring.seats.every(s=>s.root.visible && s.root.position.y===.54));
  advance(.03);
  assert.ok(r.seat.root.visible && r.exitMotion.dive.seated===1 && r.exitMotion.dive.takeoff);
  assert.equal(r.seat.root.rotation.y, root.rotation.y);
  const rest = root.position.y;
  advance(.15);
  assert.ok(root.position.y < rest, "compress before the throw");
  drawGate(pad, 7.66, 1);
  advance(.18);
  assert.ok(root.position.y > 2 && r.exitMotion.dive.spread < .3, "legs first");
  drawGate(pad, 7.77, 1);
  assert.ok(pad.material.uniforms.receipt.value < .25);
  advance(.35);
  assert.ok(r.exitMotion.dive.spread>.8, "hands follow");
  const airborne = root.position.y;
  assert.ok(airborne>20 && ring.seats.every(seat=>seat.root.position.y>20), "strong initial kick");
  advance(1.5);
  assert.equal(ring.burn,0, "two seconds of unpowered climb");
  const high=root.position.y;
  assert.ok(high>58 && (high-airborne)/1.5 < airborne/.5, "slower on the way to the crest");
  advance(.5);
  const crest=root.position.y;
  assert.ok(crest>high && crest-high<5 && ring.burn===0);
  advance(.4);
  const rise=root.position.y-crest;
  assert.ok(ring.burn===1 && rise>12 && rise<17);
  advance(.4);
  assert.ok(root.position.y-crest>3*rise);
  assert.ok(root.position.distanceTo(r.seat.root.position)<.16 && r.exitMotion.dive.seated===1);
  assert.deepEqual(plane.toArray(), [0,0,0,1], "a seated departure never clips into the gate");
  advance(.81);
  assert.equal(r.seat.root.visible,false);
  assert.ok(ring.seats.every(s=>!s.root.visible));
  ring.dispose();
  assert.ok(!root.visible && pad.visible);
  root.visible = true;
  advance(.01);
  assert.equal(root.visible,false);
  assert.deepEqual(root.scale.toArray(), [1,1,1]);
  for (const item of [pad,r.gate]) { item.geometry.dispose(); item.material.dispose(); }
});

test("only grounded recalls fold cover, including four simultaneous falls with grass bending disabled", async () => {
  const { Scene, Group, Vector3 } = await import("three");
  const { MissionView } = await import("../../dist/js/view/campaign/mission-view.js");
  const { GrassBend } = await import("../../dist/js/engine/render/grass-bend.js");
  const root = new Group(), bend = new GrassBend(root);
  const { grassActorCount, grassHeads, grassTails } = bend.uniforms;
  const players = Array.from({length:4}, (_,i) => {
    const root = new Group();
    root.position.set(i*3, 0, 2);
    return { root, playerIndex:[3,1,2,0][i], dead:true, view:{ hide(hidden) { root.visible = !hidden; } } };
  });
  let tick;
  const mode = { players, player:players[0], render:{ scene:new Scene() },
    query:{ floorAt:()=>({ y:0 }) }, map:{ id, root, minimap:false },
    viewLifecycle:{ add({lateUpdate}) { tick = lateUpdate; } } };
  const view = new MissionView(mode, {});
  const saved = globalThis.document;
  try {
    globalThis.document = { body:{append(){}}, createElement:()=>({dataset:{},remove(){}}) };
    view.initialize(null,[{x:0,z:0}]);
  } finally {
    if (saved === undefined) delete globalThis.document;
    else globalThis.document = saved;
  }
  bend.setEnabled(false);
  view.open = 1; // The main extraction pad is independent of each recovery.
  tick(SHOULDER_GAME.rules.reinforceDelay - 1.16);
  assert.equal(view.launch.seats.length,4);
  for (const seat of view.launch.seats) {
    assert.ok(seat.root.visible);
    assert.ok(seat.root.getWorldDirection(new Vector3()).dot(seat.dock.clone().sub(view.gate.position))>1.27);
  }
  assert.equal(grassActorCount.value, 0);
  tick(.06);
  assert.ok(grassHeads.value[0].w > 0 && grassHeads.value[0].w < 1);
  tick(.21);
  assert.equal(bend.enabled, false);
  assert.equal(grassActorCount.value, 4);
  for (const [i, {gate}] of view.gates.entries()) {
    assert.equal(grassHeads.value[i].x, gate.position.x);
    assert.equal(grassHeads.value[i].w, 1);
    assert.equal(grassTails.value[i].w, -gate.scale.x);
  }
  // Even all four rings and two tyre contacts fit the existing six slots.
  bend.setEnabled(true);
  const at = new Vector3();
  bend.begin(players[0], at);
  bend.press(at, at, 1); bend.press(at, at, 1);
  for (const p of players) bend.offer(p, p.root.position);
  bend.step(.016);
  assert.equal(grassActorCount.value, 6);
  assert.equal(grassHeads.value.length, 6);
  tick(.8);
  assert.ok(grassHeads.value[0].w > 0 && grassHeads.value[0].w < 1);
  tick(.12);
  assert.equal(grassActorCount.value, 0);
  bend.begin(players[0], at);
  bend.step(.016);
  assert.equal(grassActorCount.value, 1);
  assert.equal(grassHeads.value[0].w, 0);
  // A new life can be caught in the air at the same x,z. It must
  // leave the meadow below it alone, and release all contacts on exit.
  bend.setEnabled(false);
  for (const player of players) player.dead = false;
  tick(.01);
  players[0].root.visible = players[0].dead = true;
  mode.ragdolls = { fallPosition(root, at, velocity) {
    velocity?.set(7, 0, 0);
    return at.set(root.position.x, 4, root.position.z);
  } };
  tick(SHOULDER_GAME.rules.reinforceDelay - .98);
  assert.ok(view.recall.air && view.recall.gate.visible);
  assert.equal(grassActorCount.value, 0);
  mode.ragdolls = null;
  players[0].dead = false;
  players[1].root.visible = players[1].dead = true;
  tick(SHOULDER_GAME.rules.reinforceDelay - .84);
  assert.equal(grassActorCount.value, 1);
  view.dispose();
  assert.equal(grassActorCount.value, 0);
});

test("guest draws every landing on its own squad rig even when the guest is first locally", async () => {
  const { Scene, Group } = await import("three");
  const { SupportDeliveriesView } = await import("../../dist/js/view/combat/support-deliveries-view.js");
  const scene = new Scene();
  const players = [3,0,1,2].map(snapshotRow => ({
    snapshotRow, root: new Group(), view: { contactDisc: { visible:true } },
    model: { ragdolled: () => false, setPose() {} },
  }));
  const map = { id, supportCalls:["reinforce"] };
  const view = new SupportDeliveriesView({ ai:{map,players} }, scene);
  const drops = players.map(({snapshotRow:i})=>({
    slot:i, owner:i, mine:i===3, at:{x:i*4,y:2,z:0}, descent:.8, yaw:0, stood:0,
  }));
  view.update(drops);
  view.present();
  for (const p of players) {
    assert.equal(p.root.position.x,p.snapshotRow*4);
    assert.ok(p.view.diving && p.root.position.y>2 && !p.view.contactDisc.visible);
    assert.ok(!view.slots[p.snapshotRow].pod);
  }
  for (const d of drops) { d.descent = 0; d.stood = .5; }
  view.update(drops);
  view.present();
  for (const {root,snapshotRow} of players) {
    const dive = view.slots[snapshotRow].dive;
    assert.ok(dive.rim.visible && !dive.trail.visible);
    assert.ok(root.position.y<1.3);
    assert.equal(root.scale.x,1);
  }
  view.update([]);
  assert.ok(players.every(p => !p.view.diving && p.view.contactDisc.visible && !p.root.rotation.x));
  view.dispose();
  assert.equal(scene.children.length,0);
});
