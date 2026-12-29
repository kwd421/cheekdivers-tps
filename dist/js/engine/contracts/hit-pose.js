/**
 * Caller-owned value buffer. Matrix is a copied world matrix in column-major
 * (Three elements) order; center/radii are anchor-local metres, Y-up.
 * Valid within one synchronous query, until the next source read overwrites it.
 * @typedef {object} HitVolumeData
 * @property {number[]} matrix Sixteen numbers.
 * @property {[number, number, number]} center
 * @property {[number, number, number]} radii
 * @property {boolean} weakPoint A hit here is a weak point hit. Any volume can be one.
 * @property {string|null} part The body part's name, for the game's armour; null: none of its own.
 */
/**
 * One source owned by the actor model, with the model's dispose lifetime.
 * Fixed volume order/geometry; reads copy values and never retain output buffers.
 * origin copies the root position. readVolume and readFlightVolume compute
 * the anchor's world matrix from the root transform and the model's pose
 * numbers; no scene-graph matrix is read.
 * @typedef {object} HitPoseSource
 * @property {function({x: number, y: number, z: number}): void} origin
 * @property {function({x: number, y: number, z: number, rx: number, ry: number, rz: number}): object} root
 *   Copies the root position and XYZ rotation into out and returns it.
 * @property {object} pose The model's pose numbers (the game's own shape),
 *   read-only to callers: other anchored points (a muzzle) use it.
 * @property {number} count Volumes the cursor tests (readVolume, isWeakPoint).
 * @property {number} flightCount Volumes bullets test (readFlightVolume).
 * @property {function(number): boolean} isWeakPoint
 * @property {function(number, HitVolumeData): void} readVolume
 * @property {function(number, HitVolumeData): void} readFlightVolume
 * @property {{origin: function, flightCount: number, readFlightVolume: function}|null} [drawn]
 *   The body as drawn, as a source for the bullet queries of its own.
 */
export {};
