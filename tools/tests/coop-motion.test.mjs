import assert from "node:assert/strict";
import { test } from "node:test";
import { ACTOR_ROW, POSE_NAMES } from "../../dist/js/rules/simulation/actor-snapshot.js";
import { createFrameInput } from "../../dist/js/rules/simulation/frame-input.js";
import { PlayerInput } from "../../dist/js/rules/simulation/player-input.js";
import { CoopSnapshot } from "../../dist/js/rules/simulation/coop-snapshot.js";
import { CoopFrames } from "../../dist/js/rules/simulation/coop-frames.js";
import { CoopWire } from "../../dist/js/rules/simulation/coop-wire.js";
import { poseView } from "../../dist/js/rules/simulation/view-events.js";
import { createSimulation } from "../../dist/js/rules/simulation/create-simulation.js";
import { WorldQueryRules } from "../../dist/js/rules/game/world-query-rules.js";
import { EMOTES } from "../../dist/js/content/anim/chibi-humanoid.js";
import { CoopInput } from "../../dist/js/rules/simulation/coop-input.js";
import { MovementPrediction, VehicleMotion } from "../../dist/js/view/net/coop-prediction.js";
import { CoopReplica } from "../../dist/js/view/net/coop-replica.js";
import { RtcTransport } from "../../dist/js/engine/net/rtc-transport.js";
import { MissionView } from "../../dist/js/view/campaign/mission-view.js";
import { createKitSession } from "../../dist/js/rules/simulation/kit-session.js";
import { dt, loadoutWith } from "./lib/field-raid.mjs";
import { duel } from "./lib/tps-unit.mjs";

test("one selected gesture fits the ordinary input and pose fields", () => {
  const tx = new CoopInput(), rx = new CoopInput(), input = tx.record;
  input.frame = createFrameInput();
  for (const { id, slot } of EMOTES) {
    input.pressed.clear();
    input.pressed.add(id);
    rx.read(tx.encode(input, slot + 1), tx.length);
    assert.equal(tx.length, slot ? 91 : 347);
    assert.deepEqual([...rx.record.pressed], [id]);
    assert.ok(POSE_NAMES.includes(id));
    rx.record.endFrame();
  }
});

test("a guest's stock checks on contact for everyone, a miss passes through on the same clock", async t => {
  const players = Array.from({ length: 3 }, () => ({ session: createKitSession("shoulder-random", loadoutWith("carbine")) }));
  const { sim, enemy } = await duel(t, "trooper", 0, 1.2, { players });
  const attacker = sim.playerStates[1];
  for (const { player, index } of sim.playerStates) player.place(index === 1 ? 0 : 8 + index, 0, 0);
  sim.ai.freeze(enemy, true);
  const frames = new CoopFrames(sim), wires = players.map(() => new CoopWire()), received = players.map(() => []);
  const send = ({ index, buffer, size }) => {
    const bytes = new Uint8Array(buffer);
    if (bytes[0] === 1)
      for (const { type, actor, values } of wires[index].decode(bytes, size).events)
        if (type === "melee.strike") received[index].push([actor, values.contact]);
    frames.release(index, buffer);
  };
  let i = 0;
  const step = () => { sim.step(dt); frames.tick(++i, dt, [], send); };
  frames.tick(i, 0, [], send);
  attacker.input.active = true;
  for (let j = 0; j < 60; ++j) step();
  const phases = [];
  for (const z of [0, -5]) {
    attacker.player.place(0, z, 0);
    attacker.input.pressed.add("KeyV");
    step();
    const strike = attacker.combat.melee.strike;
    for (let j = 0; j < Math.ceil(strike.land / dt) + 1; ++j) step();
    phases.push(attacker.player.snapshotPose.upper.strikePhase);
    for (let j = 0; j < 25; ++j) step();
    assert.equal(attacker.player.snapshotPose.upper.strikePhase, undefined);
  }
  for (const contacts of received.slice(1)) assert.deepEqual(contacts,
    [[attacker.player.eventActor, true], [attacker.player.eventActor, false]]);
  assert.ok(phases[0] < 1.02 && phases[1] > 1.06, phases.join(", "));
});

test("three guests share one field update while their private vitals and queues remain independent", async t => {
  const map = { id: "test", spawn: { x: 0, z: 0 }, fullSight: true, width: 100, depth: 100,
    height: () => 0, patrols: [], exits: [], loot: [] };
  const sim = createSimulation({ map, world: new WorldQueryRules(map), players: [{}, {}, {}, {}] });
  t.after(() => sim.dispose());
  await sim.ready;
  const frames = new CoopFrames(sim), wires = frames.guests.map(g => g && new CoopWire());
  const seen = [], hands = [];
  const post = ({ index, buffer, size }) => {
    const bytes = new Uint8Array(buffer,0,size);
    if (bytes[0] === 1) {
      const state = wires[index].decode(bytes,size).state;
      seen[index] = [state.vitals.health, state.actors[0].yaw];
      const pose = state.players[0].hands;
      hands[index] = [pose.action, pose.clipTime, pose.gunPose?.shot];
    }
    frames.release(index,buffer);
  };
  for (const p of sim.playerStates) p.combat.vitals.health = 50+p.index;
  sim.players[0].yaw = 1;
  poseView(sim.players[0], "ready", 0, { action: "reloadTwoHands", clipUpper: true, clipTime: .42, gunPose: { shot: .065 } });
  frames.tick(0,0,[],post);
  assert.deepEqual(seen.slice(1), [[51,1],[52,1],[53,1]]);
  for (const pose of hands.slice(1)) assert.deepEqual(pose, ["reloadTwoHands", .42, .065]);
  const [_,a,b,c]=frames.guests;
  assert.equal(b.display.state.resources,c.display.state.resources);
  assert.equal(a.display.state.actors,b.display.state.actors);
  sim.players[0].yaw = 2;
  poseView(sim.players[0], "ready", 0, { action: "punch", clipTime: .14 });
  sim.playerStates[2].combat.vitals.health = 34;
  frames.tick(1,.05,[0,null,1,1],post);
  assert.deepEqual(seen.slice(1), [[51,1],[34,2],[53,2]]);
  frames.tick(2,.05,[0,2,2,2],post);
  assert.deepEqual(seen.slice(1), [[51,2],[34,2],[53,2]]);
  for (const pose of hands.slice(1)) assert.deepEqual(pose, [undefined, undefined, undefined]);
});

test("a queued guest keeps fresh positions and acks without missing one-off actions or slowing peers", async t => {
  const map = { id: "test", spawn: { x: 0, z: 0 }, fullSight: true, width: 100, depth: 100,
    height: () => 0, patrols: [], exits: [], loot: [] };
  const sim = createSimulation({ map, world: new WorldQueryRules(map), players: [{}, {}, {}, {}] });
  t.after(() => sim.dispose());
  await sim.ready;
  const frames = new CoopFrames(sim), wire = new CoopWire(), snap = new CoopSnapshot();
  const rows = new Float64Array(sim.snapshot.data.length), buffer = new Uint8Array(65536);
  const updates = [0, 0, 0, 0], acks = [], actions = [];
  const send = p => {
    buffer.set(new Uint8Array(p.buffer, 0, p.size));
    if (buffer[0] === 1) {
      updates[p.index]++;
      if (p.index === 1) for (const e of wire.decode(buffer, p.size).events)
        if (e.type === "game.say") actions.push(e.values.text);
    } else if (p.index === 1) {
      assert.ok(snap.decode(buffer, p.size, rows, sim.snapshot.header.revision));
      acks.push(snap.ack);
    }
    frames.release(p.index, p.buffer);
  };
  frames.tick(0, 0, [], send);
  for (let i = 1; i <= 3; i++) {
    sim.events.clear();
    sim.events.emit("game.say", "game", { text: String(i) });
    frames.tick(i, .05, [0, i, i, i], send, 1 << 1);
  }
  assert.deepEqual(updates, [0, 2, 4, 4]);
  assert.deepEqual(actions, ["1", "2", "3"]);
  assert.deepEqual(acks, [0, 1, 2, 3]);
  sim.snapshot.header.revision++;
  frames.tick(4, .05, [0, 4, 4, 4], send, 1 << 1);
  assert.equal(wire.frame, 4);
  assert.equal(snap.baseFrame, 4);
  sim.events.clear();
  for (let i = 1; i <= 40; i++) {
    const renderFrame = 4 + Math.round(i * 144 / 20);
    frames.tick(renderFrame, .05, [], send);
    assert.equal(snap.baseFrame, i < 40 ? 4 : renderFrame, "a 144 Hz host renews after 40 snapshots");
  }
});

test("whole combat updates compress for a supporting guest, keeping the receive buffer and plain framing", () => {
  const payload = Uint8Array.from({ length: 66000 }, (_, i) => i % 97);
  const seen = [], tags = [];
  const rx = Object.assign(Object.create(RtcTransport.prototype), {
    receive: new Uint8Array(66000), count: { reliableIn: 0 }, canInflate: true,
    hooks: { onReliable(bytes, size) { assert.equal(bytes, rx.receive); seen.push(bytes.slice(0, size)); } },
  });
  const tx = Object.assign(Object.create(RtcTransport.prototype), {
    open: true, sendBuffer: new Uint8Array(16001), count: { reliableOut: 0 },
    reliable: { bufferedAmount: 0, send(bytes) { tags.push(bytes[0]); rx.receiveReliable(bytes.slice().buffer); } },
  });
  assert.ok(tx.sendReliable(payload, 2100));
  tx.deflate = true;
  for (const n of [96, 2100, 16000, 24000, 66000, 2600]) assert.ok(tx.sendReliable(payload, n));
  assert.deepEqual(tags, [1, 1, 2, 2, 2, 0, 0, 0, 0, 1, 2]);
  assert.deepEqual(seen, [2100, 96, 2100, 16000, 24000, 66000, 2600].map(n => payload.slice(0, n)));
  assert.equal(tx.count.reliableOut, rx.count.reliableIn);
  assert.ok(tx.count.reliableOut < 71000);
  rx.receiveReliable(Uint8Array.of(0, 1).buffer);
  assert.throws(() => rx.receiveReliable(Uint8Array.of(2, 1).buffer));
});

test("latency follows the selected ICE route without stale or overlapping readings", async () => {
  const stats = new Map([
    ["old", { type: "candidate-pair", state: "succeeded", nominated: true, currentRoundTripTime: .170, localCandidateId: "direct" }],
    ["direct", { type: "local-candidate", candidateType: "host", protocol: "udp" }],
    ["transport", { type: "transport", selectedCandidatePairId: "new" }],
    ["new", { type: "candidate-pair", currentRoundTripTime: .112, localCandidateId: "turn" }],
    ["turn", { type: "local-candidate", candidateType: "relay", protocol: "udp", relayProtocol: "tcp" }],
  ]);
  let reads = 0;
  const rtc = Object.create(RtcTransport.prototype);
  rtc.connection = { getStats: async () => { reads++; return stats; } };
  await Promise.all([rtc.sampleLatency(), rtc.sampleLatency()]);
  assert.equal(reads, 1);
  assert.equal(rtc.rttMs, 112);
  assert.deepEqual([rtc.relayed, rtc.protocol], [true, "TCP"]);
  stats.delete("new");
  await rtc.sampleLatency();
  assert.equal(rtc.rttMs, null);
  stats.delete("transport");
  await rtc.sampleLatency();
  assert.equal(rtc.rttMs, 170);
  assert.deepEqual([rtc.relayed, rtc.protocol], [false, "UDP"]);
  rtc.connection.getStats = async () => { throw new Error("disconnected"); };
  await rtc.sampleLatency();
  assert.equal(rtc.rttMs, null);
  assert.equal(rtc.protocol, "");
});

test("the worksite reuses frame values after their event buffer has returned to the pool", () => {
  let angle;
  const site = { workUpdate: (time, mask, turn, progress, pose) => { angle = turn + pose.crank; } };
  const view = new MissionView({ worker: { playerIndex: 2 }, map: { worksites: { workshop: site } } }, {});
  const w = { index: 0, key: "workshop", objective: {x:0, z:0}, points: [{motion:"crank"}], station: { row: {} }, other: { row: {} } };
  view.works = [w];
  const p = { workMask: 7, turn: 2, progress: 1, crank: 0, done: 1 };
  view.updateWork(w, { clock: 0, jobs: [p] });
  p.crank = .4;
  view.updateWork(w, { clock: .05, jobs: [p] });
  p.crank = 0;
  view.drawWork(.025);
  assert.equal(angle, 2.2);
  view.drawWork(.025);
  assert.equal(angle, 2.4);
  p.turn++;
  view.updateWork(w, { clock: .1, jobs: [p] });
  assert.equal(angle, 3);
});

test("a carried parcel keeps moving across a missed snapshot but its delivery stays authoritative", () => {
  const frames=[];
  const site={workUpdate(){}, moveGoods(time,p){frames.push([time,p.load2,p.sent]);}};
  const view=new MissionView({worker:{playerIndex:2},query:{vehicles:[]},map:{worksites:{yard:site}}},{});
  const w={index:0,key:"yard",objective:{x:0,z:0},points:[],station:{row:{}},other:{row:{}},cargo:{bit:8,dock:{},escape:{}}};
  view.works=[w];
  const p={workMask:8,turn:1,progress:1,done:1,load2:63,carrier2:"guest",sent:0};
  view.updateWork(w,{clock:1,jobs:[p]});
  view.updateWork(w,{clock:1.05,jobs:[p]});
  for(let i=0;i<9;i++) view.drawWork(1/60);
  assert.equal(frames.length,10);
  assert.ok(frames.every(([t,n,b],i)=> n===63 && b===0 && (!i || t>frames[i-1][0])));
  assert.ok(frames.at(-1)[0]<=1.17);
  view.updateWork(w,{clock:1.2,jobs:[{...p,load2:0,sent:63}]});
  view.drawWork(1/60);
  assert.deepEqual(frames.at(-1).slice(1),[0,63]);
});

test("fresh movement skips losses without overtaking a trigger, its release or a new projection", () => {
  const tx = new CoopInput(), rx = new CoopInput(), input = tx.record;
  input.frame = createFrameInput();
  input.active = true;
  const send = n => {
    input.frame.world.elements[12] = n;
    input.camera.elevation = n / 16;
    return tx.encode(input, n, true).slice();
  };
  const read = b => rx.read(b, b.length, b.length === tx.motion.length);
  const initial = send(1), first = send(2);
  assert.equal(read(first), false);
  assert.ok(read(initial));
  assert.ok(read(send(3)));
  assert.equal(read(first), false);
  assert.equal(rx.record.frame.world.elements[12], 3);
  input.pressed.add("KeyF"); input.buttons.add(0); input.clicks.push({ button: 0 });
  const press = send(4);
  input.endFrame();
  const held = send(5);
  assert.equal(read(held), false);
  assert.ok(read(press));
  assert.ok(read(send(6)));
  assert.equal(rx.record.clicks.length, 1);
  assert.ok(rx.record.interact && rx.record.buttons.has(0));
  rx.endFrame();
  input.buttons.clear();
  const release = send(7);
  assert.equal(release.length, tx.bytes.length);
  assert.ok(read(release));
  assert.equal(read(held), false);
  assert.ok(!rx.record.interact && !rx.record.buttons.size && !rx.record.clicks.length);
  input.frame.projection.elements[0] = 4;
  const zoom = send(8);
  assert.equal(zoom.length, tx.bytes.length);
  assert.equal(read(send(9)), false);
  assert.ok(read(zoom));
  assert.ok(read(send(10)));
  assert.equal(rx.record.frame.projection.elements[0], 4);
  assert.equal(rx.record.camera.elevation, 10 / 16);
  assert.equal(send(28).length, tx.bytes.length);
});

test("zoom during movement carries both lens matrices even when the last zoom datagram is lost", () => {
  const tx = new CoopInput(), rx = new CoopInput(), input = tx.record;
  input.frame = createFrameInput();
  input.active = true;
  const send = seq => tx.encode(input, seq, 2).slice();
  const read = p => rx.read(p, p.length, p.length !== tx.bytes.length);
  assert.ok(read(send(1)));
  assert.equal(send(2).length, tx.motion.length);
  input.frame.projection.elements[0] = 4;
  input.frame.inverseProjection.elements[0] = .25;
  const lost = send(3);
  assert.equal(lost.length, tx.withProjection.length);
  const held = send(4);
  assert.ok(read(held));
  assert.equal(rx.record.frame.projection.elements[0], 4);
  assert.equal(rx.record.frame.inverseProjection.elements[0], .25);
  assert.equal(read(lost), false);
  input.buttons.add(0);
  const press = send(5);
  assert.equal(press.length, tx.bytes.length);
  assert.equal(read(send(6)), false);
  assert.ok(read(press));
  assert.equal(send(7).length, tx.motion.length);
  for (let seq = 8; seq <= 80; seq++) {
    const datagram = tx.encode(input, seq, 2, seq - 7);
    assert.equal(datagram, tx.motion);
    if (seq % 3) assert.ok(read(datagram));
  }
  assert.equal(tx.encode(input, 81, 2, 61), tx.bytes, "a stalled stream still refreshes before the window closes");
});

test("reinforcements and departures do not reset the whole interpolation window", () => {
  const sender = new CoopSnapshot(), w = ACTOR_ROW.length;
  const guest = Object.assign(Object.create(CoopReplica.prototype), {
    first: 0, head: 0, packet: {}, wire: {}, snapshot: new CoopSnapshot(),
    samples: Array.from({ length: 6 }, () => ({ rows: new Float64Array(w * 4) })),
  });
  function arrive(frame, revision, locations) {
    const ids = Object.keys(locations), rows = new Float64Array(ids.length * w);
    guest.packet.header = { revision, ids };
    ids.forEach((id, i) => { rows[i * w] = locations[id]; });
    guest.acceptSnapshot(sender.bytes, sender.encode(rows, frame, revision, 0, true));
  }
  arrive(1, 1, { p: 1, b: 40, c: 90 });
  arrive(2, 1, { p: 2, b: 41, c: 89 });
  arrive(3, 2, { p: 3, a: -10, b: 42, c: 88 });
  const xs = (n, count) => Array.from({ length: count }, (_, i) => guest.samples[n].rows[i * w]);
  assert.equal(guest.first, 0);
  assert.deepEqual(xs(1, 4), [2, -10, 41, 89]);
  arrive(4, 3, { p: 4, c: 87 });
  assert.equal(guest.first, 0);
  assert.deepEqual(xs(0, 2), [1, 90]);
  assert.deepEqual(xs(2, 2), [3, 88]);
});

test("a 144 Hz guest walks every draw but only submits 40 inputs a second", () => {
  const prediction = new MovementPrediction(), input = new PlayerInput(), sent = [];
  input.frame = Object.assign(createFrameInput(), { width: 1920, height: 1080 });
  input.active = true; input.keys.add("KeyD");
  const mode = {
    input, player: { snapshotRow: 0, stamina: 100 }, map: { id: "shoulder-random" },
    ai: { enemies: [] }, render: { yaw: 0 }, session: { weight: 10, carryLimit: 25 },
    combat: { active: { instance: { kind: "carbine" } } },
    query: { resolveMove: (p, dx, dz) => ({ x: p.x + dx, y: p.y, z: p.z + dz }) },
  };
  const guest = Object.assign(Object.create(CoopReplica.prototype), {
    mode, prediction, sendCredit: 0, sequence: 0, snapshot: { ack: 0 }, capture: () => input,
    input: { bytes: [], encode: (_, seq) => seq },
    peer: { sendReliable(seq) { sent.push(seq); return true; } },
  });
  const draw = new Float64Array(ACTOR_ROW.length), authority = draw.slice();
  authority[ACTOR_ROW.alive] = 1;
  prediction.reconcile(mode, authority, 0);
  const dt = 1 / 144;
  for (let i = 1; i <= 288; i++) {
    const x = draw[0];
    guest.sendInput(dt);
    if (i % 7 === 0) {
      guest.snapshot.ack = guest.sequence;
      for (let j = prediction.tail; j < prediction.head; j++) {
        const move = prediction.history[j];
        if (move.seq <= guest.sequence) authority[0] += move.dx;
      }
      prediction.reconcile(mode, authority, guest.sequence);
    }
    prediction.display(draw, 0, dt, mode);
    if (i > 144) assert.ok(Math.abs((draw[0] - x) / dt - 3.25 * .85) < .001, String((draw[0] - x) / dt));
  }
  assert.ok(sent.length >= 79 && sent.length <= 80);
  assert.ok(prediction.head >= sent.length && prediction.head <= sent.length + 1);

  // Keep D held through both raw 144 Hz draws and 40 Hz packet boundaries.
  // A work wheel owns that key until the first capture after letting go.
  mode.mission = { view: { tool: {} } };
  const parked = prediction.position.x;
  for (let j = 0; j < 12; j++) guest.sendInput(dt);
  mode.mission.view.tool = null;
  input.working = true;
  guest.sendInput(dt);
  assert.equal(prediction.position.x, parked);
  input.working = false;
  // Automatic handoffs do not open the wheel but the host has taken
  // ownership of the stance. Never predict a step off the loading point.
  mode.player.operating = true;
  for (let j = 0; j < 100; j++) {
    if (j%7===0) guest.snapshot.ack=guest.sequence;
    guest.sendInput(dt);
  }
  assert.equal(prediction.position.x, parked);
  mode.player.operating = false;
  guest.sendInput(dt);
  assert.ok(prediction.position.x > parked);
});

test("guest wheel travel and chassis height share the last airborne sample and rebound", () => {
  const car = { spec: { wheels: [{}, {}] }, carried: true, x: 0, z: 0, y: .4,
    pitch: 0, roll: 0, yaw: 0, lifts: [-.05, -.05], speed: 0, steer: 0 };
  const motion = new VehicleMotion(car, 5), query = { poseVehicleView() {} };
  motion.push(car, 0);
  car.y = .05; car.carried = false; car.impact = .3; car.shakeTime = 0;
  motion.push(car, 50);
  car.y = -.09; car.lifts.fill(.09); car.impact = .1; car.shakeTime = .05;
  motion.push(car, 100);
  motion.display(query, 25);
  const pose = car.displayPose;
  assert.ok(pose.carried && Math.abs(pose.y - .225) < 1e-6);
  assert.equal(pose.impact, 0);
  for (const time of [50, 75, 100]) {
    motion.display(query, time);
    assert.ok(!pose.carried && Math.abs(pose.y + pose.lifts[0]) < 1e-6);
    assert.ok(Math.abs(pose.impact - (.3 - .004 * (time - 50))) < 1e-6);
    assert.equal(pose.shakeTime, (time - 50) / 1000);
    assert.equal(car.y, -.09);
    assert.deepEqual(car.lifts, [.09, .09]);
  }
});
