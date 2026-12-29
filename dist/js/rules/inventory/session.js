import { ITEMS, BAG_COLUMNS, QUICK_SLOTS } from "../../content/inventory/items.js";
import { PLAYER_MAX_HEALTH } from "../../content/combat/vitals.js";
import { simulationId } from "../simulation/context.js";
import { createItem, fitsEquipmentSlot, itemWeight, bagRows, carryLimit } from "./items.js";
import { InventoryGrid } from "./grid.js";

// A sortie owns a kit and the drops shared with its squad. A snapshot only
// travels between the host, the worker and the view for this sortie.
export class GameSession {
  constructor({ snapshot } = {}) {
    this.revision = 0;
    this.listeners = new Set();
    if (snapshot) {
      this.restore(snapshot);
      return;
    }
    this.worldMinutes = 600;
    this.upgrades = {};
    this.history = [];
    this.raid = null;
    this.health = PLAYER_MAX_HEALTH;
    this.bleeding = 0;
    this.quickSlots = Array(QUICK_SLOTS).fill(null);
    this.equipment = {
      primary: null, sidearm: null, support: null, melee: null,
      helmet: createItem("helmet"), vest: createItem("vest"),
      backpack: createItem("backpack"), accessory: null,
    };
    this.bag = new InventoryGrid(BAG_COLUMNS, bagRows(this.equipment.backpack));
  }
  snapshot() {
    const { worldMinutes, quickSlots, bag, equipment, health, bleeding, upgrades, raid, history } = this;
    return { worldMinutes, quickSlots, bag, equipment, health, bleeding, upgrades, raid, history };
  }
  restore(snapshot) {
    const { worldMinutes, quickSlots, bag, equipment, health, bleeding, upgrades, raid, history } = snapshot;
    Object.assign(this, { worldMinutes, quickSlots, equipment, health, bleeding, upgrades, raid, history });
    const grid = g => new InventoryGrid(g.width, g.height, g.entries);
    this.bag = grid(bag);
    if (raid) for (const drop of Object.values(raid.containers)) if (drop.grid) drop.grid = grid(drop.grid);
  }
  startRaid(mapId) {
    if (this.raid) return this.raid.mapId === mapId ? "" : "진행 중인 출격 있음";
    this.raid = {
      id: simulationId() || String(Date.now()), mapId,
      containers: {}, enemies: {}, doors: {}, elapsed: 0, dropRevision: 0,
    };
    this.changed();
    return "";
  }
  finish(type) {
    if (!this.raid) return;
    this.history.push({ type, mapId: this.raid.mapId, items: this.bag.entries.length });
    this.raid = null;
    this.changed();
  }
  die() { this.finish("lost"); }
  extract() { this.finish("extracted"); }
  get clockHour() {
    return this.raid?.fixedHour ?? (this.worldMinutes / 60) % 24;
  }
  advanceClock(dt) {
    if (this.raid?.fixedHour == null && dt > 0) this.worldMinutes += dt * .5;
  }
  changed() {
    this.notifyChange();
  }
  notifyChange() {
    this.revision++;
    for (const fn of this.listeners) fn();
  }
  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  // The host picks the drop by proximity. Weapons keep both the chamber
  // and their own reserve, even across different players on a single tick.
  recover(drop) {
    const { kitSlot: slot, grid } = drop;
    const gun = grid?.entries[0]?.item;
    if (this.raid?.containers[drop.id] !== drop || !fitsEquipmentSlot(gun, slot)) return false;
    const previous = this.equipment[slot];
    if (previous) {
      const swapped = new InventoryGrid(grid.width, grid.height);
      if (!swapped.place(previous)) return false;
      drop.grid = swapped;
      drop.name = ITEMS[previous.kind].name;
    } else delete this.raid.containers[drop.id];
    this.equipment[slot] = gun;
    if (drop.spares != null) (this.spares ??= new Map()).set(gun.id, drop.spares);
    if (previous) {
      drop.spares = this.spares?.get(previous.id);
      this.spares?.delete(previous.id);
    }
    this.raid.dropRevision++;
    this.changed();
    return true;
  }
  get carryLimit() { return carryLimit(this.equipment.backpack); }
  get weight() {
    return this.bag.weight + Object.values(this.equipment).reduce((n,i) => n + (i ? itemWeight(i) : 0), 0);
  }
  count(kind) { return this.bag.count(kind); }
  consume(kind, count) {
    if (this.count(kind) < count) return false;
    this.bag.consume(kind, count);
    return true;
  }
  locate(id) {
    const item = this.bag.entry(id)?.item;
    return item ? { item, grid: this.bag } : null;
  }
  drawDurability(id, amount, whole) {
    const item = this.bag.entry(id)?.item;
    if (!(item?.durability > 0) || (whole && item.durability < amount)) return 0;
    const taken = Math.min(amount, item.durability);
    item.durability -= taken;
    if (item.durability <= 1e-6) this.bag.remove(id);
    return taken;
  }
  mostUsed(kind) {
    let best = null;
    for (const { item } of this.bag.entries)
      if (item.kind === kind && (!best || item.durability < best.durability)) best = item;
    return best?.id ?? null;
  }
}
