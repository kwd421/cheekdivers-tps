import { createSimulation } from './rules/simulation/create-simulation.js';
import { loadRaidPhysics } from './engine/physics.js';
import { GameSession } from './rules/inventory/session.js';
import { SnapshotExchange } from './rules/simulation/worker-protocol.js';
import { WorkerViewState } from './rules/simulation/worker-state.js';
import { WorkerWire } from './rules/simulation/worker-wire.js';
import { WorkerFrames } from './rules/simulation/worker-frames.js';
import { configureWorkerScenario } from './tools/dev/worker-scenario.js';
import { inspectWorkerSimulation } from './tools/dev/worker-inspection.js';
import { CoopFrames, viewActor } from './rules/simulation/coop-frames.js';
import { ViewEvents } from './rules/simulation/view-events.js';

let sim, display, frames, coop, scenario, lastPostMs = 0;
const exchange = new SnapshotExchange(), wire = new WorkerWire(), inputs = new WorkerWire();
const payload = { header: null, events: null, state: null };
const packet = { type: 'frame' }, transfers = [], localEvents = [];
const RELEASE_EVENTS = ['grenade.burn', 'grenade.remove', 'fire.remove'];
const retire = new ViewEvents();
const pendingDrops = new Set();
const clock = () => performance.timeOrigin + performance.now();
const scope = globalThis;
const postMessage = (value, transfer) => scope.postMessage(value, transfer);
function send(frame, stepMs = 0) {
  const begin = performance.now(), buffer = exchange.capture(sim.snapshot);
  const copyMs = performance.now() - begin;
  const encodeStart = performance.now();
  const sent = clock();
  payload.header = sim.snapshot.header; payload.events = sim.events.records; payload.state = display.fill();
  if (coop) {
    localEvents.length = 0;
    for (const event of coop.effects.records) {
      const actor = viewActor(event, 0);
      if (!actor) continue;
      if (actor === event.actor) localEvents.push(event);
      else {
        const mirror = aliases[localEvents.length] ||= {};
        mirror.actor = actor; mirror.type = event.type; mirror.values = event.values;
        localEvents.push(mirror);
      }
    }
    payload.events = localEvents;
  }
  const wireBuffer = wire.encode(payload, true, display.stable);
  packet.viewMs = performance.now() - encodeStart;
  packet.frame = frame; packet.buffer = buffer; packet.wire = wireBuffer; packet.strings = wire.added;
  packet.stepMs = stepMs;
  // postMessage duration is only known after sending: carry the preceding
  // send sample with this frame (one-frame shift, not an omitted send cost).
  packet.transferMs = copyMs + lastPostMs; packet.sent = sent;
  packet.active = payload.state.input.active; packet.blurred = payload.state.input.blurred;
  transfers[0] = buffer; transfers[1] = wireBuffer;
  const postStart = performance.now();
  postMessage(packet, transfers);
  lastPostMs = performance.now() - postStart;
  if (!coop) releaseEvents(sim.events.records);
}
const aliases = [];
function releaseEvents(events) {
  for (const event of events) {
    const combat = event.actor === 'combat' ? sim.combat :
      sim.playerStates.find(state => state.combat.eventActor === event.actor)?.combat;
    if (!combat?.eventObjects) continue;
    if (event.type === 'weapon.release') {
      const resource = combat.eventObjects.get(event.values.a);
      if (resource?.runtime) combat.eventObjects.delete(resource.runtime.id);
      combat.eventObjects.delete(event.values.a);
    } else if (RELEASE_EVENTS.includes(event.type))
      combat.eventObjects.delete(event.values.a);
  }
}
scope.onmessage = async ({ data }) => {
  try {
    if (data.type === 'start') {
      await loadRaidPhysics(); // the raid's physics world from its first frame (rules/game/raid-physics.js)
      const session = new GameSession({ snapshot: data.session });
      const players = data.players?.map(({ session: save, ...spec }, i) => {
        if (!i || !save) return spec;
        return { ...spec, session: new GameSession({ snapshot: save }) };
      });
      sim = createSimulation({ map: data.map, world: data.world, session, seed: data.seed, players,
        onExit: (player, result, report) => postMessage({ type: 'exit', player, session: result.snapshot(), report }) });
      await sim.ready;
      sim.snapshot.fill();
      display = new WorkerViewState(sim, 0, data.coop);
      frames = new WorkerFrames(sim);
      if (data.coop) {
        coop = new CoopFrames(sim);
        for (const index of pendingDrops) coop.drop(index);
        pendingDrops.clear();
        coop.tick(0, 0, null, postMessage);
      }
      send(0);
    } else if (data.type === 'step') {
      if (data.buffer) exchange.release(data.buffer);
      if (data.wire) wire.release(data.wire);
      const input = data.inputWire ? inputs.decode(data.inputWire, data.strings) : data;
      const begin = performance.now();
      const beforeStep = globalThis.__REEDLINE_DEV_API__ && (scenario || input.inspect?.length) ? sim => {
        // Run after step clears the last frame's view events. Otherwise a
        // stationary target moves in the simulation but never on screen.
        if (scenario) {
          configureWorkerScenario(sim, scenario.options, sim.snapshot.actors);
          sim.scenarioToken = scenario.token;
          scenario = null;
        }
        if (input.inspect?.length) inspectWorkerSimulation(sim, input.inspect);
      } : undefined;
      frames.advance(data.dt, input.input, input.commands, beforeStep);
      const netBegin = performance.now();
      if (coop) for (const event of sim.events.records) {
        if (event.type === 'weapon.release' || RELEASE_EVENTS.includes(event.type))
          retire.take(event.type, event.actor).a = event.values.a;
      }
      const replicated = coop?.tick(data.frame, data.dt, data.acks, postMessage, data.queuedPeers);
      packet.netMs = performance.now() - netBegin;
      packet.inputWire = data.inputWire;
      if (data.inputWire) transfers[2] = data.inputWire; else transfers.length = 2;
      send(data.frame, netBegin - begin);
      if (replicated) { releaseEvents(retire.records); retire.clear(); }
    } else if (data.type === 'network-return') {
      coop?.release(data.index, data.buffer);
    } else if (data.type === 'network-drop') {
      if (coop) coop.drop(data.index);
      else pendingDrops.add(data.index);
    } else if (globalThis.__REEDLINE_DEV_API__ && data.type === 'scenario') {
      scenario = data;
    } else if (data.type === 'dispose') {
      sim?.dispose(); scope.close();
    }
  } catch (error) { postMessage({ type: 'error', message: error.message, stack: error.stack }); }
};
