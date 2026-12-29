const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const validCode = code => /^[A-HJ-NP-Z2-9]{6}$/.test(code);
export function roomCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  let code = "";
  for (const byte of bytes) code += alphabet[byte & 31];
  return code;
}

const LEASE = 20000;
const LIMIT = 4;
const validMap = map => typeof map === "string" && /^[a-z0-9-]{1,60}$/.test(map);
const reply = (body, status = 200) => Response.json(body, { status });
const error = (reason, status = 409) => reply({ error: reason }, status);

export class Room {
  members = new Map();
  next = 0;
  start = null;

  constructor(onVacancy) { this.onVacancy = onVacancy; }

  expire(now) {
    for (const [id, member] of this.members)
      if (now - member.seen > LEASE) this.members.delete(id);
    if (!this.members.has(0)) {
      this.members.clear();
      this.start = null;
      this.pool = null;
      this.next = 0;
    } else if (this.pool?.full && !this.start && this.members.size < LIMIT) {
      this.pool.full = false;
      return this.onVacancy?.(this.pool);
    }
  }

  // A queue is a separate object per map/build. Two concurrent overflow
  // requests replace the same full room only once, then try the same next code.
  candidate(previous, vacancy, storage) {
    const open = this.waiting ??= storage?.get("open") ?? [];
    if (vacancy) {
      // A guest can leave before a stale "full" result reaches this queue.
      // Re-list with a fresh ticket so that result cannot remove the vacancy.
      const i = open.findIndex(entry => entry.code === vacancy);
      if (i >= 0) open.splice(i, 1);
    } else if (open.length && open[0].ticket !== previous) return open[0];
    else if (previous) open.shift();
    if (vacancy || !open.length) open.push({ code: vacancy || roomCode(), ticket: crypto.randomUUID() });
    storage?.put("open", open);
    return open[0];
  }

  // Internal only. Check and claim in the actual room in one synchronous turn,
  // so start, cancellation, private code collisions and the fourth seat serialize.
  match(map, queue, code) {
    const now = Date.now();
    this.expire(now);
    if (!this.members.size) this.pool = { map, queue, code };
    if (this.pool?.queue !== queue || this.start) return null;
    if (this.members.size >= LIMIT) {
      this.pool.full = true;
      return null;
    }
    return this.enter(now);
  }

  enter(now) {
    const id = this.next++, key = crypto.randomUUID();
    this.members.set(id, { id, key, seen: now, inbox: [], pick: null });
    return { id, token: key };
  }

  async fetch(request) {
    if (request.method !== "POST") return error("method", 405);
    const body = await request.text();
    if (body.length > 65536) return error("size", 413);
    let message;
    try { message = JSON.parse(body); } catch { return error("request", 400); }
    if (!message || typeof message !== "object") return error("request", 400);
    const now = Date.now(), { op, token } = message;
    this.expire(now);
    if (op === "create" && this.members.size) return error("collision");
    if (op === "create" || op === "join") {
      if (op === "join" && (this.pool || !this.members.size || this.start || this.members.size >= LIMIT)) return error("unavailable");
      return reply(this.enter(now));
    }
    const member = this.members.get(message.id);
    if (!member || member.key !== token) return error("closed", 404);
    member.seen = now;
    if (op === "leave") {
      this.members.delete(member.id);
      // Do not acknowledge a cancellation before the released seat is listed.
      await this.expire(now);
      return reply({});
    }
    if (op === "signal") {
      const peer = this.members.get(message.to);
      const { description } = message;
      // The roster stays locked. Existing host/guest pairs can renegotiate ICE.
      if (!peer || (peer.id === 0) === (member.id === 0) ||
          description?.type !== (member.id === 0 ? "offer" : "answer") || typeof description.sdp !== "string")
        return error("signal", 400);
      if (peer.inbox.length >= 8) return error("signal");
      peer.inbox.push({ from: member.id, description });
      return reply({});
    }
    if (op === "pick" && !this.start && typeof message.pick === "string" && /^[a-zA-Z0-9_-]{1,40}$/.test(message.pick)) {
      member.pick = message.pick;
      member.ready = message.ready === true;
      return reply({});
    }
    if (op === "start") {
      const roster = [...this.members.values()];
      // The deck sends the loadouts the host saw, even for friend codes.
      // A cancel or change can reach this room before the next host poll.
      // The older weapon-only lobby has no ready button or picks array.
      if (member.id !== 0 || this.start || !validMap(message.map) || roster.some(p => !p.pick) ||
          (this.pool && this.pool.map !== message.map) ||
          ((this.pool || message.picks !== undefined) && (roster.length < 2 ||
            !Array.isArray(message.picks) || message.picks.length !== roster.length ||
            roster.some((p, i) => !p.ready || p.pick !== message.picks[i]))) ||
          !Number.isInteger(message.seed) || message.seed < 1 || message.seed >= 1e9 ||
          !Array.isArray(message.roster) || roster.length !== message.roster.length ||
          roster.some((p, i) => p.id !== message.roster[i])) return error("start");
      this.start = { map: message.map, seed: message.seed, players: roster.map(({ id, pick }) => ({ id, pick })) };
      return reply({});
    }
    if (op === "member") return reply({});
    if (op === "poll") {
      const signals = member.inbox.splice(0);
      return reply({ players: [...this.members.values()].map(({ id, pick }) => ({ id, pick })), signals, start: this.start });
    }
    return error("request", 400);
  }
}

// ice: optional async () => RTCIceServer[] (TURN credentials); only room members may ask.
export async function route(request, getRoom, allowedOrigin = "", ice = null) {
  const origin = request.headers.get("origin");
  if (origin && allowedOrigin && origin !== allowedOrigin) return error("origin", 403);
  const headers = { "access-control-allow-origin": origin || "*", "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "content-type", "cache-control": "no-store", vary: "Origin" };
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  const path = new URL(request.url).pathname;
  const code = path.slice(1);
  let result;
  if (path === "/rooms") {
    if (request.method !== "POST") return error("method", 405);
    const body = JSON.stringify({ op: "create" });
    for (let i = 0; i < 5; i++) {
      const key = roomCode();
      const created = await getRoom(key).fetch(new Request(request.url, { method: "POST", body }));
      if (!created.ok) continue;
      result = reply({ ...await created.json(), code: key });
      break;
    }
    result ||= error("unavailable", 503);
  } else if (path === "/match") {
    if (request.method !== "POST") return error("method", 405);
    const { map, build } = await request.json().catch(() => null) || {};
    if (!validMap(map) || typeof build !== "string" || !/^[a-f0-9]{16}$/.test(build)) return error("request", 400);
    const name = `queue:${map}:${build}`, queue = getRoom(name);
    let previous = null;
    for (let i = 0; i < 5; i++) {
      const { code: key, ticket } = await queue.candidate(previous);
      const seat = await getRoom(key).match(map, name, key);
      if (seat) { result = reply({ ...seat, code: key }); break; }
      previous = ticket;
    }
    result ||= error("unavailable", 503);
  } else if (path === "/ice") {
    const body = await request.json().catch(() => ({}));
    const member = ice && validCode(body.code) && await getRoom(body.code).fetch(new Request(request.url,
      { method: "POST", body: JSON.stringify({ op: "member", id: body.id, token: body.token }) }));
    result = member?.ok ? reply({ iceServers: await ice() }) : error("unavailable", 404);
  } else if (validCode(code)) result = await getRoom(code).fetch(request);
  else result = error("unavailable", 404);
  const response = new Response(result.body, result);
  for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
  return response;
}
