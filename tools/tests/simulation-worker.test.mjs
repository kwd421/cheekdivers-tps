import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';
import { Group } from 'three';
import { createSimulation } from '../../dist/js/rules/simulation/create-simulation.js';
import { GameSession } from '../../dist/js/rules/inventory/session.js';
import { SnapshotExchange, restorePlayerInput } from '../../dist/js/rules/simulation/worker-protocol.js';
import { WorkerFrames } from '../../dist/js/rules/simulation/worker-frames.js';
import { WorkerWire } from '../../dist/js/rules/simulation/worker-wire.js';
import { PlayerInput } from '../../dist/js/rules/simulation/player-input.js';
import { CoopInput } from '../../dist/js/rules/simulation/coop-input.js';
import { createFrameInput } from '../../dist/js/rules/simulation/frame-input.js';
import { ViewEvents } from '../../dist/js/rules/simulation/view-events.js';
import { drainViewFrame } from '../../dist/js/view/game/view-events.js';
import { SimulationWorker } from '../../dist/js/view/game/worker-client.js';
import { constant } from '../../dist/js/engine/world/recipes.js';
import { scriptInput, replayScene } from './simulation-script.mjs';
import { loadPhysics } from '../../dist/js/engine/physics.js';
// As raid launch and the worker do: the raid's physics world from its first frame.
await loadPhysics();

function workerHost() {
  const entry = new URL('../../dist/js/simulation-worker.js', import.meta.url).href;
  const worker = new Worker(`const {parentPort} = require('node:worker_threads');
    globalThis.postMessage = (data, transfer) => parentPort.postMessage(data, transfer);
    globalThis.close = () => process.exit();
    import(${JSON.stringify(entry)}).then(() => parentPort.on('message', data => globalThis.onmessage({data})));`, { eval: true });
  const wire = new WorkerWire(), inputs = new WorkerWire();
  const waiting = [];
  worker.on('message', data => {
    if (data.inputWire) inputs.release(data.inputWire);
    const task = waiting.shift();
    if (data.type === 'error') task.reject(new Error(data.stack));
    else task.resolve({ ...data, ...wire.decode(data.wire, data.strings) });
  });
  worker.on('error', error => { for (const task of waiting.splice(0)) task.reject(error); });
  return { worker, request: (data, transfer = []) => new Promise((resolve, reject) => {
    waiting.push({ resolve, reject });
    if (data.type === 'step') {
      data.inputWire = inputs.encode({ input: data.input, commands: data.commands });
      data.strings = inputs.added; delete data.input; delete data.commands;
      transfer.push(data.inputWire);
    }
    worker.postMessage(data, transfer);
  }) };
}

test('Worker/main display-frame parity: TPS', async () => {
  const fixture = replayScene(), { world } = fixture;
  const session = new GameSession({ snapshot: structuredClone(fixture.session) });
  const sim = createSimulation({ ...structuredClone(fixture), session });
  await sim.ready;
  const host = workerHost();
  try {
    let actual = await host.request({ type: 'start', map: fixture.map, world, session: fixture.session, seed: fixture.seed });
    assert.deepEqual(actual.events, structuredClone(sim.events.records), 'setup events, including resource IDs');
    for (let i = 0; i < 600; i++) {
      scriptInput(sim, i);
      const input = structuredClone(sim.commands[0]);
      const previous = actual.buffer;
      const dt = [1 / 60, 1 / 144, 1 / 90, 1 / 40][i % 4];
      const next = host.request({ type: 'step', frame: i + 1, dt, input, buffer: previous, wire: actual.wire }, [previous, actual.wire]);
      assert.equal(previous.byteLength, 0, 'transfer detaches only the presentation buffer');
      sim.step(dt);
      actual = await next;
      assert.deepEqual(new Float64Array(actual.buffer), sim.snapshot.data, `frame ${i} rows`);
      assert.deepEqual(actual.events, structuredClone(sim.events.records), `frame ${i} ordered values`);
    }
  } finally { sim.dispose(); await host.worker.terminate(); }
});

test('two reusable snapshot allocations, backpressure, membership resize, input Sets', () => {
  const exchange = new SnapshotExchange(), snapshot = { data: new Float64Array([1, 2, 3]) };
  let a = exchange.capture(snapshot), b = exchange.capture(snapshot);
  assert.notEqual(a, b);
  assert.throws(() => exchange.capture(snapshot), /backpressure/);
  for (let i = 0; i < 1000; i++) {
    exchange.release(a); const next = exchange.capture(snapshot);
    assert.equal(next, a); [a, b] = [b, next];
  }
  snapshot.data = new Float64Array(48); exchange.release(a);
  assert.equal(exchange.capture(snapshot).byteLength, 384);
  const source = new PlayerInput(), target = new PlayerInput(); source.pressed.add('Space');
  restorePlayerInput(target, structuredClone(source));
  assert.equal(target.consume('Space'), true); assert.equal(source.pressed.has('Space'), true);
});

test('TPS hosts await this draw but keep local control of pause, blur and extraction', async t => {
  const original = { Worker: globalThis.Worker, location: globalThis.location };
  t.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
    }
  });
  globalThis.location = { href: import.meta.url };
  globalThis.Worker = class { postMessage() {} terminate() {} };
  const session = { snapshot: () => ({}), restore() {}, save() {} };
  const boot = (id, host) => new SimulationWorker({ id, root: new Group(), height: constant(0), width: 20, depth: 20 },
    session, { authority: host ? { guests: [], ready: false, dispose() {} } : null });
  const solo = boot('sawmill'), overhead = boot('sawmill', true), host = boot('shoulder-random', true);
  assert.ok(solo.sameFrame && !overhead.sameFrame && host.sameFrame);
  solo.dispose(); overhead.dispose();
  const input = { active: true, resetInput(lock) { this.keptLock = lock; } };
  host.mode = { session, input, thirdPerson: true, commands: [{ active: true }] };
  host.submit(1 / 60);
  assert.equal(host.frame, 0, 'wait for the last guest before consuming the first input');
  host.inflight = true;
  const waiting = host.waitForFrame();
  host.mode.paused = true; input.active = false;
  host.applyInput({ blurred: true, active: true });
  assert.ok(input.keptLock && !input.active);
  host.mode.paused = false; host.mode.commands[0].active = false;
  host.applyInput({ active: true });
  assert.equal(input.active, false, 'a delayed reply cannot reactivate a host who left the controls');
  host.applyInput({ blurred: true, active: true });
  assert.equal(input.active, true, 'an explicit reset can restore controls after a return');
  host.onExit = result => { assert.equal(result, 'extracted'); host.dispose(); };
  host.worker.onmessage({ data: { type: 'exit', player: 0, session: { history: [{ type: 'extracted' }] } } });
  await waiting;
});

test('braking stays with each driver across local, worker and short guest inputs', t => {

  const tx = [0, 1, 2, 3].map(() => new CoopInput()), rx = tx.map(() => new CoopInput());
  const writer = new WorkerWire(), reader = new WorkerWire(), roster = tx.map((_, i) => new PlayerInput(i));
  for (const channel of tx) channel.record.frame = createFrameInput();
  const mode = { input: new PlayerInput(), events: new ViewEvents(), commands: [null, new PlayerInput(1)], localPlayerIndex: 0 };
  for (const [n, flags] of [[false, true, false, true], [true, false, true, false]].entries()) {
    const input = tx.map((channel, i) => {
      if (flags[i]) mode.input.keys.add('Space'); else mode.input.keys.delete('Space');
      mode.commands[0] = channel.record; // Each browser captures its own command at index zero.
      drainViewFrame(mode, []);
      assert.equal(mode.commands[0].keys.has('Space'), flags[i]);
      assert.equal(mode.commands[1].keys.has('Space'), false);
      if (!i) return channel.record;
      rx[i].read(channel.encode(channel.record, n + 1), channel.length);
      assert.equal(channel.length, n ? 91 : 347);
      return rx[i].record;
    });
    const buffer = writer.encode({ input }), frame = reader.decode(buffer, writer.added);
    writer.release(buffer);
    roster.forEach((p, i) => restorePlayerInput(p, frame.input[i]));
    assert.deepEqual(roster.map(p => p.player), [0, 1, 2, 3]);
    assert.deepEqual(roster.map(p => p.keys.has('Space')), flags);
  }
});

test('one presentation pass per display frame, including fast frames and consumed inputs', () => {
  const commands = [new PlayerInput()], observed = [];
  const sim = {
    step(dt, inputs) {
      restorePlayerInput(commands[0], inputs[0]);
      observed.push([dt, commands[0].consume('Space')]);
      commands[0].endFrame();
    },
  };
  const runner = new WorkerFrames(sim), input = new PlayerInput(); input.pressed.add('Space');
  runner.advance(1 / 500, structuredClone(input));
  input.pressed.clear(); runner.advance(1 / 60, structuredClone(input));
  assert.deepEqual(observed, [[1 / 500, true], [1 / 60, false]]);
});

test('wire preserves ordered plain values and reuses decoded containers', () => {
  const writer = new WorkerWire(), reader = new WorkerWire();
  const value = { events: [{ type: 'actor.pose', values: { x: 1, empty: undefined } }],
    input: { keys: new Set(['KeyA']) }, optional: null, special: [NaN, Infinity, -0] };
  let buffer = writer.encode(value);
  const decoded = reader.decode(buffer, writer.added);
  assert.deepEqual(decoded, value);
  const event = decoded.events[0], values = event.values, keys = decoded.input.keys;
  writer.release(buffer); value.events[0].values.x = 2; delete value.events[0].values.empty;
  buffer = writer.encode(value);
  assert.equal(reader.decode(buffer, writer.added), decoded);
  assert.deepEqual(decoded, value);
  assert.equal(decoded.events[0], event); assert.equal(event.values, values);
  assert.equal(decoded.input.keys, keys);
});

test('wire delta handles shrinking arrays, optional shapes and explicit undefined', () => {
  const writer = new WorkerWire(), reader = new WorkerWire();
  for (const value of [
    { a: [{ x: 1 }, { x: 2 }], b: { x: 1, y: [2] } },
    { a: [{ x: 1 }], b: undefined },
    { a: [{ x: 1 }, { x: 2 }], b: { x: 1 } },
    {}, { a: [{ x: 1 }, { x: 2 }], b: null },
  ]) {
    const buffer = writer.encode(value);
    assert.deepEqual(reader.decode(buffer, writer.added), value);
    writer.release(buffer);
  }
});

test('wire keeps field identity through reorder, replacement and reuse of the same event slot', () => {
  const writer = new WorkerWire(), reader = new WorkerWire(true);
  const round = values => {
    const buffer = writer.encode({ values });
    const out = reader.decode(buffer, writer.added).values;
    writer.release(buffer);
    assert.deepEqual(out, values);
    return out;
  };
  const first = round({ pos: { z: 3, x: 1 }, active: true, owner: 4 });
  const pos = first.pos;
  const same = round({ owner: 4, active: true, pos: { x: 1, z: 3 } });
  assert.equal(same, first);
  assert.equal(reader.changed(same), false);
  assert.equal(writer.cursor, 1);
  // The number of keys stays the same even though one disappeared.
  assert.equal(round({ owner: 2, pos: { x: 5, y: 2 }, angle: 1 }).pos, pos);
  assert.equal(reader.changed(pos), true);
  round({ pos: { z: 2, x: 3 }, active: undefined });
  round([{ x: 4 }]);
  round({ 0: { x: 9 }, owner: 5 });
  round(new Set(['next', 'active']));
  round(new Float64Array([2, 3]));
  round(null);
  round({ active: false, owner: 8 });
});
