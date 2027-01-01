// The chibi skins' animation data (Butter, the elves, the figures; their
// pose: view/actors/chibi-pose.js on the engine animation module,
// engine/anim/). Bone names are the shared chibi rig's (tools/butter/rig_butter.py).
// The view only fills the parameters and reads what the state graph picks;
// what each source plays, and every number of the procedural layer, is here.

// The rig's sides: mirrored clips swap them.
export const SIDES = Object.freeze(["_L", "_R"]);
// Centre, then clockwise from twelve o'clock. Only the chosen pose gets
// transmitted. Frame counts are shared with the 30 Hz gesture tracks.
export const COUNT_IN = 48;
export const EMOTES = [
  ["emote", "권루트 챌린지", 384, COUNT_IN],
  ["emoteWave", "안녕!", 56], ["emoteSalute", "경례", 48],
  ["emoteClap", "박수", 55], ["emoteCheer", "만세!", 54],
  ["emoteBow", "꾸벅", 51], ["emoteShrug", "글쎄?", 49],
  ["emoteBird", "뽀큐!", 56], ["emotePeace", "브이", 55],
  ["emoteWink", "윙크", 46], ["emoteProud", "으쓱!", 58],
  ["emoteStartle", "깜짝이야!", 43], ["emoteSulky", "흥!", 56],
  ["emoteDizzy", "어질어질", 71], ["emoteNap", "꾸벅꾸벅", 82],
  ["emoteSniff", "훌쩍", 63], ["emoteLaugh", "까르르", 61],
  ["emoteShy", "부끄부끄", 61],
].map(([id, label, dance, intro = 0], slot) => ({
  id, label, slot, frames: dance + intro, seconds: (dance + intro) / 30, introSeconds: intro / 30,
}));
export const emoteFor = new Map(EMOTES.map(e => [e.id, e]));
// Standing-still loop (retargeted KayKit Idle_A).
export const IDLE_CLIP = "Idle_A";
// A shield has its own travel.
export const STRIKE = Object.freeze({
  shield: { reach: .481, lift: .088 },
});
// Locomotion clips (KayKit) by gait and direction; blended by the travel
// direction in the body's frame and played at the gait phase.
export const GAITS = Object.freeze({
  run: Object.freeze({ forward: "Running_A", back: "Walking_Backwards", left: "Running_Strafe_Right", right: "Running_Strafe_Left" }),
});
// A sideways step runs the gait cycle up to this much faster.
export const SIDE_CADENCE = 1.6;
// Bones the locomotion clips drive.
export const LOWER_BODY = Object.freeze(["Hips", "Thigh_L", "Calf_L", "Foot_L", "Thigh_R", "Calf_R", "Foot_R"]);
// Half a clip's rotation (rest-ward) on the spine and head: the hair tips are
// joined to the tail, and a full curl stretches that seam. Their moves stay whole.
export const SOFT_CURL = Object.freeze({ Spine: 0.5, Chest: 0.5, Neck: 0.5, Head: 0.5 });
// An upper-body clip's bones (the throw, the reload over the walk): rotations only.
export const UPPER_BODY = Object.freeze(["Spine", "Chest", "Neck", "Head", "UpperArm_L", "Forearm_L", "Hand_L", "UpperArm_R", "Forearm_R", "Hand_R"]);
// The arm bones a held gun keeps out of the idle clip (the arms stay on it by IK).
export const ARMS = Object.freeze(["UpperArm_L", "Forearm_L", "Hand_L", "UpperArm_R", "Forearm_R", "Hand_R"]);
// The skin's masks by name (rig.mask specs), what the sources below name.
export const MASKS = Object.freeze({
  curl: { weights: SOFT_CURL },
  armless: { exclude: ARMS, weights: SOFT_CURL },
  stance: { exclude: ARMS }, // a held gun's stance clip: the whole turn (the head back on the aim), the arms on the gun
  lower: { include: LOWER_BODY },
  upper: { include: UPPER_BODY, weights: SOFT_CURL, positions: false },
});
// The two arms (k: +1 left, -1 right) and legs.
export const LIMBS = Object.freeze(["L", "R"].map((side, index) => Object.freeze({
  side, k: index ? -1 : 1, arm: `UpperArm_${side}`, forearm: `Forearm_${side}`, hand: `Hand_${side}`,
  thigh: `Thigh_${side}`, calf: `Calf_${side}`, foot: `Foot_${side}`,
  // The arm IK's pole (model space: out to the side, down, back).
  pole: Object.freeze([index ? -0.6 : 0.6, -1, -0.3]),
})));
// Lying with the gun up in a dive (user 2026-12-18; the state "prone", its
// share motion.gunUp): propped on the elbows, the chest raised off the ground
// (minus about X bends back; rad: spine, chest, neck, head, the head looking
// ahead; reach: the shoulders forward), the legs out straight, and the arm IK's elbows down to the ground
// (model space while lying: +z is down, `elbows` by side). The gun's place
// is the rules' (content/games/shoulder.js PRONE.gun).
export const PRONE_BODY = Object.freeze({ spine: -0.45, chest: -0.45, neck: -0.2, head: -0.45, reach: 0.5,
  elbows: Object.freeze({ L: Object.freeze([0.5, 0, 1]), R: Object.freeze([-0.5, 0, 1]) }) });
// Feet on the ground (chibi-footing.js; a skin given the ground's height:
// setFloor). reach = ground farther than this from the actor's plane is not
// a foot's (m); drop = the most the hips go down or up with the lower foot
// (m); settle = how fast heights and tilts ease (1/s); tilt = the most a
// foot tilts with the ground (rad); side = how far to each side of the ankle
// the ground is read for the sideways tilt (m); still = a height left alone
// (m); kneeForward = how much the knee's pole leans forward (m, against the
// hip-to-knee offset); clear = how far over the ground the sole's toe and
// heel are kept (m); step = the gradient between the readings past toe and heel past which the
// ground there is a step's edge (the foot then lies flat on the higher tread);
// edge = how far past the toe and the heel the ground is read (m).
export const FOOTING = Object.freeze({ reach: 0.4, drop: 0.2, settle: 14, tilt: 0.75, side: 0.04, still: 0.002, kneeForward: 0.15, clear: 0.004, step: 0.85, edge: 0.03 });
// A gun's shot kick by its visual.kick (content/weapons.js): a clip laid over
// the firing arm (not its head), the gun riding the kicked hand.
export const KICKS = Object.freeze({ oneHand: Object.freeze({ clip: "Pistol_Shoot", bones: Object.freeze(["UpperArm_R", "Forearm_R", "Hand_R"]) }) });
// The stance while a gun is held and she stands (the idle state's loop.held, by
// the gun's hands): one frame of the animation pack's aiming clip (KayKit; time
// s, the clip's settled pose), feet apart and the body turned as the clip has
// it, the arms on the gun by IK (user 2026-12-11: the pack's motion, the gun
// at the waist as the hip-fire hold). aim: only while she aims or has just
// shot (eased in over AIM_STANCE s; else the idle loop, feet under the hips:
// the aiming clip's turned hips and back leg read as a pose only behind a
// raised gun). Without aim the frame is the stance whenever a gun is held.
export const HELD_STANCE = Object.freeze({
  2: Object.freeze({ clip: "Ranged_2H_Aiming", time: 0.8, mask: "stance", aim: true }),
  1: Object.freeze({ clip: "Ranged_1H_Aiming", time: 0.54, mask: "stance", aim: true }),
});
export const AIM_STANCE = 0.12;
// The upper body's turn to the gun whenever one is held and the aim stance is
// not on (rad by the gun's hands, minus = to her right; standing, walking and
// running: the waist and chest turn, the head back on the aim, the hips and
// legs as they are; user 2026-12-12). The aiming clip's own: its chest stands
// 28 degrees to the right of the aim (measured in game), so the stance comes
// in over this without a turn of the shoulders. A gun whose hold turns the
// body itself (visual.bodyTurn) keeps its own.
export const HELD_TURN = Object.freeze({ 2: -0.49 });
// Aiming down the sights bends the waist forward AIM_BEND (rad, 15 deg) and
// pushes the head out on the neck (AIM_NECK), the face kept level; a shot
// rocks the chest back SHOT_LEAN (rad) at its peak.
export const AIM_BEND = (15 * Math.PI) / 180, AIM_NECK = 0.2, SHOT_LEAN = .088;
// Look along a raised barrel. Split the turn over the trunk, neck and
// skull so the high collar clears the jaw. The arms reach the gun after it.
export const SIGHT_TURN = Object.freeze({ spine: .104, chest: .081, neck: .145, head: .25, aside: .104 });
// A held gun rides the body's motion (chibi-pose.js; the drawn gun and the
// hands on it, not the rules' muzzle): the chest's move away from where it
// has lately been (eased over settle s) carries the gun by share, at most
// `most` m. Steps bob and sway it; a stance held still leaves the hold as
// authored. The sights damp the stride. The firing sample is exact.
export const CARRY = Object.freeze({ share: .86, settle: .3, most: .064, shoulderLag: .036,
  side: .024, rise: .018, roll: .07, yaw: .064, nod: .063, lift: .124, recoil: .086 });
// The output crossfade when the pose's source changes (s).
export const BLEND_SECONDS = 0.15;

// The procedural layer's numbers (chibi-procedural.js; radians unless said,
// "per s" in cycles of the clock's seconds). Each is the weight of one input
// (duck, fold, walk, run, flinch, the gait's sine s / cosine c) on one turn.
export const STANCE = Object.freeze({
  stride: 0.22, runFrom: 0.22, runSpan: 0.06, // a stride past runFrom runs (share over runSpan)
  // On foot, in shoulder view. Angles of a free arm from vertical and
  // elbow flexion from straight, against the opposite foot's swing.
  upperBack: .126, upperRun: .22, pump: .566, pumpRun: .35,
  bend: .59, bendRun: .82, bendSwing: .28, bendSwingRun: .096,
  lateral: .024, tuck: .32, relax: .16, fist: .54,
  directionEase: 17, // body-local swing follows the new heading through a reversal, 1/s
  hipsDuck: 0.12, hipsBob: 0.012, hipsSway: 0.12, // the pelvis drops (actor units, by the skin's scale), bobs and sways
  spineDuck: 0.18, spineFold: 0.1, spineWalk: 0.06, spineRun: 0.08, spineFlinch: 0.25, spineTwist: 0.1,
  breath: 2.2, breathSpine: 0.015, breathChest: 0.02, breathChestLag: 0.6,
  headDuck: 0.12, headFold: 0.15, headFlinch: 0.18, headWalk: 0.05, headNod: 1.1, headNodSize: 0.03, headTilt: 0.7, headTiltSize: 0.04,
  spineTurn: 0.5, // of the hold's body turn on the spine, the rest on the chest (the upper body only; user 2026-11-29)
  neckTurn: 1, headTurn: 0, neckLean: 1, // of the hold's body turn and lean, taken back at the neck (head level on the aim)
  legSwing: 2.3, thighDuck: 0.9, thighFold: 1.4, calfDuck: 1.4, calfFold: 1.2, calfStep: 0.7, calfRun: 0.5, footDuck: 0.5,
  tailWalk: 2.2, tailStill: 1.1, tailSideWalk: 0.45, tailSideStill: 0.4, tailBob: 0.55, tailBobAt: 1, tailBobSize: 0.16,
  tailTipLag: 0.9, tailTipSize: 1.1, tailTipBobAt: 0.2, tailTipBobSize: 0.2,
  hairWalk: 0.12, hairRun: 0.1, hairBob: 0.06, hairDrift: 1.6, hairDriftSize: 0.03, hairTip: 0.08,
  armDrop: 0.75, armSwing: 0.5, armSwingRun: 0.4, armFlinch: 0.3, forearmWalk: 0.25, forearmRun: 0.6, forearmStill: 0.1,
  hangDrop: 0.8, hangBack: 0.25, hangForearm: 0.1, // an arm let go of the gun, of armDrop
});
// A hit's sway (the rules' spring angles: rules/combat/hit-sway.js; a game
// with hitStagger.sway, in place of the flinch above): the trunk's pitch,
// lean and twist shared by the spine and the chest (their shares sum to the
// whole), the head's nod and tilt on the head; the arm on the side the twist
// takes back swings back by `arm` of the twist (an empty hand's; a gun hand
// stays on the gun, the chest's turn carrying it).
export const SWAY = Object.freeze({ spine: 0.45, chest: 0.55, head: 1, arm: 0.8 });
// An armed reaction plays on the sway layer before the hands solve.
// Sway coefficients (rad). The chest takes a body hit, the head lags.
export const HELD_REACTIONS = Object.freeze({
  hitBody: Object.freeze({ pitch: .212, lean: .089, twist: .205, nod: -.135, tilt: -.055 }),
  hitHead: Object.freeze({ pitch: .098, lean: -.055, twist: -.123, nod: .233, tilt: -.136 }),
  reloadOneHand: Object.freeze({ reload: true }),
  reloadOffhand: Object.freeze({ reload: true }),
  reloadTwoHands: Object.freeze({ reload: true }),
});
// Where the off hand goes while reloading (gun node space): a magazine dip
// (its y follows the magazine) or a shell (perShell).
export const RELOAD_HAND = Object.freeze({ magazine: Object.freeze([0, -.064, .095]), pistol: Object.freeze([0, -.067, -.014]), shell: Object.freeze([.021, -.047, .107]) });
// The roll's hands: reaching past the head, planted on the ground ahead,
// wrapped round the shins (model space offsets, metres).
export const ROLL_HANDS = Object.freeze({
  reach: Object.freeze([0.12, 0.25, 0.5]), // from the head (x by side)
  plant: Object.freeze([0.17, 0.02, 0.42]), // without a ground point (x by side)
  ground: Object.freeze({ ahead: 0.6, side: 0.2, up: 0.03 }), // on the roll's ground point
  hug: Object.freeze([0.05, -0.08, 0.06]), // from the knee (x by side)
});

// Grip midpoint in the resting chest frame. Keep short fore-ends below
// the tucked chin. A long grip span needs a shorter forward reach.
export const HUG = Object.freeze({ offset: Object.freeze([0, .006, .324]), wideOffset: Object.freeze([0, .035, .25]),
  turn: Math.PI / 2, wideSpan: .58 });

// The pose's source: a state graph (engine/anim/state-machine.js) over the
// frame's parameters (the view fills them from the motion: fullClip, walk,
// roll, prone, crouch, run 0..1). The transitions are a priority list (all "*", the
// first true names the state, the last has no condition), so a state added
// in front by data takes over while its condition holds and the rest stay as
// they are. Each state says what it plays, layer by layer:
//   fullBody: the motion's clip over the whole body through a mask (the
//     roll, the throw, the fall);
//   loop: a clip looped on the clock through a mask (heldMask while a gun is
//     held; splay: the arms turned out by look.idleArmSplay; held: by the held
//     gun's hands, one frame of a clip through its mask instead, HELD_STANCE);
//   gait: four direction clips on the four-way node through its mask;
//   arms: the arm layer, "carry" (the held gun's hold and arm IK, else the
//     arms hanging; the default), "roll" (the hands of ROLL_HANDS, the gun's
//     hold let go) or "hug" (the clip's arms; a long gun the clip carries
//     hugged to the chest, HUG);
//   body: the procedural body, "stand" (the default), "roll" (with the roll's
//     duck, tuck, reach and plant from the motion) or "tail" (only the tail's
//     sway, over a full-body clip);
//   fadeKey: its start or end crossfades the output.
// A state whose clips the model lacks is left out of that model's graph (at
// load, chibi-pose.js), so no condition asks for clips.
export const SOURCES = Object.freeze({
  initial: "stance",
  states: Object.freeze([
    { name: "fullClip", fullBody: { mask: "curl" }, arms: "hug", body: "tail" },
    { name: "roll", arms: "roll", body: "roll" },
    // Lying in a dive with the gun up (user 2026-12-18): the roll's body, the gun's arms.
    { name: "prone", body: "roll" },
    { name: "idle", loop: { clip: IDLE_CLIP, mask: "curl", heldMask: "armless", splay: true, held: HELD_STANCE }, fadeKey: true },
    { name: "run", fadeKey: true, gait: { clips: GAITS.run, mask: "lower",
      fit: { support: .855, flight: .37, waist: .069, neck: .16 } } },
    { name: "stance" },
  ]),
  transitions: Object.freeze([
    { from: "*", to: "fullClip", when: (p) => p.fullClip },
    { from: "*", to: "prone", when: (p) => p.prone },
    { from: "*", to: "roll", when: (p) => p.roll },
    { from: "*", to: "idle", when: (p) => !p.walk && !p.crouch },
    { from: "*", to: "run", when: (p) => p.walk && !p.crouch && p.run > 0.5 },
    { from: "*", to: "stance", when: null },
  ]),
});
// Fingers (a skin that has the bones: the common body, thumb + three, three
// bones each named `<finger><1-3>_<side>`; tools/common-body/build.py frames
// them to close into the palm by a turn about their own X). Radians per bone
// from the knuckle out, per hand shape: `rest` an open relaxed hand, `grip`
// the gun hand round a grip (the index on the trigger, less closed), `support`
// the other hand under a fore-end. ease: 1/s the shape changes by.
export const FINGERS = Object.freeze({
  // Wrist to middle knuckle on the reference hand used by weapon-holds.
  // Holding the knuckle fixed lets other sizes use the same sockets.
  referenceLength: Object.freeze({ L: .10218, R: .10583 }),
  mittenInset: .028, mittenSupport: .035,
  thumbClearance: .018, thumbSwing: .56,
  indexLimit: Object.freeze({ swing: .68, middle: 1.68, distal: 1.34, padStart: .32 }),
  names: Object.freeze(["Thumb", "Index", "Middle", "Ring", "Third"]),
  rest: Object.freeze({ Thumb: [0.1, 0.15, 0.1], Index: [0.2, 0.3, 0.2], Middle: [0.25, 0.35, 0.25], Ring: [0.3, 0.4, 0.3], Third: [0.3, 0.4, 0.3] }),
  grip: Object.freeze({ Thumb: [0.35, 0.5, 0.45], Index: [0.9, 1.0, 0.5], Middle: [1.25, 1.45, 0.9], Ring: [1.3, 1.5, 0.95], Third: [1.3, 1.5, 0.95] }),
  support: Object.freeze({ Thumb: [0.15, 0.3, 0.3], Index: [0.8, 1.0, 0.6], Middle: [0.85, 1.05, 0.65], Ring: [0.9, 1.1, 0.7], Third: [0.9, 1.1, 0.7] }),
  ease: 14,
  triggerHold: .032, triggerRelease: .088, // seconds at full squeeze, then back to ready
  // Where the wrist sits from the gun's point it holds, in the gun's own
  // space (m: x to the holder's left, y up, z to the muzzle), so the palm,
  // not the wrist, is on the grip: the gun hand behind and outside its grip,
  // the other hand under and behind its point. A second gun's hand mirrors the grip's.
  palm: Object.freeze({ grip: [-0.016, -0.012, -0.05], support: [0.045, -0.03, -0.01] }),
  // The hand's turn on the gun, in the gun's space: where its fingers start
  // to and the way out of its palm (view/actors/chibi-hands.js). The gun hand
  // lies along the gun, its palm on the grip's side; the other lies across
  // under it, palm up. A second gun's hand mirrors the grip's.
  aim: Object.freeze({ grip: Object.freeze({ fingers: [0, 0.3, 1], palm: [1, 0, 0] }),
    support: Object.freeze({ fingers: [-1, 0.1, 0.3], palm: [0, 1, 0] }) }),
});

// Shared stance. A look may supply measured pupil and cheek landmarks.
export const HELD_FIT = Object.freeze({
  compactAim: .46, reach: Object.freeze({ limit: .8, bend: .032 }),
  waistLimit: .30, extensionMargin: .004,
  aim: Object.freeze({ cant: .148, relief: .08, pistolRelief: .166 }),
});

// One cycle of the common TPS gait. Right mid-support at 0, left at 8.
// Horizontal travel is in strides, sole clearance and pelvis in metres.
// On the support arc the boot travels half a stride per key, against travel.
// Each step has eight beats. The head keeps falling past the deepest hip,
// then springs up through the middle of the push. Carry lags the ribs.
export const STEPS = {
  // Low steps never get a flight phase. The knee stays open to the side
  // so the forward boot can pass under the fore-end without crossing.
  crouch: {
    reach: [0,-.5,-1,-1.5,-1.96,-2.05,-1.58,-.75,.3,1.32,1.99,2.12,1.98,1.5,1,.5],
    lift: [0,0,0,0,0,.008,.035,.054,.058,.05,.029,.008,0,0,0,0],
    ankle: [0,0,.01,.05,.13,.23,.32,.31,.14,-.06,-.14,-.11,-.04,0,0,0],
    height: [-.017,-.003,.009,.007,-.017,-.053,-.056,-.042],
    stretch: [.012,.033,.021,.004,.009,-.043,-.078,-.046],
    bow: [.039,.006,-.038,-.044,-.021,.046,.069,.06],
    carry: [.12,.7,1,.83,.21,-.53,-.87,-.6],
    arm: [.14,.57,.88,1,.89,.74,.54,.32,-.14,-.57,-.88,-1,-.89,-.74,-.54,-.32],
  },
  walk: {
    reach: [0,-.5,-1,-1.48,-1.78,-1.69,-1.4,-.94,-.22,.65,1.38,1.78,1.81,1.49,1,.5],
    lift: [0,0,0,0,0,.017,.065,.105,.12,.099,.069,.035,0,0,0,0],
    ankle: [0,0,.07,.28,.62,.82,.73,.54,.27,.03,-.23,-.42,-.32,-.05,0,0],
    height: [-.056,-.031,-.021,-.033,-.061,-.086,-.094,-.081],
    stretch: [-.006,.014,.031,.027,.01,-.016,-.039,-.032],
    bow: [.036,.008,-.021,-.034,-.024,.006,.043,.053],
    carry: [-.28,.28,.72,.78,.32,-.28,-.71,-.79],
    arm: [.16,.66,.98,1,.97,.86,.69,.34,-.16,-.66,-.98,-1,-.97,-.86,-.69,-.34],
  },
  // Settle over the planted foot first. Shoulders and cheeks take
  // another beat to load, then uncurl as the head floats over the step.
  run: {
    reach: [0,-.5,-1,-1.39,-1.51,-1.4,-1.17,-.81,-.27,.4,1,1.34,1.46,1.36,1,.5],
    lift: [0,0,0,.022,.064,.1,.126,.13,.121,.102,.083,.061,.039,.018,0,0],
    ankle: [0,.05,.34,.66,.83,.91,.89,.8,.59,.28,.06,-.11,-.22,-.2,-.09,0],
    height: [-.082,-.083,-.062,-.03,-.007,-.008,-.028,-.059],
    stretch: [-.025,-.055,-.05,-.012,.024,.035,.028,.006],
    bow: [.025,.061,.064,.025,-.013,-.043,-.04,-.017],
    carry: [-.35,-.82,-.86,-.26,.37,.79,.8,.37],
    arm: [.2,.54,.85,1,.98,.87,.72,.37,-.2,-.54,-.85,-1,-.98,-.87,-.72,-.37],
  },
};
