import { packed, added } from "../pack.js";
import feedCrateURL from "../../../assets/props/feed-crate.glb";
import seatURL from "../../../assets/props/launch-seat.glb";
import arkURL from "../../../assets/props/bbangju-3000.glb";
import flagshipURL from "../../../assets/props/bread.glb";
import canoaURL from "../../../assets/props/canoa.glb";
import ceoURL from "../../../assets/props/ceo-drop.glb";
import markedFeedCrateURL from "../../../assets/props/field/marked-feed-crate.glb";
import anvilURL from "../../../assets/props/field/anvil.glb";
import workbenchURL from "../../../assets/props/field/workbench.glb";
import woodURL from "../../../assets/props/field/bigwood.glb";
import grandeurURL from "../../../assets/props/showcase/grandeur.glb";
import porter2URL from "../../../assets/props/field/porter2.glb";
import sentryTurretURL from "../../../assets/props/field/sentry-turret.glb";
import sandbagsURL from "../../../assets/props/sandbags.glb";
import slingshotURL from "../../../assets/weapons/butter-slingshot.glb";
import theExitURL from "../../../assets/weapons/the-exit.glb";
import polanMusketURL from "../../../assets/weapons/polan-musket.glb";
import coltCobraURL from "../../../assets/weapons/colt-cobra.glb";
import chopiAxeURL from "../../../assets/weapons/chopi-axe.glb";
import dianaAxeURL from "../../../assets/weapons/diana-axe.glb";
import cannaCannonURL from "../../../assets/weapons/canna-cannon.glb";
import r41Aegis from "../../../assets/weapons/r41-aegis-trim.glb";
import r41Bell from "../../../assets/weapons/r41-bell.glb";
import r41Helios from "../../../assets/weapons/r41-helios.glb";
import r41Kite from "../../../assets/weapons/r41-kite-original.glb";
import r41Nova from "../../../assets/weapons/r41-kite-nova.glb";
import taidaW1URL from "../../../assets/weapons/taida-w1.glb";
import taidaW2URL from "../../../assets/weapons/taida-w2.glb";
import taidaW3URL from "../../../assets/weapons/taida-w3.glb";
import taidaW4URL from "../../../assets/weapons/taida-w4.glb";
import m1911URL from "../../../assets/weapons/m1911.glb";
import ragingBullURL from "../../../assets/weapons/raging-bull.glb";
import hellpodURL from "../../../assets/props/hellpod/hellpod.glb";
import fridgeDoorURL from "../../../assets/props/hellpod/fridge-door.glb";
import eagleInterceptorURL from "../../../assets/props/eagles/eagle-interceptor.glb";
import eagleAttackerURL from "../../../assets/props/eagles/eagle-attacker.glb";
import eagleScoutURL from "../../../assets/props/eagles/eagle-scout.glb";
import { FIELD_PROPS } from "./field-props.js";
import { VEHICLES } from "./vehicles.js";
// The cab is an albedo atlas with dark blue window inserts. The 4×4
// PorterPalette runs top-down in the GLB. 6 is the load floor under
// the steel ribs, 9 the tail lamp inside its darker bezel (10).
const cab = { surface: "enamel", glaze: true };
const truckFinish = {
  "Material.001": cab, "porter2-far": cab,
  CabGlass: { surface: "glass" },
  PorterParts: { surface: "trim", palette: ["cast","cast","iron","trim",
    "rubber","rubber","cast","steel","enamel","enamel","iron","blued","rubber","steel","blued","glass"],
    // The lamp housing shares white paint with the tailgate. Separate
    // its folded lip and the white lens inside the silver reflector.
    panels: [
      ["cast", .87, .695, 1.04, -2.578, -2.55],
      ["iron", .87, .518, .703, -2.579, -2.42],
      ["glass", .56, .584, .624, -2.593, -2.589],
    ] },
};
// Friendly support. Cream enamel and coral from the mortar and bag,
// blue steel and optics from ELF 35, 22 and 37. Retain the painted head panel.
const gunFinish = {
  Mat_ArmorLight: { surface: "enamel", color: "#fdf9f2" },
  Mat_MetalMid: { surface: "steel", color: "#487392" },
  Mat_GunmetalDark: { surface: "blued", color: "#222c3d" },
  Mat_Panel: { surface: "trim" },
  Mat_AmmoBox: { surface: "cast", color: "#e7756d" },
  Mat_Candy: { surface: "enamel" },
  Mat_Wrapper: { surface: "trim" },
  Mat_LensDark: { surface: "glass", color: "#38749b" },
};
// Single painted atlases. The local Z/Y junction is where the front
// assembly meets the grip. Metal fractions of the housing and pale inlay
// differ between the silver revolver and the painted Taida weapons.
const inlaid = (z, y, housing, pale) => ({
  gun: { surface: "blued", inlay: { z, y, metal: [housing, pale] } },
});
// Measured, disconnected UV shells: [finish, |x| limit, min/max Y,
// min/max Z]. Separate cockpit, intake and exhaust shells from the large
// satin skins. Later boxes can pick out a recess inside a larger collar.
const airframe = (material, glassTint, panels) => ({ [material]: { surface: "trim", glassTint, panels } });
const BASE_MODEL_PROPS = {
  bbangju3000: { label: "빵주 3000", url: arkURL, flown: true, scale: [18,18,18] },
  breadBridge: { label: "빵주 선실", url: flagshipURL, flown: true, scale: [1,1,1],
    finish: {
      Hardware: { surface: "trim", palette: ["blued","cast","steel","enamel"] },
      Glazing: { surface: "glass" },
    } },
  launchSeat: { label: "발사 좌석", url: seatURL, flown: true,
    finish: { Hardware: { surface: "trim", palette: ["blued","cast","steel","enamel"] } } },
  canoa: { label: "캐노아", url: canoaURL },
  // The orbital payload has its own rigid mesh with the crossed arms baked in.
  ceo: { label: "에피드 대표", url: ceoURL, height: 1.5,
    // Local surface, then direction (degrees in the face plane) and
    // lead in seconds and optional aperture scale. The nose and mouth
    // are closer together than the width of an eye.
    vents: [
      [-.077, 1.35, .148, 126, 1.49], [.065, 1.35, .148, 48, 1.36],
      [-.194, 1.31, .004, 177, 1.03], [.194, 1.31, .004, 13, .98],
      [-.028, 1.266, .131, -128, .82, .35], [-.027, 1.217, .118, -50, .63, .42],
    ] },
  // 0.93 × 0.53 × 0.59 m wooden feed crate with an olive hasp (concept v2).
  feedCrate: { label: "사료 상자", url: feedCrateURL, collider: { w: 0.93, d: 0.59, height: 0.53, kind: "crate" }, lod: [0, 60] },
  // 털부락 (Claude in Blender, 2026-11-13; the mark drawn by GPT): the open
  // feed crate with the fairy-face mark on its front (+z), 0.92 × 0.72 × 0.74 m;
  // 바나 대장간's anvil with its hammer (0.8 × 0.54, 1.1 m to the handle) and
  // workbench (1.8 × 0.7 × 0.87 m). Origin at the bottom centre.
  markedFeedCrate: { label: "표시된 사료 상자", url: markedFeedCrateURL, collider: { w: 0.92, d: 0.74, height: 0.72, kind: "crate" }, lod: [0, 60] },
  anvil: { label: "모루", url: anvilURL, collider: { w: 0.8, d: 0.54, height: 0.7, kind: "furniture" }, lod: [0, 60] },
  workbench: { label: "작업대", url: workbenchURL, collider: { w: 1.8, d: 0.7, height: 0.87, kind: "furniture" }, lod: [0, 60] },
  // The Grandeur, 4.865 m (user 2026-11-13): Tripo's retopology with the old
  // model's look baked on (2048, far 1024). Body, driver's door and wheels are
  // nodes with a near (15,145 tris) and a far level (4,419) each
  // (tools/props/vehicle_split.py); the switch as the feed truck's.
  // Drivable: content/world/vehicles.js.
  bigwood: { label: "빅우드", url: woodURL, vehicle: VEHICLES.bigwood },
  grandeur: { label: "각그랜저", url: grandeurURL, lod: [0, 45], vehicle: VEHICLES.grandeur,
    finish: {
      // Intact lamp shells flank the recessed grille. Door strips are
      // measured from their hinges, so the finish follows an open door.
      "grandeur-near": { surface: "enamel", glaze: true, panels: [
        ["glass", .755, .624, .831, 2.235, 2.278],
        ["rubber", .35, .624, .835, 2.24, 2.29],
        ["steel", .34, .695, .774, 2.27, 2.29],
        ["steel", .254, .21, .567, -1.09, 0],
        ["cast", .055, -.294, -.158, -1.09, .001],
      ] },
      "grandeur-far": { surface: "enamel", glaze: true },
      CabGlass: { surface: "glass" },
      "Wheel original photo - rectified": { surface: "cast" },
      "Tyre rounded rubber": { surface: "rubber" },
    } },
  // The feed truck: a white Hyundai Porter 2 super cab (GPT concept → Hunyuan
  // 3D → Astra), real size 5.15 × 1.74 m, 1.97 m to the antenna; front +z,
  // origin on the ground at the middle. Body, driver's door and wheels are
  // nodes with a near (13,136 tris) and a far level (3,347) each. From 45 m
  // the levels look alike, third person and from above (pictures 2026-12-13).
  // Drivable: content/world/vehicles.js.
  porter2: { label: "사료 트럭", url: porter2URL, vehicle: VEHICLES.porter2, lod: [0, 45], finish: truckFinish },
  // The same truck with its gun (VEHICLES.porter2Turret), dropped by a call.
  porter2Turret: { label: "무장 트럭", url: porter2URL, vehicle: VEHICLES.porter2Turret, lod: [0, 45], finish: truckFinish },
  // Its gun (VEHICLES.porter2Turret.sentry.model): parts turn and tilt, so not merged here.
  sentryTurret: { label: "트럭 기관총", url: sentryTurretURL, finish: gunFinish },
  // 4.16 × 0.84 × 0.62 m wall of ten bags in two staggered courses (Sol); its
  // cover records and colliders come from the map, as for the box version.
  sandbags: { label: "모래주머니 벽", url: sandbagsURL, lod: [0, 60], finish: { Sandbags_Cloth: { grain: 1 } } },
  // Butter's slingshot (GPT, 1,444 tris, 0.3 m): frame, two bands and the
  // pouch on one texture; filled into its weapon model's slot.
  slingshot: { label: "새총", held: true, url: slingshotURL },
  // Trickcal weapons (Hunyuan 3D, retopologised, one 1024 texture set each):
  // The Exit 2,799 tris, the Colt Cobra 1,449, Chopi's axe 780. Polan's
  // musket (1,788) and Diana's axe (1,012) are the user's own models
  // (2026-11-27, 2K sets cut to 1024).
  theExit: { label: "디 엑시트", held: true, url: theExitURL },
  polanMusket: { label: "폴랑의 머스킷", held: true, url: polanMusketURL },
  coltCobra: { label: "콜트 코브라", held: true, url: coltCobraURL },
  chopiAxe: { label: "쵸피의 도끼", held: true, url: chopiAxeURL },
  dianaAxe: { label: "디아나의 도끼", held: true, url: dianaAxeURL },
  // Canna's cannon (Claude in Blender by hand, 2026-11-28; texture by Gemini):
  // 2,710 tris, 1.3 m, one 1024 colour + normal set, no metal map (the toon
  // look draws metal dark), origin on the rear grip's bar, +z the muzzle.
  cannaCannon: { label: "칸나의 대포", held: true, url: cannaCannonURL },
  // Support delivery pod (content/fx/hellpod.js): doors and drawers move, so not merged.
  hellpod: { label: "헬포드", url: hellpodURL },
  // Reinforcement pod (content/fx/reinforce-pod.js): doors only, to the floor.
  fridgeDoor: { label: "증원 포드", url: fridgeDoorURL },
  // The Eagle calls' planes (content/calls.js plane.model; the user's models,
  // 2026-12-18): 3,859 / 4,794 / 3,815 tris, each one 1024 colour map (the
  // interceptor's came at 8192), 1 m across, nose +z. Flown, never placed.
  // Exhaust apertures measured at the GLB rims [x, y, z, radius], pointing aft (-Z).
  eagleInterceptor: { label: "고속 요격기", flown: true, url: eagleInterceptorURL,
    finish: airframe("df1b446b_5523_4a56_8569_3842faef2684", .25, [
      ["glass", .061, .176, .263, -.028, .291],
      ["cast", .18, .05, .17, .13, .19],
      ["iron", .173, .062, .161, .135, .161],
      ["blued", .178, .065, .168, -.208, -.137],
      ["blued", .032, .101, .164, -.489, -.436],
    ]),
    jets: [[-.128, .118, -.2064, .024], [.129, .118, -.2064, .024], [0, .133, -.487, .013]] },
  eagleAttacker: { label: "중무장 공격기", flown: true, url: eagleAttackerURL,
    finish: airframe("Material_e52fcf5d_fce5_4a3b_a279_bb5bbf3a8cfb", .16, [
      ["glass", .053, .118, .184, .104, .315],
      ["cast", .158, .025, .118, .123, .25],
      ["iron", .143, .028, .115, .124, .205],
      ["blued", .116, .02, .119, -.448, -.387],
    ]),
    jets: [[-.066, .07, -.445, .032], [.066, .07, -.445, .032]] },
  eagleScout: { label: "정찰기", flown: true, url: eagleScoutURL,
    finish: airframe("Material_de7951ce_7be3_4391_9b7e_d54506e62d66", .16, [
      ["glass", .089, .276, .371, .007, .21],
      ["cast", .199, .03, .142, .15, .256],
      ["iron", .178, .05, .122, .172, .222],
      ["glass", .019, .109, .144, .452, .457],
      ["blued", .049, .188, .288, -.444, -.374],
    ]),
    jets: [[0, .236, -.442, .024]] },
  // Supplied R41 equipment, shared by placed guards and reserves.
  r41Aegis: { label: "아이기스 방패", held: true, url: r41Aegis, lod: [0, 13, 28] },
  r41Bell: { label: "벨 유탄발사기", held: true, url: r41Bell, lod: [0, 9, 21] },
  r41Helios: { label: "헬리오스", held: true, url: r41Helios, lod: [0, 9, 21] },
  r41Kite: { label: "카이트", held: true, url: r41Kite, lod: [0, 9, 21] },
  r41Nova: { label: "카이트 노바", held: true, url: r41Nova, lod: [0, 9, 21] },
  // W1 rebuilt from the existing silhouette in tools/props/taida-w1.mjs
  // (3,108 tris). Taida's others (Hunyuan 3D): W2 the SMG 3,092, W3 the
  // shotgun 3,024, W4 the marksman rifle 1,244; 시스트's M1911 (1,912) and
  // Raging Bull (3,150) from gun photos redrawn in her palette. Origin at the
  // pistol grip, +z the muzzle, metres.
  taidaW1: { label: "타이다 소총", held: true, url: taidaW1URL, lod: [0, 32],
    finish: { gun: { polish: ["blued", "glass"] } } },
  taidaW2: { label: "타이다 기관단총", held: true, url: taidaW2URL, lod: [0, 32] },
  taidaW3: { label: "타이다 산탄총", held: true, url: taidaW3URL, lod: [0, 32], finish: inlaid(.14, .045, .17, .10) },
  taidaW4: { label: "타이다 지정사수 소총", held: true, url: taidaW4URL, lod: [0, 32], finish: inlaid(.18, .055, .19, .17) },
  m1911: { label: "M1911", held: true, url: m1911URL, lod: [0, 21], finish: inlaid(.06, .047, .51, .41) },
  ragingBull: { label: "레이징 불", held: true, url: ragingBullURL, lod: [0, 21], finish: inlaid(.041, .016, .43, .47) },
  ...FIELD_PROPS,
};
// label: its name in the map editor; held: a hand-held model (a weapon), not
// a prop to place; flown: support aircraft and the ship, outside the map.
export const MODEL_PROPS = Object.fromEntries(Object.entries(added("modelProps", BASE_MODEL_PROPS))
  .map(([id, def]) => [id, packed("modelProps", id, def)]));
