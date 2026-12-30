// One complete step on each foot spans eight authored strides. Use the
// distance actually covered, including slides along walls. A uniformly
// scaled rig covers proportionally more world space with the same pose.
export function stridePhase(moved, stride, scale = 1) {
  return moved * Math.PI / (4 * stride * scale);
}

// Authoritative feet and hit/sight transform for any character.
export class CharacterMotion {
  constructor(x, y, z) {
    this.position = { x, y, z };
    // Hit/sight transform: includes the fallen or seated body offset.
    this.transform = { position: { x, y, z }, rotation: { x: 0, y: 0, z: 0 } };
  }
  place(x, y, z) {
    this.position.x = x;
    this.position.y = y;
    this.position.z = z;
    this.transform.position.x = x;
    this.transform.position.y = y;
    this.transform.position.z = z;
  }
  walk(dirX, dirZ, distance, space, radius, height) {
    const previousX = this.position.x, previousZ = this.position.z;
    const next = space.resolveMove(
      this.position, dirX * distance, dirZ * distance, radius, height,
    );
    this.place(next.x, next.y, next.z);
    return Math.hypot(this.position.x - previousX, this.position.z - previousZ);
  }
}
