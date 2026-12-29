import { BASE_PACK } from "./base-pack.js";
import { takePackSelection, takePackInjections } from "./pack-selection.js";

// Local content overrides for weapons, items, actors and field rules.
// The base pack is always present in the game and its worker.
export const PACKS = Object.freeze({ base: BASE_PACK, ...(takePackInjections() || {}) });

const id = takePackSelection();
export const PACK_ID = PACKS[id] ? id : "base";
export const PACK = PACKS[PACK_ID];

export const packText = (s) =>
  typeof s === "string" ? (PACK.text || []).reduce((t, [a, b]) => t.split(a).join(b), s) : s;

// Merge pack overrides into one table entry; untouched entries stay as built.
export function packed(table, key, def) {
  const over = PACK[table]?.[key];
  const out = { ...def, ...BASE_PACK[table]?.[key], ...(over || {}) };
  if (def.tasks) out.tasks = def.tasks.map((task, i) => ({
    ...task, ...BASE_PACK[table]?.[key]?.tasks?.[i], ...over?.tasks?.[i],
  }));
  for (const field of ["name", "description", "brief", "title", "route", "exits", "debrief", "tag", "label"])
    if (typeof out[field] === "string" && !over?.[field]) out[field] = packText(out[field]);
  if (out.tasks) out.tasks = out.tasks.map((task, i) => ({ ...task,
    ...(typeof task.label === "string" && !over?.tasks?.[i]?.label ? { label: packText(task.label) } : {}),
  }));
  return out;
}

// Extend before packed overrides (weapons extend theirs in content/weapons.js). Never mutate the original table or reorder it.
export function added(table, base) {
  const extra = PACK.add?.[table] || {};
  for (const key of Object.keys(extra)) {
    if (Object.hasOwn(base, key)) throw new Error(`Content add collision: ${table}.${key}`);
    if (table === "items" && extra[key].category === "weapon" &&
        !Object.hasOwn(PACK.add?.weapons || {}, key))
      throw new Error(`Missing weapon rules: ${key}`);
  }
  return { ...base, ...extra };
}

// Substitute arguments once; inserted values are never interpreted as templates.
export function contentText(key, args = {}) {
  const template = PACK.messages?.[key] ?? BASE_PACK.messages[key];
  return (PACK.messages?.[key] !== undefined ? template : packText(template)).replace(/\{(\w+)\}/g, (match, name) =>
    Object.hasOwn(args, name) ? String(args[name]) : match);
}
