import { UI_MEDIA } from "../../content/media.js";

// Trickcal-style frames for the UI kit's slots, key chips and panels (GPT drawings,
// user 2026-11-07), 9-sliced by CSS border-image (css/ui-kit.css). The
// bundle carries them as data URLs, so the stylesheet reads them from these
// custom properties instead of from files the deploy does not ship.
export function applyUiArt(root = document.documentElement) {
  for (const [name, url] of Object.entries(UI_MEDIA)) root.style.setProperty(`--ui-${name}`, `url("${url}")`);
}
