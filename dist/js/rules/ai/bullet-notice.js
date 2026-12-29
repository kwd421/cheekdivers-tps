export function bulletPassed(ai, origin, end, shooter, struck = null,
  { candidates = ai.enemies, notified = null } = {}) {
  const dx = end.x - origin.x,
    dy = end.y - origin.y,
    dz = end.z - origin.z;
  const length2 = dx * dx + dy * dy + dz * dz;
  if (length2 <= 1e-12) return;
  const length = Math.sqrt(length2);
  for (const enemy of candidates) {
    if (!enemy.alive || enemy === shooter || enemy === struck ||
        notified?.has(enemy.id)) continue;
    const p = enemy.position,
      eye = { x: p.x, y: p.y + 1.1, z: p.z };
    const projection =
      ((eye.x - origin.x) * dx +
        (eye.y - origin.y) * dy +
        (eye.z - origin.z) * dz) /
      length2;
    const t = Math.max(0, Math.min(1, projection));
    const closest = {
      x: origin.x + dx * t,
      y: origin.y + dy * t,
      z: origin.z + dz * t,
    };
    if (
      Math.hypot(eye.x - closest.x, eye.y - closest.y, eye.z - closest.z) >
      1.35
    )
      continue;
    // One encounter/LOS attempt per listener, even if intervening cover wins.
    notified?.add(enemy.id);
    if (!ai.sight.clear(closest, eye)) continue;
    // A finite, wall-clipped segment supplies a reverse bearing, never a
    // magically known shooter's coordinates or a threat beyond its impact.
    enemy.noticeThreat(
      { x: p.x - (dx / length) * 8, y: eye.y, z: p.z - (dz / length) * 8 },
      "nearMiss",
    );
  }
}
