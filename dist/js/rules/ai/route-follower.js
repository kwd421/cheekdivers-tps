import { settleNumbers } from "../../engine/lib/object-shape.js";
import { Navigation } from "../../engine/game/navigation.js";
import { scaledBody } from "./body-separation.js";

// Long one-way crossings favor making progress around obstacles over finding
// the shortest detour. The same grid and clearance checks still apply.
const CROSSING_GOAL_WEIGHT = 1.5;
// Arrival among a crowd, in body radii (spotTaken): within `near` of its last
// point, that point counts as taken by a body closer to it than `taken`
// (two radii: the two would overlap).
const CROWD_ARRIVAL = Object.freeze({ near: 4, taken: 2 });

export class RouteFollower {
  // forwardOnly: it never steps back off its way to give way (walk()).
  // crowdArrival: it arrives beside a mate on its last point (spotTaken).
  constructor(character, now, { forwardOnly = false, crowdArrival = false } = {}) {
    this.character = character;
    this.forwardOnly = forwardOnly;
    this.crowdArrival = crowdArrival;
    this.radius = character.profile?.radius ?? 0.42;
    this.height = character.profile?.height ?? 1.91;
    this.navigation = new Navigation(character.movementWorld, {
      now,
      radius: character.profile?.radius ?? 0.43,
      height: this.height,
      cell: 0.45,
      canOpenDoors: true,
    });
    this.goal = null;
    this.arrivedBeside = false;
    this.request = null;
    this.path = [];
    this.arrivalTolerance = 0.14;
    this.blocked = 0;
    this.cooldown = 0;
    this.failed = false;
    this.recoveries = 0;
    this.progressDistance = 0;
    this.progressTarget = null;
    this.bestWaypointDistance = Infinity;
    this.requestAge = 0;
    this.requestLimit = 5;
    this.goalWeight = 1;
    this.lastFailure = null;
    this.failedPaths = 0;
    this.completedPaths = 0;
    settleNumbers(this, ["blocked", "cooldown", "progressDistance", "requestAge", "requestLimit", "goalWeight"]);
  }
  recordFailure(reason, point = this.goal) {
    this.failedPaths++;
    this.lastFailure = {
      reason,
      goal: point ? { x: point.x, z: point.z } : null,
      age: this.request ? this.requestAge : 0,
      limit: this.request ? this.requestLimit : 0,
      expanded: this.request?.expanded || 0,
      workMs: this.request?.workMs || 0,
    };
    this.onFailure?.(this.lastFailure);
  }
  limitGoal(start, point) {
    return this.character.movementWorld.limitGoal?.(start, point) ?? point;
  }
  setCrossingGoal(start, point, force = false) {
    return this.setGoal(start, point, force, CROSSING_GOAL_WEIGHT);
  }
  setGoal(start, point, force = false, goalWeight = 1) {
    if (!point) return false;
    if (!force && this.request) return false;
    point = this.limitGoal(start, point);
    if (
      !force &&
      this.goal &&
      Math.hypot(point.x - this.goal.x, point.z - this.goal.z) < 1.1
    )
      return true;
    if (!force && this.cooldown > 0) return false;
    const goal = this.navigation.destination(point.x, point.z);
    if (!goal) {
      this.recordFailure("blocked-goal", point);
      this.failed = true;
      return false;
    }
    const newJourney =
      !this.goal ||
      Math.hypot(goal.x - this.goal.x, goal.z - this.goal.z) > 1.1;
    if (newJourney) {
      this.recoveries = 0;
      this.progressTarget = null;
      this.bestWaypointDistance = Infinity;
    }
    // Never bank the same tiny advance again on each same-goal replan.
    this.progressDistance = 0;
    this.goal = goal;
    this.arrivedBeside = false;
    this.goalWeight = goalWeight;
    this.request?.cancel(); this.request = this.navigation.request(start, goal, goalWeight);
    this.requestAge = 0;
    this.requestLimit = Math.min(
      8,
      3 + Math.hypot(start.x - goal.x, start.z - goal.z) / 12,
    );
    // Keep walking the old path while the new one is solved (Duckov's
    // MoveToPos does too): a trace re-paths every few tenths of a second and
    // stood still through every solve.
    this.failed = false;
    this.blocked = 0;
    this.cooldown = 0.7;
    return true;
  }
  stop() {
    this.goal = null;
    this.arrivedBeside = false;
    this.request?.cancel(); this.request = null;
    this.path = [];
    this.blocked = 0;
    this.recoveries = 0;
    this.progressDistance = 0;
    this.progressTarget = null;
    this.bestWaypointDistance = Infinity;
  }
  get arrived() {
    return !this.goal && !this.request;
  }
  update(dt, position, speed, neighbors = []) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.request?.status === "searching") {
      this.requestAge += dt;
      if (this.requestAge > this.requestLimit) {
        this.recordFailure("time-limit");
        this.stop();
        this.failed = true;
      }
    }
    // A distant walker can cover several 45 cm navigation cells in its
    // 300 ms tick. Only spend the unused part of that tick after a corner
    // is actually reached. Never buy extra movement after a collision.
    if (this.goalWeight !== CROSSING_GOAL_WEIGHT || !this.forwardOnly || dt < .1 ||
        speed <= 0 || this.path.length < 2) return this.walk(position, speed, neighbors, dt);
    const x = position.x, z = position.z;
    let left = dt, moved = 0;
    for (let i = 0; i < 4 && left > 1e-6; i++) {
      const point = this.nextPoint(position);
      if (!point) break;
      const step = Math.min(left, Math.hypot(point.x - position.x, point.z - position.z) / speed);
      moved += this.walk(position, speed, neighbors, step).moved;
      left -= step;
      if (point !== this.path[0] || Math.hypot(point.x - position.x, point.z - position.z) >= this.arrivalTolerance) break;
    }
    return { x: (position.x - x) / (moved || 1), z: (position.z - z) / (moved || 1), moved };
  }
  // The point it walks to next: a path found since the last frame taken on,
  // corners already reached dropped. Read before update() to know the way it
  // is about to walk (rules/ai/enemy.js turns to it first).
  nextPoint(position) {
    if (this.request?.status === "ready") {
      this.completedPaths++;
      this.path = this.request.path;
      this.request = null;
    } else if (this.request?.status === "unreachable") {
      this.recordFailure(this.request.failureReason || "open-exhausted");
      this.stop();
      this.failed = true;
    }
    while (
      this.path.length &&
      Math.hypot(this.path[0].x - position.x, this.path[0].z - position.z) <
        this.arrivalTolerance
    )
      this.path.shift();
    return this.path[0];
  }
  // Its last point stood on by another body while it is near: it is there
  // as near as the crowd lets it, and arrives. A site's ring clamps a squad's
  // goals onto its edge (world-query-rules.js limitGoal), one beside the
  // other; one whose point a mate stood on side-stepped every frame between
  // the mates' pushes (CROWD_ARRIVAL in body radii).
  spotTaken(next, distance, neighbors) {
    if (!this.crowdArrival || this.path.length !== 1 || distance > this.radius * CROWD_ARRIVAL.near) return false;
    // Only crowd mates take a spot (neighbors.mates, rules/ai/system-population.js):
    // the player it walks up to is no mate.
    for (let i = 0, mates = neighbors.mates ?? neighbors.length; i < mates; i++)
      if (Math.hypot(neighbors[i].x - next.x, neighbors[i].z - next.z) < this.radius * CROWD_ARRIVAL.taken) return true;
    return false;
  }
  walk(position, speed, neighbors, dt) {
    const next = this.nextPoint(position);
    if (!next) {
      if (!this.request) this.goal = null;
      return { x: 0, z: 0, moved: 0 };
    }
    if (speed <= 0) return { x: 0, z: 0, moved: 0 };
    const dx = next.x - position.x,
      dz = next.z - position.z,
      distance = Math.hypot(dx, dz);
    if (this.spotTaken(next, distance, neighbors)) {
      this.stop();
      this.arrivedBeside = true;
      return { x: 0, z: 0, moved: 0 };
    }
    if (
      !this.progressTarget ||
      Math.hypot(
        next.x - this.progressTarget.x,
        next.z - this.progressTarget.z,
      ) > 0.01
    ) {
      this.progressTarget = { x: next.x, z: next.z };
      this.bestWaypointDistance = distance;
    }
    let mx = dx / distance,
      mz = dz / distance;
    let close=false;
    for (let i=0;i<neighbors.length;i++) {
      const other=neighbors[i];
      const ox = position.x - other.x,
        oz = position.z - other.z,
        d = Math.hypot(ox, oz);
      const radius=neighbors.actors ? scaledBody(neighbors.actors[i])?.radius : null;
      const reach=Math.max(1.08,this.radius+(radius??.43)+.22);
      if (d > 0.01 && d < reach) {
        close=true;
        mx += (ox / d) * (reach - d) * 1.6;
        mz += (oz / d) * (reach - d) * 1.6;
      }
    }
    let length = Math.hypot(mx, mz) || 1, amount = Math.min(speed * dt, distance);
    // A body that faces its way (forwardOnly; rules/ai/enemy/facing.js) gives
    // way only to the side: the share of the giving way that turns it back
    // is dropped, and with little else left it holds (body-separation.js
    // keeps bodies apart). Two pressed together trod back and forth, every
    // third frame a step backwards.
    const back = this.forwardOnly ? mx * dx / distance + mz * dz / distance : 0;
    if (back < 0) {
      mx -= back * dx / distance;
      mz -= back * dz / distance;
      length = Math.hypot(mx, mz);
      if (length < 0.2) amount = 0;
    }
    mx /= length || 1;
    mz /= length || 1;
    // Only spend the remaining clearance towards a neighbour. Preserve the
    // tangent so a following file can pass a planted guard in a wide lane.
    if (close && neighbors.actors) for (let i=0;i<neighbors.mates;i++) {
      const other=neighbors[i], x=other.x-position.x,z=other.z-position.z;
      const dot=x*mx+z*mz;
      if(dot<=0) continue;
      const d=Math.hypot(x,z), gap=this.radius+(scaledBody(neighbors.actors[i])?.radius??.43);
      const excess=dot*amount-d*Math.max(0,d-gap);
      if(excess<=0) continue;
      const r=excess/(d*d*amount);
      mx-=x*r; mz-=z*r;
    }
    const moved = amount > 0 ? this.character.move(mx, mz, amount, this.radius, this.height) : 0;
    const remaining = Math.hypot(next.x - position.x, next.z - position.z);
    // Avoidance may step backward, then forward to the exact same place.
    // Only a new best distance counts; oscillation must not clear a blockage.
    const progress = Math.max(0, this.bestWaypointDistance - remaining);
    this.bestWaypointDistance = Math.min(this.bestWaypointDistance, remaining);
    if (progress < dt * 0.08) this.blocked += dt;
    else this.blocked = 0;
    this.progressDistance += progress;
    if (this.progressDistance > 0.5) {
      this.recoveries = 0;
      this.progressDistance = 0;
    }
    if (this.blocked > 0.8 && this.goal && this.cooldown === 0) {
      this.recoveries++;
      if (this.recoveries > 3) {
        this.recordFailure("movement-blocked");
        this.stop();
        this.failed = true;
        this.recoveries = 0;
      } else {
        const goal = this.goal;
        this.setGoal(position, goal, true, this.goalWeight);
        this.cooldown = 1.2;
      }
    }
    return { x: mx, z: mz, moved };
  }
}
