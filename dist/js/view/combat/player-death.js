import { actorFrame } from "../game/actor-snapshot.js";
export const playerDeathViewMethods = {
  restore(combat) {
    combat.player.view.sync();
  },
  clearIris(combat) {
    combat.iris?.dispose();
    combat.iris = null;
    combat.feedback.clearHits();
  },
  effects(combat) {
    // Sweets pop out of her and drop round her (tracer-effects.js).
    const at = actorFrame(combat.player).position;
    combat.tracers.pop({ x: at.x, y: at.y + 0.6, z: at.z }, combat.ai.world.floorAt(at.x, at.z).y);
    combat.ai.audioView.line?.("death");
    this.start();
  },
};
