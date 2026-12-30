import { SpatialGrid } from "../../engine/spatial-grid.js";
import { ReuseList, sortPrefix } from "../../engine/lib/object-shape.js";
import { circleContact, rectContact } from "../../engine/lib/geometry/rotated-rect.js";

// The chassis blocks wheeled bodies in the existing physics world. Upright
// actors separate here, so it must not stop its own navigator or catch rays
// meant for the actor's armour and hit volumes.
export function chassisPose(box, spec, x, y, z, yaw) {
  box.angle = yaw; box.w = spec.w; box.d = spec.d;
  box.x = x + Math.sin(yaw) * spec.offset;
  box.z = z + Math.cos(yaw) * spec.offset;
  box.minY = y; box.maxY = y + spec.height;
  return box;
}
function poseChassis(actor) {
  const p = actor.position;
  actor.chassis.disabled = !actor.alive || Boolean(actor.arrival);
  chassisPose(actor.chassis, actor.profile.chassis, p.x, p.y, p.z, actor.yaw);
}
// A parked car can sleep while no physics step runs. Keep a turning or
// landing hull outside it without waking every car or pushing a driven one.
function settleChassis(actor) {
  poseChassis(actor);
  const box = actor.chassis;
  if (box.disabled || !actor.world.vehicles) return;
  for (const v of actor.world.vehicles) {
    const car = v.collider;
    if (v.speed || car.disabled || car.minY >= box.maxY || car.maxY <= box.minY) continue;
    const reach = box.reach + (car.w + car.d) / 2;
    if (Math.abs(car.x - box.x) > reach || Math.abs(car.z - box.z) > reach) continue;
    const hit = rectContact(box, car);
    if (hit && hit.depth > 1e-6) displace(actor, hit.x, hit.z, hit.depth, box.w / 2, box.height);
  }
}
export function attachChassis(actor, world) {
  const spec = actor.profile.chassis;
  if (!spec) return;
  actor.chassis = { ...spec, kind: "vehicle", kinematic: true, trigger: true, occludes: false, bulletPassThrough: true,
    reach: Math.hypot(spec.w, spec.d) / 2 + Math.abs(spec.offset) };
  poseChassis(actor);
  if (world.vehicles?.length) world.dynamic.push(actor.chassis);
}

// A grave can stay in the roster. Retire its moving record as soon as the
// actor dies so the next physics step releases the body and ray owner.
export function detachChassis(actor) {
  if (!actor.chassis) return;
  actor.chassis.disabled = true;
  const list = actor.world.dynamic, index = list.indexOf(actor.chassis);
  if (index >= 0) list.splice(index, 1);
  actor.chassis = null;
}

const contact = {};
export function chassisContact(box, p, radius, height, other = null) {
  if (box.disabled || other?.disabled || p.y >= box.maxY || p.y + height <= box.minY) return null;
  return other ? rectContact(other, box) : circleContact(box, p.x, p.z, radius, contact);
}
function displace(actor, x, z, distance, radius, height) {
  const p = actor.position, next = actor.movementWorld.resolveMove(p, x * distance, z * distance, radius, height);
  const moved = (next.x - p.x) * x + (next.z - p.z) * z;
  actor.place(next.x, next.y, next.z);
  if (actor.chassis) poseChassis(actor);
  return moved;
}

// A walker slides around the plate. Divide the correction between two
// hulls, or give a blocked walker the room a wall prevented them taking.
export function separateChassis(owner, actor, radius = scaledBody(actor)?.radius ?? .42) {
  const box = owner.chassis, other = actor.chassis, p = actor.position;
  const height = other?.height ?? (actor.crouched ? 1.79 : actor.bodyProfile?.height ?? 1.91);
  const hit = chassisContact(box, p, radius, height, other);
  if (!hit || hit.depth < 1e-6) return false;
  const { x, z, depth } = hit;
  const moved = displace(actor, x, z, other ? depth / 2 : depth, other ? other.w / 2 : radius, height);
  if (depth - moved > 1e-6) displace(owner, -x, -z, depth - moved, box.w / 2, box.height);
  return true;
}

// Most walkers use the same crowd footprint regardless of art. A scaled
// rig gives both the walk and the push its authored, scaled body.
export const scaledBody = actor => actor.bodyProfile?.rigScale ? actor.bodyProfile : null;

// Route steering only separates moving guards. Keep stopped bodies apart
// too, without assigning new tactical goals or moving through world solids.
// Walkers closer than SPACING push apart within their frame budgets. A
// chassis has its own reach and a solid edge. Find pairs (i < j) through the
// broadphase (engine/spatial-grid.js) at the start of each pass. Leave a
// margin of REACH around the combined body radii. If a body drifts over
// half the margin, test every remaining pair in the original order.
const SPACING = 0.88, REACH = 0.5, DRIFT = REACH / 2 - 0.05;

export class BodySeparation {
  constructor(reserve = 0) {
    this.space = new SpatialGrid(4);
    this.indexed = 0;
    this.start = new Float64Array(reserve * 2);
    this.budgets = new Float32Array(reserve);
    // Refilled for every body every frame: keeps its storage.
    this.candidates = new ReuseList();
    const list = this.candidates, self = this;
    // The grid hands every body in the cells a query meets; this keeps the
    // later ones (j > i) near enough to matter.
    this.collector = { add(j) { if (j > self.from && self.close(j)) list.push(j); } };
    this.from = 0;
  }
  close(j) {
    const s = this.start, i = this.from, dx = s[j * 2] - s[i * 2], dz = s[j * 2 + 1] - s[i * 2 + 1];
    const r = this.reach + (this.enemies[j].chassis?.reach ?? scaledBody(this.enemies[j])?.radius ?? SPACING / 2);
    return dx * dx + dz * dz < r * r;
  }
  index(enemies, dt, budgets) {
    const n = enemies.length, space = this.space;
    this.enemies = enemies;
    if (this.start.length < n * 2) {
      const capacity = Math.max(n, this.start.length);
      this.start = new Float64Array(capacity * 2);
      this.budgets = new Float32Array(capacity);
    }
    budgets ??= this.budgets;
    for (let i = 0; i < n; i++) {
      const e = enemies[i], p = e.position;
      // A charging guard can close faster than the walking correction
      // can undo. Pay for that step on the runner, not a planted neighbour.
      const step = e.forced?.down ? e.forced.speed : e.actualMovementSpeed;
      budgets[i] = dt * (1.5 + Math.min(4.5, step ?? 0));
      if (e.chassis) {
        if (e.alive) settleChassis(e);
        else detachChassis(e);
      }
      this.start[i * 2] = p.x;
      this.start[i * 2 + 1] = p.z;
      if (e.alive && !e.arrival && !e.committedMotion) space.set(i, p.x, p.z, e.chassis?.reach ?? scaledBody(e)?.radius ?? 0);
      else space.delete(i);
    }
    for (let i = n; i < this.indexed; i++) space.delete(i);
    this.indexed = n;
  }
  // budgets: each body's push left this frame (Float32Array, one per enemy).
  run(enemies, dt, budgets) {
    this.index(enemies, Math.max(0, dt), budgets);
    budgets ??= this.budgets;
    const n = enemies.length, list = this.candidates, s = this.start;
    this.wide = false;
    for (let i = 0; i < n; i++) {
      const a = enemies[i];
      if (!a.alive || a.arrival || a.committedMotion) continue;
      if (this.wide) { for (let j = i + 1; j < n; j++) this.pair(enemies, budgets, i, j); continue; }
      list.clear();
      this.from = i;
      this.reach = (a.chassis?.reach ?? scaledBody(a)?.radius ?? SPACING / 2) + REACH;
      const R = this.reach + SPACING / 2;
      this.space.near(s[i * 2] - R, s[i * 2 + 1] - R, s[i * 2] + R, s[i * 2 + 1] + R, this.collector);
      if (list.count > 1) sortPrefix(list.items, list.count, ascending);
      let last = i;
      // A chassis can occupy several cells. Visit its sorted index once.
      for (let k = 0; k < list.count && !this.wide; k++)
        if (list.items[k] !== last) this.pair(enemies, budgets, i, last = list.items[k]);
      // A body drifted past the reach: the rest of this row, and every later
      // row, test all their pairs.
      if (this.wide) for (let j = last + 1; j < n; j++) this.pair(enemies, budgets, i, j);
    }
  }
  pair(enemies, budgets, i, j) {
    const a = enemies[i], b = enemies[j];
    if (!b.alive || b.arrival || b.committedMotion) return;
    if (a.chassis || b.chassis) {
      if (a.chassis ? separateChassis(a, b) : separateChassis(b, a)) {
        this.drifted(i, a.position); this.drifted(j, b.position);
      }
      return;
    }
    if ((a.remoteIdle && b.remoteIdle) || (!budgets[i] && !budgets[j])) return;
    const pa = a.position, pb = b.position;
    if (Math.abs(pa.y - pb.y) > 1.2) return;
    let dx = pb.x - pa.x, dz = pb.z - pa.z;
    const distance2 = dx * dx + dz * dz;
    const ar=scaledBody(a), br=scaledBody(b);
    const gap=(ar?.radius ?? SPACING/2)+(br?.radius ?? SPACING/2);
    if (distance2 >= gap*gap) return;
    const distance = Math.sqrt(distance2);
    if (distance > 0.0001) { dx /= distance; dz /= distance; }
    else { dx = (i + j) % 2 ? 1 : -1; dz = 0; }
    const half = (gap - distance) * 0.5;
    const pushA = Math.min(half, budgets[i]), pushB = Math.min(half, budgets[j]);
    if (pushA > 0) {
      const next = a.movementWorld.resolveMove(pa, -dx * pushA, -dz * pushA, ar?.radius ?? .42, ar?.height ?? 1.91);
      budgets[i] = Math.max(0, budgets[i] - Math.hypot(next.x - pa.x, next.z - pa.z));
      a.place(next.x, next.y, next.z);
      this.drifted(i, a.position);
    }
    if (pushB > 0) {
      const next = b.movementWorld.resolveMove(pb, dx * pushB, dz * pushB, br?.radius ?? .42, br?.height ?? 1.91);
      budgets[j] = Math.max(0, budgets[j] - Math.hypot(next.x - pb.x, next.z - pb.z));
      b.place(next.x, next.y, next.z);
      this.drifted(j, b.position);
    }
  }
  drifted(i, p) {
    const s = this.start, dx = p.x - s[i * 2], dz = p.z - s[i * 2 + 1];
    if (dx * dx + dz * dz > DRIFT * DRIFT) this.wide = true;
  }
}
const ascending = (a, b) => a - b;
