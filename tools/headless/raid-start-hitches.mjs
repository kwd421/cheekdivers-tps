// Slow frames once the loading screen lifts: the game's hitch records
// (engine/profiler/hitch-recorder.js) in a real Chrome window, a fresh
// profile each run (no shader cache, as a first-time player). Needs a dev
// build (node build.mjs --dev-api). Report tool, not in check.mjs.
//   node tools/headless/raid-start-hitches.mjs [--seeds 3,79] [--runs 3] [--seconds 8]
//     [--profile folder]   (one kept profile: the second run on is a warm cache)
import { fieldSeeds } from "./tps-controls.mjs";
import { openGame } from "./harness.mjs";
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
const maps = fieldSeeds(), runs = Number(arg("runs", 3)), seconds = Number(arg("seconds", 8));
const flags = ["--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--disable-background-timer-throttling"];
let slowRuns = 0;
for (const map of maps) for (let run = 1; run <= runs; run++) {
  const game = await openGame({ width: 1600, height: 900, headless: false, args: flags, profileDir: arg("profile", null) });
  try {
    // The last loading step's length: "첫 화면 그리는 중…" until the screen lifts.
    await game.send("Page.addScriptToEvaluateOnNewDocument", { source: `new MutationObserver(() => {
      const s = document.querySelector(".raid-preparation__status"), o = document.querySelector(".raid-preparation");
      if (s?.textContent.startsWith("첫 화면") && !window.__drawStart) window.__drawStart = performance.now();
      if (window.__drawStart && !window.__lifted && o?.style.pointerEvents === "none") window.__lifted = performance.now();
    }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });` });
    await game.openDeck({ seed: map, flags: "mainthread" });
    await game.deploy({ waitForLanding: false });
    await game.evaluate(`new Promise(r => setTimeout(r, ${seconds * 1000}))`);
    const report = JSON.parse(await game.evaluate("JSON.stringify(window.__reedlineHitches.report())"));
    const slow = [];
    // Frame 0 holds the loading; frame 1 is the first live one (a frame's
    // wall runs to the next frame's start, engine/profiler/frame-profiler.js).
    for (const h of report.hitches) for (const f of h.frames) if (h.hitchFrames.includes(f.i) && f.i >= 1)
      slow.push({ i: f.i, at: Math.round(f.rafAtMs), wall: f.wall, cpu: f.cpu, between: f.between,
        top: Object.entries(f.sections).slice(0, 3).map(([k, v]) => `${k} ${v}`).join(" | "), firsts: (f.firsts ?? []).slice(0, 6).join(",") });
    if (slow.length) slowRuns++;
    const lastStep = await game.evaluate("Math.round((window.__lifted ?? NaN) - window.__drawStart)");
    console.log(JSON.stringify({ map, run, frames: report.liveFrames, median: report.medianWall, slow: slow.length, lastStepMs: lastStep }));
    for (const s of slow) console.log("  " + JSON.stringify(s));
  } finally { await game.close(); }
}
console.log(`${slowRuns} of ${maps.length * runs} runs had a slow frame`);
