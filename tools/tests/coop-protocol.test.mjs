import assert from "node:assert/strict";
import { test } from "node:test";
import { CoopSnapshot } from "../../dist/js/rules/simulation/coop-snapshot.js";
import { ACTOR_ROW } from "../../dist/js/rules/simulation/actor-snapshot.js";
import { CoopWire } from "../../dist/js/rules/simulation/coop-wire.js";
import { PartyEffects, viewActor } from "../../dist/js/rules/simulation/coop-frames.js";
import { VehicleMotion } from "../../dist/js/view/net/coop-prediction.js";
import { Room } from "../../server/signal/rooms.mjs";
import { CoopRoom } from "../../dist/js/view/net/coop-room.js";
import { CoopAuthority } from "../../dist/js/view/net/coop-authority.js";
import { CoopReplica } from "../../dist/js/view/net/coop-replica.js";
import { CoopInput, HELLO, READY } from "../../dist/js/rules/simulation/coop-input.js";
import { createFrameInput } from "../../dist/js/rules/simulation/frame-input.js";
import { CoverSystem } from "../../dist/js/rules/combat/cover.js";
import { ViewEvents } from "../../dist/js/rules/simulation/view-events.js";

test("four players share walls but only see their own changes of proximity", () => {
  const events = new ViewEvents();
  const players = Array.from({ length: 4 }, (_, i) => ({
    events, eventActor: i ? "combat:" + i : "combat", player: { position: { x: i === 2 ? 0 : 12, z: 0 } },
  }));
  const wall = { kind: "cover", x: 0, z: 0, angle: 0, w: 2, d: 1 };
  const cover = new CoverSystem({ records: [wall] }, null, players[0]);
  for (let i = 0; i < 660; i++) for (const p of players) cover.markNear(p);
  assert.equal(events.records.length, 1);
  assert.equal(events.records[0].values.b, true);
  assert.deepEqual(players.map((_, i) => viewActor(events.records[0], i)), [null, null, "combat", null]);
  cover.disable(wall);
  for (const p of players) cover.markNear(p);
  assert.deepEqual(events.records.map(e => e.type), ["cover.mark", "cover.hide", "cover.mark"]);
  assert.ok(players.every((_, i) => viewActor(events.records[1], i) === "combat"));
  assert.equal(events.records[2].values.b, false);
});

test("the ordered channel uses the encoded size even for a long backlog", () => {
  const send = new CoopWire(), receive = new CoopWire();
  const values = new Float64Array(396545);
  values[390000] = 2.5;
  const size = send.encode({ values }, 1);
  assert.ok(size > values.length && size < 400000);
  assert.equal(receive.decode(send.bytes, size).values[390000], 2.5);
  values.fill(1.5);
  assert.equal(send.encode({ values }, 2), 0, "a real overflow only rejects the affected peer");
});

test("support input and cooldown stay local while guests receive remote cast visuals", () => {
  assert.equal(viewActor({ actor: "combat", type: "support.update" }, 1), null);
  assert.equal(viewActor({ actor: "combat:1", type: "support.update" }, 1), "combat");
  for (const i of [0, 1, 2, 3]) {
    assert.equal(viewActor({ actor: "combat:2", type: "weapon.sentryShot" }, i), "combat");
    assert.equal(viewActor({ actor: "combat:2", type: "weapon.update" }, i), i === 2 ? "combat" : null);
  }
  const effects = new PartyEffects();
  const menu = (actor, key, casts) => ({ actor, type: "support.update",
    values: { a: 1 / 60, b: { key, casts, fleets: [], live: casts.map(c => c.id) } } });
  const host = menu("combat", "truckDrop", [{ id: 10 }]), guest = menu("combat:1", "eagleStrafe", []);
  const original = structuredClone([host, guest]);
  const one = effects.collect([host, guest]);
  assert.equal(one[1].values.b.key, "eagleStrafe");
  assert.deepEqual(one[1].values.b.casts, [{ id: 10 }]);
  assert.deepEqual([host, guest], original);
  guest.values.b.casts.push({ id: 11 });
  guest.values.b.live.push(11);
  guest.values.b.fleets.push({ id: 14 });
  const events = [];
  for (const input of [guest, host]) {
    const actor = input.actor;
    events.push(input, { actor, type: "grenade.draw", values: { live: [actor] } },
      { actor, type: "fire.update", values: { a: [actor] } },
      { actor, type: "tracer.update" }, { actor, type: "grenade.effects" });
  }
  const both = effects.collect(events);
  for (const type of ["grenade.draw", "fire.update", "tracer.update", "grenade.effects"])
    assert.equal(both.filter(e => e.type === type).length, 1);
  for (const e of both.filter(e => e.type === "support.update")) {
    assert.deepEqual(e.values.b.live, [11, 10]);
    assert.deepEqual(e.values.b.fleets, [{ id: 14 }]);
    assert.equal(e.values.b.key, e.actor === "combat" ? "truckDrop" : "eagleStrafe");
  }
  assert.deepEqual(both.find(e => e.type === "grenade.draw").values.live, ["combat:1", "combat"]);
  assert.deepEqual(both.find(e => e.type === "fire.update").values.a, ["combat:1", "combat"]);
  assert.deepEqual(effects.collect([menu("combat", null, [])])[0].values.b.live, []);
});

test("a guest draws the chassis, door and turret together without moving the authoritative collider", () => {
  const v = { spec: { doors: [{}] }, doors: [0], x: 0, y: 1, z: 0, yaw: 3, pitch: .1, roll: 0, speed: 14, steer: 0, aimYaw: -3 };
  const samples = new VehicleMotion(v, 6), query = { poseVehicleView(car, pose) { assert.equal(car, v); assert.equal(pose, v.displayPose); } };
  samples.push(v, 0);
  v.x = 1; v.yaw = -3; v.aimYaw = 3; v.doors[0] = 1;
  samples.push(v, 50);
  samples.display(query, 25);
  assert.equal(v.x, 1);
  assert.equal(v.displayPose.x, .5);
  assert.equal(v.displayPose.doors[0], .5);
  assert.equal(v.doors[0], 1);
  assert.equal(v.displayPose.yaw, Math.PI);
  assert.equal(v.displayPose.aimYaw, -Math.PI);
  v.occupied = true; v.x = 2;
  samples.push(v, 100);
  samples.display(query, 75);
  assert.equal(v.displayPose.x, 2);
  v.x = 85;
  samples.push(v, 150);
  samples.display(query, 125);
  assert.equal(v.displayPose.x, 85);
});

test("unreliable actor deltas survive loss and reorder", () => {
  const send = new CoopSnapshot(), receive = new CoopSnapshot();
  const current = new Float64Array(ACTOR_ROW.length), decoded = new Float64Array(ACTOR_ROW.length);
  let size = send.encode(current, 10, 2, 4, true);
  assert.ok(receive.decode(send.bytes, size, decoded, 2));
  current[2] = 32.45;
  size = send.encode(current, 11, 2, 5, false);
  const lost = send.bytes.slice(0, size);
  current[0] = -73.95;
  size = send.encode(current, 12, 2, 6, false);
  assert.ok(receive.decode(send.bytes, size, decoded, 2));
  assert.equal(decoded[0], -73.95);
  assert.equal(decoded[2], 32.45);
  // A column past the third byte of the delta mask (the hit sway's).
  current[ACTOR_ROW.swayTilt] = .123;
  size = send.encode(current, 13, 2, 6, false);
  assert.ok(receive.decode(send.bytes, size, decoded, 2));
  assert.equal(decoded[ACTOR_ROW.swayTilt], .123);
  assert.equal(receive.ack, 6);
  assert.equal(receive.decode(lost, lost.length, decoded, 2), false);
  current[2] = -24;
  send.encode(current, 14, 2, 6, true);
  size = send.encode(current, 15, 2, 7, false);
  assert.equal(receive.decode(send.bytes, size, decoded, 2), false, "await named reliable base");
});

test("reliable state deltas retain unchanged fields and preserve an event's values", () => {
  const send = new CoopWire(), receive = new CoopWire(), bytes = new Uint8Array(65536);
  const payload = { player: "참가자", pose: { x: 189.32, z: -24.1 }, event: null, ammo: 8 };
  const transfer = frame => {
    const length = send.encode(payload, frame);
    bytes.set(send.bytes);
    return receive.decode(bytes, length);
  };
  assert.deepEqual(transfer(1), payload);
  payload.pose.x = -0.125;
  payload.event = ["shot", 809876, false];
  assert.deepEqual(transfer(2), payload);
  assert.equal(receive.frame, 2);
  payload.event = null;
  delete payload.ammo;
  assert.deepEqual(transfer(3), payload);
});

test("rooms enforce host identity, weapon picks, roster and closed raids", async () => {
  const room = new Room();
  const call = (op, fields = {}) => room.fetch(new Request("https://local", {
    method: "POST", body: JSON.stringify({ op, ...fields }),
  }));
  assert.equal((await call("join")).status, 409);
  const host = await (await call("create")).json();
  const guest = await (await call("join")).json();
  const raid = { map: "fixture", seed: 112358, roster: [0, 1] };
  assert.equal((await call("start", { ...host, ...raid })).status, 409);
  await call("pick", { ...host, pick: "pistol" });
  await call("pick", { ...guest, pick: "carbine" });
  assert.equal((await call("start", { ...guest, ...raid })).status, 409);
  assert.equal((await call("start", { ...host, ...raid })).status, 200);
  assert.notEqual((await call("pick", { ...guest, pick: "smg" })).status, 200, "no changes once started");
  assert.equal((await call("join")).status, 409);
  // Changing ICE credentials must not recreate or unlock the party.
  const offer = { type: "offer", sdp: "restart" }, answer = { type: "answer", sdp: "restart" };
  assert.equal((await call("signal", { ...guest, to: 0, description: offer })).status, 400);
  assert.equal((await call("signal", { ...host, token: guest.token, to: 1, description: offer })).status, 404);
  assert.equal((await call("signal", { ...host, to: 1, description: offer })).status, 200);
  const poll = await (await call("poll", guest)).json();
  assert.deepEqual(poll.signals, [{ from: 0, description: offer }]);
  assert.equal((await call("signal", { ...guest, to: 0, description: answer })).status, 200);
  assert.deepEqual((await (await call("poll", host)).json()).signals, [{ from: 1, description: answer }]);
  assert.equal(poll.start.seed, raid.seed);
  assert.deepEqual(poll.start.players, [{ id: 0, pick: "pistol" }, { id: 1, pick: "carbine" }]);
  await call("leave", host);
  assert.equal((await call("poll", guest)).status, 404);
});

test("a guest stays under the loading screen until the first live reliable frame", async () => {
  const send = new CoopWire(), signals = [];
  const guest = Object.assign(Object.create(CoopReplica.prototype), {
    packet: {}, events: { clear() {} }, wire: new CoopWire(), vehicles: [],
    peer: { sendReliable(bytes) { signals.push(bytes[0]); return true; } },
  });
  const frame = n => {
    const size = send.encode({ header: {}, state: {}, events: [] }, n);
    guest.receive(send.bytes, size);
  };
  let running = false;
  const ready = guest.waitForParty().then(() => { running = true; });
  frame(0);
  await Promise.resolve();
  assert.deepEqual(signals, [READY]);
  assert.equal(running, false);
  frame(3);
  await ready;
  assert.ok(running);
});

test("the guest can face a door flush against the shoulder without losing the link", async () => {
  const { TpsCamera } = await import("../../dist/js/view/game/tps-camera.js");
  const { PerspectiveCamera, Vector3 } = await import("three");
  const tx = new CoopInput(), rx = new CoopInput();
  const render = { yaw: 0, cameraDistance: 90, camera: new PerspectiveCamera(), target: new Vector3() };
  const rig = new TpsCamera(render, { solid: () => ({ t: 0 }) });
  rig.yaw = 1.4; rig.pitch = .13;
  rig.anchor.set(5, 2, 4);
  tx.record.frame = createFrameInput();
  for (let seq = 1; seq <= 3; ++seq) {
    rig.solid = seq === 2 ? () => ({ t: 0 }) : null;
    rig.place(render, 1 / 60);
    tx.record.frame.viewSize = render.size;
    rx.read(tx.encode(tx.record, seq), tx.length);
    assert.ok(rx.record.frame.viewSize > 0);
    if (seq === 2) {
      assert.equal(rig.reach, 0);
      assert.ok(rig.eye.distanceTo(rig.anchor) < 1e-7);
      const d = render.size / (2 * Math.tan(render.camera.fov * Math.PI / 360));
      assert.ok(Math.abs(render.target.distanceTo(rig.eye) - d) < 1e-7);
    }
  }
});

test("ordered inputs retain unchanged matrices without dropping any actions", () => {
  const tx = new CoopInput(), rx = new CoopInput();
  const p = tx.record;
  p.frame = createFrameInput();
  p.frame.thirdPerson = p.frame.perspective = true;
  const send = (seq, expected) => {
    const bytes = tx.encode(p, seq);
    assert.equal(tx.length, expected);
    rx.read(bytes, tx.length);
    for (const key of ["world", "inverseWorld", "projection", "inverseProjection"])
      assert.deepEqual([...rx.record.frame[key].elements], [...p.frame[key].elements].map(Math.fround));
  };
  send(1, 347);
  p.pressed.add("KeyF");
  p.callKeys.push("up");
  send(2, 91);
  assert.ok(rx.record.interact);
  assert.deepEqual(rx.record.callKeys, ["up"]);
  p.frame.world.elements[12] = 12.3;
  p.frame.inverseWorld.elements[12] = -12.3;
  send(3, 219);
  send(4, 91);
  p.frame.projection.elements[5] = 1.25;
  p.frame.inverseProjection.elements[5] = .8;
  send(5, 347);
  send(6, 91);
  assert.throws(() => new CoopInput().read(tx.bytes, 91), /Missing input/);
  assert.throws(() => rx.read(tx.encode(p, 8), 91), /Missing input/);
  rx.read(tx.bytes, 347); // A previous client always sent the full record.
  assert.equal(rx.sequence, 8);
});

test("a 3.8 second stall bounds outstanding inputs without replaying missed ticks", () => {
  const sent = [], predicted = [], frame = createFrameInput();
  const guest = Object.assign(Object.create(CoopReplica.prototype), {
    sentTime: 0, sendCredit: 0, sequence: 0, snapshot: { ack: 0 },
    mode: { input: { callKeys: [], endFrame() {} } }, capture: () => ({ frame }),
    input: { bytes: [], encode: (_, seq) => seq },
    peer: { sendReliable(seq) { sent.push(seq); return true; } },
    prediction: { advance(m, input, seq) { predicted.push(seq); } },
  });
  frame.width = 0; guest.sendInput(1 / 40);
  frame.width = 800; frame.height = 0; guest.sendInput(1 / 40);
  assert.equal(guest.sequence, 0, "a collapsed viewport cannot replace the matrix baseline");
  frame.height = 600;
  for (let i = 0; i < 152; i++) guest.sendInput(1 / 40);
  assert.equal(sent.length, 28);
  guest.snapshot.ack = 28;
  guest.sendInput(1 / 40);
  assert.equal(sent.at(-1), 29);
  assert.deepEqual(predicted, sent);
  for (let i = 0; i < 40; i++) {
    guest.snapshot.ack = guest.sequence;
    guest.sendInput(1 / 40);
  }
  assert.equal(sent.length, 69, "full input frequency resumes");
});

test("a guest leaving during warmup releases the host's loading screen", async t => {
  const room = { peers: new Map([[1, {}], [2, {}]]) };
  const host = new CoopAuthority(room, [0, 1, 2].map(id => ({ id })));
  t.after(() => host.dispose());
  let running = false;
  const ready = host.waitForParty().then(() => { running = true; });
  host.receive(1, Uint8Array.of(HELLO), 1);
  host.receive(1, Uint8Array.of(READY), 1);
  await Promise.resolve();
  assert.equal(running, false);
  host.drop(2);
  await ready;
  assert.ok(running && host.ready);
});

test("a signaling lease expiring during raid warmup cannot end a live peer connection", async () => {
  for (const id of [0, 1]) for (const reason of ["closed", "timeout"]) {
    for (const started of [false, true]) {
      const room = Object.assign(Object.create(CoopRoom.prototype), {
        id, failures: 2, raid: started ? { players: [{ id: 0 }, { id: 1 }] } : null,
        request: async () => { throw new Error(reason); },
        close(_unloading, why) { this.closed = why; },
      });
      await room.poll();
      assert.equal(room.timer, undefined, "do not keep polling a lost reservation");
      assert.equal(room.closed, started ? undefined : id === 0 ? "network" : "host");
    }
  }
});

test("a guest releases a stalled or failed lobby slot, never a connected one", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const original = globalThis.RTCPeerConnection, browser = globalThis.window;
  globalThis.window = new EventTarget();
  globalThis.RTCPeerConnection = class {
    async setRemoteDescription() {}
    async setLocalDescription() {}
    iceGatheringState = "complete";
    localDescription = { toJSON: () => ({}) };
    close() {}
  };
  t.after(() => {
    if (original) globalThis.RTCPeerConnection = original;
    else delete globalThis.RTCPeerConnection;
    if (browser) globalThis.window = browser;
    else delete globalThis.window;
  });
  for (const mode of ["missing offer", "failed", "open", "raid", "left"]) {
    const reasons = [], released = [];
    const room = new CoopRoom({ iceServers: [] }, { update() {}, close(reason) { reasons.push(reason); } });
    room.request = async op => {
      if (op === "join") return { id: 1, token: "guest" };
      if (op === "ice") return { iceServers: [] };
      if (op === "poll") return { players: [{ id: 0 }, { id: 1 }], signals: [] };
      if (op === "leave") released.push(room.id);
    };
    await room.open("TESTAB");
    if (mode !== "missing offer") room.connect(0, { type: "offer" });
    const peer = room.peers.get(0);
    if (mode === "failed") {
      peer.connection.connectionState = "failed";
      peer.connection.onconnectionstatechange();
      assert.deepEqual(reasons, ["link"], "report closure immediately, even if room polls succeed");
    }
    if (mode === "open") {
      for (const label of ["reliable", "snapshot"]) peer.attach({ label, readyState: "open" });
      peer.reportState();
      peer.connection.connectionState = "disconnected";
      peer.connection.onconnectionstatechange();
      t.mock.timers.tick(10000);
      assert.equal(peer.open, true);
      assert.equal(peer.backlogged, true);
      peer.connection.connectionState = "connected";
      peer.connection.onconnectionstatechange();
      assert.equal(peer.backlogged, false);
    }
    if (mode === "raid") room.raid = {};
    if (mode === "left") room.close();
    t.mock.timers.tick(25000);
    const held = mode === "open" || mode === "raid";
    assert.deepEqual(reasons, held ? [] : [mode === "left" ? "" : "link"], mode);
    assert.deepEqual(released, held ? [] : [1], mode);
    room.close();
    assert.deepEqual(released, [1]);
  }
});

test("a guest can start loading before the host polls the locked roster", t => {
  const warnings = t.mock.method(console, "warn", () => {});
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const original = globalThis.RTCPeerConnection;
  t.after(() => {
    if (original) globalThis.RTCPeerConnection = original;
    else delete globalThis.RTCPeerConnection;
  });
  // Real reliable-message framing and room callbacks, with only the wire stubbed.
  globalThis.RTCPeerConnection = class {
    iceGatheringState = "complete";
    signalingState = "stable";
    restarts = 0;
    restartIce() { this.restarts++; }
    localDescription = { toJSON: () => ({}) };
    async setLocalDescription() {}
    createDataChannel(label) { return { label, readyState: "open", bufferedAmount: 0, sent: 0, send() { this.sent++; } }; }
    close() {}
  };
  const room = Object.assign(Object.create(CoopRoom.prototype), {
    id: 0, config: { iceServers: [] }, peers: new Map(), poses: new Map(), observer: { update() {} }, request: async () => {},
  });
  for (const id of [1, 2, 3]) {
    room.connect(id);
    room.peers.get(id).reportState();
  }
  const send = (id, ...bytes) => room.peers.get(id).receiveReliable(Uint8Array.of(1, ...bytes).buffer);
  send(1, HELLO);
  send(2, HELLO);
  room.removePeer(2);
  room.connect(2);
  room.peers.get(2).reportState();
  send(2, HELLO, 0); // malformed, never counts as a greeting
  send(3, HELLO);
  room.peers.get(3).close();
  const host = new CoopAuthority(room, [0, 1, 2, 3].map(id => ({ id })));
  t.after(() => host.dispose());
  host.worker = { commands: [], worker: { postMessage() {} } };
  for (const index of [1, 2, 3])
    host.publish({ index, buffer: new ArrayBuffer(16), size: 16, reliable: true });
  assert.equal(room.peers.get(1).reliable.sent, 1, "early greeting releases initial state");
  assert.equal(room.peers.get(2).reliable.sent, 0, "the replacement channel needs its own greeting");
  assert.equal(host.guests[2].dropped, true, "a closed channel cannot keep a live team waiting");
  assert.equal(host.ready, false);
  send(1, READY);
  assert.equal(host.ready, false);
  send(2, HELLO);
  assert.equal(room.peers.get(2).reliable.sent, 1);
  send(2, READY);
  assert.equal(host.ready, true);
  CoopReplica.prototype.command.call({ peer: { sendReliable: bytes => send(2, ...bytes) } }, "combat.grenades.holdRandom", []);
  assert.deepEqual(host.worker.commands, [{ player: 2, path: "combat.grenades.holdRandom", args: [] }]);
  room.peers.get(1).reliable.bufferedAmount = 65536;
  host.capture(null);
  assert.deepEqual(host.acks.slice(1, 3), [null, 0]);
  room.peers.get(1).reliable.bufferedAmount = 0;
  host.capture(null);
  assert.equal(host.acks[1], 0);
  room.raid = {};
  const a = room.peers.get(1), b = room.peers.get(2);
  a.connection.connectionState = "disconnected";
  a.connection.onconnectionstatechange();
  a.connection.connectionState = "failed";
  a.connection.onconnectionstatechange();
  t.mock.timers.tick(11000);
  assert.equal(a.connection.restarts, 1);
  assert.equal(b.connection.restarts, 0);
  host.capture(null);
  assert.deepEqual(host.acks.slice(1, 3), [null, 0]);
  a.connection.connectionState = "connected";
  a.connection.onconnectionstatechange();
  t.mock.timers.tick(20000);
  assert.equal(a.open, true);
  assert.equal(a.backlogged, false);
  const guest = host.guests[0], input = host.inputs[1] = guest.input.record;
  input.active = input.callHeld = true;
  input.keys.add("KeyW");
  input.buttons.add(0);
  guest.lastInput = performance.now() - 1000;
  host.capture(null);
  assert.equal(input.active || input.callHeld || input.buttons.has(0) || input.keys.has("KeyW"), false);
  assert.equal(input.blurred, undefined, "do not make the view release the pointer on every subsequent frame");
  assert.equal(guest.dropped, false);
  room.raid = {};
  host.publish({ index: 1, reliable: true, size: 0, buffer: new ArrayBuffer(16) });
  assert.equal(guest.dropped, true);
  host.publish({ index: 2, reliable: true, size: 16, buffer: new ArrayBuffer(16) });
  assert.equal(room.peers.get(2).reliable.sent, 2, "another guest still receives updates");
  host.dispose();
  host.worker = null;
  host.publish({ index: 2, reliable: true, size: 16, buffer: new ArrayBuffer(16) });
  assert.equal(room.peers.get(2).reliable.sent, 2, "a late worker packet after EXIT cannot outlive the host");
  b.connection.connectionState = "disconnected";
  b.connection.onconnectionstatechange();
  t.mock.timers.tick(18001);
  assert.equal(b.closed, true, "a dead connection does not linger forever");
  assert.match(b.error, /timed out/);
  for (const channel of ["reliable", "snapshot"]) {
    room.connect(3);
    const peer = room.peers.get(3);
    peer.reportState();
    peer[channel].send = () => { throw new DOMException("closing", "InvalidStateError"); };
    if (channel === "reliable") assert.equal(peer.sendReliable(Uint8Array.of(1), 1), false);
    else peer.sendSnapshot(Uint8Array.of(1), 1);
    assert.ok(peer.closed && peer.error === "closing");
  }
  assert.deepEqual(warnings.mock.calls.at(-1).arguments, ["[REEDLINE COOP] peer", 3, "closing"]);
});

test("a friend room rejects stale offer and answer builds before exchanging gameplay packets", () => {
  const room = Object.assign(Object.create(CoopRoom.prototype), {
    config: { build: "new" }, peers: new Map(), players: [{ id: 0 }, { id: 1 }],
    raid: false, id: 1, connect(id) { this.connected = id; }, close(_, reason) { this.reason = reason; },
  });
  room.syncPeers([{ from: 0, description: { type: "offer" } }]);
  assert.equal(room.reason, "version");
  assert.equal(room.connected, undefined);
  room.syncPeers([{ from: 0, description: { type: "offer", build: "new" } }]);
  assert.equal(room.connected, 0);
  room.id = 0;
  const peer = { close() { this.closed = true; } };
  room.peers.set(1, peer);
  room.syncPeers([{ from: 1, description: { type: "answer", build: "old" } }]);
  assert.ok(peer.staleBuild && peer.closed);
});
