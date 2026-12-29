// The common body's bone names (tools/common-body/build.py: Butter's names on
// the 65-bone mixamo rig) and the mixamo names they come from, so a rig file
// on mixamo bones (engine/render/actors/rig-actor.js: Uros's dressed rig) is
// posed by the common body's skeleton and clips (view/actors/rig-dress.js).
// Fingers: thumb + three; mixamo's pinky is our Third, its ring our Ring.
const names = { Hips: "Hips", Spine: "Spine", Spine1: "Spine1", Chest: "Spine2", Neck: "Neck", Head: "Head", HeadEnd: "HeadTop_End" };
const LIMB = [["Shoulder", "Shoulder"], ["UpperArm", "Arm"], ["Forearm", "ForeArm"], ["Hand", "Hand"],
  ["Thigh", "UpLeg"], ["Calf", "Leg"], ["Foot", "Foot"], ["Toe", "ToeBase"], ["ToeEnd", "Toe_End"]];
const FINGER = [["Thumb", "Thumb"], ["Index", "Index"], ["Middle", "Middle"], ["Ring", "Ring"], ["Third", "Pinky"]];
for (const [side, mixamo] of [["L", "Left"], ["R", "Right"]]) {
  for (const [ours, theirs] of LIMB) names[`${ours}_${side}`] = mixamo + theirs;
  for (const [ours, theirs] of FINGER) for (let k = 1; k <= 4; k++) names[`${ours}${k}_${side}`] = `${mixamo}Hand${theirs}${k}`;
}
export const MIXAMO_NAMES = Object.freeze(names);
// Bones whose frame stays the common body's when it is moved onto another
// body's joints (the trunk, as build.py keeps Butter's); every other bone is
// turned the least so its +Y lies along that body's own bone (to AIM_CHILD,
// else its one child bone; an end bone turns with its parent).
export const KEPT_FRAMES = Object.freeze(new Set(["Hips", "Spine", "Spine1", "Chest", "Neck", "Head", "HeadEnd", "Shoulder_L", "Shoulder_R"]));
export const AIM_CHILD = Object.freeze({ Hand_L: "Middle1_L", Hand_R: "Middle1_R" });
