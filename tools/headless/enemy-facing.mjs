// Enemies walking backwards: how many moving frames have a body facing more
// than 90 degrees off where it walks (dev API reedline.enemy.facing,
// dist/js/tools/dev/enemy-facing.js), by reason, on the third-person field.
//   node build.mjs --dev-api
//   node tools/headless/enemy-facing.mjs [--dist dist] [--seed 3] [--seconds 20] [--json r.json] [--shots dir [--shots-only]]
// Scenes (manual clock, fixed steps): "fight" (she stands 45 m off a site,
// its guards told, and walks side to side firing), "lost" (she goes 40 m
// farther after 8 s: chase and search), each at the nearest and the second
// nearest site. Air drones are left out by the recorder. --shots: third-person
// pictures of the fight (no ?ai-log). Report tool, not in check.mjs.
import fs from "node:fs";
import path from "node:path";
import { openGame } from "./harness.mjs";

const argv = process.argv.slice(2), arg = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : d; };
const dist = arg("dist", process.env.TPS_DIST || "dist"), seed = Number(arg("seed", "3")), seconds = Number(arg("seconds", "20")), shots = arg("shots", null);
const scenes = !argv.includes("--shots-only");

// In the page: one scene, `frames` steps. Unless "field", she stands `far` m
// off the site nearest her start (its guards told where she is) and walks
// `walk` m/s side to side over 24 m, firing every half second when `fire`;
// `hide` takes her 40 m farther away after 8 s (out of their sight).
const scene = (name, frames, { site, far = 45, walk = 0, fire = false, hide = false }) => `(async () => {
  const raid = window.__reedlineRaid, { ai, query, player, combat } = raid, r = reedline;
  const ground = ai.enemies.filter(e => e.alive && !(e.profile.movement ?? e.bodyProfile?.movement)?.clearance);
  const sites = new Map();
  for (const e of ground) if (e.route.area) (sites.get(e.route.group) ?? sites.set(e.route.group, []).get(e.route.group)).push(e);
  const p0 = { x: player.position.x, z: player.position.z }, centre = (g) => ({ x: g.reduce((s, e) => s + e.position.x, 0) / g.length, z: g.reduce((s, e) => s + e.position.z, 0) / g.length });
  const guards = ${site} ? [...sites.values()].sort((a, b) => { const p = centre(a), q = centre(b);
    return Math.hypot(p.x - p0.x, p.z - p0.z) - Math.hypot(q.x - p0.x, q.z - p0.z); })[${site} - 1] : [];
  let start = p0, side = { x: 1, z: 0 }, away = { x: 0, z: -1 };
  raid.context.run(() => {
    combat.vitals.health = 99999;
    if (guards.length) {
      const c = centre(guards), d = Math.hypot(p0.x - c.x, p0.z - c.z) || 1;
      away = { x: (p0.x - c.x) / d, z: (p0.z - c.z) / d }; side = { x: -away.z, z: away.x };
      const p = query.findStandable(c.x + away.x * ${far}, c.z + away.z * ${far}, .42);
      player.place(p.x, p.y, p.z); start = { x: p.x, z: p.z };
      for (const e of guards) e.noticeThreat({ x: p.x, y: p.y + 1, z: p.z }, "shared", false);
    }
    raid.snapshot?.fill();
  });
  if (raid.thirdPerson) raid.aimFollowCamera.yaw = Math.atan2(away.x, away.z);
  r.enemy.facing.start();
  for (let f = 0; f < ${frames}; f += 2) {
    raid.context.run(() => {
      combat.vitals.health = 99999;
      const gone = ${hide} && f > 480 ? 40 : 0;
      if (${walk} || gone) {
        const s = Math.sin(f / 60 * ${walk} / 12 * Math.PI) * 12, x = start.x + side.x * s + away.x * gone, z = start.z + side.z * s + away.z * gone;
        const p = query.findStandable(x, z, .42);
        player.place(p.x, p.y, p.z);
      }
    });
    if (${fire} && f % 30 === 0) {
      const near = guards.filter(e => e.alive).sort((a, b) =>
        Math.hypot(a.position.x - player.position.x, a.position.z - player.position.z) -
        Math.hypot(b.position.x - player.position.x, b.position.z - player.position.z))[0];
      if (near) { r.aimAt(near.position.x, near.position.y + 1, near.position.z); r.fire(); }
    }
    await r.step(2);
  }
  return { scene: ${JSON.stringify(name)}, ...r.enemy.facing.stop(), creations: r.creations() };
})()`;

const game = await openGame({ dist, width: 1280, height: 800 });
const results = [];
try {
  const frames = Math.round(seconds * 60);
  if (scenes) for (const [name, options] of [["fight1", { site: 1, walk: 4, fire: true }], ["fight2", { site: 2, walk: 4, fire: true }],
    ["lost1", { site: 1, hide: true }], ["lost2", { site: 2, far: 30, hide: true }]]) {
    await game.openDeck({ seed: seed, flags: "greybox=0&manual-clock" });
    await game.deploy();
    const row = await game.evaluate(scene(name, frames, options));
    console.log(JSON.stringify({ scene: row.scene, moving: row.moving, backwards: row.backwards, steps: row.steps, backSteps: row.backSteps,
      share: row.moving ? +(row.backwards / row.moving).toFixed(4) : 0, byWhy: row.byWhy, creations: row.creations }));
    results.push(row);
  }
  if (shots) {
    // Real time, no ai-log: she stands 45-60 m off the nearest site, its guards
    // told and free of their ring; they come at her. Over her shoulder, the whole view and its
    // middle enlarged twice.
    fs.mkdirSync(shots, { recursive: true });
    await game.openDeck({ seed: seed, flags: "greybox=0&mainthread" });
    await game.deploy();
    await game.sleep(2500); // the loading screen lifts
    await game.evaluate(`(() => { const raid = window.__reedlineRaid, { ai, query, player, combat } = raid;
      const sites = new Map();
      for (const e of ai.enemies) if (e.alive && e.route.area) (sites.get(e.route.group) ?? sites.set(e.route.group, []).get(e.route.group)).push(e);
      const p0 = player.position, centre = (g) => ({ x: g.reduce((s, e) => s + e.position.x, 0) / g.length, z: g.reduce((s, e) => s + e.position.z, 0) / g.length });
      const guards = [...sites.values()].sort((a, b) => { const p = centre(a), q = centre(b);
        return Math.hypot(p.x - p0.x, p.z - p0.z) - Math.hypot(q.x - p0.x, q.z - p0.z); })[0];
      const c = centre(guards), d = Math.hypot(p0.x - c.x, p0.z - c.z) || 1, away = { x: (p0.x - c.x) / d, z: (p0.z - c.z) / d };
      // Open ground for her and the camera behind her (no rock round the arm).
      let at = null;
      for (let far = 45; far <= 60 && !at; far += 3) for (const side of [0, 4, -4, 8, -8]) {
        const x = c.x + away.x * far - away.z * side, z = c.z + away.z * far + away.x * side;
        let open = true;
        for (let k = -2; k <= 7 && open; k++) open = query.canStand(x + away.x * k, z + away.z * k, .9);
        if (open) { at = { x, z }; break; }
      }
      at ??= { x: c.x + away.x * 45, z: c.z + away.z * 45 };
      raid.context.run(() => { combat.vitals.health = 99999;
        const p = query.findStandable(at.x, at.z, .42); player.place(p.x, p.y, p.z);
        // As if they answered a call: out of their site's ring to her.
        for (const e of guards) { e.answeredAlarm = true; e.noticeThreat({ x: p.x, y: p.y + 1, z: p.z }, "shared", false); } });
      raid.aimFollowCamera.yaw = Math.atan2(away.x, away.z); raid.aimFollowCamera.pitch = .12; })()`);
    for (let i = 0; i < 14; i++) {
      // Then she is 25 m behind them, at their backs (they lose her): they turn and come after her.
      if (i === 8) await game.evaluate(`(() => { const raid = window.__reedlineRaid, { ai, query, player } = raid;
        const near = ai.enemies.filter(e => e.alive && e.answeredAlarm), c = { x: near.reduce((s, e) => s + e.position.x, 0) / near.length, z: near.reduce((s, e) => s + e.position.z, 0) / near.length };
        const d = Math.hypot(c.x - player.position.x, c.z - player.position.z) || 1, u = { x: (c.x - player.position.x) / d, z: (c.z - player.position.z) / d };
        raid.context.run(() => { const p = query.findStandable(c.x + u.x * 25, c.z + u.z * 25, .42); player.place(p.x, p.y, p.z); });
        raid.aimFollowCamera.yaw = Math.atan2(u.x, u.z); })()`);
      await game.sleep(i === 8 ? 600 : 1500);
      await game.evaluate(`(() => { const raid = window.__reedlineRaid; raid.context.run(() => { raid.combat.vitals.health = 99999; }); })()`);
      for (const [name, clip] of [["", null], ["-x2", { x: 320, y: 200, width: 640, height: 400, scale: 2 }]]) {
        const shot = await game.send("Page.captureScreenshot", { format: "png", ...(clip && { clip }) });
        fs.writeFileSync(path.join(shots, `${i < 8 ? "approach" : "follow"}-${i}${name}.png`), Buffer.from(shot.data, "base64"));
      }
    }
  }
  if (game.errors.length) console.log(game.errors.slice(0, 5));
} finally { await game.close(); }
if (arg("json", null)) fs.writeFileSync(arg("json"), JSON.stringify(results, null, 1));
