// Firing trace (manual clock). Every prepareShot (shooter, muzzle, origin,
// kind), damage calls, the player's runtime clocks per step, a reload mid-way,
// and the Math.random stream (separately, it can carry real-time frame draws).
// Needs a dev build.   node tools/headless/trace-fire.mjs <out.json>
import fs from "node:fs";
import { openGame } from "./harness.mjs";
const game = await openGame({ dist: process.env.TPS_DIST || "dist" });
await game.openDeck({ flags: "manual-clock&ai-log" });
await game.deploy();
const out = await game.evaluate(`(async () => {
  const R = reedline, t = __reedlineRaid, c = t.combat, log = [], rands = [];
  R.clock.manual(true);
  const rnd = Math.random; Math.random = () => { const v = rnd(); rands.push(v); return v; };
  const v3 = (p) => p && [p.x, p.y, p.z];
  const ps = c.shotResolution.prepareShot.bind(c.shotResolution);
  c.shotResolution.prepareShot = (o) => { const s = ps(o); log.push(["shot", o.shooter === c.player ? "player" : o.shooter.id, v3(o.muzzle), v3(s.origin), o.weaponKind, Boolean(s.muzzleBlock)]); return s; };
  for (const m of ["apply", "deal"]) { const f = c.damage[m].bind(c.damage); c.damage[m] = (hit, ...a) => { log.push(["damage." + m, hit.damage, hit.weakPoint, hit.target?.id ?? "player"]); return f(hit, ...a); }; }
  const clocks = () => { const r = c.active?.runtime; return r ? [r.instance.rounds, r.instance.reserve, r.instance.condition?.toFixed(6) ?? null, r.reloading, r.cooldown, r.shotAge, r.reloadRemaining, r.dryAge] : null; };
  const step = async (n) => { for (let i = 0; i < n; i++) { await R.step(1); log.push(["clk", clocks()]); } };
  const enemies = R.state().enemies.filter((e) => e.alive), p = R.state().player;
  enemies.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
  R.enemy.parkAll([enemies[0].id]);
  R.player.teleport(enemies[0].x + 6, enemies[0].z + 2); R.player.setHealth(40);
  R.equip("sidearm"); await step(40);
  for (let k = 0; k < 16; k++) { const e = R.enemy.get(enemies[0].id); if (!e?.alive) break;
    R.aimAt(e.x, 1.2, e.z); const r = c.active.runtime; r.triggerPressed = true; R.fire(); await step(6); }
  c.active.runtime.reload(); await step(20);
  await step(90);
  for (let k = 0; k < 6; k++) { R.aimAt(p.x + 3, 1.2, p.z); R.fire(); await step(8); }
  R.player.setHealth(40); await step(240);
  return { log, rands };
})()`);
await game.close();
fs.writeFileSync(process.argv[2], JSON.stringify(out));
console.log("events", out.log.length, "shots", out.log.filter((e) => e[0] === "shot").length, "player shots", out.log.filter((e) => e[0] === "shot" && e[1] === "player").length, "damage", out.log.filter((e) => e[0].startsWith("damage")).length, "rands", out.rands.length);
process.exit(0);
