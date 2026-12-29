import { CoopWire } from "./coop-wire.js";
import { CoopSnapshot, NETWORK_ACTORS } from "./coop-snapshot.js";
import { GUEST_TICKS, ViewEvents } from "./view-events.js";
import { WorkerViewState } from "./worker-state.js";
import { listenerHearingAbility, STEP_RADIUS } from "../ai/sound-perception.js";

const INTERVAL = 1 / 20;
const KEY_INTERVAL = 2 / INTERVAL; // two seconds of snapshots regardless of host FPS
const PERSONAL = /^(game|inventory|mission)(?::(\d+))?$/;
const SHARED = /^(cover\.|enemy\.|patterns\.|tracer\.|weapon\.sentryShot$|grenade\.(create|remove|explode|capture|effects|draw|burn)$|fire\.|support\.)/;
// A snapshot replaces transforms, never one-shot animation signals. A normal
// bullet kill needs "fall" just as much as a blast with a launch impulse.
const TRANSFORMS = new Set(["actor.position", "actor.yaw", "actor.pose",
  "actor.roll", "actor.rotate", "actor.lie", "actor.visible", "actor.activate", "player.sync"]);
const CONTINUOUS = new Set(["weapon.update", "hud.update", "melee.update", "dodge.update",
  "combat.cameraKick", "ai.hearingUpdate", "patterns.update", "tracer.move",
  "shield.draw", "box.update", "fire.update", "grenade.draw",
  "grenade.preview", "grenade.previewVisible", "support.update", "death.update", "mission.update",
  "hud.quick", "ai.cues", "audio.vehicleEngine",
  "enemy.warningShow", "game.interactions", "game.vision", "game.visibility",
  "game.followSun", "game.reveal", "game.status", "game.updateButtons", "game.aim", "game.setCursor",
  "game.easeZoom", "game.rotate", "game.destination", "game.updateRooms",
  "game.message", "inventory.visuals", "inventory.drops"]);

export function viewActor(event, index) {
  const actor = event.actor;
  if (typeof actor !== "string") return actor;
  if (actor.startsWith("combat")) {
    const local = actor === (index ? `combat:${index}` : "combat");
    if (event.type === "support.update" || event.type === "cover.mark") return local ? "combat" : null;
    return local || SHARED.test(event.type) ? "combat" : null;
  }
  if (actor === "game" && event.type === "game.say") return actor;
  if (PERSONAL.test(actor)) {
    const colon = actor.indexOf(":");
    return (colon < 0 ? !index : Number(actor.slice(colon + 1)) === index)
      ? (colon < 0 ? actor : actor.slice(0, colon)) : null;
  }
  return actor;
}

// Support, grenade and fire controllers belong to individuals. A scene has
// just one set of world effects. Assemble it once, before filtering personal
// menus, and keep the simulation's pooled source records intact.
export class PartyEffects {
  constructor() {
    this.records = [];
    this.support = { casts: [], fleets: [], live: [] };
    this.menus = [];
    this.grenades = { type: "grenade.draw", actor: "combat", values: { live: [] } };
    this.fire = { type: "fire.update", actor: "combat", values: { a: [] } };
  }
  collect(events) {
    const { records, support, menus, grenades, fire } = this;
    records.length = support.live.length = support.casts.length = support.fleets.length = 0;
    grenades.values.live.length = fire.values.a.length = 0;
    let count = 0, draw = false, flames = false, sparks = false, effects = false, cues = false;
    for (const event of events) {
      const { type, values } = event;
      if (type === "support.update") {
        const menu = menus[count++] ||= { type, actor: null, values: { b: {} } };
        menu.actor = event.actor;
        menu.values.a = values.a;
        const state = values.b;
        Object.assign(menu.values.b, state, support);
        for (const cast of state.casts) support.casts.push(cast);
        for (const fleet of state.fleets) support.fleets.push(fleet);
        for (const id of state.live) support.live.push(id);
      } else if (type === "grenade.draw") {
        draw = true;
        const target = grenades.values;
        target.a = values.a; target.b = values.b; target.c = values.c;
        for (const g of values.live) target.live.push(g);
      } else if (type === "fire.update") {
        flames = true;
        fire.values.b = values.b;
        for (const f of values.a) fire.values.a.push(f);
      } else {
        if (type === "tracer.update") { if (sparks) continue; sparks = true; }
        if (type === "grenade.effects") { if (effects) continue; effects = true; }
        if (type === "ai.cues") { if (cues) continue; cues = true; }
        records.push(event);
      }
    }
    if (flames) records.push(fire);
    if (draw) records.push(grenades);
    for (let i = 0; i < count; i++) records.push(menus[i]);
    return records;
  }
}

class GuestFrames {
  constructor(sim, index, stable) {
    this.index = index;
    this.effectTime = 0;
    this.display = new WorkerViewState(sim, index, true, stable);
    this.wire = new CoopWire(); this.snapshot = new CoopSnapshot();
    this.sinceKey = 0;
    this.events = new ViewEvents(); this.visibility = new Uint8Array(NETWORK_ACTORS);
    this.steps = new Map();
    this.payload = { header: null, state: null, events: [], updates: [], shortInput: true, motionInput: 2 };
    this.available = Array.from({ length: 4 }, () => new Uint8Array(65536));
    this.send = { type: "network", index, reliable: false, size: 0, buffer: null };
    this.transfer = [null];
  }
  publish(bytes, size, reliable, post) {
    let buffer = this.available.pop();
    if (!buffer || buffer.length < size) buffer = new Uint8Array(Math.max(65536, size));
    for (let i = 0; i < size; i++) buffer[i] = bytes[i];
    const packet = this.send;
    packet.reliable = reliable; packet.size = size; packet.buffer = buffer.buffer;
    this.transfer[0] = packet.buffer;
    post(packet, this.transfer);
  }
  collect(events, initial, due, elapsed) {
    const sim = this.display.sim, listener = sim.playerStates[this.index].player;
    // Cull only steps that cannot reach this listener. Two extra metres let
    // the view accumulate a stride before entering range even while sprinting.
    const reach = STEP_RADIUS.run * listenerHearingAbility(listener) + 2;
    for (const event of events) {
      if (GUEST_TICKS.has(event.type)) continue;
      const flash = event.type === "enemy.flash" || event.type === "weapon.flash";
      // A retired NPC flash and a dismissed sight line are one-shot stops.
      const continuous = CONTINUOUS.has(event.type) ||
        (flash && event.values.b > 0 && !(event.type === "enemy.flash" && event.values.b === Infinity));
      if (!initial && (TRANSFORMS.has(event.type) || (!due && continuous))) continue;
      // A burst of old gunshots and footsteps is neither audible nor
      // useful after a stall. Keep stateful starts/stops (e.g. engines).
      if (!due && elapsed > 2 * INTERVAL && (event.type === "audio.play" ||
        event.type === "ai.sound" || event.type === "ai.soundStep" || event.type === "ai.hearingStep")) continue;
      // Footsteps are measured in metres travelled since the last step,
      // not just the distance covered on the host's packet-sending frame.
      if (event.type === "ai.hearingStep") {
        const { enemy, distance } = event.values;
        if (!(distance > 0)) continue;
        const source = sim.ai.actorsById.get(enemy)?.position;
        if (source && (Math.abs(source.x - listener.position.x) > reach || Math.abs(source.z - listener.position.z) > reach)) continue;
        const previous = this.steps.get(enemy);
        if (previous) { previous.distance += distance; continue; }
      }
      const actor = viewActor(event, this.index);
      if (!actor) continue;
      this.events.emit(event.type, actor, event.values);
      // Continuous effects travel at the snapshot rate; their ages are in
      // simulation seconds, even on a host drawing at 120 Hz.
      const record = this.events.records[this.events.records.length - 1];
      const out = record.values;
      // Variable counts still sample at 20 Hz. Use the existing event
      // order so they don't shift every later slot in WorkerWire's delta.
      const variable = event.type === "ai.hearingStep" || event.type === "tracer.move" || flash || event.type === "enemy.warningShow";
      if (continuous && !variable) this.payload.updates.push(record);
      else {
        record.at = this.payload.updates.length;
        this.payload.events.push(record);
      }
      if (event.type === "ai.hearingStep") this.steps.set(out.enemy, out);
      else if (event.type === "melee.update" || event.type === "death.update" ||
        event.type === "support.update" || event.type === "grenade.draw") out.a = elapsed;
      else if (event.type === "fire.update" || event.type === "patterns.update") out.b = elapsed;
      else if (event.type === "ai.hearingUpdate") out.dt = elapsed;
      else if (flash && out.b > 1) out.b = 1;
    }
  }
  state(sim, frame, post, shared) {
    this.payload.header = sim.snapshot.header; this.payload.state = this.display.fill(shared);
    const size = this.wire.encode(this.payload, frame, this.display.stable);
    this.publish(this.wire.bytes, size, true, post);
    // A fall may occur between sends. Acknowledge the reset only once its
    // reliable frame is queued, before sampling the next held input.
    sim.playerStates[this.index].input.blurred = false;
    this.steps.clear();
    this.events.clear();
    this.payload.events.length = this.payload.updates.length = 0;
    this.effectTime = 0;
    return this.payload.state;
  }
  position(sim, frame, ack, post, full) {
    const { header, data, actors } = sim.snapshot, { index, visibility, snapshot } = this;
    const seen = sim.playerStates[index].visibleEnemies;
    for (let i = 0; i < actors.length; i++) {
      const actor = actors[i];
      visibility[i] = Number(i < header.players ? !actor.extracted && actor.snapshotVisible !== false : seen?.has(actor.id) || !actor.alive);
    }
    const key = this.revision !== header.revision || (full && this.sinceKey >= KEY_INTERVAL - 1);
    this.sinceKey = key ? 0 : this.sinceKey + 1;
    this.revision = header.revision;
    const length = snapshot.encode(data, frame, header.revision, ack, key, visibility);
    this.publish(snapshot.bytes, length, key, post);
  }
}

export class CoopFrames {
  constructor(sim) {
    this.sim = sim;
    const stable = new WeakSet();
    this.guests = sim.playerStates.map((_, i) => i ? new GuestFrames(sim, i, stable) : null);
    this.effects = new PartyEffects();
    this.elapsed = 0;
  }
  tick(frame, dt, acks, post, queuedPeers = 0) {
    this.elapsed += dt;
    const events = this.effects.collect(this.sim.events.records);
    const due = frame === 0 || this.elapsed >= INTERVAL;
    if (due) this.elapsed %= INTERVAL;
    // A queued or departed guest may skip this tick. The first peer
    // actually receiving a full frame writes the shared rows once.
    let sent = due, shared;
    for (let i = 1; i < this.guests.length; i++) {
      const guest = this.guests[i];
      if (!guest) continue;
      // Never discard an encoded delta. Keep one-off events until the
      // channel drains, sampling continuous state only at send time.
      const send = due && acks?.[i] !== null;
      guest.effectTime += dt;
      // A queued peer can still use the latest position and input ack.
      // Coalesce display state for at most three sends. A roster change
      // always goes with its full state, before any new transform indices.
      const full = send && (!(queuedPeers & (1 << i)) || guest.effectTime >= .15 ||
        guest.revision !== this.sim.snapshot.header.revision);
      guest.collect(events, frame === 0, full, guest.effectTime);
      if (full) shared = guest.state(this.sim, frame, post, shared);
      else sent = false;
      if (send) guest.position(this.sim, frame, acks?.[i] ?? 0, post, full);
    }
    return sent;
  }
  release(index, buffer) { this.guests[index]?.available.push(new Uint8Array(buffer)); }
  drop(index) {
    const state = this.sim.playerStates[index];
    if (!this.guests[index] || !state) return;
    this.guests[index] = null;
    state.input.blur(); state.input.active = false;
    const queue = this.sim.deliveries?.waiting;
    const indexInQueue = queue?.indexOf(state.combat) ?? -1;
    if (indexInQueue >= 0) queue.splice(indexInQueue, 1);
    state.combat.reinforcing = null;
    state.disconnected = Boolean(state.session.raid);
    state.session.raid = null;
    if (state.disconnected && state.mission?.works?.length && this.sim.playerStates.some(s => s.result))
      state.finishRaid();
  }
}
