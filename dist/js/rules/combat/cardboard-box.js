import { combatEvent } from "../simulation/combat-events.js";
import { MELEE_SLOT } from "../../content/inventory/items.js";

// Cardboard box (a quick-slot item): worn over the player, gun put away.
// It drops on from above and flies off upward; it sits on the ground over
// them, flaps spread, and they walk or run in it; running they hold it up,
// flaps hanging, the legs showing below. Standing still in it the player is
// unseen by every enemy that has not seen them since it went on
// (ai/enemy/perception.js); one that saw it go on, or sees it move, keeps
// seeing them until it loses sight for a real reason. No firing or aiming
// in it; its key again, a weapon key, a roll or a hit takes it off.
export const BOX_KIND = "cardboardBox";
export class CardboardBox {
  constructor(combat, view) {
    this.combat = combat;
    this.worn = false;
    // Each wearing has its own id: an enemy's sighting holds for one wearing.
    this.id = 0;
    this.view = view;
    combat.player.box = this;
  }
  toggle() {
    if (this.worn) this.remove();
    else this.wear();
  }
  wear() {
    const c = this.combat, p = c.player;
    if (p.rolling || p.dead) return;
    if (c.grenades.held) c.grenades.cancel();
    c.vitals.cancelTreatment();
    this.returnSlot = c.fists ? MELEE_SLOT : c.active ? c.selectedSlot : null;
    c.holster();
    this.health = c.vitals.health;
    // Where it went on: a tracing enemy keeps this point (ai/enemy/perception.js).
    this.from = { x: p.position.x, y: p.position.y, z: p.position.z };
    this.worn = true;
    this.id++;
    combatEvent(this.combat, "box.wear");
    c.ai.audio.swish?.(0.9);
    this.update(0);
  }
  // redraw: false when a weapon key is taking the box off (it picks the hand).
  remove(redraw = true) {
    if (!this.worn) return;
    const c = this.combat;
    this.worn = false;
    c.ai.audio.swish?.(0.9);
    // Knocked off by a roll, a death or a hit, the body is simply there.
    const lifted = !c.player.rolling && !c.player.dead && c.vitals.health >= this.health;
    combatEvent(this.combat, "box.remove", lifted);
    if (redraw && this.returnSlot) c.equipSlot(this.returnSlot);
  }
  update(dt) {
    const c = this.combat, p = c.player;
    // A training-range box is taken away on leaving the range.
    if (this.worn && (p.rolling || p.dead || c.vitals.health < this.health || !c.session.count(BOX_KIND)))
      this.remove(!p.dead);
    combatEvent(this.combat, "box.update", dt, this.worn);
  }
  dispose() { this.view?.dispose(); }
}
