import { HEAD } from "../combat/standing-body.js";

// Gameplay anatomy is explicit, never inferred from triangles or appearance.
// Keep these anchors and dimensions stable when swapping an enemy visual.
export function createCourierHitVolumes({ torso, head }) {
  const volume = (node, center, radii, marks) => ({ node, center, radii, ...marks });
  return [
    volume(torso, [0,.32,0], [.445,.61,.35]),
    volume(torso, [0,.21,.245], [.32,.39,.14]),
    volume(torso, [0,-.1,-.29], [.25,.16,.21]),
    volume(head, [0,0,0], [.383,.395,.355], HEAD),
  ];
}
