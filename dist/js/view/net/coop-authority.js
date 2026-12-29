import { ACTION, CoopInput, HELLO, INPUT, READY, EXIT } from "../../rules/simulation/coop-input.js";

const ACTIONS = new Set([
  "player.ping", "combat.equipSlot", "combat.useQuick", "combat.grenades.holdRandom",
  "player.useItem", "player.cancelPath", "player.toggle", "runtime.whistle",
  "switches.toggle",
]);
const text = new TextDecoder();
const validArg = value => value === null || typeof value === "string" || typeof value === "boolean" ||
  (typeof value === "number" && Number.isFinite(value));

export class CoopAuthority {
  constructor(room, players) {
    this.room = room;
    room.authority = this;
    this.guests = players.slice(1).map(({ id }, i) => {
      const peer = room.peers.get(id);
      return { id, index: i + 1, input: new CoopInput(), init: [], peer, rate: 0, actionRate: 0,
        hello: !!room.earlyHello?.has(peer), dropped: !peer || !!peer.closed };
    });
    this.inputs = new Array(players.length).fill(null);
    this.acks = new Array(players.length).fill(0);
    this.commands = [];
    this.returnPacket = { type: "network-return", index: 0, buffer: null };
    this.transfer = [null];
    this.startTimer = setTimeout(() => {
      for (const guest of this.guests) if (!guest.ready && !guest.dropped) guest.peer.close();
    }, 90000);
  }
  get ready() { return this.guests.every(p => p.ready || p.dropped); }
  waitForParty() {
    if (this.ready) return Promise.resolve();
    return this.waiting ??= new Promise(resolve => { this.resume = resolve; });
  }
  checkParty() {
    if (!this.ready) return;
    clearTimeout(this.startTimer);
    this.resume?.();
    this.resume = null;
  }
  receive(id, bytes, length, motion = false) {
    if (this.closed) return;
    const guest = this.guests.find(p => p.id === id);
    if (!guest || guest.dropped) return;
    const now = performance.now();
    if (!(now - guest.rateStart < 1000)) { guest.rateStart = now; guest.rate = 0; guest.actionRate = 0; }
    if (++guest.rate > 100) throw new Error("Input rate exceeded");
    if (motion && (bytes[0] !== INPUT || !guest.ready)) return;
    if (bytes[0] === HELLO && length === 1 && !guest.hello) { guest.hello = true; this.flush(guest); }
    else if (bytes[0] === READY && length === 1 && guest.hello) {
      guest.ready = true;
      this.checkParty();
    }
    else if (bytes[0] === INPUT && guest.ready) {
      if (!guest.input.read(bytes, length, motion)) return;
      guest.lastInput = now;
      this.inputs[guest.index] = guest.input.record;
    } else if (bytes[0] === ACTION && guest.ready && length < 2048 && ++guest.actionRate <= 30) {
      const [path, args] = JSON.parse(text.decode(bytes.subarray(1, length)));
      if (!ACTIONS.has(path) || !Array.isArray(args) || args.length > 6 ||
          args.some(value => !validArg(value)) ||
          (path === "player.toggle" && !["sprintToggle", "crouched"].includes(args[0])))
        throw new Error("Invalid rule action");
      this.worker.commands.push({ path, args, player: guest.index });
    } else throw new Error("Invalid client message");
  }
  flush(guest) {
    if (!guest.hello || !guest.peer.open) return;
    for (const bytes of guest.init) guest.peer.sendReliable(bytes, bytes.length);
    guest.init.length = 0;
  }
  publish(packet) {
    // The worker can post the last snapshot behind EXIT. Only the final
    // reliable tally still drains while the local camera lifts away.
    if (this.closed) return;
    const guest = this.guests[packet.index - 1];
    if (!guest?.dropped) {
      const bytes = new Uint8Array(packet.buffer);
      if (!guest.hello) guest.init.push(bytes.slice(0, packet.size));
      else if (packet.reliable) guest.peer.sendReliable(bytes, packet.size);
      else guest.peer.sendSnapshot(bytes, packet.size);
    }
    const returned = this.returnPacket;
    returned.index = packet.index; this.transfer[0] = returned.buffer = packet.buffer;
    this.worker.worker.postMessage(returned, this.transfer);
  }
  capture(local) {
    this.inputs[0] = local;
    // No send slot for this peer until the ordered channel drains.
    const now = performance.now();
    this.queuedPeers = 0;
    for (const guest of this.guests) {
      if (guest.peer?.queued) this.queuedPeers |= 1 << guest.index;
      this.acks[guest.index] = guest.peer?.backlogged ? null : guest.input.sequence;
      // Lost releases must not leave a teammate driving or firing through a stall.
      const input = this.inputs[guest.index];
      if (input?.active && now - guest.lastInput > 500) {
        input.keys.clear();
        input.cancelButtons();
        input.active = input.callHeld = false;
      }
    }
    return this.inputs;
  }
  endFrame() { for (const guest of this.guests) guest.input.endFrame(); }
  drop(id) {
    const guest = this.guests.find(p => p.id === id);
    if (!guest || guest.dropped) return;
    guest.dropped = true;
    this.inputs[guest.index] = null;
    this.worker?.worker.postMessage({ type: "network-drop", index: guest.index });
    this.checkParty();
    if (this.guests.every(g => g.dropped)) this.onEmpty?.();
  }
  exit(index, session, report) {
    if (this.closed) return;
    // Only those already off the field receive the running tally. It travels
    // on the existing reliable exit message, including the last one's result.
    for (const guest of this.guests) {
      if (guest.dropped || !guest.peer?.open) continue;
      const result = report ? report.members[guest.index].result : guest.index === index && session.history.at(-1)?.type;
      if (!result || result === "field" || result === "left") continue;
      const message = new TextEncoder().encode(" " + JSON.stringify({ result, report }));
      message[0] = EXIT;
      guest.peer.sendReliable(message, message.length);
    }
  }
  dispose() { this.closed = true; clearTimeout(this.startTimer); }
}
