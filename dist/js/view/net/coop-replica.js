import { CoopInput, HELLO, READY, ACTION, EXIT, validInputViewport } from "../../rules/simulation/coop-input.js";
import { CoopSnapshot, NETWORK_ACTORS } from "../../rules/simulation/coop-snapshot.js";
import { CoopWire } from "../../rules/simulation/coop-wire.js";
import { GUEST_TICKS, ViewEvents } from "../../rules/simulation/view-events.js";
import { ACTOR_ROW } from "../../rules/simulation/actor-snapshot.js";
import { WorldQuery } from "../game/world-query.js";
import { RaidPhysics } from "../../rules/game/raid-physics.js";
import { applyWorkerState, syncActor } from "../game/worker-mirror.js";
import { capturePlayerInput, capturePlayerAim } from "../game/player-input.js";
import { captureCombatInput } from "../combat/frame-input.js";
import { renderPartyFrame } from "../game/party-actors.js";
import { sampleAt, sampleTime, MovementPrediction, VehicleMotion } from "./coop-prediction.js";
import { angleDelta, lerp } from "../../engine/lib/math/scalar.js";
import { workerControlMethods } from "../game/worker-controls.js";

const SIZE = NETWORK_ACTORS * ACTOR_ROW.length;
const ANGLES = [ACTOR_ROW.yaw, ACTOR_ROW.viewYaw, ACTOR_ROW.fallenRoll];
const SWITCHES = [ACTOR_ROW.pose, ACTOR_ROW.state, ACTOR_ROW.alive, ACTOR_ROW.visible, ACTOR_ROW.movementFlags];
const HELLO_MESSAGE = Uint8Array.of(HELLO), READY_MESSAGE = Uint8Array.of(READY);
const INPUT_INTERVAL = 1 / 40;
// A delayed turn of the host's event loop can deliver all outstanding
// inputs at once. Leave space for 40 fresh inputs and 30 actions per second.
const INPUT_WINDOW = 28;
const INTERPOLATION_DELAY = 75, SAMPLE_COUNT = 6;
const text = new TextDecoder(), encoder = new TextEncoder();

export class CoopReplica {
  constructor(map, session, room, playerIndex) {
    Object.assign(this, { room, playerIndex, peer: room.peers.get(0), query: new WorldQuery(map) });
    this.wire = new CoopWire(); this.snapshot = new CoopSnapshot(); this.input = new CoopInput();
    this.samples = Array.from({ length: SAMPLE_COUNT }, () => ({ rows: new Float64Array(SIZE), time: 0 }));
    this.first = this.head = 0;
    this.draw = new Float64Array(SIZE);
    this.events = new ViewEvents();
    this.packet = { header: null, state: null, rows: this.draw, events: this.events.records };
    this.sequence = 0; this.sendCredit = 0;
    this.metrics = { frames: 0, shots: 0, hits: 0 };
    this.prediction = new MovementPrediction();
    this.vehicles = this.query.vehicles.map(v => new VehicleMotion(v, SAMPLE_COUNT));
    this.viewSession = session;
    this.ready = new Promise(resolve => { this.resolve = resolve; });
    room.replica = this;
    if (!this.peer?.sendReliable(HELLO_MESSAGE, 1)) throw new Error("호스트에 연결하지 못했습니다.");
    // The predicted walk asks a physics world of its own, as the host's walk does.
    this.physics = new RaidPhysics(map, this.query);
    this.physics.whenReady(() => { this.query.physics = this.physics; });
    this.physics.prepared.catch(error => console.warn("[REEDLINE PHYSICS] the guest walk uses its own checks", error));
  }
  receive(bytes, length) {
    if (bytes[0] === EXIT) {
      const { result, report } = JSON.parse(text.decode(bytes.subarray(1, length)));
      this.onExit?.(result, report);
      return;
    }
    if (bytes[0] === 2) { this.acceptSnapshot(bytes, length); return; }
    if (bytes[0] !== 1) throw new Error("Invalid host message");
    const { header, state, events, updates = [], shortInput, motionInput } = this.wire.decode(bytes, length);
    this.motionInput = motionInput;
    this.shortInput = shortInput;
    this.packet.header = header; this.packet.state = state;
    // The unordered transforms can arrive ahead of their matching clock.
    if (this.head && this.snapshot.newest === this.wire.frame)
      this.stamp(this.head - 1, state.runtime.elapsed);
    // Several reliable packets can arrive between two animation frames.
    if (state.session) this.packet.session = state.session;
    this.blurPending ||= Boolean(state.input?.blurred);
    if (this.vehicles.length) {
      const time = performance.now();
      for (let i = 0; i < this.vehicles.length; i++) this.vehicles[i].push(state.world.vehicles[i], time, state.runtime.elapsed);
    }
    // Restore simulation order, including shots between two updates.
    for (let i = 0, j = 0; i < events.length || j < updates.length;) {
      const e = j === updates.length || events[i]?.at === j ? events[i++] : updates[j++];
      if (GUEST_TICKS.has(e.type)) continue;
      this.events.emit(e.type, e.actor, e.values);
    }
    this.changed = true;
    if (this.resume && this.wire.frame > 0) {
      this.resume();
      this.resume = null;
    }
  }
  receiveSnapshot(data) { this.acceptSnapshot(new Uint8Array(data), data.byteLength); }
  stamp(index, elapsed) {
    const current = this.samples[index % SAMPLE_COUNT];
    current.elapsed = elapsed;
    if (index > this.first) current.time = sampleTime(this.samples[(index - 1) % SAMPLE_COUNT], current.time, elapsed);
  }
  acceptSnapshot(bytes, length) {
    const revision = this.packet.header?.revision;
    const sample = this.samples[this.head % SAMPLE_COUNT];
    if (!this.snapshot.decode(bytes, length, sample.rows, revision)) return;
    sample.time = performance.now();
    // Unlike ICE RTT this includes input handling, host simulation and
    // snapshot scheduling. A repeated acknowledgement is not a new sample.
    const ack = this.snapshot.ack;
    if (ack > (this.lastAck ?? 0) && ack <= this.sequence && this.sentAt) {
      this.lastAck = ack;
      this.metrics.ackAt = sample.time;
      this.metrics.ackMs = sample.time - this.sentAt[ack % INPUT_WINDOW];
    }
    if (this.revision !== revision) {
      // A reinforcement can change the sort order of every enemy. Keep the
      // interpolation window for existing actors, seed only newly seen rows.
      const ids = this.packet.header.ids, width = ACTOR_ROW.length;
      if (this.ids) {
        const previous = new Map(this.ids.map((id, i) => [id, i * width]));
        const old = new Float64Array(this.ids.length * width);
        for (let n = Math.max(this.first, this.head - SAMPLE_COUNT + 1); n < this.head; n++) {
          const rows = this.samples[n % SAMPLE_COUNT].rows;
          old.set(rows.subarray(0, old.length));
          for (let i = 0; i < ids.length; i++) {
            const at = i * width, from = previous.get(ids[i]);
            if (from === at) continue;
            const source = from == null ? sample.rows : old;
            for (let j = 0; j < width; j++) rows[at + j] = source[(from ?? at) + j];
          }
        }
      }
      this.ids = ids.slice();
    }
    this.stamp(this.head, this.snapshot.newest === this.wire.frame ? this.packet.state.runtime.elapsed : undefined);
    this.head++;
    this.first = Math.max(this.first, this.head - SAMPLE_COUNT);
    this.latest = sample.rows;
    this.revision = revision;
    if (this.resolve) {
      this.draw.set(sample.rows);
      this.resolve(this); this.resolve = null;
    }
  }
  waitForParty() {
    // Frame zero only built our scene. Keep the loading screen (and its
    // input lock) until the host actually advances the simulation.
    this.events.clear();
    const started = new Promise(resolve => { this.resume = resolve; });
    if (!this.peer.sendReliable(READY_MESSAGE, 1)) throw new Error("호스트와 연결이 끊겼습니다.");
    return started;
  }
  command(path, args) {
    // Local pause poses are presentation controls; a guest cannot pause the
    // host's enemy trigger clock.
    if (path === "combat.enemyFire.pauseTriggers" || path === "combat.aim.reset") return;
    const bytes = encoder.encode(" " + JSON.stringify([path, args]));
    bytes[0] = ACTION;
    this.peer.sendReliable(bytes, bytes.length);
  }
  update(dt) {
    const m = this.mode, packet = this.packet, snapshot = this.snapshot;
    if (m.preparing || dt <= 0 || this.room.closed || this.revision !== packet.header.revision) return;
    const at = performance.now() - INTERPOLATION_DELAY;
    const { a: { rows: a }, b: { rows: b }, t } = sampleAt(this, at);
    const row = m.player.snapshotRow;
    for (let base = 0; base < snapshot.count; base += ACTOR_ROW.length) {
      // Local feet are predicted below. Stride, roll and upper body still
      // need animation between messages. Never blend across a respawn.
      if (a === b || a[base + ACTOR_ROW.alive] !== b[base + ACTOR_ROW.alive] ||
          (base === row && a[base + ACTOR_ROW.alive] !== this.latest[base + ACTOR_ROW.alive])) {
        const source = base === row ? this.latest : b;
        for (let i = base; i < base + ACTOR_ROW.length; i++) this.draw[i] = source[i];
        continue;
      }
      for (let i = base; i < base + ACTOR_ROW.length; i++) this.draw[i] = lerp(a[i], b[i], t);
      for (const k of ANGLES) this.draw[base + k] = a[base + k] + angleDelta(a[base + k], b[base + k]) * t;
      for (const k of SWITCHES) this.draw[base + k] = b[base + k];
      if (a[base + ACTOR_ROW.pose] !== b[base + ACTOR_ROW.pose]) this.draw[base + ACTOR_ROW.phase] = b[base + ACTOR_ROW.phase];
    }
    const changed = this.changed;
    if (changed) {
      const wasDown = m.combat.dead;
      applyWorkerState(m, packet);
      if (this.blurPending) {
        m.input.resetInput(m.thirdPerson);
        this.blurPending = false;
        if (!m.paused) m.input.active = !m.combat.dead && packet.state.input.active;
      }
      if (wasDown && !m.combat.dead && !m.paused) m.input.active = true;
      this.changed = false;
    }
    if (this.lastFrame !== snapshot.newest) {
      this.prediction.reconcile(m, this.latest, snapshot.ack);
      this.lastFrame = snapshot.newest;
      this.metrics.frames++;
    }
    if (!m.thirdPerson) this.sendInput(dt);
    if (this.prediction.enabled(m.player)) this.prediction.display(this.draw, row, dt, m);
    // When the reliable packet already synced the whole roster above, only
    // our predicted row could have moved since then.
    if (changed) syncActor(m.player, null);
    else applyWorkerState(m, packet, true);
    m.mission.view.drawWork(dt);
    renderPartyFrame(m, dt, at * .001);
    for (const motion of this.vehicles) motion.display(this.query, at);
    m.runtimeView.vehicles(dt, true);
    for (const e of this.events.records) {
      m.events.records.push(e);
      if (e.type === "weapon.fire") this.metrics.shots++;
      if (e.type === "damage.enemy") this.metrics.hits++;
    }
    if (this.events.records.length) { m.runEventFrame(); this.events.clear(); }
    m.combat.tracers.updateImpactSparks(dt);
    m.combat.grenades.view.effects(dt);
    m.combat.feedback.update(dt);
    m.ai.graves.update(dt);
    m.ai.view.updatePulses(m.ai, dt);
    if (!m.paused) {
      m.runtimeView.track(dt, false, m.mission.mapOpen);
      m.runtimeView.updateCamera();
      m.runtimeView.feedback?.();
    }
    // A TPS command uses the live centred sight, including a flick and
    // trigger press that arrived between the previous two drawings.
    if (m.thirdPerson) this.sendInput(dt);
    m.viewLifecycle.tick(dt);
    m.updateDissolve(dt); m.updateDissolveVisibility();
  }
  sendInput(dt) {
    const m = this.mode;
    const open = this.sequence - this.snapshot.ack < INPUT_WINDOW;
    this.sendCredit += dt;
    if (this.sendCredit < INPUT_INTERVAL) {
      // Read held movement without consuming taps, aiming or serializing
      // anything yet. All subframes belong to the next command.
      if (open) this.prediction.advance(m, m.input, this.sequence + 1, dt);
      return;
    }
    if (open) {
      const input = this.capture();
      // A zero-size window must not advance the ordered matrix baseline.
      if (validInputViewport(input.frame)) {
        const bytes = this.input.encode(input, ++this.sequence, this.motionInput, this.snapshot.ack);
        this.sentAt ??= new Float64Array(INPUT_WINDOW);
        this.sentAt[this.sequence % INPUT_WINDOW] = performance.now();
        const motion = this.motionInput && bytes !== this.input.bytes;
        if (motion) this.peer.sendSnapshot(bytes, bytes.length);
        if (motion || this.peer.sendReliable(bytes, this.shortInput ? this.input.length : this.input.bytes.length))
          this.prediction.advance(m, input, this.sequence, Math.min(dt, 0.1));
      }
    }
    this.sendCredit %= INPUT_INTERVAL;
    m.input.callKeys.length = 0; m.input.endFrame();
  }
  capture() {
    const m = this.mode, command = m.commands[0];
    capturePlayerInput(m); capturePlayerAim(m); captureCombatInput(m.combat);
    command.uiBlocked = m.aimFollowCamera.uiBlocked;
    if (m.paused) command.active = false;
    return command;
  }
  dispose() {
    if (this.room.replica === this) this.room.replica = null;
    this.query.physics = null;
    this.physics?.onDestroy();
  }
}
Object.assign(CoopReplica.prototype, workerControlMethods);
