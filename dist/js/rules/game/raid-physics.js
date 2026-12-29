import { loadPhysics, physicsLoaded, PhysicsWorld } from "../../engine/physics.js";
import { hullStats } from "../../engine/physics-static.js";
import { ballisticPassThrough } from "../../engine/lib/geometry/ballistic-pass.js";
import { HULLS } from "../../content/world/collider-hulls.js";

// Which records block each ray query of the raid (engine/physics-layers.js).
// sight: what eyes stop at (trees and records marked occludes: false are seen
//   through); sound: what muffles sound (trees too); bullet: what stops a shot
//   (open mesh barriers let it through). Terrain and roofs block all three.
export const RAY_QUERIES = Object.freeze({
  sight: r => r.kind !== "tree" && r.occludes !== false,
  sound: r => r.kind === "tree" || r.occludes !== false,
  bullet: r => !ballisticPassThrough(r),
  // What a walking body cannot stand in (WorldQueryRules: resolveMove,
  // canStand). The ground is the floor rules', not a body to push out of.
  move: { blocks: r => !r.trigger, ground: false },
});

const DEFAULT_PORTS = { prepare: loadPhysics, loaded: physicsLoaded, create: (world, options) => new PhysicsWorld(world, options) };

// The raid's one physics world (a co-op guest builds its own for its
// predicted walk, view/net/coop-replica.js): grenades bounce in it, sight, sound and
// bullets ask it (SightRules) and walking bodies ask it (WorldQueryRules).
// Built at once when the physics engine has loaded (raid launch and the
// simulation worker load it first, so every raid asks it from its first
// frame and the same raid moves the same on any thread); otherwise once it
// loads, and until then physics is null and callers use their own checks.
// A Lifecycle object:
// one fixed step per frame for the whole raid, whatever the player count.
export class RaidPhysics {
  constructor(map, world, { prepare, create, loaded = () => false } = DEFAULT_PORTS) {
    this.world = world;
    this.physics = null;
    this.disposed = false;
    // The hull kinds built for the page so far (vertices each) and their ms.
    this.hulls = hullStats;
    this.waiting = [];
    this.records = 0;
    this.revision = -1;
    this.movingRevision = -1;
    const build = () => {
      if (this.disposed || this.physics) return;
      this.records = world.records.length;
      this.physics = create({ records: world.records, moving: world.dynamic, roofs: world.space?.roofs ?? [], hulls: HULLS,
        map: { width: map.width, depth: map.depth, height: map.height } }, { queries: RAY_QUERIES });
      for (const fn of this.waiting.splice(0)) fn(this.physics);
    };
    // A world that cannot be built (out of physics memory) fails the same
    // either way: prepared rejects and callers keep their own checks.
    let failed = null;
    if (loaded()) try { build(); } catch (error) { failed = error; }
    this.prepared = failed ? Promise.reject(failed) : this.physics ? Promise.resolve() : prepare().then(build);
    this.prepared.catch(() => {}); // Grenades reports it; a mode without them only goes on
  }

  // fn(physics) once the world exists (now, if it does).
  whenReady(fn) {
    if (this.physics) fn(this.physics);
    else if (!this.disposed) this.waiting.push(fn);
  }

  fixedUpdate(step, life) {
    if (!this.physics) return;
    if (life && this.physics.vehicles) this.physics.vehicles.clock = life; // wheeled vehicles read between steps (physics-vehicle.js)
    this.catchUp();
    this.physics.advance(step);
  }

  // The world as it is when a ray is cast, not as at the last step: moving
  // records (doors, vehicles; world.movingRevision) put where they are, and
  // static changes (world.staticRevision: colliders a mission adds at run
  // time, cover broken, put back or placed).
  catchUp() {
    const { physics, world } = this;
    if (world.movingRevision !== this.movingRevision) {
      this.movingRevision = world.movingRevision;
      physics.settle();
    }
    if (world.staticRevision === this.revision && world.records.length === this.records) return;
    this.revision = world.staticRevision;
    while (this.records < world.records.length) physics.addRecord(world.records[this.records++]);
    physics.syncEnabled();
    // Placed support cover is a moving record put down with a static revision.
    physics.settle();
  }

  // PhysicsWorld ray queries (RAY_QUERIES names), on the world as it is now.
  // After teardown nothing is hit (callers fall back to clear lines).
  ray(kind, from, to, out, maxT) {
    if (!this.physics) return null;
    this.catchUp();
    return this.physics.ray(kind, from, to, out, maxT);
  }
  rayAll(kind, from, to, hits = [], maxT) {
    if (!this.physics) { hits.length = 0; return hits; }
    this.catchUp();
    return this.physics.rayAll(kind, from, to, hits, maxT);
  }
  // Records an upright body overlaps (PhysicsWorld.overlapUpright); null
  // before the world is built and after teardown (callers use the cells).
  overlapUpright(kind, x, z, radius, minY, maxY, hits) {
    if (!this.physics) return null;
    this.catchUp();
    return this.physics.overlapUpright(kind, x, z, radius, minY, maxY, hits);
  }

  // Lifecycle: raid teardown.
  onDestroy() {
    this.disposed = true;
    this.waiting.length = 0;
    this.physics?.dispose();
    this.physics = null;
  }
}
