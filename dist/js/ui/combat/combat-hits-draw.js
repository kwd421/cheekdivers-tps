// CombatFeedback methods for the overlay's "hits" layer: the hit X on the
// crosshair and the damage numbers.
import { DUCKOV_CANVAS_HEIGHT, INK, fontsVersion, inkText } from "./hud-ink.js";
import { stampArm, stampIncoming, stampRebound } from "./aim-stamps.js";
import { MAGAZINE_CLEARANCE } from "./overlay-stamps.js";
import { viewportBearing } from "../../engine/lib/geometry/viewport.js";
import { uiScale } from "../game/ui-scale.js";
import { markPainted } from "../../engine/ui/draw-recorder.js";

// Hit X (design 2026-10-25), sized by the crosshair's inner circle as it was
// when the shot was fired. Every X lands at 1.6x that circle and closes in
// to 0.8x of it (MARK_REST, MARK_IN), then slides back out as it fades
// (MARK_OUT), both exponentially (fast, then slowing); it turns as described
// at twist below. A plain hit is white; a critical has
// doubled bars turning orange; a kill has longer bars turning red.
export const MARK_IN = 0.12, MARK_OUT = 0.15, MARK_SECONDS = MARK_IN + MARK_OUT;
export const MARK_REST = 0.8, MARK_WIDE = 1.6, MARK_SPOT = 0.3;
// At most 80% of the shotgun's resting circle (20 + 27 deg x 5 = 155 px on
// the 1080-line canvas).
const MARK_MAX_RADIUS = 0.8 * (20 + 27 * 5);
// Exponential ease-out over t 0..1 (rate MARK_EXPO), scaled to end at 1.
const MARK_EXPO = 5;
function expoEase(t) {
  return (1 - Math.exp(-MARK_EXPO * t)) / (1 - Math.exp(-MARK_EXPO));
}
// "#rrggbb" a..b at t (0..1), as an rgb() string.
function blendColor(a, b, t) {
  const start = parseInt(a.slice(1), 16), end = parseInt(b.slice(1), 16);
  return `rgb(${colorChannel(start, end, 16, t)},${colorChannel(start, end, 8, t)},${colorChannel(start, end, 0, t)})`;
}

function colorChannel(a, b, shift, t) {
  const from = a >> shift & 255, to = b >> shift & 255;
  return Math.round(from + (to - from) * t);
}

// Damage number font sizes (CSS px): at the start and at the end. A number
// rises NUMBER_RISE px, fast then slowing (exponential ease-out, rate
// NUMBER_RISE_EXPO).
const NUMBER_START_PX = 33, NUMBER_PX = 16, NUMBER_RISE = 34, NUMBER_RISE_EXPO = 5;
const NUMBER_FONT = `400 ${NUMBER_START_PX}px ${INK.numberFont}`;
const FEEDBACK_FONT = `700 ${NUMBER_START_PX}px ${INK.font}`;
const PELLET_FONT = `700 11px ${INK.font}`;
// An arm's colour by kind (hit, critical, kill) at t, its closing-in share: a
// critical holds white for the first 20% then blends to orange by the time it
// lands; a kill turns red half way in.
const ARM_COLORS = [
  () => INK.core,
  (t) => blendColor(INK.core, INK.weakPoint, Math.min(1, Math.max(0, (t - 0.2) / 0.8))),
  (t) => t < 0.5 ? INK.core : INK.kill,
  (t) => blendColor(INK.core, INK.kill, Math.min(1, Math.max(0, (t - 0.2) / 0.8))),
];

// One centred TPS X. Move the four cached arms, keeping their ink crisp.
const HIT = { kind: 4, life: .28, length: 11, width: 3.4, color: () => "#fff6ea" };
const WEAK = { kind: 5, life: .30, length: 14, width: 4.6, color: () => "#fdd371" };
const KILL = { kind: 6, life: .38, length: 16, width: 5, color: () => INK.kill };
// Clear the centre between automatic rounds. Keep the first hit and the
// finishing stamp legible for a player who immediately stops shooting.
const TAP = { ...HIT, life: .11, fade: .076, length: 8.5 };
const CRIT = { ...WEAK, life: .116, fade: .08, length: 11 };
const DANGER_SECONDS = .9, REBOUND_SECONDS = .29;
const ORIGIN = { x: 0, z: 0 };
const SAME_DIRECTION = Math.cos(Math.PI / 4);
export const COMPACT_SECONDS = KILL.life;
const compactStyle = m => m.killed ? KILL : m.weakPoint ? (m.burst ? CRIT : WEAK) : (m.burst ? TAP : HIT);
// Both layers use the same room check. A hit behind a closed door
// must not give itself away by dimming the crosshair.
export function sightContact(feedback) {
  if (!feedback.compactHit) return null;
  const visibility = feedback.combat.ai.playerVision?.visibility;
  let latest = null;
  for (let i = feedback.markers.length - 1; i >= 0; i--) {
    const m = feedback.markers[i];
    // Give a kill a short lead over a burst. Resolve simultaneous pellets
    // together and never bring an older kill back after the next X fades.
    if (m.age >= COMPACT_SECONDS || (latest && m.age > latest.age && m.age >= .14)) break;
    if (m.contactPosition && visibility && !visibility.isRoomVisible(m.contactPosition)) continue;
    if (m.killed) return m;
    if (!latest || (m.age === latest.age && m.weakPoint && !latest.weakPoint)) latest = m;
  }
  return latest && latest.age < compactStyle(latest).life ? latest : null;
}
const release = (age, style) => Math.max(0, Math.min(1, 1 - (style.life - age) / (style.fade ?? .14)));
const opacity = out => 1 - out * out * (3 - 2 * out);
// Bring the spread ticks back while the X is still legible.
export function sightWeight(m) {
  // Leave the diagonals alone at first. Eight equally bright strokes read as
  // an asterisk. The outer spread stays visible even during the first beat.
  return m ? opacity(release(m.age, compactStyle(m))) * (1 - .1 * Math.min(1, m.age / .14) ** 2) : 0;
}
function compactMark(ctx, scale, x, y, r, age, style) {
  const close = Math.max(0, 1 - age / (style.fade ? .055 : .094)), out = release(age, style);
  ctx.save();
  ctx.globalAlpha *= opacity(out);
  const gap = r + 2 + close * close * 10 + out * 2;
  for (let i = 0; i < 4; i++)
    stampArm(ctx, scale, x, y, Math.PI * (.25 + i * .5), gap, style.kind,
      style.length, style.width, 0, false, style.color);
  ctx.restore();
}

// Camera-relative, around the sightline. The player's feet can be off screen
// with the shoulder camera. Keep the bearing at impact, never follow the actor.
function drawIncoming(feedback, ctx, ui) {
  let frame;
  for (const arc of feedback.incoming) {
    if (arc.age >= DANGER_SECONDS) continue;
    frame ??= feedback.combat.view.render.worldUI.current();
    const angle = viewportBearing(frame, ORIGIN, arc);
    // A diagonal shot used to cover the reload key at 720p. Reserve its
    // corners even between reloads so turning can't make a bearing jump.
    const room = Math.min(frame.width, frame.height) / ui;
    const radius = Math.min(room / 3, Math.max(MAGAZINE_CLEARANCE, .125 * frame.height / ui))
      + 7 * Math.max(0, 1 - arc.age / .1) ** 2;
    const x = frame.width / (2 * ui) + Math.sin(angle) * radius;
    const y = frame.height / (2 * ui) - Math.cos(angle) * radius;
    const fade = Math.max(0, (arc.age - .34) / (DANGER_SECONDS - .34));
    ctx.save();
    ctx.globalAlpha *= opacity(fade);
    stampIncoming(ctx, feedback.drawScale, x, y, angle, arc.weight);
    ctx.restore();
  }
}

function drawRebound(feedback, ctx, contact, ui) {
  const { bounce, combat } = feedback, target = bounce.target;
  // Pellets can both hit and bounce in the same volley. The real damage wins.
  if (!target?.alive || !target.visibleToPlayer || (contact && contact.age <= bounce.age)) return;
  const at = feedback.point(bounce.point);
  if (!at.visible || Math.abs(at.ndcX) > 1 || Math.abs(at.ndcY) > 1) return;
  if (!combat.ai.marks.clear(bounce.point.x, bounce.point.y, bounce.point.z)) return;
  const t = bounce.age / REBOUND_SECONDS;
  ctx.save();
  ctx.globalAlpha *= opacity(Math.max(0, (t - .5) * 2));
  // Sit outside the plate impact. Leave the dot and threat behind it visible.
  // Lock the side on first draw so recoil can't flip a single impact.
  const side = bounce.side ||= at.ndcX > .85 || (at.ndcX > -.85 && at.x < combat.aim.screen.x / ui - 8) ? -1 : 1;
  // At arm's length the muzzle can hit the foot of the shield even
  // with the sight on its rim. Keep the cue clear of the two HUD rows.
  const frame = combat.view.render.worldUI.current();
  const height = frame.height / ui, width = frame.width / ui;
  const edge = Math.min(height * .14, 96);
  // Glance up and out of the plate in the first tenth, then lose height.
  const lift = expoEase(Math.min(1, t * 1.7));
  const x = Math.max(17, Math.min(width - 17, at.x + side * (28 + 10 * lift + 5 * t)));
  const y = Math.max(17, Math.min(height - edge, at.y - 10 - 15 * lift + 17 * t * t));
  stampRebound(ctx, feedback.drawScale, x, y, side);
  ctx.restore();
}

export const combatHitsDrawMethods = {
  noteIncoming(from, amount) {
    const player = this.combat.player.position;
    const x = from.x - player.x, z = from.z - player.z;
    if (!Number.isFinite(x) || !Number.isFinite(z) || (!x && !z)) return;
    const angle = Math.atan2(x, z);
    let slot = this.incoming[0], same = false;
    for (const arc of this.incoming) {
      if (arc.age < DANGER_SECONDS && Math.cos(angle - arc.angle) >= SAME_DIRECTION) {
        // A burst refreshes one direction. Merge sectors straddling its new bearing.
        if (same) arc.age = Infinity;
        else { slot = arc; same = true; }
      } else if (!same && arc.age > slot.age) slot = arc;
    }
    const damage = amount / this.combat.vitals.maxHealth;
    slot.weight = Math.min(1, 3 * damage + (same && slot.age < .26 ? slot.weight : 0));
    slot.x = x; slot.z = z; slot.angle = angle; slot.age = 0;
  },
  rebound(point, target) {
    this.bounce.point.copy(point);
    this.bounce.target = target;
    this.bounce.side = 0;
    this.bounce.age = 0;
  },
  ageContacts(dt) {
    for (const arc of this.incoming) if (arc.age < DANGER_SECONDS) arc.age += dt;
    if (this.bounce.target && (this.bounce.age += dt) >= REBOUND_SECONDS) this.bounce.target = null;
  },
  // A critical's glowing arms (shadowBlur on their stamps), almost
  // transparent: the layer's warm (OVERLAY_LAYERS).
  warmHits(ctx) {
    const alpha = ctx.globalAlpha;
    ctx.globalAlpha = 0.02;
    if (this.compactHit) {
      const k = this.drawScale ?? 1;
      for (const style of [HIT, WEAK, KILL, TAP, CRIT]) compactMark(ctx, k, 90, 90, 10, 0, style);
      ctx.save();
      stampIncoming(ctx, k, 110, 90, .1, 1);
      ctx.restore();
      stampRebound(ctx, k, 110, 90, 1);
    }
    for (const kind of [1, 3])
      stampArm(ctx, this.drawScale ?? 1, 80 + kind * 40, 120, Math.PI / 4, 8, kind, 16, 3.6, 1, true, ARM_COLORS[kind]);
    ctx.globalAlpha = alpha;
  },
  drawHits(ctx) {
    const c = this.combat, ui = uiScale();
    const roomVisibility = c.ai.playerVision?.visibility;
    if (this.compactHit) {
      const m = sightContact(this);
      if (this.incoming) drawIncoming(this, ctx, ui);
      if (this.bounce?.target) drawRebound(this, ctx, m, ui);
      if (m) {
        const aim = c.aim, gap = Math.max(9, Math.min(15, (m.aimRadius ?? aim.displayedRadius) / ui + 2));
        compactMark(ctx, this.drawScale ?? 1, aim.screen.x / ui, aim.screen.y / ui, gap, m.age, compactStyle(m));
      }
    } else for (const m of this.markers) {
      // Room permission is finalized before draw, including on a lethal hit.
      if (m.contactPosition && roomVisibility &&
          !roomVisibility.isRoomVisible(m.contactPosition)) continue;
      // Both ways exponential: fast first, slowing as it goes (normalised so
      // each phase ends exactly on time).
      const inT = Math.min(1, m.age / MARK_IN),
        out = Math.max(0, (m.age - MARK_IN) / MARK_OUT),
        spread = m.age < MARK_IN ? 1 - expoEase(inT) : expoEase(out);
      const scale = MARK_REST + (MARK_WIDE - MARK_REST) * spread;
      ctx.save();
      // The crosshair's radius and position are screen pixels: over the UI scale.
      const aim = c.aim, markerRadius = Math.max(6,
        Math.min(m.aimRadius ?? aim.displayedRadius, MARK_MAX_RADIUS * innerHeight / DUCKOV_CANVAS_HEIGHT)) / ui;
      // Drawn on the crosshair (the mouse) as it is now, off centre by its
      // random spot (a share of the crosshair's inner circle).
      ctx.translate(aim.screen.x / ui + m.spot.x * markerRadius, aim.screen.y / ui + m.spot.y * markerRadius);
      ctx.globalAlpha = 1 - out;
      ctx.shadowBlur = 0;
      ctx.lineCap = "square";
      const r = markerRadius * scale,
        length = (m.killed ? 22 : m.weakPoint ? 18 : 15) * (1 + 0.25 * spread),
        width = m.killed ? 4.4 : m.weakPoint ? 3.8 : 3.6,
        // While closing in every X starts at the crosshair roll the shot
        // kicked in, swings to the same angle the other way, then settles
        // at 45; it slides out at 45.
        twist = m.age >= MARK_IN ? 0
          : inT < 0.5 ? m.roll * (1 - 4 * inT) : -m.roll * (2 - 2 * inT);
      // A critical's arms are two parallel bars with a warm glow. Each arm is a
      // stamp (aim-stamps.js) in its colour step, never a path on the overlay.
      const kind = m.weakPoint ? (m.killed ? 3 : 1) : m.killed ? 2 : 0, glow = m.weakPoint && inT > 0.2;
      for (let i = 0; i < 4; i++)
        stampArm(ctx, this.drawScale ?? 1, 0, 0, Math.PI / 4 + twist + (i * Math.PI) / 2, r, kind, length, width, kind ? inT : 0, glow, ARM_COLORS[kind]);
      ctx.restore();
    }
    for (const n of this.numbers) {
      if (n.enemy && (!n.enemy.visibleToPlayer || c.ai.marks.covered(n.enemy))) continue;
      const q = this.point(n.position, 2.55, n.enemy?.model),
        t = n.age / 0.95;
      if (!q.visible) continue; // behind the camera: its projection is mirrored
      ctx.save();
      ctx.globalAlpha = Math.min(1, (1 - t) * 2);
      // Every number starts large and shrinks to the normal size over its
      // life (design 2026-10-25/26).
      const rise = (1 - Math.exp(-NUMBER_RISE_EXPO * t)) / (1 - Math.exp(-NUMBER_RISE_EXPO)),
        nx = q.x + n.drift * rise, ny = q.y - NUMBER_RISE * rise;
      // Weak point hits are white, full-stack burn ticks orange, the rest cream.
      const size = Math.round(NUMBER_START_PX + (NUMBER_PX - NUMBER_START_PX) * t);
      this.drawNumber(ctx, n, nx, ny, size);
      ctx.restore();
    }
  },
  drawNumber(ctx, number, x, y, size) {
    const k = this.drawScale, { canvas, ctx: o } = number, version = fontsVersion();
    const font = typeof number.amount === "number" ? NUMBER_FONT : FEEDBACK_FONT;
    const ax = canvas.width / 2, ay = canvas.height / 2, aspect = Math.min(k, 3);
    if (number.renderLabel !== number.label || number.renderPellets !== number.pelletLabel ||
        number.renderColor !== number.color || number.renderScale !== aspect ||
        number.renderVersion !== version) {
      o.resetTransform();
      o.clearRect(0, 0, canvas.width, canvas.height);
      o.setTransform(aspect, 0, 0, aspect, ax, ay);
      o.textAlign = "center";
      o.textBaseline = "alphabetic";
      o.font = font;
      inkText(o, number.label, 0, 0, number.color, 3.6);
      if (number.pelletLabel) {
        o.font = PELLET_FONT;
        // Store the fixed-size caption below the number's bitmap.
        inkText(o, number.pelletLabel, 0, (ay - 8 * aspect) / aspect, "#f4eed6", 3);
      }
      number.renderLabel = number.label;
      number.renderPellets = number.pelletLabel;
      number.renderColor = number.color;
      number.renderScale = aspect;
      number.renderVersion = version;
      markPainted(canvas);
    }
    const scale = k / aspect, numberScale = scale * size / NUMBER_START_PX;
    const halfWidth = Math.min(ax, Math.ceil((number.label.length * NUMBER_START_PX / 2 + 6) * aspect));
    const top = Math.min(ay, Math.ceil((NUMBER_START_PX + 5) * aspect));
    const bottom = Math.min(ay, Math.ceil((NUMBER_START_PX * 0.3 + 5) * aspect));
    const width = halfWidth * 2, height = top + bottom;
    const px = Math.round(x * k), py = Math.round(y * k);
    ctx.resetTransform();
    ctx.drawImage(canvas, ax - halfWidth, ay - top, width, height,
      px - halfWidth * numberScale, py - top * numberScale, width * numberScale, height * numberScale);
    if (number.pelletLabel) {
      const half = Math.min(ax, Math.ceil((number.pelletLabel.length * 11 / 2 + 6) * aspect));
      const captionHeight = Math.ceil(23 * aspect);
      ctx.drawImage(canvas, ax - half, canvas.height - captionHeight, half * 2, captionHeight,
        px - half * scale, py + 23 * k - captionHeight * scale, half * 2 * scale, captionHeight * scale);
    }
  },
};
