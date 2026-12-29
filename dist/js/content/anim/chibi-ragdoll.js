// The chibi skins' ragdoll (Butter's rig, the elves; engine/anim/ragdoll-rig.js
// spec, view/actors/chibi-ragdoll.js). Unity's ragdoll wizard's eleven
// bodies (pelvis, spine, head, two arm bones and two leg bones a side);
// the neck rides the spine, hands and feet their forearm and calf, the tail,
// hair and fingers keep the pose the body fell in. Sizes: metres at the
// rig's 1.5 m; angles: rad. Trial values (2026-12-06), not measured.
const arm = (side) => [
  { bone: `UpperArm_${side}`, parent: "Spine", shape: { capsule: { to: `Forearm_${side}`, radius: 0.04 } },
    joint: { cone: { forward: 1.2, side: 1.0, turn: [-0.6, 0.6] } } },
  { bone: `Forearm_${side}`, parent: `UpperArm_${side}`, shape: { capsule: { to: `Hand_${side}`, extend: 0.05, radius: 0.035 } },
    joint: { hinge: { bend: "forward", max: 2.2 } } },
];
const leg = (side) => [
  { bone: `Thigh_${side}`, parent: "Hips", shape: { capsule: { to: `Calf_${side}`, radius: 0.06 } },
    joint: { cone: { forward: 1.0, side: 0.45, turn: [-0.3, 0.3] } } },
  { bone: `Calf_${side}`, parent: `Thigh_${side}`, shape: { capsule: { to: `Foot_${side}`, extend: 0.03, radius: 0.05 } },
    joint: { hinge: { bend: "back", max: 2.3 } } },
];
export const CHIBI_RAGDOLL = Object.freeze({
  spec: Object.freeze({
    up: [0, 1, 0], forward: [0, 0, 1],
    friction: 0.8, restitution: 0.05, linearDamping: 0.1, angularDamping: 0.6,
    parts: [
      { bone: "Hips", shape: { capsule: { to: "Spine", radius: 0.1 } } },
      { bone: "Spine", parent: "Hips", shape: { capsule: { to: "Neck", radius: 0.1 } },
        joint: { cone: { forward: 0.6, side: 0.35, turn: [-0.4, 0.4] } } },
      // The big chibi head: a ball from the neck to the model's top, light (hollow).
      { bone: "Neck", parent: "Spine", density: 150, shape: { sphere: { reach: 0.5, radius: 0.45 } },
        joint: { cone: { forward: 0.5, side: 0.4, turn: [-0.6, 0.6] } } },
      ...arm("L"), ...arm("R"), ...leg("L"), ...leg("R"),
    ],
  }),
  // Where a push (content/combat/fall-push.js `where`) lands: a part's bone; all parts otherwise.
  where: Object.freeze({ chest: "Spine", hips: "Hips", head: "Neck" }),
  pool: 30,            // ragdolls kept per look for a raid (built while it loads, ~13 KB each)
  playerPool: 4,       // one per co-op seat for player-only looks
  limit: 30,           // the most out at once (Source's cl_ragdoll_limit); past it a body plays its fall clip
  // The ragdoll world's solver (Jolt defaults 10, 2, 0.03): fewer passes, sooner asleep.
  solver: Object.freeze({ velocitySteps: 6, positionSteps: 1, sleepSpeed: 0.08 }),
  settleSeconds: 2,    // the longest a body moves before it is held still
  throwKinds: Object.freeze(["blast", "ram"]), // whole-body launches (FALL_PUSH)
  // Airborne only. Rates in Hz, phase and local swings (centre, range, lag) in rad.
  flail: Object.freeze({
    leftHz: 3.1, rightHz: 3.55, rightPhase: 2.3, share: 0.84,
    shoulder: [0.48, 0.96, 0], elbow: [0.55, 0.42, 0.8], wrist: [0, 0.58, 1.45],
    start: 0.08, clear: 0.055, full: 0.24, // ease in (s), fade near the floor (m)
  }),
  leash: 1.5,          // m a survivor can stray from the moving point where it will stand up
  leashKeep: 0.8,      // velocity kept per step past the leash
  leashPull: 60,       // m/s² per m past the leash, back toward where the rules keep it
  carry: 1, carryMax: 6, // share of the walk it falls with, its cap (m/s)
  riseSeconds: 0.5,    // a knocked body back into its stance
  // How long a fallen body lies in its ragdoll before it fades and leaves its
  // loot box (view/game/graves.js; without a ragdoll it fades at once). Trial: the user decides.
  lieSeconds: 2,
});
