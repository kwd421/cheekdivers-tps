import { staggered } from "../simulation/knock.js";

// Outside the damage radius only take a short step. Never interrupt an
// existing knockdown, a protected landing, a mounted rider or a heavier hit.
export function shockwaveStep(target, hit, rule, strength) {
  const mass = target.profile?.mass ?? 1;
  if (!(strength > 0) || !rule?.step || target.forced || target.vehicle || target.character?.flight || target.profile?.inert ||
      mass > rule.blast.maxMass || target.vitals?.invulnerable || target.vitals?.sheltered || target.shield?.up) return;
  const dir = stepWay(target, hit);
  if (!dir) return;
  const duration = rule.step.seconds * strength;
  const speed = (hit.blast.pushSpeed ?? rule.blast.speed) * hit.pushScale / Math.sqrt(mass);
  target.forced = staggered(dir, duration, speed * duration, duration);
}

// Hit stagger (a game's rules.hitStagger = { seconds, step?, sway? };
// content/games/shoulder.js): one hit whose `stagger` is at or over the
// enemy's profile.staggerAt staggers it for `seconds`. Hits are each weighed
// alone, nothing adds up (a shotgun's pellets one by one); a stagger on a
// staggered enemy starts its time again. Staggered, it is held as a knocked
// enemy is (enemy.forced; AISystem, enemy/knock.js): no thinking, moving or
// attacking, and what it was doing is broken off, a windup too
// (enemy-fire.js). A knocked down enemy stays down. No staggerAt (null): it
// never staggers.
// step { distance (m), seconds, most }: the stagger pushes it back along the
// round's way, distance x stagger / staggerAt (to `most` times), over its
// profile.mass (1), in `seconds` (walls stop it). sway: hit-sway.js.
export function staggerOnHit(enemy, hit, rule) {
  const at = enemy.profile?.staggerAt;
  if (!rule || !enemy.alive || !(at > 0) || !(hit.stagger >= at)) return false;
  const held = enemy.forced;
  if (held && !held.stagger) return false;
  const step = rule.step, dir = step && stepWay(enemy, hit),
    distance = dir ? step.distance * Math.min(hit.stagger / at, step.most) / (enemy.profile.mass ?? 1) : 0;
  if (held) {
    held.seconds = held.stagger; held.age = 0;
    if (distance) held.dir = dir, held.push = step.seconds, held.speed = distance / step.seconds;
  } else enemy.forced = staggered(dir ?? hit.direction ?? null, rule.seconds, distance, step?.seconds);
  return true;
}
// The round's way on the ground (unit), else away from where it came from; null: none.
function stepWay(enemy, hit) {
  const p = enemy.position, d = hit.direction;
  const x = d ? d.x : hit.from ? p.x - hit.from.x : 0, z = d ? d.z : hit.from ? p.z - hit.from.z : 0, length = Math.hypot(x, z);
  return length > 1e-6 ? { x: x / length, z: z / length } : null;
}
