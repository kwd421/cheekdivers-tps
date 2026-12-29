import { Vec3 } from "../../engine/lib/math/vec3.js";

function place(query, actor, x, z, radius) {
  const spot = query.findStandable(x, z, radius);
  actor.place(spot.x, spot.y, spot.z);
  actor.navigator?.stop();
}

// Development commands run in the simulation's transaction so their view
// events stay ordered with the regular step.
export function inspectWorkerSimulation(sim, actions) {
  const { player, combat } = sim.playerStates[0];
  const { ai, query } = sim;
  for (const { path, args } of actions) {
    switch (path) {
      case "player.setHealth": combat.vitals.health = args[0]; break;
      case "player.hurt": combat.damage.apply({ target: player, raw: args[0] }); break;
      case "player.teleport": place(query, player, args[0], args[1], 0.42); break;
      case "enemy.teleport": {
        const enemy = ai.enemies.find(actor => actor.id === args[0]);
        if (enemy) place(query, enemy, args[1], args[2], 0.43);
        break;
      }
      case "enemy.freeze": {
        const enemy = ai.enemies.find(actor => actor.id === args[0]);
        if (enemy) ai.freeze(enemy, args[1]);
        break;
      }
      case "explodeAt": combat.grenades.explode(new Vec3(...args)); break;
    }
  }
}
