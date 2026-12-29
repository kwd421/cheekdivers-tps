import { FALL_PUSH } from "../../content/combat/fall-push.js";
import { GRAVITY } from "./grenade-rules.js";
import { clamp } from "../../engine/lib/math/scalar.js";
import { ANIMATION } from "./animation-signals.js";
import { knockedDown } from "./knock.js";

// How a hit throws a body (content/combat/fall-push.js):
// kept on the actor (target.fallPush, reused) by the damage pipeline and sent
// with its fall (shot-resolution.js fellEnemy) or knock, where the view's
// ragdoll shows it (view/actors/chibi-ragdoll.js). A surviving blast or ram victim
// also moves through the ordinary collision-checked knock.
//   hit.push: its FALL_PUSH row (a shot's when not given), hit.pushScale its
//   scale, hit.pushDir {x, z} the way (else the shot's direction, else away
//   from hit.from, else back from hit.normal).
export function recordFallPush(target, hit, launch = hit.launch) {
  // A wreck hits its crew before they leave the hull. Resolve the throw
  // from the exit point once the model is visible (traversal-runtime.js).
  if (launch && target.vehicle?.broken && hit.push === FALL_PUSH.blast && target.combat) {
    target.combat.wreckHit = { from: hit.from, push: hit.push, pushScale: hit.pushScale, launch };
    return;
  }
  const mass = target.profile?.mass ?? 1;
  const thrown = launch && !target.vehicle && !target.character?.flight && !target.profile?.inert && mass <= launch.maxMass;
  if (!thrown && hit.armorBlocked) return;
  const row = hit.push ?? FALL_PUSH.shot, out = target.fallPush ||= { x: 0, y: 0, z: 0, where: "", tip: 0, kind: "" };
  let dx = 0, dz = 0;
  const way = hit.pushDir ?? hit.direction;
  if (way) { dx = way.x; dz = way.z; }
  else if (hit.from) { dx = target.position.x - hit.from.x; dz = target.position.z - hit.from.z; }
  else if (hit.normal) { dx = -hit.normal.x; dz = -hit.normal.z; }
  // At the exact centre (e.g. a shell falling from above), topple backwards.
  if (thrown && !dx && !dz) { dx = -Math.sin(target.yaw); dz = -Math.cos(target.yaw); }
  const length = Math.hypot(dx, dz);
  const scale = hit.pushScale ?? 1;
  // Blast tuning is independent of damage, armour and remaining HP.
  const launchSpeed = hit.blast?.pushSpeed ?? launch?.speed;
  const speed = (thrown && launchSpeed != null ? launchSpeed / Math.sqrt(mass) : row.speed) * scale;
  out.x = length > 1e-6 ? dx / length * speed : 0;
  out.z = length > 1e-6 ? dz / length * speed : 0;
  // A burst at the feet lifts more than a burst at chest height. Keep the
  // fringe weak, and let a car hit settle before the fixed recovery ends.
  const ground = thrown && launch.groundLift && hit.burstHeight < .75 ? clamp((.75 - hit.burstHeight) / .45, 0, 1) : 0;
  const lift = ground ? row.lift + launch.groundLift * ground * scale * scale : row.lift;
  const cap = ground ? launchSpeed : thrown ? GRAVITY * (launch.push + launch.down) / 2 : Infinity;
  out.y = Math.min(lift * speed, cap, hit.blast?.maxLift ?? Infinity);
  out.where = row.where;
  out.tip = row.tip ?? 0;
  out.kind = row.kind;
  if (thrown && speed > 0) {
    if (target.vitals?.dead) {
      // Enemy falls are already emitted by ShotResolution.fellEnemy.
      if (target.combat) target.signalAnimation(ANIMATION.fall, { push: fallPushValues(out) });
    } else if (!hit.direction) {
      // The impact of an explosive round is followed by its area hit.
      // Only the latter throws survivors, once, away from the explosion.
      target.forced = knockedDown({ x: out.x / speed, z: out.z / speed }, launch, speed);
      // Keep the horizontal push unchanged. Wait for the ragdoll to land.
      if (ground) target.forced.seconds = Math.max(target.forced.seconds, 2 * out.y / GRAVITY + .12);
      if (launch.down) target.signalAnimation?.(ANIMATION.knock, { push: fallPushValues(out), seconds: target.forced.seconds });
    }
  }
  return out;
}

// The push to send with a fall or knock: a copy (events keep their values).
export function fallPushValues(push) {
  return push && { x: push.x, y: push.y, z: push.z, where: push.where, tip: push.tip, kind: push.kind };
}
