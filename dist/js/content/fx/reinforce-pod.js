import { HELLPOD } from "./hellpod.js";
import { REINFORCE_DROP, REINFORCE_POD } from "../combat/support-pod.js";

// The reinforcement pod's look (content/calls.js `reinforce`; view
// view/combat/support-deliveries-view.js): the supply pod's fridge without
// drawers, its doors down to the floor (model-props id fridgeDoor). Same
// motion data (fall stretch, landing squash, door springs); it opens when the
// rules say (content/combat/support-pod.js REINFORCE_POD) and has no packs.
// The rider is whoever was downed: the player's own model steps out of it.
export const REINFORCE_LOOK = {
  ...HELLPOD,
  model: "fridgeDoor",
  // Big enough to hold her (seen close, she is about 1.3 m with the gun forward): her head and gun stay
  // inside it while the doors are shut.
  scale: 1.9,
  openDelay: REINFORCE_POD.opensAt,
  drop: REINFORCE_DROP,
  fallStretch: .28, land: { squash: .62, decay: 10, rate: 31 },
  drawers: [],
};
// Pod looks by a call's `pod` (the supply pod when it names none).
export const POD_LOOKS = { supply: HELLPOD, reinforce: REINFORCE_LOOK };

// Rim and comet colours sampled from the supplied landing still (1000120640)
// and four trails in the dive clip. No frames or cut-outs go in the build.
export const APOSTLE_LOOK = {
  seat: "launchSeat",
  fall: { entry: 84, acceleration: 24, forward: 30 }, // m/s, m/s², m/s
  rim: [0x603530, 0xc6a483, 0xd9bfa0],
  trails: [0xfdc467, 0x5b64fb, 0x62baf3, 0x8182f3],
};
