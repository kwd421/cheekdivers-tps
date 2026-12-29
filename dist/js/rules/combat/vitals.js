import { random as simulationRandom } from "../simulation/context.js";
import { resolvePlayerHit } from "../simulation/player-damage.js";
import { resolveEnemyHit } from "../simulation/enemy-damage.js";
import { PLAYER_MAX_HEALTH, MEDKITS, BLEED_SECONDS, BANDAGE_HEAL, BANDAGE_HEAL_SECONDS, BANDAGE_TICK, BLEED_TICK_SECONDS, MAX_BLEED_RATE } from "../../content/combat/vitals.js";
export class Vitals {
  constructor({
    maxHealth = PLAYER_MAX_HEALTH,
    health = maxHealth,
    armor = 1,
    helmet = 1,
    medkits = 2,
    bandages = 3,
    capDamage = false,
    bleedingEnabled = true,
  } = {}) {
    Object.assign(this, { health, armor, helmet, medkits, bandages });
    this.maxHealth = maxHealth;
    this.capDamage = capDamage;
    this.bleedingEnabled = bleedingEnabled;
    this.bleeding = 0;
    this.bleedTime = 0;
    this.regen = 0;
    this.regenTick = 0;
    this.resetBleedTick();
    this.treatment = null;
    this.lastDamage = 0;
    this.guardSeconds = 0;
    // Health never drops below this (1 in the shelter: no death there).
    this.minHealth = 0;
    // The test map's invincible switch (rules/game/map-switches.js): every
    // hit lands as in a raid, with all its effects, but none fells her: one
    // that would empty the bar lands on a full bar instead (refill).
    this.undying = false;
    this.random = () => simulationRandom();
  }
  get dead() {
    return this.health <= 0;
  }
  get invulnerable() {
    return this.guardSeconds > 0 || Boolean(this.damageGuard?.());
  }
  // Health still to come, shown on the bar: a medkit's or a bandage's
  // (without a bleed) whole heal while it is being used; once the bandage's
  // heal comes in over time its rest is not shown (user, 2026-11-01).
  get healingPreview() {
    if (this.dead) return 0;
    const kind = this.treatment?.kind;
    const coming = MEDKITS[kind] ? MEDKITS[kind].heal : kind === "bandage" && !this.bleeding ? BANDAGE_HEAL : 0;
    return Math.max(0, Math.min(coming, this.maxHealth - this.health));
  }
  #resolveHit(state, hit) {
    return this.capDamage ? resolveEnemyHit(state, hit) : resolvePlayerHit(state, hit);
  }
  // armorless: damage over time (burns), which also lands through a roll.
  // sheltered (the bunker): nothing lands at all.
  // onGuarded: told when damageGuard blocks a hit (her roll: DodgeRoll.blocked).
  hurt(raw, head = false, penetration = null, armorless = false, melee = false, immortal = false, flatArmor) {
    // Capped hits can still settle at zero while the combat pipeline is
    // processing contacts before the fall.
    // Protection on return also covers burns and never awards a perfect roll.
    if ((this.dead && !this.capDamage) || this.sheltered || this.guardSeconds > 0) return 0;
    if (this.invulnerable && !armorless) {
      this.onGuarded?.();
      return 0;
    }
    this.cancelTreatment();
    // armor / helmet: the vest's and the helmet's 방어도 (simulation/armor.js).
    const rank = armorless ? 0 : this[head ? "helmet" : "armor"] || 0;
    const hit = { raw, head, penetration, armorless, melee, flatArmor };
    const state = { health: this.health, minHealth: this.minHealth, immortal, rank };
    let result = this.#resolveHit(state, hit);
    if (this.undying && result.health <= 0) {
      this.health = this.maxHealth;
      state.health = this.health;
      result = this.#resolveHit(state, hit);
      result.health = Math.max(1, result.health);
    }
    const damage = result.damage,
      healthBefore = this.health;
    this.health = result.health;
    this.overkill = result.overkill ?? 0;
    this.lastDamage = 1;
    if (this.bleedingEnabled && result.bleedChance > 0 && this.random() < result.bleedChance)
    {
      this.bleeding = Math.min(MAX_BLEED_RATE, this.bleeding + 0.7);
      this.bleedTime = BLEED_SECONDS;
    }
    if (this.dead) this.resetBleedTick();
    if (this.health < healthBefore)
      this.onHealthImpact?.(healthBefore, this.health);
    return damage;
  }
  // source: a specific item to use up (picked in the inventory, wherever it
  // lies); without one the treatment draws on the carried count.
  treat(kind, source = null) {
    if (this.dead || this.treatment || this.canTreat?.() === false)
      return false;
    const owned = source !== null || (kind === "bandage" ? this.bandages : this.countOf?.(kind) ?? this.medkits) > 0;
    if (kind === "bandage" && (!owned || (!this.bleeding && this.health >= this.maxHealth)))
      return false;
    if (MEDKITS[kind] && (!owned || (this.health >= this.maxHealth && !this.bleeding)))
      return false;
    const duration = kind === "bandage" ? 1.4 : MEDKITS[kind].seconds;
    this.treatment = { kind, source, remaining: duration, duration };
    return true;
  }
  // A whole kit (MEDKITS whole) cannot be stopped once begun.
  get eating() { return Boolean(MEDKITS[this.treatment?.kind]?.whole); }
  cancelTreatment() { if (!this.eating) this.treatment = null; }
  cureBleed() {
    this.bleeding = 0;
    this.bleedTime = 0;
    this.resetBleedTick();
  }
  // One medkit use (Duckov Drug then RemoveBuff on the same kit): heal, then
  // clear a bleed if the kit still holds the cure's whole cost.
  // drawDurability(id, amount, whole) takes up to amount from that kit (all
  // or nothing when whole) and returns what it took; pickMedkit() names the
  // carried kit of that kind to use when none was picked.
  applyMedkit(kind, source) {
    const use = MEDKITS[kind];
    if (use?.whole) {
      if (!this.useWhole?.(kind, source)) return;
      this.health = Math.min(this.maxHealth, this.health + use.heal);
      this.cureBleed();
      return;
    }
    const kit = source ?? this.pickMedkit?.(kind);
    if (!kit || !use || !this.drawDurability) return;
    const need = Math.min(use.heal, this.maxHealth - this.health);
    if (need > 0) {
      const spent = this.drawDurability(kit, (need / use.heal) * use.healCost, false);
      this.health = Math.min(this.maxHealth, this.health + Math.ceil((use.heal * spent) / use.healCost));
    }
    if (this.bleeding && this.drawDurability(kit, use.cureCost, true)) this.cureBleed();
  }
  resetBleedTick() {
    this.bleedElapsed = 0;
    this.bleedDamage = 0;
  }
  updateBleeding(dt) {
    const rate = Number.isFinite(this.bleeding)
      ? Math.max(0, Math.min(MAX_BLEED_RATE, this.bleeding)) : 0;
    if (rate) this.bleedTime -= dt;
    if (rate && this.bleedTime <= 0) {
      this.bleeding = 0;
      this.bleedTime = 0;
    }
    if (!rate || !this.bleeding) {
      // Cure discards unfinished damage, with no later catch-up.
      this.resetBleedTick();
      return;
    }
    // Bleeding goes on through a roll (damage over time is not dodged).
    const elapsed = this.bleedElapsed + dt;
    if (elapsed < BLEED_TICK_SECONDS) {
      this.bleedElapsed = elapsed;
      this.bleedDamage += rate * dt;
      return;
    }
    const remainder = elapsed % BLEED_TICK_SECONDS,
      damage = this.bleedDamage + rate * (dt - remainder),
      healthBefore = this.health;
    // Complete ticks during a hitch share one health/event write. Integrate
    // each frame's rate, retaining only the unfinished tick for next update.
    this.bleedElapsed = remainder;
    this.bleedDamage = rate * remainder;
    if (this.undying && this.health - damage <= 0) this.health = this.maxHealth;
    this.health = Math.max(this.minHealth, this.health - damage);
    if (this.dead) this.resetBleedTick();
    if (this.health < healthBefore)
      this.onBleedDamage?.(healthBefore, this.health);
  }
  update(dt) {
    if (this.dead) {
      this.resetBleedTick();
      return;
    }
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (this.guardSeconds > 0) this.guardSeconds = Math.max(0, this.guardSeconds - dt);
    this.lastDamage = Math.max(0, this.lastDamage - dt);
    this.updateBleeding(dt);
    if (this.dead) {
      this.treatment = null;
      this.regen = 0;
      return;
    }
    if (this.regen > 0) {
      this.regenTick += dt;
      while (this.regenTick >= BANDAGE_TICK && this.regen > 0) {
        this.regenTick -= BANDAGE_TICK;
        const heal = Math.min(this.regen, (BANDAGE_HEAL / BANDAGE_HEAL_SECONDS) * BANDAGE_TICK);
        this.regen -= heal;
        this.health = Math.min(this.maxHealth, this.health + heal);
      }
      if (this.health >= this.maxHealth) this.regen = 0;
    } else this.regenTick = 0;
    if (this.treatment) {
      this.treatment.remaining -= dt;
      if (this.treatment.remaining <= 0) {
        const { kind, source } = this.treatment;
        if (MEDKITS[kind]) this.applyMedkit(kind, source);
        else {
          let paid = false;
          if (source) paid = Boolean(this.useSource?.(source));
          else if (this.bandages > 0) { this.bandages--; paid = true; }
          if (paid && this.bleeding) this.cureBleed();
          else if (paid) this.regen = BANDAGE_HEAL;
        }
        this.treatment = null;
      }
    }
  }
}
