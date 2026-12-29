import { springStep } from "../../engine/lib/math/scalar.js";
import { SWAY_KEYS } from "../simulation/actor-snapshot.js";

// A hit's sway (a game's rules.hitStagger.sway; content/games/shoulder.js):
// every landed hit on an enemy kicks the body the way the round went, and a
// spring brings it back, overshooting a little; hits add up (to `most`). An
// additive layer drawn over whatever the body plays (the view's skins:
// chibi-procedural.js, grey-appearance.js, rigged-appearance.js); it moves no
// hit volume and stops nothing (the stagger does: hit-stagger.js).
// Its angles (rad, in the body's frame), in SWAY_KEYS order (actor-snapshot.js):
//   pitch  the body leans back (a round from the front)
//   lean   the body leans to its right (a round from its left)
//   twist  the body turns to its right, its right shoulder back (a round
//          from the front on its right side)
//   nod    the head tips back
//   tilt   the head leans to its right
// rule: { frequency (Hz), damping (ratio, under 1), kick (rad at size 1),
//   twitch (the size of a hit under the unit's staggerAt, per its share of it),
//   most (rad, any angle), reference (the stagger that is size 1 for a unit
//   that never staggers), parts: { body, head } (by the part hit: the share
//   of the kick the body's and the head's angles take) }.
// size: stagger / staggerAt (or / reference; to most / kick), times twitch for
// a hit under the unit's staggerAt; over the unit's profile.mass (1).
const STILL = 1e-4, BODY_RADIUS = 0.43;
const clamp1 = v => Math.max(-1, Math.min(1, v));

export class HitSway {
  constructor(rule) {
    this.rule = rule;
    // [angle, rate] per SWAY_KEYS.
    this.values = new Float64Array(SWAY_KEYS.length * 2);
    // Moving (or just come to rest, to be posed once at rest).
    this.live = false;
    // To be posed this frame (the enemy's swayStep).
    this.due = false;
  }
  // The size of a hit of `stagger` on a unit of `profile` (0: none).
  size(profile, stagger) {
    const at = profile.staggerAt, share = Math.min(stagger / (at > 0 ? at : this.rule.reference), this.rule.most / this.rule.kick);
    if (!(share > 0)) return 0;
    return (at > 0 && stagger >= at ? share : share * this.rule.twitch) / (profile.mass ?? 1);
  }
  // One landed hit (damage.js hit: stagger, direction | from | normal, point, location).
  kick(enemy, hit) {
    const rule = this.rule, size = this.size(enemy.profile, hit.stagger);
    if (!(size > 0)) return false;
    let dx = 0, dz = 0;
    const p = enemy.position;
    if (hit.direction) { dx = hit.direction.x; dz = hit.direction.z; }
    else if (hit.from) { dx = p.x - hit.from.x; dz = p.z - hit.from.z; }
    else if (hit.normal) { dx = -hit.normal.x; dz = -hit.normal.z; }
    const length = Math.hypot(dx, dz);
    if (!(length > 1e-6)) return false;
    dx /= length; dz /= length;
    // The body's forward and right (its model's +x is its left).
    const yaw = enemy.yaw ?? 0, fx = Math.sin(yaw), fz = Math.cos(yaw), rx = -fz, rz = fx;
    const forward = dx * fx + dz * fz, side = dx * rx + dz * rz;
    // Where it landed off the middle (to the body's radius): the turn r x F about up.
    const radius = enemy.bodyProfile?.radius ?? BODY_RADIUS, at = hit.point;
    const ox = at ? clamp1(((at.x - p.x) * rx + (at.z - p.z) * rz) / radius) : 0,
      oz = at ? clamp1(((at.x - p.x) * fx + (at.z - p.z) * fz) / radius) : 0;
    const part = rule.parts[hit.location === "head" || hit.head ? "head" : "body"],
      body = part.body * size * rule.kick, head = part.head * size * rule.kick;
    this.push(0, -forward * body);
    this.push(1, side * body);
    this.push(2, clamp1(oz * side - ox * forward) * body);
    this.push(3, -forward * head);
    this.push(4, side * head);
    this.live = true;
    return true;
  }
  // An angle's kick as a rate whose first swing peaks at `angle` from rest,
  // the rate held to the one that peaks at `most`.
  push(k, angle) {
    const { frequency, damping, most } = this.rule, z = Math.sqrt(1 - damping * damping),
      rate = 2 * Math.PI * frequency * Math.exp(damping / z * Math.atan2(z, damping)), v = this.values;
    v[k * 2 + 1] = Math.max(-most * rate, Math.min(most * rate, v[k * 2 + 1] + angle * rate));
  }
  // The frame's spring; whether it is to be posed (moving, or just come to rest).
  step(dt) {
    if (!this.live) return false;
    const { frequency, damping, most } = this.rule, v = this.values;
    let moving = false;
    for (let i = 0; i < v.length; i += 2) {
      v[i] = Math.max(-most, Math.min(most, springStep(v, i, frequency, damping, dt)));
      if (Math.abs(v[i]) > STILL || Math.abs(v[i + 1]) > STILL * 10) moving = true;
      else v[i] = v[i + 1] = 0;
    }
    this.live = moving;
    return true;
  }
  // Its angles into a pose input (SWAY_KEYS).
  write(input) {
    for (let k = 0; k < SWAY_KEYS.length; k++) input[SWAY_KEYS[k]] = this.values[k * 2];
  }
}
