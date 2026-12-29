/**
 * Opaque blocker records retain identity through adapters and cached flight.
 * Existing consumers read kind/hp for rules and object for presentation.
 * @typedef {{t: number, record: object}} ShotBlock
 * @typedef {{dynamicOnly?: boolean, skip?: function(object): boolean}} ShotTraceOptions
 * @typedef {object} ShotSpace
 * @property {function(object, object, ShotTraceOptions=): (ShotBlock|null)} traceProjectile
 * @property {function(object, object): (ShotBlock|null)} traceSolid Nearest solid, doors too.
 * @property {function(number, number): object} floorAt Current world floor result, unchanged.
 * @property {function(): number} staticRevision
 * @property {function(object, object, object, object=): (ShotBlock|null)} coverBlock
 * @property {function(object, object): (object|null)} coverProtects
 * @property {function(object, object): boolean} lineClear Non-vision solid lane.
 */
export {};
