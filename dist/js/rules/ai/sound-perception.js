// Range eligibility follows the inspected Duckov sound contract. Strength is a
// ranking/rendering value; it must not silently shorten this hard radius.
export const DEFAULT_HEARING_ABILITY = 1;
export const STEP_RADIUS = Object.freeze({ walk: 8, run: 13 });

export function finiteSoundPosition(position) {
  return Boolean(position && Number.isFinite(position.x) &&
    Number.isFinite(position.y) && Number.isFinite(position.z));
}

export function listenerHearingAbility(listener) {
  const value = listener?.hearingAbility ?? listener?.profile?.hearingAbility ??
    DEFAULT_HEARING_ABILITY;
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

// These are REEDLINE event adapters for the inspected public SoundTypes.
// Explicit warnings use alert, which bypasses the ordinary team filter.
export function sourceSoundType(kind) {
  return kind === "alarm" || kind === "allyHit" || kind === "casualty" ? "alert"
    : kind === "gunshot" || kind === "impact" ? "combatSound" : "unknowNoise";
}

// A listener with `profile.hearing` (kind -> metres it hears that kind at, or true for
// as far as it carries) hears only those kinds; field-combat.js. Without it, all.
const heardKind = (event, listener) => listener?.profile?.hearing?.[event.kind];

export function ignoresSound(event, listener) {
  // The alarm call is for the player alone (ai/enemy/perception.js ALARM).
  if (event.kind === "alarm") return true;
  if (listener?.profile?.hearing && !heardKind(event, listener)) return true;
  if (sourceSoundType(event.kind) === "alert") return false;
  // A teammate's ordinary sound is ignored; a missing source has no team.
  return event.source === listener ||
    Boolean(listener?.team && listener.team === event.source?.team);
}

export function soundAudibility(event, listener, { planar = true, inclusive = false } = {}, out = {}) {
  const position = listener?.position;
  if (!finiteSoundPosition(event?.position) || !finiteSoundPosition(position) ||
      !Number.isFinite(event.radius) || event.radius <= 0) return null;
  const limit = heardKind(event, listener), heard = event.radius * listenerHearingAbility(listener);
  const radius = typeof limit === "number" ? Math.min(heard, limit) : heard;
  if (!Number.isFinite(radius) || radius <= 0) return null;
  const distance = Math.hypot(position.x - event.position.x,
    position.z - event.position.z, planar ? 0 : position.y - event.position.y);
  if (!Number.isFinite(distance) || (inclusive ? distance > radius : distance >= radius))
    return null;
  out.distance = distance; out.radius = radius; out.strength = Math.max(0, 1 - distance / radius);
  return out;
}
