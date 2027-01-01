import { combatEvent } from "../simulation/combat-events.js";
import { dropKit } from "../simulation/kit-session.js";

// CombatSystem methods. The player falls (a fall animation on a
// skin that has it, else laid on its side), an iris closes onto them
// (DEATH_IRIS.focus px in DEATH_IRIS.in s), then shuts (DEATH_IRIS.out s)
// once the fall has played (or DEATH_HOLD s without a clip); shut, it
// goes back to base (onDeath).

const DEATH_HOLD = 1, LIE_FALL = 0.1;
export const playerDeathMethods = {
  fallPlayer() {
    const { player } = this;
    if (Object.hasOwn(this.frameInput.clips, "fall")) return false;
    player.setPose("idle");
    player.motion.transform.rotation.z = 1.48;
    player.yaw = player.motion.transform.rotation.y;
    combatEvent(this, "player.sync", player.motion.transform);
    return true;
  },
  // Knocked down, not out: the same fall, share (0..1) of it played, held
  // at its end; standPlayer() back up.
  liePlayer(share) {
    const { player } = this, k = Math.min(1, Math.max(0, share));
    this.lying = true;
    if (Object.hasOwn(this.frameInput.clips, "fall")) player.setPose("idle", 0, { action: "fall", clipTime: k * this.frameInput.clips.fall });
    else {
      player.setPose("idle");
      player.motion.transform.rotation.z = 1.48 * k;
      player.yaw = player.motion.transform.rotation.y;
      combatEvent(this, "player.sync", player.motion.transform);
    }
  },
  standPlayer() {
    if (!this.lying) return;
    this.lying = false;
    this.player.motion.transform.rotation.z = 0;
    this.player.yaw = this.player.motion.transform.rotation.y;
    combatEvent(this, "player.sync", this.player.motion.transform);
  },
  poseDeath(deathAge) {
    const { player } = this;
    const clip = Object.hasOwn(this.frameInput.clips, "fall"),
      length = clip ? this.frameInput.clips.fall : DEATH_HOLD;
    if (clip) {
      // Guests play the same clip from the existing snapshot pose and phase.
      const clipTime = Math.min(length, deathAge);
      player.setPose("death", clipTime, { action: "fall", clipTime });
    }
    return length;
  },

  posePlayer() {
    const combat = this;
    const mount = this.player.vehicle;
    if (mount?.spec.walker) {
      const age = this.emoteAt != null ? this.elapsed - this.emoteAt : Infinity;
      if (mount.transfer || mount.pendingShot || mount.hold || age >= this.emote?.seconds)
        this.emoteAt = null;
      mount.gesture = this.emoteAt == null || age < 0 ? "" : this.emote.clip ?? "";
      mount.gestureTime = mount.gesture ? age : 0;
    } else if (this.emoteAt != null) {
      const p = this.player, age = this.elapsed - this.emoteAt;
      if (age < this.emote.seconds && !p.moving && !p.crouched && !p.rolling && !p.vehicle && !p.forced &&
          !p.inventoryOpen && !p.aiming && !p.downed && !this.facesAim && !this.drawRemaining &&
          !this.vitals.treatment && !this.grenades.held && !this.grenades.poseClip() &&
          !this.active?.runtime?.reloading && !this.offhand?.runtime?.reloading && !this.action)
        return p.setPose(this.emote.id, age);
      this.emoteAt = null;
    }
    // Knocked down (player.forced.down): her fall pose, then up again.
    const forced = combat.player.forced;
    if (forced?.down) return this.liePlayer(forced.age / (forced.push + LIE_FALL));
    this.standPlayer();
    // Riding in view (spec.rider): its seated pose, still.
    const rider = combat.player.vehicle?.spec.rider;
    if (rider) combat.player.setPose(rider.pose, 0, { gunPose: combat.gunPose() });
    else if (combat.player.rolling) combat.player.dodge.pose(combat.gunPose());
    else combat.player.setPose(
      combat.player.crouched
          ? "crouch"
          : combat.player.moving
            ? "walk"
            : "ready",
      combat.player.phase,
      {
        walking: combat.player.moving,
        stride: combat.player.stride,
        direction: combat.player.poseDirection,
        gunPose: combat.gunPose(),
        ...this.actionPose(),
      },
    );
  },

  // Runs in the frozen-world loop (traversal.js) after fall().
  updateDeath(dt) {
    if (this.deathAge === undefined) return;
    this.deathAge += dt;
    if (this.reinforcing) {
      // The first deployment has no preceding fall or recall.
      combatEvent(this, "tracer.update", dt);
      if (this.reinforcing.boarded || this.reinforcing.entry) this.player.setPose("idle");
      else this.poseDeath(this.deathAge);
      return;
    }
    // The hit that killed plays out (its sweets) while the world is held.
    combatEvent(this, "tracer.update", dt);
    const length = this.poseDeath(this.deathAge);
    const delay = this.supportCalls?.deliveries?.reinforceDelay ?? 0;
    const close = this.deathAge >= Math.max(length, delay - .45);
    if (close && this.irisClosingAge === undefined) this.irisClosingAge = 0;
    if (this.irisClosingAge !== undefined) this.irisClosingAge += dt;
    combatEvent(this, "death.update", dt, close);
    if (this.irisClosingAge >= 0.45 && !this.returned) {
      this.returned = true;
      if (this.checkpointReturn) {
        const back = this.checkpointReturn;
        this.checkpointReturn = null;
        this.dead = this.player.dead = false;
        this.returned = false;
        this.deathAge = undefined;
        this.vitals.health = back.health;
        this.vitals.cureBleed();
        this.session.health = back.health;
        this.player.motion.transform.rotation.z = 0;
        this.player.yaw = this.player.motion.transform.rotation.y;
        combatEvent(this, "player.sync", this.player.motion.transform);
        this.player.place(back.x, this.ai.world.floorAt(back.x, back.z).y, back.z);
        this.player.stamina = 100;
        this.input.active = true;
        combatEvent(this, "death.clear");
      } else this.onDeath();
    }
  },
  fall() {
    this.emoteAt = null;
    this.vitals.treatment = this.treatHolster = null;
    this.player.healing = false;
    if (!this.dead) combatEvent(this, "hud.update");
    if (!(this.ai.players?.length > 1)) {
      this.shotResolution.flight.clear();
      this.enemyFire.hideWarnings();
    }
    this.aim.reset();
    this.dead = true;
    this.player.dead = true;
    this.player.dodge.cancel();
    this.player.cancelPath();
    this.input.active = false;
    this.input.blur();
    this.active?.runtime.cancelReload();
    if (this.fallPlayer()) {
      this.player.place(this.player.position.x,
        this.ai.world.floorAt(this.player.position.x, this.player.position.z).y + 0.43,
        this.player.position.z);
    }
    const deliveries = this.supportCalls?.deliveries;
    if (deliveries?.reinforceKind) {
      this.session.health = this.vitals.health;
      if (this.session.raid?.kit) {
        this.grenades.cancel();
        this.grenadeReturn = null;
        dropKit(this.session, this.ai.world, this.player.position);
      }
      this.reinforcing = { cast: false };
      deliveries.waiting.push(this);
    } else this.finishFall();
    this.irisClosingAge = undefined;
    this.deathAge = 0;
    this.updateDeath(0);
  },
};
