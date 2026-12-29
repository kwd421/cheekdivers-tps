import { settleNumbers } from "../../engine/lib/object-shape.js";
import { markPainted } from "../../engine/ui/draw-recorder.js";
import { MEDIA } from "../../content/fx/cutin-media.js";
const { sionFace, fleetCutIn } = MEDIA;
import * as THREE from "three";
import { CASTS, castLength } from "../../rules/combat/call-casts.js";
import { SpriteStamps } from "../../engine/ui/sprite-stamps.js";

// Sion's snipe cast (support-calls.js; user 2026-11-10), over the game, never
// blacking it out. Over the call's castSeconds (T):
//   cutInSeconds  the cut-in: a triangle flush in the screen corner across
//                 from the beacon (a third of each edge), Sion's eye lights
//                 up red with a four-point star flare (her gacha cut-in);
//   then          the scope flies in from off screen along a golden spiral
//                 (radius x phi each quarter turn) onto the target at an even
//                 pace (user 2026-11-10: cut-in 1 s, spiral 0.9 s);
//   lockSeconds   lock-on before T: the brackets snap in and turn red;
//   T             the shot as the lock closes: flash, the scope kicks, fades.
// inWorld (rules callsInWorld): the cut-in alone; the aim and the shot are in
// the world (view/combat/sky-shot.js).
// A salvo's cast shows the cut-in alone (its shells: support-calls-view.js),
// from cutInAt: the PV's own "집행!" frames (Fatima teaser PV 2:03.42-2:04.75,
// 12 fps, played once and held) filling the triangle, her lit eye in it.
// Painted on a UI canvas layer (engine/ui/canvas-layers.js; its owner:
// support-calls-view.js), in screen px: as page elements over the game, the
// first cut-in of a raid cost 22-27 ms frames (the browser's first raster of
// the art, the star and the ring; 780M, 2026-11-24).
const PHI = (1 + Math.sqrt(5)) / 2, TURNS = 1.5, THETA = TURNS * 2 * Math.PI, GROWTH = 2 / Math.PI;
const SHAKE = 0.35, FADE = 0.25;
// The cut-in: its legs a third of the screen, the art 0.8 of its height,
// the star eye (0.436, 0.55 of the art) 0.3 of each leg in from the corner.
const CUT = MEDIA.cut, EYE = MEDIA.eye;
// The fleet clip covers the triangle's box, held at this point of it.
const CLIP_AT = { x: 0.7, y: 0.47 };
const INK = "#141627", PALE = "#e9ecf6", RED = "#ff3a5c", BACK = "#181b33f0", EDGE = "#4fe0d0", LENS = "#7fb4ff14";
const GLOW_RADIUS = 70;
const clamp = (v) => Math.min(1, Math.max(0, v));
const easeOut = (u) => 1 - (1 - u) ** 3;
const scopePoint = {};
// Art decoded at load (not on the first cut-in): her face from her Spine
// model (lootandwaifus xXionx, default skin, idle; its crop's edges
// feathered off in the file), the played-once clip's frames, and the star
// eye's red glow drawn once.
const art = { face: null, clipFallback: null };
const clipFrames = [];
const bitmapOf = (src) => fetch(src).then(response => response.blob()).then(blob => globalThis.createImageBitmap(blob));
if (globalThis.createImageBitmap && globalThis.document) {
  bitmapOf(sionFace).then(bitmap => { art.face = bitmap; markPainted(bitmap); }).catch(() => {});
  if (globalThis.ImageDecoder) fetch(fleetCutIn).then(async response => {
    const decoder = new globalThis.ImageDecoder({ data: await response.arrayBuffer(), type: "image/webp" });
    try {
      await decoder.tracks.ready;
      const count = decoder.tracks.selectedTrack.frameCount;
      for (let i = 0; i < count; i++) {
        const { image } = await decoder.decode({ frameIndex: i });
        const bitmap = await globalThis.createImageBitmap(image);
        markPainted(bitmap);
        clipFrames.push({ bitmap, at: image.timestamp / 1e6 });
        image.close();
      }
    } finally { decoder.close(); }
  }).catch(() => {});
  // Without a frame decoder the clip's first frame is held.
  else bitmapOf(fleetCutIn).then(bitmap => { art.clipFallback = bitmap; markPainted(bitmap); }).catch(() => {});
}
let glow = null;
function glowArt() {
  if (glow) return glow;
  const size = GLOW_RADIUS * 2;
  glow = new OffscreenCanvas(size, size);
  const ctx = glow.getContext("2d"), gradient = ctx.createRadialGradient(GLOW_RADIUS, GLOW_RADIUS, 0, GLOW_RADIUS, GLOW_RADIUS, GLOW_RADIUS);
  gradient.addColorStop(0, "rgba(255,45,85,0.9)");
  gradient.addColorStop(0.45, "rgba(255,45,85,0.35)");
  gradient.addColorStop(1, "rgba(255,45,85,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  markPainted(glow);
  return glow;
}
// The four-point star flare, about the eye (art units).
const STAR = [-170, 0, -7, -7, 0, -60, 7, -7, 170, 0, 7, 7, 0, 60, -7, 7];
function starPath(ctx) {
  ctx.beginPath();
  ctx.moveTo(STAR[0], STAR[1]);
  for (let i = 2; i < STAR.length; i += 2) ctx.lineTo(STAR[i], STAR[i + 1]);
  ctx.closePath();
}
// The ring's cross hairs and ticks (200 units across), as segments.
const CROSS = [-84, 0, -14, 0, 14, 0, 84, 0, 0, -84, 0, -14, 0, 14, 0, 84];
const TICKS = [-56, -4, -56, 4, -28, -3, -28, 3, 28, -3, 28, 3, 56, -4, 56, 4,
  -4, -56, 4, -56, -3, -28, 3, -28, -3, 28, 3, 28, -4, 56, 4, 56];
function segments(ctx, list) {
  ctx.beginPath();
  for (let i = 0; i < list.length; i += 4) { ctx.moveTo(list[i], list[i + 1]); ctx.lineTo(list[i + 2], list[i + 3]); }
  ctx.stroke();
}
function circle(ctx, radius) {
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
}

// Painted once and stamped (engine/ui/sprite-stamps.js), never paths on the
// 4K layer each frame: the scope's body, its brackets (white, red) and flash
// drawn at their largest and shrunk, the star eye's flare, and the cut-in
// triangle per corner (and clip frame).
const RING_BOX = 210, C = RING_BOX / 2, BRACKET_BOX = 150, FLASH_BOX = 124, FLASH_MAX = 40 * 1.5;
const STAR_W = 350, STAR_H = 130;
const scopeStamps = new SpriteStamps(5), cutStamps = new SpriteStamps(4);
const stampKeys = new Map();
function stampKey(kind, a, b = 0) {
  const id = (kind * 64 + a) * 4096 + b;
  let k = stampKeys.get(id);
  if (k === undefined) stampKeys.set(id, k = `scope${id}`);
  return k;
}
function paintScopeBody(ctx) {
  ctx.translate(C, C);
  circle(ctx, 96);
  ctx.fillStyle = LENS;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 9;
  ctx.stroke();
  ctx.lineWidth = 1.6;
  segments(ctx, CROSS);
  ctx.lineWidth = 1.4;
  segments(ctx, TICKS);
  ctx.fillStyle = RED;
  circle(ctx, 2.6);
  ctx.fill();
  ctx.globalAlpha = 0.7;
  ctx.strokeStyle = PALE;
  ctx.lineWidth = 1.2;
  circle(ctx, 88);
  ctx.stroke();
}
// The brackets at their widest (2.2 times out, as the lock starts); the lock
// shrinks them to 1 (all their measures scale together). red: locked.
function paintBrackets(ctx, red) {
  const k = 2.2;
  ctx.translate(BRACKET_BOX / 2, BRACKET_BOX / 2);
  ctx.strokeStyle = red ? RED : PALE;
  ctx.lineWidth = 3 * k;
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const sx = i & 1 ? 1 : -1, sy = i & 2 ? 1 : -1;
    ctx.moveTo(sx * 30 * k, sy * 18 * k);
    ctx.lineTo(sx * 30 * k, sy * 30 * k);
    ctx.lineTo(sx * 18 * k, sy * 30 * k);
  }
  ctx.stroke();
}
function paintFlash(ctx) {
  ctx.translate(FLASH_BOX / 2, FLASH_BOX / 2);
  ctx.fillStyle = "#fff";
  circle(ctx, FLASH_MAX);
  ctx.fill();
}
// The star eye's flare (art units, about the eye): red rim, white body.
function paintStar(ctx) {
  ctx.translate(STAR_W / 2, STAR_H / 2);
  ctx.globalAlpha = 0.55;
  ctx.strokeStyle = RED;
  ctx.lineWidth = 10;
  ctx.lineJoin = "round";
  starPath(ctx);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#fff";
  starPath(ctx);
  ctx.fill();
}
// A box-centred piece at 0,0, scaled by k.
function drawPiece(ctx, piece, k = 1) {
  const half = piece.width / 2;
  ctx.drawImage(piece.canvas, 0, 0, piece.sw, piece.sh, (-half - piece.pad) * k, (-piece.height / 2 - piece.pad) * k, piece.w * k, piece.h * k);
}

// The cut-in at 0,0 in a W x H box (screen px): the dark triangle, her face
// or the clip's frame, and its edge.
function paintCut(ctx, scope) {
  const { sx, sy } = scope, W = innerWidth * CUT.leg, H = innerHeight * CUT.leg;
  const cx = sx > 0 ? W : 0, cy = sy > 0 ? H : 0, ex = W - cx, ey = H - cy;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx, ey);
  ctx.lineTo(ex, cy);
  ctx.closePath();
  ctx.clip();
  ctx.fillStyle = BACK;
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  if (scope.clip) paintClip(ctx, scope, W, H);
  else paintFace(ctx, scope, W, H);
  ctx.restore();
  // The cut's edge, half of it inside the triangle.
  ctx.strokeStyle = EDGE;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(cx, ey);
  ctx.lineTo(ex, cy);
  ctx.stroke();
  ctx.restore();
}
// Her face (the star eye's glow and flare go over it, paintEye).
function paintFace(ctx, scope, W, H) {
  const { sx, sy } = scope, unit = H * CUT.art / EYE.height;
  const px = sx > 0 ? W * (1 - CUT.eyeAt) : W * CUT.eyeAt, py = sy > 0 ? H * (1 - CUT.eyeAt) : H * CUT.eyeAt;
  // Art units from the eye, mirrored when the cut-in is on the left.
  ctx.translate(px, py);
  ctx.scale(sx > 0 ? unit : -unit, unit);
  if (art.face) ctx.drawImage(art.face, -EYE.x, -EYE.y, EYE.width, EYE.height);
}
function paintClip(ctx, scope, W, H) {
  const bitmap = clipFrames[scope.frame]?.bitmap ?? art.clipFallback;
  if (!bitmap) return;
  const k = Math.max(W / bitmap.width, H / bitmap.height), w = bitmap.width * k, h = bitmap.height * k;
  if (scope.sx < 0) { ctx.translate(W, 0); ctx.scale(-1, 1); }
  ctx.drawImage(bitmap, (W - w) * CLIP_AT.x, (H - h) * CLIP_AT.y, w, h);
}

export class CallScope {
  constructor(call, inWorld = false) {
    this.aimed = !inWorld && CASTS[call.cast].scope === "aimed";
    this.clip = CASTS[call.cast].scope === "clip";
    this.spiralPoint = new THREE.Vector2();
    this.sx = this.sy = 1;
    this.start = 0;
    this.shown = false;
    // What paint() draws, set by update().
    this.opacity = 0;
    this.eyeShown = false;
    this.slide = 0;
    this.star = 0;
    this.clipTime = 0;
    this.ringShown = false;
    this.x = this.y = this.size = 0;
    this.scale = 1;
    this.lock = 0;
    this.flash = 0;
    this.frame = 0;
    glowArt();
    settleNumbers(this, ["start", "opacity", "slide", "star", "clipTime", "x", "y", "size", "scale", "lock", "flash"]);
  }
  // ui: the engine's world UI (engine/ui/world-ui.js).
  startAt(at, ui) {
    const target = ui.point(at, scopePoint);
    this.sx = target.ndcX < 0 ? 1 : -1;
    this.sy = target.ndcY > 0 ? 1 : -1;
    this.start = Math.random() * Math.PI * 2;
    this.ringShown = this.eyeShown = false;
    this.shown = true;
  }
  // Where the spiral has the scope at eased progress e (0 off screen, 1 on).
  spiral(e, reach) {
    const theta = THETA * (1 - e),
      r = reach * (PHI ** (GROWTH * (theta - THETA)) - PHI ** (-GROWTH * THETA) * (1 - theta / THETA));
    return this.spiralPoint.set(Math.cos(theta + this.start) * r, Math.sin(theta + this.start) * r);
  }
  update(c, ui) {
    if (!this.aimed) return this.updateCutIn(c, castLength(c.call), false);
    const T = c.call.castSeconds, t = c.age, cut = c.call.cutInSeconds, aim = T - c.call.lockSeconds, w = innerWidth, h = innerHeight;
    const aimed = ui.point(c.at, scopePoint, 0.9);
    const size = Math.min(w, h) * 0.42;
    const e = clamp((t - cut) / (aim - cut)), at = this.spiral(e, Math.hypot(w, h) * 0.75);
    let x = aimed.x + at.x, y = aimed.y + at.y;
    const since = t - T;
    if (since >= 0 && since < SHAKE) {
      const k = 1 - since / SHAKE, kick = size * 0.06 * k * k;
      x += (Math.random() * 2 - 1) * kick;
      y += (Math.random() * 2 - 1) * kick - size * 0.05 * k;
    }
    this.x = x;
    this.y = y;
    this.size = size;
    this.scale = 1.25 - 0.25 * e;
    this.lock = clamp((t - aim) / c.call.lockSeconds);
    this.flash = since >= 0 ? clamp(1 - since / 0.15) : 0;
    this.updateCutIn(c, T, true);
  }
  // The cut-in (a salvo's alone) and the whole overlay's fade at the end.
  updateCutIn(c, T, aimed) {
    const from = c.call.cutInAt ?? 0, t = c.age - from, cut = c.call.cutInSeconds - from;
    this.opacity = clamp((T + 0.45 - c.age) / FADE);
    // The cut-in: slides in from its corner, the star flares up and back,
    // slides out as the scope (a snipe's) comes in. Its frames start as it shows.
    const eye = t / cut;
    this.eyeShown = eye >= 0 && eye < 1;
    this.ringShown = aimed && eye >= 1;
    this.clipTime = t;
    if (!this.eyeShown) return;
    this.slide = easeOut(clamp(eye * 5)) * (1 - easeOut(clamp((eye - 0.85) / 0.15)));
    this.star = Math.sin(Math.PI * clamp((eye - 0.15) / 0.7));
  }
  // ctx: the layer's context, in screen px.
  paint(ctx) {
    if (!this.shown || this.opacity <= 0) return;
    ctx.save();
    ctx.globalAlpha = this.opacity;
    if (this.ringShown) this.paintRing(ctx);
    if (this.eyeShown) this.paintEye(ctx);
    ctx.restore();
  }
  paintRing(ctx) {
    const unit = this.size / 200 * this.scale, { lock, flash } = this, alpha = this.opacity;
    // Painted at the scope's largest size (1.25) and shrunk while it flies in.
    const px = this.size * 1.25 / 200 * Math.min(globalThis.devicePixelRatio || 1, 2);
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.scale(unit, unit);
    drawPiece(ctx, scopeStamps.get("scope-body", RING_BOX, RING_BOX, px, paintScopeBody));
    if (lock > 0) {
      ctx.globalAlpha = alpha * lock;
      const red = lock >= 1;
      drawPiece(ctx, scopeStamps.get(red ? "scope-lock" : "scope-brackets", BRACKET_BOX, BRACKET_BOX, px, paintBrackets, red),
        (2.2 - 1.2 * lock) / 2.2);
    }
    if (flash > 0) {
      ctx.globalAlpha = alpha * flash;
      drawPiece(ctx, scopeStamps.get("scope-flash", FLASH_BOX, FLASH_BOX, px, paintFlash), 40 * (0.3 + 1.2 * (1 - flash)) / FLASH_MAX);
    }
    ctx.restore();
  }
  // The cut-in triangle, slid in from its corner: a stamp per corner (and
  // clip frame); her star eye's glow and flare over it, clipped to the triangle.
  paintEye(ctx) {
    const { sx, sy } = this, W = innerWidth * CUT.leg, H = innerHeight * CUT.leg, away = 1 - this.slide;
    // The triangle's box: flush in its corner, slid out along both edges.
    const left = (sx > 0 ? innerWidth - W : 0) + sx * away * W, top = (sy > 0 ? innerHeight - H : 0) + sy * away * H;
    const corner = (sx > 0 ? 1 : 0) + (sy > 0 ? 2 : 0), dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
    let kind, which = 0;
    if (this.clip) {
      this.frame = 0;
      for (let i = 1; i < clipFrames.length && clipFrames[i].at <= this.clipTime; i++) this.frame = i;
      kind = clipFrames.length ? 4 : art.clipFallback ? 5 : 6;
      which = this.frame;
    } else kind = art.face ? 7 : 8;
    const piece = cutStamps.get(stampKey(kind, corner, which), W, H, dpr, paintCut, this);
    ctx.drawImage(piece.canvas, 0, 0, piece.sw, piece.sh, left - piece.pad, top - piece.pad, piece.w, piece.h);
    if (this.clip || this.star <= 0) return;
    const cx = sx > 0 ? W : 0, cy = sy > 0 ? H : 0, ex = W - cx, ey = H - cy, unit = H * CUT.art / EYE.height;
    ctx.save();
    ctx.translate(left, top);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx, ey);
    ctx.lineTo(ex, cy);
    ctx.closePath();
    ctx.clip();
    ctx.translate(sx > 0 ? W * (1 - CUT.eyeAt) : W * CUT.eyeAt, sy > 0 ? H * (1 - CUT.eyeAt) : H * CUT.eyeAt);
    ctx.scale(sx > 0 ? unit : -unit, unit);
    const alpha = ctx.globalAlpha;
    ctx.globalAlpha = alpha * this.star;
    ctx.drawImage(glowArt(), -GLOW_RADIUS, -GLOW_RADIUS);
    ctx.globalAlpha = alpha;
    drawPiece(ctx, scopeStamps.get("scope-star", STAR_W, STAR_H, unit * dpr, paintStar), this.star);
    ctx.restore();
  }
  // Everything a cast draws, faintly (CanvasLayers warm).
  warm(ctx) {
    this.shown = this.eyeShown = true;
    this.ringShown = this.aimed;
    this.opacity = 0.01;
    this.slide = this.star = this.scale = 1;
    this.lock = this.flash = 0.5;
    this.size = Math.min(innerWidth, innerHeight) * 0.42;
    this.x = innerWidth / 2;
    this.y = innerHeight / 2;
    this.paint(ctx);
    this.lock = 1;
    this.paint(ctx);
    this.shown = this.eyeShown = this.ringShown = false;
  }
  hide() { this.shown = false; }
}
