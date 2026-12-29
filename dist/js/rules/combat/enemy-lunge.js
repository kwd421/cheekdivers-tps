import { settleNumbers } from "../../engine/lib/object-shape.js";
import { Vec3 } from "../../engine/lib/math/vec3.js";
import { angleDelta } from "../../engine/lib/math/scalar.js";
import { intersectPose } from "../../engine/body-shapes.js";
import { ballisticsOf, bulletBody } from "./ballistics.js";

const EPSILON = 1e-8;
const from = new Vec3(), to = new Vec3(), ray = { flight: true, padding: 0, maxDistance: 0 };

// One committed straight dash of an enemy (enemy.committedMotion, run by
// Enemy.update in place of the route): a ram, a rush, a leap, a charge. The
// owner starts it and reads `done` / `impacted` / `missed` on its own update.
//   start(goal, { speed, time, follow, stopAt, turn, overshoot })
//   speed   metres per second
//   time    longest dash, seconds (default: until the goal)
//   follow  a target whose live position the dash steers to (default: the
//           goal point is locked at the start)
//   stopAt  ends this far (horizontal metres) from the goal
//   turn    a charge that cannot turn faster than this (degrees a second): it
//           runs on past a goal that stepped aside, `overshoot` metres
//           (default 3), and has `missed`; so has one that ran into a solid
//   diveRadius  a flying housing's contact radius. Fly in 3D through the
//           locked point until a solid or a player stops the run.
export class EnemyLunge {
  constructor(enemy) {
    this.enemy = enemy;
    this.goal = new Vec3();
    this.done = false;
    this.impacted = false;
    this.missed = false;
    this.heading = 0;
    this.past = 0; // metres run since the goal fell behind
    this.options = null;
    this.age = 0;
    this.direction = new Vec3();
    this.motion = { x: 0, z: 0, moved: 0 };
    settleNumbers(this, ["age", "heading", "past"]);
  }
  get running() { return this.enemy.committedMotion === this; }
  start(goal, options) {
    const { enemy } = this;
    this.goal.copy(goal);
    this.options = options;
    this.age = this.past = 0;
    this.heading = Math.atan2(goal.x - enemy.position.x, goal.z - enemy.position.z);
    this.done = this.impacted = this.missed = false;
    if (options.diveRadius) {
      this.direction.subVectors(goal, enemy.position).y -= enemy.bodyProfile.aimHeight;
      this.direction.normalize();
    }
    enemy.navigator.stop();
    enemy.committedMotion = this;
  }
  cancel() {
    if (this.running) this.enemy.committedMotion = null;
    this.done = false;
  }
  // Called by the owner once it has handled `done`.
  release() {
    this.cancel();
    this.impacted = false;
  }
  advance(dt) {
    const { enemy, goal, options } = this, p = enemy.position;
    if (options.follow) goal.copy(options.follow.position);
    this.age += dt;
    // A zero turn rate checks live contact but commits to the launch line.
    if (options.turn != null) return this.charge(dt);
    if (options.diveRadius) return this.dive(dt);
    const dx = goal.x - p.x, dz = goal.z - p.z;
    const remaining = Math.max(0, Math.hypot(dx, dz) - (options.stopAt ?? 0));
    const x = dx / (Math.hypot(dx, dz) || 1), z = dz / (Math.hypot(dx, dz) || 1);
    if (this.done) return { x, z, moved: 0 };
    const step = Math.min(options.speed * dt, remaining);
    const expectedX = p.x + x * step, expectedZ = p.z + z * step;
    const moved = step > 0 ? enemy.character.move(x, z, step, enemy.bodyProfile.radius, enemy.bodyProfile.height) : 0;
    this.impacted = Math.hypot(p.x - expectedX, p.z - expectedZ) > EPSILON;
    this.done = this.impacted || remaining - step <= EPSILON || this.age + EPSILON >= (options.time ?? Infinity);
    return { x, z, moved };
  }
  // Sweep the actual step. Keep the housing outside the solid so a
  // wall blocks the blast on its far side. Riders are behind their hull.
  dive(dt) {
    const { enemy, options, direction } = this, { ai, diveRadius: radius } = options;
    const { x, z } = direction, height = enemy.bodyProfile.aimHeight;
    const motion = this.motion;
    motion.x = x; motion.z = z; motion.moved = 0;
    if (this.done) return motion;
    const step = options.speed * dt;
    from.copy(enemy.position).y += height;
    to.copy(from).addScaledVector(direction, step + radius);
    const solid = ai.sight.traceSolid(from, to);
    ray.maxDistance = solid ? Math.max(0, solid.t * (step + radius) - radius) : step;
    ray.padding = radius;
    this.impacted = Boolean(solid);
    const ballistics = ballisticsOf(ai.map);
    for (const player of ai.players) {
      if (player.dead || player.extracted || player.damageBody) continue;
      const body = bulletBody(ballistics, player);
      const hit = body && intersectPose(body, from, direction, ray);
      if (hit) { this.impacted = true; ray.maxDistance = hit.distance; }
    }
    // The underside reaches flat ground first in a shallow dive.
    from.y -= radius;
    to.copy(from).addScaledVector(direction, ray.maxDistance);
    const below = ai.sight.traceSolid(from, to);
    if (below) { this.impacted = true; ray.maxDistance *= below.t; }
    motion.moved = ray.maxDistance;
    from.y += radius;
    from.addScaledVector(direction, motion.moved);
    enemy.place(from.x, from.y - height, from.z);
    this.missed = !this.impacted && this.age + EPSILON >= options.time;
    this.done = this.impacted || this.missed;
    return motion;
  }
  // Reached: the goal near enough and ahead of it, not beside it.
  charge(dt) {
    const { enemy, goal, options } = this, p = enemy.position, most = options.turn * Math.PI / 180 * dt;
    const bearing = Math.atan2(goal.x - p.x, goal.z - p.z);
    if (!this.done && !this.past) this.heading += Math.max(-most, Math.min(most, angleDelta(this.heading, bearing)));
    const x = Math.sin(this.heading), z = Math.cos(this.heading);
    if (this.done) return { x, z, moved: 0 };
    const step = options.speed * dt, expectedX = p.x + x * step, expectedZ = p.z + z * step;
    const moved = enemy.character.move(x, z, step, enemy.bodyProfile.radius, enemy.bodyProfile.height);
    this.impacted = Math.hypot(p.x - expectedX, p.z - expectedZ) > EPSILON;
    const dx = goal.x - p.x, dz = goal.z - p.z, ahead = dx * x + dz * z;
    const reached = Math.hypot(dx, dz) <= (options.stopAt ?? 0) + EPSILON && ahead >= Math.hypot(dx, dz) * .8;
    if (ahead <= 0) this.past += step;
    this.missed = !reached && (this.impacted || this.past > (options.overshoot ?? 3) || this.age + EPSILON >= (options.time ?? Infinity));
    this.done = reached || this.missed;
    return { x, z, moved };
  }
}
