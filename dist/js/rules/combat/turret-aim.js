import { clamp } from "../../engine/lib/math/scalar.js";
import { groundDistance } from "../../engine/areas.js";
import { Vec3 } from "../../engine/lib/math/vec3.js";
import { FLOOR_LIFT } from "../../engine/world/world-query-rules.js";
import { rootPoint } from "../simulation/weapon-pose.js";
import { trackGround, trackSuspension } from "../simulation/track-suspension.js";

const DEGREE = Math.PI / 180;

// A barrel pivots on its trunnion after the ring turns. Both axes ride
// the actual track plane. Aiming and shot emission read the same sockets.
export class TurretAim {
  constructor(enemy, elevation) {
    const { gunHinge, turret, trackBed, fixedWeapons } = enemy.bodyProfile;
    this.enemy = enemy;
    this.hinge = gunHinge;
    this.ring = turret;
    this.weapon = fixedWeapons[0];
    this.suspension = trackSuspension(trackBed);
    this.ground = null;
    this.last = { x: NaN, y: NaN, z: NaN, yaw: NaN };
    this.breech = [...this.weapon.breech];
    this.muzzle = [...this.weapon.muzzle];
    this.start = new Vec3();
    this.tip = new Vec3();
    this.end = new Vec3();
    this.low = -elevation[1] * DEGREE;
    this.high = -elevation[0] * DEGREE;
    this.yaw = this.pitch = this.desired = 0;
    this.sr = this.sp = 0;
    this.cr = this.cp = 1;
    this.outside = this.obstructed = false;
    this.crowded = false;
  }
  get blocked() { return this.outside || this.obstructed; }
  // Aim for a reachable firing position on this side of the ridge.
  // Pathfinding all the way to a target beyond a cliff may never finish.
  reposition(out, target, minimum) {
    const { position: p, navigator, yieldSide } = this.enemy;
    const distance = groundDistance(p, target);
    const dx = (target.x - p.x) / (distance || 1), dz = (target.z - p.z) / (distance || 1);
    // On an actual ramp the next length of track may supply the
    // missing elevation. On a flat shelf use distance instead.
    const next = this.ground(p.x + 4*dx, p.z + 4*dz);
    const helps = (next - p.y + FLOOR_LIFT) * Math.sign(this.desired) < -.15;
    const step = this.outside && !helps ? -4 : Math.min(3, distance - minimum - .5);
    if (this.crowded || navigator.failed || Math.abs(step) < 1.1)
      return out.set(p.x + dz * yieldSide * 3, p.y, p.z - dx * yieldSide * 3);
    return out.set(p.x + dx * step, p.y, p.z + dz * step);
  }
  // Inverse of root yaw, track roll and track pitch (ZXY). In this
  // frame the ring centre, hinge and stops are fixed, even on a bank.
  target(point, y) {
    const { enemy, suspension, last, hinge, ring } = this;
    const p = enemy.position, yaw = enemy.yaw;
    this.obstructed = this.outside = false;
    if (!point) { this.yaw = yaw; this.desired = 0; return; }
    this.ground ??= trackGround(enemy.world);
    if (last.x !== p.x || last.z !== p.z || last.y !== p.y || last.yaw !== yaw) {
      last.x = p.x; last.y = p.y; last.z = p.z; last.yaw = yaw;
      suspension.pose(p, last, this.ground, 0, true);
    }
    const { pitch, roll, lift } = suspension.frame;
    this.sr = Math.sin(roll); this.cr = Math.cos(roll);
    this.sp = Math.sin(pitch); this.cp = Math.cos(pitch);
    const dx = point.x - p.x, dy = y - p.y - lift, dz = point.z - p.z, s = Math.sin(yaw), c = Math.cos(yaw);
    const side = dx*c - dz*s, ahead = dx*s + dz*c, up = dy*this.cr - side*this.sr;
    const x = side*this.cr + dy*this.sr - ring[0], z = ahead*this.cp - up*this.sp - ring[1];
    const run = Math.hypot(x, z) - (hinge[2] - ring[1]);
    this.yaw = yaw + Math.atan2(x, z);
    const wanted = Math.atan2(hinge[1] - (up*this.cp + ahead*this.sp), run);
    this.desired = clamp(wanted, this.low, this.high);
    this.outside = wanted !== this.desired || run < this.weapon.muzzle[2] - hinge[2];
  }
  // A point on the bore in actor-local metres. Weapon data measures
  // height from the actor origin. The track frame starts at its soles.
  socket(out, point, c, s) {
    const { hinge, ring, pitch, cp, sp, cr, sr } = this;
    const down = Math.sin(pitch), forward = Math.cos(pitch);
    const x = point[0] - ring[0], y = point[1] + FLOOR_LIFT - hinge[1], z = point[2] - hinge[2];
    const up = hinge[1] + y*forward - z*down, along = hinge[2] - ring[1] + y*down + z*forward;
    const side = ring[0] + x*c + along*s, ahead = ring[1] - x*s + along*c;
    const rise = up*cp - ahead*sp;
    out[0] = side*cr - rise*sr;
    out[1] = this.suspension.frame.lift + side*sr + rise*cr;
    out[2] = up*sp + ahead*cp;
  }
  advance(yaw, step, point, y, sight) {
    const { enemy, weapon, start, tip, end } = this;
    this.pitch += clamp(this.desired - this.pitch, -step, step);
    if (!point) return;
    const c = Math.cos(yaw - enemy.yaw), s = Math.sin(yaw - enemy.yaw);
    this.socket(this.breech, weapon.breech, c, s);
    this.socket(this.muzzle, weapon.muzzle, c, s);
    rootPoint(start, enemy.motion.transform, this.breech);
    rootPoint(tip, enemy.motion.transform, this.muzzle);
    const distance = Math.hypot(point.x - tip.x, y - tip.y, point.z - tip.z);
    end.subVectors(tip, start).normalize().multiplyScalar(distance).add(tip);
    if (this.outside || !enemy.rangeAttack?.preparing && (!enemy.canSee || !enemy.rangeAttack?.gun?.bears(yaw))) return;
    // The breech must clear the entire tube. A ridge downrange may
    // hide the body even when the crew can see the top of the target.
    this.obstructed = Boolean(sight.traceSolid(start, tip)) || sight.traceSolid(tip, end)?.record?.kind === "terrain";
  }
}
