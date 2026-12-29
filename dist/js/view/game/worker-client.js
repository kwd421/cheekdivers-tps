import { WorkerWire } from '../../rules/simulation/worker-wire.js';
import { WorldQuery } from './world-query.js';
import { serializeWorld } from '../../rules/simulation/world-data.js';
import { simulationMap } from '../../rules/simulation/worker-protocol.js';
import { capturePlayerInput, capturePlayerAim } from './player-input.js';
import { captureCombatInput } from '../combat/frame-input.js';
import { applyWorkerState } from './worker-mirror.js';
import { thirdPersonView } from './tps-camera.js';
import { workerControlMethods } from './worker-controls.js';

export class SimulationWorker {
  constructor(map, session, { authority, players, seed = 1 } = {}) {
    this.query = new WorldQuery(map);
    const world = serializeWorld(this.query, map);
    this.worker = new Worker(new URL(globalThis.__TPS_SIM_WORKER__ ?? 'simulation-worker.js', location.href), { type: 'module' });
    this.outputWire = new WorkerWire(true); this.inputWire = new WorkerWire();
    this.changed = value => this.outputWire.changed(value);
    this.stepPacket = { type: 'step' }; this.transfers = [];
    this.stepValues = { input: [null], commands: null };
    if (globalThis.__REEDLINE_DEV_API__) this.stepValues.inspect = [];
    this.authority = authority;
    if (authority) authority.worker = this;
    this.receiveWorkerTime = 0;
    // Pipelining gives a chase camera the previous draw's travel, which
    // is only correct at a constant frame interval. Keep one mode per raid.
    this.sameFrame = !authority || thirdPersonView(map);
    this.frame = 0; this.inflight = false; this.commands = []; this.accumulatedDt = 0;
    this.viewSession = session;
    this.metrics = { frames: 0, stepMs: 0, transferMs: 0, dispatchMs: 0, latencyFrames: 0, maxLatencyFrames: 0,
      shots: 0, hits: 0, falls: 0, netMs: 0, workerViewMs: 0, hostMs: 0, bridgeMs: 0 };
    this.ready = new Promise((resolve, reject) => {
      const fail = (message, detail) => {
        this.error = message; this.notifyFrame(); reject(new Error(detail || message));
        if (this.mode) this.onFailure?.();
      };
      this.worker.onerror = e => fail(e.message);
      this.worker.onmessage = ({ data }) => {
        if (data.type === 'error') { fail(data.message, data.stack); return; }
        if (data.type === 'exit') {
          const { player, session, report } = data;
          if (!player) this.mode.session.restore(session);
          if (player || report) this.authority?.exit(player, session, report);
          const own = report?.members[0].result;
          if (!player || own && own !== 'field') this.onExit?.(own ?? session.history.at(-1)?.type, report);
          return;
        }
        if (data.type === 'network') {
          const begin = performance.now();
          try { this.authority.publish(data); } catch (error) { fail(error.message); }
          this.receiveWorkerTime += performance.now() - begin;
          return;
        }
        if (data.type !== 'frame') return;
        if (data.inputWire) this.inputWire.release(data.inputWire);
        data.dispatchMs = performance.timeOrigin + performance.now() - data.sent;
        if (!this.packet) { this.decode(data); this.packet = data; resolve(this); }
        else { this.pending = data; this.inflight = false; this.notifyFrame(); }
      };
    });
    try {
      this.worker.postMessage({ type: 'start', map: simulationMap(map), world,
        session: session.snapshot(), seed, players, coop: Boolean(authority) }, world.transfer);
    } catch (error) {
      this.worker.terminate();
      throw error;
    }
    if (authority) for (const guest of authority.guests)
      if (guest.dropped) this.worker.postMessage({ type: "network-drop", index: guest.index });
  }
  decode(packet) {
    const values = this.outputWire.decode(packet.wire, packet.strings);
    packet.header = values.header; packet.events = values.events; packet.state = values.state;
    packet.changed = this.changed;
  }
  command(path, args) { this.commands.push({ path, args }); }
  inspect(path, args) { this.stepValues.inspect.push({ path, args }); }
  waitForFrame() {
    if (!this.inflight || this.pending || this.error) return Promise.resolve();
    return this.waiting ??= new Promise(resolve => { this.frameWaiter = resolve; });
  }
  notifyFrame() {
    this.frameWaiter?.();
    this.waiting = this.frameWaiter = null;
  }
  configure(options) {
    this.scenarioToken = (this.scenarioToken || 0) + 1;
    return new Promise(resolve => { this.scenarioDone = resolve;
      this.worker.postMessage({ type: 'scenario', options, token: this.scenarioToken }); });
  }
  applyInput(frame) {
    // A host can be paused or already extracted while the party keeps
    // playing. Only an explicit reset changes its local input state.
    const m = this.mode;
    if (frame.blurred) m.input.resetInput(m.thirdPerson);
    if (!m.paused && (frame.blurred || !this.authority && m.input.active === m.commands[0].active))
      m.input.active = frame.active;
  }
  submit(dt) {
    const m = this.mode;
    if (this.error) {
      if (this.authority) return;
      throw new Error(this.error);
    }
    if (m.preparing || (m.paused && !this.authority) || dt <= 0 || (this.authority && !this.authority.ready)) return;
    this.accumulatedDt += dt;
    // Turn the TPS camera with this frame's counts before capturing the
    // centred sight. Keep looking even while the last step is in flight.
    if (m.thirdPerson && !m.paused) {
      m.runtimeView.track(dt, false, m.mission.mapOpen);
      m.runtimeView.updateCamera();
    }
    if (!this.inflight) {
      const workStart = performance.now();
      this.frame++;
      if (this.pending) this.applyInput(this.pending);
      capturePlayerInput(m); capturePlayerAim(m); captureCombatInput(m.combat);
      const command = m.commands[0];
      const recycled = this.sameFrame ? this.recycled : this.pending && this.packet;
      const returned = recycled?.buffer;
      command.uiBlocked = m.aimFollowCamera.uiBlocked;
      if (m.paused) command.active = false;
      if (this.authority) this.stepValues.input = this.authority.capture(command);
      else this.stepValues.input[0] = command;
      this.stepValues.commands = this.commands;
      const encoded = this.inputWire.encode(this.stepValues), packet = this.stepPacket;
      packet.frame = this.frame; packet.dt = this.accumulatedDt;
      packet.acks = this.authority?.acks;
      packet.queuedPeers = this.authority?.queuedPeers;
      packet.inputWire = encoded; packet.strings = this.inputWire.added;
      packet.buffer = returned; packet.wire = recycled?.wire;
      this.transfers.length = 0; this.transfers.push(encoded);
      if (returned) this.transfers.push(returned, packet.wire);
      this.worker.postMessage(packet, this.transfers);
      this.recycled = null;
      this.authority?.endFrame();
      this.metrics.bridgeMs += performance.now() - workStart;
      this.commands.length = 0; this.accumulatedDt = 0;
      if (globalThis.__REEDLINE_DEV_API__) this.stepValues.inspect.length = 0;
      this.inflight = true;
      m.input.callKeys.length = 0; m.input.endFrame();
    }
  }
  present(dt) {
    const m = this.mode;
    if (!this.pending && (m.preparing || m.paused && !this.authority || dt <= 0)) return;
    if (this.pending) {
      const workStart = performance.now();
      if (this.sameFrame) this.recycled = this.packet;
      this.packet = this.pending; this.pending = null;
      if (this.sameFrame) this.applyInput(this.packet);
      this.decode(this.packet);
      const wasDown = m.combat.dead;
      applyWorkerState(m, this.packet);
      if (wasDown && !m.combat.dead && !m.paused) m.input.active = true;
      if (this.packet.state.scenarioToken === this.scenarioToken) { this.scenarioDone?.(); this.scenarioDone = null; }
      for (const event of this.packet.events) {
        if (m.thirdPerson && event.type === "game.track") continue;
        m.events.records.push(event);
      }
      m.runEventFrame();
      const metrics = this.metrics, lag = this.frame - this.packet.frame;
      metrics.frames++; metrics.stepMs += this.packet.stepMs;
      metrics.netMs += this.packet.netMs || 0;
      metrics.workerViewMs += this.packet.viewMs;
      metrics.transferMs += this.packet.transferMs;
      metrics.dispatchMs += this.packet.dispatchMs;
      metrics.latencyFrames += lag; metrics.maxLatencyFrames = Math.max(metrics.maxLatencyFrames, lag);
      for (const event of this.packet.events) {
        if (event.type === 'weapon.fire') metrics.shots++;
        if (event.type === 'damage.enemy') metrics.hits++;
        if (event.type === 'actor.animation' && event.values.roll !== undefined) metrics.falls++;
      }
      metrics.hostMs += performance.now() - workStart;
      metrics.bridgeMs += this.receiveWorkerTime; this.receiveWorkerTime = 0;
    }
    if (dt > 0 && !m.preparing) {
      m.viewLifecycle.tick(dt);
      m.updateDissolve(dt); m.updateDissolveVisibility();
    }
  }
  update(dt) {
    this.submit(dt);
    if (!this.sameFrame || this.pending) this.present(dt);
  }
  dispose() { this.authority?.dispose(); this.worker.terminate(); this.notifyFrame(); }
}
Object.assign(SimulationWorker.prototype, workerControlMethods);
