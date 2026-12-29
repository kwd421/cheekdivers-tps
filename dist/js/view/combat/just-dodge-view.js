import { actorFrame } from "../game/actor-snapshot.js";
import { simClock } from "../../engine/core/sim-clock.js";
import { JUST_DODGE } from "../../content/fx/just-dodge.js";

// A just dodge on screen and in the ear (content/fx/just-dodge.js): read
// from her roll's event count (rules/simulation/roll.js justDodged), never
// told by the rules: the world slowed a moment (simClock.slow), her body
// flashed (CombatFeedback.flashPlayerBody) and its cue (WorldAudio.cue).
export class JustDodgeView {
  constructor(combat) {
    this.combat = combat;
    this.seen = combat.player.dodge.state.justDodged;
  }
  update() {
    const { player, feedback, ai } = this.combat, count = player.dodge.state.justDodged;
    if (count === this.seen) return;
    this.seen = count;
    simClock.slow(JUST_DODGE.slow.scale, JUST_DODGE.slow.seconds);
    feedback.flashPlayerBody(...JUST_DODGE.flash);
    ai.audioView.cue?.(JUST_DODGE.cue, { at: actorFrame(player).position });
  }
  dispose() {}
}
