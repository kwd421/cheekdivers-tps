import { rulesOf } from "../../content/games/rules-of.js";
import { weaponMuzzle } from "../../content/actors/weapon-builder-rules.js";
import { intersectPose } from "../../engine/body-shapes.js";
import { Vec3 } from "../../engine/lib/math/vec3.js";
import { ballisticPassThrough } from "../../engine/lib/geometry/ballistic-pass.js";
import { turretPoint } from "../simulation/weapon-pose.js";
import { chassisPoint } from "../game/vehicle-drive.js";

// How a game's bullets are aimed, judged and drawn: one record, read by the
// aim (aim-rig.js), the shot (shot-resolution.js), the flight
// (projectile-flight.js) and the drawn bullet (view/combat/tracer-effects.js).
// A game without its own (rules `ballistics`, content/games) has SHARED. Both
// sides' bullets, the player's and the enemies', follow it.
//   friendlyFire: allies stop flying rounds and take their blasts too.
//     A handheld gun skips its shooter. A shot from a vehicle also skips
//     the firing car and its occupants. A mounted gun can strike its caller
//     when she is outside.
//   exact: judged by the bullet's own path. The aim point is the point the
//     crosshair's ray meets (not the target's middle), spread and pellets fill
//     a round cone that the crosshair shows, the weak point is the one the
//     bullet touches, a body is its drawn volumes (hit-pose-source.js `drawn`)
//     however large it is, and a sandbag wall is its own solid (cover.js).
//   hitRadius: the bullet's radius against bodies, m (walls: the plain line).
//   drawnRadius, drawnLength: the drawn bullet's, m. hitRadius is never over
//     drawnRadius in an exact game: what is seen to miss has missed.
//   tracer: how the drawn bullet is made easier to see, drawn only (length by
//     its speed, a least width on the screen, white, a halo; its keys:
//     view/fx/tracer-look.js). None: drawnLength long, drawnRadius wide.
//   weakPointDamage: times the damage of a player's bullet on a weak point (a
//     hit volume's `weakPoint`); without it each gun's own critMultiplier.
//   eyes: { standing, crouched } heights of the eye over the feet, m (a body
//     with its own eyeHeight has that): a shot whose line from the gun is
//     blocked while the eye's is clear leaves from there (firing-line.js).
//     An exact game has them; without them shots leave the muzzle.
//   aimHeight: how high above the player's feet enemies aim, m: the trunk's
//     middle of the body their bullets are tested against.

// Bullets are spheres, not rays: Duckov's Projectile sphere-casts its
// radius against hit colliders (duckovsrc 31af938 Projectile.cs). Its value
// lives in the prefab; 0.15 m was fitted to captures (PM at 12 m, Glock at
// 16-17 m), kept below what they suggest because walls still caught some
// spread shots. Raised to 0.22 m (user, 2026-10-26) for more forgiving
// hits, both sides; 0.33 m (+50%, user, 2026-10-30); back to 0.22 m (user,
// 2026-11-06: grouping read too tight against Duckov); back to the fitted
// 0.15 m (user, 2026-11-07: hits landed more often than Duckov's AK-74U).
// Walls and terrain keep the plain segment.
export const BULLET_RADIUS = 0.15;
// Guns aim this high above the target's feet, the player (aim plane) and
// NPCs alike: whatever blocks one side's shot blocks the other's.
export const SHOT_HEIGHT = 0.9;
// Where a shooter without a breech holds the gun from, above the feet, m: a
// solid between here and the muzzle stands in the gun's way.
export const CHEST_HEIGHT = 1.05;
const SHARED = Object.freeze({ exact: false, hitRadius: BULLET_RADIUS, drawnRadius: 0.045, drawnLength: 2.4, aimHeight: SHOT_HEIGHT });

export const ballisticsOf = map => rulesOf(map).ballistics ?? SHARED;
// Top-down NPC fire and friendly-line checks use the original gun-space
// origins (metres). Resizing a shoulder-view gun must not shorten that flight.
const TOP_DOWN_NPC_MUZZLES = Object.freeze({
  tt33: [0, .027, .18], pm: [0, .006, .186], coltCobra: [0, .043, .183],
  shotgun: [-.05, .009, .319], marksman: [-.07, .054, .423],
  theExit: [-.07, .021, .796], polanMusket: [-.09, -.037, .634],
});
export function enemyMuzzle(map, kind, look) {
  const origin = ballisticsOf(map).exact ? null : TOP_DOWN_NPC_MUZZLES[kind];
  return origin ?? weaponMuzzle(kind, look);
}
// The hit pose source an actor's bullets are tested against.
export const bulletBody = (ballistics, actor) => ballistics.exact && actor.hitPose?.drawn || actor.hitPose;

// A beacon's physics contact already bounds its flight. A falling payload
// without a ball asks the same solid query used by gunfire. A tracked
// actor's armour and turret can project beyond its driving box.
const direction = new Vec3(), armor = { flight: true, whole: true, maxDistance: 0 };
export function traceBeacon(combat, from, to, out, surface = null) {
  const { ai } = combat, solid = surface ? null : ai.sight.traceSolid(from, to);
  const record = surface?.record ?? solid?.record;
  let body = null, turret = false;
  if (record?.kind === "vehicle") for (const v of ai.world.vehicles ?? []) {
    if (v.collider === record && !v.broken && !v.stowed && !v.carried) { body = v; break; }
  }
  direction.subVectors(surface?.record ? surface : to, from);
  const length = direction.length();
  direction.divideScalar(length || 1);
  armor.maxDistance = length * (solid?.t ?? 1);
  for (const enemy of ai.enemies) {
    if (!enemy.alive || !enemy.chassis || enemy.chassis.disabled) continue;
    if (enemy.chassis === record && !body) body = enemy;
    const pose = bulletBody(combat.grenades.ballistics, enemy);
    const hit = pose && intersectPose(pose, from, direction, armor);
    if (hit) {
      armor.maxDistance = hit.distance;
      body = enemy;
      turret = hit.part && body.bodyProfile?.hitVolumes?.some(v => v.turret && v.part === hit.part);
    }
  }
  if (!body && !solid) return null;
  out.x = from.x + direction.x * armor.maxDistance;
  out.y = from.y + direction.y * armor.maxDistance;
  out.z = from.z + direction.z * armor.maxDistance;
  if (!body) return null;
  // Inverse of chassisPoint (YXZ). An anchor can outlive the pooled beacon.
  const p = body.position ?? body, x = out.x - p.x, y = out.y - p.y, z = out.z - p.z;
  const c = Math.cos(body.yaw), s = Math.sin(body.yaw), side = x * c - z * s, along = x * s + z * c;
  const cp = Math.cos(body.pitch || 0), sp = Math.sin(body.pitch || 0), up = y * cp + along * sp;
  const cr = Math.cos(body.roll || 0), sr = Math.sin(body.roll || 0);
  const local = [side * cr + up * sr, up * cr - side * sr, along * cp - y * sp];
  return { body, local, turn: turret && body.bodyProfile?.turret ? turretYaw(body) : null };
}

const rotated = [0, 0, 0];
const turretYaw = body => body.pose?.gunYaw ?? (body.viewYaw ?? body.yaw) - body.yaw;
export function beaconPoint(anchor, out, world) {
  const body = anchor?.body;
  if (!body || (body.collider ? body.collider.disabled || body.broken || body.stowed || body.carried
    : !body.alive || !body.chassis || body.chassis.disabled)) {
    if (world) out.y = world.surfaceHeightAt(out.x, out.z);
    return null;
  }
  const point = anchor.turn === null ? anchor.local :
    turretPoint(rotated, anchor.local, body.bodyProfile.turret, turretYaw(body) - anchor.turn);
  return chassisPoint(body, point[0], point[1], point[2], out, body.position);
}

export function attachBeacon(combat, g) {
  const { surface, current } = g, { record } = surface;
  const anchor = traceBeacon(combat, g.previous, current, current, surface);
  surface.record = null;
  if (!anchor) {
    if (!record || record.disabled || record.trigger || surface.up < -.5) return false;
    if (surface.up <= .5 && ballisticPassThrough(record)) return false;
    current.copy(surface);
  }
  g.anchor = anchor;
  g.landed = Object.assign(g.landing, current);
  return true;
}
