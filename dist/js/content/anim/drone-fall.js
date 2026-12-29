// The air drone's fall when it is downed (view/actors/rigid-fall.js): its own
// body as it is, one rigid Jolt body (no limbs), in the view's ragdoll world
// (view/actors/ragdolls.js). It keeps the velocity it flew or dived with and
// falls under gravity along that arc, tumbling a little as its lift goes; a
// bullet is far lighter than it and barely nudges it, a blast throws it.
// Sizes: metres in the model's frame (its body hit volume, simulation-body.js).
// Trial values (2026-12-17), not measured.
export const AIR_DRONE_FALL = Object.freeze({
  // The body's box: the hull with its rotor arms.
  shape: Object.freeze({ box: Object.freeze({ center: [0, 0.27, 0], half: [0.42, 0.13, 0.34] }) }),
  density: 250, friction: 0.7, restitution: 0.25, linearDamping: 0.02, angularDamping: 0.25,
  carry: 1, carryMax: 14, // share of its flight velocity it falls with, its cap (m/s)
  // Tumble as the lift goes (rad/s): nose down about the axis across its
  // flight, and a little roll; a still drone tips about its own side axis.
  pitch: 2.2, roll: 0.8,
  // Share of a felling hit's push (content/combat/fall-push.js) by its kind.
  push: Object.freeze({ shot: 0.05, melee: 0.2, blast: 1, ram: 1 }),
  still: "body",     // the clip node whose own fall motion the body replaces (its rotors still spin down)
  pool: 12,          // falls kept for a raid (one body each, built while it loads)
  settleSeconds: 5,  // the longest it moves before it is held still
});
