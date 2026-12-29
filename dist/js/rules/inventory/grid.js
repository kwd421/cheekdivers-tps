import { ITEMS } from "../../content/inventory/items.js";
import { dimensions, itemWeight } from "./items.js";

// Two stacks merge when they are the same kind with the same pin and trial marks.
export const stacksWith = (a, b) => a.kind === b.kind && (ITEMS[a.kind]?.stack || 1) > 1 &&
  Boolean(a.pinned) === Boolean(b.pinned) && Boolean(a.trial) === Boolean(b.trial);

export class InventoryGrid {
  constructor(width, height, entries = [], secure = false) {
    Object.assign(this, { width, height, secure });
    this.entries = entries;
  }
  get weight() {
    return this.entries.reduce((sum, e) => sum + itemWeight(e.item), 0);
  }
  entry(id) {
    return this.entries.find((e) => e.item.id === id);
  }
  canPlace(value, x, y, rotated = false, ignoreId = null) {
    if (this.secure && !ITEMS[value.kind].secure) return false;
    const [w, h] = dimensions(value, rotated);
    if (
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      x < 0 ||
      y < 0 ||
      x + w > this.width ||
      y + h > this.height
    )
      return false;
    return this.entries.every((e) => {
      if (e.item.id === ignoreId) return true;
      const [ew, eh] = dimensions(e.item, e.rotated);
      return x + w <= e.x || x >= e.x + ew || y + h <= e.y || y >= e.y + eh;
    });
  }
  findSpace(value, ignoreId = null) {
    for (const rotated of [false, true])
      for (let y = 0; y < this.height; y++)
        for (let x = 0; x < this.width; x++)
          if (this.canPlace(value, x, y, rotated, ignoreId))
            return { x, y, rotated };
    return null;
  }
  place(value, position = null) {
    if (this.entry(value.id)) return false;
    const p = position || this.findSpace(value);
    if (!p || !this.canPlace(value, p.x, p.y, p.rotated)) return false;
    this.entries.push({ item: value, ...p });
    return true;
  }
  // Put an item in (bought, rewarded, made: user 2026-11-06): it tops up the
  // stacks of its kind first, the rest takes a free space. All or nothing;
  // false leaves everything as it was.
  add(value) {
    if (this.entry(value.id)) return false;
    const max = ITEMS[value.kind]?.stack || 1, fills = [];
    let left = value.quantity;
    for (const { item } of this.entries) {
      if (!left || !stacksWith(item, value)) continue;
      const n = Math.min(left, max - item.quantity);
      if (n > 0) { fills.push([item, n]); left -= n; }
    }
    if (left && !this.findSpace(value)) return false;
    for (const [item, n] of fills) item.quantity += n;
    value.quantity = left;
    return !left || this.place(value);
  }
  move(id, x, y, rotated = false) {
    const entry = this.entry(id);
    if (!entry || !this.canPlace(entry.item, x, y, rotated, id)) return false;
    Object.assign(entry, { x, y, rotated });
    return true;
  }
  remove(id) {
    const index = this.entries.findIndex((e) => e.item.id === id);
    return index < 0 ? null : this.entries.splice(index, 1)[0].item;
  }
  count(kind) {
    return this.entries.reduce(
      (n, e) => n + (e.item.kind === kind ? e.item.quantity : 0),
      0,
    );
  }
  consume(kind, amount, { smallestFirst = false } = {}) {
    if (amount < 0 || this.count(kind) < amount) return false;
    // Spend small reserve stacks first without moving surviving grid entries.
    const entries = smallestFirst
      ? this.entries
          .filter((entry) => entry.item.kind === kind)
          .sort((a, b) => a.item.quantity - b.item.quantity)
      : [...this.entries];
    for (const entry of entries) {
      if (entry.item.kind !== kind) continue;
      const n = Math.min(amount, entry.item.quantity);
      entry.item.quantity -= n;
      amount -= n;
      if (entry.item.quantity === 0) this.remove(entry.item.id);
      if (amount === 0) break;
    }
    return true;
  }
  // Pull every item forward in reading order (row by row), closing gaps left
  // by taken items. Keeps the old layout if anything would not fit.
  compact() {
    const order = [...this.entries].sort((a, b) => a.y - b.y || a.x - b.x);
    const before = this.entries;
    this.entries = [];
    for (const e of order) {
      const p = this.findSpace(e.item);
      if (!p) {
        this.entries = before;
        return false;
      }
      this.entries.push({ ...e, ...p });
    }
    return true;
  }
  resized(width, height) {
    const next = new InventoryGrid(width, height, [], this.secure);
    // Return a proposed layout; never partially mutate ownership on failure.
    const entries = [...this.entries].sort((a, b) => {
      const da = dimensions(a.item),
        db = dimensions(b.item);
      return db[0] * db[1] - da[0] * da[1];
    });
    for (const e of entries) if (!next.place(e.item)) return null;
    return next;
  }
  toJSON() {
    return {
      width: this.width,
      height: this.height,
      secure: this.secure,
      entries: this.entries,
    };
  }
  static from(value) {
    return new InventoryGrid(
      value.width,
      value.height,
      value.entries,
      value.secure,
    );
  }
}
