import { fieldRoster } from "../ai/spawn-model-pool.js";
import { packed } from "../../content/pack.js";
import { createChibiAppearance, BUTTER_ACTOR_PROFILE, COMMON } from "./butter-appearance.js";
import { preloadSkin } from "./chibi-skins.js";
import { RENEWA_FIT } from "../../content/games/body-fits.js";
import butterURL from "../../../assets/characters/butter.glb";
import renewaURL from "../../../assets/characters/renewa.glb";
import { stowPlace } from "./weapon-stow.js";
import { preloadRigSkin, rigSkinReady } from "./rig-skin.js";
import { UROS_FILES } from "./uros-files.js";
import { GLB_EYES, RIG_FACES, RIG_LIGHT, RIG_EXPRESSION as expression, requireRigLook } from "../../content/actors/rig-faces.js";
import { createElfAppearance, elvesReady, elfSkinForWeapon, ELF_SKIN_VARIANTS } from "./elf-appearance.js";
import { createScarecrowAppearance } from "./scarecrow-appearance.js";
import { riggedAppearance } from "./rigged-appearance.js";
import { greyAppearance, greyAppearances } from "./grey-appearance.js";
import { flagMaterial } from "./media.js";
import { GREY_MODELS } from "../../content/actors/grey-models.js";
import { MACHINE_SKINS } from "../../content/actors/grey-machine.js";
import { ENEMY_BODIES } from "../../content/actors/simulation-body.js";
import groundDroneURL from "../../../assets/drones/ground-drone-v3.glb";
import airDroneURL from "../../../assets/drones/air-drone-v4.glb";
import { AIR_DRONE_FALL } from "../../content/anim/drone-fall.js";

// Uros (Trickcal; user 2026-12-12, a trial): her dressed demo rig (REEDLINE-작업파일/models/uros/hair-new/
// demo-u2/rig_fs.json through game-rig/rerig.mjs, packed by tools/rig/pack-rig.mjs into rig_fs.json + rig_fs.bin; shipped, user 2026-12-17) drawn on the common body's bones and
// clips moved onto her joints (rig-skin.js, rig-dress.js). scale: her soles to her head's top (0.866 rig m,
// hair not counted, as the bald common body) made the common body's 1.5 m; floor: her soles 0.514 rig m under
// the rig's origin. Leave a little room for the wide cuffs at the waist in the unarmed pose.
// A long gun under the hair. Let its butt follow the forward curve of
// the shoulder and its muzzle point down along the far side of the robe.
const acrossBack = (side, z, bone = "Chest", y = .728) => stowPlace([side * .058, y, z], [
  [[1, 0, 0], Math.PI / 2], [[0, 1, 0], -side * Math.PI / 2], [[0, 0, 1], -side * .744],
  [[0, 1, 0], -side * .164], [[1, 0, 0], -.068],
], bone);
const urosFace = RIG_FACES["uros/rig_fs"];
const UROS = Object.freeze({ url: UROS_FILES.bin, name: "Uros", idleArmSplay: 1.08, armDrop: .84, backInset:.064,
  aim: urosFace.aim,
  stowPlaces: Object.freeze({ back: acrossBack(-1, -.14), back2: acrossBack(1, -.189) }),
  dress: Object.freeze({ rig: UROS_FILES.rig, bin: UROS_FILES.bin, textures: UROS_FILES.textures, skeleton: COMMON,
    closedInk: [.37,.105,.145], // closed-eye smile, on the existing silvery lash
    atlas: ["usocket", "ufill", "ubrow", "ubt", "uline2"],
    collarFit: { parts: ["robe", "tasselL", "tasselR", "sleeveL", "sleeveR", "lining1", "lining-1"],
      height: [-.225, .015], front: [.01, .147], width: [.045, .163], inset: .041 },
    // The armhole and the upper sleeve share the arm joints. Only the
    // hanging fabric follows the forearm drapes and loose strands.
    cuffFit: { names: ["Drape_fore_L", "Drape_fore_R"], fixed: ["Drape_arm_L", "Drape_arm_R"],
      trail: { back: [.035, .115], low: .09, drop: .024, out: .019, forward: .015, gather: .2 },
      sag: [[-60, 0], [-33, .059], [-12, .076], [8, .066], [57, .029]],
      slide: [[-62, 1], [-33, .58], [-9, .43], [12, .43], [48, .64]] },
    // Allow the hair to fall over the sling with the existing back collider.
    capsuleFit: [{ name: "blades", a: [-.12, -.03, -.017], b: [.12, -.03, -.017], radius: .084 }],
    contactShade: { bone: "Head", parts: ["body", "robe", "sleeveL", "sleeveR"],
      at: [0, .176, .04], radius: [.187, .149, .174], tint: [.949, .876, .858] },
    press: urosFace.press, headFit: urosFace.headFit,
    cheeks: { parts: urosFace.press.parts, centre: [0, .079, .04], radius: .185 },
    eyes: { parts: ["iris1", "iris-1"], spots: [[.445, .498, .021], [.532, .459, .011]],
      horizontal: .029, vertical: .022, hurtY: -.042, ...expression },
    // Painted fabric maps only. Gold thread runs within these same maps.
    brocade: ["robe", "furi", "skirt", "tassel"],
    hems: { names: ["RobeFL", "RobeFR", "RobeBL", "RobeBR"],
      wind: { from: 3, drag: 4.5, lift: 4.6, part: 4.2 } },
    seams: [
      // Let the web between thumb and index unfold over the back of the grip.
      { parts: ["body"], passes: 2, blend: .55,
        joints: ["RightHandThumb1", "RightHandThumb2", "RightHandThumb3", "LeftHandThumb1", "LeftHandThumb2", "LeftHandThumb3"] },
      { parts: ["skirt"], passes: 5, blend: .68 },
      // Soften the printed panel below the elbow, keeping the wrist rim fixed.
      { parts: ["sleeveL", "sleeveR", "lining1", "lining-1"], passes: 2, blend: .6,
        joints: ["Drape_fore_L", "Drape_fore_R"] },
    ],
    // The four strips of each sleeve share one cuff. Keep neighbouring
    // strips together as a fold slides across the knees or touches ground.
    strands: ["L", "R"].map(side => ({ names: [0, 1, 2, 3].map(i => "Sleeve" + side + i + "_"),
      share: .58, spread: 1.24, own: .65, spring: { st: .28, dr: .6 } })),
    batches: [["sleeveL", "sleeveR"], ["tasselL", "tasselR"],
      ["lash1", "lash-1", "lower1", "lower-1", "crease1", "crease-1"],
      ["brow1", "brow-1", "lid1", "lid-1", "socket1", "socket-1"],
      ...["wall", "iris", "shade", "blush", "ear", "lining"].map(k => [k + "1", k + "-1"])],
    scale: urosFace.scale, floor: 0.514, skin: Object.freeze(["body", "head", "hair"]), light: RIG_LIGHT }) });
// All playable rigs use the same expression clock, surface shader and hit profile.
function rigPlayer(look) {
  requireRigLook(look);
  if (!look.dress) return { bodyProfile: BUTTER_ACTOR_PROFILE,
    preload: [() => preloadSkin(look.url, look.lodRange, look)],
    appearanceFactory: input => createChibiAppearance(input, look) };
  return { bodyProfile: BUTTER_ACTOR_PROFILE, preload: [() => preloadRigSkin(look)],
    appearanceFactory: (input) => createChibiAppearance(input, rigSkinReady(look) ? look : look.dress.skeleton) };
}

export const ENEMY_APPEARANCES = packed("appearances", "enemies", {
  // Grey placeholder models of every faction (content/actors/grey-models.js).
  ...greyAppearances(GREY_MODELS, ENEMY_BODIES, MACHINE_SKINS, flagMaterial),
  r41: greyAppearance("r41", GREY_MODELS.carrier, ENEMY_BODIES.r41, MACHINE_SKINS.carrier, flagMaterial),
  layze: { appearanceFactory: createElfAppearance, bodyProfile: ENEMY_BODIES.layze, preload: [elvesReady] },
  taida: { appearanceFactory: createElfAppearance, bodyProfile: ENEMY_BODIES.taida, preload: [elvesReady] },
  taidaCaller: { appearanceFactory: createElfAppearance, bodyProfile: ENEMY_BODIES.taidaCaller, preload: [elvesReady] },
  allet: { appearanceFactory: createElfAppearance, bodyProfile: ENEMY_BODIES.allet, preload: [elvesReady] },
  scarecrow: { appearanceFactory: createScarecrowAppearance, bodyProfile: createScarecrowAppearance.actorProfile },
  groundDrone: riggedAppearance({
    url: groundDroneURL, bodyProfile: ENEMY_BODIES.groundDrone, charredMetal: true,
    poses: { walk: "walk" },
    triggers: { fire: { clip: "shoot" }, fall: { clip: "death", hold: true }, melee: { recover: .37 } },
    jump: { body: "body", front: ["hip_FL", "hip_FR"], rear: ["hip_BL", "hip_BR"] },
    muzzleBones: ["barrel"], tells: ["rush"],
  }),
  airDrone: riggedAppearance({
    url: airDroneURL, bodyProfile: ENEMY_BODIES.airDrone, charredMetal: true,
    poses: { idle: "hover" },
    triggers: {
      fire: [{ clip: "shoot_L" }, { clip: "shoot_R" }],
      fall: { clip: "death", hold: true, ragdoll: true, drop: { height: ENEMY_BODIES.airDrone.deathPose.landing, landAt: 1.2 } },
    },
    fall: AIR_DRONE_FALL,
    muzzleBones: ["gun_L", "gun_R"],
    lodRange: [0.068, 0.105],
    // Its ram's windup (field-combat.js FIELD_DRONE windupTell).
    tells: ["dive"],
  }),
});
const sharedBody = { clipSource: COMMON, armDrop: COMMON.armDrop, eyes: GLB_EYES, lodRange: [.075, .116],
  stowPlaces: { back: acrossBack(-1, -.18, "Hips"), back2: acrossBack(1, -.2, "Hips") } };
export const PLAYER_APPEARANCES = packed("appearances", "players", {
  uros: rigPlayer(UROS),
  butter: rigPlayer({ ...sharedBody, name: "Butter", url: butterURL, idleArmSplay: .7,
    rigFace: { at: [0, -.017], y: 1.2, r: [.31, .30] } }),
  renewa: rigPlayer({ ...sharedBody, name: "Renewa", url: renewaURL, idleArmSplay: .68, backInset: .108, bodyFit: RENEWA_FIT,
    offset: [0, .007, 0], rigFace: { at: [0, -.009], y: 1.26, r: [.27, .26] } }),
});
export const PLAYER_APPEARANCE = PLAYER_APPEARANCES.uros;
export const playerAppearance = (game, id) => Object.hasOwn(PLAYER_APPEARANCES, id)
  ? PLAYER_APPEARANCES[id] : PLAYER_APPEARANCES[game?.player] ?? PLAYER_APPEARANCE;
export const ENEMY_APPEARANCE = packed("appearances", "enemy", {
  appearanceFactory: createElfAppearance, bodyProfile: createElfAppearance.actorProfile,
  preload: [elvesReady],
  spawnPoolKey: elfSkinForWeapon,
  spawnPoolVariants: ELF_SKIN_VARIANTS,
});
const allEnemies = [...ENEMY_APPEARANCE.preload, ...Object.values(ENEMY_APPEARANCES).flatMap(record => record.preload || [])];
export const APPEARANCE_PRELOADS = packed("appearances", "preload", {
  player: PLAYER_APPEARANCE.preload,
  raid: allEnemies,
});

// Pack loaders may depend on the registration order. The built-in field
// skins are independent and can be fetched together.
export function raidPreloads(map, player) {
  const { player: common, raid } = APPEARANCE_PRELOADS;
  const roster = raid === allEnemies && fieldRoster(map);
  const party = Array.isArray(player) ? [...new Set(player)].flatMap(look => look.preload) : player.preload;
  if (!roster) return { loads: [...common, ...party, ...raid], inOrder: true };
  const loads = new Set([...common, ...party]);
  for (const look of roster.looks) {
    for (const load of (ENEMY_APPEARANCES[look] || ENEMY_APPEARANCE).preload || []) loads.add(load);
  }
  return { loads: [...loads], inOrder: false, roster };
}
