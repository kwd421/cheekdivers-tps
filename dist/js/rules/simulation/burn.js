import { FIRE } from "../../content/simulation/burn.js";
export function firesCovering(position, fields, radius) {
  return fields.filter((f) => Math.abs(position.y - f.y) < 1.2 &&
    Math.hypot(position.x - f.x, position.z - f.z) < radius).length;
}
export function shedBurn(burn) {
  burn.stacks = Math.max(0, burn.stacks - FIRE.rollShed);
}
export function burnStep(burn, fires, step) {
  burn.wait -= step;
  if (burn.wait > 0) return null;
  burn.wait += FIRE.tick;
  if (fires) {
    if (++burn.ticks >= FIRE.stackFrom) burn.stacks = Math.min(FIRE.maxStacks, burn.stacks + fires);
    return { raw: FIRE.damage * fires, inFire: true };
  }
  burn.ticks = 0;
  burn.stacks--;
  return { raw: FIRE.afterDamage, inFire: false };
}
