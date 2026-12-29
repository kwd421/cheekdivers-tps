// The markers layer's pieces as stamps (engine/ui/sprite-stamps.js): the
// interaction pill, the loot ring, its inner mark and the wheel icon are
// painted once and stamped, never filled as paths on the 4K overlay each
// frame (that held the 7900GRE at ~70 fps while a pill showed, 2026-11-29).
// Animated pieces are baked in steps: the ring's pulse and the wheel's
// chevron nudge each pick one of STEPS pictures.
import { SpriteStamps } from "../../engine/ui/sprite-stamps.js";
import { INK, inkStroke, inkText } from "./hud-ink.js";

const STEPS = 8;
const pills = new SpriteStamps(24), marks = new SpriteStamps(2 * STEPS + 8);
const RING_BOX = 24, MARK_BOX = 18, WHEEL_W = 16, WHEEL_H = 26;
const named = (prefix, n) => Array.from({ length: n }, (_, i) => `${prefix}${i}`);
const RING_KEYS = named("ring", STEPS), WHEEL_KEYS = named("wheel", STEPS),
  MARK_KEYS = ["mark", "mark-seen", "mark-focused", "mark-focused-seen"];
const PILL_FONT = `700 14px ${INK.font}`, KEY_FONT = `800 12px ${INK.font}`;
const EDGE = "#1e323d", PAPER = "#fff6ea", GOLD = "#fdd371";

function paintRing(ctx, step) {
  ctx.beginPath();
  ctx.arc(RING_BOX / 2, RING_BOX / 2, 9 + 1.5 * step / (STEPS - 1), 0, Math.PI * 2);
  ctx.lineWidth = 2;
  ctx.strokeStyle = "rgb(255, 253, 242)";
  ctx.stroke();
}
function paintMark(ctx, kind) {
  const c = MARK_BOX / 2, focused = kind >= 2, seen = kind % 2 === 1;
  if (!seen || focused) {
    ctx.beginPath();
    ctx.arc(c, c, focused ? 7.5 : 3, 0, Math.PI * 2);
    ctx.fillStyle = INK.core;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = INK.outline;
    ctx.stroke();
  }
  if (!seen) return;
  ctx.beginPath();
  ctx.moveTo(c - 4, c + 0.3);
  ctx.lineTo(c - 1.2, c + 3.2);
  ctx.lineTo(c + 4.2, c - 3);
  ctx.lineCap = ctx.lineJoin = "round";
  if (!focused) {
    ctx.lineWidth = 4.4;
    ctx.strokeStyle = INK.outline;
    ctx.stroke();
  }
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = focused ? "#24343d" : INK.core;
  ctx.stroke();
}
// The pill at 0,0: blue body with the label, then a light key chip (meta: its measures).
function paintPill(ctx, m) {
  const cy = m.h / 2;
  ctx.fillStyle = "rgba(38, 104, 140, 0.92)";
  ctx.beginPath();
  ctx.roundRect(0, 0, m.width, m.h, 13);
  ctx.fill();
  ctx.font = PILL_FONT;
  ctx.fillStyle = INK.core;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(m.label, 11, cy + 1);
  if (!m.key) return;
  ctx.fillStyle = "#e9eef2";
  ctx.beginPath();
  ctx.roundRect(m.w + 18, 3, m.kw, 20, 5);
  ctx.fill();
  ctx.fillStyle = "#24343d";
  ctx.font = KEY_FONT;
  ctx.textAlign = "center";
  ctx.fillText(m.key, m.w + 18 + m.kw / 2, cy + 1);
}
// The wheel icon (16 x 22 body) with its chevrons nudged out by n (0..2) px,
// as the HUD's .ammo-wheel; drawn 2 units lower so the top chevron fits.
function paintWheel(ctx, step) {
  const n = 2 * step / (STEPS - 1);
  ctx.translate(0, 2);
  ctx.fillStyle = INK.core;
  ctx.strokeStyle = INK.outline;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(0, 0, 16, 22, 7);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(6, 6, 4, 7, 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(5, 4 - n); ctx.lineTo(8, 1 - n); ctx.lineTo(11, 4 - n);
  ctx.moveTo(5, 17 + n); ctx.lineTo(8, 20 + n); ctx.lineTo(11, 17 + n);
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 3.5;
  ctx.stroke();
  ctx.strokeStyle = INK.outline;
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

// A loot ring centred at x, y; pulse 0..1 picks its baked radius.
export function stampRing(ctx, scale, x, y, pulse) {
  const step = Math.round(pulse * (STEPS - 1));
  const s = marks.get(RING_KEYS[step], RING_BOX, RING_BOX, scale, paintRing, step);
  marks.stamp(ctx, s, x - RING_BOX / 2, y - RING_BOX / 2);
}
// The ring's inner mark: dot, check, or the focused dot with its check.
export function stampMark(ctx, scale, x, y, focused, seen) {
  const kind = (focused ? 2 : 0) + (seen ? 1 : 0);
  const s = marks.get(MARK_KEYS[kind], MARK_BOX, MARK_BOX, scale, paintMark, kind);
  marks.stamp(ctx, s, x - MARK_BOX / 2, y - MARK_BOX / 2);
}
// Pill keys without a string a frame: label -> key -> "label\nkey".
const keyed = new Map();
function pillKey(label, key) {
  if (!key) return label;
  let byKey = keyed.get(label);
  if (!byKey) keyed.set(label, byKey = new Map());
  let joined = byKey.get(key);
  if (!joined) byKey.set(key, joined = `${label}\n${key}`);
  return joined;
}
// The pill with its left middle at x0, cy; returns its right edge. Measured
// only when it is painted (ctx: the layer, for measureText).
export function stampPill(ctx, scale, x0, cy, label, key, zoom = 1, edge = Infinity, wheel = false) {
  scale *= zoom;
  const id = pillKey(label, key);
  let s = pills.peek(id, scale);
  if (!s) {
    const m = { label, key, h: 26, w: 0, kw: 0, width: 0 };
    ctx.font = KEY_FONT;
    m.kw = key ? Math.max(20, ctx.measureText(key).width + 10) : 0;
    ctx.font = PILL_FONT;
    m.w = ctx.measureText(label).width;
    m.width = m.w + 22 + (key ? m.kw + 2 : 0);
    s = pills.get(id, m.width, m.h, scale, paintPill, m);
    s.meta = m;
  }
  // Bake at the displayed resolution. Flip to the other side of the
  // target near the right edge, leaving room for a stack's wheel.
  const width = s.meta.width * zoom, trailing = wheel ? WHEEL_W + 8 : 0;
  edge -= trailing;
  if (x0 + width > edge) x0 = Math.max(8, x0 - 28 - width - trailing);
  const fit = width > edge - 8 ? zoom * (edge - 8) / width : zoom;
  if (zoom !== 1 || fit !== 1) { ctx.save(); ctx.scale(fit, zoom); }
  pills.stamp(ctx, s, x0 / fit, cy / zoom - s.meta.h / 2);
  if (zoom !== 1 || fit !== 1) ctx.restore();
  return x0 + s.meta.width * fit;
}
// The wheel icon with its top left at x, y; its chevrons nudge as the HUD's.
export function stampWheel(ctx, scale, x, y) {
  const n = 1 - Math.cos(Math.PI * performance.now() / 800); // 0..2, 0.8 s each way
  const step = Math.round(n / 2 * (STEPS - 1));
  const s = marks.get(WHEEL_KEYS[step], WHEEL_W, WHEEL_H, scale, paintWheel, step);
  marks.stamp(ctx, s, x, y - 2);
}

// Compact magazine and the bound action on one line. Only the strip changes
// during a reload, so keep it separate from the key and the small lettering.
const STRIP = 64, MAG = 18, CUE_H = 22;
const CUE_FONT = `800 13px ${INK.font}`;
// Shared with the sight and incoming markers. Leave a little air even with
// a wide binding. The cue stays put while the barrel blooms and recovers.
export const MAGAZINE_Y = 56, MAGAZINE_HALF = 88;
export const MAGAZINE_CLEARANCE = Math.ceil(Math.hypot(MAGAZINE_HALF, MAGAZINE_Y + CUE_H / 2)) + 14;
const reloadCue = { label: "", key: "", width: 0, reload: false };
function paintReloadCue(ctx, cue) {
  ctx.lineJoin = ctx.lineCap = "round";
  // Same slant and inspection slots as the ammunition readout.
  ctx.beginPath();
  ctx.moveTo(2, 3); ctx.lineTo(11, 1); ctx.lineTo(14, 16);
  ctx.lineTo(15, 16); ctx.lineTo(15, 18); ctx.lineTo(5, 20); ctx.lineTo(5, 18);
  ctx.closePath();
  ctx.lineWidth = 3; ctx.strokeStyle = EDGE; ctx.stroke();
  ctx.fillStyle = cue.reload ? GOLD : PAPER; ctx.fill();
  ctx.beginPath();
  ctx.moveTo(6, 7); ctx.lineTo(8, 6.5);
  ctx.moveTo(7, 11); ctx.lineTo(9, 10.5);
  ctx.moveTo(5, 17); ctx.lineTo(14, 15);
  ctx.lineWidth = 1.8; ctx.stroke();
  if (!cue.reload) {
    ctx.beginPath(); ctx.moveTo(2, 19); ctx.lineTo(15, 3);
    inkStroke(ctx, 2.5, INK.over, EDGE);
  }
  let left = MAG + 3;
  if (cue.reload) {
    ctx.beginPath(); ctx.roundRect(left - 2, 6, STRIP + 4, 10, 3);
    ctx.fillStyle = EDGE; ctx.fill();
    left += STRIP + 7;
  }
  ctx.textAlign = "left"; ctx.textBaseline = "middle";
  ctx.font = CUE_FONT;
  const labelWidth = Math.ceil(ctx.measureText(cue.label).width);
  if (cue.key) {
    const kw = Math.min(MAGAZINE_HALF * 2 - left - labelWidth - 6, Math.max(19, Math.ceil(ctx.measureText(cue.key).width + 8)));
    ctx.beginPath(); ctx.roundRect(left, 2, kw, 18, 4);
    ctx.lineWidth = 2.5; ctx.strokeStyle = EDGE; ctx.stroke();
    ctx.fillStyle = PAPER; ctx.fill();
    ctx.textAlign = "center";
    ctx.fillStyle = EDGE; ctx.fillText(cue.key, left + kw / 2, 12, kw - 5);
    ctx.textAlign = "left"; left += kw + 4;
  }
  cue.width = left + labelWidth;
  inkText(ctx, cue.label, left, 12, PAPER, 3.5);
}
function paintStrip(ctx, loaded) {
  ctx.fillStyle = loaded ? PAPER : GOLD;
  ctx.fillRect(0, 0, STRIP, 6);
}
function strip(ctx, scale, x, y, width, loaded) {
  if (width <= 0) return;
  const s = marks.get(loaded ? "loaded" : "loading", STRIP, 6, scale, paintStrip, loaded);
  const pad = s.pad * scale;
  ctx.drawImage(s.canvas, pad, pad, width * scale, 6 * scale, x, y, width, 6);
}
export function stampMagazine(ctx, scale, x, y, key, progress, shells = 0, rounds = 0) {
  const reload = progress >= 0, label = reload ? "취소" : key ? "재장전" : "탄약 없음";
  const id = pillKey(reload ? "magazine" : "empty", key);
  let s = marks.peek(id, scale);
  if (!s) {
    // Measure on the stamp's own preallocated canvas. Even a changed key
    // binding needn't create the recorder's separate measurement canvas.
    reloadCue.key = key; reloadCue.label = label; reloadCue.reload = reload;
    s = marks.get(id, 224, CUE_H, scale, paintReloadCue, reloadCue);
    s.meta.cueWidth = reloadCue.width;
  }
  const left = Math.round((x - s.meta.cueWidth / 2) * scale) / scale, top = Math.round((y - CUE_H / 2) * scale) / scale;
  marks.stamp(ctx, s, left, top);
  if (!reload) return;
  const start = left + MAG + 3;
  if (shells > 0 && shells <= STRIP / 3) {
    // A new trigger press can use the paper-white shells already seated.
    // Only the next shell is still travelling, in gold.
    const cell = (STRIP + 2) / shells;
    for (let i = 0; i < shells && i <= rounds; i++)
      strip(ctx, scale, start + i * cell, top + 8, (cell - 2) * (i < rounds ? 1 : progress), i < rounds);
  } else strip(ctx, scale, start, top + 8, STRIP * progress, false);
}
