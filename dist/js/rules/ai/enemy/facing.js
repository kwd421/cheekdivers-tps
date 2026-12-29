import { angleDelta } from "../../../engine/lib/math/scalar.js";

// Enemy methods. Which way the body faces as it walks, decided before the
// step (rules/ai/enemy.js update). A soldier (profile.facesWay; the
// third-person game, user 2026-12-19, Helldivers 2) faces where it goes, or
// faces the target it sees and aims at while it steps aside or back, as far
// off its facing as its body's walk can show (bodyProfile.walkOff, radians:
// the chibi rig's four-way walk, content/actors/simulation-body.js; none,
// it turns). Whatever else it would look at (a hit's source, a sound, a
// threat's point, a target it lost) it looks at standing. Walking to it
// faced the old point and came on backwards. Either way the body turns to
// its way before it steps off: no step while the way lies more than 90
// degrees off its facing, slower until it faces it.
// profile.turnFirst alone (the air drones keep it): only that last turn, and
// only when it had nothing else to face the frame before (this.facesWalk).
export const facingMethods = {
  // Before the step. `speed` is the step it would take. Sets aimFocus (the
  // seen target it faces, or null), wayHeading (where its next path point
  // lies) and facingWay (it faces its way this frame); returns the share of
  // the step it may take while it turns.
  planFacing(player, steered, speed) {
    const { profile, position: p } = this;
    const aim = !steered && !this.threat.reacting && this.state === "combat" && this.canSee && player
      ? (profile.requireVisualContact ? this.lastSeen : player.position) : null;
    this.aimFocus = aim;
    this.facingWay = false;
    const own = !this.committedMotion && !this.crowdYield;
    const next = !own ? null : profile.facesWay || (profile.turnFirst && this.facesWalk && !profile.turnRate)
      ? this.navigator.nextPoint(p) : this.navigator.path[0];
    if (!next) return 1;
    const heading = this.wayHeading = Math.atan2(next.x - p.x, next.z - p.z);
    if (profile.facesWay) {
      this.facingWay = speed > 0 && !steered &&
        !(aim && Math.abs(angleDelta(Math.atan2(aim.x - p.x, aim.z - p.z), heading)) <= (this.bodyProfile.walkOff ?? 0));
      if (this.facingWay) this.aimFocus = null;
    } else this.facingWay = Boolean(profile.turnFirst && this.facesWalk && !profile.turnRate);
    const ahead = Math.cos(angleDelta(this.yaw, heading));
    // A hull that turns slowly creeps on as it turns.
    if (profile.turnRate) return Math.max(.1, ahead);
    return this.facingWay ? Math.max(0, ahead) : 1;
  },
};
