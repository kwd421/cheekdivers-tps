// Knocked down: one rule for anyone a hit throws (the player through
// player.forced, player-controller.js; an enemy through enemy.forced,
// rules/ai/enemy-knock.js). forced = { seconds, push, dir: {x, z}, speed,
// down, age }: pushed knock m along dir over push seconds, then lying down
// s, no control till up again.
export const KNOCK_SECONDS = 0.25;

export const knockedDown = (dir, { knock = 0, down = 0, push = KNOCK_SECONDS }, speed = knock / push) =>
  ({ seconds: push + down, push, dir, speed, down, age: 0 });

// Staggered (rules/combat/hit-stagger.js): held, not down, for `seconds`
// (`stagger` keeps the length, to start again on another hit), pushed `step`
// m along dir over its first `stepSeconds` (none: where it stands).
export const staggered = (dir, seconds, step = 0, stepSeconds = 0) =>
  ({ seconds, push: step > 0 ? stepSeconds : 0, dir, speed: step > 0 ? step / stepSeconds : 0, down: 0, stagger: seconds });

// Knocked over where it stands (no push): down for `down` seconds.
export const knockedOver = (dir, down) => ({ seconds: down, push: 0, dir, speed: 0, down });

// One frame of it: the clock runs, and the distance pushed this frame (0
// once the push is over, or for a hold with no speed).
export function forcedPush(f, dt) {
  f.seconds -= dt;
  f.age = (f.age ?? 0) + dt;
  const left = (f.push ?? Infinity) - (f.age - dt);
  return left > 0 && f.speed ? f.speed * Math.min(dt, left) : 0;
}

// Run over by a body at `at` moving along dir {x, z} (a car, an enemy
// pattern's car on its lane): thrown on ahead of it and out to the side of
// its middle the one hit is on. Returns the unit heading.
export function runOverHeading(at, dir, p) {
  const side = Math.sign((p.x - at.x) * dir.z - (p.z - at.z) * dir.x) || 1;
  return { x: (dir.x + dir.z * side) * Math.SQRT1_2, z: (dir.z - dir.x * side) * Math.SQRT1_2 };
}
