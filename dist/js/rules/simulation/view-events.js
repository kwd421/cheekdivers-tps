import { trim } from "../../engine/lib/object-shape.js";
import { SWAY_KEYS } from "./actor-snapshot.js";
// Co-op guests advance these presentation clocks once per draw. Keep this
// shared so an older host sending the same events cannot double-tick them.
export const GUEST_TICKS = new Set(["game.vehicles", "game.track", "game.updateCamera", "game.feedback",
  "feedback.update", "tracer.update", "grenade.effects", "ai.gravesUpdate", "ai.pulses"]);

// Ordered, structured-cloneable frame output. Records and nested payloads are
// pooled by event type, and remain snapshots until the entire frame is drained.
export class ViewEvents {
  constructor() { this.records = []; this.pools = new Map(); }
  take(type, actor) {
    let pool = this.pools.get(type);
    if (!pool) this.pools.set(type, pool = { records: [], used: 0 });
    const event = pool.records[pool.used++] ||= { type, actor, values: {} };
    event.actor = actor;
    this.records.push(event);
    return event.values;
  }
  emit(type, actor, values) {
    copyViewValues(this.take(type, actor), values);
  }
  clear() {
    for (const pool of this.pools.values()) pool.used = 0;
    this.records.length = 0;
  }
}

export function emitView(owner, type, values) {
  if (type === "actor.dispose") owner.snapshot?.remove(owner);
  if (type === "actor.visible") {
    owner.snapshotVisible = Boolean(values.visible);
    if (owner.snapshot) owner.snapshot.data[owner.snapshotRow + 18] = Number(owner.snapshotVisible);
  } else if (type === "actor.lie") owner.snapshot?.writePosition(owner);
  else if (type === "actor.roll" || type === "actor.rollCancel") owner.snapshot?.writePose(owner);
  owner.events?.emit(type, owner.eventActor ?? owner.id ?? "player", values);
}

function take(owner, type) {
  return owner.events?.take(type, owner.eventActor ?? owner.id ?? "player");
}
// The pooled values record of a new event, filled by the caller (undefined
// without an event sink): an event emitted every frame, or per actor per
// frame, makes no payload object.
export const viewValues = take;
export function positionView(owner) {
  owner.snapshot?.writePosition(owner);
  const e = take(owner, "actor.position");
  if (e) { const p = owner.position; e.x = p.x; e.y = p.y; e.z = p.z; }
}
export function yawView(owner, yaw) {
  owner.snapshot?.writeYaw(owner);
  const e = take(owner, "actor.yaw");
  if (e) e.yaw = yaw;
}
export function poseView(owner, name, phase, motion) {
  const pose = owner.snapshotPose ||= {};
  pose.name = name; pose.phase = phase;
  // The packed transform has no upper body. Keep the last player sample
  // available for the party row even when several ticks precede a send.
  if (owner.dodge) pose.upper = motion;
  pose.duck = motion?.duck ?? 0; pose.flinch = motion?.flinch ?? 0;
  pose.stride = motion?.stride ?? 0.22;
  pose.dx = motion?.direction?.x ?? 0; pose.dz = motion?.direction?.z ?? 0;
  pose.locomotionWeight = motion?.locomotionWeight ?? 0;
  for (let k = 0; k < SWAY_KEYS.length; k++) pose[SWAY_KEYS[k]] = motion?.[SWAY_KEYS[k]] ?? 0;
  owner.snapshot?.writePose(owner);
  const e = take(owner, "actor.pose");
  if (e) {
    e.name = name; e.phase = phase;
    copyViewValues(e.motion ||= {}, motion);
    e.motion.moveSpeed = owner.actualMovementSpeed ?? owner.lastMovement ?? 0;
  }
}
export function dpsView(owner) {
  const e = take(owner, "actor.dps");
  if (e) { e.peak = owner.dps.peak; e.total = owner.dps.total; }
}

// Copy plain data in place: callers can change their inputs before a boundary.
// Delete only vanished fields, keeping the common fixed-shape hot records fast.
// Numbers that three's math reads (a position, a turn, a matrix) travel as
// typed arrays (Float64Array) and are copied into one of the same kind
// (TypedArray.set): the generic copy below reads and stores every kind of
// value, so V8 holds the plain arrays it fills, and makes the plain number
// arrays it reads, generic ("object" elements); one such array handed to
// three's math let the optimised matrix code turn the matrices it met generic
// too, the actors' among them (found 2026-11-29).
export function copyViewValues(target, source) {
  for (const key in target) if (!source || !Object.hasOwn(source, key)) delete target[key];
  for (const key in source) {
    const value = source[key];
    if (value !== null && typeof value === "object") target[key] = copyViewArgument(viewValueTarget(target[key], value), value);
    else target[key] = value;
  }
}
const typed = (value) => ArrayBuffer.isView(value) && !(value instanceof DataView);
// The target a copy of value goes into: old when it is the same sort (a typed
// array of the same kind and length, a plain array, an object), else a new one.
export function viewValueTarget(old, value) {
  if (typed(value)) return old && old.constructor === value.constructor && old.length === value.length ? old : new value.constructor(value.length);
  const array = Array.isArray(value);
  return old && typeof old === "object" && !typed(old) && Array.isArray(old) === array ? old : (array ? [] : {});
}
export function copyViewArgument(target, value) {
  if (typed(value)) { target.set(value); return target; }
  if (Array.isArray(value)) trim(target, value.length);
  copyViewValues(target, value);
  return target;
}

// Game presentation arguments are plain snapshots, written straight to the pool.
export function gameView(owner, type, a, b, c) {
  const e = owner.events?.take(type, owner.eventActor ?? "game");
  if (!e) return;
  argument(e, "a", a); argument(e, "b", b); argument(e, "c", c);
}
function argument(e, key, value) {
  if (value !== null && typeof value === "object") e[key] = copyViewArgument(viewValueTarget(e[key], value), value);
  else e[key] = value;
}
export function statusView(owner) {
  const e = owner.events?.take("game.status", owner.eventActor ?? "game"), p = owner.player;
  if (!e) return;
  e.stamina = p.stamina; e.rolling = p.rolling;
  e.crouched = p.crouched; e.sprinting = p.sprinting;
}
