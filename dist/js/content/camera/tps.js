import { CROUCH_DROP } from "../combat/drawn-body.js";

// Third-person (over-the-shoulder) camera numbers (docs/tps-camera.md).
// The rig is Cinemachine's Third Person Follow: origin (the feet + pivot) →
// shoulder (to one side and up, turning with the yaw) → hand (armLength above
// the shoulder, turning with the pitch) → the camera `distance` behind the hand,
// looking at it. Framed for Uros (1.5 m soles to crown, her hair 0.42 m to each
// side of her as the camera sees it, 2026-12-17): the hand (the screen's middle)
// 0.25 m over her crown (her head under the crosshair's line, not up to it: her
// hair is a big white mass, a helmet's head is small), so far to the side that her hair's edge stays a sixth of
// the half screen off the crosshair at the hip and over a quarter aiming, her
// middle a third of the way in at the hip, a quarter aiming (Helldivers 2's
// framing); 3.7 m back she is 0.4 of the screen's height, 3.0 m back aiming (and
// narrower) two thirds of it. (12-07's 0.6 / 3.0 / 2.0, for the smaller common
// body, had her hair over the crosshair's left and a third of the screen.)
export const TPS_CAMERA = Object.freeze({
  pivot: 0.9,          // m above the feet: the rig's origin
  crouchDrop: CROUCH_DROP, // sight line tracks the full change in stance
  crouchFrame: .15,    // m of that change left visible in the free camera
  proneDrop: 0.7,      // m it is lower while she lies (a dive's pose.lie 0..1, HD2's prone camera low by her)
  shoulder: 1.0,        // m to the side (times the side, +1 right)
  shoulderUp: 0.6,     // m up from the pivot
  armLength: 0.25,     // m from the shoulder to the hand (looked at)
  // Centre on the fallen player at this height, pulling back the extra metres.
  fall: Object.freeze({ height: .5, back: 1, pitch: 24, ease: .85, high: 82, rise: .125, follow: .045, turn: 165, shift: 1.25 }),
  gesture: Object.freeze({ height: .69, halfFrame: 1.56, ease: .13 }),
  distance: 3.7,        // m behind the hand
  fov: 55,              // vertical degrees
  // Aiming down the sights (Helldivers 2: the camera closes on the shoulder).
  adsDistance: 3.0, adsFov: 42,
  // s: the spring (smoothDamp) the camera's own closing-in goes by, in as
  // the gun's aim rises and out as it falls: it starts and ends softly and
  // is there in about 0.4 s whatever the gun (Helldivers 2: 0.35-0.4 s in,
  // 0.45 s out, user's captures 2026-12-12). The gun's own aim (its spread)
  // still takes the gun's adsSeconds.
  adsEase: 0.16,
  // A sprint: so much farther back, by a spring of sprintEase s (Helldivers 2
  // shows her smaller while she sprints).
  sprintDistance: 0.5, sprintEase: 0.2,
  pitchMin: -70, pitchMax: 75, // degrees (negative: camera below, looking up; 75 down: a foe at her feet is aimed at from the high rig)
  startPitch: 12,
  sensitivity: 1,       // times radiansPerCount
  // s: the origin's catch-up time constant (she gets ahead of the camera as
  // she starts to run: 0.09 s of her speed, 0.4-0.5 m at a sprint); aiming it keeps to her (adsFollow).
  follow: 0.09, adsFollow: 0.04,
  // Collision (Cinemachine Camera Radius, Damping Into/From Collision).
  // The radius is kept from walls and from the drawn ground alike.
  radius: 0.18, dampingFrom: 0.35, minDistance: 0.35,
  // Ground between the camera and her (a crest the arm passes over) may hide
  // her up to bodySeen m above her feet (her knees); past that the arm comes
  // in along its own line, eased by dampingInto s, until she shows.
  bodySeen: 0.35, dampingInto: 0.12,
  // From behind the shoulder. Cover the longest shot (125 m from the
  // muzzle), the extended camera arm and the length of the gun.
  aimReach: 135,
  shoulderKey: "KeyE",
  // How the shown body turns to the rules' yaw (view/actors/player-view.js):
  // the rules turn at once when she engages (the first shot, a click; a move's
  // turn they ease themselves, player-controller.js look), the picture
  // eases in and out of the turn (a critically damped spring, Unity's
  // SmoothDampAngle: `time` s is its smoothTime, about 5% of the turn left
  // after 2.4 times it). Measured on Helldivers 2 (user's captures 2026-12-12):
  // a half turn while running takes about 0.5 s, turning to aim about 0.25 s.
  // aimTime: while she faces the camera's way (a mouse button held: firing,
  // aiming, a throw; rules/actors/player-controller.js facingCamera): the
  // gun must be on the shot's line soon.
  turn: Object.freeze({ time: 0.16, aimTime: 0.08 }),
  // The mouse: radians a count at sensitivity 1 and the hip fov (the same
  // turn on any window size or frame rate; ADS turns slower by its fov).
  // 0.000964 = tan(27.5 deg) / 540: what the old pointer-angle rule gave at 1080p.
  radiansPerCount: 0.000964,
  // Plain browser pointer lock. 1x is about 0.12 degrees per mouse unit.
  directRadiansPerUnit: 0.0021,
  // Clear foreground, half haze at 96 m. Tall ridges in the middle
  // distance hold their shape while the far rim fades into the sky.
  air: { fog: [12, 180], heightFog: [0, 0.023, 0.29], sky: { rise: 0.34, deepen: 0.57, glow: [0.36, 8], tint: [0.82, 0.84, 0.98] } },
  // No health bars over heads, the enemies' included (user 2026-12-11).
  overheadBars: false,
  // At the wheel (view/game/tps-camera.js ride): pulled out to the vehicle's
  // size (user 2026-12-19; trial, from how third-person driving games frame
  // a car; "a bit" farther than on foot: 1.4 times its length behind left
  // the truck a speck in the wide view). It looks at the vehicle's middle
  // `look` of its height up, from as far behind as leaves its width (w, the
  // mirrors' span: the drawn back about 0.85 of it) `fill` of the screen's
  // width at rest (the back a third) (with this view's fov and the window's shape:
  // the truck 4.9 m behind, the car at the minimum) and `up` times its
  // length above (2.3..2.5 m for the cars), never under minBack / minUp m (a small
  // mount); `fov` degrees wider than on foot and up to `speedFov` more
  // at its top speed, `speedBack` farther, both eased by `speedEase` s. The
  // mouse looks round freely. Follow changes of course only within
  // trackAngle degrees of the road. Ground or walls between pull
  // it in at once and let it out slowly (the rig's collision), to minReach
  // m at least. `follow` s: soften vertical motion over uneven ground.
  vehicle: Object.freeze({
    look: 0.77, fill: 0.38, up: 0.48, minBack: 4.5, minUp: 2, minReach: 3,
    fov: 7, speedFov: 14, speedBack: 0.10, speedEase: 0.44,
    trackAngle: 45, turnLag: .19,
    // Entry / exit in seconds. Preview a bend by up to this many metres
    // sideways at speed. Read the road slope up to slope degrees.
    seat: 0.36, lookAhead: 0.48, turnEase: 0.18, slope: 6,
    follow: 0.05,
    // Metres from the gun pivot. Leave the operator's hair and sights
    // below or beside the reticle even when looking straight ahead.
    gunnerSide: .98, gunnerUp: .74, gunnerAdsDistance: 2.65, gunnerAdsFov: 35,
  }),
});

// Draw-only recoil. Hz, damping ratio and peak input speed (rad/s).
// Keep the same force limits at all zooms and refresh rates.
export const BLAST_RESPONSE = [
  { hz: 7.45, damping: .455, limit: .87 },   // small burst
  { hz: 5.55, damping: .413, limit: 1.91 },  // grenade
  { hz: 4.31, damping: .366, limit: 2.43 },  // heavy shell
  { hz: 3.68, damping: .345, limit: 5.47 },  // shock front
];
