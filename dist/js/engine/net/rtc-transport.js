import { deflateSync, inflateSync } from "three/addons/libs/fflate.module.js";

const SNAPSHOT_LIMIT = 12000;
const RELIABLE_CHUNK = 16000;
const PACK_LIMIT = 4 * RELIABLE_CHUNK;
const DEFLATE = { level: 1, mem: 0 };
const QUEUE_LIMIT = 2 * 1024 * 1024;

// The raid uses this port only: sendReliable(bytes, size), sendSnapshot(bytes,
// size), backlogged, onReliable, onSnapshot, onOpen, onClose and counters.
export class RtcTransport {
  constructor(iceServers, offerer, hooks, iceTransportPolicy = "all") {
    this.hooks = hooks;
    this.count = { reliableOut: 0, snapshotOut: 0, reliableIn: 0, snapshotIn: 0, dropped: 0 };
    this.connection = new globalThis.RTCPeerConnection({ iceServers, iceTransportPolicy });
    this.receive = new Uint8Array(QUEUE_LIMIT);
    this.sendBuffer = new Uint8Array(RELIABLE_CHUNK + 1);
    this.connection.onconnectionstatechange = () => {
      this.reportState();
      const state = this.connection.connectionState;
      if (state === "closed") this.close();
      else if (state === "disconnected" || state === "failed") {
        if (this.recovery) return;
        if (this.open && this.hooks.onInterrupt?.())
          this.recovery = setTimeout(() => this.close(new Error("ICE recovery timed out")), 18000);
        else if (state === "failed") this.close();
      }
    };
    if (offerer) {
      this.attach(this.connection.createDataChannel("reliable"));
      this.attach(this.connection.createDataChannel("snapshot", { ordered: false, maxRetransmits: 0 }));
    } else this.connection.ondatachannel = ({ channel }) => this.attach(channel);
  }
  attach(channel) {
    if (channel.label !== "reliable" && channel.label !== "snapshot") { channel.close(); return; }
    if (this[channel.label]) { channel.close(); return; }
    this[channel.label] = channel;
    channel.binaryType = "arraybuffer";
    channel.onopen = () => this.reportState();
    channel.onclose = () => this.close();
    channel.onmessage = ({ data }) => {
      try {
        if (!(data instanceof ArrayBuffer)) throw new Error("Unexpected data channel message");
        if (channel === this.snapshot) {
          this.count.snapshotIn += data.byteLength;
          this.hooks.onSnapshot(data);
        } else this.receiveReliable(data);
      } catch (error) { this.close(error); }
    };
  }
  reportState() {
    if (this.closed) return;
    if (this.recovery && this.connection.connectionState === "connected") {
      clearTimeout(this.recovery);
      this.recovery = null;
    }
    if (!this.open && this.reliable?.readyState === "open" && this.snapshot?.readyState === "open") {
      this.open = true;
      this.hooks.onOpen();
    }
  }
  async description(remote) {
    const pc = this.connection;
    if (remote) await pc.setRemoteDescription(remote);
    await pc.setLocalDescription();
    this.reportState();
    if (pc.iceGatheringState !== "complete") await new Promise(resolve => {
      const done = () => {
        pc.removeEventListener("icegatheringstatechange", changed);
        clearTimeout(timer);
        resolve();
      };
      const changed = () => { if (pc.iceGatheringState === "complete") done(); };
      const timer = setTimeout(done, 3500);
      pc.addEventListener("icegatheringstatechange", changed);
    });
    const description = pc.localDescription.toJSON();
    // Only the answering peer receives the large world updates. Older
    // answers without the capability keep using plain chunks.
    if (remote) description.deflate = this.canInflate = true;
    return description;
  }
  receiveReliable(data) {
    const bytes = new Uint8Array(data);
    if (bytes.length < 2 || bytes.length > RELIABLE_CHUNK + 1 || bytes[0] > 2) throw new Error("Invalid reliable chunk");
    this.count.reliableIn += bytes.length;
    if (bytes[0] === 2) {
      if (!this.canInflate || this.received) throw new Error("Unexpected compressed message");
      const out = this.receive.subarray(0, PACK_LIMIT + 1);
      const raw = inflateSync(bytes.subarray(1), { out });
      if (!raw.length || raw.length > PACK_LIMIT) throw new Error("Invalid compressed message");
      this.hooks.onReliable(this.receive, raw.length);
      return;
    }
    const offset = this.received || 0, length = offset + bytes.length - 1;
    if (length > this.receive.length) throw new Error("Reliable message too large");
    this.receive.set(bytes.subarray(1), offset);
    this.received = bytes[0] ? 0 : length;
    if (bytes[0]) this.hooks.onReliable(this.receive, length);
  }
  // Read the browser's own connectivity checks. A previous direct path
  // may still be in the report after the transport picked a relay.
  async sampleLatency() {
    if (this.readingStats || this.closed) return;
    this.readingStats = true;
    try {
      const stats = await this.connection.getStats();
      let pair;
      for (const entry of stats.values()) {
        if (entry.type === "transport" && entry.selectedCandidatePairId) {
          pair = stats.get(entry.selectedCandidatePairId);
          break;
        }
        if (entry.type === "candidate-pair" && entry.nominated && entry.state === "succeeded") pair = entry;
      }
      this.rttMs = Number.isFinite(pair?.currentRoundTripTime) ? pair.currentRoundTripTime * 1000 : null;
      const local = stats.get(pair?.localCandidateId), remote = stats.get(pair?.remoteCandidateId);
      this.relayed = local?.candidateType === "relay" || remote?.candidateType === "relay";
      // A TURN candidate can advertise UDP to the other peer while our
      // browser reaches the TURN server over TCP or TLS.
      const protocol = local?.candidateType === "relay" ? local.relayProtocol : local?.protocol;
      this.protocol = protocol?.toUpperCase() ?? "";
    } catch { this.rttMs = null; this.protocol = ""; this.relayed = false; }
    finally { this.readingStats = false; }
  }
  get backlogged() {
    return !!this.recovery || this.connection.connectionState === "disconnected" || this.reliable?.bufferedAmount > 2 * RELIABLE_CHUNK;
  }
  get queued() {
    return this.reliable?.bufferedAmount > 1024 || this.snapshot?.bufferedAmount > 0;
  }
  // A channel may enter closing before its close callback. Keep a failed
  // send on this connection instead of throwing into the host's frame.
  send(channel, data) {
    try { channel.send(data); return true; }
    catch (error) { this.close(error); return false; }
  }
  sendReliable(bytes, size) {
    if (!this.open) return false;
    if (!size || this.reliable.bufferedAmount + size > QUEUE_LIMIT) {
      this.close(new Error(size ? "Reliable queue exceeded" : "Reliable packet overflow"));
      return false;
    }
    // Compress whole updates only. No cross-frame dictionary or extra
    // queue. Large roster changes often fit in one chunk once compressed.
    if (this.deflate && size >= 1024 && size <= PACK_LIMIT) {
      const packed = deflateSync(bytes.subarray(0, size), DEFLATE);
      if (packed.length < size && packed.length <= RELIABLE_CHUNK) {
        this.sendBuffer[0] = 2;
        this.sendBuffer.set(packed, 1);
        if (!this.send(this.reliable, this.sendBuffer.subarray(0, packed.length + 1))) return false;
        this.count.reliableOut += packed.length + 1;
        return true;
      }
    }
    for (let offset = 0; offset < size;) {
      const length = Math.min(size - offset, RELIABLE_CHUNK);
      this.sendBuffer[0] = Number(offset + length === size);
      for (let i = 0; i < length; i++) this.sendBuffer[i + 1] = bytes[offset + i];
      if (!this.send(this.reliable, this.sendBuffer.subarray(0, length + 1))) return false;
      this.count.reliableOut += length + 1;
      offset += length;
    }
    return true;
  }
  sendSnapshot(bytes, size) {
    if (!this.open) return;
    if (this.recovery || size > SNAPSHOT_LIMIT || this.snapshot.bufferedAmount > 2048) { this.count.dropped++; return; }
    if (!this.send(this.snapshot, bytes.subarray(0, size))) return;
    this.count.snapshotOut += size;
  }
  close(error) {
    if (this.closed) return;
    this.closed = true; this.open = false;
    this.error = error?.message;
    clearTimeout(this.recovery);
    this.connection.close();
    this.hooks.onClose(error);
  }
}
