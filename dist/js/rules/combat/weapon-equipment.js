import { combatEvent, combatId } from "../simulation/combat-events.js";
import { playerWeaponRuntime } from "./held-weapon.js";
import { partsSignature } from "./weapon-mods.js";
import { weaponAmmo, normalizeAmmo, compatibleAmmo } from "./ammunition.js";
import { FIREARM_SLOTS, GUN_SLOTS, MELEE_SLOT } from "../../content/inventory/items.js";
import { weaponTraits } from "../../content/weapons.js";
import { rulesOf } from "../../content/games/rules-of.js";

// Akimbo: both pistols' reloads together take 1.5x one pistol's reload
// (user, 2026-11-01), one after the other (combat-system.js), so each runs
// at 0.75x its own time.
const AKIMBO_RELOAD = 0.75;

// Training-range guns (item.trial) fire every ammo type without bag rounds.
const TRIAL_RESERVE = 999;
// instance.reserve reads the bag of the combat owner that bound it. The accessors
// see the owner only through link: V8 can keep a deleted accessor alive in a
// shape shared with other session items, and a closure over the owner kept
// every disposed raid and shelter alive through it.
function reserveBinding(combat, instance) {
  // A map with its own hands (map.loadout): the gun's own spare rounds, a supply
  // pack's worth at first (HD1 AR-19: 6 of its 12 magazines,
  // https://helldivers.wiki.gg/wiki/AR-19_Liberator), one ammo type.
  const { map } = combat.ai, row = rulesOf(map).loadout && rulesOf(map).weaponRules?.guns?.[instance.kind];
  const link = { combat, spares: row && (combat.session.spares ??= new Map()) };
  if (row) {
    instance.ammoKind = compatibleAmmo(instance.kind)[row.grade?.index ?? 0];
    if (!link.spares.has(instance.id)) link.spares.set(instance.id, row.packRounds);
  }
  const accessors = {
    configurable: true,
    enumerable: false,
    get: () => instance.trial ? TRIAL_RESERVE : link.spares ? link.spares.get(instance.id)
      : link.combat.session.bag.count(weaponAmmo(instance)),
    set: (n) => {
      if (instance.trial) return;
      if (link.spares) return void link.spares.set(instance.id, n);
      const owner = link.combat,
        ammo = weaponAmmo(instance),
        used = owner.session.bag.count(ammo) - n;
      if (
        used > 0 &&
        owner.session.bag.consume(ammo, used, { smallestFirst: true })
      )
        owner.inventoryChanged = true;
    },
  };
  return { link, accessors };
}

export function releaseWeaponReserve(weapon) {
  const descriptor = Object.getOwnPropertyDescriptor(weapon.instance, "reserve");
  // A later combat owner may already have rebound this same session item.
  if (
    descriptor?.get === weapon.reserveAccessors.get &&
    descriptor?.set === weapon.reserveAccessors.set
  )
    delete weapon.instance.reserve;
  weapon.reserveLink.combat = null;
}

// CombatSystem methods. Weapon equipment: building gun models/runtimes from the equipped slots, drawing, switching and holstering.
export const weaponEquipmentMethods = {
  equipSlot(slot) {
    if (slot === MELEE_SLOT) return this.holdMelee();
    const item = this.session.equipment[slot];
    // Its gun takes the ammo tag and T (ammo-switch.js).
    if (item) this.focusSlot = slot;
    // Akimbo already has both pistols in hand: the key only moves the focus.
    if (item && item.id === this.offhand?.instance.id) return combatEvent(this, "hud.weapons");
    if (item) this.equip(item.id, Boolean(this.active));
  },
  // Empty hand + V selects the dedicated melee item (or fists).
  holdMelee() {
    if (this.fists) return;
    this.holster();
    this.fists = true;
    this.updateStowed();
    combatEvent(this, "hud.weapons");
  },
  // Equipped guns not in hand go on the body (weapon-stow.js): long guns on
  // the back, pistols in the hip holsters (right first).
  updateStowed() {
    combatEvent(this, "weapon.stowed", this.active?.instance.id, this.offhand?.instance.id, this.fists);
  },
  // Akimbo (design 2026-10-25): both gun slots hold pistols and one is drawn;
  // the other goes in the left hand. Left click fires slot 1, right click
  // slot 2, hip fire only.
  akimboPartner(weapon) {
    const [a, b] = FIREARM_SLOTS.map((slot) => this.session.equipment[slot]);
    if (!a || !b || !weaponTraits(a.kind).akimbo || !weaponTraits(b.kind).akimbo || this.session.akimbo === false) return null;
    const other = weapon.instance.id === a.id ? b : weapon.instance.id === b.id ? a : null;
    return other ? this.weapons.get(other.id) || null : null;
  },
  setOffhand(weapon) {
    // The right-hand pistol reloads at the akimbo rate too, also when the
    // partner is equipped after it was drawn.
    if (this.active?.runtime) this.active.runtime.reloadScale = weapon ? AKIMBO_RELOAD : 1;
    if (this.offhand === weapon) return;
    this.offhand?.runtime?.cancelReload();
    if (this.offhand?.runtime) this.offhand.runtime.reloadScale = 1;
    this.offhand = weapon;
    combatEvent(this, "weapon.offhand", combatId(this, weapon));
    if (weapon) {
      weapon.runtime ||= this.weaponRuntime(weapon);
      weapon.runtime.reloadScale = AKIMBO_RELOAD;
      weapon.runtime.captureHome();
    }
  },
  // A gun put away mid-reload starts the reload again when drawn back
  // (user 2026-11-05); akimbo counts either pistol.
  putAway() {
    this.meleeBuffer.clear();
    if (this.melee?.strike) this.cancelStrike();
    const runtime = this.active?.runtime;
    if (!runtime) return;
    runtime.resumeReload = runtime.reloading || this.offhandReload || Boolean(this.offhand?.runtime?.reloading);
    this.offhandReload = false;
    runtime.cancelReload();
  },
  holster() {
    this.putAway();
    this.setOffhand(null);
    this.fists = false;
    this.aim.reset();
    this.active = null;
    this.selected = null;
    this.selectedSlot = null;
    this.holstered = true;
    this.drawRemaining = 0.25;
    combatEvent(this, "weapon.set", null);
    this.updateStowed();
    combatEvent(this, "hud.weapons");
  },
  syncEquipment() {
    const equipped = GUN_SLOTS.map(slot => this.session.equipment[slot]).filter(Boolean);
    const firearms = equipped;
    for (const [id, weapon] of this.weapons) {
      if (
        equipped.some(
          (i) =>
            i.id === weapon.instance.id &&
            partsSignature(i) === weapon.partsKey,
        )
      )
        continue;
      weapon.runtime?.cancelReload();
      releaseWeaponReserve(weapon);
      if (this.active === weapon) {
        combatEvent(this, "weapon.set", null);
        this.active = null;
        this.selected = null;
      }
      if (this.offhand === weapon) this.setOffhand(null);
      combatEvent(this, "weapon.release", combatId(this, weapon));
      this.weapons.delete(id);
    }
    for (const instance of equipped) {
      const kind = instance.kind;
      if (this.weapons.has(instance.id)) continue;
      normalizeAmmo(instance);
      const { link: reserveLink, accessors: reserveAccessors } = reserveBinding(this, instance);
      Object.defineProperty(instance, "reserve", reserveAccessors);
      this.weapons.set(instance.id, {
        instance,
        runtime: null,
        partsKey: partsSignature(instance),
        reserveAccessors,
        reserveLink,
      });
      combatEvent(this, "weapon.create", combatId(this, this.weapons.get(instance.id)), instance);
    }
    if (!this.active && firearms[0] && !this.holstered)
      this.equip((this.session.equipment[this.selectedSlot] || firearms[0]).id);
    if (this.active)
      this.selectedSlot =
        GUN_SLOTS.find(
          (slot) =>
            this.session.equipment[slot]?.id === this.active.instance.id,
        ) || null;
    if (this.active) this.setOffhand(this.akimboPartner(this.active));
    this.updateStowed();
    combatEvent(this, "weapon.equipment", {
      helmet: !!this.session.equipment.helmet,
      vest: !!this.session.equipment.vest,
      backpack: !!this.session.equipment.backpack,
    });
    combatEvent(this, "hud.weapons");
    this.shotResolution.flight.configure();
  },
  focusWeapon() {
    const item = this.focusSlot && this.session.equipment[this.focusSlot];
    const weapon = item && this.weapons.get(item.id);
    return this.offhand && (weapon === this.active || weapon === this.offhand) ? weapon : this.active;
  },
  weaponRuntime(weapon) { return playerWeaponRuntime(this, weapon); },
  equip(id, swap = false) {
    // Kind fallback reads old saves; runtime ownership is always the unique item ID.
    let next =
      this.weapons.get(id) ||
      [...this.weapons.values()].find((w) => w.instance.kind === id);
    // Akimbo: the slot 1 pistol is always the right hand's (drawn from the
    // right hip), so drawing slot 2 draws the pair the same way; drawn from
    // the left hip into the right hand, the arms crossed.
    const partner = next && this.akimboPartner(next);
    if (partner && this.session.equipment[FIREARM_SLOTS[1]]?.id === next.instance.id) next = partner;
    if (!next || next === this.active) return;
    this.fists = false;
    this.putAway();
    this.aim.reset();
    this.active = next;
    this.selected = next.instance.id;
    this.selectedSlot =
      GUN_SLOTS.find(
        (slot) => this.session.equipment[slot]?.id === this.selected,
      ) || null;
    this.holstered = false;
    this.drawRemaining = weaponTraits(next.instance.kind).draw;
    // Drawing the left-hand pistol: it leaves the left hand first (the
    // mount would otherwise drop it when the partner takes that hand).
    if (next === this.offhand) this.setOffhand(null);
    // Drawn from its place on the body over the draw time.
    combatEvent(this, "weapon.set", combatId(this, this.active), this.drawRemaining, swap);
    this.active.runtime ||= this.weaponRuntime(this.active);
    this.setOffhand(this.akimboPartner(next));
    // The hold may have moved (akimbo spreads the guns apart).
    this.active.runtime.captureHome();
    this.updateStowed();
    this.player.setPose(this.player.crouched ? "crouch" : "ready");
    combatEvent(this, "hud.weapons");
  },
};
