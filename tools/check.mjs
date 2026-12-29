// Pre-commit check: everything a change must pass, in one command.
//   node tools/check.mjs              lints, unit tests, build (+ line endings)
//   node tools/check.mjs --headless   also scenarios, UI spacing and map
//                                     fingerprints (real GPU, slower)
//   node tools/check.mjs --affected   headless stages for the files changed
//                                     since origin/main only (BROWSER_STAGES)
//   --jobs N                          browser stages at once (default 1 for a single GPU)
// Lints: free names, unused imports, file length (fail); repeated literals
// (reported). Exit code 1 if any step failed.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "..");
const affected = process.argv.includes("--affected");
const headless = affected || process.argv.includes("--headless");
const jobsAt = process.argv.indexOf("--jobs");
const JOBS = jobsAt > 0 ? Math.max(1, Number(process.argv[jobsAt + 1]) || 1) : 1;
const failed = [];

function report(name, { status, out, seconds }, { note = false } = {}) {
  const ok = status === 0;
  if (!ok && !note) failed.push(name);
  console.log(`${ok ? "pass" : note ? "note" : "FAIL"}  ${name}  (${seconds.toFixed(1)} s)`);
  // Failures show their report; passes show their last line.
  for (const line of ok ? out.slice(-1) : out.slice(-25)) console.log("      " + line);
}
function run(name, args, { report: note = false } = {}) {
  const started = Date.now();
  const result = spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8" });
  report(name, { status: result.status, out: (result.stdout + result.stderr).trim().split("\n"),
    seconds: (Date.now() - started) / 1000 }, { note });
}
function runAsync(name, args) {
  const started = Date.now();
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { cwd: ROOT });
    let text = "";
    child.stdout.on("data", (d) => (text += d));
    child.stderr.on("data", (d) => (text += d));
    child.on("close", (status) => {
      report(name, { status, out: text.trim().split("\n"), seconds: (Date.now() - started) / 1000 });
      resolve();
    });
  });
}

// Browser stages on the development build. Each opens its own Chrome, so they
// run JOBS at a time, longest first. `paths`: changes that need the stage (--affected),
// `except`: matching changes that still don't (only how things look); a changed dist/js
// file no stage claims runs them all.
// Files that only draw effects: no game rule, AI or UI flow reads them.
const LOOKS_ONLY = [/^dist\/js\/view\/fx\//, /^dist\/js\/view\/combat\/tracer-effects\.js$|^dist\/js\/ui\/combat\/combat-feedback-draw\.js$/,
  /^dist\/js\/engine\/(flash-effect|particles)\.js$/];
const BROWSER_STAGES = [
  { name: "TPS deck, movement and chart", args: ["tools/headless/tps-play.mjs"], except: LOOKS_ONLY,
    paths: [/^dist\/js\/(rules|view|ui|engine|content)\//, /^dist\/(css|index\.html)/, /^dist\/js\/main\.js$/, /^tools\/headless\/(tps-play|harness|tps-controls)\.mjs$/] },
  { name: "online co-op", args: ["tools/headless/coop.mjs"],
    paths: [/^server\/signal\//, /^dist\/js\/(engine\/net|view\/net|rules\/simulation)\//,
      /^dist\/js\/.*\/coop-/, /^tools\/headless\/(coop|harness|tps-controls)\.mjs$/] },
  { name: "draw budgets", args: ["tools/headless/draw-batching.mjs", "--guard"],
    paths: [/^dist\/js\/(engine|view|ui|content)\//, /^tools\/headless\/(draw-batching|harness|tps-controls)\.mjs$/] },
  { name: "shader warmup", args: ["tools/headless/shader-warmup.mjs"],
    paths: [/^dist\/js\/(engine|view|ui|rules|content)\//, /^dist\/js\/main\.js$/, /^tools\/headless\/(shader-warmup|harness|tps-controls)\.mjs$/] },
  { name: "scenarios", args: ["tools/headless/scenarios.mjs"], except: LOOKS_ONLY,
    paths: [/^dist\/js\/(rules|view|ui|content|engine)\//, /^maps\//, /^tools\/headless\/(scenarios|scenario-list|harness|tps-controls)\.mjs$/] },
  { name: "map fingerprints", args: ["tools/headless/map-fingerprint.mjs"],
    paths: [/^dist\/js\/(view\/world|content\/maps|rules\/world)\//, /^maps\//, /^tools\/headless\/(map-fingerprint|harness|tps-controls)\.mjs$/, /^tools\/headless\/map-fingerprints\.json$/] },
  { name: "roof parity", args: ["tools/headless/roof-parity.mjs"],
    paths: [/^dist\/js\/(view\/world|content\/maps|view\/game\/(roof-data|world-query)|rules\/game\/(sight|world-query)|engine\/lib\/geometry\/triangle-ray)/, /^maps\//, /^tools\/headless\/(roof-parity|harness|tps-controls)\.mjs$/] },
  { name: "world data parity", args: ["tools/headless/world-data-parity.mjs"],
    paths: [/^dist\/js\/(view\/world|content\/maps|engine\/world|rules\/simulation\/world-|rules\/game\/(world-query|sight)|view\/game\/world-query|engine\/(game\/navigation|collision))/, /^maps\//, /^tools\/headless\/(world-data-parity|harness|tps-controls)\.mjs$/] },
  { name: "UI spacing", args: ["tools/headless/ui-spacing.mjs"],
    paths: [/^dist\/css\//, /^dist\/js\/(ui|view\/game|view\/inventory)\/.*(ui|hud|menu|html)/, /^dist\/index\.html$/, /^tools\/headless\/(ui-spacing|harness|tps-controls)\.mjs$/] },
];
const PRODUCTION_PATHS = [/^build\.mjs$/, /^vercel\.json$/, /^dist\/js\/(view\/core\/production-boundary\.js$|tools\/dev\/)/, /^dist\/index\.html$/, /^tools\/headless\/production-security\.mjs$/];

function changedFiles() {
  const git = (...args) => spawnSync("git", args, { cwd: ROOT, encoding: "utf8" }).stdout.split("\n").filter(Boolean);
  return [...new Set([...git("diff", "--name-only", "origin/main...HEAD"), ...git("diff", "--name-only", "HEAD"),
    ...git("ls-files", "--others", "--exclude-standard")])]
    // Build outputs follow their sources.
    .filter((f) => !/^dist\/(game\.js|REEDLINE\.html|THIRD_PARTY_LICENSES\.txt|style\.css)$/.test(f));
}
function selectStages(files) {
  const claimed = (file) => BROWSER_STAGES.some((s) => s.paths.some((p) => p.test(file)));
  if (files.some((f) => f.startsWith("dist/js/") && !claimed(f))) return { stages: BROWSER_STAGES, production: true };
  return {
    stages: BROWSER_STAGES.filter((s) => files.some((f) => s.paths.some((p) => p.test(f)) &&
      !(s.except || []).some((p) => p.test(f)))),
    production: files.some((f) => PRODUCTION_PATHS.some((p) => p.test(f))),
  };
}
async function pool(stages) {
  const queue = [...stages];
  await Promise.all(Array.from({ length: Math.min(JOBS, queue.length) }, async () => {
    while (queue.length) { const s = queue.shift(); await runAsync(s.name, s.args); }
  }));
}

run("free names", ["tools/lint/free-names.mjs"]);
run("unused imports", ["tools/lint/unused-imports.mjs"]);
run("file length", ["tools/lint/file-length.mjs"]);
run("side paths", ["tools/lint/side-paths.mjs"]);
run("repeated literals", ["tools/lint/repeated-literals.mjs"], { report: true });
for (const test of fs.readdirSync(path.join(ROOT, "tools/tests")).filter((f) => f.endsWith(".test.mjs") && f !== "security-config.test.mjs").sort())
  run(`test ${test}`, ["--import", "./tools/tests/register-assets.mjs", path.join("tools/tests", test)]);
run("build", ["build.mjs"]);
run("test security-config", ["tools/tests/security-config.test.mjs"]);
function normalizeBuildOutputs() {
  // The build writes a few CRLF lines; committed files keep LF (docs/agents/rules.md).
  for (const file of ["dist/THIRD_PARTY_LICENSES.txt"]) {
    const at = path.join(ROOT, file), text = fs.readFileSync(at, "utf8");
    if (text.includes("\r\n")) fs.writeFileSync(at, text.replace(/\r\n/g, "\n"));
  }
}
normalizeBuildOutputs();
if (headless) {
  const { stages, production } = affected ? selectStages(changedFiles()) : { stages: BROWSER_STAGES, production: true };
  if (affected) {
    const skipped = BROWSER_STAGES.filter((s) => !stages.includes(s)).map((s) => s.name);
    if (!production) skipped.unshift("production browser boundary");
    console.log(`affected: ${skipped.length ? "skipping " + skipped.join(", ") : "all stages"}`);
  }
  if (production) run("production browser boundary", ["tools/headless/production-security.mjs"]);
  if (stages.length) {
    run("development build", ["build.mjs", "--dev-api"]);
    await pool(stages);
    run("restore production build", ["build.mjs"]);
    normalizeBuildOutputs();
  }
}
console.log(failed.length ? `\nFAILED: ${failed.join(", ")}` : "\nall checks passed");
process.exitCode = failed.length ? 1 : 0;
