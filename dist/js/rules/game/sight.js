import { SightRules } from "./sight-rules.js";

export class SightQuery extends SightRules {
  constructor(world) {
    // Roofs are the map's roof records (world.roofHits). Rendering may hide a
    // roof for the camera; the physical roof still blocks sight from a high
    // ledge into a lower building, in both ray directions.
    super({ nearbyCells: (x, z, radius, result) => world.nearbyCells(x, z, radius, result), height: (x, z) => world.space.height(x, z),
      get dynamic() { return world.dynamic; }, get cellSize() { return world.cellSize; },
      get cells() { return world.cells; } },
      (from, dx, dy, dz, distance, near, far, anyOnly) => world.roofHits(from, dx, dy, dz, distance, near, far, anyOnly));
    this.world = world;
    this.exposureActor = {};
  }
  dispose() {}
  exposure(eye, actor, samples = null) {
    const source = this.exposureActor;
    source.position = actor.motion.transform.position; source.crouched = actor.crouched;
    return super.exposure(eye, source, samples);
  }
  hasExposure(eye, actor) {
    const source = this.exposureActor;
    source.position = actor.motion.transform.position;
    source.crouched = actor.crouched;
    source.eyeHeight = actor.bodyProfile?.eyeHeight;
    return super.hasExposure(eye, source);
  }
}
