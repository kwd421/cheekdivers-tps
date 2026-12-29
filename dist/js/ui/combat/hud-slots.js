import { ITEMS } from "../../content/inventory/items.js";
import { BITE } from "../../content/item-media.js";
import { itemIcon } from "../inventory/icons.js";

// The HUD's slot pieces, built once when the raid loads.
export function prepareIcons(kinds, bites = false) {
  const template = document.createElement("template"), byKind = new Map();
  for (const kind of kinds) {
    const art = [], variants = bites && ITEMS[kind]?.wear === BITE.wear ? BITE.centres.length : 0;
    for (let i = 0; i <= variants; i++) {
      template.innerHTML = itemIcon(kind, i ? (i - 0.5) / (BITE.centres.length - 1) : 0);
      const node = template.content.firstElementChild;
      node.remove();
      art.push(node);
    }
    byKind.set(kind, art);
  }
  return byKind;
}
export function showIcon(slot, kind, bite = 0) {
  const variants = slot.icons.get(kind);
  const index = bite <= 0.001 ? 0 : Math.min(BITE.centres.length, Math.ceil(bite * (BITE.centres.length - 1)));
  const icon = variants?.[index] ?? variants?.[0] ?? null;
  if (slot.icon === icon) return;
  slot.icon?.remove();
  slot.icon = icon;
  if (icon) slot.art.prepend(icon);
}

export function prepareAmmo(tag) {
  const row = tag.querySelector(".slot-ammo-row");
  return { tag, row, name: row.firstElementChild, count: tag.querySelector("b") };
}
