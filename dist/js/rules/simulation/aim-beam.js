import { Vec3 } from '../../engine/lib/math/vec3.js';
import { viewportUnproject, rayDepth } from '../../engine/lib/geometry/viewport.js';

// Offsets sample the spread footprint of a world-space aim beam.
export function aimBeamRay(beam, x = 0, y = 0, out = { origin: new Vec3(), direction: new Vec3() }) {
  const origin = out.origin.copy(beam.origin);
  const direction = out.direction.copy(beam.direction);
  const point = beam.perspective ? direction : origin;
  point.addScaledVector(beam.dx, x).addScaledVector(beam.dy, y);
  if (beam.perspective) direction.normalize();
  return out;
}

export function updateAimBeam(combat) {
  const frame = combat.frameInput, screen = combat.aim?.screen;
  if (!screen) return;
  const beam = combat.aimBeam ||= { origin: new Vec3(), direction: new Vec3(), dx: new Vec3(), dy: new Vec3() };
  if (combat.input) combat.input.aimBeam = beam;
  // The cursor's ray and how it moves a pixel right and down, through the
  // engine's one screen definition (engine/lib/geometry/viewport.js).
  const depth = rayDepth(frame), x = screen.x, y = screen.y;
  beam.perspective = frame.perspective;
  const point = beam.perspective ? beam.direction : beam.origin;
  viewportUnproject(frame, x, y, depth, point);
  viewportUnproject(frame, x + 1, y, depth, beam.dx).sub(point);
  viewportUnproject(frame, x, y + 1, depth, beam.dy).sub(point);
  const matrix = frame.world.elements;
  if (beam.perspective) {
    beam.origin.fromArray(matrix, 12);
    beam.direction.sub(beam.origin);
  } else beam.direction.set(-matrix[8], -matrix[9], -matrix[10]).normalize();
}
