import { NAME_LABEL_LAYER } from "../../engine/ui/actors/name-label.js";
import { APOSTLE_DIVE, REINFORCE_DROP, REINFORCE_POD } from "../combat/support-pod.js";

// The lens trails the fridge as the air builds, catches up on the final
// rush, and dips once on its suspension. All shots meet at the same pose.
const impact = REINFORCE_POD.descentSeconds;
const leave = [0, 8.5, 1.95], high = [0, 10.1, 1.68], fast = [0, 10.7, 1.35], low = [0, 7.1, 1.55];
const follow = (name, t, at, to, fov, fovTo) => ({
  name, t, at, to, fov, fovTo, follow: "chase", look: "pod", lookAt: [0, 1, 0],
});
export const REINFORCE_DESCENT = {
  heading: 0, hideLayers: [NAME_LABEL_LAYER],
  length: impact + REINFORCE_POD.emergeAt,
  out: REINFORCE_POD.walkSeconds,
  shots: [
    follow("descent", 0, leave, high, 53, 56),
    follow("dive", impact - REINFORCE_DROP.rumble, high, fast, 56, 65),
    follow("rush", impact - REINFORCE_DROP.rush, fast, low, 65, 54),
    follow("landing", impact, low, [0, 7.1, .86], 54, 50),
  ],
  steady: [follow("descent", 0, [0, 8.8, 1.75], null, 54)],
  wind: { streaks: 64, span: 15 },
  dip: { amp: .95, decay: 6.3, rate: 21 },
  impulses: [{ t: impact, amp: .082, decay: 6 }],
};

// Keep the landing patch in frame through contact. The lens comes down
// beside the dirt rim as the rider plants both hands.
const entry = [.78, 2.88, .14], tip = [1.195, 3.52, .05], bank = [2.58, 6.55, .26];
const plunge = [2.26, 4.18, -1.12], flare = [1.67, 4.19, 1.34];
const portrait = [.58, 1.31, 2.22];
const touchdown = APOSTLE_DIVE.descentSeconds;
export const APOSTLE_DESCENT = {
  ...REINFORCE_DESCENT, dive: true, groundClearance: .6, far: 940,
  length: touchdown + APOSTLE_DIVE.emergeAt, out: APOSTLE_DIVE.walkSeconds,
  shots: [
    follow("approach", 0, entry, tip, 65, 69),
    follow("launch", .51, tip, bank, 69, 69),
    follow("formation", .98, bank, plunge, 69, 76),
    follow("rush", touchdown - .8, plunge, flare, 76, 81),
    follow("landing", touchdown, flare, portrait, 81, 43),
    follow("heave", touchdown + .73, portrait, [0, 1.95, 3.58], 43, 55),
  ],
  steady: [follow("approach", 0, [.8, 7.95, 2.8], null, 55)],
  dip: { amp: .66, decay: 7.8, rate: 22 },
  impulses: [{ t: touchdown, amp: .059, decay: 7.6 }],
};

// The reinforcement pod's cinematic camera (view/combat/reinforce-camera.js,
// engine/render/cinematic-camera.js): the shots of the Helldivers 2 reveal
// trailer (0:45-0:54) laid on this pod's fall, landing, dust, opening and
// walk-out. Only with `?reinforce-cam` (a preview / frame-strip option).
// Staging idea and timing only, nothing of the trailer's assets.
//
// Beyond the camera (`keys`) the shot has its air (`atmosphere`, engine/render/
// cinematic-atmosphere.js: fog, sun, sky, how rig actors are dressed) and its
// staging (`staging`, view/combat/reinforce-staging.js: the squad's pods falling
// beside it). From the trailer's frames (0.28 s apart, luma and shifts
// measured): the fall is a dark sky with orange pods (frames 7-10); the impact
// is a flash and a brown, rock-filled blast (15-19) with one jolt of the frame;
// the camera then stays still while brown dust fills the screen (20-28: no
// shift between frames, about 2.5 s); the light comes back slowly (luma 120 to
// 195 over 29-41) as the dust thins into a low sun behind her, with a slow push
// at the end (about 4 px a frame).
//
// Shot with virtual cameras (engine/render/virtual-camera.js, the way
// Cinemachine does): each shot follows and aims at what really moves in the
// scene: "anchor" (the pod's ground spot), "pod" (its falling body), "rider"
// (her, walking out), so the fall, the landing and the walk are the game's own
// motion and the camera only films them. Times are seconds from the pod
// appearing (its preview fall lands at 1.6; then standing: the doors
// open at 2.9, she steps out at 3.2 and walks to 4.1). at / to / lookAt are
// metres from the target (x right, y up, z in front of its doors). The trailer's
// wide shot of the squad is left out (user 2026-12-09).
//   sky     riding above the falling pod, the ground rushing up (trailer 45.5 s)
//   fall    from the ground, panning after the pod as it comes down, a beat
//           late (aim damping), through the impact and its kick (48.2 s)
//   dust    at the cloud's edge looking up into it, still (49.5 s)
//   rise    low angle up at the pod as it opens and she comes out (50.7 s)
//   pose    eased onto her, riding with her to a stop, looked up at (52.5 s)
export const REINFORCE_CAMERA = {
  heading: 0,
  descentSeconds: 1.6,
  out: .8, // s: the game's camera fades back over the shot's end
  hideLayers: [NAME_LABEL_LAYER], // no labels over heads in the shot
  length: 5.4,
  shots: [
    { name: "sky", t: 0, follow: "pod", at: [2.2, 5.5, 7.5], look: "pod", lookAt: [0, -1.5, 0], damping: .18, fov: 40, noise: .03 },
    { name: "fall", t: .7, blend: 1, at: [4, 1.1, 13.5], to: [3.8, 1, 11.6], look: "pod", lookAt: [0, 1.2, 0], aimDamping: .09, fov: 38, fovTo: 52, noise: .015 },
    { name: "dust", t: 2.15, blend: .5, at: [2.3, .6, 5], to: [1.6, .45, 3.9], lookAt: [0, 2.6, 0], fov: 62, noise: .02 },
    { name: "rise", t: 2.75, blend: .7, at: [-.4, .2, 3.4], to: [-.6, .2, 3.8], look: "rider", lookAt: [0, 1, 0], aimDamping: .25, fov: 50, noise: .01 },
    { name: "pose", t: 3.9, blend: .9, follow: "rider", at: [-.8, .15, 2.3], to: [-.9, .15, 2.5], look: "rider", lookAt: [0, 1.05, 0], damping: .35, aimDamping: .2, fov: 46, noise: .008 },
  ],
  // The landing kicks the camera once (the trailer's one jolt), the doors a little.
  impulses: [{ t: 1.6, amp: .22, decay: 5 }, { t: 2.9, amp: .015, decay: 9 }],
  // Colours are as shown (sRGB). A channel a key leaves out keeps the key before's.
  atmosphere: {
    ground: { size: 260, shadow: .5 },
    sun: [.22, .2, -1], // toward the sun: low, behind her (the camera looks to -z), a little to the right
    keys: [
      { t: 0, fogC: [.04, .04, .08], fogNear: 40, fogFar: 260, sunC: [1, .6, .3], sunK: .1, ambK: .25, exposure: .8,
        skyTop: [.015, .02, .05], skyMid: [.07, .07, .12], skyLow: [.45, .26, .16], glare: 0, haze: 0,
        rigTint: [1, 1, 1], rimC: [1, .72, .4], rimK: 0, rigFogK: 0, groundC: [.1, .08, .07], wall: 0, eyeGlow: 0, rigFogFar: 260 },
      // Down to the ground (the "fall" shot, blended from the sky; user 2026-12-09: no jumpy cuts): a desert evening sky, the pods coming down out of it.
      { t: .75 },
      { t: 1.3, rigFogFar: 160, fogC: [.85, .6, .4], fogNear: 20, fogFar: 160, sunC: [1, .72, .4], sunK: 1.3, ambK: .6, exposure: 1,
        skyTop: [.34, .4, .72], skyMid: [.82, .62, .62], skyLow: [.95, .68, .42], glare: 1.4, haze: .15, groundC: [.62, .45, .3], wall: .85 },
      { t: 1.45 },
      // The blast: a flash and a brown air the whole picture is made of.
      { t: 1.6, rigFogFar: 9, groundC: [.55, .38, .24], fogC: [.75, .5, .28], fogNear: 0, fogFar: 9, sunC: [1, .75, .45], sunK: .5, ambK: 1.1, exposure: 1.25,
        skyTop: [.55, .55, .62], skyMid: [.85, .6, .38], skyLow: [.9, .6, .3], glare: .5, haze: .75 },
      { t: 2.1, eyeGlow: 1, rigFogK: 1, rigFogFar: 3, fogC: [.7, .46, .25], fogNear: 0, fogFar: 12, sunK: .35, ambK: .9, exposure: 1.1, haze: .9 },
      { t: 2.8, rigFogFar: 3, fogC: [.47, .31, .17], fogNear: 0, fogFar: 8, sunK: .2, ambK: .8, exposure: 1, haze: 1 },
      // In the thick dust she is dust-coloured like the rest (rigFogK 1 from 3 m) and only her eyes shine (eyeGlow).
      // The dust thins into a low sun behind her: a bright edge round her; she is not
      // darkened (user 2026-12-09: in the dust only her eyes change).
      { t: 3.3, fogC: [.7, .46, .26], fogNear: 1, fogFar: 22, sunC: [1, .72, .4], sunK: 1.1, ambK: .45, exposure: 1, wall: .5,
        skyTop: [.4, .42, .68], skyMid: [.9, .62, .5], skyLow: [1, .7, .4], glare: 1.2, haze: .75,
        rimK: 2.6, rigFogK: .6, groundC: [.55, .38, .24], eyeGlow: 1, rigFogFar: 22 },
      { t: 3.9, rigFogFar: 35, fogC: [.82, .57, .35], fogNear: 3, fogFar: 35, sunK: 1.6, ambK: .42, glare: 1.8, haze: .5, rimK: 2.8, rigFogK: .45 },
      { t: 4.4, eyeGlow: 0, rigFogFar: 55, fogC: [.85, .6, .4], fogNear: 6, fogFar: 55, haze: .35, glare: 2, rigFogK: .35 },
      { t: 5.3 },
    ],
  },
  // The squad's other pods fall out of the same sky (their ground spot, metres
  // from the pod, and the second they land).
  staging: {
    decoys: [
      { at: [8, -5], land: 1.35, tilt: .06 },
      { at: [-7, -8], land: 1.75, tilt: -.05 },
      { at: [3, -15], land: 1.15, tilt: .04 },
      { at: [-13, 3], land: 2.05, tilt: -.07 },
      { at: [14, 4], land: 1.9, tilt: .05 },
    ],
  },
};
