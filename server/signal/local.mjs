import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { pathToFileURL } from "node:url";
import { Room, route } from "./rooms.mjs";

const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".woff2": "font/woff2", ".json": "application/json" };

export async function startSignaling({ port = 0, host = "127.0.0.1", dist = "dist" } = {}) {
  const rooms = new Map(), root = resolve(dist);
  const getRoom = code => {
    if (!rooms.has(code)) rooms.set(code, new Room(pool => getRoom(pool.queue).candidate(null, pool.code)));
    return rooms.get(code);
  };
  const purge = setInterval(() => {
    for (const [code, room] of rooms) {
      room.expire(Date.now());
      if (!room.members.size && !room.waiting?.some(entry => rooms.get(entry.code)?.members.size)) rooms.delete(code);
    }
  }, 20000).unref();
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");
      if (url.pathname.startsWith("/signal/")) {
        url.pathname = url.pathname.slice(7);
        const request = new Request(url, { method: req.method, headers: req.headers,
          ...(req.method === "POST" ? { body: Readable.toWeb(req), duplex: "half" } : {}) });
        const result = await route(request, getRoom);
        res.writeHead(result.status, Object.fromEntries(result.headers));
        return res.end(await result.text());
      }
      const file = resolve(root, "." + decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname));
      if (!file.startsWith(root + sep) || !(await stat(file).catch(() => null))?.isFile()) {
        res.writeHead(404); return res.end();
      }
      res.writeHead(200, { "content-type": mime[extname(file)] || "application/octet-stream" });
      createReadStream(file).pipe(res);
    } catch {
      res.writeHead(400); res.end();
    }
  });
  server.on("close", () => clearInterval(purge));
  await new Promise((done, reject) => server.once("error", reject).listen(port, host, done));
  const base = `http://${host}:${server.address().port}`;
  return { base, server, close: () => new Promise(done => server.close(done)) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { base } = await startSignaling({ port: Number(process.env.REEDLINE_PORT || 8787),
    host: process.env.REEDLINE_HOST || "127.0.0.1" });
  console.log(`REEDLINE ${base}/`);
}
