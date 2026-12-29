// An enemy's energy shield (profile.shield = { health, regen, regenDelay }),
// layered over its health and armor. A hit that lands while it holds is
// absorbed whole, even past what is left of it (HD1: "absorbs the first
// projectile"). After regenDelay seconds without a hit it refills at regen per
// second. Absorbing hits is not a kill, so health is never touched.
export class EnemyShield {
  constructor({ health, regen = Infinity, regenDelay = 0 }) {
    this.max = health;
    this.health = health;
    this.regen = regen;
    this.regenDelay = regenDelay;
    this.wait = 0;
  }
  get up() { return this.health > 0; }
  absorb(hit) {
    if (!this.up || !(hit.raw > 0)) return false;
    this.health = Math.max(0, this.health - hit.raw);
    this.wait = this.regenDelay;
    return true;
  }
  update(dt) {
    if (this.health >= this.max) return;
    this.wait = Math.max(0, this.wait - dt);
    if (!this.wait) this.health = Math.min(this.max, this.health + this.regen * dt);
  }
}
