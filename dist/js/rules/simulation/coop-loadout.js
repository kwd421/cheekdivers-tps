import { gameFor } from "../../content/games/index.js";
import { decodeLoadout } from "./loadout.js";
import { createKitSession } from "./kit-session.js";

export function createCoopSession(mapId, choice) {
  const loadout = decodeLoadout(gameFor(mapId).kit, choice);
  if (!loadout) throw new Error("장비를 다시 선택해 주십시오.");
  return createKitSession(mapId, loadout);
}
