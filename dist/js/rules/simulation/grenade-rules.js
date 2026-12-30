import { random as simulationRandom } from "../simulation/context.js";
import { clamp, lerp } from "../../engine/lib/math/scalar.js";
// Thrown on a lob toward the aim point, bounce on Jolt,
// explode after the fuse. Blast damage falls off by ring (BLAST_RINGS) and needs an
// unobstructed line from the blast to the target's chest (walls, doors and
// crates shelter). AI hearing follows Duckov Grenade.cs (duckovsrc 31af938):
// each bounce makes a 20 m noise, at most 3, at least 0.3 s apart; the
// explosion itself (ExplosionManager.CreateExplosion) makes no AI sound.
// fuse/radius/damage are not on the Duckov wiki and stay authored.
export const GRENADE = Object.freeze({
  sound: "muffin",
  fuse: 2.6,
  radius: 6.5,
  damage: 95,
  throwRange: 14,
  bounceSoundRange: 20,
  bounceSounds: 3,
  bounceSoundGap: 0.3,
  cooldown: 0.9,
});
// Blast damage by ring, like a target: within each share of the radius
// (from the centre) the blast deals that share of its damage (design
// 2026-10-26; three bands, 0-50 / 50-75 / 75-100% of the radius, user
// 2026-10-28).
export const BLAST_RINGS = Object.freeze([[0.5, 1], [0.75, 0.7], [1, 0.4]]);
export const GRAVITY = 9.81;
// A left click without aiming is a quick toss: reach share of the throw
// range, thrown flat (horizontal speed, m/s) instead of lobbed (design
// 2026-10-26). Either throw twists the reticle right and back.
export const QUICK_THROW = Object.freeze({ reach: 0.6, speed: 17 });
export const BALL = Object.freeze({ radius: 0.06, restitution: 0.3, friction: 0.7, density: 900, angularDamping: 0.4, linearDamping: .05 });
// Only the reserved shell pool accelerates faster, keeping a steep arc even on a short flight.
export const SHELL = Object.freeze({ ...BALL, linearDamping: 0, gravityFactor: 10 });
// Thrown things tumble end over end along their flight (user 2026-11-13: they
// only turned once landed), speed rad/s +- vary share; ours.
export const TUMBLE = Object.freeze({ speed: 13, vary: 0.3 });
// The flight's tumble: about the level axis across its heading, the top going forward.
export function throwSpin(velocity, random = simulationRandom, out = {}) {
  const len = Math.hypot(velocity.x, velocity.z);
  if (!len) return null;
  const w = TUMBLE.speed * (1 + (random() * 2 - 1) * TUMBLE.vary) / len;
  out.x = velocity.z * w; out.y = 0; out.z = -velocity.x * w;
  return out;
}
// A weight in its base stops a grenade fast: once on the floor it rolls at
// most ROLL_DISTANCE m, slowing evenly to a stop (user, 2026-10-28).
export const ROLL_DISTANCE = 0.5;
// A call's beacon starts its call once it lies still (its speed under this, m/s), not as it first touches down (user 2026-11-10).
export const BEACON_STILL = 0.15;
// Then its laser rises out of it (s, quickening from the ground: support-calls-view.js), and the call starts as it tops out (user 2026-11-10).
export const BEACON_RISE = 0.3;
// Both the live fuse and the deck's time to first impact start at rest.
export const beaconDelay = call => call.callSeconds + (call.activationIncludesCast ? -call.castSeconds : BEACON_RISE);

export function throwOrigin(p, yaw, out = {}) {
  out.x = p.x + Math.sin(yaw) * 0.45; out.y = p.y + 1.45; out.z = p.z + Math.cos(yaw) * 0.45;
  return out;
}
export function throwReach(origin, aim, yaw, quick, out = {}, range = GRENADE.throwRange) {
  let dx = aim.x - origin.x, dz = aim.z - origin.z;
  const distance = Math.hypot(dx, dz),
    reach = Math.min(range * (quick ? QUICK_THROW.reach : 1), Math.max(1.5, distance));
  if (distance > 1e-3) { dx *= reach / distance; dz *= reach / distance; }
  else { dx = Math.sin(yaw) * reach; dz = Math.cos(yaw) * reach; }
  out.dx = dx; out.dz = dz; out.reach = reach;
  return out;
}
// The throw follows the hand and the pitch of the camera. Looking down
// flattens the release, looking up trades speed for height. No target ray.
export function viewThrowVelocity(direction, { speed, lift, lobSpeed }, out = { velocity: {} }) {
  const { x, y, z } = direction;
  const down = Math.max(0, -y);
  const rise = y + lift / (1 + 3.6 * down) ** 2;
  const power = speed + (lobSpeed - speed) * clamp(y * 1.6, 0, 1);
  const k = power / ((1 + 5 * down * down) * Math.hypot(x, rise, z));
  out.velocity.x = x * k; out.velocity.y = rise * k; out.velocity.z = z * k;
  out.time = 2 * Math.max(0, out.velocity.y) / GRAVITY;
  return out;
}
export function throwVelocity(origin, dx, dz, reach, floorY, quick, out = { velocity: {} }) {
  return throwAtTime(origin, dx, dz, floorY, quick ? reach / QUICK_THROW.speed : 0.55 + reach * 0.045, out);
}
function throwAtTime(origin, dx, dz, floorY, time, out) {
  const targetY = floorY + 0.1;
  out.velocity.x = dx / time;
  out.velocity.y = (targetY - origin.y + 0.5 * GRAVITY * time * time) / time;
  out.velocity.z = dz / time;
  out.time = time;
  return out;
}

// Aim through the bore at the target plus the drop over the requested
// flight. Jolt applies gravity before moving each fixed step.
export function lobVelocity(origin, target, distance, { angle, elevation, bore }, out, step = 0) {
  if (distance <= 0) return false;
  const g = GRAVITY * SHELL.gravityFactor, time = elevation?.flightTime ?? 0;
  const reach = distance - (bore?.z ?? 0), height = bore?.height ?? 0;
  const lift = target.y + SHELL.radius - origin.y + .5 * g * time * (time + step);
  const aim = Math.atan2(lift, reach) - Math.asin(height / Math.hypot(reach, lift));
  const degrees = elevation ? clamp(aim * 180 / Math.PI, elevation.min, elevation.max) : angle;
  const a = degrees * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const forward = bore ? bore.z + bore.length * c - height * s : 0;
  const up = bore ? bore.length * s + height * c : 0;
  const dx = (target.x - origin.x) / distance, dz = (target.z - origin.z) / distance;
  out.origin.set(origin.x + forward * dx, origin.y + up, origin.z + forward * dz);
  // Recompute the time from the muzzle for a clamped barrel.
  const climb = target.y + SHELL.radius - out.origin.y;
  const rise = (distance - forward) * s / c, drop = rise - climb;
  if (drop <= 0 || rise <= 2 * climb) return false;
  out.time = Math.sqrt(2 * drop / g + .25 * step * step) - .5 * step;
  out.velocity.set(target.x - out.origin.x, rise, target.z - out.origin.z).divideScalar(out.time);
  out.elevation = degrees;
  return true;
}
// Direct landings keep their physical footprint. Only the TPS rules add a fringe.
export function shockwaveRadius(blast, launch) {
  return blast.vertical || blast.slam || blast.overhead ? blast.radius : blast.radius * (1 + (launch?.shockwaveExtra ?? 0));
}
// Keep the edge gentle even on heavy ordnance. This is also the initial
// speed fraction of the short, non-damaging step outside the blast.
export function blastPushScale(distance, blast, launch) {
  const edge = launch && blast.pushSpeed ? .25 * Math.min(1, launch.speed / blast.pushSpeed) : .25;
  return Math.max(edge, 1 - distance / blast.radius);
}
// Same pressure at the nearest surface for intact fittings and loose material.
export function blastPressure(distance, blast, launch, reach=shockwaveRadius(blast,launch)) {
  if (distance>=reach || blast.overhead) return 0;
  return Math.sqrt(reach*(blast.pushSpeed??reach))*blastPushScale(distance,blast,launch);
}
// Damage stops at radius, even when pressure can still displace the target.
export function blastDamage(distance, blast = GRENADE) {
  if (blast.innerRadius !== undefined && distance <= blast.innerRadius) return blast.innerDamage ?? blast.damage;
  if (blast.falloff === false) return distance < blast.radius ? blast.damage : 0;
  if (blast.falloff === "linear" || blast.falloff === "quick") {
    if (distance >= blast.radius) return 0;
    const inner = blast.innerRadius ?? 0, x = (distance - inner) / (blast.radius - inner);
    const remaining = 1 - (blast.falloff === "quick" ? Math.sqrt(x) : x);
    return lerp(blast.edgeDamage ?? 0, blast.damage, remaining);
  }
  return blast.damage * (BLAST_RINGS.find(([share]) => distance <= share * blast.radius)?.[1] ?? 0);
}
export function aboveFloor(y, floorY) {
  return y - floorY > BALL.radius + 0.04;
}
export function rollLanding(t, v, out = {}) {
  out.x = t.x; out.z = t.z; out.speed = Math.hypot(v.x, v.z);
  return out;
}
// Slow the tangent to the contact plane. Keeping world Y instead would
// launch the ball up a hill or drive it into the ground on the way down.
export function surfaceRoll({ skid, brake }, v, first, step, normal) {
  const rebound = v.dot(normal);
  v.addScaledVector(normal, -rebound);
  const keep = first ? skid : 1 - Math.min(1, brake * step / Math.max(.001, v.length()));
  v.multiplyScalar(keep).addScaledVector(normal, rebound);
  return keep;
}
export function rollLeft(landed, t) {
  return Math.max(0, 1 - Math.hypot(t.x - landed.x, t.z - landed.z) / ROLL_DISTANCE);
}
export function rollVelocity(landed, left, v, out = {}) {
  const speed = Math.hypot(v.x, v.z), cap = landed.speed * left;
  if (speed > cap) {
    const k = speed > 0 ? cap / speed : 0;
    out.x = v.x * k; out.y = v.y; out.z = v.z * k;
    return out;
  }
  return null;
}
export function rollSpin(w, left, out = {}) {
  out.x = w.x * left; out.y = w.y * left; out.z = w.z * left;
  return out;
}
