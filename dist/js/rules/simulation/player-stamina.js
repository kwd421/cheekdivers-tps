import { settleNumbers } from "../../engine/lib/object-shape.js";
import { MAX_WEIGHT } from "../../content/inventory/items.js";
import { loadTier } from "../inventory/items.js";

export const PLAYER_MAX_STAMINA = 100;
// Duckov's Pain buff (#1081, https://escapefromduckov.net/wiki/buffs/1081):
// on a hit, mobility -30% for 0.5 s (one stack, a new hit restarts it) and 5
// stamina. Its recoil control -0.3 has no stat here; the player's kick x1.3
// stands in for it, ours. Enemies take it too, without the stamina, and their
// aim does not shake with it (user 2026-11-06).
export const PAIN = Object.freeze({ seconds: 0.5, mobility: 0.7, stamina: 5, recoil: 1.3 });
export const painFactor = (state) => (state?.painTime > 0 ? PAIN.recoil : 1);
export function applyPain(state) {
  state.painTime = PAIN.seconds;
  if (!state.tireless && Number.isFinite(state.stamina)) state.stamina = Math.max(0, state.stamina - PAIN.stamina);
}

// A game's own legs (rules.movement; the third-person game's, Helldivers 2's):
// { walk, sprint, crouch } m/s and stamina { max, drain, regen, regenMoving
// (per s), delay (s after a sprint), recover (the share back before a
// spent sprint starts again) }, no load tier. Without it, the shared numbers below.
const SHARED = Object.freeze({ walk: 3.25, sprint: 5.5, crouch: 1.65,
  stamina: Object.freeze({ max: PLAYER_MAX_STAMINA, regen: 27, regenMoving: 18, delay: .45, recover: 25 }) });
// State stays on the caller-owned player. No copied state or save-time latches.
export function initStamina(state, movement = null) {
  state.movement = movement;
  state.maxStamina = (movement ?? SHARED).stamina.max;
  state.stamina = state.maxStamina;
  state.sprinting = false;
  state.exhausted = false;
  state.recoveryDelay = 0;
  state.painTime = 0;
  settleNumbers(state, ["maxStamina", "stamina", "recoveryDelay", "painTime"]);
}
const legs = state => state.movement ?? SHARED;
export function recoverStamina(state, dt, moving) {
  const { stamina } = legs(state);
  state.recoveryDelay = Math.max(0, state.recoveryDelay - dt);
  if (!state.recoveryDelay)
    state.stamina = Math.min(state.maxStamina, state.stamina + dt * (moving ? stamina.regenMoving : stamina.regen));
  if (state.stamina >= stamina.recover) state.exhausted = false;
}
export function selectSprint(state, length, crouched, healing, aiming, sprint, toggle) {
  if (state.stamina >= legs(state).stamina.recover) state.exhausted = false;
  state.sprinting = length > 0 && !crouched && !healing && !aiming &&
    !state.exhausted && (sprint || toggle) && state.stamina > 3;
}
export function stepStamina(state, dt, moving, load, limit) {
  const tier = loadTier(load, limit || MAX_WEIGHT);
  state.painTime = Math.max(0, (state.painTime || 0) - dt);
  if (state.sprinting && !state.tireless) {
    state.stamina = Math.max(0, state.stamina - dt * (state.movement?.stamina.drain ?? tier.drain));
    state.recoveryDelay = legs(state).stamina.delay;
    if (state.stamina <= 3) state.exhausted = true;
  } else recoverStamina(state, dt, moving);
  return tier;
}
export const WALK_SPEED = SHARED.walk;
// m/s; a game's own legs (state.movement) carry no load tier.
export function movementSpeed(state, tier, crouched, healing, aiming, rules, position, zones) {
  const m = legs(state), load = state.movement ? null : tier;
  let speed = crouched ? m.crouch * (load?.crouch ?? 1)
    : (state.sprinting ? m.sprint : m.walk) * (load?.speed ?? 1);
  speed *= rules?.moveSpeedMultiplier ?? 1;
  if (healing) speed *= 0.45;
  if (state.painTime > 0) speed *= PAIN.mobility;
  // A status slow (rules/combat/status-effects.js).
  speed *= state.statusMobility ?? 1;
  // No gun: CharacterMainControl.AdsWalkSpeedMultiplier returns 0.5.
  if (aiming) speed *= rules?.adsWalkSpeedMultiplier ?? 0.5;
  for (const zone of zones || [])
    if (Math.hypot(position.x - zone.x, position.z - zone.z) < zone.radius)
      speed *= zone.factor;
  return speed;
}
// The game's pace (rules pace { up, down } m/s2): the velocity `v` { x, z }
// goes toward (tx, tz) by so much a second; `down` while that slows her
// (a key let go, a turn back or aside), `up` otherwise. Shared by the rules
// and the co-op guest's prediction.
export function paceStep(v, tx, tz, pace, dt) {
  const ex = tx - v.x, ez = tz - v.z, off = Math.hypot(ex, ez),
    most = (ex * v.x + ez * v.z < 0 ? pace.down : pace.up) * dt, k = off > most ? most / off : 1;
  v.x += ex * k; v.z += ez * k;
  return Math.hypot(v.x, v.z);
}
// A wall absorbs the part of the intended step the collision solver blocked.
// Without this the next reversal has to brake a speed the actor never reached.
export function limitPace(v, moved, step) {
  if (moved < step) {
    const k = moved / step;
    v.x *= k;
    v.z *= k;
  }
}
export function holdRollStamina(state) {
  state.sprinting = false;
  state.recoveryDelay = 0.55;
}
// A just dodge's stamina back (rules/actors/dodge-roll.js blocked).
export function refundRollStamina(state, amount) {
  state.stamina = Math.min(state.maxStamina, state.stamina + amount);
  if (state.stamina >= legs(state).stamina.recover) state.exhausted = false;
}
export function payRollStamina(state, cost) {
  if (!state.tireless) state.stamina -= cost;
  if (state.stamina <= 3) state.exhausted = true;
  state.recoveryDelay = 0.55;
  state.sprinting = false;
}
