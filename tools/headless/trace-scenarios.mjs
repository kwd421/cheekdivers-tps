// Scenario trace: run deterministic damage scenarios and record the
// Math.random stream (index, value, calling function), damage pipeline calls
// and the values handed to rule calls. Needs a dev build (node build.mjs --dev-api).
//   node tools/headless/trace-scenarios.mjs <out.json>
import fs from "node:fs";
import { openGame } from "./harness.mjs";
import { scenarios, scenarioExpression } from "./scenario-list.mjs";

const NAMES = ["grenade-static-cover", "gunshot-heard", "fires-at-retreating-player"];
const install = `(() => {
  const log = window.__trace = [];
  const caller = () => { const s = new Error().stack.split("\\n"); const f = (s[3] || "").trim().split(" "); const w = f[1] || "?"; return w.includes("game.js") ? "game.js" + w.slice(w.indexOf(":", w.indexOf("game.js"))) : w; };
  const rnd = Math.random; let n = 0;
  Math.random = () => { const v = rnd(); log.push(["rand", n++, +v.toFixed(12), caller()]); return v; };
  const t = window.__reedlineRaid, c = t.combat, val = (x, d = 0) => {
    if (typeof x === "number") return +x.toFixed(2);
    if (x === null || x === undefined || typeof x !== "object") return x;
    if (x === c.player) return "player";
    if (x.isVector3) return [+x.x.toFixed(2), +x.y.toFixed(2), +x.z.toFixed(2)];
    if (x.isObject3D) return "obj:" + x.name;
    if (x.id !== undefined && x.root) return "enemy:" + x.id;
    if (d >= 2) return Array.isArray(x) ? "[" + x.length + "]" : "{}";
    const o = {}; for (const [k, v] of Object.entries(x)) if (typeof v !== "function" && k !== "hurtNotice" && k !== "target" && k !== "source") o[k] = val(v, d + 1);
    if (x.target) o.target = val(x.target, d + 1); return o; };
  const wrap = (obj, name, tag) => { const f = obj[name]; if (typeof f !== "function") return;
    obj[name] = function (...a) { log.push(["call", tag, a.map((x) => val(x))]); return f.apply(this, a); }; };
  for (const m of ["apply", "resolve", "confirm", "deal"]) wrap(c.damage, m, "damage." + m);
  if (c.damage.presentation) for (const m of ["playerHurt", "enemyHit", "confirm"]) wrap(c.damage.presentation, m, "presentation." + m);
  wrap(c, "creditKill", "rule.creditKill");
  wrap(t.ai, "notifyDamage", "rule.notifyDamage");
  for (const e of t.ai.enemies) wrap(e, "receiveHit", "rule.receiveHit");
  for (const m of ["hurt", "hit", "kill", "mark", "flash"]) wrap(c.feedback, m, "feedback." + m);
})()`;
const out = {};
const game = await openGame();
for (const name of NAMES) {
  await game.openDeck({ flags: "manual-clock" });
  await game.deploy();
  await game.evaluate(install);
  const result = await game.evaluate(scenarioExpression(scenarios[name]));
  const trace = await game.evaluate("window.__trace");
  out[name] = { pass: result.pass, trace };
  console.log(name, result.pass, trace.length, "events",
    trace.filter((e) => e[0] === "rand").length, "draws");
}
await game.close();
fs.writeFileSync(process.argv[2], JSON.stringify(out));
process.exit(0);
