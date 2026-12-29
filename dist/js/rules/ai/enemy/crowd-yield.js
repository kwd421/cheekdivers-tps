// Enemy methods. Crowd yielding: a short local sidestep in combat so allies
// stop crowding each other.
export const crowdYieldMethods = {
  beginCrowdYield(target) {
    if (this.crowdYield || this.clock < this.yieldRetryAt ||
        this.state !== "combat" || !this.canSee || this.weaponDry ||
        this.committedAttack?.()) return false;
    const p = this.position, dx = target.x-p.x, dz = target.z-p.z;
    const length = Math.hypot(dx,dz);
    if (!Number.isFinite(length) || length <= 0.001) return false;
    // One short local sidestep, not a searched firing/cover position.
    this.crowdYield = { x:dz/length*this.yieldSide, z:-dx/length*this.yieldSide,
      left:0.85, age:0, blocked:0, moved:0 };
    this.yieldRetryAt = this.clock + 2.5;
    this.attackIntent = null;
    this.firingStance = this.turningToTarget = false;
    this.navigator.stop();
    this.trace("crowd-yield");
    return true;
  },
  updateCrowdYield(dt, neighbors) {
    const step = this.crowdYield, p = this.position;
    this.yieldedThisFrame = true;
    const speed = this.walkOnly ? Math.min(1.5, this.profile.patrol) : 1.5;
    const amount = Math.min(speed*dt, step.left);
    const next = this.character.resolveMove(step.x*amount,step.z*amount,
      this.bodyProfile?.radius ?? 0.42, this.bodyProfile?.height ?? 1.91);
    // World collision does not include actors. Never squeeze farther into one.
    const blocked = neighbors.some(other => Math.abs(other.y-p.y)<1.2 &&
      Math.hypot(next.x-other.x,next.z-other.z)<0.88 &&
      Math.hypot(next.x-other.x,next.z-other.z)<Math.hypot(p.x-other.x,p.z-other.z));
    const dx = blocked ? 0 : next.x-p.x, dz = blocked ? 0 : next.z-p.z;
    const moved = Math.hypot(dx,dz);
    if (!blocked) this.place(next.x,next.y,next.z);
    step.left -= moved;
    step.moved += moved;
    step.age += dt;
    step.blocked = moved < amount*0.1 ? step.blocked+dt : 0;
    if (step.left<=0.02 || step.age>=0.8 || step.blocked>=0.15) {
      this.lastYield = {moved:step.moved,reason:step.blocked>=0.15
        ? (blocked ? "actor" : "world") : step.left<=0.02 ? "complete" : "limit"};
      if (step.blocked>=0.15) this.yieldSide *= -1;
      this.crowdYield = null;
      this.thinkDelay = 0;
    }
    return {x:moved ? dx/moved : 0,z:moved ? dz/moved : 0,moved};
  },
};
