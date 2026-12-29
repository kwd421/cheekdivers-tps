
// Synchronous damage effects; read combat dependencies only when called.
// Actor IDs and plain coordinates cross the boundary; cover is an opaque record.
export class DamagePresentation {
  constructor(combat) {
    this.combat = combat;
    this.hitOptions = {};
  }
  dissolve(options) {
    this.combat.fluidDissolve.start(this.combat.player.root, options);
  }
  playerHurt(e) {
    const { combat } = this;
    if (e.damage > 0) combat.feedback.hurt(e.damage, e.weakPoint, e.pellets, e.tone, e.from);
    // A flinch; burn ticks do not jolt the body.
  }
  enemyHit(targetId, e) {
    const target = this.combat.ai.enemies.find(enemy => enemy.id === targetId);
    if (!target) return;
    const options = this.hitOptions;
    options.marker = e.marker;
    options.aimRadius = e.aimRadius;
    options.aimRoll = e.aimRoll;
    options.killed = e.killed;
    options.tone = e.tone;
    options.sound = e.sound;
    this.combat.feedback.hit(target, e.damage, e.weakPoint, e.pellets, e.point, options);
  }
  enemyDowned(targetId) {
    const target = this.combat.ai.enemies.find(enemy => enemy.id === targetId);
    if (target?.nameLabel) target.nameLabel.visible = false;
  }
  coverHit({ point, aimRadius, aimRoll, fell, cover }) {
    const { feedback } = this.combat;
    // Cover damage also includes enemies striking an occupied vehicle.
    if (!feedback.compactHit) feedback.mark(point, aimRadius, { killed: fell, roll: aimRoll });
    if (cover.object && !fell) feedback.flash(cover.object);
  }
  friendlyFlash(targetId) {
    const target = this.combat.ai.enemies.find(enemy => enemy.id === targetId);
    if (target) this.combat.feedback.flash(target.root);
  }
  ricochet(point, target) {
    const { feedback } = this.combat;
    if (target && feedback.compactHit) {
      feedback.rebound(point, target);
      this.combat.ai.audioView?.cue?.("armor:skip", { at: point });
    } else if (feedback.hitText) feedback.number(null, point, "도탄", false, 0);
  }
  confirm(e) {
    const combat = this.combat;
    combat.hudView.showHit(e.downed ? "제압" : "명중");
    if (e.killCue) combat.feedback.kill({ marker: false });
  }
}
