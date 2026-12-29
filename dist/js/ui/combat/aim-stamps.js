// The aim, hits and bars layers' shapes as stamps (engine/ui/sprite-stamps.js),
// as the markers layer's (overlay-stamps.js): crosshair ticks, sight dot,
// drawn-weapon ring, reload ring and dots, grenade arcs and icon, hit X arms,
// the stamina ring and a bar's white pop. Nothing here fills or strokes a path
// on the full-screen overlay; a shape that moves picks a baked step, and when
// its step changes only its own small canvas repaints.
// Every piece is painted centred in its box; stampAt puts the box's centre on
// a point, turned by an angle.
import { SpriteStamps } from "../../engine/ui/sprite-stamps.js";
import { INK, inkStroke } from "./hud-ink.js";
import { SIGHT_DOT_RADIUS } from "../../rules/combat/aim-rig.js";

const stamps = new SpriteStamps(48);
const INK_EDGE = 2.6; // inkStroke's outline adds this to the line width
const STEPS = 16;
// Keys made once per (kind, a, b, c), not a string a frame.
const keys = new Map();
function key(kind, a = 0, b = 0, c = 0) {
  const id = ((kind * 128 + a) * 128 + b) * 512 + c;
  let k = keys.get(id);
  if (k === undefined) keys.set(id, k = `aim${id}`);
  return k;
}
const TICK = 1, DOT = 2, RING = 3, RELOAD = 4, RELOAD_DOTS = 5, GRENADE_ARC = 6, GRENADE_ICON = 7,
  ARM = 8, STAMINA = 9, CAP = 10, LANDING = 11, LINE = 12,
  DANGER = 13, BOUNCE = 14, COVER = 15, SIGHT = 16;
// Field deck and paper swatches. Keep the original red hit-confirm ink.
const EDGE = "#1e323d", PAPER = "#fff6ea", RED = "#cb5642", GOLD = "#fdd371";
function stampAt(ctx, piece, x, y, angle = 0) {
  if (!angle) { stamps.stamp(ctx, piece, x - piece.width / 2, y - piece.height / 2); return; }
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.drawImage(piece.canvas, 0, 0, piece.sw, piece.sh, -piece.width / 2 - piece.pad, -piece.height / 2 - piece.pad, piece.w, piece.h);
  ctx.restore();
}

// Crosshair tick: a bar 2*half long, `width` wide, square ends, inked.
function paintTick(ctx, a) {
  const cx = a.box / 2 + a.half, cy = a.line / 2;
  ctx.lineCap = a.round ? "round" : "square";
  ctx.beginPath();
  ctx.moveTo(cx - a.half, cy);
  ctx.lineTo(cx + a.half, cy);
  if (a.round) inkStroke(ctx, a.width, PAPER, EDGE);
  else inkStroke(ctx, a.width);
}
const tickArg = { half: 0, width: 0, line: 0, box: 0, round: false };
// The tick centred `mid` out from x, y along angle; grow 1..1.4 (SHOT_TICK_GROW) in steps.
export function stampTick(ctx, scale, x, y, angle, mid, grow, aiming) {
  const g = Math.max(0, Math.min(STEPS, Math.round((grow - 1) / 0.4 * STEPS))), k = 1 + 0.4 * g / STEPS;
  tickArg.half = 4 * k; tickArg.width = (aiming ? 4.8 : 3) * k; tickArg.round = false;
  tickArg.line = tickArg.width + INK_EDGE; tickArg.box = tickArg.line;
  const piece = stamps.get(key(TICK, g, aiming ? 1 : 0), 2 * tickArg.half + tickArg.line, tickArg.line, scale, paintTick, tickArg);
  stampAt(ctx, piece, x + Math.cos(angle) * mid, y + Math.sin(angle) * mid, angle);
}
// A thin inked line `length` long and `width` wide (tenths), centred `mid`
// out from x, y along angle: a third-person crosshair's tick.
export function stampLine(ctx, scale, x, y, angle, mid, length, width) {
  tickArg.half = length / 2; tickArg.width = width; tickArg.round = true;
  tickArg.line = width + INK_EDGE; tickArg.box = tickArg.line;
  const piece = stamps.get(key(LINE, Math.round(length * 4), Math.round(width * 10)), length + tickArg.line, tickArg.line, scale, paintTick, tickArg);
  stampAt(ctx, piece, x + Math.cos(angle) * mid, y + Math.sin(angle) * mid, angle);
}
function paintDot(ctx, aiming) {
  const outer = aiming ? SIGHT_DOT_RADIUS + 0.8 : 1.6, inner = aiming ? SIGHT_DOT_RADIUS : 1.1, c = outer + 1;
  ctx.beginPath(); ctx.arc(c, c, outer, 0, Math.PI * 2); ctx.fillStyle = INK.outline; ctx.fill();
  ctx.beginPath(); ctx.arc(c, c, inner, 0, Math.PI * 2); ctx.fillStyle = aiming ? INK.sight : INK.core; ctx.fill();
}
// The sight dot (aiming: SIGHT_DOT_RADIUS with a 0.8 rim, also the weak
// point credit area; hip: 1.1 with 0.5).
export function stampDot(ctx, scale, x, y, aiming) {
  const size = 2 * ((aiming ? SIGHT_DOT_RADIUS + 0.8 : 1.6) + 1);
  stampAt(ctx, stamps.get(key(DOT, aiming ? 1 : 0), size, size, scale, paintDot, aiming), x, y);
}
function paintRing(ctx, a) {
  ctx.beginPath();
  ctx.arc(a.c, a.c, a.r, 0, Math.PI * 2);
  inkStroke(ctx, a.width);
}
// The small x where the shot would really land (aim-rig.js refreshLanding).
function paintLanding(ctx) {
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(4, 4); ctx.lineTo(12, 12);
  ctx.moveTo(12, 4); ctx.lineTo(4, 12);
  inkStroke(ctx, 2.2, INK.over);
}
export function stampLanding(ctx, scale, x, y) {
  stampAt(ctx, stamps.get(key(LANDING), 16, 16, scale, paintLanding), x, y);
}
function paintSight(ctx, blocked) {
  ctx.beginPath(); ctx.arc(3, 3, 2.9, 0, Math.PI * 2);
  ctx.fillStyle = EDGE; ctx.fill();
  ctx.beginPath(); ctx.arc(3, 3, 1.65, 0, Math.PI * 2);
  ctx.fillStyle = blocked ? GOLD : PAPER; ctx.fill();
}
export function stampSight(ctx, scale, x, y, blocked) {
  stampAt(ctx, stamps.get(key(SIGHT, blocked ? 1 : 0), 6, 6, scale, paintSight, blocked), x, y);
}
// A stop bar straddling the actual obstruction. Empty centre, unlike the sight.
function paintCover(ctx) {
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(2.5, 9); ctx.lineTo(2.5, 4); ctx.lineTo(15.5, 4); ctx.lineTo(15.5, 9);
  inkStroke(ctx, 2.6, GOLD, EDGE);
}
export function stampCover(ctx, scale, x, y) {
  stampAt(ctx, stamps.get(key(COVER), 18, 12, scale, paintCover), x, y);
}
// A round kicking back off a sloped plate. Neither mark joins the hit X.
function paintRebound(ctx) {
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(3, 16); ctx.lineTo(22, 16);
  inkStroke(ctx, 3, PAPER, EDGE);
  ctx.beginPath();
  ctx.moveTo(2.5, 6); ctx.lineTo(11, 13); ctx.lineTo(21, 3);
  ctx.lineTo(15, 3); ctx.moveTo(21, 3); ctx.lineTo(21, 9);
  inkStroke(ctx, 2.8, GOLD, EDGE);
}
export function stampRebound(ctx, scale, x, y, side) {
  ctx.save();
  ctx.translate(x, y); ctx.scale(side, 1);
  stampAt(ctx, stamps.get(key(BOUNCE), 25, 20, scale, paintRebound), 0, 0);
  ctx.restore();
}
// The point faces the incoming fire. A paper cut along the outside edge
// keeps it distinct against both the pale sky and a dark trunk.
function paintIncoming(ctx) {
  ctx.lineJoin = ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(2, 17);
  ctx.quadraticCurveTo(11, 9, 22, 7);
  ctx.lineTo(30, 1.5); ctx.lineTo(38, 7);
  ctx.quadraticCurveTo(49, 9, 58, 17);
  ctx.quadraticCurveTo(30, 11, 2, 17);
  ctx.closePath();
  ctx.strokeStyle = EDGE; ctx.lineWidth = 3.5; ctx.stroke();
  ctx.fillStyle = RED; ctx.fill();
  ctx.beginPath(); ctx.moveTo(21, 8.5); ctx.lineTo(30, 2.7); ctx.lineTo(39, 8.5);
  ctx.strokeStyle = PAPER; ctx.lineWidth = 2; ctx.stroke();
}
export function stampIncoming(ctx, scale, x, y, angle, weight) {
  ctx.translate(x, y); ctx.rotate(angle);
  ctx.scale(.84 + .32 * weight, .95 + .4 * weight);
  stampAt(ctx, stamps.get(key(DANGER), 60, 20, scale, paintIncoming), 0, 0);
}
const ringArg = { c: 0, r: 0, width: 0 };
// An inked ring of radius r (half-unit steps) centred on x, y.
export function stampRing(ctx, scale, x, y, r, width = 2) {
  const half = Math.max(1, Math.round(r * 2));
  ringArg.r = half / 2; ringArg.width = width; ringArg.c = ringArg.r + (width + INK_EDGE) / 2;
  const size = 2 * ringArg.c;
  stampAt(ctx, stamps.get(key(RING, Math.round(width * 10), half & 127, half >> 7), size, size, scale, paintRing, ringArg), x, y);
}
function paintReload(ctx, p) {
  ctx.lineCap = "butt";
  ctx.beginPath(); ctx.arc(15, 15, 11, 0, Math.PI * 2); ctx.lineWidth = 8; ctx.strokeStyle = INK.track; ctx.stroke();
  if (!p) return;
  ctx.beginPath(); ctx.arc(15, 15, 11, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p / 32);
  ctx.lineWidth = 3.4; ctx.strokeStyle = INK.core; ctx.stroke();
}
function paintReloadDots(ctx, lit) {
  for (let i = 0; i < 4; i++) {
    const a = -Math.PI / 4 + (i * Math.PI) / 2, x = 26 + Math.cos(a) * 22, y = 26 + Math.sin(a) * 22;
    ctx.beginPath(); ctx.arc(x, y, i === lit ? 3.2 : 2.3, 0, Math.PI * 2); ctx.fillStyle = INK.outline; ctx.fill();
    ctx.beginPath(); ctx.arc(x, y, i === lit ? 2.5 : 1.6, 0, Math.PI * 2);
    ctx.fillStyle = i === lit ? INK.core : INK.dim; ctx.fill();
  }
}
// Reload: the track filling clockwise from the top (32 steps), and the four
// corner dots with one lit.
export function stampReload(ctx, scale, x, y, progress, lit) {
  const p = Math.max(0, Math.min(32, Math.round(progress * 32)));
  stampAt(ctx, stamps.get(key(RELOAD, p), 30, 30, scale, paintReload, p), x, y);
  stampAt(ctx, stamps.get(key(RELOAD_DOTS, lit), 52, 52, scale, paintReloadDots, lit), x, y);
}
// A grenade ")" arc: radius r about a centre left of the box, spanning
// `span` about +x; the box bounds it with its ink.
function paintArc(ctx, a) {
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(-a.x0, a.h / 2, a.r, -a.span / 2, a.span / 2);
  inkStroke(ctx, 3);
}
const arcArg = { r: 0, span: 0, x0: 0, h: 0 };
// The arc of radius r (half-unit steps) centred on `angle` about x, y.
export function stampGrenadeArc(ctx, scale, x, y, r, span, angle) {
  const half = Math.max(8, Math.round(r * 2)), rr = half / 2, edge = (3 + INK_EDGE) / 2;
  arcArg.r = rr; arcArg.span = span;
  arcArg.x0 = rr * Math.cos(span / 2) - edge;
  arcArg.h = 2 * (rr * Math.sin(span / 2) + edge);
  const w = rr + edge - arcArg.x0;
  const piece = stamps.get(key(GRENADE_ARC, half & 127, half >> 7, Math.round(span * 100)), w, arcArg.h, scale, paintArc, arcArg);
  const along = arcArg.x0 + w / 2;
  stampAt(ctx, piece, x + Math.cos(angle) * along, y + Math.sin(angle) * along, angle);
}
function paintGrenadeIcon(ctx, fire) {
  const x = 12, y = 13;
  ctx.beginPath();
  if (fire) {
    // Flame: a teardrop with a curled tip.
    ctx.moveTo(x, y + 9);
    ctx.bezierCurveTo(x - 8, y + 9, x - 9, y + 1, x - 5, y - 4);
    ctx.bezierCurveTo(x - 4, y - 1, x - 2, y, x - 1.5, y - 2);
    ctx.bezierCurveTo(x - 2, y - 6, x + 1, y - 9, x + 2, y - 11);
    ctx.bezierCurveTo(x + 5, y - 6, x + 9, y - 2, x + 7, y + 4);
    ctx.bezierCurveTo(x + 6, y + 8, x + 3, y + 9, x, y + 9);
  } else {
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8 - Math.PI / 2, d = i % 2 ? 4 : 9;
      ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
    }
  }
  ctx.closePath();
  ctx.lineJoin = "round";
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = INK.outline;
  ctx.stroke();
  ctx.fillStyle = INK.core;
  ctx.fill();
}
// The grenade reticle's middle mark at x, y: a blast star, or a flame for fire.
export function stampGrenadeIcon(ctx, scale, x, y, fire) {
  const piece = stamps.get(key(GRENADE_ICON, fire ? 1 : 0), 24, 26, scale, paintGrenadeIcon, fire);
  stamps.stamp(ctx, piece, x - 12, y - 13);
}
// A hit X arm: a bar `length` long along +x (a critical's two parallel bars),
// its glow (a critical past its white) inside the box.
function paintArm(ctx, a) {
  const start = a.start, cy = a.h / 2;
  if (a.kind >= 4) {
    // A plain stroke, a split gold stroke, or a heavier red stroke with a
    // paper rim. The differences survive both colour loss and a bright sky.
    const end = start + a.length;
    ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(start, cy); ctx.lineTo(end, cy);
    inkStroke(ctx, a.width, a.color(0), EDGE);
    if (a.kind === 5) {
      ctx.beginPath(); ctx.moveTo(end - 4, cy - a.width / 2); ctx.lineTo(end - 4, cy + a.width / 2);
      ctx.lineWidth = 2; ctx.strokeStyle = EDGE; ctx.stroke();
    } else if (a.kind === 6) {
      ctx.beginPath(); ctx.moveTo(start, cy); ctx.lineTo(end, cy);
      ctx.lineWidth = a.width + 1; ctx.strokeStyle = PAPER; ctx.stroke();
      ctx.lineWidth = a.width - 1.3; ctx.strokeStyle = a.color(0); ctx.stroke();
    }
    return;
  }
  ctx.lineCap = "square";
  for (const k of a.double ? DOUBLE : SINGLE) {
    ctx.beginPath();
    ctx.moveTo(start, cy + k);
    ctx.lineTo(start + a.length, cy + k);
    const color = a.color(a.tone);
    if (a.glow) { ctx.shadowColor = color; ctx.shadowBlur = 8; } // device px, as on the overlay
    inkStroke(ctx, a.width, color);
    ctx.shadowBlur = 0;
  }
}
const DOUBLE = [-2.6, 2.6], SINGLE = [0];
const armArg = { length: 0, width: 0, double: false, glow: false, color: "", start: 0, h: 0, kind: 0 };
// The arm from r out along angle from x, y. kind: 0 hit, 1 critical, 2 kill,
// 3 a critical that felled (a critical's two bars), 4/5/6 compact hit/critical/kill; tone 0..1 picks
// colorAt(step) in STEPS steps, computed only when the arm is painted.
export function stampArm(ctx, scale, x, y, angle, r, kind, length, width, tone, glow, colorAt) {
  const len = Math.max(1, Math.round(length)), t = Math.round(tone * STEPS), blur = glow ? 8 : 0;
  armArg.length = len; armArg.width = width; armArg.double = kind === 1 || kind === 3; armArg.glow = glow;
  armArg.kind = kind; armArg.color = colorAt; armArg.tone = t / STEPS;
  armArg.start = (width + INK_EDGE) / 2 + blur;
  armArg.h = width + INK_EDGE + (armArg.double ? 5.2 : 0) + 2 * blur;
  const w = len + 2 * armArg.start;
  const piece = stamps.get(key(ARM, kind * 2 + (glow ? 1 : 0), t, len), w, armArg.h, scale, paintArm, armArg);
  const along = r - armArg.start + w / 2;
  stampAt(ctx, piece, x + Math.cos(angle) * along, y + Math.sin(angle) * along, angle);
}
// 0 usual, 1 low, 2 a roll's untouchable moment (stamina-ring.js staminaColor).
export const STAMINA_COLORS = ["#b4ec78", "#ff9568", "#bcebf3"];
function paintStamina(ctx, a) {
  const c = 19;
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#101d1de6";
  ctx.beginPath(); ctx.arc(c, c, 12, 0, Math.PI * 2); ctx.stroke();
  // Ink rim inside and outside the ring (as the ammo gauges).
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = INK.outline;
  ctx.beginPath(); ctx.arc(c, c, 14.75, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(c, c, 9.25, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 4;
  ctx.strokeStyle = ctx.shadowColor = STAMINA_COLORS[a.color];
  ctx.shadowBlur = 3;
  ctx.beginPath(); ctx.arc(c, c, 12, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * a.fill) / 48); ctx.stroke();
  ctx.shadowBlur = 0;
}
const staminaArg = { fill: 0, color: 0 };
// The stamina ring centred on x, y: fill 0..1 in 48 steps; colour 0 normal, 1 low, 2 rolling.
export function stampStamina(ctx, scale, x, y, fill, color) {
  staminaArg.fill = Math.max(0, Math.min(48, Math.round(fill * 48))); staminaArg.color = color;
  stampAt(ctx, stamps.get(key(STAMINA, staminaArg.fill, color), 38, 38, scale, paintStamina, staminaArg), x, y);
}
function paintCap(ctx) {
  ctx.fillStyle = "#fff";
  ctx.beginPath(); ctx.arc(8, 8, 8, 0, Math.PI * 2); ctx.fill();
}
// A white capsule over left..right (units) between top and bottom (a bar's
// lost pop): a circle stamp's halves at its ends, its centre column between.
export function stampCapsule(ctx, scale, left, right, top, bottom) {
  const h = bottom - top, r = h / 2, k = h / 16, piece = stamps.get(key(CAP), 16, 16, scale, paintCap);
  right = Math.max(right, left + h);
  const pad = piece.pad * k, halfW = piece.w * k / 2, halfSrc = piece.sw / 2;
  ctx.drawImage(piece.canvas, 0, 0, halfSrc, piece.sh, left - pad, top - pad, halfW, piece.h * k);
  ctx.drawImage(piece.canvas, halfSrc, 0, halfSrc, piece.sh, right - r, top - pad, halfW, piece.h * k);
  // The middle: the circle's centre column stretched (no fill on the overlay).
  if (right - left > h) ctx.drawImage(piece.canvas, halfSrc - 0.5, 0, 1, piece.sh, left + r, top - pad, right - left - h, piece.h * k);
}
