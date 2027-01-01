// Repeat the real deck → field → title loop without a page refresh.
//   node tools/headless/repeat-raids.mjs [seed] [cycles]
import assert from "node:assert/strict";
import { openGame } from "./harness.mjs";
import { FIELD_SEED } from "./tps-controls.mjs";

const seed = Number(process.argv[2] ?? FIELD_SEED), cycles = Number(process.argv[3] ?? 6);
const game = await openGame({ width: 1104, height: 708 });

async function measure(where, i) {
  await game.send("HeapProfiler.collectGarbage");
  await game.send("HeapProfiler.collectGarbage");
  const heap = await game.send("Runtime.getHeapUsage");
  const info = where === "field" ? await game.evaluate(`(() => {
    const o = __reedlineRaid, r = o.render.renderer.info;
    return { geo: r.memory.geometries, tex: r.memory.textures, prog: r.programs.length,
      sceneChildren: o.render.scene.children.length, mapId: o.map.id };
  })()`) : await game.send("Memory.getDOMCounters");
  console.log(JSON.stringify({ i, where, buffers: heap.backingStorageSize, heapMB: +(heap.usedSize / 1048576).toFixed(1), ...info }));
}

try {
  await game.setGraphics();
  await game.openDeck({ seed, flags: "manual-clock&ai-log" });
  await game.send("HeapProfiler.enable");
  const wheels = () => game.evaluate('document.querySelectorAll(".emote-wheel").length');
  const atRest = await wheels();
  await measure("deck", 0);
  for (let i = 1; i <= cycles; i++) {
    await game.deploy();
    await game.evaluate(`(async () => {
      reedline.enemy.parkAll([]);
      const p = reedline.state().player;
      for (let k = 0; k < 2; k++) {
        if (!reedline.throwGrenadeAt(p.x + 6 + k, p.z + 2)) throw new Error("Grenade was not thrown");
        await reedline.step(180);
      }
    })()`);
    await measure("field", i);
    await game.tap("Escape");
    await game.until('!!document.querySelector(".flight-pause [data-suspend]")?.offsetWidth', "pause");
    await game.evaluate('document.querySelector(".flight-pause [data-suspend]").click()');
    await game.evaluate('document.querySelector(".menu-confirm [data-yes]").click()');
    await game.until('!!document.querySelector(".title-screen__coop")?.offsetWidth', "title after departure");
    await game.tap("Enter");
    await game.onDeck();
    assert.equal(await wheels(), atRest, "the previous deployment left its emote wheel on the deck");
    await measure("deck", i);
  }
  assert.deepEqual(game.errors, []);
} finally { await game.close(); }
