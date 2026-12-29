export function mapRotationStep(type, dt) {
  return type === "beacon" ? dt * 0.22 : type === "wheel" ? dt * 0.13 : 0;
}
export function rainFall(y, dt) { return y - dt * 10; }
export function rainWrap(y) { return y < 0.4; }
