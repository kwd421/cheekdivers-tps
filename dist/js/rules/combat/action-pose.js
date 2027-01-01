import { weaponTraits } from "../../content/weapons.js";
import { strikePhase } from "../simulation/melee.js";
export const actionPoseMethods = {
  actionPose() {
    const clips = this.frameInput.clips, clip = (name, t, extra = {}) =>
      ({ action: name, clipTime: t * clips[name], clipUpper: true, ...extra });
    const throwPose = this.grenades.poseClip();
    if (throwPose) return throwPose;
    const { strike, cooldown } = this.melee;
    if (strike?.firearm) return { strikePhase: strikePhase(strike, strike.cooldown - cooldown, this.melee.contact) };
    // The reload under way; the akimbo left pistol's plays mirrored.
    const left = !this.active?.runtime?.reloading && this.offhand?.runtime?.reloading,
      weapon = left ? this.offhand : this.active, runtime = weapon?.runtime;
    if (runtime?.reloading) {
      const name = left ? "reloadOffhand" : weaponTraits(weapon.instance.kind).hands === 1
        ? "reloadOneHand" : "reloadTwoHands";
      const done = 1 - Math.max(0, runtime.reloadRemaining) / Math.max(0.001, runtime.reloadDuration);
      if (Object.hasOwn(clips, name)) return clip(name, done, { holdInHand: true, hand: left ? "L" : "R" });
    }
    // Rising from a pickup gives way to the run as soon as the player moves.
    if (this.action?.full && !this.action.hold && this.player.moving) this.action = null;
    const a = this.action;
    if (a) {
      const t = (this.elapsed - a.start) / a.seconds;
      const u = Math.min(1, t), eased = a.snap ? 1 - (1 - u) ** 3 : u;
      if (t < 1 || a.hold) return clip(a.name, a.from + eased * (a.until - a.from), { clipUpper: !a.full, holdInHand: true });
      this.action = null;
    }
    const cast = this.vitals.treatment;
    if (cast && Object.hasOwn(clips, "useItem")) {
      const length = clips.useItem;
      return { action: "useItem", clipTime: this.vitals.eating ? (1 - cast.remaining / cast.duration) * length : this.elapsed % length, clipUpper: true, holdInHand: true };
    }
    return null;
  },
};
