import { packed } from "../pack.js";
import { BUTTER_ACTOR_PROFILE } from "./butter-profile.js";
import { createCourierHitVolumes } from "./courier-hit-volumes.js";
import { SCARECROW_HEAD_ANCHOR } from "./scarecrow-profile.js";
import { standingBody } from "../combat/standing-body.js";
import { GREY_BODIES } from "./grey-models.js";
import { R41_BODY } from "./grey-machine.js";
import { drawnBody } from "../combat/drawn-body.js";
import { AEGIS } from "./weapon-builder-rules.js";

const volumes = createCourierHitVolumes({ torso: "torso", head: "head" });
const plain = list => list.map(({ node, ...v }) => ({ anchor: node, ...v }));
// The courier's drawn shape, aimed at and shot alike.
const COURIER_BODY = { ...BUTTER_ACTOR_PROFILE, handPosed: true, hitVolumes: plain(volumes) };
// Butter and ordinary enemies: bullets hit the shared standing body (two
// spheres, lower crouched; user 2026-11-06); the cursor points at the drawn shape.
// Games of exact bullets (rules/combat/ballistics.js) hit the body as drawn.
// walkOff: how far (radians) its walk may lie off its facing while it faces a
// target (rules/ai/enemy/facing.js): the chibi rig walks every way, its
// four-way clips back and to the sides (content/anim/chibi-humanoid.js GAITS)
// and its stepping legs toward the travel. A body without it turns to walk.
const standing = figure => ({ ...COURIER_BODY, walkOff: Math.PI, plantedGait: true, hitVolumes: [
  ...plain(volumes).map(volume => ({ ...volume, use: "aim" })), ...plain(standingBody("root", "flight")), ...drawnBody(figure),
] });
// The air drone's rotor pods to each side of its housing (m, its hover pose).
const AIR_DRONE_PODS = [-1, 1].map(side => ({ anchor: "root", center: [0.44 * side, 0.2, 0], radii: [0.15, 0.175, 0.25] }));
export const PLAYER_BODY = packed("bodies", "player", standing("common"));
export const ENEMY_BODY = packed("bodies", "enemy", standing("elf"));
// Allet's plate and launcher are opposite each other. Four overlapping
// ellipsoids follow the panel on the torso (at .54 m when standing).
const infantry = rigScale => ({ ...ENEMY_BODY, rigScale, radius: .43 * rigScale,
  height: 1.5 * rigScale, eyeHeight: 1.15 * rigScale });
const alletMount = [-.24, .23, .24];
const [sx, sy, sz] = alletMount.map((v, i) => v + AEGIS.at[i]);
// The protective panel spans -.670 to .444 in the supplied GLB. Its
// handle reaches back to the wielder's hand and is not a second plate.
const tilt = AEGIS.tilt, mid = -.113 * AEGIS.scale[1], span = 1.114 * AEGIS.scale[1];
export const ALLET_SHIELD = {
  center: [sx, sy + .54 + mid * Math.cos(tilt), sz + mid * Math.sin(tilt)],
  size: [.564, span * Math.cos(tilt), .096],
};
const shieldVolumes = ({ center: [x, y, z], size: [w, h, d] }) => [-1.5, -.5, .5, 1.5].map(row =>
  ({ anchor: "torso", center: [x, y - .54 + row * h / 5, z + row * h / 5 * Math.tan(tilt)],
    radii: [w / 2, h / 5, d / 2], use: "drawn", part: "shield" }));
export const ENEMY_BODIES = packed("bodies", "enemies", {
  // Grey placeholder models of every faction (content/actors/grey-models.js).
  ...GREY_BODIES,
  r41: R41_BODY,
  layze: infantry(1.16),
  taida: ENEMY_BODY,
  taidaCaller: infantry(1.08),
  allet: { ...infantry(1.5), weaponMount: { position: alletMount, rotation: [0, 0, 0] },
    hitVolumes: [...ENEMY_BODY.hitVolumes, ...shieldVolumes(ALLET_SHIELD)] },
  // The GLB is in metres. Only the housing takes hits, including when aimed at.
  groundDrone: {
    radius: 0.48, height: 0.86, eyeHeight: 0.65,
    hitVolumes: [{ anchor: "root", center: [0, 0.405, -0.015], radii: [0.285, 0.32, 0.425] }],
    fixedWeapons: [{ muzzle: [-0.016, 0.813, 0.531], breech: [0, 0.76, -0.23] }],
    deathPose: { animated: true, floorOffset: 0 },
  },
  airDrone: {
    radius: 0.49, height: 0.53, eyeHeight: 0.27, aimHeight: 0.28,
    // Rest-to-landing height measured from the rig's flight and fall poses.
    movement: { mode: "flying", clearance: 0.969 },
    hitVolumes: [
      { anchor: "root", center: [0, 0.28, 0], radii: [0.25, 0.22, 0.34] },
      // Extend bullet contact down through the standing aim plane.
      { anchor: "root", center: [0, -0.20, 0], radii: [0.25, 0.48, 0.34], use: "flight" },
      // Its two rotor pods, pointed at as the housing is.
      ...AIR_DRONE_PODS.map(pod => ({ ...pod, use: "aim" })),
      // Games of exact bullets hit it as drawn: the housing and the pods,
      // not the air under it (measured on the hover pose, 2026-12-18:
      // housing x +-.3, y 0-.53, z +-.35; pods x +-.3-.59, y .02-.37).
      { anchor: "root", center: [0, 0.265, 0], radii: [0.24, 0.265, 0.35], use: "drawn" },
      ...AIR_DRONE_PODS.map(pod => ({ ...pod, use: "drawn" })),
    ],
    fixedWeapons: [
      { muzzle: [0.054, 0.071, 0.35], breech: [0.066, 0.12, 0.01] },
      { muzzle: [-0.186, 0.058, 0.345], breech: [-0.17, 0.106, 0.008] },
    ],
    // landing: how far its death clip comes down (the rig's rest-to-landing height).
    deathPose: { animated: true, floorOffset: 0, drop: true, landing: 0.969 },
  },
  scarecrow: { headAnchor: SCARECROW_HEAD_ANCHOR, hitVolumes: plain(standingBody("root")) },
});
