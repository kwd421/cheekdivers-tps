// Select before items/enemies/quests/recipes build their pack-dependent tables.
import "./view/core/pack-choice.js";
import { FrameRateOverlay } from "./ui/core/frame-rate-overlay.js";
import { ProfilerPanel } from "./engine/profiler/profiler-panel.js";
import { stripDevelopmentQuery } from "./view/core/production-boundary.js";
import { createLateShaderGuard } from "./tools/core/late-shader-guard.js";
import { RenderSystem } from "./view/core/renderer.js";
import { browserStorage } from "./engine/platform/browser-storage.js";
import { initializeSettings } from "./rules/settings/settings.js";
import { raidLaunchToolMethods } from "./tools/game/raid-launch.js";
import { installDevApi } from "./tools/dev/dev-api.js";
import { trackUiScale } from "./ui/game/ui-scale.js";
import { applyUiArt } from "./ui/game/ui-art.js";
import { ScreenFlow } from "./view/game/screen-flow.js";
import { MAP_FACTORIES } from "./view/world/map-factories.js";
import { wireAppEvents } from "./view/game/app-events.js";


// Entry point: builds the shared pieces and wires them. The screens and the
// moves between them are game/screen-flow.js; the frame loop is its own.
const startupQuery = new URLSearchParams(location.search);
initializeSettings(browserStorage, { tryDirectLook: startupQuery.get("look") === "direct" });
trackUiScale();
applyUiArt();

if (!globalThis.__REEDLINE_DEV_API__) stripDevelopmentQuery(startupQuery);
const frameDiagnostics = globalThis.__REEDLINE_DEV_API__ && startupQuery.has("ai-log");
const canvas = document.querySelector("#game");
// No browser context menu over the game or its UI (right click aims and
// moves items); text fields keep theirs for copy and paste.
document.addEventListener("contextmenu", (e) => {
  if (!e.target.closest?.("input, textarea, [contenteditable]")) e.preventDefault();
});
const ui = document.querySelector("#interface");
try {
  const render = new RenderSystem(canvas);
  new ProfilerPanel(render);
  const flow = new ScreenFlow({
    canvas, ui, render, startupQuery, mapFactories: MAP_FACTORIES, frameDiagnostics,
    shaderGuard: globalThis.__REEDLINE_DEV_API__ && createLateShaderGuard(render),
    frameRateOverlay: new FrameRateOverlay(canvas),
  });
  if (globalThis.__REEDLINE_DEV_API__) Object.assign(flow, raidLaunchToolMethods);
  const dev = globalThis.__REEDLINE_DEV_API__ && (startupQuery.has("dev") || frameDiagnostics);
  if (dev) installDevApi({
    getTraversal: () => flow.traversal, getSession: () => flow.traversal?.session,
    beginRaid: () => flow.openGame(), simulate: dt => !flow.preparingRaid && flow.frames.simulate(dt),
  });
  wireAppEvents(flow);
  if (dev) flow.openGame();
  else flow.openTitle();
  flow.frames.start();
} catch (error) {
  const box = document.querySelector("#error");
  box.hidden = false;
  box.textContent = "3D 화면을 시작하지 못했습니다. WebGL 2를 지원하는 브라우저가 필요합니다.\n\n" + error.message;
  console.error(error);
}
