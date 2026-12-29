// Check the live TPS surfaces in a single sortie, including paused controls.
//   node tools/headless/ui-spacing.mjs [--shots dir]
import { parseArgs } from "node:util";
import path from "node:path";
import { openGame } from "./harness.mjs";

const { values } = parseArgs({ options: { dist: { type: "string" }, shots: { type: "string" } } });
const game = await openGame({ dist: values.dist, width: 1400, height: 860 });
const { evaluate, until, tap } = game;
// The flight panel puts the plan against a full-bleed edge and insets
// each column. Its options replace both columns and use their own gutter.
function spacing() {
  const report = reedline.uiSpacing();
  const card = document.querySelector(".flight-pause:not([hidden]) .pause-card");
  if (!card) return report;
  const intended = card.querySelector(".menu-options").hidden ? [0, 0, 0, 0] : [18, 24, 22, 24];
  const issues = report.filter(row => row.rule !== "panel padding" || row.at !== ".pause-card.ui-panel.ui-roomy");
  const style = getComputedStyle(card), box = card.getBoundingClientRect();
  ["Top", "Right", "Bottom", "Left"].forEach((side, i) => {
    const actual = parseFloat(style["padding" + side]);
    if (actual !== intended[i]) issues.push({ rule: "flight panel padding", side, expected: intended[i], actual });
  });
  if (box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight)
    issues.push({ rule: "flight panel must fit the viewport" });
  for (const control of card.querySelectorAll(".menu-main button, .option-tabs button")) {
    const rect = control.getBoundingClientRect();
    if (rect.width && (rect.left < box.left || rect.right > box.right || rect.top < box.top || rect.bottom > box.bottom))
      issues.push({ rule: "menu button outside panel", label: control.textContent });
  }
  return issues;
}

async function check(name, selector) {
  await until(`!!document.querySelector(${JSON.stringify(selector)})?.getClientRects().length`, name);
  await evaluate("document.fonts.ready.then(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))))");
  const issues = await evaluate(`(${spacing})()`);
  if (values.shots) await game.screenshot(path.join(values.shots, "ui-" + name + ".png"));
  if (game.errors.length || issues.length) {
    console.error("FAIL " + name, JSON.stringify({ issues, errors: game.errors }));
    process.exitCode = 1;
  } else console.log("pass " + name);
}
try {
  await game.setGraphics();
  await game.openDeck({ flags: "mainthread" });
  await check("deck", ".deck-floor");
  await game.visit("briefing");
  await check("briefing", ".rr-briefing");
  await tap("Escape");
  await game.onDeck();
  await game.visit("gear");
  await check("armory", ".rr-card.mine [data-slot=primary]");
  await game.visit("launch");
  await check("launch", ".rr-card.mine .rr-ready");
  await game.deploy();
  await check("field", ".loadout-hud");
  await tap("Tab");
  await check("map", ".round-map:not([hidden])");
  await tap("Tab");
  await until("!__reedlineRaid.mission.mapOpen", "close map");
  await tap("Escape");
  const menu = ".pause-menu:not([hidden]) ";
  await check("pause", menu + "[data-options]");
  await evaluate(`document.querySelector("${menu}[data-options]").click()`);
  for (const tab of ["graphics", "controls"]) {
    await evaluate(`document.querySelector("${menu}[data-tab=${tab}]").click()`);
    await check(tab, menu + "[data-tab=" + tab + "].active");
  }
} finally { await game.close(); }
