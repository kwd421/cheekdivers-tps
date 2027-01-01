import { settleNumbers } from "../../engine/lib/object-shape.js";
import { BarLayers } from "./bar-layers.js";
import { INK } from "./hud-ink.js";
import { EffectPool } from "../../engine/lib/effect-pool.js";
import { setText, setBarFill } from "../../engine/ui/core/dom.js";
import { PLAYER_MAX_HEALTH } from "../../content/combat/vitals.js";
import * as THREE from "three";
import { cloneLookVariant } from "../../view/game/occlusion-stencil.js";
import { mixin } from "../../engine/lib/mixin.js";
import { uiScale } from "../game/ui-scale.js";
import { combatFeedbackDrawMethods, CHUNK_SECONDS, healShown, lostPop, lostTrail, OVERLAY_LAYERS } from "./combat-feedback-draw.js";
import { combatHitsDrawMethods, COMPACT_SECONDS, MARK_SECONDS, MARK_SPOT } from "./combat-hits-draw.js";
import { CanvasLayers } from "../../engine/ui/canvas-layers.js";
import { STAMINA_COLORS } from "./aim-stamps.js";
import { staminaColor, staminaShare } from "../game/stamina-ring.js";
import { rulesOf } from "../../content/games/rules-of.js";

// One hit flash for everyone, the player's white (user, 2026-11-03); fire
// ticks keep the orange. [colour, seconds, strength]
const MARK_LIMIT = 12, NUMBER_LIMIT = 32;
const EMPTY_OPTIONS = Object.freeze({});
const KILL_MARK = Object.freeze({ killed: true });
const HIT_FLASH = ["#fff1d6", 0.14, 2], BURN_FLASH = ["#ff861e", 0.22, 1.7];
// Let the pose and face remain readable through a full-auto burst.
const CONTACT_FLASH = ["#a98068", .051, .32], WEAK_FLASH = ["#e0a24b", .06, .46];
// Crossfire and cover have no personal hit confirmation. Keep a short tint
// without bleaching the entire silhouette while the player is reloading.
const INDIRECT_FLASH = [CONTACT_FLASH[0], .08, .24];
const PLAYER_CONTACT = ["#fff6ea", .112, .55];

function healthLayer(el, to, shown, track) {
  if (el.hidden === shown) el.hidden = !shown;
  if (shown) setBarFill(el, to, Math.min(9, to / 100 * track));
}

export class CombatFeedback {
  constructor(combat) {
    this.combat = combat;
    // The HUD mounts these nodes before feedback; they live until disposal.
    const hud = combat.hudView.vitalsHud;
    this.healthFill = hud.querySelector(".player-health-fill");
    this.healthHeal = hud.querySelector(".player-health-heal");
    this.healthGain = hud.querySelector(".player-health-gain");
    this.healthLost = hud.querySelector(".player-health-lost");
    this.healthPop = hud.querySelector(".player-health-pop");
    this.healthNumber = hud.querySelector(".player-health-number");
    this.staminaTrack = hud.querySelector(".player-stamina-track");
    this.staminaFill = this.staminaTrack.firstChild;
    // Layout is already resolved when ResizeObserver runs. Keep clientWidth's
    // integer CSS-pixel semantics without forcing layout during every update.
    this.healthTrackWidth = this.healthFill.parentElement.clientWidth;
    this.healthResize = new ResizeObserver(() => {
      this.healthTrackWidth = this.healthFill.parentElement.clientWidth;
      this.drawHealthHud(combat.vitals.health, combat.vitals.healingPreview, combat.vitals.maxHealth);
    });
    this.healthResize.observe(this.healthFill.parentElement);
    // Nothing is drawn over a fallen player.
    this.layers = new CanvasLayers({ className: "combat-overlay", layers: OVERLAY_LAYERS.map(([name, method, warm]) => ({
      name, paint: (ctx) => { if (!this.combat.player.dead) this[method](ctx); },
      warm: warm ? (ctx) => this[warm](ctx) : null,
    })) });
    // The game chooses floating text, sight style and kill emphasis separately.
    const rules = rulesOf(combat.ai.map);
    this.hitText = rules.hitText !== false;
    this.compactHit = rules.crosshair?.look === "tps";
    this.killMarks = rules.crosshair?.killMark !== false;
    if (this.compactHit) {
      this.incoming = Array.from({ length: 3 }, () => ({ age: Infinity, x: 0, z: 0, angle: 0, weight: 0 }));
      this.bounce = { age: Infinity, side: 0, target: null, point: new THREE.Vector3() };
    }
    this.markers = [];
    this.markerPool = new EffectPool(() => ({ spot: {}, point: {} }), MARK_LIMIT, { fixed: true });
    this.numbers = [];
    this.numberPool = new EffectPool(() => {
      const canvas = new OffscreenCanvas(512, 256);
      return { position: new THREE.Vector3(), canvas, ctx: canvas.getContext("2d") };
    }, NUMBER_LIMIT, { fixed: true });
    this.markerOptions = {};
    this.projection = new THREE.Vector3();
    this.projected = { x: 0, y: 0, visible: false };
    this.lootPoint = new THREE.Vector3();
    this.barPaintState = new Float64Array(9);
    this.barLayers = new BarLayers();
    this.healthHudState = {};
    this.focusPop = {};
    this.pickPop = {};
    this.missionPop = {};
    this.flashes = new Map();
    // Fixed own-body selection: exact gear/weapon roots never join the flash.
    // Like the body-depth reveal, select only the current rigid opaque body.
    this.playerBodyMeshes = [];
    const excludedRoots = new Set([
      ...Object.values(combat.player.model.gear || {}),
      ...[...combat.weapons.values()].map((weapon) => weapon.model.root),
    ]);
    const collectBody = (object) => {
      if (excludedRoots.has(object)) return;
      if (object.isMesh && !object.isInstancedMesh &&
          !Array.isArray(object.material) && !object.material.transparent)
        this.playerBodyMeshes.push(object);
      for (const child of object.children) collectBody(child);
    };
    collectBody(combat.player.root);
    this.bars = new Map();
    this.lastHealth = combat.vitals.health;
    this.playerBar = {
      value: this.lastHealth,
      trail: this.lastHealth,
      age: 10,
      sign: 1,
    };
    // The field's charge on the overhead bar, drained like health.
    this.shieldBar = { value: 0, trail: 0, age: 10 };
    this.pendingPlayerImpact = null;
    this.pendingBleedHealth = null;
    this.pendingPlayerFlash = null;
    this.onPlayerImpact = (healthBefore) => {
      // Healing earlier in this frame must not hide a confirmed health hit.
      this.pendingPlayerImpact = Math.max(
        this.pendingPlayerImpact ?? 0,
        healthBefore,
      );
    };
    this.onBleedDamage = (healthBefore) => {
      // Vitals owns the actual damage clock. Coalesce confirmed ticks before
      // this render, including a tick immediately followed by healing/cure.
      this.pendingBleedHealth = Math.max(this.pendingBleedHealth ?? 0, healthBefore);
    };
    combat.vitals.onHealthImpact = this.onPlayerImpact;
    combat.vitals.onBleedDamage = this.onBleedDamage;
  }
  // model: an actor whose skin places its own overhead marks.
  point(position, height = 0, model = null) {
    const p = model?.overhead ? model.overhead(position, height, this.projection) : this.projection.copy(position).setY(position.y + height);
    // Overlay units: screen pixels over the UI scale (draw() scales back up).
    this.layer ||= this.combat.view.render.worldUI.layer({ scale: uiScale });
    return this.layer.point(p, this.projected);
  }
  // The hit X sits on the crosshair (Duckov AimMarker), not on the body.
  // aimRadius / roll: the crosshair radius and roll when the shot was fired
  // (default: now).
  mark(impactPoint = null, aimRadius = this.combat.aim.displayedRadius,
    { weakPoint = false, killed = false, roll = this.combat.aim.roll || 0 } = EMPTY_OPTIONS) {
    const previous = this.markers[this.markers.length - 1];
    const entry = this.markerPool.take() ?? this.markers.shift();
    // Pellets on the same tick share one accent. Only shorten a follow-up.
    entry.burst = !!previous && (previous.age === 0 ? previous.burst : previous.age < .155);
    entry.age = 0;
    entry.aimRadius = aimRadius;
    entry.roll = roll;
    if (this.compactHit) entry.spot.x = entry.spot.y = 0;
    else {
      const spot = Math.sqrt(Math.random()) * MARK_SPOT, spin = Math.random() * Math.PI * 2;
      entry.spot.x = Math.cos(spin) * spot;
      entry.spot.y = Math.sin(spin) * spot;
    }
    entry.weakPoint = weakPoint;
    entry.killed = killed && this.killMarks;
    entry.contactPosition = null;
    if (impactPoint) {
      entry.point.x = impactPoint.x; entry.point.y = impactPoint.y; entry.point.z = impactPoint.z;
      entry.contactPosition = entry.point;
    }
    this.markers.push(entry);
  }
  number(enemy, position, amount, weakPoint, pellets, tone) {
    const entry = this.numberPool.take() ?? this.numbers.shift();
    entry.enemy = enemy;
    entry.position.copy(position);
    const rounded = typeof amount === "string" ? amount : Math.max(1, Math.round(amount));
    if (entry.amount !== rounded || entry.weakPoint !== weakPoint) {
      entry.label = (weakPoint ? "✦ " : "") + rounded;
      entry.amount = rounded;
      entry.weakPoint = weakPoint;
    }
    if (entry.pellets !== pellets) {
      entry.pelletLabel = pellets ? `산탄 ${pellets}개 명중` : "";
      entry.pellets = pellets;
    }
    entry.color = tone === "burn" ? INK.weakPoint : weakPoint ? "#ffffff" : "#f4eed6";
    entry.age = 0;
    entry.drift = (Math.random() - 0.5) * 30;
    this.numbers.push(entry);
  }
  hurt(amount, weakPoint, pellets = 0, tone = null, from = null) {
    const flash = this.compactHit ? PLAYER_CONTACT : HIT_FLASH;
    if (this.pendingPlayerFlash !== flash) this.pendingPlayerFlash = tone === "burn" ? BURN_FLASH : flash;
    if (this.incoming && amount > 0 && tone !== "burn" && from) this.noteIncoming(from, amount);
    if (this.hitText) this.number(null, this.combat.player.root.position, amount, weakPoint, pellets, tone);
  }
  // Combat feedback stops ticking while down. Never replay the last impact
  // when the same player reappears at another spot.
  clearHits() {
    if (this.incoming) this.ageContacts(Infinity);
    this.ageEntries(this.markers, this.markerPool, 0, 0);
    this.ageEntries(this.numbers, this.numberPool, 0, 0);
    // The pod opens between combat ticks. Show the new life immediately
    // and leave the old damage trail and pending flashes behind.
    this.pendingPlayerImpact = this.pendingBleedHealth = this.pendingPlayerFlash = null;
    const { health, healingPreview, maxHealth } = this.combat.vitals;
    this.lastHealth = health;
    Object.assign(this.playerBar, { value: health, trail: health, age: CHUNK_SECONDS, healFrom: null });
    this.drawHealthHud(health, healingPreview, maxHealth);
  }
  // Blast damage shows its number without a crosshair X.
  hit(enemy, amount, weakPoint, pellets = 0, impactPoint = null,
    { marker = true, aimRadius, aimRoll, killed = false, tone = null, sound = "hit" } = EMPTY_OPTIONS) {
    if (this.compactHit && (!(amount > 0) || (enemy.alive === false && !killed))) return;
    if (marker) {
      const options = this.markerOptions;
      options.weakPoint = weakPoint; options.killed = killed; options.roll = aimRoll;
      this.mark(impactPoint, aimRadius, options);
    }
    // The shot still earns its X. Let the wreck's explosion own the flash and sound.
    if (enemy.profile?.wreck && (killed || !enemy.alive)) return;
    if (this.hitText) this.number(enemy, enemy.root.position, amount, weakPoint, pellets, tone);
    const flash = this.compactHit ? (weakPoint ? WEAK_FLASH : CONTACT_FLASH) : HIT_FLASH;
    this.flash(enemy.root, ...(tone === "burn" ? BURN_FLASH : flash));
    const bar = this.flashes.get(enemy.root)?.bar;
    if (bar) {
      bar.value = enemy.health;
      bar.trail = enemy.health + amount;
      bar.age = 0; bar.sign = Math.random() < 0.5 ? -1 : 1;
      this.bars.set(enemy.id, bar);
    }
    // A punch has its own thud (sound "punch").
    if (sound === "punch") this.combat.ai.audioView.punch?.(weakPoint);
    else this.combat.ai.audioView.hit(weakPoint, sound, killed);
  }
  kill({ marker = true } = EMPTY_OPTIONS) {
    // Firearm hits supply their own X; a confirmed unarmed-strike kill needs one.
    if (marker) this.mark(null, undefined, KILL_MARK);
    this.combat.ai.audioView.kill();
  }
  prepareFlash(root) {
    if (this.flashes.has(root)) return;
    const bodyOnly = root === this.combat.player.root;
    const record = { age: 10, duration: 0, strength: 0, tint: new THREE.Color(), materials: [],
      bodyOnly, bar: { value: 0, trail: 0, age: 10, sign: 1 } };
    settleNumbers(record, ["age", "duration", "strength"]);
    settleNumbers(record.bar, ["value", "trail", "age"]);
    this.flashes.set(root, record);
    const byOriginal = new Map();
    const enroll = (mesh) => {
      const original = mesh.material;
      if (!mesh.isMesh || !original || Array.isArray(original) || !original.emissive) return;
      let entry = byOriginal.get(original);
      if (!entry) {
        const material = cloneLookVariant(original);
        entry = { original, material, meshes: [], color: original.emissive.clone(), intensity: original.emissiveIntensity };
        byOriginal.set(original, entry);
        record.materials.push(entry);
      }
      entry.meshes.push(mesh);
    };
    if (bodyOnly) this.playerBodyMeshes.forEach(enroll);
    else root.traverse(enroll);
  }
  flash(root, color, duration, strength) {
    const record = this.flashes.get(root);
    if (!record || (this.compactHit && this.combat.vitals.dead)) return;
    if (color === undefined) {
      if (this.compactHit && record.age < record.duration && record.strength > INDIRECT_FLASH[2]) return;
      [color, duration, strength] = this.compactHit ? INDIRECT_FLASH : HIT_FLASH;
    }
    for (const entry of record.materials)
      for (const mesh of entry.meshes) if (mesh.material === entry.original) mesh.material = entry.material;
    record.tint.set(color);
    record.age = 0;
    record.duration = duration;
    record.strength = strength;
  }
  flashPlayerBody(color, duration, strength) {
    if (this.combat.vitals.dead) return;
    const root = this.combat.player.root,
      active = this.flashes.get(root);
    if (active && active.age < active.duration && active.strength > strength)
      return;
    this.flash(root, color, duration, strength);
    const record = this.flashes.get(root);
    if (!record) return;
    // Start now, in the same draw as the bar and audio, without a frame delay.
    for (const entry of record.materials) {
      entry.material.emissive.copy(record.tint);
      entry.material.emissiveIntensity = entry.intensity + strength;
    }
  }
  releaseSubtree(actorRoot, subtree) {
    const record = this.flashes.get(actorRoot);
    if (!record || record.bodyOnly) return;
    subtree.traverse(mesh => {
      for (const entry of record.materials) {
        const index = entry.meshes.indexOf(mesh);
        if (index < 0) continue;
        if (mesh.material === entry.material) mesh.material = entry.original;
        entry.meshes.splice(index, 1);
      }
    });
  }
  resetActor(root, id) {
    const record = this.flashes.get(root);
    if (record) {
      record.age = record.duration;
      for (const entry of record.materials)
        for (const mesh of entry.meshes) if (mesh.material === entry.material) mesh.material = entry.original;
    }
    this.bars.delete(id);
  }
  releaseActor(root, id) {
    this.resetActor(root, id);
    const record = this.flashes.get(root);
    if (!record) return;
    for (const entry of record.materials) entry.material.dispose();
    this.flashes.delete(root);
  }
  update(dt) {
    for (const record of this.flashes.values()) {
      const duration = record.duration || 0.22;
      // The crossing frame restores the original values once. A new hit
      // resets age to zero; expired flashes need no further material writes.
      if (record.age >= duration) continue;
      // Local combat stops ticking on the fall, but the shoulder camera
      // keeps moving past the nearby attackers. Restore their colours too.
      record.age = (this.compactHit || record.bodyOnly) && this.combat.vitals.dead
        ? duration
        : record.age + dt;
      const intensity = Math.max(0, 1 - record.age / duration);
      for (const m of record.materials) {
        m.material.emissive
          .copy(m.color)
          .lerp(record.tint, intensity);
        m.material.emissiveIntensity = m.intensity + intensity * record.strength;
        if (record.age >= duration) {
          for (const mesh of m.meshes)
            if (mesh.material === m.material) mesh.material = m.original;
        }
      }
    }
    const vitals = this.combat.vitals,
      health = vitals.health,
      impactHealth = this.pendingPlayerImpact,
      bleedHealth = this.pendingBleedHealth;
    const directImpact =
        impactHealth !== null ||
        (bleedHealth === null && health < this.lastHealth - 0.1),
      bleedTick = bleedHealth !== null;
    if (directImpact || bleedTick) {
      Object.assign(this.playerBar, {
        trail: Math.max(
          this.lastHealth,
          impactHealth ?? 0,
          bleedHealth ?? 0,
          health,
        ),
        age: 0,
        sign: directImpact
          ? (Math.random() < 0.5 ? -1 : 1)
          : -this.playerBar.sign,
      });
      // Confirmed direct health hits outrank the subtler applied-bleed cue.
      if (impactHealth !== null) this.flashPlayerBody(...(this.pendingPlayerFlash ?? (this.compactHit ? PLAYER_CONTACT : HIT_FLASH)));
      else if (bleedTick) this.flashPlayerBody("#ff8866", 0.085, 0.55);
      if (bleedTick) this.combat.ai.audioView.bleedTick();
      this.playerBar.healFrom = null;
    } else if (health > this.lastHealth + 0.1) {
      // A heal in one step (medkit) fills from where the red stands.
      Object.assign(this.playerBar, { healFrom: healShown(this.playerBar), healAge: 0 });
    }
    this.pendingPlayerImpact = null;
    this.pendingBleedHealth = null;
    this.pendingPlayerFlash = null;
    this.lastHealth = health;
    this.playerBar.value = health;
    // Health changes also come from allied fire, not just player hit().
    // Observe the actual visible health before advancing the trail animation.
    for (const enemy of this.combat.ai.enemies) {
      const b = this.bars.get(enemy.id);
      if (!b) continue;
      if (!enemy.visibleToPlayer) {
        // An unseen hit must not replay as a fresh impact on reappearance.
        b.value = b.trail = enemy.health;
        b.age = 10;
        continue;
      }
      if (enemy.health < b.value - 0.1) {
        b.trail = b.value;
        b.age = 0;
        b.sign = Math.random() < 0.5 ? -1 : 1;
      }
      b.value = enemy.health;
    }
    const charge = this.combat.shield?.carried()?.charge ?? 0, field = this.shieldBar;
    // A new loss cuts the earlier white, as on health.
    if (charge < field.value - 0.1) Object.assign(field, { trail: field.value, age: 0 });
    field.value = charge;
    // The lost span pops, holds, drains (lostTrail), then clears.
    this.ageBar(this.playerBar, dt);
    this.ageBar(field, dt);
    for (const b of this.bars.values()) this.ageBar(b, dt);
    const bar = this.playerBar;
    if (bar.healFrom != null && (bar.healAge += dt) > CHUNK_SECONDS) bar.healFrom = null;
    this.ageEntries(this.markers, this.markerPool, dt, this.compactHit ? COMPACT_SECONDS : MARK_SECONDS);
    if (this.incoming) this.ageContacts(dt);
    this.ageEntries(this.numbers, this.numberPool, dt, 0.95);
    const maxHealth = vitals.maxHealth ?? PLAYER_MAX_HEALTH;
    this.drawHealthHud(health, vitals.healingPreview, maxHealth);
    this.drawStaminaHud();
  }
  ageBar(bar, dt) {
    bar.age += dt;
    if (bar.age > CHUNK_SECONDS) bar.trail = bar.value;
  }
  ageEntries(entries, pool, dt, limit) {
    let live = 0;
    for (const entry of entries) {
      entry.age += dt;
      if (entry.age < limit) entries[live++] = entry;
      else {
        entry.enemy = null;
        pool.release(entry);
      }
    }
    entries.length = live;
  }
  // selfOnHud (the third-person rig): stamina is a bar under the HUD's
  // health, in the feet ring's colours (ui/game/stamina-ring.js); written
  // only when its step or colour changes.
  drawStaminaHud() {
    const track = this.staminaTrack, player = this.combat.player, on = Boolean(this.selfOnHud);
    if (track.hidden === on) track.hidden = !on;
    if (!on) return;
    const step = Math.round(staminaShare(player) * 100), color = staminaColor(player);
    // Its end round as the health fill's (setBarFill), flatter once narrow.
    if (this.staminaStep !== step) { this.staminaStep = step; setBarFill(this.staminaFill, step, Math.min(2, step / 100 * this.healthTrackWidth)); }
    if (this.staminaColor !== color) { this.staminaColor = color; this.staminaFill.style.background = STAMINA_COLORS[color]; }
  }
  // The HUD bar plays the overhead bar's loss and heal, without the shake
  // (user, 2026-11-01). Every layer (pending heal, lost white, heal coming
  // in, the red on top) runs from the track's left end with its own end
  // round, flatter once narrow; the track's shape cuts them all at once.
  drawHealthHud(health, healing, maxHealth = PLAYER_MAX_HEALTH) {
    const roundedHealth = Math.ceil(health);
    if (this.hudHealth !== roundedHealth || this.hudMaxHealth !== maxHealth) {
      this.hudHealth = roundedHealth; this.hudMaxHealth = maxHealth;
      setText(this.healthNumber, roundedHealth + " / " + maxHealth);
    }
    const bar = this.playerBar, scale = 100 / maxHealth,
      shown = healShown(bar) * scale, now = health * scale,
      lost = bar.age < CHUNK_SECONDS ? lostTrail(bar) * scale : now,
      heal = Math.min(maxHealth - health, healing) * scale,
      track = this.healthTrackWidth, minimum = 0.05 * scale;
    const pop = lostPop(bar), previous = this.healthHudState;
    if (previous && previous.shown === shown && previous.now === now &&
        previous.lost === lost && previous.heal === heal && previous.pop === pop && previous.track === track) return;
    previous.shown = shown; previous.now = now; previous.lost = lost;
    previous.heal = heal; previous.pop = pop; previous.track = track;
    healthLayer(this.healthHeal, now + heal, heal > minimum, track);
    healthLayer(this.healthLost, lost, lost - shown > minimum, track);
    healthLayer(this.healthGain, now, now - shown > minimum, track);
    // At 0 the empty fill's glow would stay as a red line; over the lost
    // white the glow smears pink, so it is off then (user, 2026-11-01).
    healthLayer(this.healthFill, shown, health > 0, track);
    this.healthFill.style.boxShadow = lost - shown > minimum ? "none" : "";
    // The lost span's pop, over the bar and its edge while it settles (nothing
    // hides it), both ends half circles.
    const popping = lost - shown > minimum && shown > 0 && pop > 1.01;
    if (this.healthPop.hidden !== !popping) this.healthPop.hidden = !popping;
    if (popping) {
      const r = 9 * pop + "px", out = -9 * (pop - 1) + "px";
      const style = this.healthPop.style;
      style.left = shown + "%";
      style.width = lost - shown + "%";
      style.top = style.bottom = out;
      style.minWidth = 18 * pop + "px";
      style.borderRadius = r;
      style.opacity = String(1 / pop ** 2);
    }
  }
  dispose() {
    this.healthResize.disconnect();
    if (this.combat.vitals.onHealthImpact === this.onPlayerImpact)
      delete this.combat.vitals.onHealthImpact;
    if (this.combat.vitals.onBleedDamage === this.onBleedDamage)
      delete this.combat.vitals.onBleedDamage;
    this.pendingPlayerImpact = null;
    this.pendingBleedHealth = null;
    this.layers.dispose();
    for (const root of this.flashes.keys()) this.releaseActor(root);
    this.flashes.clear();
    this.playerBodyMeshes.length = 0;
  }
}

mixin(CombatFeedback, combatFeedbackDrawMethods, combatHitsDrawMethods);
