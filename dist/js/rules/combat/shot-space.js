// Resolve delegates at call time; preserve argument and blocker identity.
export function createShotSpace(combat) {
  return Object.freeze({
    traceProjectile(from, to, options) {
      return combat.ai.sight.traceProjectile(from, to, options);
    },
    // Static solids and doors in one ray (traceProjectile takes one for each).
    traceSolid(from, to, options) { return combat.ai.sight.traceSolid(from, to, options); },
    floorAt(x, z) { return combat.ai.world.floorAt(x, z); },
    staticRevision() { return combat.ai.world.staticRevision; },
    // at: where the player stood firing (player shots only).
    coverBlock(origin, from, to, at = null) {
      return at ? combat.cover.playerShotBlock(at, from, to)
        : combat.cover.enemyShotBlock(origin, from, to);
    },
    coverProtects(at, from) { return combat.cover.protects(at, from); },
    lineClear(from, to) { return combat.ai.sight.clear(from, to, { vision: false }); },
  });
}
