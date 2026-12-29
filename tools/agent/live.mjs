// node tools/agent/live.mjs [--port 8790] [--query "?seed=79&ai-log"]
// A long-lived headless game for agents: launch once, then send commands
// instead of relaunching Chrome for every check (seconds instead of a minute).
//   curl -s localhost:8790/eval --data 'reedline.observe()'
//   curl -s localhost:8790/eval --data 'await reedline.shootAt(id)'   (await allowed)
//   curl -s "localhost:8790/nav?q=?seed=3%26ai-log"        reload a map (also after a rebuild)
//   curl -s "localhost:8790/shot?file=/tmp/a.png"                    screenshot
//   curl -s localhost:8790/errors                                      page errors since load
//   curl -s localhost:8790/quit
// Every /eval runs inside an async function; return a value to get it back
// as JSON. A bare expression is returned automatically.
import http from "node:http";
import { openGame } from "../headless/harness.mjs";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const port = Number(arg("--port", 8790));
let query = arg("--query", "?seed=79&ai-log");
const game = await openGame({ dist: new URL("../../dist", import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1"), width: 1400, height: 860 });

async function load(q) {
  query = q;
  const flags = new URLSearchParams(q);
  const seed = Number(flags.get("seed") ?? 79);
  await game.openDeck({ seed, flags: flags.toString(), job: flags.get("job") });
  return game.deploy();
}

const wrap = (code) => {
  const body = /\breturn\b/.test(code) ? code : `return (${code.replace(/;\s*$/, "")});`;
  return `(async () => { const r = window.reedline; ${body} })().then(v => JSON.stringify(v === undefined ? null : v))`;
};

console.log("loading", query, await load(query));
http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  let body = "";
  for await (const chunk of req) body += chunk;
  const reply = (status, data) => { res.writeHead(status, { "content-type": "application/json" }); res.end(typeof data === "string" ? data : JSON.stringify(data)); };
  try {
    if (url.pathname === "/eval") return reply(200, await game.evaluate(wrap(body)));
    if (url.pathname === "/nav") return reply(200, { status: await load(url.searchParams.get("q") || query) });
    if (url.pathname === "/shot") { await game.screenshot(url.searchParams.get("file")); return reply(200, { ok: true }); }
    if (url.pathname === "/errors") return reply(200, game.errors);
    if (url.pathname === "/quit") { reply(200, { bye: true }); await game.close(); process.exit(0); }
    reply(404, { error: "use /eval /nav /shot /errors /quit" });
  } catch (e) {
    reply(500, { error: String(e.message || e).slice(0, 2000) });
  }
}).listen(port, "127.0.0.1", () => console.log("agent session on http://127.0.0.1:" + port));
