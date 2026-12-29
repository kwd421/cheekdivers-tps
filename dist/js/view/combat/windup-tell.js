import { WINDUP_TELLS } from "../../content/combat/windup-tells.js";

// A windup's tell on the unit itself (rangeAttack `windupTell`,
// content/combat/windup-tells.js), as enemy.aimTell runs 0 to 1: its model
// lifted and its nose turned down to her by that share, its lights blinking
// in the tell's colour, faster to the end (courier windup ->
// rigged-appearance.js). Once the windup is over (the dash has gone) the pose
// eases back over `settle` seconds, the lights lit through a dash and then
// its own again. Its sound: view/audio/actor-hums.js.
const lerp = (a, b, t) => a + (b - a) * t;
export class WindupTells {
  constructor() { this.shown = new Map(); } // enemy -> { share, phase }
  update(dt, enemies) {
    for (const enemy of enemies) {
      const tell = WINDUP_TELLS[enemy.profile?.rangeAttack?.windupTell];
      if (!tell || !enemy.model?.windup) continue;
      const winding = enemy.alive ? enemy.aimTell || 0 : 0;
      let state = this.shown.get(enemy);
      if (!state) {
        if (!(winding > 0)) continue;
        this.shown.set(enemy, state = { share: 0, phase: 0 });
      }
      if (!enemy.alive) { this.remove(enemy); continue; }
      let lights = null;
      if (winding > 0) {
        state.share = winding;
        state.phase += dt * lerp(tell.lights.blink[0], tell.lights.blink[1], winding);
        lights = state.phase % 1 < .5;
      } else {
        state.share = Math.max(0, state.share - dt / tell.settle);
        state.phase = 0;
        // Its dash (faster than it ever flies otherwise): the lights stay lit.
        if (enemy.actualMovementSpeed > (enemy.profile.combatSpeed ?? Infinity) * 1.25) lights = true;
      }
      enemy.model.windup(state.share, tell, lights);
      if (state.share <= 0 && lights === null) this.shown.delete(enemy);
    }
  }
  // Its own look again (fallen, gone, or its model given to another).
  remove(enemy) {
    if (!this.shown.has(enemy)) return;
    this.shown.delete(enemy);
    const tell = WINDUP_TELLS[enemy.profile?.rangeAttack?.windupTell];
    if (tell) enemy.model?.windup?.(0, tell, null);
  }
}
