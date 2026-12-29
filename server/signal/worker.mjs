import { DurableObject } from "cloudflare:workers";
import { Room, route } from "./rooms.mjs";

// Rooms are ephemeral. Active peers poll frequently and keep their leases.
export class SignalRoom extends DurableObject {
  room = new Room(({ queue, code }) => {
    const listed = this.env.ROOMS.getByName(queue).candidate(null, code);
    this.ctx.waitUntil(listed); // Lease expiry can also be discovered during a poll.
    return listed;
  });
  candidate(previous, vacancy) { return this.room.candidate(previous, vacancy, this.ctx.storage.kv); }
  match(map, queue, code) { return this.room.match(map, queue, code); }
  fetch(request) { return this.room.fetch(request); }
}

// Short-lived Cloudflare TURN credentials (secrets TURN_KEY_ID, TURN_API_TOKEN).
// Port 53 URLs are dropped: browsers block that port.
async function turnServers(env) {
  // The client can still connect directly. Keep the request shorter than
  // the room's 5 s deadline and never log a URL, body or credential.
  let status = 0;
  try {
    const key = encodeURIComponent(env.TURN_KEY_ID.trim());
    const response = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${key}/credentials/generate-ice-servers`, {
      method: "POST", headers: { authorization: `Bearer ${env.TURN_API_TOKEN.trim()}`, "content-type": "application/json" },
      signal: AbortSignal.timeout(3000), body: JSON.stringify({ ttl: 3600 }) });
    status = response.status;
    if (response.ok) {
      const { iceServers } = await response.json();
      const servers = [iceServers].flat().map(server => ({ ...server,
        urls: [server.urls].flat().filter(url => typeof url === "string" && !/:53(\?|$)/.test(url)) }))
        .filter(server => server.urls.length);
      if (servers.some(server => server.urls.some(url => /^turns?:/.test(url)))) return servers;
    }
  } catch { /* The status is enough to distinguish a transport failure from an issuer error. */ }
  console.warn("TURN unavailable", status);
  return [];
}

export default {
  fetch(request, env) {
    const ice = env.TURN_KEY_ID && env.TURN_API_TOKEN ? () => turnServers(env) : null;
    return route(request, code => env.ROOMS.getByName(code), env.GAME_ORIGIN, ice);
  },
};
