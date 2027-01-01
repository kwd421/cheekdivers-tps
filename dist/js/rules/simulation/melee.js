import { MELEE_COOLDOWN, UNARMED_DAMAGE, UNARMED_WEAK_DAMAGE } from "../../content/inventory/items.js";
import { MELEE_WEAPONS, WEAPONS } from "../../content/weapons.js";
import { Vec3 } from "../../engine/lib/math/vec3.js";

// Player strike rules; seconds, world metres, yaw in radians (Three r180 order).
// Bare hands are ours; a melee weapon in the V slot brings its own damage,
// rate, reach, landing time and piercing (content/weapons.js MELEE_WEAPONS).
// cue: the strike type on contact; sound: the hit sound (null: the recorded body hit); id: what
// struck ("fist", or the weapon kind), for an enemy's profile.strikeTaken and a
// pattern's struck trigger (content/ai/patterns.js).
export const MELEE_RULES = Object.freeze({ land: 0.24, reach: 1, cone: 0.45,
  pause: 0.4, eye: 1 });
const FISTS = Object.freeze({ id: "fist", damage: UNARMED_DAMAGE, weakDamage: UNARMED_WEAK_DAMAGE, cooldown: MELEE_COOLDOWN,
  reach: 1.5, land: MELEE_RULES.land, penetration: null, // reach: user 2026-11-13
  action: "punch", clipFrom: 0, clipUntil: 1, cue: "punch", sound: "punch" });
const ARMED = Object.fromEntries(Object.entries(MELEE_WEAPONS).map(([kind, { rules, visual }]) =>
  [kind, Object.freeze({ id: kind, damage: rules.damage, weakDamage: rules.damage * rules.critMultiplier, cooldown: 1 / rules.rate,
    reach: rules.reach, land: rules.land, penetration: rules.penetration,
    action: visual.action, clipFrom: visual.clipFrom ?? 0, clipUntil: visual.clipUntil ?? 1,
    cue: "blade", sound: rules.hitSound ?? null })]));
// Use the equipped gun's identity on the same contact event as axes and
// fists. It keeps its model and grip, so it needs no separate upper clip.
for (const [id, { traits }] of Object.entries(WEAPONS)) {
  ARMED[id] = Object.freeze({ ...FISTS, id, firearm: true, action: null,
    swing: traits.bayonet ? "swing:bayonet" : "swing:stock",
    reach: traits.bayonet ? 2 : FISTS.reach, cue: traits.bayonet ? "blade" : FISTS.cue,
    sound: traits.bayonet ? "bayonet" : "stock" });
}
export const meleeStrike = (kind) => ARMED[kind] || FISTS;
export function createMelee() { return { cooldown: 0, land: 0, strike: null, contact: false }; }
export function startMelee(state, strike = FISTS) {
  if (state.cooldown > 0) return false;
  state.strike = strike;
  state.contact = false;
  state.cooldown = strike.cooldown;
  state.land = strike.land;
  return true;
}
export function stepMeleeCooldown(state, dt) {
  state.cooldown = Math.max(0, state.cooldown - dt);
  if (!state.cooldown && state.land <= 0) state.strike = null;
}
export function stepMeleeLand(state, dt) {
  return state.land > 0 && (state.land -= dt) <= 0;
}
// Check the tool at contact, then let the elbows fold and catch back up
// with the original recovery. A miss travels through the same arc freely.
export function strikePhase(strike, age, contact = false) {
  if (age < strike.land) return age / strike.land;
  const t = age - strike.land, recovery = strike.cooldown - strike.land;
  if (!contact) return 1 + t / recovery;
  const stop = Math.min(.044, recovery * .2);
  if (t < stop) return 1 + .018 * t / stop;
  const u = (t - stop) / (recovery - stop);
  return 1.018 + .982 * u + .65 * u * (1 - u) ** 3;
}
export function selectMeleeTarget(position, yaw, enemies, blocked, reach = MELEE_RULES.reach) {
  const p = new Vec3().copy(position);
  for (const enemy of enemies) {
    if (!enemy.alive || p.distanceTo(enemy.position) > reach) continue;
    const delta = new Vec3().copy(enemy.position).sub(p).normalize(),
      forward = new Vec3(Math.sin(yaw), 0, Math.cos(yaw));
    if (forward.dot(delta) < MELEE_RULES.cone || blocked(
      { x: p.x, y: p.y + MELEE_RULES.eye, z: p.z },
      { x: enemy.position.x, y: enemy.position.y + MELEE_RULES.eye,
        z: enemy.position.z })) continue;
    return { enemy, normal: { x: -delta.x, y: -delta.y, z: -delta.z } };
  }
  return null;
}
export function rawDamage(weakPoint, strike = FISTS) { return weakPoint ? strike.weakDamage : strike.damage; }
