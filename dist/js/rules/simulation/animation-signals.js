// Ordered actor triggers. The continuous pose sample carries stance, gait
// phase, local direction and optional hand/action layers on the same stream.
// knock: knocked down for values.seconds, thrown by values.push (fall-push.js).
export const ANIMATION = Object.freeze({ fire: "fire", melee: "melee", fall: "fall", knock: "knock",
  toss: "toss", pulse: "pulse", lunge: "lunge" });

export function animationView(actor, signal, values = {}) {
  actor.events?.emit("actor.animation", actor.eventActor ?? actor.id ?? "player", { signal, ...values });
}
