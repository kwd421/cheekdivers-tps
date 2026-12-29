import { actorFrame } from "../game/actor-snapshot.js";
import { ParticleEffect } from "../../engine/particles.js";
import { GROUND_FIRE } from "../../content/fx/toon-fire.js";
import { FIRE } from "../../content/simulation/burn.js";
import { acquireRuntimeObject, defineRuntimeObject, releaseRuntimeObject } from "../core/runtime-objects.js";
import { GRENADE } from "../../rules/simulation/grenade-rules.js";
// A fire field lives for FIRE.seconds; a fuse can add a boundary frame
// worth of throws to the active landing window.
const reserve = Math.ceil((FIRE.seconds + GRENADE.fuse) / GRENADE.cooldown) + 1;
const groundFire = defineRuntimeObject(reserve, () => {
  const flames = new ParticleEffect(GROUND_FIRE, { radius: GRENADE.radius * FIRE.reach, name: "Ground fire" });
  flames.group.flames = flames;
  return flames.group;
}, {
  warmAll: true,
  reset(group) { group.flames.reset(); },
  dispose(group) { group.flames.dispose(); },
});
export class FireView {
  constructor(combat) { this.combat = combat; this.fields = new Map(); }
  ignite(id, floor, center) {
    const scene = this.combat.view.render.scene, group = acquireRuntimeObject(scene, groundFire);
    if (!group) return;
    group.position.set(center.x, floor, center.z);
    scene.add(group);
    this.fields.set(id, group);
  }
  sound(center) {
    const { combat } = this, p = actorFrame(combat.player).position;
    combat.ai.audioView.fire?.(Math.max(0.25, 1 - Math.hypot(p.x - center.x, p.z - center.z) / 40), center, FIRE.seconds);
  }
  update(fields, dt) {
    for (const f of fields) {
      const flames = this.fields.get(f.id)?.flames;
      if (!flames) continue;
      if (f.age > FIRE.seconds - 1) flames.stop();
      flames.update(dt);
    }
  }
  dispose() {
    for (const group of this.fields.values()) releaseRuntimeObject(group);
    this.fields.clear();
  }
  remove(id) {
    const group = this.fields.get(id);
    if (group) releaseRuntimeObject(group);
    this.fields.delete(id);
  }
}
