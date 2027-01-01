import { setText, setStyle, setHidden } from "../../engine/ui/core/dom.js";
import apple from "../../../assets/ui-art/apple-round.png";
import appleGun from "../../../assets/ui-art/apple-gun.png";
import { READY_MEDIA } from "../../content/ready-media.js";
import { compatibleAmmo } from "../../rules/combat/ammunition.js";
import { groundDistance } from "../../engine/areas.js";
import { ITEMS, FIREARM_SLOTS, GUN_SLOTS, LOADOUT_SLOT_NAMES } from "../../content/inventory/items.js";
import { CALLS } from "../../content/calls.js";
import { WEAPONS } from "../../content/weapons.js";
import { actionKey } from "../../rules/settings/settings.js";
import { GRENADE_KINDS } from "../../rules/combat/grenades.js";
import { occupiedSeat, personalGunSeat, vehicleHp } from "../../rules/game/vehicle-drive.js";
import { prepareAmmo, prepareIcons, showIcon } from "./hud-slots.js";

// Both layouts turn the same deck of cards for keys 1–4. In the field the
// card clears the firing shoulder. Tab folds it away to open the chart.
const LOW = 0.2; // of a magazine left: the count turns red
const MAGAZINE = '<svg viewBox="0 0 12 20" aria-hidden="true"><path d="M1 2 8 0l3 17-8 3z"/></svg>';
const RESERVE = `<svg viewBox="0 0 18 24" aria-hidden="true">
  <path fill-rule="evenodd" d="M1 2 12 0Q12 10 17 19L7 23Q2 13 1 2ZM5 5V7H8V5ZM6 10V12H9V10ZM8 15V17H11V15Z"/>
  <path d="M4 17V7Q5 2 9 0Q13 2 14 7V17ZM3 19H15V23H3Z"/></svg>`;
// The most a call restocks of it.
const most = ({ calls, callRules = CALLS }, kind) => Math.max(0, ...(calls ?? []).map(id => callRules[id]?.restock?.[kind]?.max ?? 0));
const FLIP = { duration: 280, easing: "cubic-bezier(.2,.8,.2,1)" };
const FLIP_IN = [{ transform: "translateY(100%)", opacity: 0 }, { transform: "none", opacity: 1 }];
const FLIP_OUT = [{ transform: "none", opacity: 1, visibility: "visible" },
  { transform: "translateY(-100%)", opacity: 0, visibility: "visible" }];

export const loadoutHudMethods = {
  ammoSlots: GUN_SLOTS,
  ammoShown: weapon => Boolean(weapon),
  layoutCounts() {}, // Each count stays on its own card.
  createWeaponPanel() {
    const { slots, care } = this.loadout;
    this.hud = document.createElement("section");
    this.hud.className = "weapon-hud loadout-hud";
    this.hud.dataset.aimThrough = "";
    const cardHTML = slot => `<div class="loadout-card" data-weapon-slot="${slot}"><span class="slot-art"></span>` +
      '<span class="slot-ammo" hidden><span class="slot-ammo-row"><small></small></span>' +
      `<b></b><span class="loadout-mags">${MAGAZINE}<em></em><small></small></span></span></div>`;
    const item = key => `<kbd data-action-key="${key}">${actionKey(key)}</kbd><span class="slot-art"></span><em class="ui-count">0</em><small></small>`;
    this.hud.innerHTML = '<div class="loadout-vehicle" hidden><span></span><b></b></div>' +
      `<div class="loadout-top"><div class="loadout-deck">${slots.map(cardHTML).join("")}</div>` +
      `<button class="loadout-item" data-grenade-slot>${item("grenade")}</button>` +
      `<span class="loadout-item loadout-care">${item("care")}</span></div><div class="shot-feedback"></div>`;
    document.body.append(this.hud);
    this.vitalsHost = this.hud;
    this.vehicleLine = this.hud.querySelector(".loadout-vehicle");
    this.feedback = this.hud.querySelector(".shot-feedback");
    this.ammo = [];
    this.shownCounts = [];
    this.quickButtons = [];
    this.cards = [];
    for (const el of this.hud.querySelectorAll(".loadout-card")) {
      const slot = el.dataset.weaponSlot, [art, tag] = el.children, ammo = this.ammoSlots.indexOf(slot);
      if (ammo >= 0) {
        const mags = tag.querySelector(".loadout-mags");
        this.ammo[ammo] = { ...prepareAmmo(tag), count: tag.querySelector("b"), mags: mags.querySelector("em"), most: mags.querySelector("small") };
      }
      this.cards.push({ el, slot, art, icons: ammo >= 0 ? prepareIcons(Object.keys(WEAPONS)) : new Map(), icon: null });
    }
    const deck = this.hud.querySelector(".loadout-deck");
    deck.insertAdjacentHTML("beforeend", '<div class="loadout-card suit-rounds">' +
      `<span class="slot-art"><img src="${appleGun}" alt=""></span><span class="slot-ammo"><b></b><small></small>` +
      `<img class="field-round" alt="" src="${apple}"><span class="rounds-left"><i></i></span></span></div>`);
    this.suitRounds = deck.lastElementChild;
    const [grenade, careRow] = this.hud.querySelectorAll(".loadout-item");
    grenade.onclick = () => this.commands.holdRandom();
    this.stock = [[grenade, GRENADE_KINDS], [careRow, [care]]].map(([el, kinds]) => ({ el, kinds,
      count: el.querySelector(".ui-count"), most: el.lastElementChild, max: most(this.loadout, kinds[0]), entry: { art: el.querySelector(".slot-art"), icons: prepareIcons(kinds), icon: null } }));
    for (const { entry, kinds } of this.stock) showIcon(entry, kinds[0]);
    careRow.title = ITEMS[care].name;
  },
  // Use the chart's room seats. On a guest the local player has moved to
  // index zero, so array offsets would change every squad colour.
  prepareFlight(party, ownSeat) {
    if (party.length) {
      const own = this.vitalsHud.querySelector(".health-heart");
      own.style.setProperty("--seat", READY_MEDIA.colors[ownSeat]);
      own.innerHTML = `<b>${ownSeat + 1}</b>`;
    }
    this.squad = party.map(({ actor, seat }) => {
      const row = document.createElement("div");
      row.className = "squad-member";
      row.style.setProperty("--seat", READY_MEDIA.colors[seat]);
      row.innerHTML = `<b>${seat + 1}</b><span></span><i><i></i></i><em></em><small></small>`;
      const [, name, track, arrow, distance] = row.children;
      setText(name, actor.squadName ?? "");
      this.hud.insertBefore(row, this.vehicleLine);
      return { actor, row, fill: track.firstElementChild, arrow, distance };
    });
    this.fieldRounds = new Map();
    for (const [kind, gun] of Object.entries(this.loadout.guns)) {
      if (gun.grade) this.fieldRounds.set(kind, compatibleAmmo(kind)[gun.grade.index]);
    }
    const kinds = new Set(this.fieldRounds.values());
    for (const ui of this.ammo) {
      const mags = ui.mags.parentElement;
      mags.firstElementChild.outerHTML = RESERVE;
      ui.tag.insertAdjacentHTML("beforeend",
        `<span class="field-round"></span><span class="rounds-left"><i></i></span><span class="reload-hint" hidden></span>`);
      ui.candy = { art: ui.tag.querySelector(".field-round"), icons: prepareIcons(kinds) };
      ui.strip = ui.tag.querySelector(".rounds-left i");
      ui.hint = ui.tag.lastElementChild;
      ui.rounds = undefined;
    }
  },
  updateFlight(p, chart, yaw) {
    const { vitals, aim, player } = this.state();
    this.hud.classList.toggle("charted", chart);
    this.hud.classList.toggle("injured", vitals.health <= vitals.maxHealth * .35);
    for (const member of this.squad) {
      const { actor, row, fill, arrow, distance } = member;
      const state = actor.disconnected ? "연결 끊김" : actor.extracted ? "귀환" : actor.dead ? "쓰러짐" : "";
      const health = state ? 0 : Math.ceil(actor.health / vitals.maxHealth * 100);
      if (health !== member.health) {
        member.health = health;
        setStyle(fill, "width", health + "%");
        row.classList.toggle("injured", health <= 35);
      }
      if (member.state !== state) {
        member.state = state;
        row.classList.toggle("absent", !!state);
        setHidden(arrow, !!state);
        setText(distance, state);
        member.metres = null;
      }
      if (state) continue;
      const pos = actor.root.position, x = pos.x - p.x, z = pos.z - p.z;
      const metres = Math.round(groundDistance(p, pos));
      if (metres !== member.metres) {
        member.metres = metres;
        setText(distance, metres + " m");
        setHidden(arrow, metres < 3);
      }
      if (!arrow.hidden) {
        const angle = Math.round((Math.atan2(x, -z) + yaw) * 180 / Math.PI);
        if (member.angle !== angle) {
          member.angle = angle;
          setStyle(arrow, "transform", `rotate(${angle}deg)`);
        }
      }
    }
    return aim.ads > .1 || !!player.inBattle;
  },
  updateVehicle(player) {
    const v = player.vehicle || player.mounting;
    const seat = player.mounting ? v.spec.seats[0] : occupiedSeat(player);
    const hp = seat && (v.hullHp ?? Math.max(0, Math.ceil(vehicleHp(v))));
    const weapon = seat && v.spec.walker && v.spec.sentry;
    const speed = seat?.role === "driver" && !weapon ? Math.round(v.speed * 3.6) : null;
    const shells = weapon ? v.shellsLeft : null;
    if (seat === this.lastSeat && hp === this.lastHullHp && speed === this.lastSpeed && shells === this.lastShells) return;
    this.lastShells = shells;
    this.hud.classList.toggle("in-suit", !!weapon);
    if (weapon) {
      const card = this.suitRounds, rounds = card.querySelector("b");
      card.dataset.grade = weapon.label;
      setText(rounds, String(shells));
      rounds.classList.toggle("low", shells <= weapon.ammo * LOW);
      setText(card.querySelector("small"), "/" + weapon.ammo);
      setStyle(card.querySelector("i"), "width", (100 * shells / weapon.ammo) + "%");
    }
    this.lastSeat = seat;
    this.lastHullHp = hp;
    this.lastSpeed = speed;
    const el = this.vehicleLine;
    el.hidden = hp == null;
    this.hud.classList.toggle("mounted", !el.hidden && !personalGunSeat(player));
    if (el.hidden) return;
    const max = v.spec.hp;
    setText(el.firstElementChild, weapon ? seat.label : speed == null ? (seat.role === "gunner" ? "포탑" : "차량") :
      `${speed < 0 ? "R " : ""}${Math.abs(speed)} km/h`);
    setText(el.lastElementChild, `내구도 ${hp} / ${max}`);
    el.classList.toggle("low", hp <= max * LOW);
  },
  // Rounds in the gun, then its spare magazines (a gun loaded round by round: its spare rounds).
  writeAmmo(ui, gun, reloading) {
    const row = this.loadout.guns?.[gun.kind], size = row && !row.perShell ? row.capacity : 1;
    const low = gun.rounds <= (row?.capacity ?? 0) * LOW;
    setText(ui.count, String(gun.rounds));
    setText(ui.mags, String(Math.ceil(gun.reserve / size)));
    setText(ui.most, row ? `/${Math.ceil(row.maxReserve / size)}` : "");
    ui.count.classList.toggle("low", low);
    ui.mags.parentElement.classList.toggle("low", gun.reserve < size);
    if (!ui.candy || !row) return;
    if (ui.kind !== gun.kind) {
      ui.kind = gun.kind;
      showIcon(ui.candy, this.fieldRounds.get(gun.kind));
      ui.mags.parentElement.classList.toggle("shells", size === 1);
      // One tooth per round for short magazines, five per tooth on automatics.
      ui.strip.parentElement.style.setProperty("--teeth", row.capacity > 15 ? row.capacity / 5 : row.capacity);
    }
    setStyle(ui.strip, "width", Math.min(100, 100 * gun.rounds / row.capacity) + "%");
    setHidden(ui.hint, !low || reloading || (!gun.reserve && !!gun.rounds));
    if (!ui.hint.hidden) setText(ui.hint, gun.reserve ? actionKey("reload") + " 장전" : "탄약 없음");
  },
  refreshWeaponButtons() {
    const data = this.state(), { equipment } = data.session;
    if (!this.cards) return;
    let shown = null, first = null;
    for (const card of this.cards) {
      const item = equipment[card.slot], kind = item?.kind ?? null;
      if (card.kind !== kind) {
        card.kind = kind;
        const ui = this.ammo[this.ammoSlots.indexOf(card.slot)];
        if (ui?.candy) ui.rounds = undefined;
        showIcon(card, kind);
        const grade = this.loadout.guns?.[kind]?.grade;
        if (grade) {
          card.el.dataset.grade = grade.name + "  ·  " + grade.armor;
          card.el.style.setProperty("--grade-ink", grade.ink);
        } else delete card.el.dataset.grade;
        card.el.setAttribute("aria-label", `${LOADOUT_SLOT_NAMES[card.slot]} ${kind ? ITEMS[kind].name : "빈 슬롯"}`);
      }
      if (item) first ??= card;
      if (data.offhand ? card.slot === (data.focusSlot || FIREARM_SLOTS[0]) : item && item.id === data.selected) shown = card;
    }
    // Nothing in hand (fists, a grenade, put away): the last card stays, dimmed.
    this.hud.classList.toggle("away", !shown || Boolean(data.grenades?.held));
    shown ??= this.card?.kind ? this.card : first ?? this.card ?? this.cards[0];
    if (shown === this.card) return;
    const last = this.card;
    this.card = shown;
    shown.el.classList.add("on");
    if (!last) return;
    last.el.classList.remove("on");
    last.el.animate(FLIP_OUT, FLIP);
    shown.el.animate(FLIP_IN, FLIP);
  },
  // The counts beside the gun: its grenades and the care item.
  refreshGrenadeButton() {
    const { session, grenades } = this.state();
    if (!this.stock) return;
    for (const row of this.stock) {
      let amount = 0;
      for (const kind of row.kinds) amount += session.count(kind);
      if (row.amount === amount) continue;
      row.amount = amount;
      setText(row.count, String(amount));
      setText(row.most, amount > row.max ? "" : `/${row.max}`);
      row.el.classList.toggle("none", !amount);
      row.el.classList.toggle("low", amount === 1 && row.kinds[0] === this.loadout.care);
    }
    const held = GRENADE_KINDS.includes(grenades?.held) ? grenades.held : null, [row] = this.stock;
    row.el.classList.toggle("active", Boolean(held));
    showIcon(row.entry, held ?? row.kinds.find(kind => session.count(kind)) ?? session.raid?.grenade ?? row.kinds[0]);
  },
};
