import { trim } from "../../engine/lib/object-shape.js";
import { random as simulationRandom } from "./context.js";
import { WEAPON_RULES, DRY_SHAKE, COOLDOWN_CARRY, effectiveWeaponRules } from "./weapon-rules.js";
import { partsSignature } from "../combat/weapon-mods.js";
import { AngularSpreadState } from "../combat/weapon-handling.js";
import { weaponAmmo, normalizeAmmo } from "../combat/ammunition.js";

// Mechanical weapon state; presentation restoration is synchronous via the hook.
export class WeaponCycle {
  constructor(instance, {
    actorMode = "player", free = () => false, infiniteAmmo = false, weaponRules, shotInterval, onSound = () => {},
    onCancelReload = () => {}, random = () => simulationRandom(),
  } = {}) {
    this.free = free;
    this.infiniteAmmo = infiniteAmmo;
    this.weaponRules = weaponRules;
    this.shotInterval = shotInterval;
    if (actorMode !== "player" && actorMode !== "npc")
      throw new Error("Invalid weapon actor mode: " + actorMode);
    // Who holds the gun: the player or an NPC.
    // This belongs to the live owner, not the item or saved mechanical clocks.
    this.actorMode = actorMode;
    this.instance = instance;
    normalizeAmmo(instance);
    this.reloadAmmoKind = null;
    this.handling = new AngularSpreadState();
    this.onSound = onSound;
    this.cooldown = 0;
    this.reloadRemaining = 0;
    this.reloadDuration = 0;
    this.reloading = false;
    this.shotAge = 10;
    this.dryAge = 10;
    this.triggerPressed = false;
    // Reload time multiplier set by the holder (akimbo: AKIMBO_RELOAD).
    this.reloadScale = 1;
    this.kick = 0;
    this.shake = null;
    this.onCancelReload = onCancelReload;
    this.random = random;
    this.ruleParts = [];
    this.partSignature = "";
  }
  get rules() {
    const instance = this.instance, kind = instance.kind, ammo = weaponAmmo(instance);
    const revision = WEAPON_RULES[kind].statsRevision || 0;
    const parts = instance.parts, count = parts?.length ?? 0, previous = this.ruleParts;
    let partsChanged = previous.length !== count * 2;
    for (let i = 0; i < count && !partsChanged; i++)
      partsChanged = previous[i * 2] !== parts[i].id || previous[i * 2 + 1] !== parts[i].kind;
    if (partsChanged) {
      trim(previous, count * 2);
      for (let i = 0; i < count; i++) {
        previous[i * 2] = parts[i].id;
        previous[i * 2 + 1] = parts[i].kind;
      }
      this.partSignature = partsSignature(instance);
    }
    if (partsChanged || this.ruleKind !== kind || this.ruleAmmo !== ammo ||
        this.ruleRevision !== revision || this.ruleKey !== this.cachedRuleKey || !this.effectiveRules) {
      const key = kind + ":" + revision + ":" + ammo + ":" + this.partSignature;
      if (this.ruleKey !== key || !this.effectiveRules)
        this.effectiveRules = effectiveWeaponRules(instance, this.weaponRules, this.shotInterval);
      this.ruleKey = this.cachedRuleKey = key;
      this.ruleKind = kind;
      this.ruleAmmo = ammo;
      this.ruleRevision = revision;
    }
    return this.effectiveRules;
  }
  syncHandling() {
    const rules = this.rules;
    if (rules.handling && this.handlingKey !== this.ruleKey) {
      this.handlingKey = this.ruleKey;
      this.handling.reset(rules, this.handling.ads);
    }
    return rules;
  }
  resetHandling(ads = 0) {
    const rules = this.rules;
    this.handlingKey = this.ruleKey;
    if (rules.handling) this.handling.reset(rules, ads);
  }
  updateHandling(dt, aiming) {
    const rules = this.syncHandling();
    // The draw fills only with a round in and no reload under way.
    if (!rules.handling) return;
    const slack = this.handling.draw === 0;
    this.handling.update(dt, aiming, rules, this.instance.rounds > 0 && !this.reloading, this.shotAge);
    // A drawn weapon (rules.drawDamage) sounds its pull as each draw starts.
    if (rules.drawDamage && slack && this.handling.draw > 0) this.onSound("draw", this.instance.kind);
  }
  shotHandling(rules) {
    if (rules.handling) this.handling.shot(rules);
  }
  snapshotHandling() {
    const rules = this.syncHandling();
    return rules.handling ? this.handling.snapshot(rules) : null;
  }
  restoreHandling(data) {
    const rules = this.rules;
    this.handlingKey = this.ruleKey;
    return rules.handling ? this.handling.restore(data, rules) : false;
  }
  // Nothing to fire: broken, or empty and not reloading.
  get dry() {
    return !this.instance.rounds && !this.reloading;
  }
  fire() {
    if (this.dry) {
      // A pull on an empty gun reloads it (Duckov ItemAgent_Gun empty state:
      // the trigger calls TryToReload); with nothing to load it clicks.
      const pulled = this.triggerPressed;
      this.triggerPressed = false;
      if (pulled && this.reload()) return false;
      if (pulled) this.onSound("empty", this.instance.kind);
      if (this.dryAge >= DRY_SHAKE.every) this.dryAge = 0;
      return false;
    }
    if (this.cooldown > 0) return false;
    // No shot while a magazine reload runs. A fresh pull during a per-shell
    // reload drops the shell going in and fires what is loaded (user
    // 2026-11-06); with none loaded the reload goes on. Only a new press
    // (triggerPressed): the buffered click that started the reload from
    // empty stopped it after one shell.
    if (this.reloading) {
      if (!this.rules.perShell || !this.triggerPressed || !this.instance.rounds) return false;
      this.cancelReload();
    }
    if (!this.infiniteAmmo) this.instance.rounds--;
    // The frame overshoot carries into the next cycle, so the fire rate is
    // the weapon's own and not rounded up to whole frames.
    this.cooldown = Math.min(0, this.cooldown) + this.rules.cycle;
    this.shotAge = 0;
    this.kick = 1;
    const angle = this.random() * Math.PI * 2;
    this.shake = { x: Math.cos(angle), y: Math.sin(angle) };
    this.onSound("shot", this.instance.kind);
    // An autoReload weapon (the slingshot) starts its reload with the last
    // round out (user 2026-11-04); a gun stays empty: the trigger clicks,
    // its gauge shakes, R reloads (user 2026-11-05).
    if (!this.instance.rounds && this.rules.autoReload) this.reload();
    // A gun's last round out: the hammer falls on empty and the gauge shakes
    // once its cycle ends; the next pull reloads (user 2026-11-05).
    else if (!this.instance.rounds) this.emptyClick = this.rules.cycle;
    return true;
  }
  // A magazine reload with a round still chambered loads one past capacity
  // (13 + 1); a per-shell gun, or one without a chamber, loads to capacity.
  reloadTarget() {
    return this.rules.capacity + (!this.rules.perShell && this.rules.chamber !== false && this.instance.rounds > 0 ? 1 : 0);
  }
  reload() {
    if (
      this.reloading ||
      this.instance.rounds >= this.reloadTarget() ||
      (this.instance.reserve <= 0 && !this.free())
    )
      return false;
    this.reloading = true;
    this.emptyClick = 0;
    this.reloadTo = this.reloadTarget();
    this.reloadAmmoKind = weaponAmmo(this.instance);
    const { rules } = this, loaded = this.instance.rounds > 0;
    this.reloadDuration = ((loaded ? rules.tacticalReload : rules.firstShellReload) ?? rules.reload) * this.reloadScale;
    this.reloadRemaining = this.reloadDuration;
    this.reloadTotal = this.reloadProgress().remaining;
    this.onSound("reload-start", this.instance.kind);
    return true;
  }
  // Time left for the whole reload (every shell of a per-shell reload) and
  // its total at the start, for the cast bar.
  reloadProgress() {
    const shells = this.rules.perShell
      ? Math.min(this.rules.capacity - this.instance.rounds, this.free() ? Infinity : this.instance.reserve)
      : 1;
    return {
      remaining: this.reloadRemaining + Math.max(0, shells - 1) * this.rules.reload,
      duration: this.reloadTotal,
    };
  }
  cancelReload() {
    this.reloading = false;
    this.reloadAmmoKind = null;
    this.reloadRemaining = 0;
    this.onCancelReload();
  }
  tick(dt) {
    // Down to one frame's overshoot (COOLDOWN_CARRY), kept for fire().
    this.cooldown = Math.max(-COOLDOWN_CARRY, this.cooldown - dt);
    this.shotAge += dt;
    this.dryAge += dt;
    if (this.emptyClick > 0 && (this.emptyClick -= dt) <= 0) {
      this.onSound("empty", this.instance.kind);
      this.dryAge = 0;
    }
    if (this.reloading) {
      this.reloadAmmoKind ||= weaponAmmo(this.instance);
      if (this.reloadAmmoKind !== weaponAmmo(this.instance)) {
        this.cancelReload();
        return false;
      }
      this.reloadRemaining -= dt;
      if (this.reloadRemaining <= 0) {
        // Practice (free) reloads without spending the reserve.
        const free = this.free(), amount = Math.min(
          this.rules.perShell ? 1 : this.reloadTo - this.instance.rounds,
          free ? Infinity : this.instance.reserve,
        );
        this.instance.rounds += amount;
        if (!free) this.instance.reserve -= amount;
        this.onSound("reload-seat", this.instance.kind);
        if (
          this.rules.perShell &&
          this.instance.rounds < this.rules.capacity &&
          (this.instance.reserve > 0 || free)
        ) {
          this.reloadDuration = this.rules.reload;
          this.reloadRemaining += this.reloadDuration;
        } else this.cancelReload();
      }
    }
    this.kick *= Math.exp(-dt * 13);
    return true;
  }
}
