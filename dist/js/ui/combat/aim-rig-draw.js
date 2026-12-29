// AimRig methods: drawing the crosshair - hip ticks and the sight marker,
// the grenade reticle, the reload ring, distance and the magazine gauges.
import { INK, fontsVersion, inkText } from "./hud-ink.js";
import { MAGAZINE_HALF, MAGAZINE_Y } from "./overlay-stamps.js";
import { ITEMS } from "../../content/inventory/items.js";
import { THROW_TWIST_SECONDS } from "../../rules/combat/grenades.js";
import { DRY_SHAKE } from "../../rules/simulation/weapon-rules.js";
import { uiScale } from "../game/ui-scale.js";
import { markPainted } from "../../engine/ui/draw-recorder.js";
import { stampTick, stampDot, stampRing, stampReload, stampGrenadeArc, stampGrenadeIcon, stampLanding, stampLine, stampSight, stampCover } from "./aim-stamps.js";

// Sight dot while aiming (CSS px): drawn at this radius and used as the
// weak point credit area (refreshWeakTargets).
import { SIGHT_DOT_RADIUS } from "../../rules/combat/aim-rig.js";
export { SIGHT_DOT_RADIUS };
// A gauge fired dry grows by this share and trembles this far (CSS px).
const EMPTY_EQUIPMENT = {};
const DISTANCE_FONT = `400 14px ${INK.numberFont}`;
const AMMO_FONT = `400 16px ${INK.numberFont}`;
const DRY_GROW = 0.4, DRY_JITTER = 3.75;
// A grenade throw's reticle grows by this share at the peak of its twist.
const THROW_SWELL = 0.2;
// Each shot also grows the ticks by this share about their midpoints; they
// shrink back as the spread returns (design 2026-10-25).
const SHOT_TICK_GROW = 0.4;
// A drawn weapon (rules.reticle "draw", the slingshot): hip fire has the
// usual four ticks; drawing shows "-  .  -" with the bars this far out (CSS
// px) and the spread as a ring at the crosshair radius closing in as she draws, never under DRAW_RING_MIN. Ammo and distance hold
// still beside the bars instead of riding the ring.
const DRAW_BAR_GAP = 16, DRAW_RING_MIN = 6;
// The landing mark shows from this far (CSS px) off the crosshair's centre.
const LANDING_GAP = 8;
// Held grenade: four ")" arcs this far out (CSS px), each this wide; pulling
// the pin (right mouse held: aiming) turns them 45 degrees to the left while they close
// in to GRENADE_PIN_RING.
const GRENADE_RING = 57.6, GRENADE_PIN_RING = 38.4, GRENADE_ARC = Math.PI / 3, GRENADE_PIN_TURN = -Math.PI / 4,
  GRENADE_THROW_TURN = Math.PI / 4;
// A third-person shooter's crosshair (rules crosshair.look "tps"; CSS px):
// four thin ticks this long and wide, their inner ends this far past the
// spread's edge. The centre stays clear for the muzzle obstruction cue.
const TPS_TICK = Object.freeze({ length: 7, width: 2.2, gap: 3 }), TPS_RELOADING = 0.45;

export const aimDrawMethods = {
  draw(ctx, k, contact = 0, magazine = false) {
    const { input, player, grenades } = this.combat;
    const throwing = grenades?.reticleShown;
    // Read the local button even while a worker or remote ADS pose catches up.
    if (this.view.crosshair?.aimOnly &&
        (input.uiBlocked || (!throwing && !(this.combat.browserInput ?? input).buttons.has(2)))) return;
    if (
      !input.active ||
      !input.pointer.inside ||
      player.dead ||
      player.inventoryOpen
    )
      return;
    // The overlay draws in UI units (combat-feedback-draw.js); the crosshair's
    // place and radius are screen pixels: over the UI scale.
    const ui = uiScale(), x = this.screen.x / ui,
      y = this.screen.y / ui,
      r = this.displayedRadius / ui,
      runtime = this.combat.active?.runtime;
    ctx.save();
    ctx.shadowBlur = 0;
    ctx.lineCap = "square";
    if (this.view.crosshair?.look === "tps") {
      if (throwing) this.drawGrenade(ctx, x, y, grenades, k);
      else this.drawTps(ctx, x, y, r, k, runtime?.reloadShown, contact, magazine);
      ctx.restore();
      return;
    }
    // Duckov hides the crosshair while reloading and shows a loading ring
    // with four corner dots lighting up clockwise.
    if (runtime?.reloadShown) {
      stampReload(ctx, k, x, y, 1 - Math.max(0, runtime.reloadRemaining) / Math.max(0.001, runtime.reloadDuration),
        Math.floor(performance.now() / 160) % 4);
      ctx.restore();
      return;
    }
    if (throwing) {
      this.drawGrenade(ctx, x, y, grenades, k);
      ctx.restore();
      return;
    }
    // Aiming down sights: Duckov's sight marker (left, right and bottom bars
    // around a green dot); hip fire and bare hands: four ticks.
    const aiming = this.ads > 0.5, drawn = aiming && runtime?.rules.reticle === "draw",
      // The drawn weapon's spread opens by its draw, not a shot step: no tick grow.
      grow = drawn ? 1 : 1 + SHOT_TICK_GROW * (this.kickPeak > 0 ? Math.min(1, this.spreadExtra() / this.kickPeak) : 0),
      half = 4 * grow, mid = drawn ? DRAW_BAR_GAP + half : r + 4;
    // Ticks, ring and dot are stamps (aim-stamps.js), never paths on the overlay.
    if (drawn) stampRing(ctx, k, x, y, Math.max(DRAW_RING_MIN, r));
    for (let i = 0; i < 4; i++) {
      if (aiming && i === 3) continue; // no top bar while aiming
      if (drawn && i % 2) continue; // the drawn weapon's two side bars only
      stampTick(ctx, k, x, y, (i * Math.PI) / 2 + (this.roll || 0), mid, grow, aiming);
    }
    // The sight dot belongs to aiming only; hip fire has no centre dot.
    if (this.ads > 0.15) {
      ctx.globalAlpha = aiming ? 1 : this.ads;
      stampDot(ctx, k, x, y, aiming);
    }
    ctx.globalAlpha = 1;
    if (this.landing?.shown) this.drawLanding(ctx, x, y, k);
    // Readouts hold still under fire: at the pointer without the recoil's
    // kick, still riding the crosshair's size (user, 2026-10-28).
    const rx = x - this.recoil.offset.x, ry = y - this.recoil.offset.y, readout = drawn ? mid + half : r;
    if (this.view.ammoLayer) this.drawAmmo(ctx, rx, ry, readout, k);
    if (this.view.distanceLayer) this.drawDistance(ctx, rx, ry, readout, k);
    ctx.restore();
  },
  // Something takes the shot short of the point of aim.
  drawLanding(ctx, x, y, k, tps = false) {
    const at = this.combat.feedback.point(this.landing);
    if (!at.visible) return;
    const gap = Math.hypot(at.x - x, at.y - y);
    if (tps) {
      // If cover meets the dot, put the stop just below. Never paint over it.
      if (gap < 14) stampCover(ctx, k, x, y + 12);
      else stampCover(ctx, k, at.x, at.y);
    } else if (gap > LANDING_GAP) stampLanding(ctx, k, at.x, at.y);
  },
  // As Helldivers 2, The Division or Gears: a dot at the centre and four
  // thin ticks round the cone the shots leave in (r), opening as the shots
  // bloom and closing as they settle; no rounds or distance by it, no twist.
  // Dimmed while reloading. Gold only when the firing line stops short.
  drawTps(ctx, x, y, r, k, reloading, contact = 0, magazine = false) {
    // Trade the four ticks for the contact X only where they overlap.
    // Wide spread, the centre dot and the stop bar stay readable.
    const alpha = reloading ? TPS_RELOADING : 1;
    ctx.globalAlpha = alpha * (1 - contact * Math.min(1, Math.max(0, (32 - r) / 12)));
    const mid = r + TPS_TICK.gap + TPS_TICK.length / 2;
    // Leave the moving sight on the actual shot. Only its lower spread
    // tick can run through the stationary reload strip as a burst recovers.
    const ui = uiScale(), under = magazine && Math.abs(x - innerWidth / (2 * ui)) < MAGAZINE_HALF &&
      Math.abs(y + mid - innerHeight / (2 * ui) - MAGAZINE_Y) < 18;
    if (ctx.globalAlpha > 0) for (let i = 0; i < 4; i++) {
      if (under && i === 1) continue;
      stampLine(ctx, k, x, y, (i * Math.PI) / 2, mid, TPS_TICK.length, TPS_TICK.width);
    }
    // The dim ticks indicate a busy weapon. Keep the small sight legible
    // over a bright target while the player lines up the next shot.
    ctx.globalAlpha = 1;
    stampSight(ctx, k, x, y, this.landing?.shown);
    if (this.landing?.shown) this.drawLanding(ctx, x, y, k, true);
  },
  // Held grenade: ")" arcs above, below and to each side, turning left once
  // the pin is pulled; a blast mark (or a flame for fire) in the middle. A
  // throw twists them GRENADE_THROW_TURN to the right and back, the ring
  // swelling up to THROW_SWELL larger at the turn's peak.
  drawGrenade(ctx, x, y, grenades, k) {
    const want = grenades.aiming ? GRENADE_PIN_TURN : 0, now = performance.now();
    const dt = Math.min(0.1, (now - (this.grenadeDrawnAt ?? now)) / 1000);
    this.grenadeDrawnAt = now;
    this.grenadeTurn = (this.grenadeTurn ?? 0) + (want - (this.grenadeTurn ?? 0)) * (1 - Math.exp(-dt * 25));
    const sinceThrow = (now - (grenades.thrownAt ?? -Infinity)) / 1000 / THROW_TWIST_SECONDS,
      swing = sinceThrow < 1 ? Math.sin(Math.PI * sinceThrow) : 0, twist = GRENADE_THROW_TURN * swing;
    const ring = (GRENADE_RING + (GRENADE_PIN_RING - GRENADE_RING) * (this.grenadeTurn / GRENADE_PIN_TURN)) * (1 + THROW_SWELL * swing);
    for (let i = 0; i < 4; i++)
      stampGrenadeArc(ctx, k, x, y, ring, GRENADE_ARC, (i * Math.PI) / 2 + this.grenadeTurn + twist);
    stampGrenadeIcon(ctx, k, x, y, ITEMS[grenades.held || grenades.thrownKind]?.throwable === "fire");
  },
  // Duckov AimMarker distance text: "NN M" beside the crosshair, coloured as
  // in AimMarker.cs: under 49.5% of range (full damage), within range (far
  // damage factor), beyond range (the bullet does not reach). Measured from
  // the player on the ground plane.
  drawDistance(ctx, x, y, r, k) {
    const player = this.combat.player.root.position, aim = this.sampleTarget(false),
      distance = Math.hypot(aim.x - player.x, aim.z - player.z),
      reach = this.combat.active?.runtime.rules.range * (this.reachShare ?? 1);
    const color = !reach || distance < reach * 0.495 ? INK.core : distance < reach ? INK.warn : INK.over;
    const at = (Math.PI * 3) / 4, lx = x + Math.cos(at) * (r + 10), ly = y + Math.sin(at) * (r + 10);
    // A small layer holds the label; it is repainted only when the text,
    // colour or scale changes, and placed on whole device pixels.
    const cache = this.view.distanceLayer, layer = cache.canvas, version = fontsVersion(), rounded = Math.round(distance * 10);
    const anchorX = layer.width - Math.round(4 * k), anchorY = Math.round(4 * k);
    if (cache.distance !== rounded || cache.color !== color || cache.k !== k || cache.font !== version) {
      const o = cache.ctx;
      o.resetTransform();
      o.clearRect(0, 0, layer.width, layer.height);
      o.setTransform(k, 0, 0, k, anchorX, anchorY);
      o.font = DISTANCE_FONT;
      o.textAlign = "right";
      o.textBaseline = "top";
      inkText(o, `${(rounded / 10).toFixed(1)} M`, 0, 0, color, 3);
      cache.distance = rounded; cache.color = color; cache.k = k; cache.font = version;
      markPainted(layer);
    }
    ctx.save();
    ctx.resetTransform();
    ctx.drawImage(layer, Math.round(lx * k) - anchorX, Math.round(ly * k) - anchorY);
    ctx.restore();
  },
  // Magazine gauges: two 30-degree arcs at about 5 o'clock just outside the
  // crosshair, inner = weapon slot 1, outer = slot 2 (akimbo: the count is
  // the pair's rounds together). Each empties from its
  // top end downward; while reloading the drawn weapon's arc refills from the
  // bottom with the reload progress. The drawn weapon's count sits just past
  // the top ends, centred across both arcs. Each arc has an ink rim. Fired
  // dry, a gauge's track turns see-through red,
  // grows by DRY_GROW and trembles DRY_JITTER px, easing out over
  // DRY_SHAKE.seconds.
  drawAmmo(ctx, x, y, r, k) {
    const c = this.combat, eq = c.session?.equipment ?? EMPTY_EQUIPMENT, cache = this.view.ammoLayer;
    const pair = c.offhand?.runtime && c.active?.runtime;
    const count = pair ? c.active.runtime.instance.rounds + c.offhand.runtime.instance.rounds : 0;
    const slots = cache.slots, version = fontsVersion();
    let any = false, animated = false, dirty = cache.r !== r || cache.k !== k || cache.font !== version || cache.join !== ctx.lineJoin;
    for (let i = 0; i < slots.length; i++) {
      const item = i === 0 ? (eq.support && c.active?.instance.id === eq.support.id ? eq.support : eq.primary) : eq.sidearm, weapon = item && c.weapons.get(item.id), rt = weapon?.runtime;
      const s = slots[i], shown = Boolean(rt?.instance), active = c.active === weapon;
      const rounds = rt?.instance?.rounds ?? 0, capacity = rt?.rules.capacity ?? 0;
      const reloading = Boolean(active && rt?.reloadShown), total = pair ? count : rounds;
      const dry = shown && rt.dryAge < DRY_SHAKE.seconds ? 1 - rt.dryAge / DRY_SHAKE.seconds : 0;
      dirty ||= s.shown !== shown || s.active !== active || s.rounds !== rounds || s.capacity !== capacity || s.count !== total || s.animated !== Boolean(dry || reloading);
      s.shown = shown; s.active = active; s.rounds = rounds; s.capacity = capacity; s.dry = dry;
      s.reloading = reloading; s.count = total; s.animated = Boolean(dry || reloading);
      s.reloaded = reloading ? 1 - Math.max(0, rt.reloadRemaining) / Math.max(0.001, rt.reloadDuration) : 0;
      any ||= shown; animated ||= s.animated;
    }
    if (!any) return;
    // Preserve the presentation's random cadence even while a settled layer is reused.
    for (const slot of slots) {
      slot.jitterX = Math.random() * 2 - 1;
      slot.jitterY = Math.random() * 2 - 1;
    }
    // Always painted on its own small canvas and stamped (never arcs on the
    // overlay): animated (fired dry, reloading) it repaints that canvas each
    // frame; a crosshair too wide for it grows it.
    const needed = Math.ceil((r + 48) * k), layer = cache.canvas;
    if (needed > layer.width / 2) { layer.width = layer.height = 2 * needed + 2; dirty = true; }
    const anchor = layer.width / 2;
    if (dirty || animated) {
      const o = cache.ctx;
      o.resetTransform();
      o.clearRect(0, 0, layer.width, layer.height);
      o.setTransform(k, 0, 0, k, anchor, anchor);
      o.lineJoin = ctx.lineJoin;
      this.paintAmmo(o, slots, r);
      cache.r = r; cache.k = k; cache.font = version; cache.join = ctx.lineJoin;
      markPainted(layer);
    }
    ctx.save();
    ctx.resetTransform();
    const edge = Math.min(anchor, needed + 1), start = anchor - edge, size = edge * 2;
    ctx.drawImage(layer, start, start, size, size, Math.round(x * k) - edge, Math.round(y * k) - edge, size, size);
    ctx.restore();
    ctx.lineCap = "butt";
    if ((slots[0].shown && slots[0].active) || (slots[1].shown && slots[1].active)) ctx.lineJoin = "round";
    ctx.globalAlpha = 1;
  },
  paintAmmo(ctx, slots, r) {
    const centre = Math.PI / 4 + Math.PI / 18, from = centre - Math.PI / 12, to = centre + Math.PI / 12;
    ctx.lineCap = "butt";
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i], dry = slot.dry;
      const grow = 1 + DRY_GROW * dry, span = (to - from) / 2 * grow,
          cx = slot.jitterX * DRY_JITTER * dry, cy = slot.jitterY * DRY_JITTER * dry,
          ring = r + 4 + i * 6, a0 = centre - span, a1 = centre + span;
        ctx.globalAlpha = slot.shown ? 1 : 0.5;
        // The see-through track, then an ink rim round its edge (sides and
        // ends), leaving the track itself see-through.
        const edge = 4.5 * grow / 2;
        ctx.beginPath();
        ctx.arc(cx, cy, ring, a0, a1);
        ctx.lineWidth = 4.5 * grow;
        ctx.strokeStyle = dry ? INK.overTrack : INK.track;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, cy, ring + edge, a0, a1);
        ctx.arc(cx, cy, ring - edge, a1, a0, true);
        ctx.closePath();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = INK.outline;
        ctx.stroke();
        ctx.globalAlpha = 1;
        if (!slot.shown) continue;
        const { active, rounds, reloading } = slot,
          frac = reloading ? slot.reloaded : Math.min(1, rounds / Math.max(1, slot.capacity)),
          low = !reloading && frac <= 0.25;
        if (frac > 0) {
          ctx.beginPath();
          ctx.arc(cx, cy, ring, a1 - (a1 - a0) * frac, a1);
          ctx.lineWidth = 2.6 * grow;
          ctx.strokeStyle = dry ? INK.over : reloading ? INK.warn : !active ? INK.dim : low ? INK.over : INK.core;
          ctx.stroke();
        }
        if (!active) continue;
        ctx.font = AMMO_FONT;
        const label = reloading ? "R" : String(slot.count), mid = r + 7,
          half = ctx.measureText(label).width / 2,
          at = from - (half + 5) / mid, lx = Math.cos(at) * mid, ly = Math.sin(at) * mid;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        inkText(ctx, label, lx, ly, reloading ? INK.warn : low ? INK.over : INK.core);
    }
  },
};
