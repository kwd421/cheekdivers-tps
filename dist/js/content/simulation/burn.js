// Ground fire from a fire grenade (design 2026-10-25/26). It burns
// FIRE.seconds. Every FIRE.tick an actor standing in fires takes FIRE.damage
// per fire it stands in (overlapping fires add up) and, from its
// FIRE.stackFrom-th tick in a row on, gains a burn stack per fire (at most
// FIRE.maxStacks). Out of the fire each stack is one FIRE.afterDamage tick,
// using it up. A roll sheds FIRE.rollShed stacks (shed). All of it shows as
// burn (orange) numbers, ignores armour, walls and roll invulnerability; it
// only needs the actor on the fire's floor. Its radius is `reach` times the
// frag grenade's (GRENADE, handed in by Grenades).
export const FIRE = Object.freeze({
  reach: 1,
  seconds: 5,
  tick: 0.5,
  damage: 5,
  maxStacks: 8,
  stackFrom: 3,
  afterDamage: 3,
  rollShed: 3,
});
