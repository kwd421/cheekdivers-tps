import { trim } from "../../engine/lib/object-shape.js";
import { copyViewValues, emitView } from "./view-events.js";

// Personal confirmation follows the same recipient as the owning HUD.
export function localCue(owner, key) {
  emitView(owner, "audio.play", { name: "cue", args: [key] });
}

// Panned blasts include distance. The 3D mix uses the local listener instead.
export function soundBlast(audio, center, blast, distance) {
  const panLevel = Math.max(0.25, 1 - distance / 40), sound = blast.sound ?? "blast";
  if (sound === "fizzle") audio.fizzle?.(1, center, blast.snaps ?? [0], panLevel);
  else if (sound && blast.weight) audio.explosion?.(blast.soundLevel ?? 1, center, sound, panLevel, blast.weight);
  else if (sound) audio.explosion?.(blast.soundLevel ?? 1, center, sound, panLevel);
}

function arg(args, i, value) {
  if (!value || typeof value !== "object") { args[i] = value; return; }
  const array = Array.isArray(value), old = args[i];
  const out = old && typeof old === "object" && Array.isArray(old) === array ? old : array ? [] : {};
  if (array) trim(out, value.length);
  copyViewValues(out, value);
  args[i] = out;
}

function soundArgs(events, actor, name, count) {
  const event = events.take("audio.play", actor), args = event.args ||= [];
  event.name = name;
  trim(args, count);
  return args;
}

// A player actor broadcasts in world space. Its combat actor reaches only that listener.
export function playerSound(owner, name, a, b, c) {
  if (!owner.events) return;
  const count = arguments.length - 2;
  const args = soundArgs(owner.events, owner.eventActor, name, count);
  if (count > 0) arg(args, 0, a);
  if (count > 1) arg(args, 1, b);
  if (count > 2) arg(args, 2, c);
}

// Sound commands carry values; synthesis and its randomness belong to the view.
export function audioEvents(events, fleet) {
  const audio = {};
  for (const name of ["door", "footstep", "whistle", "weapon", "swish", "roll", "hit", "hurt",
    "line", "cue", "pin", "clink", "fizzle", "explosion", "whiz"]) audio[name] = function(a, b, c, d) {
    const count = arguments.length, args = soundArgs(events, "ai", name, count);
    if (count > 0) arg(args, 0, a);
    if (count > 1) arg(args, 1, b);
    if (count > 2) arg(args, 2, c);
    if (count > 3) arg(args, 3, d);
    for (let i = 4; i < count; i++) arg(args, i, arguments[i]);
  };
  // Share the seat snapshot's vehicle index. Temporary hazards have no seat.
  const vehicles = new WeakMap();
  fleet?.forEach((v, index) => vehicles.set(v, index));
  let serial = 0;
  function vehicle(type, name, detail) {
    const v = detail.vehicle;
    if (!vehicles.has(v)) vehicles.set(v, --serial);
    const event = events.take(type, "ai"), spec = event.spec ||= {};
    const id = vehicles.get(v);
    spec.sounds = v.spec.sounds;
    spec.startIdle = v.spec.startIdle;
    for (const key in event)
      if (key !== "name" && key !== "vehicle" && key !== "spec" && !Object.hasOwn(detail, key)) delete event[key];
    for (const key in detail) {
      if (key === "vehicle") continue;
      const value = detail[key];
      if (value && typeof value === "object") copyViewValues(event[key] ||= {}, value);
      else event[key] = value;
    }
    event.name = name; event.vehicle = id;
  }
  audio.vehicle = (name, detail) => vehicle("audio.vehicle", name, detail);
  audio.vehicleEngine = detail => vehicle("audio.vehicleEngine", undefined, detail);
  return audio;
}
