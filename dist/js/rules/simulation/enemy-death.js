export const FALLEN_POSE = Object.freeze({ animated: false, roll: 1.48, floorOffset: 0.43 });

// Preserve the legacy death gate, including NaN health.
export function enemyDies({ alive, health }) {
  return Boolean(alive && !(health > 0));
}
