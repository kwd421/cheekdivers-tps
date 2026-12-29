// REEDLINE engine: effects close to the camera. A puff of smoke or a blast
// sized for a camera tens of metres away covers the whole picture when the
// camera stands beside it (a third-person view). What counts is how big it is
// seen: its distance over its size. From FULL times its size on, an effect is
// drawn as it is; nearer it gives way, and at GONE times it is not drawn. A
// quad FULL times its size away fills about 4/10 of the picture's height.
// No game setting: a far camera never comes that near.
const GONE = 1.4, FULL = 2.6;

// Transparent quads (particles.js): the share of their opacity left.
export const NEAR_FADE = `
float nearFade(float depth, float size) {
  return smoothstep(${GONE.toFixed(2)}, ${FULL.toFixed(2)}, depth / max(size, 1e-4));
}`;

// Solid things cannot thin out: they are drawn smaller. The share of its size
// a solid `size` m across keeps `distance` m from the camera: seen no bigger
// than from FULL times its size, and shrinking to nothing from VEIL of that on.
const VEIL = 0.35;
export function nearSize(distance, size) {
  const share = distance / (size * FULL);
  if (share >= 1) return 1;
  const t = Math.min(1, share / VEIL);
  return share * t * t * (3 - 2 * t);
}
