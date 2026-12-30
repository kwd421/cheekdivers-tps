import { angleDelta } from "../../engine/lib/math/scalar.js";
import { settleNumbers } from "../../engine/lib/object-shape.js";
import { TurretAim } from "./turret-aim.js";

const DEGREE = Math.PI / 180;

// A gun that swings at its own speed instead of facing its target at once
// (rangeAttack `aimTurn`: { rate: degrees a second, within: degrees off at
// which it counts as on the target }). On a body with a turret (bodyProfile
// `turret`: [x, z], where it turns) the gun turns apart from the hull and its
// bearing is where the enemy looks (enemy.viewYaw); on any other body the
// whole body holds the gun's line while it aims and fires.
export class GunTurn {
  constructor(enemy, { rate, within = 0, elevation }) {
    this.enemy = enemy;
    this.rate = rate * DEGREE;
    this.within = within * DEGREE;
    this.turret = Boolean(enemy.bodyProfile.turret);
    this.mount = elevation && enemy.bodyProfile.gunHinge ? new TurretAim(enemy, elevation) : null;
    this.yaw = enemy.yaw;
    settleNumbers(this, ["yaw"]);
    if (this.turret) enemy.viewYaw = this.yaw;
  }
  bears(yaw) {
    const m = this.mount;
    return Math.abs(angleDelta(this.yaw, m ? m.yaw : yaw)) <= this.within && (!m || Math.abs(m.desired - m.pitch) <= 1e-8);
  }
  // Towards yaw for dt. `free`: not aiming, a gun without a turret goes with its body.
  advance(dt, yaw, free, point, height, sight) {
    const { enemy } = this;
    if (free && !this.turret) { this.yaw = enemy.yaw; return; }
    const step = this.rate * dt;
    if (this.mount) {
      this.mount.target(point, height);
      yaw = this.mount.yaw;
    }
    this.yaw += Math.max(-step, Math.min(step, angleDelta(this.yaw, yaw)));
    if (!this.turret) return;
    this.mount?.advance(this.yaw, step, point, height, sight);
    enemy.viewYaw = this.yaw;
    enemy.snapshot?.writeYaw(enemy);
  }
}
