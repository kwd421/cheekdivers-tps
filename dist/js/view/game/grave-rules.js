const RISE_SECONDS = 0.45, X_SECONDS = 0.5, FADE_DELAY = 0.25, FADE_SECONDS = 0.5;
const APPEAR = { grave: "rise", pouch: "rise", surrender: "stand" };
export function graveRequest(x, z, fresh, kind, floorHeight, request = {}) {
  request.x = x;
  request.y = floorHeight(x, z);
  request.z = z;
  request.fresh = fresh;
  request.kind = kind;
  request.appear = APPEAR[kind];
  return request;
}
export function graveYaw(yaw, roll) { return yaw + (roll - 0.5) * 0.5; }
export function graveFadeWaiting(age) { return age < FADE_DELAY; }
export function graveOpacity(age) { return Math.max(0, 1 - (age - FADE_DELAY) / FADE_SECONDS); }
export function graveRise(age) { return Math.min(1, age / RISE_SECONDS); }
export function graveMarkTime(age) { return age / X_SECONDS; }
