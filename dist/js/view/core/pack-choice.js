import { selectPack } from "../../content/pack-selection.js";

import { PACKS } from "../../content/pack-registry.js";

let id = "";
try {
  id = new URLSearchParams(globalThis.location?.search || "").get("pack") || "";
  if (id) globalThis.localStorage?.setItem("reedline-pack", id);
  else id = globalThis.localStorage?.getItem("reedline-pack") || "";
} catch {
  // storage blocked: the URL alone decides
}
selectPack(id, PACKS);
