// REEDLINE engine: Jolt object layers for PhysicsWorld, made from data.
// The caller names its queries and says per record whether the record
// blocks each one ({ sight: r => ..., bullet: r => ... }); a query the ground
// does not block is { blocks: r => ..., ground: false }. Every record gets
// the static or moving layer of its mask (one bit per query it blocks); each
// query gets a layer that meets exactly the record layers with its bit.
// Each query also comes as "<name>:static" (records that never move, terrain,
// roofs) and "<name>:moving" (the moving records only). Balls meet every
// record layer and each other, so what a ball bounces off does not depend on
// the queries. Terrain and roofs block every query but the ground: false ones.
// Ragdoll parts (physics-ragdoll.js) have a layer of their own: they meet
// every record layer and each other, never a ball, and no query sees them.
// A moving record that lets characters through (its trigger: a car under
// way) has a "passing" layer: as its moving layer, but ragdolls pass it.
// Moving and passing layers meet every record layer: a dynamic body among
// them (a wheeled vehicle, physics-vehicle.js) hits walls, the ground and
// other cars; kinematic ones (doors) never collide with what does not move.

export function physicsLayers(J, queryNames) {
  const kinds = queryNames.length;
  if (kinds > 6) throw new RangeError("PhysicsWorld supports up to 6 ray queries");
  const masks = 1 << kinds, full = masks - 1;
  const staticLayer = mask => mask, movingLayer = mask => masks + mask;
  // Query layers: [name, layer, meets static records, meets moving records].
  const ball = 2 * masks, query = [];
  queryNames.forEach((name, i) => query.push([name, ball + 1 + 3 * i, true, true],
    [name + ":static", ball + 2 + 3 * i, true, false], [name + ":moving", ball + 3 + 3 * i, false, true]));
  const ragdoll = ball + 1 + 3 * kinds, passingLayer = mask => ragdoll + 1 + mask, count = ragdoll + 1 + masks;

  const pairs = new J.ObjectLayerPairFilterTable(count);
  pairs.EnableCollision(ball, ball);
  pairs.EnableCollision(ragdoll, ragdoll);
  for (let mask = 0; mask < masks; mask++) {
    pairs.EnableCollision(ball, staticLayer(mask));
    pairs.EnableCollision(ball, movingLayer(mask));
    pairs.EnableCollision(ball, passingLayer(mask));
    pairs.EnableCollision(ragdoll, staticLayer(mask));
    pairs.EnableCollision(ragdoll, movingLayer(mask));
    for (let other = 0; other < masks; other++) {
      pairs.EnableCollision(movingLayer(mask), staticLayer(other));
      pairs.EnableCollision(passingLayer(mask), staticLayer(other));
      pairs.EnableCollision(movingLayer(mask), movingLayer(other));
      pairs.EnableCollision(passingLayer(mask), movingLayer(other));
      pairs.EnableCollision(passingLayer(mask), passingLayer(other));
    }
    for (const [name, layer, still, moves] of query) {
      if (!(mask & (1 << queryNames.indexOf(name.split(":")[0])))) continue;
      if (still) pairs.EnableCollision(layer, staticLayer(mask));
      if (moves) pairs.EnableCollision(layer, movingLayer(mask));
      if (moves) pairs.EnableCollision(layer, passingLayer(mask));
    }
  }
  // Two broad phase trees: what moves (balls, ragdolls, doors, vehicles) and what never does.
  const broad = new J.BroadPhaseLayerInterfaceTable(count, 2);
  const moving = new J.BroadPhaseLayer(0), still = new J.BroadPhaseLayer(1);
  for (let layer = 0; layer < count; layer++)
    broad.MapObjectToBroadPhaseLayer(layer, (layer >= masks && layer <= ball) || layer >= ragdoll ? moving : still);
  J.destroy(moving);
  J.destroy(still);
  const objectVsBroad = new J.ObjectVsBroadPhaseLayerFilterTable(broad, 2, pairs, count);

  const filters = new Map();
  for (const [name, layer] of query) filters.set(name, {
    object: new J.DefaultObjectLayerFilter(pairs, layer),
    broad: new J.DefaultBroadPhaseLayerFilter(objectVsBroad, layer),
  });
  return {
    pairs, broad, objectVsBroad, filters, ball, ragdoll, full,
    // The layer of a record: its query mask, static or moving (passing: a moving one ragdolls pass).
    layerOf(maskBits, isMoving, passing = false) {
      return isMoving ? (passing ? passingLayer(maskBits) : movingLayer(maskBits)) : staticLayer(maskBits);
    },
    dispose() {
      for (const f of filters.values()) { J.destroy(f.object); J.destroy(f.broad); }
      filters.clear();
    },
  };
}

// The query mask of a record: bit i set when query names[i] blocks it.
export function queryMask(names, queries, record) {
  let mask = 0;
  for (let i = 0; i < names.length; i++) {
    const q = queries[names[i]];
    if (typeof q === "function" ? q(record) : q.blocks(record)) mask |= 1 << i;
  }
  return mask;
}

// The query mask of the terrain and roofs: every query but the ground: false ones.
export function groundMask(names, queries) {
  let mask = 0;
  for (let i = 0; i < names.length; i++) if (queries[names[i]].ground !== false) mask |= 1 << i;
  return mask;
}
