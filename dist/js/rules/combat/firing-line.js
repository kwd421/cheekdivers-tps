import { Vec3 } from "../../engine/lib/math/vec3.js";

// Where a shot leaves from in a game of exact bullets (ballistics.js `eyes`),
// by what stands between the gun and the aim point. The gun hangs well under
// the eye that aims, so a low wall the shooter sees over would take the shot:
// she lifts the gun to the eye then, as a person does. In order:
//   the gun's own line, when it is clear to the aim point;
//   the line from eye height straight over the gun, when that one is clear or
//     gets past what stopped the gun (her own sandbags, then a post or the
//     target's cover takes the shot);
//   the gun's line anyway: the shot meets what is in its way (a wall as high
//     as the eye stops both at the same place).
// A gun with something between it and the body (it pokes into a wall) fires
// from eye height over it, whatever that line meets, or not at all (block).
// Only straight up, and only where the body and the lifted gun are in the open
// themselves: over the top of a wall, never through it or round its corner.
// A terrain ridge is always hit on the muzzle line, even if the camera
// can see a target beyond it.

// A line that ends this close (m) to the aim point has reached it: the point
// is on the solid it met.
const REACHED = 0.15;
// A gun poking into a wall strikes the crosshair's point on it up to this much
// (m) farther off than the gun reaches.
const AT_HAND = 0.5;
// The eye's line gets past what stopped the gun when it ends this much (m,
// level) farther off.
const PAST = 0.5;
// Under this (m) there is nothing to lift: the gun is at the eye.
const LEAST_LIFT = 0.05;

const level = (a, b) => Math.hypot(b.x - a.x, b.z - a.z);

export class FiringLine {
  // query(from, to): the nearest solid between two points, { t }, or null.
  constructor(query) {
    this.query = query;
    this.origin = new Vec3(); // where the shot leaves from
    this.end = new Vec3();    // where it is blocked (short, or block)
    this.over = new Vec3();
    this.gunEnd = new Vec3();
    this.block = null; // what stands between the body and the gun: no shot leaves
    this.obstacle = null;
    this.lift = 0;     // m the origin is above the gun
    this.short = false; // something takes the shot before the aim point: at end
  }
  // chest, muzzle: the gun's line on the body; aim: the aim point; eyeY: the
  // shooter's eye, world height.
  solve(chest, muzzle, aim, eyeY) {
    const { origin, over, end, gunEnd } = this;
    this.lift = 0; this.short = false;
    this.block = this.query(chest, origin.copy(muzzle));
    if (this.block?.record?.kind === "terrain") {
      end.copy(chest).lerp(muzzle, this.block.t);
      return this;
    }
    if (!this.block && !this.stops(origin, aim)) return this;
    if (!this.block && this.obstacle?.kind === "terrain") { this.short = true; return this; }
    gunEnd.copy(end);
    const lift = eyeY - muzzle.y;
    over.copy(chest).y = origin.y = eyeY;
    if (lift > LEAST_LIFT && this.ahead(chest, aim) && !this.query(chest, over) && !this.query(over, origin)) {
      const stopped = this.stops(origin, aim);
      if (!stopped || this.block || level(origin, end) > level(origin, gunEnd) + PAST) { this.lift = lift; this.block = null; this.short = stopped; return this; }
    }
    origin.copy(muzzle);
    if (!this.block) { this.short = true; end.copy(gunEnd); }
    // The gun in the wall: where the crosshair is on that wall, else where the gun goes in.
    else if (chest.distanceTo(aim) > chest.distanceTo(muzzle) + AT_HAND || this.stops(chest, aim))
      this.end.copy(chest).lerp(muzzle, this.block.t);
    else this.end.copy(aim);
    return this;
  }
  // Whether a solid ends the line short of the aim point; end: where.
  stops(from, aim) {
    const hit = this.query(from, aim);
    this.obstacle = hit?.record;
    if (!hit) return false;
    this.end.copy(from).lerp(aim, hit.t);
    return this.end.distanceToSquared(aim) > REACHED * REACHED;
  }
  // The lifted gun still has the aim point in front of it (not under or behind it).
  ahead(chest, aim) {
    return (aim.x - this.origin.x) * (aim.x - chest.x) + (aim.z - this.origin.z) * (aim.z - chest.z) > 0;
  }
}
