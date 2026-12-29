import { combatEvent } from "../simulation/combat-events.js";
import { SHIELD, recharge, shieldBlocks } from "./holtzman-rules.js";
export { SHIELD };

export class HoltzmanShield {
  constructor(combat, view) {
    this.combat = combat;
    this.view = view;
    this.resumeAt = 0;
    this.brokenAt = -Infinity;
  }
  carried() {
    const session = this.combat.session;
    if (!session?.raid) return null;
    const item = session.equipment?.accessory;
    if (item?.kind !== SHIELD.kind) return null;
    if (!Number.isFinite(item.charge)) item.charge = SHIELD.max;
    return item;
  }

  open() {
    const item = this.carried();
    if (!item) return;
    // Opening draws nothing: the hit wave is for hits only (user, 2026-10-30).
    this.resumeAt = Math.max(this.resumeAt, this.combat.elapsed + SHIELD.gap);
  }

  absorb(hit) {
    if (hit.target !== this.combat.player) return false;
    const item = this.carried();
    if (!item) return false;
    const result = shieldBlocks(
      { charge: item.charge, resumeAt: this.resumeAt, now: this.combat.elapsed }, hit);
    if (!result.block) return false;
    hit.raw = Math.max(0, hit.raw - item.charge);
    item.charge = result.charge;
    hit.shielded = true;
    if (result.collapsed) {
      this.brokenAt = this.combat.elapsed;
      combatEvent(this.combat, "shield.collapse");
      this.resumeAt = Math.max(this.resumeAt, this.combat.elapsed + SHIELD.breakHold);
    }
    combatEvent(this.combat, "shield.flash", hit.point, hit.from);
    return hit.raw === 0;
  }

  update(dt) {
    const item = this.carried();
    const dead = this.combat.player.dead || this.combat.vitals?.dead;
    if (item && !dead) {
      const rechargeDt = Math.min(dt, Math.max(0, this.combat.elapsed - this.brokenAt - SHIELD.brokenDelay));
      item.charge = recharge(item.charge, rechargeDt);
    }
    combatEvent(this.combat, "shield.draw", item, dt, dead, this.resumeAt);
  }

  dispose() { this.view?.dispose(); }
}
