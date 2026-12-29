import { EMOTES } from "../../content/anim/chibi-humanoid.js";
import { RtcTransport } from "../../engine/net/rtc-transport.js";
import { HELLO } from "../../rules/simulation/coop-input.js";

const PUBLIC_STUN = { urls: "stun:stun.l.google.com:19302" };
const POLL_MS = 300;
const LIVE_POLL_MS = 3000;
// Allow both peers to gather candidates and exchange their offer/answer.
// Unlike the room lease, this deadline isn't renewed by a successful poll.
const GUEST_LINK_MS = 18000;
const DECK = 211; // Unreliable lobby pose, never simulation input.

export function coopConfig(query) {
  const config = globalThis.REEDLINE_COOP || {};
  const build = new URL(document.querySelector('script[src*="game.js"]').src).searchParams.get("v");
  return { build, signal: (query.get("signal") || config.signal || new URL("signal/", location.href).href).replace(/\/$/, ""),
    iceServers: [...(config.stun === false ? [] : [PUBLIC_STUN]), ...(config.turn ? [config.turn] : [])] };
}

export class CoopRoom {
  constructor(config, observer) {
    Object.assign(this, { config, observer, players: [], peers: new Map() });
    this.poses = new Map();
    this.latencyLabel = this.latencyLabel.bind(this);
    this.unload = () => this.close(true);
    window.addEventListener("pagehide", this.unload);
  }
  async request(op, fields, keepalive = false) {
    const resource = op === "create" ? "rooms" : op === "ice" || op === "match" ? op : this.code;
    const response = await fetch(`${this.config.signal}/${resource}`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ op: op === "ice" ? undefined : op, id: this.id, token: this.token, ...fields }),
      keepalive, signal: AbortSignal.timeout(5000),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error);
    return body;
  }
  async open(code, map) {
    this.code = code;
    const { build } = this.config;
    const room = map ? await this.request("match", { map, build }) : await this.request(code ? "join" : "create");
    this.code = room.code || code; this.id = room.id; this.token = room.token;
    if (this.closed) { this.request("leave", null, true).catch(() => {}); return; }
    await this.addRelays();
    if (this.closed) return;
    // Never exchange direct candidates with strangers. Only a fully local
    // developer session (page and signaling on loopback) runs without TURN.
    if (map && ![location.hostname, new URL(this.config.signal, location.href).hostname]
      .every(host => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(host))) {
      this.policy = "relay";
      if (!this.config.iceServers.some(s => [s.urls].flat().some(url => /^turns?:/.test(url)))) throw new Error("relay");
    }
    if (this.id !== 0) this.joinTimer = setTimeout(() => {
      if (!this.raid && !this.peers.get(0)?.open) this.close(false, "link");
    }, GUEST_LINK_MS);
    this.poll();
  }
  // TURN relays from the signaling server, for peers whose NAT blocks a direct path.
  async addRelays() {
    try {
      const { iceServers } = await this.request("ice", { code: this.code });
      this.config.iceServers = [...this.config.iceServers, ...iceServers];
    } catch {}
  }
  async poll() {
    if (this.closed) return;
    try {
      const data = await this.request("poll");
      if (this.closed) return;
      this.players = data.players;
      this.syncPeers(data.signals);
      if (this.closed) return;
      if (data.start && !this.raid) {
        clearTimeout(this.joinTimer);
        this.raid = data.start;
        this.observer.start(this.raid);
      }
      this.failures = 0;
      this.observer.update();
    } catch (error) {
      if (error.message === "closed" || (this.failures = (this.failures || 0) + 1) >= 3) {
        // Losing the room lease prevents ICE restarts, but live data
        // channels still own the session, including a host leaving.
        if (!this.raid) this.close(false, this.id !== 0 ? "host" : "network");
        return;
      }
    }
    const stable = this.raid && ![...this.peers.values()].some(p => p.recovery && !p.closed);
    if (!this.closed) this.timer = setTimeout(() => this.poll(), stable ? LIVE_POLL_MS : POLL_MS);
  }
  syncPeers(signals) {
    if (this.id === 0 && !this.raid) {
      for (const id of this.peers.keys()) if (!this.players.some(p => p.id === id)) this.removePeer(id);
      for (const p of this.players) if (p.id && !this.peers.has(p.id)) this.connect(p.id);
    }
    for (const { from, description } of signals) {
      const peer = this.peers.get(from);
      // Public matches are grouped by bundle already. Friend rooms share the
      // same wire format, so check before accepting any SDP or loading a map.
      if (!this.raid && this.config.build && description.build !== this.config.build) {
        if (this.id !== 0) return this.close(false, "version");
        if (peer && !peer.closed) { peer.staleBuild = true; peer.close(); }
        continue;
      }
      if (!peer) {
        if (this.id !== 0 && !this.raid) this.connect(from, description);
      } else if (peer.closed) continue;
      else if (this.id !== 0) this.signal(from, peer, description);
      else if (peer.connection.signalingState === "have-local-offer") {
        peer.deflate = description.deflate === true;
        peer.connection.setRemoteDescription(description).then(() => peer.reportState())
          .catch(error => { if (!this.raid) peer.close(error); });
      }
    }
  }
  connect(id, remote) {
    const peer = new RtcTransport(this.config.iceServers, !remote, {
      onInterrupt: () => {
        if (!this.raid || this.closed || peer.closed) return false;
        // Only the host offers. Keep the same ordered channel, wire dictionary
        // and party slot while the browser gathers a new candidate pair.
        if (this.id === 0) {
          peer.connection.restartIce();
          this.signal(id, peer);
        }
        return true;
      },
      onOpen: () => {
        clearTimeout(this.joinTimer);
        this.observer.update();
      },
      onClose: error => {
        if (this.closed || this.peers.get(id) !== peer) return;
        if (this.raid) {
          if (error) console.warn("[REEDLINE COOP] peer", id, error.message);
          if (this.id === 0) this.authority?.drop(id);
          else return this.close(false, error ? "network" : "host");
        } else if (this.id !== 0) return this.close(false, "link");
        this.observer.update();
      },
      onReliable: (bytes, length) => {
        if (this.closed || this.peers.get(id) !== peer) return;
        if (this.id !== 0) return this.replica?.receive(bytes, length);
        if (this.authority) return this.authority.receive(id, bytes, length);
        // Start is polled independently. Remember a fast guest's one-shot
        // greeting by channel, never its mutable receive buffer or seat.
        if (length === 1 && bytes[0] === HELLO) (this.earlyHello ??= new WeakSet()).add(peer);
      },
      onSnapshot: data => {
        if (this.closed || this.peers.get(id) !== peer) return;
        if ((data.byteLength === 10 || data.byteLength === 13) && new Uint8Array(data)[0] === DECK) {
          if (!this.raid) this.receivePose(id, data);
          return;
        }
        if (this.id === 0) this.authority?.receive(id, new Uint8Array(data), data.byteLength, true);
        else this.replica?.receiveSnapshot(data);
      },
    }, this.policy);
    this.peers.set(id, peer);
    this.signal(id, peer, remote);
  }
  // Same lossy channel as the field. Only the host forwards guest movement.
  moveOnDeck(p, dt) {
    if (this.raid || !this.peers.size) return;
    const v = this.pose ??= new DataView(new ArrayBuffer(13));
    const x = Math.round(p.x*100), z = Math.round(p.z*100), yaw = Math.round(p.yaw*1000);
    this.sincePose = (this.sincePose ?? 1) + dt;
    const slot = p.emoteAt != null ? p.slot : null;
    const same = x === v.getInt16(4) && z === v.getInt16(6) && yaw === v.getInt16(8);
    if (slot === this.sentSlot && this.sincePose < (same ? (slot == null ? .9 : .24) : .08)) return;
    this.sentSlot = slot;
    this.sincePose = 0;
    v.setUint8(0, DECK); v.setUint8(1, v.getUint8(1)+1);
    v.setUint16(2,this.id); v.setInt16(4,x); v.setInt16(6,z); v.setInt16(8,yaw);
    // Loss or a late join only misses the beginning, never restarts the gesture.
    if (slot != null) {
      v.setUint8(10, slot);
      v.setUint16(11, Math.round(performance.now()-p.emoteAt));
    }
    const bytes = new Uint8Array(v.buffer, 0, slot != null ? 13 : 10);
    for (const peer of this.peers.values()) peer.sendSnapshot(bytes, bytes.length);
  }
  receivePose(from, data) {
    const v = new DataView(data), id = this.id ? v.getUint16(2) : from;
    if (id === this.id || !this.players.some(p => p.id === id)) return;
    const seq = v.getUint8(1), previous = this.poses.get(id);
    if (previous && performance.now() - previous.time < 1500 && ((seq - previous.seq - 1) & 255) >= 127) return;
    const time = performance.now();
    const slot = data.byteLength === 13 ? v.getUint8(10) : null;
    if (slot != null && !EMOTES[slot]) return;
    let emoteAt = slot != null ? time - v.getUint16(11) : null;
    if (emoteAt != null && previous?.slot === slot && previous.emoteAt != null && Math.abs(previous.emoteAt - emoteAt) < 150) emoteAt = previous.emoteAt;
    this.poses.set(id,{ seq, time, slot, emoteAt, x: v.getInt16(4)/100, z: v.getInt16(6)/100, yaw: v.getInt16(8)/1000 });
    if (!this.id) {
      v.setUint16(2,id);
      const bytes = new Uint8Array(data);
      for (const [other,peer] of this.peers) if (other !== id) peer.sendSnapshot(bytes, bytes.length);
    }
  }
  async signal(id, peer, remote) {
    try {
      const description = await peer.description(remote);
      description.build = this.config.build;
      if (this.closed || peer.closed) return;
      try { await this.request("signal", { to: id, description }); }
      catch (error) {
        if (!this.raid || this.closed || peer.closed || error.message === "closed") throw error;
        // A request can time out during the same outage as the data channel.
        await this.request("signal", { to: id, description });
      }
    } catch (error) { if (!this.raid) peer.close(error); }
  }
  removePeer(id) {
    this.poses.delete(id);
    const peer = this.peers.get(id);
    this.peers.delete(id);
    peer?.close();
  }
  // Only called when the FPS display paints, never on the simulation path.
  latencyLabel() {
    const now = performance.now(), refresh = !(now - this.lastStats < 2400);
    if (refresh) this.lastStats = now;
    const links = [];
    for (const [id, peer] of this.peers) {
      if (!peer.open || peer.closed) continue;
      if (refresh) peer.sampleLatency();
      const label = id ? (this.raid.players.findIndex(p => p.id === id) + 1) + "P " : "";
      const route = peer.protocol ? (peer.relayed ? "중계 " : "직접 ") + peer.protocol + " " : peer.relayed ? "중계 " : "";
      links.push(label + route + (peer.rttMs == null ? "…" : Math.round(peer.rttMs) + "ms"));
    }
    if (!links.length) return "";
    const a = this.replica?.metrics;
    const input = a ? " · 입력 확인 " + (now - a.ackAt < 1000 ? Math.round(a.ackMs) + "ms" : "…") : "";
    return " · 핑 " + links.join(" / ") + input;
  }
  canStart() {
    return this.id === 0 && this.players.length > 1 && this.players.every(p => p.pick && (!p.id || this.peers.get(p.id)?.open));
  }
  close(unloading = false, reason = "") {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.timer);
    clearTimeout(this.joinTimer);
    window.removeEventListener("pagehide", this.unload);
    if (this.token) this.request("leave", null, unloading).catch(() => {});
    for (const peer of this.peers.values()) peer.close();
    if (!unloading) this.observer.close(reason);
  }
}
