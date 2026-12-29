import { combatEvent } from "../simulation/combat-events.js";
import { restoreKit } from "../simulation/kit-session.js";
import { rulesOf } from "../../content/games/rules-of.js";

// The shared queue is on SupportDeliveries. Only the rider owns the fall,
// boarding and pose, even when the caller is a different player.
export const reinforcementMethods = {
  finishFall() {
    this.reinforcing = null;
    const rules = rulesOf(this.ai.map);
    if (!this.checkpointReturn) this.session.die(this.player.position, rules.lootEnabled !== false && rules.fallenBags !== false);
    combatEvent(this, "death.effects");
  },
  // No target until the actor has pulled free (or the doors have opened).
  // The view animates independently of this protected landing point.
  boardPod(at, rule, yaw = 0) {
    if (!this.reinforcing) return;
    const { player } = this;
    this.reinforcing.boarded = true;
    player.snapshotVisible = false;
    player.motion.transform.rotation.z = 0;
    player.face(yaw);
    combatEvent(this, "player.sync", player.motion.transform);
    const x = at.x + Math.sin(yaw) * rule.threshold, z = at.z + Math.cos(yaw) * rule.threshold;
    // The first walking sample starts at the rim, not at the hole's centre height.
    player.place(x, rule.dive ? this.ai.world.floorHeightAt(x, z) : at.y, z);
  },
  // Control returns after a short protected step.
  reinforced(at, rule, yaw = 0) {
    if (!this.dead || !this.reinforcing) return;
    const { player, reinforcing } = this;
    this.reinforcing = null;
    player.snapshotVisible = undefined;
    this.dead = player.dead = false;
    this.deathAge = undefined;
    this.irisClosingAge = undefined;
    this.vitals.health = this.vitals.maxHealth * rule.health;
    this.vitals.guardSeconds = rule.holdSeconds + rule.guardSeconds;
    this.vitals.cureBleed();
    this.session.health = this.vitals.health;
    this.session.bleeding = this.vitals.bleeding;
    if (!reinforcing.entry && this.session.raid?.kit) {
      restoreKit(this.session);
      this.equipSlot("primary");
    }
    player.motion.transform.rotation.z = 0;
    player.yaw = player.motion.transform.rotation.y;
    combatEvent(this, "player.sync", player.motion.transform);
    player.stamina = 100;
    this.input.active = true;
    player.forced = { seconds: rule.holdSeconds, push: rule.walkSeconds, dir: { x: Math.sin(yaw), z: Math.cos(yaw) }, speed: rule.walk / rule.walkSeconds };
    if (rule.dive) {
      // One step from feet together back to feet together, on the usual gait clock.
      player.phase = 0;
      player.forced.stride = rule.walk / 4;
    }
    combatEvent(this, "death.clear");
  },
};
