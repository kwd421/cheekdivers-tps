// Timed status effects on any actor, the player or an enemy (HD1 effect rows):
//   effect = { kind, damage, seconds, slow, confuse }
//   kind     its name ("poison", "burn", "static", "confusion"); one of each kind
//            runs on an actor and a new one restarts it (HD1 gives no stacking
//            rule: no HD1 source)
//   damage   per second, armourless (damage over time), for `seconds`; dealt in
//            ticks of `tick` seconds (STATUS_TICK_SECONDS, like the bleed's),
//            the last part when it ends: one hit and number per tick, not one
//            a frame (a stalker's poison showed a "1" every frame at 144 Hz)
//   slow     move slowdown 0..1 while it runs (1 holds the actor still: HD1
//            "Lightning Stun" is a 100% slowdown)
//   confuse  walking input is reversed while it runs
// The actor carries the result for its movement: `statusMobility` (1 - the
// largest slow) and `statusConfused`. Damage goes through the one pipeline.
import { STATUS_TICK_SECONDS } from "../../content/combat/vitals.js";

export class StatusEffects {
  constructor(combat) {
    this.combat = combat;
    this.actors = new Map();
  }
  apply(target, effect, source = null) {
    if (!effect || target.dead || target.alive === false) return;
    let list = this.actors.get(target);
    if (!list) this.actors.set(target, list = new Map());
    // A new one restarts the clock but keeps the damage gathered toward the next tick
    // (the Immolator re-burns every 0.1 s: a reset lost every tick while it hit), as a new bleed does.
    const was = list.get(effect.kind);
    list.set(effect.kind, { effect, left: effect.seconds, source, due: was?.due ?? 0, dueDamage: was?.dueDamage ?? 0 });
    this.settle(target, list);
  }
  has(target, kind) {
    return Boolean(this.actors.get(target)?.has(kind));
  }
  update(dt) {
    for (const [target, list] of this.actors) {
      if (target.dead || target.alive === false || target.extracted) list.clear();
      for (const [kind, state] of list) {
        const step = Math.min(dt, state.left), tick = state.effect.tick > 0 ? state.effect.tick : STATUS_TICK_SECONDS;
        state.left -= dt;
        const ended = state.left <= 1e-9;
        if (state.effect.damage && step > 0) {
          // Damage gathers at the current effect's rate; whole ticks are dealt (several in a long
          // frame share one hit), the rest when the effect ends.
          state.due += step;
          state.dueDamage += state.effect.damage * step;
          const ticks = ended ? 0 : Math.floor(state.due / tick + 1e-9);
          if (ended || ticks > 0) {
            const time = ended ? state.due : ticks * tick, share = ended ? 1 : time / state.due;
            const raw = state.dueDamage * share;
            state.due -= time; state.dueDamage -= raw;
            if (raw > 0) this.hurt(target, raw, state);
          }
        }
        if (ended) list.delete(kind);
      }
      this.settle(target, list);
      if (!list.size) this.actors.delete(target);
    }
  }
  hurt(target, raw, { effect, source }) {
    const { combat } = this, from = source?.position ?? null;
    combat.damage.deal({ target, raw, armorless: true, source, sourceId: source?.id ?? source?.eventActor ?? null,
      from, normal: { x: 0, y: 1, z: 0 } }, { marker: false, tone: effect.kind === "burn" ? "burn" : null });
  }
  settle(target, list) {
    let slow = 0, confused = false;
    for (const { effect } of list.values()) {
      slow = Math.max(slow, effect.slow ?? 0);
      confused ||= Boolean(effect.confuse);
    }
    target.statusMobility = 1 - Math.min(1, slow);
    target.statusConfused = confused;
  }
  dispose() {
    for (const [target, list] of this.actors) {
      list.clear();
      this.settle(target, list);
    }
    this.actors.clear();
  }
}
