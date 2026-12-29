import { viewValueTarget, copyViewArgument } from "./view-events.js";
import { soundBlast } from "./audio-events.js";
import { sphereDistance } from "../../engine/areas.js";

// Arguments are plain snapshots; identity arguments are stable numeric IDs.
// No rest array or temporary payload on the hot path.
export function combatEvent(combat, type, a, b, c, d) {
  if (type === "player.sync" || type === "box.update") combat.player.snapshot?.write(combat.player);
  const e = combat?.events?.take(type, combat.eventActor ?? "combat");
  if (!e) return;
  argument(e, "a", a); argument(e, "b", b);
  argument(e, "c", c); argument(e, "d", d);
}
function argument(e, key, value) {
  if (value && typeof value === "object") e[key] = copyViewArgument(viewValueTarget(e[key], value), value);
  else e[key] = value;
}
// A wreck can push nearby vehicles without a second damage pass. Let the incoming shell supply the
// recording when it already plays the same sound.
export function wreckEvent(combat, at, floor, { blast }, shell) {
  if (blast.impulse) combat.grenades?.blastObjects(at, blast, true);
  const incoming = shell?.sound === "muffin" ? "blast" : shell?.sound ?? "blast";
  if (!shell || incoming !== (blast.sound ?? "blast"))
    soundBlast(combat.ai.audio, at, blast, sphereDistance(at, combat.player.position));
  combatEvent(combat, "grenade.explode", at, floor, blast);
}
// Resource identity is separate from event data (like actorsById). Keep retired
// resources until their removal event is consumed, even within the same frame.
export function combatId(combat, object, fresh = false) {
  if (!combat || !object) return null;
  const ids = combat.eventIds ||= new WeakMap();
  let id = fresh ? undefined : ids.get(object);
  if (id === undefined) {
    id = combat.nextEventId = (combat.nextEventId || 0) + 1;
    ids.set(object, id);
    (combat.eventObjects ||= new Map()).set(id, object);
  }
  return id;
}

export function combatKey(combat, object) {
  const ids = combat.frameKeys ||= new WeakMap();
  let id = ids.get(object);
  if (id === undefined) { id = combat.nextFrameKey = (combat.nextFrameKey || 0) + 1; ids.set(object, id); }
  return id;
}
