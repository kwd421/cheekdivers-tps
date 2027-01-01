import reports from "../../../assets/guns/field-arms.mp3";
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

// Field recordings edited offline. Each set combines the strike, mechanism
// and its surroundings at source, so even a burst uses one voice per shot.
const cuts = (duration, ...offsets) => offsets.map(offset => ({url:reports, sampleRate:32000, offset, duration}));
export const GUN_SOUNDS = {
  "apple:out": APPLE_SHOTS, "apple:in": APPLE_SHOTS,
  "pistol:out": cuts(0.73, 0.0, 0.774, 1.548),
  "pistol:in": cuts(0.261, 2.322, 2.627, 2.932),
  "smg:out": cuts(0.56, 3.237, 3.841, 4.445),
  "smg:in": cuts(0.185, 5.049, 5.278, 5.507),
  "carbine:out": cuts(0.936, 5.736, 6.716, 7.696),
  "carbine:in": cuts(0.29, 8.676, 9.01, 9.344),
  "marksman:out": cuts(1.364, 9.678, 11.086, 12.494),
  "marksman:in": cuts(0.438, 13.902, 14.384, 14.866),
  "shotgun:out": cuts(1.12, 15.348, 16.512, 17.676),
  "shotgun:in": cuts(0.41, 18.84, 19.294, 19.748),
  "pistol:reload-start": cuts(0.418, 20.202, 20.664),
  "pistol:reload-seat": cuts(0.401, 21.126),
  "carbine:reload-start": cuts(0.466, 21.571),
  "carbine:reload-seat": cuts(0.788, 22.081),
  "smg:reload-start": cuts(0.466, 22.913),
  "smg:reload-seat": cuts(0.788, 23.423),
  "marksman:reload-start": cuts(0.466, 24.255),
  "marksman:reload-seat": cuts(0.788, 24.765),
  "shotgun:reload-seat": cuts(0.362, 25.597),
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
