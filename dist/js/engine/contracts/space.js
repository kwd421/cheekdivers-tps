/**
 * World metres, Y-up; positions are plain values.
 * @typedef {{x: number, y: number, z: number}} SpacePosition
 */
/**
 * Horizontal circle movement over a floor, sliding along blocking rectangles.
 * resolveMove returns a fresh position without mutating its input. A record
 * blocks iff !disabled && !trigger && maxY >= floorY + 0.1 &&
 * minY <= floorY + height - 0.08 (both boundaries inclusive).
 * findStandable returns the requested point at floor height if free; otherwise
 * the first free radial sample (0.6 m increments, up to 14 m), or the original
 * coordinates and floor height if no sample succeeds. Sampling can miss gaps.
 * Flat-floor cases are shared; stairs, slopes, doors and walkable semantics
 * remain WorldQuery-specific and are outside these contract cases.
 * @typedef {object} MovementSpace
 * @property {function(SpacePosition, number, number, number, number): SpacePosition} resolveMove
 * @property {function(number, number, number): SpacePosition} findStandable
 */
export {};
/**
 * Collider record flags (engine/collision.js; Unity Collider.isTrigger,
 * Rigidbody.isKinematic). trigger: movement (resolveMove, canStand,
 * circlecast) passes through it; overlapCircle still lists it; bullets, sight
 * and physics bodies still meet it. kinematic: only its owner moves it;
 * nothing pushes it, an overlapping actor is the one that steps out.
 * Triggers.update(record, bodies, {radius, height}) returns fresh
 * {enter, stay, exit} arrays against the previous call for the same record
 * (first call: all overlapping bodies enter). A body is a box record
 * {x, z, w, d, angle, minY, maxY} or a cylinder {position, radius?, height?}
 * standing from position.y; disabled records/bodies overlap nothing.
 * @typedef {{trigger?: boolean, kinematic?: boolean}} ColliderFlags
 */
export {};
/**
 * Roof records (W3): what blocks sight and bullets from above, as plain
 * numbers made once from the built map (by the game's view). One record
 * per roof mesh: owner (building number), matrix and inverse (column-major
 * world placement), sphere [x,y,z,r] in world, box [min xyz, max xyz] and
 * triangles (9 numbers each) in local space.
 * roofHits(from, dx, dy, dz, distance, near, far) casts from `from` along
 * (dx,dy,dz)/distance and returns [{owner, distance}] for every triangle met
 * at near <= distance <= far, both faces, nearest first. With an eighth
 * argument of true it returns whether the segment hit any roof
 * (engine/lib/geometry/triangle-ray.js; same answers as three.js r187
 * Raycaster on the roof meshes).
 * @typedef {{owner: number, matrix: number[], inverse: number[], sphere: number[],
 *   box: number[], triangles: Float64Array}} RoofRecord
 * @typedef {object} RoofSpace
 * @property {RoofRecord[]} [roofs]
 * @property {function(SpacePosition, number, number, number, number, number, number, boolean=):
 *   ({owner: number, distance: number}[]|boolean)} roofHits
 */
