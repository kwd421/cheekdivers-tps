// Animation golden: every pose number an actor's frames produce under fixed
// inputs, recorded from a checkout's code to prove a later change keeps (or
// only intentionally changes) them. Runs the game's pose path with its real
// GLB skins and clips in headless Chrome (Node cannot read the GLBs):
// golden-page.js on golden-scenarios.js. Float64, one gzip file per scenario.
//   node tools/anim/golden.mjs record --out tools/anim/golden [--root <checkout>] [--only a,b]
//        [--shots <dir> --shot scenario:frame[,scenario:frame...]] [--query "?butter=kit"] (the page's URL query)
//   node tools/anim/golden.mjs compare <recorded> <other> [--tolerance 1e-9] [--detail]
// compare prints, per scenario, the channels (bone:<name>, node:torso,
// gun:main:root, sim:main:muzzle, hit:<i> ...) that differ beyond the
// tolerance, their largest difference and the frames; exit 1 if any do.
// Pictures (--shots) compare with tools/headless/pixel-compare.mjs.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const arg = (name, fallback) => { const i = argv.indexOf("--" + name); return i < 0 ? fallback : argv[i + 1]; };
const WIDTH = 1920, HEIGHT = 1200;

if (argv[0] === "compare") process.exit(compare(argv[1], argv[2], Number(arg("tolerance", 1e-9)), argv.includes("--detail")));
if (argv[0] !== "record") { console.error("usage: golden.mjs record --out <dir> | compare <a> <b>"); process.exit(2); }
await record();

async function bundle(root, outDir) {
  const game = path.join(root, "dist", "js");
  const { threeWebGL } = await import(pathToFileURL(path.join(root, "tools", "three-webgl.mjs")).href);
  const resolveFrom = {
    name: "golden-game",
    setup(context) {
      // "@game/<path>": the checkout's dist/js; three from its own node_modules.
      context.onResolve({ filter: /^@game\// }, (args) => ({ path: path.join(game, args.path.slice(6)) }));
      context.onResolve({ filter: /^three(\/|$)/ }, (args) => args.pluginData?.golden ? undefined
        : context.resolve(args.path, { resolveDir: root, kind: args.kind, pluginData: { golden: true } }));
      context.onResolve({ filter: /\?raw$/ }, async (args) => {
        const found = await context.resolve(args.path.slice(0, -4), { resolveDir: args.resolveDir, kind: args.kind });
        return { path: found.path, namespace: "raw-text" };
      });
      context.onLoad({ filter: /.*/, namespace: "raw-text" }, (args) => ({ contents: fs.readFileSync(args.path, "utf8"), loader: "text" }));
    },
  };
  await build({
    entryPoints: [path.join(HERE, "golden-page.js")], outfile: path.join(outDir, "golden.js"), bundle: true, format: "iife",
    loader: { ".glb": "file", ".png": "file", ".jpg": "file", ".mp3": "file", ".wav": "file", ".mp4": "file", ".webp": "file", ".wasm": "binary" },
    assetNames: "bundle/[name]-[hash]", plugins: [resolveFrom, threeWebGL], logLevel: "error", target: "es2022",
    define: { "globalThis.__REEDLINE_DEV_API__": "false", "import.meta.url": JSON.stringify("https://reedline.invalid/") },
    inject: [path.join(game, "engine", "lib", "math", "hypot.js")],
  });
  fs.writeFileSync(path.join(outDir, "index.html"), `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;overflow:hidden}
canvas{display:block;width:${WIDTH}px;height:${HEIGHT}px}</style><canvas id="game" width="${WIDTH}" height="${HEIGHT}"></canvas><script src="golden.js"></script>`);
}

async function record() {
  const root = path.resolve(arg("root", path.join(HERE, "..", "..")));
  const out = path.resolve(arg("out", "golden")), shotsDir = arg("shots", null);
  const only = arg("only", null)?.split(","), shotList = (arg("shot", "") || "").split(",").filter(Boolean)
    .map((item) => { const [scenario, frame, view] = item.split(":"); return { scenario, frame: Number(frame), ...(view && { views: [view] }) }; });
  const page = fs.mkdtempSync(path.join(os.tmpdir(), "reedline-golden-"));
  try {
    await bundle(root, page);
    const { openGame } = await import(pathToFileURL(path.join(root, "tools", "headless", "harness.mjs")).href);
    const game = await openGame({ dist: page, width: WIDTH, height: HEIGHT });
    try {
      await game.navigate(arg("query", ""));
      await game.evaluate("window.__golden.ready.then(() => true)");
      if (shotsDir) await game.evaluate(`window.__golden.shoot(${JSON.stringify(shotList)})`);
      const names = (await game.evaluate("window.__golden.scenarios")).filter((n) => !only || only.includes(n));
      fs.mkdirSync(out, { recursive: true });
      const indexFile = path.join(out, "golden.json");
      const index = fs.existsSync(indexFile) ? JSON.parse(fs.readFileSync(indexFile, "utf8")) : { scenarios: {} };
      index.note = "tools/anim/golden.mjs: Float64 little-endian, frames x channels; labels = [channel, numbers]";
      for (const name of names) {
        const started = Date.now();
        const result = await game.evaluate(`window.__golden.run(${JSON.stringify(name)})`);
        const bytes = Buffer.from(result.data, "base64");
        fs.writeFileSync(path.join(out, name + ".f64.gz"), zlib.gzipSync(bytes, { level: 9 }));
        index.scenarios[name] = { frames: result.frames, labels: result.labels };
        console.log(`${name}: ${result.frames} frames x ${bytes.length / 8 / result.frames} numbers (${Date.now() - started} ms)`);
        if (shotsDir) for (const shot of await game.evaluate("window.__golden.takeShot()")) {
          fs.mkdirSync(shotsDir, { recursive: true });
          fs.writeFileSync(path.join(shotsDir, shot.name + ".png"), Buffer.from(shot.png.split(",")[1], "base64"));
        }
      }
      fs.writeFileSync(indexFile, JSON.stringify(index) + "\n");
      if (game.errors.length) { console.error(game.errors.slice(0, 8).join("\n")); process.exitCode = 1; }
    } finally { await game.close(); }
  } finally { fs.rmSync(page, { recursive: true, force: true }); }
}

function load(dir) {
  const index = JSON.parse(fs.readFileSync(path.join(dir, "golden.json"), "utf8"));
  const read = (name) => {
    const bytes = zlib.gunzipSync(fs.readFileSync(path.join(dir, name + ".f64.gz")));
    return new Float64Array(bytes.buffer, bytes.byteOffset, bytes.length / 8);
  };
  return { index, read };
}

function compare(a, b, tolerance, detail) {
  const A = load(a), B = load(b);
  let failed = false;
  for (const [name, meta] of Object.entries(A.index.scenarios)) {
    const other = B.index.scenarios[name];
    if (!other) { console.log(`${name}: missing in ${b}`); failed = true; continue; }
    if (JSON.stringify(meta.labels) !== JSON.stringify(other.labels) || meta.frames !== other.frames) {
      console.log(`${name}: channels or frames differ`); failed = true; continue;
    }
    const x = A.read(name), y = B.read(name), width = x.length / meta.frames, changed = new Map();
    for (let f = 0; f < meta.frames; f++) {
      let o = f * width;
      for (const [label, n] of meta.labels) {
        // Each number: a gap past the tolerance, or NaN on one side only (NaN on both is the same).
        let worst = 0, nan = false;
        for (let i = 0; i < n; i++) {
          const a = x[o + i], b = y[o + i];
          if (Number.isNaN(a) || Number.isNaN(b)) { nan ||= Number.isNaN(a) !== Number.isNaN(b); continue; }
          worst = Math.max(worst, Math.abs(a - b));
        }
        if (worst > tolerance || nan) {
          const c = changed.get(label) || { worst: 0, frames: [] };
          c.worst = Math.max(c.worst, worst); c.frames.push(f);
          changed.set(label, c);
        }
        o += n;
      }
    }
    if (!changed.size) { console.log(`${name}: same (${meta.frames} frames x ${width} numbers)`); continue; }
    failed = true;
    const rows = [...changed].sort((p, q) => q[1].worst - p[1].worst);
    console.log(`${name}: ${changed.size} of ${meta.labels.length} channels differ`);
    for (const [label, c] of detail ? rows : rows.slice(0, 12))
      console.log(`  ${label.padEnd(26)} max ${c.worst.toExponential(2)}  frames ${c.frames.length}/${meta.frames} (${c.frames.slice(0, 6).join(",")}${c.frames.length > 6 ? ",..." : ""})`);
    if (!detail && rows.length > 12) console.log(`  ... ${rows.length - 12} more (--detail)`);
  }
  return failed ? 1 : 0;
}
