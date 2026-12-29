/**
 * Opaque identity owned by one PhysicsWorld; a frozen empty object.
 * Removed/foreign handles throw Error("unknown physics handle") for all access,
 * mutation and listener registration. remove is idempotent, including foreign handles.
 * @typedef {Readonly<object>} PhysicsHandle
 */

/**
 * World metres, Y-up. Each returned value is a fresh caller-owned plain object;
 * the adapter does not retain it. Inputs are read only during the call and are
 * not retained; THREE.Vector3 inputs use only x/y/z.
 * @typedef {{x: number, y: number, z: number}} PhysicsVector
 */

/**
 * Unit quaternion in x/y/z/w order. Fresh caller-owned plain value on each read.
 * @typedef {{x: number, y: number, z: number, w: number}} PhysicsRotation
 */

/**
 * One replaceable synchronous listener; null unregisters it. Receives the opaque
 * handle after impacts increments. Removed handles are rechecked before each
 * record's increment/callback, including removal by the other collision callback.
 * dispose clears all records/listeners; subsequent use is undefined.
 * @typedef {function(PhysicsHandle): void} PhysicsImpactListener
 */
export {};
