import { gameView } from "../simulation/view-events.js";
// Traversal runtime controls: numeric floor navigation, wheel priority/zoom
// and the whistle. Projection and HUD buttons stay with the host.
import { Vec3 } from "../../engine/lib/math/vec3.js";

export const traversalControlMethods = {
  whistle() {
    this.ai.whistle(this.player);
  },
  chooseDestination(ray) {
    const { player, query } = this;
    const origin = new Vec3().copy(ray.origin), direction = new Vec3().copy(ray.direction), p = new Vec3();
    let previous = null;
    // Intersect the walking floors, not the visible roof or the top of a tree.
    for (let t = 0; t < 300; t += 0.4) {
      p.copy(direction).multiplyScalar(t).add(origin);
      const floor = query.floorAt(p.x, p.z);
      const delta = p.y - floor.y;
      if (previous && previous.delta > 0 && delta <= 0) {
        let low = t - 0.4,
          high = t;
        for (let i = 0; i < 8; i++) {
          const mid = (low + high) / 2;
          p.copy(direction).multiplyScalar(mid).add(origin);
          if (p.y > query.floorAt(p.x, p.z).y) low = mid;
          else high = mid;
        }
        p.copy(direction).multiplyScalar(high).add(origin);
        const goal = player.navigation.destination(p.x, p.z);
        if (goal) player.moveTo(goal);
        return;
      }
      previous = { delta };
    }
  },
  // The wheel sets a zoom goal (each notch a constant ratio); the view eases
  // to it exponentially (easeZoom).
  // With several interactions stacked the wheel picks among them instead.
  zoom(delta) {
    // An open map takes the wheel (its zoom), then an open ammo-type menu,
    // then a stacked interaction.
    if (this.mission?.mapOpen) return gameView(this, "game.zoom", delta);
    if (this.interactionStack?.length > 1) {
      const n = this.interactionStack.length;
      this.interactionPick = ((this.interactionPick || 0) + (delta > 0 ? 1 : -1) + n) % n;
      return;
    }
    gameView(this, "game.zoom", delta);
  },
  // The camera framing an enemy in play declares (profile.framing, e.g. a
  // map doc's spawn profile; view/game/camera-framing.js), or null.
  framing() {
    return this.ai?.enemies.find((e) => e.profile.framing && e.alive && !e.profile.inert)?.profile.framing ?? null;
  },
  easeZoom(dt) {
    this.framed = this.framing();
    gameView(this, "game.easeZoom", dt, this.framed);
  },
};
