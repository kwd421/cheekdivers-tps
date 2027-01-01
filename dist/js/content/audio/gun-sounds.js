import pistolOut from "../../../assets/guns/pistol-out.mp3";
import pistolIn from "../../../assets/guns/pistol-in.mp3";
import carbineOut from "../../../assets/guns/carbine-out.mp3";
import carbineIn from "../../../assets/guns/carbine-in.mp3";
import marksmanOut from "../../../assets/guns/marksman-out.mp3";
import marksmanIn from "../../../assets/guns/marksman-in.mp3";
import shotgunOut from "../../../assets/guns/shotgun-out.mp3";
import shotgunIn from "../../../assets/guns/shotgun-in.mp3";
import pistolReload1 from "../../../assets/guns/pistol-reload-1.mp3";
import pistolReload2 from "../../../assets/guns/pistol-reload-2.mp3";
import pistolSeat from "../../../assets/guns/pistol-seat.mp3";
import carbineReload from "../../../assets/guns/carbine-reload.mp3";
import carbineSeat from "../../../assets/guns/carbine-seat.mp3";
import marksmanReload from "../../../assets/guns/marksman-reload.mp3";
import marksmanSeat from "../../../assets/guns/marksman-seat.mp3";
import shotgunSeat from "../../../assets/guns/shotgun-seat.mp3";
import dry from "../../../assets/guns/dry.mp3";
import slingshotDraw1 from "../../../assets/guns/slingshot-draw-1.mp3";
import slingshotDraw2 from "../../../assets/guns/slingshot-draw-2.mp3";
import slingshotDraw3 from "../../../assets/guns/slingshot-draw-3.mp3";
import slingshotShot1 from "../../../assets/guns/slingshot-shot-1.mp3";
import slingshotShot2 from "../../../assets/guns/slingshot-shot-2.mp3";
import slingshotShot3 from "../../../assets/guns/slingshot-shot-3.mp3";
import orchard from "../../../assets/sfx/orchard.mp3";
const APPLE_SHOTS = [.8, 1.32, 1.84].map(offset => ({url:orchard, sampleRate:32000, offset, duration:.477}));
const SLINGSHOT_SHOTS = [slingshotShot1, slingshotShot2, slingshotShot3];
import cannaCannonOut from "../../../assets/guns/canna-cannon-out.mp3";

// Shared takes are one report for the overlap mix, even across weapon names.
// Leave a short run-in so the crack precedes a close-range contact cue.
const CARBINE_OUT = [{ url: carbineOut, offset: .020 }], CARBINE_IN = [{ url: carbineIn, offset: .020 }];

// Recorded gun sounds (Snake's Authentic Gun Sounds 1 and 2, F8 Studios;
// free for commercial use; assets/guns/LICENSE.txt), single shots. By the
// user's pick (2026-10-28): pistol 9mm, carbine 5.56, marksman 7.62x39,
// shotgun 7.62x54R. "-out" is the full outdoor recording (its own echo),
// "-in" the isolated shot for indoors (the room reverb adds the space).
// Sets are named "<kind>:<event>"; WorldAudio falls back to its synth for
// any it lacks (the grenade's pin).
export const GUN_SOUNDS = {
  "apple:out": APPLE_SHOTS, "apple:in": APPLE_SHOTS,
  "pistol:out": [pistolOut], "pistol:in": [pistolIn],
  "carbine:out": CARBINE_OUT, "carbine:in": CARBINE_IN,
  "smg:out": CARBINE_OUT, "smg:in": CARBINE_IN,
  "marksman:out": [{ url: marksmanOut, offset: .006 }], "marksman:in": [{ url: marksmanIn, offset: .006 }],
  "shotgun:out": [{ url: shotgunOut, offset: .011 }], "shotgun:in": [{ url: shotgunIn, offset: .011 }],
  "pistol:reload-start": [pistolReload1, pistolReload2], "pistol:reload-seat": [pistolSeat],
  "carbine:reload-start": [carbineReload], "carbine:reload-seat": [carbineSeat],
  "smg:reload-start": [carbineReload], "smg:reload-seat": [carbineSeat],
  "marksman:reload-start": [marksmanReload], "marksman:reload-seat": [marksmanSeat],
  "shotgun:reload-seat": [shotgunSeat],
  // The slingshot: a bow recording cut into its pull ("draw", as the draw
  // starts; each pull timed to the 0.75 s draw, pitch kept) and release (user, 2026-11-07; CC BY 4.0, LICENSE.txt). Dry, so
  // indoors and out alike.
  "slingshot:draw": [slingshotDraw1, slingshotDraw2, slingshotDraw3],
  "slingshot:out": SLINGSHOT_SHOTS, "slingshot:in": SLINGSHOT_SHOTS,
  // Canna's cannon (a gun's own set, before its family's): GaryQ's "Tank fire
  // Mixed" (freesound 127845, CC0), its first 1.5 s (user 2026-11-28); its
  // own echo, so indoors and out alike. Reload and dry fire stay the marksman's.
  "cannaCannon:out": [cannaCannonOut], "cannaCannon:in": [cannaCannonOut],
  // Dry fire: the pack's 9mm Pistol Dry Fire as it came, unprocessed.
  "pistol:empty": [dry], "carbine:empty": [dry], "smg:empty": [dry], "marksman:empty": [dry], "shotgun:empty": [dry],
};
