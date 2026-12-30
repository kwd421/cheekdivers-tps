import { MAX_WEIGHT } from "../../content/inventory/items.js";
import { loadTier } from "../inventory/items.js";

// Provisional REEDLINE tuning, not claimed as Duckov's undisclosed exact values.
export const ROLL_RULES = Object.freeze({
  duration: 0.55,
  distance: 4.0,
  // Stamina per second while rolling, times the load tier's sprint drain
  // (design 2026-10-25); paid up front for the whole roll.
  staminaRate: 1.5,
  // CA_Dash.coolTime 0.5 s, counted from the roll's end (duckovsrc,
  // user 2026-11-05); the stamina cost stays ours.
  cooldown: 0.5,
  invulnerableFrom: 0.06,
  invulnerableTo: 0.32,
  // Just dodge (user 2026-11-14): an attack the invulnerability blocks by
  // justTo s into the roll gives back justRefund of the roll's stamina, once
  // a roll (trial).
  justTo: 0.14,
  justRefund: 0.5,
});
// Shoulder compresses, hips whip over, one boot catches the weight.
// Only the drawn clip and its lift table use this clock. Distance,
// stamina, aim lockout and the dodge window stay on simulation time.
export function rollPhase(t) {
  return t + .058 * Math.sin(2*Math.PI*(t-.39)) * Math.sin(Math.PI*t);
}
// The first part of the roll's time is the dive (reach, then hands on the
// ground); the flip fills the rest at a steady turn (design 2026-10-25).
export const FLIP_FROM = 0.18;
// The dive covers this share of the distance at an even speed; the flip
// covers the rest, slowing steadily to FLIP_END_SPEED of its starting speed
// (never to a stop, so the end is no roll on the spot).
export const DIVE_DISTANCE = 0.3, FLIP_END_SPEED = 0.3;
// Share of the roll's distance travelled by t (0..1 of the duration).
export const rollProgress = (t) => {
  if (t < FLIP_FROM) return DIVE_DISTANCE * t / FLIP_FROM;
  const u = (t - FLIP_FROM) / (1 - FLIP_FROM),
    v0 = 2 * (1 - DIVE_DISTANCE) / (1 + FLIP_END_SPEED);
  return DIVE_DISTANCE + v0 * u - v0 * (1 - FLIP_END_SPEED) * u * u / 2;
};
// A dive's (rules `dive`: { flight, getUp } s) share of its distance by t
// (0..1 of the duration): all of it in the flight, slowing to a stop as she
// lands; none while she lies and gets up.
export const diveProgress = (t, { duration, dive: { flight } }) => {
  const u = Math.min(1, t * duration / flight);
  return u * (2 - u);
};
// How far down she lies (0 standing, 1 flat) at `elapsed` s of a dive: down
// over its flight, flat until getUp before its end, up over getUp.
const ease = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
export function diveLie(elapsed, { duration, dive: { flight, getUp } }) {
  return Math.min(ease(elapsed / flight), 1 - ease((elapsed - (duration - getUp)) / getUp));
}
// Where a dive that can shoot lying (dive.fire) stops while she aims
// (dive.hold): its gun still up, before it goes down for the get-up.
export const diveRest = ({ duration, dive: { getUp, ready } }) => duration - getUp - ready;
// Her gun held up lying (0..1; 0 without dive.fire): brought up over
// dive.ready s once down, put down over as long before the get-up.
export function diveHold(elapsed, rules) {
  const dive = rules.dive;
  if (!dive?.fire) return 0;
  return Math.min(ease((elapsed - dive.flight) / dive.ready), 1 - ease((elapsed - diveRest(rules)) / dive.ready));
}
// Numeric state only. The caller owns placement and presentation timing.
// `rules`: the game's dodge (rules.dodge; ROLL_RULES when it has none): the
// same keys, and `dive` for a dive that ends lying (diveProgress), `stamina`
// for a fixed cost in place of the load's drain.
export class Roll {
  constructor(rules = ROLL_RULES) {
    this.rules = rules;
    this.elapsed = rules.duration;
    this.cooldown = 0;
    this.direction = { x: 0, z: 1 };
    // What this roll paid (DodgeRoll.start), whether it was a just dodge
    // yet, and the just dodges so far (an event count the view reads).
    this.paid = 0;
    this.just = false;
    this.justDodged = 0;
  }
  get active() { return this.elapsed < this.rules.duration; }
  get invulnerable() {
    return this.active && this.elapsed >= this.rules.invulnerableFrom &&
      this.elapsed <= this.rules.invulnerableTo;
  }
  // The cooldown runs once the roll is over (Duckov: since lastEndTime).
  tick(dt) { if (!this.active) this.cooldown = Math.max(0, this.cooldown - dt); }
  staminaCost(load, limit) {
    if (this.rules.stamina !== undefined) return this.rules.stamina;
    return loadTier(load, limit || MAX_WEIGHT).drain * this.rules.staminaRate * this.rules.duration;
  }
  // Weight off for now (user 2026-11-06): no overload shortens the roll.
  burden() {
    return 1;
    // return Math.max(0.65, 1 - Math.max(0, (load || 0) - (limit || MAX_WEIGHT)) * 0.025);
  }
  normalize() {
    const d = this.direction, scale = 1 / (Math.sqrt(d.x * d.x + d.z * d.z) || 1);
    d.x *= scale;
    d.z *= scale;
  }
  // false on failure, otherwise the up-front cost. No random draws or payment.
  start(x, z, yaw, { dead, inventoryOpen, stamina, loadWeight, carryLimit }) {
    if (this.active || this.cooldown > 0 || dead || inventoryOpen) return false;
    const cost = this.staminaCost(loadWeight, carryLimit);
    if (stamina < cost) return false;
    this.direction.x = x;
    this.direction.z = z;
    if (this.direction.x * this.direction.x + this.direction.z * this.direction.z < 0.001) {
      this.direction.x = Math.sin(yaw);
      this.direction.z = Math.cos(yaw);
    }
    this.normalize();
    this.elapsed = 0;
    this.just = false;
    return cost;
  }
  // An attack its invulnerability blocked: a just dodge inside the window's
  // front (invulnerableFrom..justTo), once a roll. Returns the stamina to
  // give back, else 0.
  justDodge() {
    if (!this.invulnerable || this.just || this.elapsed > this.rules.justTo) return 0;
    this.just = true;
    this.justDodged++;
    return this.paid * this.rules.justRefund;
  }
  // Called after the presentation has consumed its toss draws and landing.
  commitStart() { this.cooldown = this.rules.cooldown; }
  cancel() { this.elapsed = this.rules.duration; }
  // hold: a dive that can hold (dive.hold) stays lying at diveRest meanwhile.
  advance(dt, load, limit, hold = false) {
    const a = this.elapsed / this.rules.duration, rest = hold && this.rules.dive?.hold ? diveRest(this.rules) : Infinity;
    this.elapsed = Math.min(this.elapsed <= rest ? rest : this.rules.duration, this.elapsed + dt);
    const b = this.elapsed / this.rules.duration;
    const progress = this.rules.dive ? diveProgress : rollProgress;
    return this.rules.distance * (progress(b, this.rules) - progress(a, this.rules)) * this.burden(load, limit);
  }
  move(dt, position, space, crouched, load, limit, hold = false) {
    const beforeX = position.x, beforeZ = position.z;
    const distance = this.advance(dt, load, limit, hold);
    const next = space.resolveMove(position, this.direction.x * distance,
      this.direction.z * distance, 0.46, crouched ? 1.79 : 1.91);
    return { next, yaw: Math.atan2(this.direction.x, this.direction.z),
      moved: Math.hypot(next.x - beforeX, next.z - beforeZ) };
  }
  snapshot() {
    return { elapsed: this.elapsed, cooldown: this.cooldown,
      direction: [this.direction.x, this.direction.z] };
  }
  restore(value) {
    this.cancel();
    if (!value) return;
    this.elapsed = Math.max(0, Math.min(this.rules.duration, Number(value.elapsed) || 0));
    this.cooldown = Math.max(0, Math.min(this.rules.cooldown, Number(value.cooldown) || 0));
    if (Array.isArray(value.direction) && value.direction.length === 2 &&
        value.direction.every(Number.isFinite)) {
      this.direction.x = value.direction[0];
      this.direction.z = value.direction[1];
      this.normalize();
    }
    if (this.direction.x * this.direction.x + this.direction.z * this.direction.z < 0.1) {
      this.direction.x = 0;
      this.direction.z = 1;
    }
  }
}
