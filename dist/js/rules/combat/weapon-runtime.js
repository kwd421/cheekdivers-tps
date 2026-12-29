import { attachedMuzzle } from "./weapon-mods.js";
import { aimRaise, sightReach } from "../../content/actors/weapon-builder-rules.js";
import { WeaponCycle } from "../simulation/weapon-cycle.js";
import { swayHold, holdPlacement, muzzlePoint } from "../simulation/weapon-pose.js";
export class WeaponRuntime {
  constructor(instance, options) {
    this.cycle = new WeaponCycle(instance, options);
    this.instance = instance;
    // The gun on the holder's torso as last held (holdHeld): where shots
    // leave from (rules/simulation/weapon-pose.js muzzlePoint).
    this.held = { position: [0, 0, 0], rotation: [0, 0, 0] };
  }
  // 0..1 through the reload under way, else 0.
  reloadPhase() { return this.reloading ? 1 - this.reloadRemaining / this.reloadDuration : 0; }
  get sightReach() { return sightReach(this.instance.kind, this.sightHeld); }
  // Pose and shot share the same reach, kick, dip and raise.
  holdAction(firing) {
    // A successful trigger can interrupt a shell in flight. Snapshot the
    // firing grip before cycle.fire() consumes a round and starts recoil.
    return { kick: this.kick, reloadPhase: firing ? 0 : this.reloadPhase(), aimShare: this.aimShare,
      aimRaise: aimRaise(this.instance.kind, this.sightHeld), reach: this.sightReach,
      shake: this.shake, shotAge: this.shotAge, pitch: this.sightPitch?.(firing), sight: this.sight };
  }
  holdHeld(home, turn) {
    return swayHold(this.held, home, turn, this.rules, this.holdAction(false));
  }
  // Firing never follows an animated hand or its wall-time hold fade.
  playerMuzzle(out, player, mount, side) {
    const home = holdPlacement({ position: [0, 0, 0], rotation: [0, 0, 0] }, mount, this.instance.kind, side);
    const vector = a => ({ x: a[0], y: a[1], z: a[2] });
    // Typed: the hold crosses the view events into three's math (courier snapFiringHold).
    const action = this.holdAction(true);
    // The body pose was sampled before the trigger. Send the same sight
    // sample as the muzzle, including a hip shot that just raised the barrel.
    const held = swayHold({ position: new Float64Array(3), rotation: new Float64Array(3),
      ads: action.aimShare ?? 0, pitch: action.pitch ?? 0, sighted: Boolean(this.sighted) },
      vector(home.position), vector(home.rotation), this.rules, action);
    const root = player.hitPose.root({});
    held.yaw = root.ry;
    this.firingHeld = held;
    return muzzlePoint(out, root, player.hitPose.pose, held, this.tip ?? attachedMuzzle(this.instance));
  }
  get cooldown() { return this.cycle.cooldown; }
  set cooldown(value) { this.cycle.cooldown = value; }
  get reloadRemaining() { return this.cycle.reloadRemaining; }
  set reloadRemaining(value) { this.cycle.reloadRemaining = value; }
  get reloadDuration() { return this.cycle.reloadDuration; }
  set reloadDuration(value) { this.cycle.reloadDuration = value; }
  get reloading() { return this.cycle.reloading; }
  // Reload shown in the HUD; a rules.quietReload weapon (the slingshot)
  // reloads unseen.
  get reloadShown() { return this.cycle.reloading && !this.rules.quietReload; }
  set reloading(value) { this.cycle.reloading = value; }
  get reloadTo() { return this.cycle.reloadTo; }
  set reloadTo(value) { this.cycle.reloadTo = value; }
  get reloadTotal() { return this.cycle.reloadTotal; }
  set reloadTotal(value) { this.cycle.reloadTotal = value; }
  get reloadAmmoKind() { return this.cycle.reloadAmmoKind; }
  set reloadAmmoKind(value) { this.cycle.reloadAmmoKind = value; }
  get shotAge() { return this.cycle.shotAge; }
  set shotAge(value) { this.cycle.shotAge = value; }
  get dryAge() { return this.cycle.dryAge; }
  set dryAge(value) { this.cycle.dryAge = value; }
  get triggerPressed() { return this.cycle.triggerPressed; }
  set triggerPressed(value) { this.cycle.triggerPressed = value; }
  get reloadScale() { return this.cycle.reloadScale; }
  set reloadScale(value) { this.cycle.reloadScale = value; }
  get kick() { return this.cycle.kick; }
  set kick(value) { this.cycle.kick = value; }
  get shake() { return this.cycle.shake; }
  set shake(value) { this.cycle.shake = value; }
  get ruleKey() { return this.cycle.ruleKey; }
  set ruleKey(value) { this.cycle.ruleKey = value; }
  get effectiveRules() { return this.cycle.effectiveRules; }
  set effectiveRules(value) { this.cycle.effectiveRules = value; }
  get handling() { return this.cycle.handling; }
  set handling(value) { this.cycle.handling = value; }
  get handlingKey() { return this.cycle.handlingKey; }
  set handlingKey(value) { this.cycle.handlingKey = value; }
  get actorMode() { return this.cycle.actorMode; }
  set actorMode(value) { this.cycle.actorMode = value; }
  get free() { return this.cycle.free; }
  set free(value) { this.cycle.free = value; }
  get onSound() { return this.cycle.onSound; }
  set onSound(value) { this.cycle.onSound = value; }
  get rules() { return this.cycle.rules; }
  get dry() { return this.cycle.dry; }
  syncHandling() { return this.cycle.syncHandling(); }
  resetHandling(ads = 0) { return this.cycle.resetHandling(ads); }
  updateHandling(dt, aiming) { return this.cycle.updateHandling(dt, aiming); }
  shotHandling(rules) { return this.cycle.shotHandling(rules); }
  reloadTarget() { return this.cycle.reloadTarget(); }
  reload() { return this.cycle.reload(); }
  reloadProgress() { return this.cycle.reloadProgress(); }
  // The reload cast bar as data (sent as is from the simulation worker).
  get reloadCast() { return this.cycle.reloadProgress(); }
  cancelReload() { return this.cycle.cancelReload(); }
}
