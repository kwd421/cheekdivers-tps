// Production-browser boundary check: hostile development query parameters are
// removed, debug globals stay absent, and the ordinary game still renders.
import assert from "node:assert/strict";
import { openGame } from "./harness.mjs";

const game = await openGame({ dist: "deploy" });
try {
  await game.navigate("?dev&ai-log&perf-route&raid=shoulder-random");
  for (let i = 0; i < 80; i++) {
    if (await game.evaluate("!!document.querySelector('.title-screen__coop')?.offsetWidth")) break;
    await game.sleep(250);
  }
  const state = await game.evaluate(`({
    search: location.search,
    reedline: typeof window.reedline,
    raid: typeof window.__reedlineRaid,
    bunker: typeof window.__reedlineBunker,
    canvas: [document.querySelector("#game")?.width, document.querySelector("#game")?.height],
    titleReady: !!document.querySelector(".title-screen__coop")?.offsetWidth,
    error: document.querySelector("#error")?.textContent || null,
  })`);
  console.log(JSON.stringify({ state, errors: game.errors }));
  assert.equal(state.search, "", "development query parameters must be removed");
  assert.equal(state.reedline, "undefined");
  assert.equal(state.raid, "undefined");
  assert.equal(state.bunker, "undefined");
  assert.ok(state.titleReady, "the title must offer the TPS deck");
  assert.ok(state.canvas[0] > 0 && state.canvas[1] > 0, "game canvas must render");
  assert.equal(state.error, null);
  await game.tap("Enter");
  await game.onDeck();
  assert.equal(await game.evaluate("typeof window.reedline"), "undefined");
  assert.deepEqual(game.errors, []);
  console.log("production browser boundary ok");
} finally {
  await game.close();
}
