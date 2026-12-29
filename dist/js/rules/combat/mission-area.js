import { shapeOverlaps } from "../../engine/areas.js";
import { Vec3 } from "../../engine/lib/math/vec3.js";

// The mission area (map data missionArea: { x, z, radius, seconds, blast },
// metres and seconds): a player outside its circle has `seconds` to come back
// in, which clears the count; at 0 one shell (blast: grenades.js explode)
// lands on them. Off a map without one nothing counts.
// A Lifecycle object, one per player. combat.outsideRemaining: the seconds
// left, null inside (combat-hud.js shows them).
const STRIKE_HEIGHT = 1; // m over the feet: the middle of the body, clear of the ground's edges
export class MissionArea {
  constructor(combat, area) {
    this.combat = combat;
    this.area = area;
    this.circle = { shape: "round", x: area.x, z: area.z, radius: area.radius, inclusive: true };
    this.strikeAt = new Vec3();
  }
  update(dt) {
    const { combat } = this, { player } = combat;
    if (player.dead || player.extracted || shapeOverlaps(this.circle, player)) {
      combat.outsideRemaining = null;
      return;
    }
    combat.outsideRemaining = Math.max(0, (combat.outsideRemaining ?? this.area.seconds) - dt);
    // A roll's safe moment puts the shell off until it has passed.
    if (combat.outsideRemaining > 1e-9 || combat.vitals.invulnerable) return;
    combat.outsideRemaining = null;
    this.strikeAt.copy(player.position).y += STRIKE_HEIGHT;
    combat.grenades.explode(this.strikeAt, this.area.blast);
  }
}
