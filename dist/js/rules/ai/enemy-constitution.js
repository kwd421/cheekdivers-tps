// An enemy's second pool after health (HD1 "Constitution", profile.constitution
// = { health, decay, acting, woundedSpeed }; Detailed Statistics: "Health is the
// value you see to the right of a health bar; Constitution is to the left").
// Damage past the last health (overkill) comes off the pool.
// - acting: the unit keeps fighting on the pool (bugs: "bleeds to death", or
//   "will charge but does not bleed"), `woundedSpeed` replaces its move speed,
//   and it falls when the pool is gone too.
// - otherwise it falls when health runs out and the pool burns down at `decay`
//   per second: its fall blast goes off when the pool is gone (`fuse`), at
//   once when the killing blow overkilled the whole pool. Hits on the fallen
//   body are not counted.
// decay is per second; a negative decay regrows the pool up to `health`.
export class EnemyConstitution {
  constructor({ health, decay = 0, acting = false }) {
    this.max = health;
    this.pool = health;
    this.decay = decay;
    this.acting = acting;
    this.wounded = false;
  }
  // Health ran out with `overkill` past it. True: it goes on, wounded.
  healthOut(vitals, overkill) {
    if (this.wounded) {
      this.pool = 0;
      return false;
    }
    this.pool = Math.max(0, this.pool - overkill);
    if (!this.acting || this.pool <= 0) return false;
    this.wounded = true;
    vitals.maxHealth = this.max;
    vitals.health = this.pool;
    return true;
  }
  // Seconds until a fallen unit's pool is gone.
  get fuse() {
    return this.pool <= 0 ? 0 : this.decay > 0 ? this.pool / this.decay : Infinity;
  }
  // Bleeding (or regrowing) while wounded. True when it bled out this step.
  update(dt, vitals) {
    if (!this.wounded || !(vitals.health > 0)) return false;
    vitals.health = Math.min(this.max, vitals.health - this.decay * dt);
    this.pool = Math.max(0, vitals.health);
    return !(vitals.health > 0);
  }
}
