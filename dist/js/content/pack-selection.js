// One raw selection before content tables are evaluated; no platform access.
let selection = "", selected = false, locked = false;

let injected = null;
export function takePackInjections() { return injected; }

export function selectPack(id, packs = null) {
  if (locked || selected) throw new Error("Content pack selection is locked");
  if (packs && Object.keys(packs).some(key => key === "base"))
    throw new Error("Reserved content pack id");
  injected = packs;
  selection = id;
  selected = true;
}

export function takePackSelection() {
  locked = true;
  return selection;
}
