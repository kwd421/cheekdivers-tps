import { packed } from "../pack.js";
import facesArt from "../../../assets/props/hellpod/hellpod-faces.png";
import { SUPPORT_POD } from "../combat/support-pod.js";

// The support delivery pod (view/combat/support-deliveries-view.js): a
// refrigerator GLB (model-props id) that falls, stands, then opens its doors
// and drawers. Lengths are in the model's own metres (1 m tall), times scale.
// faces: one picture, three rows top to bottom, shown on the recessed screen.
export const HELLPOD = packed("media", "hellpod", {
  model: "hellpod",
  scale: 1.6,
  // Motion (the animation principles, user 2026-12-07): stretched as it
  // falls, squashed on landing and springing back (volume kept: width
  // 1/sqrt(height)); a breath in (anticipation) just before it opens, then
  // the doors fly wide past their stop and settle (springs, never linear),
  // the right door and the drawers a beat after (overlap); the packs come
  // out on arcs, spinning, and squash where they land.
  // Times: content/combat/support-pod.js (the rules wait for them).
  openDelay: SUPPORT_POD.opensAt, openCue: "hellpod:open",
  fallStretch: .2, land: { squash: .4, decay: 9, rate: 26 }, breath: { lead: .14, squash: .06 },
  pop: { stretch: .18, decay: 8, rate: 22 },
  doorAngle: 150 * Math.PI / 180, doorSpring: { decay: 8, rate: 12 }, doorLag: [0, .06],
  drawerOut: .14, drawerLag: .1, drawerSpring: { decay: 10, rate: 16 },
  // Packs fly out of its open front (model metres), `arc` m over the straight line.
  packFrom: [0, .45, .22], packArc: 1.1, packSpin: 2, packLand: { squash: .3, decay: 10, rate: 30 },
  // Hinges on the front corners; each door carries its handle, each drawer its pull.
  doors: [
    { hinge: [-.27, 0, .162], turn: -1, parts: ["door_left", "handle_left"] },
    { hinge: [.27, 0, .162], turn: 1, parts: ["door_right", "handle_right"] },
  ],
  drawers: [["drawer_left", "drawer_handle_left"], ["drawer_right", "drawer_handle_right"]],
  screen: { at: [0, .867, .126], size: [.454, .172] },
  // Where the blast's stars burst out as it opens (model metres, its front).
  sparkleAt: [0, .5, .3],
  facesArt, faceRows: 3,
  faces: { landed: 0, taken: 1, falling: 2 },
});
