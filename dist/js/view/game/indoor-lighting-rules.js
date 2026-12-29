export function indoorLightColor(rooms, fallback) {
  for (const item of rooms) if (item.state && item.state !== "outside") return item.light ?? fallback ?? "#ffffff";
  return fallback ?? "#ffffff";
}
export function indoorLightBlend(dt) { return 1 - Math.exp(-dt * 3); }
