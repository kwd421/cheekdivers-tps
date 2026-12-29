import { trim } from "../../engine/lib/object-shape.js";
import { combatEvent, combatId } from "../simulation/combat-events.js";
import { FIRE } from "../../content/simulation/burn.js";
import { firesCovering, shedBurn, burnStep } from "../simulation/burn.js";

// Ground fire fields and their flame presentation; rules: simulation/burn.js.

export class FireFields {
  constructor(combat, radius, view) {
    this.combat = combat;
    this.view = view;
    this.radius = radius;
    this.fields = [];
    this.burns = new Map();
  }
  ignite(center) {
    const floor = this.combat.ai.world.floorAt(center.x, center.z).y;
    const field = { x: center.x, y: floor, z: center.z, age: 0 };
    combatEvent(this.combat, "fire.ignite", combatId(this.combat, field), field, center);
    this.fields.push(field);
    combatEvent(this.combat, "fire.sound", center);

  }
  // How many fires cover this position.
  inside(position) {
    return firesCovering(position, this.fields, this.radius);
  }
  // A roll shakes off burn stacks.
  shed(actor) {
    const burn = this.burns.get(actor);
    if (burn) shedBurn(burn);
  }
  // Lifecycle (fixed step): field lifetimes and burn ticks.
  fixedUpdate(step) {
    const { combat } = this;
    for (let i = this.fields.length - 1; i >= 0; i--) {
      const f = this.fields[i];
      f.age += step;
      if (f.age < FIRE.seconds) continue;
      this.removeField(f);
      this.fields.splice(i, 1);
    }
    const players = combat.ai.activePlayers ?? [combat.player];
    const actors = [...players, ...combat.ai.enemies.filter(e => e.alive)];
    for (const actor of actors) {
      const fires = this.fields.length ? this.inside(actor.position) : 0;
      let burn = this.burns.get(actor);
      if (!burn) {
        if (!fires) continue;
        burn = { stacks: 0, wait: 0, ticks: 0 };
        this.burns.set(actor, burn);
      }
      if (!fires && burn.stacks <= 0) { this.burns.delete(actor); continue; }
      const hit = burnStep(burn, fires, step);
      if (hit) this.tick(actor, hit.raw, hit.inFire);
    }
    for (const actor of this.burns.keys())
      if (!actor.alive && !players.includes(actor)) this.burns.delete(actor);
  }
  // inFire: a tick from the field itself, an attack (hit X on an enemy);
  // the after-burn shows only its number.
  tick(target, raw, inFire = false) {
    const { combat } = this, at = target.position;
    const player = target === combat.player || target.combat;
    combat.damage.deal({ target, raw, armorless: true, source: combat.player, sourceId: combat.player.eventActor ?? "player",
      from: player ? null : at, normal: { x: 0, y: 1, z: 0 } }, { marker: inFire && !player, tone: "burn" });
  }
  // Lifecycle (frame): the flames.
  update(dt) {
    const e = this.combat.events?.take("fire.update", this.combat.eventActor ?? "combat");
    if (!e) return;
    e.b = dt; const fields = e.a ||= []; trim(fields, this.fields.length);
    for (let i = 0; i < this.fields.length; i++) {
      const f = this.fields[i], out = fields[i] ||= {};
      out.id = combatId(this.combat, f); out.age = f.age;
    }
  }
  removeField(f) {
    combatEvent(this.combat, "fire.remove", combatId(this.combat, f));
  }
  dispose() {
    this.view?.dispose();
    this.fields.length = 0;
    this.burns.clear();
  }
}
