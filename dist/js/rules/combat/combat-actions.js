import { playerSound } from "../simulation/audio-events.js";
import { combatEvent, combatId } from "../simulation/combat-events.js";
import { ANIMATION } from "../simulation/animation-signals.js";
// CombatSystem methods: body actions and melee - one-off action clips and the
// ongoing ones (reload, heal, throw), the gun pose layer, and the punch.
import { MELEE_SLOT } from "../../content/inventory/items.js";
import { FALL_PUSH } from "../../content/combat/fall-push.js";
import { startMelee, selectMeleeTarget, rawDamage, meleeStrike, MELEE_RULES } from "../simulation/melee.js";

// A shot kicks the shoulders back this long (s).
const SHOT_KICK = 0.25;
// The body layer of a held gun (butter-appearance motion.gunPose): lean into
// the sights (ads 0..1), a shoulder kick (1 at the shot, easing out over
// SHOT_KICK s) and seconds since the shot. The hold preview plays it too.
export function shotPose(shotAge = Infinity, ads = 0, out = {}) {
  out.ads = ads;
  out.kick = Math.max(0, 1 - shotAge / SHOT_KICK) ** 2;
  out.shot = shotAge;
  return out;
}

export const combatActionMethods = {
  // Body clips for actions (Butter's retargeted KayKit/UAL clips): a one-off
  // played over `seconds` (upper body over the walking legs unless full),
  // and the ongoing ones read from state each frame. Priority: the grenade
  // throw, reloading, a one-off, healing.
  // from / until: the share of the clip played from and to (cuts a clip's
  // wind-up or wind-down). hold: stays on its last frame until replaced.
  // snap: front-loaded timing (cubic ease-out).
  // A treatment (medkit, bandage) puts what is in hand away; it comes back
  // when the treatment ends, however it ends.
  holsterForTreatment() {
    if (this.vitals.treatment && !this.vitals.eating && !this.treatHolster) {
      this.treatHolster = { slot: this.fists ? MELEE_SLOT : this.active ? this.selectedSlot : null };
      if (this.active || this.fists) this.holster();
    } else if (!this.vitals.treatment && this.treatHolster) {
      const { slot } = this.treatHolster;
      this.treatHolster = null;
      if (slot && !this.active && !this.fists && !this.box.worn && !this.dead) this.equipSlot(slot);
    }
  },
  // X (traversal.js): stop a treatment or reload under way.
  cancelActiveReload() { this.active?.runtime?.cancelReload(); },
  cancelTreatment() { this.vitals.cancelTreatment(); },
  cancelCast() {
    this.vitals.cancelTreatment();
    this.active?.runtime?.cancelReload();
    this.offhand?.runtime?.cancelReload();
    this.offhandReload = false;
  },
  playAction(name, seconds, { full = false, hold = false, from = 0, until = 1, snap = false } = {}) {
    if (!Object.hasOwn(this.frameInput.clips, name)) return;
    this.action = { name, seconds, start: this.elapsed, full, hold, from, until, snap };
  },
  // Body layer for the held gun: lean into the sights with the aim (ADS
  // 0..1), a shoulder kick (1 at the shot, easing out over SHOT_KICK s),
  // seconds since the shot (the pistol kick clip).
  gunPose() {
    const weapon = this.active;
    if (!weapon?.runtime) return null;
    const pose = shotPose(weapon.runtime.shotAge ?? Infinity, this.aim.ads);
    if (this.offhand?.runtime) pose.offShot = this.offhand.runtime.shotAge;
    pose.pitch = weapon.runtime.sightPitch?.() ?? 0;
    pose.brace = weapon.runtime.held?.brace ?? 0;
    pose.sighted = Boolean(weapon.runtime.sighted);
    return pose;
  },
  meleeStrike() { return meleeStrike(this.active?.instance.kind ?? this.session.equipment[MELEE_SLOT]?.kind); },
  get strikeBlocked() {
    const { player } = this;
    return this.vitals.dead || player.forced || player.vehicle || player.rolling ||
      player.downed || this.grenades.held || this.box.worn || this.vitals.treatment ||
      (this.melee.strike && this.melee.strike !== this.meleeStrike());
  },
  cancelStrike() {
    this.melee.land = 0;
    if (this.action && this.action.name === this.melee.strike?.action) this.action = null;
    this.melee.strike = null;
  },
  swing() {
    if (this.strikeBlocked || this.active && this.drawRemaining > 0) return;
    const strike = this.meleeStrike();
    if (!startMelee(this.melee, strike)) return;
    if (strike.swing) playerSound(this, "cue", strike.swing, { at:this.player.position });
    else playerSound(this, "swish", 0.9);
    // The strike reaches its contact frame at land, then recovers until the next swing.
    if (strike.firearm) {
      this.cancelCast();
      this.action = null;
      this.fireBuffer.clear();
      this.altFireBuffer.clear();
    } else this.playAction(strike.action, strike.cooldown, { from: strike.clipFrom, until: strike.clipUntil });
    this.player.signalAnimation(ANIMATION.melee, { lead: strike.land, kind: strike.id });
    this.aim.twist();
  },
  landStrike() {
    // A punch with the crosshair on a weak point is a weak point hit.
    this.aim.refreshWeakTargets();
    const p = this.player.position, strike = this.melee.strike;
    const selected = selectMeleeTarget(p, this.player.yaw, this.ai.enemies,
      (from, to) => this.ai.sight.trace(from, to, { vision: false }), strike.reach);
    // Send contact on the attacker (as for the windup). All observers
    // see the same resistance, only the attacker gets the damage marker.
    const r = selected ? null : this.cover.meleeTarget(p, this.player.yaw, strike.reach);
    this.melee.contact = !!(selected || r);
    this.events?.emit("melee.strike", this.player.eventActor ?? "player",
      { a: strike.cue, b: selected?.enemy.id, contact: this.melee.contact });
    // No enemy in reach: a breakable in front takes the blow (a weak point
    // that only a melee strike breaks: cover.js).
    if (!selected) {
      if (r) combatEvent(this, "damage.cover", { point: { x: r.x, y: p.y + 1, z: r.z }, fell: this.cover.damage(r, strike.damage, "melee"), cover: combatId(this, r) });
      return;
    }
    const { enemy, normal } = selected;
    enemy.pause = MELEE_RULES.pause;
    const weakPoint = this.aim.weakTargets.has(enemy.id), head = this.aim.weakTargets.get(enemy.id) === "head";
    this.damage.deal({ target: enemy, raw: rawDamage(weakPoint, strike), weakPoint, head, penetration: strike.penetration, source: this.player,
      sourceId: this.player.eventActor ?? "player", from: p, normal, strike: strike.id,
      stagger: strike.firearm ? this.damage.staggerRule?.gunBash : undefined, push: FALL_PUSH.melee }, { sound: strike.sound });
  },
};
