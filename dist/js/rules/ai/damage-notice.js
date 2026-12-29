import { groundDistance } from "../../engine/areas.js";
import { angleDelta } from "../../engine/lib/math/scalar.js";
import { finiteSoundPosition } from "./sound-perception.js";

// from: where the attack came from (the victim's hurt notice), or null.
export function notifyDamage(ai, victim, hostile = true, { casualty = !victim.alive, from = null } = {}) {
  const p = victim.position,
    point = { x: p.x, y: p.y + (casualty ? 0.25 : 1), z: p.z };
  const kind = hostile ? (casualty ? "casualty" : "allyHit") : "impact";
  if (casualty) victim.friendlyFireCasualty = !hostile;
  // The sound still comes from the victim, even for a unit that also
  // receives the incoming shot's bearing. Friendly fire gives no bearing.
  const report = hostile && ai.squads?.hurt && finiteSoundPosition(from) ? from : null;
  const mob = hostile && ai.squads?.hurt && victim.mob;
  const sound = ai.sounds.emit(
    { x: point.x, y: point.y - 1, z: point.z },
    12,
    kind,
    victim,
  );
  if (mob) mob.attacked(victim, report, casualty, ai.patrolWaves, point);
  for (const enemy of ai.enemies) {
    if (!enemy.alive || enemy === victim || (mob && enemy.mob === mob)) continue;
    // Radio reaches the entire mob. Other ground units must have heard
    // this very impact or witnessed it themselves. A report cannot relay
    // to their squad (group-share.js) or grant them firing sight.
    const local = report && enemy.profile.trace?.lastKnown;
    const heard = local && sound && ai.sounds.receipts.get(enemy)?.event === sound;
    if (!heard && !witnessed(ai, enemy, point)) continue;
    if (casualty) enemy.seenCasualties.add(victim.id);
    if (local) enemy.noticeThreat(report, "reported", false);
    else enemy.noticeThreat(point, kind);
  }
}

function witnessed(ai, enemy, point) {
  const p = enemy.position;
  if (groundDistance(p, point) > 20) return false;
  const bearing = Math.atan2(point.x - p.x, point.z - p.z);
  if (Math.abs(angleDelta(enemy.viewYaw ?? enemy.yaw, bearing)) > (enemy.fovDegrees * Math.PI) / 360) return false;
  return ai.sight.clear({ x: p.x, y: p.y + 1.55, z: p.z }, point);
}
