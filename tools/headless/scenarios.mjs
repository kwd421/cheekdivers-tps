// Gameplay scenario tests through the dev API (window.reedline), headless on
// the real GPU, with the manual clock so frame counts are exact.
//   node tools/headless/scenarios.mjs [--only name] [--shots dir]
// Each scenario gets a freshly loaded map. A scenario is a function that runs
// in the page and returns { pass, ...details }. The table is in
// scenario-list.mjs so the step() equivalence tool runs the same ones.
import path from "node:path";
import { openGame } from "./harness.mjs";
import { scenarios, scenarioExpression } from "./scenario-list.mjs";

const arg = (name, fallback) => {
  const i = process.argv.indexOf("--" + name);
  return i > 0 ? process.argv[i + 1] : fallback;
};

const only = arg("only", null);
const shots = arg("shots", null);
if (only && !Object.hasOwn(scenarios, only)) throw new Error("Unknown scenario: " + only);
const game = await openGame({ dist: arg("dist", undefined), width: 1280, height: 760 });
let failed = 0;
try {
  await game.setGraphics();
  for (const [name, fn] of Object.entries(scenarios)) {
    if (only && name !== only) continue;
    let result;
    try {
      await game.openDeck({ flags: "manual-clock" });
      await game.deploy();
      result = await game.evaluate(scenarioExpression(fn));
    } catch (error) {
      result = { pass: false, error: String(error).slice(0, 300) };
    }
    if (shots) await game.screenshot(path.join(shots, name + ".png"));
    if (game.errors.length) result = { ...result, pass: false, errors: [...game.errors] };
    if (!result.pass) failed++;
    console.log(`${result.pass ? "pass" : "FAIL"} ${name}`, JSON.stringify(result));
  }
} finally { await game.close(); }
console.log(failed ? `${failed} failed` : "all scenarios passed");
process.exit(failed ? 1 : 0);
