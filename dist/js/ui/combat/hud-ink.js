// Shared look for the aim overlay (crosshair, ammo arcs, hit/kill X, damage
// numbers): a dark outline under a light core instead of blurred shadows,
// so marks stay sharp on both bright floors and dark rooms.
export const INK = Object.freeze({
  core: "#fffdf2",
  outline: "rgba(9, 12, 17, 0.82)",
  dim: "rgba(255, 253, 242, 0.42)",
  track: "rgba(9, 12, 17, 0.55)",
  warn: "#ffc85a",
  over: "#ff6a55",
  // A dry-fired ammo gauge's track: the red, see-through like INK.track.
  overTrack: "rgba(255, 106, 85, 0.5)",
  weakPoint: "#ff9a3c",
  sight: "#7dff6a",
  kill: "#ff3b30",
  // Fonts shipped with the game: text in ONE Mobile POP, number-only readouts
  // (damage, distance, rounds) in ONE Mobile POP (one weight, 400).
  font: "'ONE Mobile POP', 'Pretendard', 'Malgun Gothic', sans-serif",
  numberFont: "'ONE Mobile POP', 'Jua', 'Pretendard', sans-serif",
});

// Duckov lays out its aim HUD on a 1080-line canvas; sizes taken from it
// scale by innerHeight / DUCKOV_CANVAS_HEIGHT.
export const DUCKOV_CANVAS_HEIGHT = 1080;

// Stroke the current path twice: outline, then core.
export function inkStroke(ctx, width, color = INK.core, outline = INK.outline) {
  ctx.lineWidth = width + 2.6;
  ctx.strokeStyle = outline;
  ctx.stroke();
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke();
}

export function inkText(ctx, text, x, y, color = INK.core, outlineWidth = 3.2) {
  ctx.lineJoin = "round";
  ctx.lineWidth = outlineWidth;
  ctx.strokeStyle = INK.outline;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

export const WHEEL_SVG = `<svg viewBox="-1 -1 18 24" width="18" height="24" aria-hidden="true"><rect width="16" height="22" rx="7" fill="${INK.core}" stroke="${INK.outline}" stroke-width="1.5"/><rect x="6" y="6" width="4" height="7" rx="2" fill="none" stroke="${INK.outline}" stroke-width="1.5"/><g fill="none" stroke-linecap="round" stroke-linejoin="round"><g class="wheel-up"><path d="M5 4 8 1 11 4" stroke="#fff" stroke-width="3.5"/><path d="M5 4 8 1 11 4" stroke="${INK.outline}" stroke-width="1.5"/></g><g class="wheel-down"><path d="M5 17 8 20 11 17" stroke="#fff" stroke-width="3.5"/><path d="M5 17 8 20 11 17" stroke="${INK.outline}" stroke-width="1.5"/></g></g></svg>`;

// One counter for every painted-text cache (engine/ui/fonts-version.js).
export { fontsVersion } from "../../engine/ui/fonts-version.js";
