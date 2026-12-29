import { random as simulationRandom } from "../simulation/context.js";
// Duckov RandomCharacterSpawner + Points.GetRandomPoints: a spawner rolls its
// count, then takes that many distinct random points from its own list (one
// character per point), so enemies stand apart by the authored point spacing
// and their places change each raid.
// CharacterSpawnerRoot.minDistanceToPlayer 25: Duckov holds a point within
// 25 m of the player until they walk away; every spawn of ours happens at raid
// start, so such a point is simply not used (ours).
export const SPAWN_MIN_PLAYER_DISTANCE = 25;
// Enemies of one spawn group stand at least this far apart (ours, user
// 2026-11-06; Duckov's points only keep one character per point). The draw
// tries again a few times when an early pick leaves too little room; if it
// never fits, the group places what fits.
export const SPAWN_MIN_SPACING = 12;
const SPACING_TRIES = 8;

// spots: [{x, z}] or [[x, z]]; start: the player's start {x, z};
// roll(): a number in [0, 1); spacing / clearance: a group's own distances in
// place of the two above (a small arena). Returns up to `count` distinct spots as {x, z}.
export function pickSpawnSpots(spots, count, start, roll = simulationRandom,
  { spacing = SPAWN_MIN_SPACING, clearance = SPAWN_MIN_PLAYER_DISTANCE } = {}) {
  const usable = spots.map((p) => (Array.isArray(p) ? { x: p[0], z: p[1] } : p))
    .filter((p) => !start || Math.hypot(p.x - start.x, p.z - start.z) >= clearance);
  let best = [];
  for (let t = 0; t < SPACING_TRIES && best.length < count; t++) {
    const pool = [...usable], picked = [];
    while (picked.length < count && pool.length) {
      const p = pool.splice(Math.floor(roll() * pool.length), 1)[0];
      if (picked.every((q) => Math.hypot(p.x - q.x, p.z - q.z) >= spacing)) picked.push(p);
    }
    if (picked.length > best.length) best = picked;
  }
  return best;
}
