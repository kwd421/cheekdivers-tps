import { packed } from "../pack.js";
// How a just dodge (rules/simulation/roll.js justDodge) shows
// (view/combat/just-dodge-view.js): the world slowed to slow.scale for
// slow.seconds, her body flashed [colour (the stamina ring's invulnerable
// tint), seconds, strength], and its cue (content/audio/cue-sounds.js).
// All trial (user 2026-11-14: 연출 + 스태미나 절반).
export const JUST_DODGE = packed("fx", "justDodge", {
  slow: { scale: 0.3, seconds: 0.35 },
  flash: ["#bcebf3", 0.3, 1],
  cue: "justDodge",
});
