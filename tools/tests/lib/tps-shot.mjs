// Shots for the third-person game's tests (tps-fire, tps-firing-line).
import { TPS_CAMERA } from "../../../dist/js/content/camera/tps.js";
import { Vec3 } from "../../../dist/js/engine/lib/math/vec3.js";
import { at, dt } from "./field-raid.mjs";

// One bullet from the gun at `from` to the point `to`; what it struck (or null).
export async function shoot(sim, from, to, { policy = sim.combat.shotInput.policy, shooter = sim.player, aimOnActor = false, weak = [], damage = 1 } = {}) {
  const resolver = sim.combat.shotResolution, struck = [], contact = resolver.contact;
  resolver.contact = function (shot, hit) {
    const out = contact.call(this, shot, hit);
    struck.push({ target: hit.target ?? null, weakPoint: hit.weakPoint, damage: hit.damage, raw: hit.raw, point: hit.point.clone(), lift: shot.lift });
    return out;
  };
  const shot = resolver.prepareShot({ shooter, muzzle: from, aim: to, policy, aimOnActor, weakPointAimed: weak.length > 0, weakTargets: weak.map(id => [id, "head"]),
    rules: { damage, range: 60, projectileSpeed: 120, pellets: 1, critMultiplier: 2, distanceFalloff: false } });
  resolver.resolvePellet(shot, new Vec3().copy(to).sub(shot.origin).normalize());
  resolver.finishShot(shot);
  for (let i = 0; i < 40 && resolver.flight.active.length; i++) sim.step(dt);
  resolver.contact = contact;
  return struck[0] ?? null;
}
// One of her bullets from `from` to `to` at `speed` m/s, let go (no steps).
export function launch(sim, from, to, speed) {
  const resolver = sim.combat.shotResolution;
  const shot = resolver.prepareShot({ shooter: sim.player, muzzle: from, aim: to, policy: sim.combat.shotInput.policy,
    aimOnActor: false, weakPointAimed: false, weakTargets: [],
    rules: { damage: 1, range: 60, projectileSpeed: speed, pellets: 1, critMultiplier: 1, distanceFalloff: false } });
  resolver.resolvePellet(shot, new Vec3().copy(to).sub(shot.origin).normalize());
  resolver.finishShot(shot);
}
// What the shots of `shooter` strike from now on, in order.
export function contacts(sim, shooter) {
  const resolver = sim.combat.shotResolution, struck = [], { contact } = resolver;
  resolver.contact = function (shot, hit) {
    if (shot.shooter === shooter) struck.push({ target: hit.target ?? null, point: hit.point.clone(), lift: shot.lift });
    return contact.call(this, shot, hit);
  };
  return Object.assign(struck, { end() { resolver.contact = contact; } });
}
// Her held gun fired once as the trigger does (CombatSystem.shoot), without
// its scatter; what the bullet struck.
export async function trigger(sim, muzzle) {
  const { combat } = sim, { aim } = combat, struck = contacts(sim, sim.player), cone = Object.getOwnPropertyDescriptor(aim, "coneDegrees");
  Object.defineProperty(aim, "coneDegrees", { value: 0, configurable: true });
  combat.shoot(null, { ...combat.active.runtime.rules, damage: 1 }, muzzle);
  if (cone) Object.defineProperty(aim, "coneDegrees", cone); else delete aim.coneDegrees;
  for (let i = 0; i < 60 && combat.shotResolution.flight.active.length; i++) sim.step(dt);
  struck.end();
  return struck;
}
export const still = (sim, member, x, z) => { const enemy = at(sim, member, x, z); sim.ai.freeze(enemy, true); return enemy; };

// The camera over the right shoulder of a player at 0, looking at a point.
export function cameraAt(target) {
  const C = TPS_CAMERA, eye = new Vec3(), dir = new Vec3();
  let yaw = 0, pitch = 0;
  for (let i = 0; i < 40; i++) {
    dir.set(Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    const up = C.armLength * Math.sin(pitch);
    eye.set(-Math.cos(yaw) * C.shoulder + Math.sin(yaw) * up, C.pivot + C.shoulderUp + C.armLength * Math.cos(pitch),
      Math.sin(yaw) * C.shoulder + Math.cos(yaw) * up).addScaledVector(dir, -C.adsDistance);
    dir.copy(target).sub(eye).normalize();
    yaw = Math.atan2(dir.x, dir.z); pitch = -Math.asin(dir.y);
  }
  // The rig looks down at most pitchMax: a point steeper under it is not one the crosshair goes on.
  return { eye, dir, yaw, reachable: pitch <= C.pitchMax * Math.PI / 180 };
}
