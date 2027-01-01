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

// The outdoor takes keep the recorded reflections after the mechanism
// settles. Indoor takes feed the room. Both use a single voice per shot.
const cuts = (duration, ...offsets) => offsets.map(offset => ({url:reports, sampleRate:32000, offset, duration}));
export const GUN_SOUNDS = {
  "apple:out": APPLE_SHOTS, "apple:in": APPLE_SHOTS,
  "pistol:out": cuts(1.65, 0.0, 1.694, 3.388),
  "pistol:in": cuts(0.261, 5.082, 5.387, 5.692),
  "smg:out": cuts(1.4, 5.997, 7.441, 8.885),
  "smg:in": cuts(0.185, 10.329, 10.558, 10.787),
  "carbine:out": cuts(2.18, 11.016, 13.24, 15.464),
  "carbine:in": cuts(0.29, 17.688, 18.022, 18.356),
  "marksman:out": cuts(1.91, 18.69, 20.644, 22.598),
  "marksman:in": cuts(0.438, 24.552, 25.034, 25.516),
  "shotgun:out": cuts(2.04, 25.998, 28.082, 30.166),
  "shotgun:in": cuts(0.41, 32.25, 32.704, 33.158),
  "pistol:reload-start": cuts(0.418, 33.612, 34.074),
  "pistol:reload-seat": cuts(0.401, 34.536),
  "carbine:reload-start": cuts(0.466, 34.981),
  "carbine:reload-seat": cuts(0.788, 35.491),
  "smg:reload-start": cuts(0.466, 36.323),
  "smg:reload-seat": cuts(0.788, 36.833),
  "marksman:reload-start": cuts(0.466, 37.665),
  "marksman:reload-seat": cuts(0.788, 38.175),
  "shotgun:reload-seat": cuts(0.362, 39.007),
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

// Separate rifle and SMG recordings share one rapid-fire energy budget.
export function shotGroup(name) {
  return GUN_SOUNDS[name === "smg:out" ? "carbine:out" : name === "smg:in" ? "carbine:in" : name];
}
