// Combat overlay pixels at fixed moments, to compare two builds: the visible
// overlay canvases are stacked in page order into one RGBA dump per moment.
//   node build.mjs --dev-api
//   node tools/headless/overlay-pixels.mjs --out before/   (then again on the other build)
//   node tools/headless/overlay-pixels.mjs --compare before/ after/
// Manual clock and a frozen performance.now, so both builds draw the same scene.
import fs from "node:fs";
import path from "node:path";
import { openGame } from "./harness.mjs";

const argv = process.argv.slice(2);
const arg = (name, fallback) => { const i = argv.indexOf("--" + name); return i < 0 ? fallback : argv[i + 1]; };
const MOMENTS = ["start", "hit", "settling", "settled", "moved"];

if (argv.includes("--compare")) {
  const [a, b] = argv.slice(argv.indexOf("--compare") + 1);
  let failed = false;
  for (const name of MOMENTS) {
    const x = fs.readFileSync(path.join(a, name + ".rgba")), y = fs.readFileSync(path.join(b, name + ".rgba"));
    if (x.length !== y.length) { console.log(`${name}: size differs`); failed = true; continue; }
    let pixels = 0, worst = 0, ink = 0;
    for (let i = 0; i < x.length; i += 4) {
      let d = 0;
      for (let c = 0; c < 4; c++) d = Math.max(d, Math.abs(x[i + c] - y[i + c]));
      if (x[i + 3]) ink++;
      if (d) { pixels++; worst = Math.max(worst, d); }
    }
    console.log(`${name.padEnd(9)} drawn px ${ink}  differing px ${pixels}  largest channel difference ${worst}`);
    failed ||= worst > 2;
  }
  process.exit(failed ? 1 : 0);
}

const out = arg("out", "overlay-pixels");
fs.mkdirSync(out, { recursive: true });
const game = await openGame({ dist: arg("dist", process.env.TPS_DIST || "dist"), width: 1280, height: 800 });
const DUMP = `(() => {
  const list = [...document.querySelectorAll(".combat-overlay, .combat-overlay canvas")]
    .filter((c) => c instanceof HTMLCanvasElement && !c.hidden);
  const w = list[0].width, h = list[0].height, sum = new OffscreenCanvas(w, h), ctx = sum.getContext("2d");
  for (const c of list) ctx.drawImage(c, 0, 0);
  const data = ctx.getImageData(0, 0, w, h).data;
  let s = ""; for (let i = 0; i < data.length; i += 0x8000) s += String.fromCharCode.apply(null, data.subarray(i, i + 0x8000));
  return btoa(s);
})()`;
try {
  await game.openDeck({ flags: "mainthread" });
  await game.deploy();
  await game.sleep(1500);
  await game.evaluate(`(() => {
    reedline.player.teleport(-30, 60); reedline.player.setHealth(500);
    reedline.enemy.freezeAll();
    const { player, enemies } = reedline.state();
    enemies.filter((e) => e.alive).slice(0, 3).forEach((e, i) => reedline.enemy.teleport(e.id, player.x + 4 + i * 1.5, player.z + (i - 1) * 2));
    reedline.clock.manual(true); reedline.clock.drawEach(true);
    const t = 123456.789; performance.now = () => t;
  })()`);
  const save = async (name) => fs.writeFileSync(path.join(out, name + ".rgba"), Buffer.from(await game.evaluate(DUMP), "base64"));
  await game.evaluate("reedline.step(30)");
  const target = await game.evaluate(`(() => { const p = reedline.state().player, e = reedline.state().enemies.filter((e) => e.alive)
    .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0]; reedline.aimAt(e.x, 1, e.z); return e; })()`);
  await game.evaluate("reedline.step(2)");
  await save("start");
  // A fresh seed right before the shot: background work draws randoms at its own pace.
  await game.evaluate(`(() => { let s = 7; Math.random = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646; })(); reedline.player.hurt(20); reedline.fire()`);
  await game.evaluate("reedline.step(3)");
  await save("hit");
  await game.evaluate("reedline.step(12)");
  await save("settling");
  await game.evaluate("reedline.step(90)");
  await save("settled");
  await game.evaluate(`reedline.hold("KeyD")`);
  await game.evaluate("reedline.step(20)");
  await game.evaluate(`reedline.release("KeyD")`);
  await game.evaluate("reedline.step(2)");
  await save("moved");
  console.log(`saved ${MOMENTS.length} overlay dumps to ${out} (target ${target.id})`);
  if (game.errors.length) console.error(game.errors.slice(0, 5).join("\n"));
} finally { await game.close(); }
