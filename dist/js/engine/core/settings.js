const listeners = new Set();

// Read before ticking optional character spring bones.
export const physicsJiggle = { enabled: true };

export function onSettingsChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function emitSettingsChange(settings) {
  for (const fn of listeners) fn(settings);
}
// The physical key of a keyboard event, whatever the input language: with the
// Korean IME on, a browser may report the jamo it typed ("ㅈ") and no code;
// the 2-set (dubeolsik) layout puts each jamo on one key.
const JAMO_KEYS = Object.fromEntries([..."ㅂㅈㄷㄱㅅㅛㅕㅑㅐㅔㅁㄴㅇㄹㅎㅗㅓㅏㅣㅋㅌㅊㅍㅠㅜㅡ"]
  .map((jamo, i) => [jamo, "Key" + "QWERTYUIOPASDFGHJKLZXCVBNM"[i]])
  .concat([["ㅃ", "KeyQ"], ["ㅉ", "KeyW"], ["ㄸ", "KeyE"], ["ㄲ", "KeyR"], ["ㅆ", "KeyT"], ["ㅒ", "KeyO"], ["ㅖ", "KeyP"]]));
export const physicalCode = (e) => (e.code && e.code !== "Unidentified" ? e.code : JAMO_KEYS[e.key] || e.code);
const NAMED = { Space: "Space", Tab: "Tab", ShiftLeft: "Shift", ShiftRight: "R Shift", ControlLeft: "Ctrl",
  AltLeft: "Alt", Backquote: "`", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]",
  Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/", Backslash: "\\", CapsLock: "Caps",
  ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Enter: "Enter", Backspace: "Back" };
export function keyLabel(code) {
  if (NAMED[code]) return NAMED[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad/.test(code)) return "Num " + code.slice(6);
  return code;
}
export function saveSettings(storage, key, settings) {
  try {
    storage.setItem(key, JSON.stringify(settings));
  } catch {}
}

// The display in device pixels, and its CSS-to-device ratio. Scaled CSS
// sizes are whole pixels (2880 at 175% reads 1646 = 2880.5), so a size within
// 2 px of a standard resolution is that resolution.
export function screenResolution(STANDARD_RESOLUTIONS) {
  const width = Math.round(screen.width * devicePixelRatio), height = Math.round(screen.height * devicePixelRatio);
  const [w, h] = STANDARD_RESOLUTIONS.find(([w, h]) => Math.abs(w - width) <= 2 && Math.abs(h - height) <= 2) ?? [width, height];
  return { width: w, height: h, ratio: devicePixelRatio };
}

export function resolutionsFor({ width, height }, STANDARD_RESOLUTIONS) {
  const aspect = width / height;
  return [...STANDARD_RESOLUTIONS.filter(([w, h]) => h < height && Math.abs(w / h - aspect) < 0.02), [width, height]];
}

// The 3D resolution height a choice (a tier or a saved height) draws at on
// this display; a saved height the display lacks falls to the next one below.
export function resolutionHeight(choice, display, STANDARD_RESOLUTIONS, TIER_DENSITY) {
  const list = resolutionsFor(display, STANDARD_RESOLUTIONS), below = (max) => ([...list].reverse().find(([, h]) => h <= max) ?? list[0])[1];
  if (choice === "native") return display.height;
  if (choice in TIER_DENSITY) return below((display.height / display.ratio) * TIER_DENSITY[choice]);
  return below(choice);
}
