import { contentText } from "../../content/pack.js";
import { MEDIA } from "../../content/fx/status-media.js";
const { sseurarimArt } = MEDIA;
import { setHidden, setStyle, setText, setCooldownSweep } from "../../engine/ui/core/dom.js";
import { viewportBearing } from "../../engine/lib/geometry/viewport.js";
import { actionKey } from "../../rules/settings/settings.js";
import { uiScale } from "../game/ui-scale.js";
import { randomArt, biteShare } from "../inventory/icons.js";
import { FIREARM_SLOTS, ITEMS, MELEE_SLOT, QUICK_SLOTS } from "../../content/inventory/items.js";
import { GRENADE_KINDS } from "../../rules/combat/grenades.js";
import { WEAPONS, MELEE_WEAPONS } from "../../content/weapons.js";
import { quickUsable } from "../../rules/inventory/items.js";
import { weaponAmmo } from "../../rules/combat/ammunition.js";
import { fontsVersion } from "./hud-ink.js";
import { prepareAmmo, prepareIcons, showIcon } from "./hud-slots.js";
import { loadoutHudMethods } from "./loadout-hud.js";
import { BLEED_SECONDS, MEDKITS } from "../../content/combat/vitals.js";

// The emergency-exit sign: a figure running out through a door.
const EXIT_SIGN = '<svg class="extract-bar__sign" viewBox="0 0 40 40" aria-hidden="true"><rect x="1" y="1" width="38" height="38" rx="8"/>' +
  '<path class="door" d="M24 8h9v24h-9"/><circle cx="17" cy="9.5" r="3"/>' +
  '<path class="run" d="M10 19l5-5 4 3 3 4M15 14l-2 8 4 4v7M13 22l-5 7M19 17l5-1"/></svg>';

// Combat HUD: weapon slots, quick-use slots, ammo/range readouts, vitals panel and damage-direction arrow.
// Akimbo's two counts side by side: if they would touch, each tag steps half
// the overlap aside (user, 2026-10-28), and back once there is room.
const weaponKinds = Object.keys(WEAPONS);
const meleeKinds = ["fist", ...Object.keys(MELEE_WEAPONS)];
const quickKinds = Object.keys(ITEMS).filter(quickUsable);

// screen: the engine's world UI (engine/ui/world-ui.js).
// loadout: the map's own hands (map.loadout), shown as one card panel instead of the slot row.
export function createCombatHud({ state, commands, screen, loadout = null }) {
  return { ...hudMethods, ...(loadout && loadoutHudMethods), state, commands, screen, loadout };
}

function setProgress(el, remaining, duration) {
  const percent = Math.min(100, (1 - remaining / duration) * 100);
  if (el.progress === percent) return;
  el.progress = percent;
  el.style.width = `${percent}%`;
}

const hudMethods = {
  dispose() {
    this.countResize?.disconnect();
    for (const key of ["hud", "vitalsHud", "castBar", "extractBar", "areaBar", "damageArrow"])
      this[key]?.remove();
  },
  showHit(text) { setText(this.feedback, text); },
  ammoSlots: FIREARM_SLOTS,
  // A gun's count shows while it is in hand.
  ammoShown: (weapon, data) => Boolean(weapon && (weapon === data.active || weapon === data.offhand) && weapon.runtime),
  writeAmmo(ui, gun, reload) { setText(ui.count, reload ? "장전 중" : `${gun.rounds}/${gun.reserve}`); },
  createWeaponPanel() {
    this.hud = document.createElement("section");
    this.hud.className = "weapon-hud";
    this.hud.dataset.aimThrough = "";
    this.hud.innerHTML =
      '<div class="weapon-name"></div><div class="weapon-actions">' +
      [...FIREARM_SLOTS, MELEE_SLOT].map(
        (slot) => `<button data-weapon-slot="${slot}" class="ui-slot${slot === MELEE_SLOT ? " slot-small" : ""}"></button>`,
      ).join("") +
      '<button data-grenade-slot class="ui-slot slot-small"></button>' +
      Array.from(
        { length: QUICK_SLOTS },
        (_, i) =>
          `<button data-quick-use="${i}" class="ui-slot"><b class="ui-key">${i + 3}</b></button>`,
      ).join("") +
      '</div><div class="shot-feedback"></div>';
    document.body.append(this.hud);
    this.feedback = this.hud.querySelector(".shot-feedback");
    this.ammo = [];
    this.shownCounts = [];
    this.weaponButtons = [];
    this.countLayoutDirty = true;
    this.countResize = new ResizeObserver(() => { this.countLayoutDirty = true; });
    this.countResize.observe(this.hud);
    const buttons = this.hud.querySelectorAll("[data-weapon-slot]");
    for (let i = 0; i < buttons.length; i++) {
      const button = buttons[i], slot = button.dataset.weaponSlot, melee = slot === MELEE_SLOT, key = melee ? "V" : i + 1;
      button.onclick = () => this.commands.equipSlot(slot);
      button.innerHTML = `<span class="slot-art"></span><kbd class="ui-key">${key}</kbd>` +
        (melee ? "" : '<span class="slot-ammo" hidden><span class="slot-ammo-row"><small></small></span><b></b></span>');
      this.weaponButtons.push({ button, slot, melee, key, art: button.firstElementChild,
        icons: prepareIcons(melee ? meleeKinds : weaponKinds), icon: null });
      if (!melee) this.ammo.push(prepareAmmo(button.lastElementChild));
    }
    this.quickButtons = [];
    for (const button of this.hud.querySelectorAll("[data-quick-use]")) {
      const index = Number(button.dataset.quickUse);
      button.onclick = () => this.commands.useQuick(index);
      button.insertAdjacentHTML("beforeend", '<em class="ui-count" hidden></em>');
      this.quickButtons.push({ button, art: button, icons: prepareIcons(quickKinds, true), icon: null,
        count: button.lastElementChild });
    }
    const grenade = this.hud.querySelector("[data-grenade-slot]");
    grenade.onclick = () => this.commands.holdRandom();
    grenade.innerHTML = `<span class="slot-art" hidden></span><img class="slot-random" src="${randomArt}" alt="?"><kbd class="ui-key">G</kbd><em class="ui-count" hidden></em>`;
    grenade.title = "무작위 수류탄";
    this.grenadeButton = { button: grenade, art: grenade.firstElementChild,
      count: grenade.lastElementChild, icons: prepareIcons(GRENADE_KINDS), icon: null };
  },
  createHud() {
    this.createWeaponPanel();
    this.refreshWeaponButtons();
    this.refreshQuickButtons();
    this.vitalsHud = document.createElement("section");
    this.vitalsHud.className = "vitals-hud";
    this.vitalsHud.dataset.aimThrough = "";
    this.vitalsHud.innerHTML =
      `<div class="player-health-meter"><span class="health-heart">♥</span><div class="player-health-track"><i class="player-health-pop"></i><span class="player-health-clip"><i class="player-health-heal"></i><i class="player-health-lost"></i><i class="player-health-gain"></i><i class="player-health-fill"></i></span><b class="player-health-number"></b></div></div><div class="player-stamina-track" hidden><i></i></div><div class="bleed-icon" hidden><img src="${sseurarimArt}" alt="${contentText("status.bleed")}"><i></i></div><button data-medkit>치료</button><button data-bandage>${contentText("status.soothe")}</button><small class="treatment-readout"></small>`;
    (this.vitalsHost ?? document.body).append(this.vitalsHud);
    this.castBar = document.createElement("div");
    this.castBar.className = "cast-bar";
    this.castBar.hidden = true;
    this.castBar.innerHTML = '<span class="cast-label"></span><div class="cast-track"><i class="cast-fill"></i></div>' +
      `<small class="cast-cancel">동작 취소 <kbd data-action-key="cancel">${actionKey("cancel")}</kbd></small>`;
    document.body.append(this.castBar);
    // Extraction (user 2026-11-11): an exit sign and its countdown at the top
    // of the screen while the player stands in a ready exit's ring.
    this.extractBar = document.createElement("div");
    this.extractBar.className = "extract-bar";
    this.extractBar.hidden = true;
    this.extractBar.innerHTML = `${EXIT_SIGN}<div class="extract-bar__body"><span class="extract-bar__label"></span>` +
      '<b class="extract-bar__time"></b><div class="cast-track"><i class="cast-fill"></i></div>' +
      '<small class="extract-bar__return" hidden></small></div>';
    document.body.append(this.extractBar);
    // Outside the mission area: a warning over the middle of the view, the
    // seconds left its largest part.
    this.areaBar = document.createElement("div");
    this.areaBar.className = "area-warning";
    this.areaBar.hidden = true;
    this.areaBar.innerHTML = `<span class="area-warning__label">${contentText("mission.areaReturn")}</span><b class="area-warning__time"></b>`;
    this.areaTime = this.areaBar.querySelector(".area-warning__time");
    document.body.append(this.areaBar);
    this.medkit = this.vitalsHud.querySelector("[data-medkit]");
    this.bandage = this.vitalsHud.querySelector("[data-bandage]");
    this.bleed = this.vitalsHud.querySelector(".bleed-icon");
    setCooldownSweep(this.bleed, 0);
    this.treatmentReadout = this.vitalsHud.querySelector(".treatment-readout");
    this.castLabel = this.castBar.querySelector(".cast-label");
    this.castFill = this.castBar.querySelector(".cast-fill");
    this.extractLabel = this.extractBar.querySelector(".extract-bar__label");
    this.extractTime = this.extractBar.querySelector(".extract-bar__time");
    this.extractFill = this.extractBar.querySelector(".cast-fill");
    this.extractReturn = this.extractBar.querySelector(".extract-bar__return");
    this.extractText = { seconds: 0 };
    this.arrowSource = {};
    this.arrowCenter = {};
    this.medkit.onclick = () => this.commands.treat("medkit");
    this.bandage.onclick = () => this.commands.treat("bandage");
    this.arrowLayer = null;
    this.damageArrow = document.createElement("div");
    this.damageArrow.className = "damage-direction";
    this.damageArrow.hidden = true;
    document.body.append(this.damageArrow);
  },
  refreshWeaponButtons() {
    const data = this.state();
    // Akimbo in hand: the two pistol slots read as one pair, lit together;
    // holding anything else they look like any other slot.
    const akimbo = Boolean(data.offhand);
    if (!this.weaponButtons) return;
    for (const entry of this.weaponButtons) {
      const { button, slot, melee, key } = entry, item = data.session.equipment[slot];
      const kind = item?.kind ?? (melee ? "fist" : null), pair = akimbo && !melee;
      if (entry.kind !== kind) {
        entry.kind = kind;
        showIcon(entry, kind);
        button.disabled = !item && !melee;
        button.title = item ? ITEMS[kind].name : melee ? "맨손" : "";
        button.setAttribute("aria-label", `${key} ${button.title || "빈 슬롯"}`);
      }
      button.classList.toggle("akimbo-pair", pair);
      button.classList.toggle("focused", pair && slot === (data.focusSlot || FIREARM_SLOTS[0]));
      button.classList.toggle("active", !data.grenades?.held && (melee
        ? Boolean(data.fists) : pair || Boolean(item && item.id === data.selected)));
    }
  },
  refreshQuickButtons() {
    if (!this.quickButtons) return;
    const data = this.state();
    this.refreshGrenadeButton();
    if (this.grenadeShown !== Boolean(data.grenades?.held)) {
      this.grenadeShown = Boolean(data.grenades?.held);
      this.refreshWeaponButtons();
    }
    for (let index = 0; index < this.quickButtons.length; index++) {
      const entry = this.quickButtons[index], { button } = entry, kind = data.session.quickSlots[index];
      const count = kind ? data.session.count(kind) : 0;
      const held = (data.grenades?.heldFrom === "quick" && kind === data.grenades.held) ||
        (Boolean(ITEMS[kind]?.hide) && data.box?.worn);
      const next = ITEMS[kind]?.wear && data.session.locate(data.session.mostUsed(kind))?.item;
      showIcon(entry, kind, next ? biteShare(next, ITEMS[kind]) : 0);
      button.classList.toggle("active", held);
      if (entry.kind === kind && entry.amount === count) continue;
      entry.kind = kind;
      entry.amount = count;
      entry.count.hidden = !kind;
      if (kind) setText(entry.count, String(count));
      button.title = kind ? ITEMS[kind].name : "";
      button.disabled = !kind || !count;
      button.setAttribute("aria-label", `${index + 3} ${kind ? button.title + " " + count + "개" : "빈 슬롯"}`);
    }
  },
  refreshGrenadeButton() {
    const data = this.state(), entry = this.grenadeButton, g = data.grenades;
    if (!entry) return;
    const trial = g?.trialKind, held = (g?.heldFrom === "random" || g?.heldFrom === "trial") && Boolean(g.held);
    let count = 0;
    for (const kind of GRENADE_KINDS) count += data.session.count(kind);
    const picked = held ? g.held : null;
    if (entry.amount === count && entry.picked === picked && entry.trial === trial) return;
    entry.amount = count; entry.picked = picked; entry.trial = trial;
    showIcon(entry, picked);
    entry.art.hidden = !picked;
    entry.button.classList.toggle("active", held);
    entry.button.disabled = !count && !trial;
    entry.count.hidden = !count || Boolean(trial);
    setText(entry.count, String(count));
    entry.button.setAttribute("aria-label", `G 무작위 수류탄 ${count}개`);
  },
  layoutCounts(shown) {
    for (const entry of this.ammo) entry.tag.style.marginLeft = "";
    if (shown.length < 2) return;
    const a = shown[0], b = shown[1], overlap = a.count.getBoundingClientRect().right + 4 - b.count.getBoundingClientRect().left;
    if (overlap <= 0) return;
    const half = overlap / 2 / uiScale();
    a.tag.style.marginLeft = `${-half}px`;
    b.tag.style.marginLeft = `${half}px`;
  },
  // Weapon, range and vitals readouts and the damage-direction arrow.
  updateHud() {
    const data = this.state();
    this.updateVehicle?.(data.player);
    const focus = this.commands.focusWeapon(), shown = this.shownCounts;
    shown.length = 0;
    for (let i = 0; i < this.ammoSlots.length; i++) {
      const item = data.session.equipment[this.ammoSlots[i]], weapon = item && data.weapons.get(item.id);
      const ui = this.ammo[i], { tag, row } = ui;
      const hidden = !this.ammoShown(weapon, data);
      if (tag.hidden !== hidden) { tag.hidden = hidden; this.countLayoutDirty = true; }
      if (hidden) continue;
      const gun = weapon.instance, ammo = weaponAmmo(gun);
      row.hidden = weapon !== focus;
      shown.push(ui);
      setText(ui.name, ITEMS[ammo]?.name || "");
      const reload = Boolean(weapon.runtime?.reloadShown);
      if (reload !== ui.reload || gun.rounds !== ui.rounds || gun.reserve !== ui.reserve) {
        ui.reload = reload; ui.rounds = gun.rounds; ui.reserve = gun.reserve;
        this.writeAmmo(ui, gun, reload);
        this.countLayoutDirty = true;
      }
    }
    const font = fontsVersion(), scale = uiScale();
    if (this.countLayoutDirty || this.countFont !== font || this.countScale !== scale) {
      this.countLayoutDirty = false;
      this.countFont = font; this.countScale = scale;
      this.layoutCounts(shown);
    }
    const hit = data.hitTime > 0 ? "1" : "0";
    if (this.feedback.style.opacity !== hit) this.feedback.style.opacity = hit;
    // Bleeding (shown as Trickcal's 쓰라림): its icon in a box, the time left swept away clockwise from 12.
    const bleed = this.bleed;
    setHidden(bleed, !data.vitals.bleeding);
    if (data.vitals.bleeding)
      setCooldownSweep(bleed, 1 - data.vitals.bleedTime / BLEED_SECONDS);
    if (this.medkitCount !== data.vitals.medkits) {
      this.medkitCount = data.vitals.medkits;
      setText(this.medkit, `치료 Q · ${this.medkitCount}`);
    }
    if (this.bandageCount !== data.vitals.bandages) {
      this.bandageCount = data.vitals.bandages;
      setText(this.bandage, `${contentText("status.soothe")} · ${this.bandageCount}`);
    }
    // Written on a change only: setting `disabled` again restyles the button.
    const medkitOff = Boolean(data.vitals.treatment) || !data.vitals.medkits || data.vitals.health >= data.vitals.maxHealth;
    const bandageOff = Boolean(data.vitals.treatment) || !data.vitals.bandages || !data.vitals.bleeding;
    if (this.medkit.disabled !== medkitOff) this.medkit.disabled = medkitOff;
    if (this.bandage.disabled !== bandageOff) this.bandage.disabled = bandageOff;
    const treatment = data.vitals.treatment, treatmentTicks = treatment ? Math.max(0, Math.round(treatment.remaining * 10)) : null;
    if (this.treatmentTicks !== treatmentTicks) {
      this.treatmentTicks = treatmentTicks;
      setText(this.treatmentReadout, treatmentTicks === null ? "" : `처치 중 ${(treatmentTicks / 10).toFixed(1)}초`);
    }
    this.updateStatus(data);
  },
  // During reinforcement the mission still ticks, but weapon and vitals updates stop.
  updateStatus(data) {
    const outside = !data.dead && Number.isFinite(data.outsideRemaining), extracting = data.channel?.exit ? data.channel : null;
    setHidden(this.areaBar, !outside);
    if (outside) setText(this.areaTime, String(Math.ceil(data.outsideRemaining)));
    // Once the shuttle lands the objective points to boarding. A defended
    // exit can still have a return window after its clock reaches zero.
    setHidden(this.extractBar, !extracting || outside || (extracting.remaining === 0 && !extracting.outsideRemaining));
    if (!this.extractBar.hidden) {
      setText(this.extractLabel, extracting.title);
      const ticks = Math.max(0, Math.round(extracting.remaining * 10));
      if (this.extractTicks !== ticks) {
        this.extractTicks = ticks;
        setText(this.extractTime, (ticks / 10).toFixed(1));
      }
      setProgress(this.extractFill, extracting.remaining, extracting.duration);
      setHidden(this.extractReturn, !(extracting.outsideRemaining > 0));
      const seconds = Math.ceil(extracting.outsideRemaining);
      if (!this.extractReturn.hidden && seconds !== this.extractText.seconds) {
        this.extractText.seconds = seconds;
        setText(this.extractReturn, contentText("mission.extractionReturn", this.extractText));
      }
    }
    if (data.dead) {
      setHidden(this.castBar, true);
      setHidden(this.damageArrow, true);
      return;
    }
    const treatment = data.vitals.treatment;
    const reloading = data.active?.runtime?.reloadShown ? data.active.runtime : data.offhand?.runtime?.reloadShown ? data.offhand.runtime : null;
    const cast = (MEDKITS[treatment?.kind]?.whole ? null : treatment) || (extracting ? null : data.channel);
    // The shoulder view puts the reload state and cancel binding in the aim layer.
    const compact = data.feedback?.compactHit;
    const remaining = cast ? cast.remaining : compact ? undefined : reloading?.reloadRemaining;
    setHidden(this.castBar, remaining === undefined);
    if (remaining !== undefined) {
      const title = cast ? cast.title || ITEMS[cast.kind]?.name || "사용" : "재장전", ticks = Math.max(0, Math.round(remaining * 10));
      if (this.castTitle !== title || this.castTicks !== ticks) {
        this.castTitle = title;
        this.castTicks = ticks;
        setText(this.castLabel, `${title} ${(ticks / 10).toFixed(1)}초`);
      }
      setProgress(this.castFill, remaining, cast ? cast.duration : reloading.reloadDuration);
    }
    this.vitalsHud.classList.toggle("hurt", data.vitals.lastDamage > 0);
    setHidden(this.damageArrow, compact || !data.hurtSource || data.vitals.lastDamage <= 0);
    if (!this.damageArrow.hidden) {
      const layer = this.arrowLayer ||= this.screen.layer(this.damageArrow);
      const center = layer.point(data.player.root, this.arrowCenter), radius = 68 * uiScale();
      const angle = data.input.frame?.thirdPerson ? this.hurtBearing(data) - Math.PI / 2 : this.hurtOnScreen(data, layer, center);
      setStyle(this.damageArrow, "left", center.x + Math.cos(angle) * radius + "px");
      setStyle(this.damageArrow, "top", center.y + Math.sin(angle) * radius + "px");
      setStyle(this.damageArrow, "transform", `translate(-50%,-50%) rotate(${angle + Math.PI / 2}rad)`);
    }
  },
  // Where the attacker is: top-down, the way to it across the picture; from
  // the shoulder, the way to it on the ground against the camera's (up: ahead),
  // as a projection mirrors what is behind the camera.
  hurtOnScreen(data, layer, center) {
    const source = layer.point(data.hurtSource, this.arrowSource);
    return Math.atan2(source.y - center.y, source.x - center.x);
  },
  hurtBearing(data) {
    return viewportBearing(this.screen.current(), data.player.root.position, data.hurtSource);
  },
};
