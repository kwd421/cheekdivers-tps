import { SIGHT_HOLD } from "./weapon-builder-rules.js";

// How a held gun moves between its poses (content/weapons.js visual.poses):
// between the rest pose (move while walking, else still) and the aim pose by
// the ADS amount (0..1), the aim pose whole for linger seconds after a shot;
// aimAt: where a pose name counts as aim (holdPoseName); eased at rate /s
// of simulation time. keys: the pose names in the data. Read by the chibi
// skins (view/actors/weapon-hold-poses.js) and the engine weapon hold node
// (engine/anim/nodes/weapon-hold.js compileHoldPoses).
export const HOLD_EASE = Object.freeze({ linger: SIGHT_HOLD.linger, rate: 10, aimAt: 0.5, lower: .135, recover: .085,
  follow: .19, twist: 1.08,
  keys: Object.freeze({ aim: "aim", move: "move", still: "stand" }) });
