// step() execution-path equivalence (card E1a): does a manual-clock run reach
// the same observable state when every step draws a full frame (B: the code
// before 9c44247) as when the frames run back to back and draw once (A: now)?
// The unit of comparison is the step() call boundary, not the first simulated
// frame. Only dev-API observations are compared: state(), the event log and
// the Math.random call count.
//   node tools/headless/step-equivalence.mjs [--only name] [--out abs.json]
// Runs A1, A2 and B1 (each path twice where needed, to tell run-to-run noise
// from a path difference), plus B2 whenever any comparison differs (including
// the initial snapshot), so a one-off B difference can be separated from noise.
// Exit 0 only when every scenario is `same` and every run passed.
// --out writes verdicts, first differences, per-run results/initial/final and
// per-call counters (a state snapshot per call is not stored: size).
import fs from "node:fs";
import path from "node:path";
import { openGame } from "./harness.mjs";
import { scenarios, scenarioMap, scenarioExpression } from "./scenario-list.mjs";

const arg = (name, fallback) => {
  const i = process.argv.indexOf("--" + name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const only = arg("only", null);
const out = arg("out", null);
if (only && !Object.hasOwn(scenarios, only)) {
  console.error(`no scenario "${only}"`);
  process.exit(2);
}

const RUN_TIMEOUT_MS = 10 * 60 * 1000;

// Registered once per browser, after the harness seed script, so the seeded
// Math.random is the one counted and re-navigations do not nest wrappers.
const RNG_COUNTER = `(() => {
  window.__rngCalls = 0;
  const random = Math.random;
  Math.random = () => { window.__rngCalls += 1; return random(); };
})();`;

// One page execution: ready() -> initial snapshot -> instrumentation -> the
// scenario, with no CDP round trip in between. The step wrapper records once
// per external call, never per simulated frame (state() walks every enemy and
// the item table, so it is expensive).
const pageRun = (name, drawEach) => `(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 600 && !window.reedline; i++) await wait(100);
  const r = window.reedline;
  if (!r) throw new Error("window.reedline was not installed");
  await r.ready();
  const rng = () => window.__rngCalls || 0;
  const run = { events: [], trace: [], result: null, error: null };
  // (a) the call count and the state at this point
  run.rngAtStart = rng();
  run.initial = r.state();
  // (b) recording-only event tap: the log itself is not read or changed
  r.__observe = (entry) => run.events.push(entry);
  // (c) one trace entry per external step() call
  const step = r.step.bind(r);
  let cumulativeFrames = 0;
  r.step = async (frames = 1, dt = 1 / 60) => {
    cumulativeFrames += frames;
    await step(frames, dt);
    run.trace.push({ callIndex: run.trace.length + 1, frames, dt, cumulativeFrames,
      rng: rng(), eventSeq: run.events.length, state: r.state() });
  };
  r.clock.drawEach(${drawEach});
  try {
    run.result = await (${scenarioExpression(scenarios[name])});
  } catch (error) {
    run.error = String((error && error.stack) || error).slice(0, 600);
  }
  // The last step may leave changes behind; compare them too.
  run.final = r.state();
  run.rngFinal = rng();
  return run;
})()`;

function firstDiff(a, b, at = "") {
  if (a === b) return null;
  const listA = Array.isArray(a), listB = Array.isArray(b);
  if (listA || listB) {
    if (!listA || !listB) return { path: at || "value", a, b };
    if (a.length !== b.length) return { path: `${at}.length`, a: a.length, b: b.length };
    for (let i = 0; i < a.length; i++) {
      const d = firstDiff(a[i], b[i], `${at}[${i}]`);
      if (d) return d;
    }
    return null;
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const d = firstDiff(a[key], b[key], at ? `${at}.${key}` : key);
      if (d) return d;
    }
    return null;
  }
  return { path: at || "value", a, b };
}

const stripSeq = ({ seq, ...rest }) => rest;

// Each run owns its event boundaries; seq is observer metadata only.
function eventRange(run, start, end) {
  return run.events.slice(start, end).map(stripSeq);
}

// Everything the card compares, in order, at the step() call boundary.
function compare(a, b) {
  let d = firstDiff(a.initial, b.initial, "initial");
  if (d) return { ...d, callIndex: null, cumulativeFrames: null };
  if (a.rngAtStart !== b.rngAtStart)
    return { callIndex: null, cumulativeFrames: null, path: "rngAtStart", a: a.rngAtStart, b: b.rngAtStart };
  // Compare the common call range first; a length difference is only the
  // first difference if every shared call agrees.
  const common = Math.min(a.trace.length, b.trace.length);
  let eventA = 0, eventB = 0;
  for (let i = 0; i < common; i++) {
    const x = a.trace[i], y = b.trace[i];
    for (const field of ["frames", "dt", "rng"]) {
      if (x[field] !== y[field])
        return { callIndex: x.callIndex, cumulativeFrames: x.cumulativeFrames, path: field, a: x[field], b: y[field] };
    }
    d = firstDiff(x.state, y.state, "");
    if (d) return { callIndex: x.callIndex, cumulativeFrames: x.cumulativeFrames, ...d };
    d = firstDiff(eventRange(a, eventA, x.eventSeq), eventRange(b, eventB, y.eventSeq), "events");
    if (d) return { callIndex: x.callIndex, cumulativeFrames: x.cumulativeFrames, ...d };
    eventA = x.eventSeq;
    eventB = y.eventSeq;
  }
  if (a.trace.length !== b.trace.length) {
    const longer = a.trace.length > b.trace.length ? a : b;
    const extra = longer.trace[common];
    return { callIndex: extra?.callIndex ?? null, cumulativeFrames: extra?.cumulativeFrames ?? null,
      path: "trace.length", a: a.trace.length, b: b.trace.length };
  }
  d = firstDiff(eventRange(a, eventA), eventRange(b, eventB), "events");
  if (d) {
    const last = a.trace.at(-1);
    return { ...d, phase: last ? "after-last-call" : "0-call",
      callIndex: last?.callIndex ?? 0, cumulativeFrames: last?.cumulativeFrames ?? 0 };
  }
  d = firstDiff(a.result, b.result, "result");
  if (d) return { ...d, callIndex: null, cumulativeFrames: null };
  d = firstDiff(a.final, b.final, "final");
  if (d) return { ...d, callIndex: null, cumulativeFrames: null };
  if (a.rngFinal !== b.rngFinal)
    return { callIndex: null, cumulativeFrames: null, path: "rngFinal", a: a.rngFinal, b: b.rngFinal };
  return null;
}

const usable = (run) => Boolean(run) && !run.error && !run.errors.length && Array.isArray(run.trace);

// First matching row of the card's table: error, initial-mismatch, noise,
// noise-b, path-mismatch, same. `scenario-failed` is reported next to it, not instead.
function judge(runs) {
  const modes = Object.keys(runs);
  const broken = modes.filter((mode) => !usable(runs[mode]));
  if (broken.length) {
    return { verdict: "error", detail: broken.map((mode) =>
      `${mode}: ${runs[mode].error || runs[mode].errors.join(" | ")}`) };
  }
  for (const mode of modes.slice(1)) {
    if (runs.A1.rngAtStart !== runs[mode].rngAtStart)
      return { verdict: "initial-mismatch", against: mode,
        first: { path: "rngAtStart", a: runs.A1.rngAtStart, b: runs[mode].rngAtStart, callIndex: null, cumulativeFrames: null } };
    const d = firstDiff(runs.A1.initial, runs[mode].initial, "initial");
    if (d) return { verdict: "initial-mismatch", against: mode, first: { ...d, callIndex: null, cumulativeFrames: null } };
  }
  const noise = compare(runs.A1, runs.A2);
  if (noise) return { verdict: "noise", against: "A2", first: noise };
  const pathDiff = compare(runs.A1, runs.B1);
  const b1b2 = runs.B2 ? compare(runs.B1, runs.B2) : null;
  if (b1b2) return { verdict: "noise-b", against: "B2", first: b1b2 };
  if (pathDiff) return { verdict: "path-mismatch", against: "B1", first: pathDiff, b1b2 };
  return { verdict: "same" };
}

async function runOnce(game, name, mode) {
  const started = Date.now();
  const record = { mode, map: scenarioMap(name) };
  let timer;
  // The limit covers navigation through evaluation: a CDP call that never
  // answers must not block the run (or the outer finally) forever.
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`run timed out after ${Math.round(RUN_TIMEOUT_MS / 1000)} s`)), RUN_TIMEOUT_MS);
  });
  try {
    const work = (async () => {
      await game.openDeck({ flags: "manual-clock" });
      await game.deploy();
      return game.evaluate(pageRun(name, mode.startsWith("B")));
    })();
    Object.assign(record, await Promise.race([work, limit]));
  } catch (error) {
    record.error = String((error && error.message) || error).slice(0, 600);
  } finally {
    clearTimeout(timer);
  }
  record.errors = [...game.errors];
  record.elapsedMs = Date.now() - started;
  const steps = record.trace ? `${record.trace.length} steps` : "no trace";
  console.log(`  ${mode} ${record.error || record.errors.length ? "error" : "ok"}  ${steps}  ${(record.elapsedMs / 1000).toFixed(1)} s`);
  return record;
}

const short = (value) => {
  const text = JSON.stringify(value);
  if (text === undefined) return "undefined";
  return text.length > 90 ? `${text.slice(0, 87)}...` : text;
};
const describe = (diff) => {
  if (!diff) return "";
  const at = diff.callIndex === null ? "" : `call ${diff.callIndex} (cum ${diff.cumulativeFrames}) `;
  return `${diff.phase ? diff.phase + " " : ""}${at}${diff.path} ${short(diff.a)} → ${short(diff.b)}`;
};

const results = {};
let game = null;
const startedAt = Date.now();
try {
  game = await openGame({ dist: arg("dist", undefined) });
  await game.send("Page.addScriptToEvaluateOnNewDocument", { source: RNG_COUNTER });
  for (const name of Object.keys(scenarios)) {
    if (only && name !== only) continue;
    console.log(`scenario ${name} (${scenarioMap(name)})`);
    const runs = {};
    for (const mode of ["A1", "A2", "B1"]) runs[mode] = await runOnce(game, name, mode);
    let needB2 = false;
    if (usable(runs.A1) && usable(runs.A2) && usable(runs.B1))
      needB2 = Boolean(compare(runs.A1, runs.A2) || compare(runs.A1, runs.B1));
    if (needB2) runs.B2 = await runOnce(game, name, "B2");
    const judgement = judge(runs);
    const passed = Object.keys(runs).every((mode) => runs[mode].result?.pass === true);
    const steps = runs.A1?.trace?.length ?? 0;
    // The file keeps the per-call frames/dt/rng/eventSeq and the first
    // difference, not a full state snapshot per call (that is tens of MB);
    // re-run the tool to reproduce the comparison itself.
    const filed = Object.fromEntries(Object.entries(runs).map(([mode, run]) => [mode,
      { ...run, trace: run.trace?.map(({ state, ...rest }) => rest) }]));
    results[name] = { ...judgement, passed, steps, runs: filed };
    console.log(`${judgement.verdict}  ${name}  ${steps ? `${steps} steps` : "no steps"}${passed ? "" : "  scenario-failed"}`);
    if (judgement.detail) for (const line of judgement.detail) console.log(`  ${line}`);
    if (judgement.first) console.log(`  first ${judgement.against ? judgement.against + " " : ""}${describe(judgement.first)}`);
    if (judgement.b1b2) console.log(`  B1 vs B2 ${describe(judgement.b1b2)}`);
  }
} finally {
  if (game) await game.close();
}

const failed = Object.entries(results).filter(([, r]) => r.verdict !== "same" || !r.passed);
const summary = { scenarios: Object.keys(results).length, same: Object.keys(results).length - failed.length, failed: failed.length };
console.log(failed.length ? `${failed.length} scenario(s) not equivalent: ${failed.map(([n]) => n).join(", ")}` : "all scenarios equivalent and passing");
console.log(`total ${((Date.now() - startedAt) / 1000).toFixed(1)} s`);
if (out) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ card: "E1a", summary, results }));
  console.log(`results: ${out}`);
}
process.exitCode = failed.length ? 1 : 0;
