export function projectileEvent(combat, type, record, hit, impact) {
  const e = combat.events?.take(type, combat.eventActor ?? "combat");
  if (!e) return;
  // Each player's projectile pool starts at zero, but the scene shares a
  // tracer pool. The roster remains fixed for the whole sortie.
  e.id = record.eventId * (combat.ai?.players?.length || 1) + (combat.input?.player ?? 0);
  e.ammo = record.shot.rules.ammoKind;
  // The view can anchor a streak to the rotating model, even for a shot
  // which travels all the way to its target in one frame.
  if (type === "tracer.begin") {
    e.mount = record.shot.shooter?.bodyProfile?.turret ? record.shot.sourceId : null;
    // Pooled by type. Only special rounds carry a visual key at launch.
    const look = record.shot.rules.projectileLook;
    if (look) e.projectileLook = look;
    else if (e.projectileLook) delete e.projectileLook;
  }
  e.mode = record.shot.policy.tracerHitMode; e.travelled = record.travelled;
  e.lift = record.shot.lift; // m over the gun it left from (firing-line.js)
  e.liftReach = record.shot.liftReach ?? 0; // m along its path where the drawn line meets it
  e.speed = record.shot.rules.projectileSpeed ?? 0; // m/s, for the drawn streak's length
  const p = e.position ||= {}, d = e.direction ||= {};
  p.x = record.position.x; p.y = record.position.y; p.z = record.position.z;
  d.x = record.direction.x; d.y = record.direction.y; d.z = record.direction.z;
  // Only the final event uses a hit, and each event type has its own pool.
  if (type !== "tracer.end") return;
  // A light blast already throws sparks at the wall or vehicle. End the
  // streak at that hit without also firing the ordinary bullet effect.
  e.impact = Boolean(impact) && !(hit?.wall && record.shot.rules.blast?.look === "impact");
  e.hit = Boolean(hit || impact);
  e.shielded = Boolean(hit?.shielded); e.dodged = Boolean(hit?.dodged);
  e.ricochet = Boolean(hit?.ricochet);
  // Tracers are shared by the whole party, including enemy and sentry fire.
  // Only the shooter's own marked round can report an intact plate.
  if (e.ricochet && combat.damage.armorRules?.bounce === "impact" && hit.target?.health > 0 &&
      !hit.target.combat && record.shot.shooter === combat.player && record.shot.marker !== false)
    e.reboundBy = record.shot.sourceId;
  else if (e.reboundBy != null) e.reboundBy = null;
  e.target = hit?.target?.eventActor ?? (hit?.target === combat.player ? "player" : hit?.target?.id);
  const at = e.point ||= {}, point = hit?.point ?? (impact ? record.position : null);
  // Always numbers (hit / impact say whether the point counts): an undefined
  // here turns every {x, y, z} record and the Vec3 it is copied into generic.
  at.x = point ? point.x : 0; at.y = point ? point.y : 0; at.z = point ? point.z : 0;
}
