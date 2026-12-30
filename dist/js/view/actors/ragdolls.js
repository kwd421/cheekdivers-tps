import { batchFractures, plungerHalf } from "../world/geometry/frame-failure.js";
import { PhysicsWorld, physicsLoaded } from "../../engine/physics.js";
import { CHIBI_RAGDOLL } from "../../content/anim/chibi-ragdoll.js";
import { HULLS } from "../../content/world/collider-hulls.js";

// The raid's ragdolls: a show for the eye only (Source's client-side
// ragdolls). A physics world of the view's own, built from the same world
// records as the raid's (walls, terrain, roofs, doors and vehicles that
// move), so a body in the simulation worker or on the main thread falls the
// same and nothing the rules ask (rays, walking, grenades) ever meets a
// ragdoll. Co-op guests get blast impulses (coop-frames.js).
// Each look's ragdolls are built while the raid loads (prepare)
// and lent out by start(); a body no pool has room for, or past
// CHIBI_RAGDOLL.limit, keeps its fall clip. A Lifecycle object (the traversal's view lifecycle): fixed steps
// only while a ragdoll is out; a body at rest (asleep, or settleSeconds) is
// held still and its ragdoll goes back. A dead body travels freely even
// though its loot stays where it fell.
// The skins find it through ragdollStage.current (one raid at a time).
export const ragdollStage = { current: null };
// look -> its ragdoll rig, registered by each skin as it loads (chibi-ragdoll.js).
export const ragdollLooks = new Map();

export class Ragdolls {
  constructor(query, map) {
    this.query = query;
    this.map = map;
    this.physics = null;
    this.pools = new Map();
    // Build the debris batch before visibility binds the camera cutaways.
    this.structures = [];
    map.root?.traverse(o=>{ if(o.fracture) this.structures.push(o.fracture); });
    batchFractures(map.root,this.structures);
    this.live = [];
    this.falling = new Set();
    this.alpha = 1;
    this.lag = 0;
    this.steps = 0;
    this.step = 1 / 60;
    this.idle = true;
    this.records = 0;
    this.revision = query.staticRevision;
    ragdollStage.current = this;
  }

  // While the raid loads (after its models are built): the world, sized for
  // a pool of every look registered, and one step
  // with a ragdoll of each out (far under the ground), so the first fall in
  // the raid is not the first step ever run. A world that cannot be built
  // leaves every body its fall clip.
  prepare() {
    if (this.physics || !physicsLoaded()) return;
    const { query, map } = this, looks = [...ragdollLooks];
    // A look's rig may name its own pool size (a rigid fall, rigid-fall.js).
    const structures=this.structures;
    const count=structures.reduce((n,f)=>n+f.panels.length,0);
    if(!count && !looks.length) return;
    // Four operators may each call supplies and a support weapon while
    // debris from the first wave still rests on their pods.
    const drops=Math.min(structures.length,8);
    const bodies = count + drops + looks.reduce((n, [, rig]) => n + rig.count * (rig.pool ?? CHIBI_RAGDOLL.pool), 0);
    try {
      this.physics = new PhysicsWorld({ records: query.records, moving: query.dynamic, roofs: query.space?.roofs ?? [], hulls: HULLS,
        map: { width: map.width, depth: map.depth, height: map.height || query.space.height } }, { queries: {}, ragdollBodies: bodies });
      this.records = query.records.length;
      const { ragdolls } = this.physics, out = [];
      ragdolls.solver(CHIBI_RAGDOLL.solver);
      for (const [look, rig] of looks) {
        const pool = ragdolls.reserve(rig.plan, rig.pool ?? CHIBI_RAGDOLL.pool), n = rig.count;
        this.pools.set(look, pool);
        const frames = new Float64Array(n * 7), still = new Float64Array(n * 3);
        for (let i = 0; i < n; i++) { frames[i * 7] = out.length * 3; frames[i * 7 + 1] = -100 - i; frames[i * 7 + 6] = 1; }
        out.push(ragdolls.take(pool, frames, still));
      }
      // Repeated shells share shape settings. Only active debris takes a step.
      const shapes=new Map();
      for(const f of structures) for(const part of f.panels) {
        if(!shapes.has(part.plan)) shapes.set(part.plan,[]);
        shapes.get(part.plan).push(part);
      }
      for(const [plan,list] of shapes) {
        const pool=ragdolls.reserve(plan,list.length);
        for(const panel of list) panel.pool=pool;
      }
      // Keep the pod solid on the way down and while its roof settles.
      if(drops) {
        const box={center:[0,0,0],half:plungerHalf};
        this.drops=ragdolls.reserve({parts:[{parent:-1,at:box.center,q:[0,0,0,1],shape:{box},density:750}]},drops);
      }
      for(const f of structures) f.stage=this;
      this.physics.simulate(1 / 60);
      for (const handle of out) ragdolls.release(handle);
    } catch (error) {
      console.warn("[REEDLINE] ragdolls off:", error);
      this.physics?.dispose();
      this.physics = null;
      this.pools.clear();
    }
  }

  // Colliders the raid adds or switches while it runs (placed cover, a
  // mission's walls: query.staticRevision), as RaidPhysics.catchUp does.
  catchUp() {
    const { query, physics } = this;
    if (query.staticRevision === this.revision && query.records.length === this.records) return;
    this.revision = query.staticRevision;
    while (this.records < query.records.length) physics.addRecord(query.records[this.records++]);
    physics.syncEnabled();
  }

  // A ragdoll of look for a body's entry (chibi-ragdoll.js, its own buffers:
  // { body, current: the parts' frames to start from, previous, velocity,
  // root (hidden: it goes back), hold: seconds it stays down
  // (Infinity: till it rests), n, and optionally spin (the parts' rad/s) and
  // settleSeconds of its own, else CHIBI_RAGDOLL's); false when the look has none free.
  start(entry, look) {
    if (!this.physics || this.live.length >= CHIBI_RAGDOLL.limit) return false;
    const pool = this.pools.get(look);
    const handle = pool && this.physics.ragdolls.take(pool, entry.current, entry.velocity, entry.spin ?? null);
    if (!handle) return false;
    entry.handle = handle; entry.age = 0;
    entry.previous.set(entry.current);
    this.live.push(entry);
    return true;
  }

  push(entry, part, x, y, z) { this.physics.ragdolls.push(entry.handle, part, x, y, z); }

  // Out of the world now (the body's reset, a knock's end).
  stop(entry) {
    const i = this.live.indexOf(entry);
    if (i < 0) return;
    if (entry.root.userData.awaitLanding) {
      entry.root.userData.awaitLanding = false;
      entry.settleSeconds = undefined;
    }
    this.live.splice(i, 1);
    this.physics.ragdolls.release(entry.handle);
  }

  // The first part (hips) in the same interpolated world pose as the
  // skin. Only a fatal fall can carry that pose away from the actor.
  fallPosition(root, out, takeVelocity = null) {
    if (!root || !root.visible) return null;
    for (let i = this.live.length - 1; i >= 0; i--) {
      const entry = this.live[i];
      if (entry.root !== root || entry.hold !== Infinity) continue;
      const a = entry.previous, b = entry.current, t = this.alpha;
      if (takeVelocity) takeVelocity.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).multiplyScalar(1 / this.step);
      return out.set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
    }
    return null;
  }

  // The parts' frames between the last two steps (Lifecycle alpha).
  frames(entry, out) {
    const a = entry.previous, b = entry.current, t = this.alpha;
    for (let k = 0; k < entry.n; k += 7) {
      out[k] = a[k] + (b[k] - a[k]) * t; out[k + 1] = a[k + 1] + (b[k + 1] - a[k + 1]) * t; out[k + 2] = a[k + 2] + (b[k + 2] - a[k + 2]) * t;
      let x = b[k + 3], y = b[k + 4], z = b[k + 5], w = b[k + 6];
      if (a[k + 3] * x + a[k + 4] * y + a[k + 5] * z + a[k + 6] * w < 0) { x = -x; y = -y; z = -z; w = -w; }
      x = a[k + 3] + (x - a[k + 3]) * t; y = a[k + 4] + (y - a[k + 4]) * t; z = a[k + 5] + (z - a[k + 5]) * t; w = a[k + 6] + (w - a[k + 6]) * t;
      const l = 1 / Math.hypot(x, y, z, w);
      out[k + 3] = x * l; out[k + 4] = y * l; out[k + 5] = z * l; out[k + 6] = w * l;
    }
    return out;
  }

  fixedUpdate(step) {
    if (!this.live.length && !this.falling.size) { this.idle = true; return; }
    const { ragdolls } = this.physics;
    // After steps without a ragdoll, doors and cars jump to where they are
    // (not swept there in one step, shoving whatever lies in between).
    this.catchUp();
    if (this.idle) this.physics.syncMoving(true, step);
    this.idle = false;
    for (const f of this.falling) f.before(step);
    this.physics.simulate(step);
    for (const f of this.falling) f.after(step);
    this.step = step;
    this.steps++;
    for (let i = this.live.length - 1; i >= 0; i--) {
      const entry = this.live[i], { handle } = entry;
      entry.previous.set(entry.current);
      ragdolls.read(handle, entry.current);
      entry.age += step;
      // Keep only survivors near the moving point where they will stand up.
      if (entry.hold !== Infinity) {
        const { x, z } = entry.root.position, dx = entry.current[0] - x, dz = entry.current[2] - z;
        const d = Math.hypot(dx, dz);
        if (d > CHIBI_RAGDOLL.leash) {
          ragdolls.damp(handle, CHIBI_RAGDOLL.leashKeep);
          const k = -CHIBI_RAGDOLL.leashPull * (d - CHIBI_RAGDOLL.leash) * step / d;
          ragdolls.push(handle, -1, dx * k, 0, dz * k);
        }
      }
      // Held still: at rest, past its time, hidden (faded), or a knock's end (the body rises).
      if (entry.age >= entry.hold) { this.stop(entry); entry.body.rise(); }
      else if (entry.hold === Infinity) {
        // A high throw or drop over a ledge can outlast the pose budget.
        // Allow the descent and .2 s to settle on contact, capped at twice that budget.
        const limit = entry.root.userData.returnFlight ? Infinity : CHIBI_RAGDOLL.settleSeconds;
        if (entry.launched >= 0 && entry.age >= limit && entry.previous[1] - entry.current[1] > step) {
          entry.settleSeconds = Math.min(2 * limit, entry.age + .2);
          entry.root.userData.awaitLanding = true;
        }
        if (entry.root.visible && entry.age < (entry.settleSeconds ?? limit) && ragdolls.awake(handle)) continue;
        entry.previous.set(entry.current);
        this.stop(entry);
        entry.body.rest(entry.current);
      }
    }
  }

  // Each live body posed from its ragdoll this frame (a knocked body gets no pose events).
  update(dt, life) {
    this.alpha = life.alpha;
    this.lag = (1 - this.alpha) * life.fixedStep; // seconds from the latest step back to the displayed pose
    for (const entry of this.live) entry.body.redraw?.();
  }

  onDestroy() {
    for (const entry of this.live.splice(0)) entry.body.rest(entry.current);
    this.physics?.dispose();
    this.falling.clear();
    this.physics = null;
    this.pools.clear();
    if (ragdollStage.current === this) ragdollStage.current = null;
  }
}
