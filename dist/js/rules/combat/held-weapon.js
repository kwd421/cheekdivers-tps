import { holdPlacement, sightPitch } from "../simulation/weapon-pose.js";
import { canUsePersonalGun } from "../game/vehicle-drive.js";
import { attachedMuzzle } from "./weapon-mods.js";
import { WeaponRuntime } from "./weapon-runtime.js";
import { WEAPONS } from "../../content/weapons.js";
import { Vec3 } from "../../engine/lib/math/vec3.js";
import { combatEvent, combatId } from "../simulation/combat-events.js";
import { playerSound } from "../simulation/audio-events.js";

// Weapon clocks and shot origins stay in rules. The consumer mirrors these
// numbers; home hold and posed flag come from the actor body content.
export class HeldWeapon extends WeaponRuntime {
  constructor(combat, owner, instance, options) {
    super(instance, { ...options, weaponRules: options.weaponRules ?? rulesOf(combat.ai?.map).weaponRules,
      onCancelReload: () => combatEvent(combat, "weapon.cancelReload", this.id) });
    this.combat = combat; this.owner = owner;
    this.id = combatId(combat, this);
    this.onShot = options.onShot;
    this.home = new Vec3(); this.homeRotation = new Vec3();
    this.magHome = new Vec3(); this.muzzleScratch = new Vec3();
    this.posed = Boolean(owner?.enemy?.bodyProfile.handPosed);
    // A change of fitted parts creates a fresh hold (weapon-equipment).
    this.tip = owner?.enemy ? null : attachedMuzzle(instance);
    this.captureHome();
  }
  captureHome() {
    const actor = this.owner?.enemy || this.combat.player;
    if (!actor) return;
    const side = !this.owner?.enemy && this.combat.offhand
      ? (this.combat.offhand === this.owner ? "offhand" : "main") : null;
    const home = holdPlacement({ position: [0, 0, 0], rotation: [0, 0, 0] }, actor.bodyProfile?.weaponMount, this.instance.kind, side);
    this.home.fromArray(home.position); this.homeRotation.fromArray(home.rotation);
    this.holdHeld(this.home, this.homeRotation);
  }
  get sightHeld() { return !this.owner?.enemy && this.combat.frameInput?.thirdPerson; }
  // Even without an aperture, the TPS hold follows the aim and shot yaw.
  get sighted() {
    const p = this.combat.player;
    return this.sightHeld && !this.combat.offhand && !p?.rolling && canUsePersonalGun(p);
  }
  get sight() { return this.sighted ? WEAPONS[this.instance.kind]?.visual.sight : null; }
  sightPitch(firing = false) {
    return this.owner?.enemy ? 0 : sightPitch(this.combat, this.shotAge, firing, this.tip, this.sightReach, this.sight);
  }
  fire() {
    const input = this.firingPose?.();
    const point = input && this.playerMuzzle([], input.player, input.mount, input.side);
    if (!this.cycle.fire()) return false;
    combatEvent(this.combat, "weapon.fire", this.id, point ? this.firingHeld : null);
    this.onShot(null, this.rules, point ? this.muzzleScratch.fromArray(point) : null);
    return true;
  }
  update(dt, sampled = null) {
    if (!this.cycle.tick(dt)) return;
    if (sampled !== this) this.publishHold();
  }
  // A player samples the hold with the body, before stepping the weapon
  // clock. Newly equipped guns and autonomous shooters publish on update.
  publishHold(ads = this.aimShare) {
    this.aimShare = ads;
    if (!this.posed) this.holdHeld(this.home, this.homeRotation);
    const e = this.combat.events?.take("weapon.update", this.combat.eventActor ?? "combat");
    if (!e) return;
    e.a = this.id; e.phase = this.reloadPhase(); e.reloading = this.reloading;
    e.perShell = Boolean(this.rules.perShell); e.posed = this.posed; e.age = this.shotAge;
    // Typed: three's math reads them in the view (view-events.js copyViewValues).
    const p = e.position ||= new Float64Array(3), r = e.rotation ||= new Float64Array(3);
    for (let i = 0; i < 3; i++) { p[i] = this.held.position[i]; r[i] = this.held.rotation[i]; }
  }
}
export function playerWeaponRuntime(combat, weapon) {
  const runtime = new HeldWeapon(combat, weapon, weapon.instance, {
    onShot: (model, rules, muzzle) => combat.shoot(model, rules, muzzle),
    free: () => combat.freeFire,
    onSound: (event, key) => playerSound(combat.player, "weapon", event, key,
      event === "shot" ? modStats(weapon.instance).noise : 1),
  });
  runtime.firingPose = () => ({ player: combat.player, mount: combat.player.bodyProfile?.weaponMount,
    side: combat.offhand ? (weapon === combat.offhand ? "offhand" : "main") : null });
  combatEvent(combat, "weapon.bindRuntime", runtime.id, combatId(combat, weapon));
  return runtime;
}
import { modStats } from "./weapon-mods.js";
import { rulesOf } from "../../content/games/rules-of.js";
