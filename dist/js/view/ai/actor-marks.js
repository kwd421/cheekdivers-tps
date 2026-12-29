import { rulesOf } from "../../content/games/rules-of.js";
import { packedArray } from "../../engine/lib/object-shape.js";

// Marks over an enemy that are drawn on the page or the overlay canvas: its
// name, its bar, damage numbers. (Marks standing in the world take the depth
// test there: view/core/world-marks.js.)
// A wall hides the body by depth and leaves these. Where the camera's picture
// is the sight (rules wholeView, third person) a mark shows while the camera
// sees some of the body: lines from the camera to points over the body as it is
// drawn (hitPose.drawn; without one, the body bullets meet), the usual way an engine hides a nameplate behind a
// wall. In every other game an enemy out of sight is not drawn at all
// (rules/ai/system-players.js) and nothing is covered here.
const EDGE = 0.8; // share of a volume's radius its edge points stand at

export class ActorMarks {
  // sight: the rules' rays (rules/game/sight.js: walls, rocks and doors block, trees do not).
  constructor(map, sight, render) {
    this.on = Boolean(rulesOf(map).wholeView);
    this.sight = sight; this.render = render;
    this.volume = { matrix: packedArray(16), center: packedArray(3), radii: packedArray(3), weakPoint: false, part: null };
    this.point = { x: 0, y: 0, z: 0 };
    // Asked by several marks a frame, answered once (actor → covered).
    this.frame = -1;
    this.known = new Map();
  }
  // Nothing of the actor's body is seen from the camera.
  covered(actor) {
    if (!this.on) return false;
    const { frame } = this.render.renderer.info.render;
    if (frame !== this.frame) { this.frame = frame; this.known.clear(); }
    let covered = this.known.get(actor);
    if (covered === undefined) this.known.set(actor, covered = !this.sees(actor));
    return covered;
  }
  sees(actor) {
    const body = actor.hitPose.drawn ?? actor.hitPose, volume = this.volume;
    for (let i = 0; i < body.flightCount; i++) {
      body.readFlightVolume(i, volume);
      const m = volume.matrix, [x, y, z] = volume.center, [rx, ry, rz] = volume.radii;
      const cx = m[0] * x + m[4] * y + m[8] * z + m[12],
        cy = m[1] * x + m[5] * y + m[9] * z + m[13],
        cz = m[2] * x + m[6] * y + m[10] * z + m[14];
      const eye = this.render.camera.position, dx = cx - eye.x, dz = cz - eye.z,
        side = Math.max(rx, rz) * EDGE / (Math.hypot(dx, dz) || 1), up = ry * EDGE;
      if (this.clear(cx, cy, cz) || this.clear(cx - dz * side, cy, cz + dx * side) || this.clear(cx + dz * side, cy, cz - dx * side) ||
          this.clear(cx + m[4] * up, cy + m[5] * up, cz + m[6] * up) || this.clear(cx - m[4] * up, cy - m[5] * up, cz - m[6] * up)) return true;
    }
    return false;
  }
  clear(x, y, z) {
    const p = this.point;
    p.x = x; p.y = y; p.z = z;
    return this.sight.clear(this.render.camera.position, p);
  }
}
