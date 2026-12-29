// CombatFeedback methods: drawing the overlay - health bars, loot markers and
// the interaction pill (hit X marks and damage numbers: combat-hits-draw.js).
import { drawStaminaRing } from "../game/stamina-ring.js";
import { uiScale } from "../game/ui-scale.js";
import { SHIELD } from "../../rules/combat/holtzman-rules.js";
import { actionKey } from "../../rules/settings/settings.js";
import { sphereDistance } from "../../engine/areas.js";
import { stampRing, stampMark, stampPill, stampWheel, stampMagazine, MAGAZINE_Y } from "./overlay-stamps.js";
import { stampCapsule, stampStamina, stampCover, stampSight } from "./aim-stamps.js";
import { sightContact, sightWeight } from "./combat-hits-draw.js";
import { personalGunSeat } from "../../rules/game/vehicle-drive.js";

const POP_SECONDS = 0.26, POP_BACK = 2.4;
const TPS_PILL = 1.32, TPS_ROW = 40, TPS_MARGIN = 24;
function magazineCue(c) {
  if (!c.input.active || c.input.uiBlocked || c.grenades?.reticleShown ||
      c.player.inventoryOpen || (c.player.vehicle && !personalGunSeat(c.player))) return null;
  const active = c.active?.runtime, off = c.offhand?.runtime;
  const rt = off?.reloadShown && !active?.reloadShown ? off : active;
  return rt && !rt.rules.quietReload && (rt.reloadShown || (rt.dry && rt.shotAge < .9)) ? rt : null;
}
// A projected point may still be outside the viewport or behind a wall.
// Stop the visibility test just short of the handle or container itself.
function markerVisible(feedback, at, s) {
  if (!s.visible || !feedback.selfOnHud) return s.visible;
  if (Math.abs(s.ndcX) > 1 || Math.abs(s.ndcY) > 1) return false;
  const c = feedback.combat, eye = c.view.render.camera.position;
  const distance = sphereDistance(eye, at);
  if (distance <= .18) return true;
  at.lerp(eye, .18 / distance);
  return c.ai.marks.clear(at.x, at.y, at.z);
}
// Scales what follows about the pill's left middle.
function popAround(ctx, x, y, scale) {
  if (scale === 1) return;
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.translate(-x, -y);
}

const RADII = [0, 0, 0, 0];
const NO_ENEMIES = Object.freeze([]);
// The overlay's layers, bottom first: [name, method, warm]. Each is its own
// canvas, repainted only when what it draws changes (engine/ui/canvas-layers.js);
// the order is the old single canvas's drawing order. warm draws, faintly
// under the loading screen, the glows its layer will draw: Chrome compiles
// the 2D canvas's shadow (shadowBlur) pipelines at the first one, a ~37 ms
// frame as the first bars showed at a raid's start (7900 GRE, 2026-11-29).
export const OVERLAY_LAYERS = Object.freeze([
  ["bars", "drawBars", "warmBars"], // overhead health bars, stamina ring
  ["markers", "drawLootMarkers"], // loot rings, interaction pills, exit prompt
  ["aim", "drawAim", "warmAim"], // crosshair, ammo gauges, distance
  ["hits", "drawHits", "warmHits"], // hit X, damage numbers
]);

// A bar's lost health (user, 2026-11-01): the span lost turns white and pops
// out to LOST_POP times its height (its width stays), settles in
// LOST_SETTLE s, holds LOST_HOLD s, then the white drains down to the health
// left over LOST_DRAIN s.
const LOST_POP = 2, LOST_SETTLE = 0.12, LOST_HOLD = 0.16, LOST_DRAIN = 0.4;
export const CHUNK_SECONDS = LOST_SETTLE + LOST_HOLD + LOST_DRAIN;
// How far the lost span pops out now (LOST_POP settling to 1).
export function lostPop(record) {
  const settle = Math.min(1, record.age / LOST_SETTLE);
  return LOST_POP - (LOST_POP - 1) * (1 - (1 - settle) ** 2);
}
// Where the white drain stands now, in health.
function trailAt(age, value, trail) {
  const t = (age - LOST_SETTLE - LOST_HOLD) / LOST_DRAIN;
  if (t <= 0) return trail;
  if (t >= 1) return value;
  return value + (trail - value) * (1 - t) ** 2;
}
export function lostTrail(record) { return trailAt(record.age, record.value, record.trail); }
// A heal fills like a loss drains, without the pop (user, 2026-11-01): the
// span gained shows white, holds, then the red rises into it on the same
// timing. Where the red stands now, in health.
export function healShown(record) {
  if (record.healFrom == null) return record.value;
  return trailAt(record.healAge, record.value, record.healFrom);
}

function lostOn(bar, from, to, max) { return (to - from) * max > 0.05 && bar.age < CHUNK_SECONDS; }

function fillSpan(ctx, left, width, to, top, bottom) {
  if (to <= 0) return;
  const w = width * to, h = bottom - top;
  RADII[1] = RADII[2] = Math.min(h / 2, w);
  ctx.beginPath();
  ctx.roundRect(left, top, w, h, RADII);
  ctx.fill();
}

// A bar's whole picture (its frame fill, rows and white edge) is one cached
// layer (bar-layers.js), drawn with one image per bar each frame: the frame
// and edge drawn on the overlay for every bar every frame were most of the
// overlay's cost with a squad in view. The margin round the frame holds the
// edge (2 units wide outside it) and its antialiasing, in whole pixels so the
// picture keeps the phase it had against the screen's pixels.
const barMargin = k => Math.ceil(3 * k);
function paintBar(ctx, state) {
  const [width, k, top, charge, shieldLost, preview, lost, healed, fraction] = state;
  const left = -width / 2, shield = top === -9, healthTop = shield ? -3 : top, margin = barMargin(k);
  ctx.setTransform(k, 0, 0, k, margin - left * k, margin - top * k);
  if (shieldLost >= 0) {
    ctx.fillStyle = "#fff";
    fillSpan(ctx, left, width, shieldLost, top, healthTop);
  }
  if (charge > 0) {
    ctx.shadowColor = ctx.fillStyle = "#9eebf2";
    ctx.shadowBlur = 4 * k;
    fillSpan(ctx, left, width, charge, top, healthTop);
    ctx.shadowBlur = 0;
  }
  if (preview >= 0) {
    ctx.fillStyle = "#71ed9440";
    fillSpan(ctx, left, width, preview, healthTop, 4);
  }
  if (lost >= 0) {
    ctx.fillStyle = "#fff";
    fillSpan(ctx, left, width, lost, healthTop, 4);
  }
  if (healed >= 0) {
    ctx.shadowColor = "#71ed94";
    ctx.shadowBlur = 4 * k;
    ctx.fillStyle = "#71ed9499";
    fillSpan(ctx, left, width, healed, healthTop, 4);
  }
  ctx.shadowColor = "#fb624d";
  ctx.shadowBlur = lost >= 0 ? 0 : 4 * k;
  ctx.fillStyle = "#ff6357";
  fillSpan(ctx, left, width, fraction, healthTop, 4);
  ctx.shadowBlur = 0;
  if (shield) {
    ctx.fillStyle = "#ffffffdd";
    ctx.fillRect(left, healthTop - 0.5, width, 1);
  }
  ctx.globalCompositeOperation = "destination-in";
  ctx.beginPath();
  ctx.roundRect(left, top, width, 4 - top, 5);
  ctx.fill();
  // The frame's fill under the rows (as the overlay drew it first, below them).
  ctx.globalCompositeOperation = "destination-over";
  ctx.fillStyle = "#10171ddd";
  ctx.fill();
  ctx.globalCompositeOperation = "source-over";
  // Every overhead bar (player and enemies) has a 2 px white edge, drawn
  // last so the fill's glow never covers it.
  ctx.strokeStyle = "#ffffffdd";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(left - 1, top - 1, width + 2, 6 - top, 6);
  ctx.stroke();
}
const barLayerWidth = state => Math.ceil(state[0] * state[1]) + 2 * barMargin(state[1]);
const barLayerHeight = state => Math.ceil((4 - state[2]) * state[1]) + 2 * barMargin(state[1]);
// [width, k (the scale, set when warmed), top, charge, shieldLost, preview, lost, healed, fraction]
const WARM_BARS = [[82, 1, -9, 0.4, -1, -1, -1, 0.8, 0.6], [54, 1, 0, 0, -1, 0.9, -1, -1, 0.5]];

// The lost span's white pop: a capsule stamp (aim-stamps.js), not a path.
function popOut(ctx, left, width, from, to, top, bottom, bar, scale) {
  const pop = lostPop(bar);
  if (from <= 0 || pop <= 1.01) return;
  const half = (bottom - top) / 2 * (1 + 2 * (pop - 1)), mid = (top + bottom) / 2, x0 = left + width * from;
  ctx.globalAlpha = 1 / pop ** 2;
  stampCapsule(ctx, scale, x0, x0 + Math.max(2 * half, width * (to - from)), mid - half, mid + half);
  ctx.globalAlpha = 1;
}

export const combatFeedbackDrawMethods = {
  bar(ctx, x, y, width, value, max, record, player = false) {
    // One sharp tilt and return per hit, never a damped repeating wobble.
    const age = Math.max(0, record.age),
      attack = 0.035,
      duration = 0.19,
      impulse = age < attack
        ? 1 - (1 - age / attack) ** 2
        : Math.max(0, 1 - (age - attack) / (duration - attack)) ** 2;
    // translate(x, y), rotate, scale(scale) over the overlay's units, as one
    // transform (put back to the units' at the end).
    const turn = impulse * 0.18 * record.sign, scale = 1 + impulse * 0.14, unit = this.drawScale;
    const cs = Math.cos(turn) * scale * unit, sn = Math.sin(turn) * scale * unit;
    // At rest the bar's picture lands on whole pixels (its edge stays as
    // sharp as it was painted); tilting on a hit it moves freely.
    const shielded = player && this.combat.shield?.carried(), rest = impulse === 0,
      offX = -width / 2 * unit, offY = (shielded ? -9 : -4) * unit;
    ctx.setTransform(cs, sn, -sn, cs,
      rest ? Math.round(x * unit + offX) - offX : x * unit, rest ? Math.round(y * unit + offY) - offY : y * unit);
    // The field's charge sits on top of the health in one frame (StarCraft).
    // The rows fill the frame edge to edge (user, 2026-11-01).
    const shield = shielded, top = shield ? -9 : -4,
      left = -width / 2, healthTop = shield ? -3 : top;
    const healed = Math.max(0, Math.min(1, value / max)),
      fraction = Math.max(0, Math.min(1, healShown(record) / max)),
      lost = Math.max(fraction, Math.min(1, lostTrail(record) / max));
    const charge = shield ? Math.max(0, Math.min(1, shield.charge / SHIELD.max)) : 0,
      shieldBar = this.shieldBar,
      shieldLost = shield ? Math.max(charge, Math.min(1, lostTrail(shieldBar) / SHIELD.max)) : 0;
    // Every layer runs from the frame's left end, its own end round (flatter
    // once narrow): the field's charge; the pending heal, the lost white, the
    // heal coming in and the red on top. They are drawn apart and the frame's
    // shape cuts them all at once, so no white fringes where edges meet
    // (user, 2026-11-01).
    const healing = player ? this.combat.vitals.healingPreview : 0,
      preview = Math.min(1, (value + healing) / max);
    const shieldLostOn = shield && lostOn(shieldBar, charge, shieldLost, max),
      healthLostOn = lostOn(record, fraction, lost, max),
      healIn = (healed - fraction) * max > 0.05;
    const k = this.drawScale * scale;
    const state = this.barPaintState;
    state[0] = width; state[1] = k; state[2] = top; state[3] = charge;
    state[4] = shieldLostOn ? shieldLost : -1; state[5] = healing > 0 ? preview : -1;
    state[6] = healthLostOn ? lost : -1; state[7] = healIn ? healed : -1; state[8] = fraction;
    const layer = this.barLayers.take(state, paintBar, barLayerWidth(state), barLayerHeight(state));
    const margin = barMargin(k) / k;
    ctx.drawImage(layer.canvas, 0, 0, layer.width, layer.height, left - margin, top - margin, layer.width / k, layer.height / k);
    // A row's lost span turns white and pops out of the frame to LOST_POP
    // times its height while it settles, over the bar (nothing hides it),
    // both ends half circles; the bigger the pop, the fainter
    // (user, 2026-11-01).
    if (healthLostOn || shieldLostOn) {
      ctx.save();
      if (healthLostOn) popOut(ctx, left, width, fraction, lost, healthTop, 4, record, this.drawScale);
      if (shieldLostOn) popOut(ctx, left, width, charge, shieldLost, top, healthTop, shieldBar, this.drawScale);
      ctx.restore();
    }
    ctx.setTransform(unit, 0, 0, unit, 0, 0);
  },
  // A bar's glowing spans (charge, heal coming in, the red) and the stamina
  // ring's, painted as a fight paints them and drawn almost transparent.
  warmBars(ctx) {
    const k = this.drawScale ?? 1, alpha = ctx.globalAlpha;
    ctx.globalAlpha = 0.02;
    for (const [i, state] of WARM_BARS.entries()) {
      const barState = this.barPaintState;
      barState.set(state);
      barState[1] = k;
      const layer = this.barLayers.take(barState, paintBar, barLayerWidth(barState), barLayerHeight(barState));
      ctx.drawImage(layer.canvas, 0, 0, layer.width, layer.height, 40, 40 + i * 20, layer.width / k, layer.height / k);
    }
    for (let color = 0; color < 3; color++) stampStamina(ctx, k, 140 + color * 40, 40, 0.5, color);
    ctx.globalAlpha = alpha;
  },
  // Sizes the layers and draws them; each repaints only when its own
  // drawing changed (OVERLAY_LAYERS).
  draw() {
    const dpr = Math.min(devicePixelRatio, 2);
    // Drawn in overlay units (screen pixels over the UI scale, see point()),
    // so pills, bars and numbers grow with the window like the HUD.
    this.drawScale = dpr * uiScale();
    this.layers.frame(innerWidth * dpr, innerHeight * dpr, this.drawScale);
  },
  drawBars(ctx) {
    const c = this.combat;
    // overheadBars false (the third-person rig): no bar over an enemy either.
    for (const e of this.overheadBars === false ? NO_ENEMIES : c.ai.enemies) {
      if (!e.alive || !e.visibleToPlayer || e.profile.bare) continue;
      let b = this.bars.get(e.id);
      if (!b) {
        b = this.flashes.get(e.root)?.bar;
        if (!b) continue;
        b.value = b.trail = e.health;
        b.age = 10; b.sign = 1;
        this.bars.set(e.id, b);
      }
      b.value = e.health;
      const p = this.point(e.root.position, 2.14, e.model);
      // Not over an enemy whose body a wall hides from the camera (actor-marks.js).
      if (p.visible && !c.ai.marks.covered(e))
        this.bar(
          ctx,
          p.x,
          p.y,
          e.profile.named ? 82 : 54,
          e.health,
          e.profile.health,
          b,
        );
    }
    if (this.selfOnHud) return; // Third person: on the HUD (drawStaminaHud).
    // Hidden (inside a shut reinforcement pod): no bar or ring over an empty spot.
    if (!c.player.root.visible) return;
    const p = this.point(c.player.root.position, 2.2);
    this.bar(ctx, p.x, p.y, 64, c.vitals.health, c.vitals.maxHealth, this.playerBar, true);
    drawStaminaRing(ctx, c.player, this.point(c.player.root.position, 0.1), this.drawScale ?? 1);
  },
  warmAim(ctx) {
    if (!this.compactHit) return;
    const k = this.drawScale ?? 1, alpha = ctx.globalAlpha;
    ctx.globalAlpha = .02;
    stampCover(ctx, k, 80, 50);
    stampSight(ctx, k, 80, 40, false);
    stampSight(ctx, k, 80, 40, true);
    stampMagazine(ctx, k, 95, 80, actionKey("cancel"), .5, 8, 2);
    stampMagazine(ctx, k, 95, 80, actionKey("reload"), -1);
    stampMagazine(ctx, k, 95, 80, "", -1);
    ctx.globalAlpha = alpha;
  },
  drawAim(ctx) {
    const c = this.combat, rt = this.compactHit && magazineCue(c);
    c.aim.draw(ctx, this.drawScale, sightWeight(sightContact(this)), !!rt);
    // A reload can start at the hip, where there's no sight. Don't borrow
    // the aim point or turn the progress strip into an aiming aid.
    if (!rt) return;
    const loading = rt.reloadShown;
    const key = loading ? actionKey("cancel") : rt.instance.reserve > 0 ? actionKey("reload") : "";
    const progress = loading ? Math.min(1, Math.max(0, 1 - rt.reloadRemaining / Math.max(.001, rt.reloadDuration))) : -1;
    const ui = uiScale();
    ctx.save();
    stampMagazine(ctx, this.drawScale, innerWidth / (2 * ui), innerHeight / (2 * ui) + MAGAZINE_Y, key, progress,
      rt.rules.perShell ? rt.rules.capacity : 0, rt.instance.rounds);
    ctx.restore();
  },
  // Duckov-style loot markers: every non-empty container in a visible room
  // within 14 m gets a target (pulsing outer ring, small dot); the current F
  // target (loot or door) gets a large white dot and a "name [F]" pill.
  drawLootMarkers(ctx) {
    const c = this.combat, p = c.player.root.position, world = c.ai.world,
      focus = this.focus, pulse = 0.5 + 0.5 * Math.sin(performance.now() / 260);
    const at = this.lootPoint, stack = focus?.stack,
      // A pill springs out where it first shows or moves to another target,
      // not while the camera pans; turning the wheel springs only the pick.
      focusPop = this.selfOnHud ? 1 : this.popScale(this.focusPop, stack?.at ?? focus, stack ? null : focus?.id),
      pickPop = this.selfOnHud ? 1 : this.popScale(this.pickPop, stack?.at, stack?.pick),
      m = this.missionMark, missionPop = this.selfOnHud ? 1 : this.popScale(this.missionPop, m);
    // seen: a container already opened (not a loose item) gets a check in its ring (user
    // 2026-11-07); it can still be opened and searched.
    let focusDrawn = false;
    const containers = c.session.raid?.containers;
    for (const key in containers) {
      const k = containers[key];
      if (!k.grid || !Number.isFinite(k.x)) continue;
      const focused = focus?.id === (k.id ?? key);
      focusDrawn ||= focused;
      // An emptied container loses its idle ring but still shows its F pill.
      if (k.searched && !k.grid.entries.length && !focused) continue;
      // Idle rings show by distance alone: twice the near-sight circle.
      if (!focused && Math.hypot(k.x - p.x, k.z - p.z) > 2 * (c.ai.playerVision?.near ?? 5.4)) continue;
      this.lootMark(ctx, pulse, k.x, focused ? focus.y : k.y, k.z, focused, focused && !stack ? focus.label : "", actionKey("interact"), focusPop, Boolean(k.searched && !k.dropped));
    }
    // Nearby work points use the very same white ring and line of sight
    // as loose items. The selected F prompt takes over within arm's reach.
    if (this.workPoints) for (const point of this.workPoints)
      if (point.indicate) this.lootMark(ctx, pulse, point.x, point.y, point.z, false);
    // Doors and other targets that are not containers (shelter stations).
    if (focus && !focusDrawn) this.lootMark(ctx, pulse, focus.x, focus.y, focus.z, true, stack ? "" : focus.label, actionKey("interact"), focusPop);
    // Several interactions in reach: their labels stacked at the first, the
    // picked one lit with its key (the wheel picks).
    if (stack) {
      const { at: a, marks, pick } = stack;
      at.set(a.x, a.y ?? world.floorAt(a.x, a.z).y + .7, a.z);
      const s = this.point(at);
      const row = this.selfOnHud ? TPS_ROW : 30;
      let y = s.y;
      if (this.selfOnHud) {
        const bottom = this.layers.height / this.drawScale - TPS_MARGIN;
        const lo = TPS_MARGIN + pick * row, hi = bottom - (marks.length - pick - 1) * row;
        y = lo <= hi ? Math.max(lo, Math.min(hi, y)) : Math.max(TPS_MARGIN, Math.min(bottom, y));
      }
      if (markerVisible(this, at, s)) for (let i = 0; i < marks.length; i++) {
        const label = marks[i].label;
        ctx.save();
        popAround(ctx, s.x + 14, s.y, focusPop);
        if (i === pick && focusPop === 1) popAround(ctx, s.x + 14, s.y + (i - pick) * 30, pickPop);
        ctx.globalAlpha = i === pick ? 1 : 0.55;
        const cy = y + (i - pick) * row,
          right = this.drawPill(ctx, s.x + 14, cy, label, i === pick ? actionKey("interact") : "", true);
        if (i === pick && marks.length > 1) stampWheel(ctx, this.drawScale ?? 1, right + 5, cy - 11);
        ctx.restore();
      }
    }
    // Exit/objective prompt ("T · 야영지 귀환") at its world point.
    if (m) this.lootMark(ctx, pulse, m.x, m.y == null ? null : m.y + .7, m.z, true, m.label, m.key, missionPop);
  },
  lootMark(ctx, pulse, x, y, z, focused, label, key, pop, seen = false) {
    const at = this.lootPoint, world = this.combat.ai.world;
    at.set(x, y == null ? world.floorAt(x, z).y + .7 : focused ? y : y + .7, z);
    const s = this.point(at);
    // Close to a console its base can drop below the shoulder camera.
    // Keep that active command in reach without pinning distant targets.
    if (this.selfOnHud && focused && this.missionMark && (!s.visible || Math.abs(s.ndcY) > 1 || Math.abs(s.ndcX) > 1)) {
      this.drawPill(ctx, .5 * this.layers.width / this.drawScale, .57 * this.layers.height / this.drawScale, label, key);
      return;
    }
    if (!markerVisible(this, at, s)) return;
    ctx.save();
    ctx.shadowBlur = 0;
    // The ring and the mark inside are stamps (overlay-stamps.js): the pulse
    // picks the ring's baked radius and fades it.
    const scale = this.drawScale ?? 1, alpha = ctx.globalAlpha;
    ctx.globalAlpha = alpha * (focused ? 0.9 : 0.35 + pulse * 0.4);
    stampRing(ctx, scale, s.x, s.y, pulse);
    ctx.globalAlpha = alpha;
    stampMark(ctx, scale, s.x, s.y, focused, seen);
    if (focused && label) {
      popAround(ctx, s.x + 14, s.y, pop);
      const y = this.selfOnHud ? Math.max(TPS_MARGIN, Math.min(this.layers.height / scale - TPS_MARGIN, s.y)) : s.y;
      this.drawPill(ctx, s.x + 14, y, label, key);
    }
    ctx.restore();
  },
  // The pill's spring: 0.4 → about 1.1 → 1 over POP_SECONDS (an ease-out-back)
  // from the moment its key changes; no key (nothing shown) resets it.
  popScale(pop, point, key) {
    if (!point) { pop.active = false; return 1; }
    const { x, z } = point, now = performance.now();
    if (!pop.active || key !== pop.key || ((key == null || typeof key === "number") && (x !== pop.x || z !== pop.z))) {
      pop.active = true;
      pop.key = key;
      pop.x = x;
      pop.z = z;
      pop.at = now;
    }
    const t = Math.min(1, (now - pop.at) / 1000 / POP_SECONDS) - 1;
    return 0.4 + 0.6 * (1 + (POP_BACK + 1) * t ** 3 + POP_BACK * t ** 2);
  },
  // The interaction pill (a stamp, overlay-stamps.js); returns its right edge.
  drawPill(ctx, x0, cy, label, key, stack = false) {
    const scale = this.drawScale ?? 1;
    if (!this.selfOnHud) return stampPill(ctx, scale, x0, cy, label, key);
    return stampPill(ctx, scale, x0, cy, label, key, TPS_PILL, this.layers.width / scale - 8, stack);
  },
};
