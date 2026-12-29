import { DUCKOV_CANVAS_HEIGHT } from "../combat/hud-ink.js";

// Screen UI scale: HUD, menus and the combat overlay grow with the window's
// height like Duckov's canvas (1080 px tall), so on a large screen they keep
// their share of it as the 3D view does (the camera shows the same ground at
// any size). Never below 1: smaller windows keep their media-query sizes.
// Outside a browser window (node tests) it is 1.
export const uiScale = () => Math.max(1, (globalThis.innerHeight ?? 0) / DUCKOV_CANVAS_HEIGHT);

// Keeps --ui-scale (the CSS zoom of the HUD and menus) current.
export function trackUiScale(root = document.documentElement) {
  const apply = () => root.style.setProperty("--ui-scale", String(uiScale()));
  apply();
  addEventListener("resize", apply);
}
