import { CLIP_DURATIONS } from "./clip-durations.js";

export const BUTTER_ACTION_CLIPS = Object.freeze({
  fall: "Death_B",
  roll: "Roll",
  throw: "Throw",
  reloadOneHand: "Ranged_1H_Reload",
  reloadOffhand: "Ranged_1H_Reload:mirror",
  reloadTwoHands: "Ranged_2H_Reload",
  useItem: "Use_Item",
  interact: "Interact",
  pickUp: "PickUp",
  hitHead: "Hit_Head",
  hitBody: "Hit_Chest",
  punch: "Melee_Unarmed_Attack_Punch_A",
  chop: "Melee_1H_Attack_Chop",
});
export const BUTTER_ACTION_DURATIONS = Object.freeze(Object.fromEntries(
  Object.entries(BUTTER_ACTION_CLIPS).map(([action, clip]) => [action, CLIP_DURATIONS[clip]])));

// The gun 0.77 m up (torso at 0.54): the 1.9 m Butter's [-0.13, 0.44, 0.3]
// scaled to her 1.5 m (user 2026-11-06).
export const BUTTER_ACTOR_PROFILE = {
  deathPose: { animated: true, floorOffset: 0 },
  weaponMount:{position:[-0.1,0.23,0.24],rotation:[0,0,0]},
};
