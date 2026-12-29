import * as THREE from "three";
import taidaURL from "../../../assets/elves/taida-r41.glb";
import fieldURL from "../../../assets/elves/taida-field-r41.glb";
import layzeURL from "../../../assets/elves/layze-r41.glb";
import alletURL from "../../../assets/elves/allet-r41.glb";
import { GLB_EYES, requireRigLook } from "../../content/actors/rig-faces.js";
import { createChibiAppearance, COMMON } from "./butter-appearance.js";
import { preloadSkin } from "./chibi-skins.js";
import { BUTTER_ACTOR_PROFILE } from "../../content/actors/butter-profile.js";
import { weaponFamily } from "../../content/weapons.js";

// R41 soldiers (tools/rig/pack-r41.py). The field helmet and its two
// earpieces belong to the older field mesh. The officer has her own rig.
// A unit's explicit skin wins. Unassigned soldiers keep the original
// shotgun/pistol/rifle selection (Taida, Allet, Layze).
// idleArmSplay: their trousers are narrower than Butter's skirt.
// Detail by on-screen size (model-lod.js band). The lens and the insignia
// stay at every level, as do the mouth and the animated eye surfaces.
const lodRange = [0.068, 0.105];
const OFFICER = { url: taidaURL, name: "TaidaCaller", idleArmSplay: .15, armDrop: COMMON.armDrop,
  clipSource: COMMON, offset: [0, .026, 0], lodRange: [[.142, .185], [.022, .029]], eyes: GLB_EYES,
  rigFace: { at: [0, 0], y: 1.16, r: [.31, .30] } };
const ELVES = {
  taida: { url: fieldURL, name: "Taida", idleArmSplay: .15, lodRange, eyes: GLB_EYES,
    rigFace: { at: [0, .013], y: 1.04, r: [.32, .29] } },
  taidaCaller: OFFICER,
  layze: { url: layzeURL, name: "Layze", idleArmSplay: .15, lodRange, eyes: GLB_EYES,
    rigFace: { at: [0, -.021], y: 1.05, r: [.32, .29] } },
  // Her visor rests raised (as exported); in combat it swings down a quarter
  // turn about its bolts (visor_pivot's x).
  allet: { url: alletURL, name: "Allet", idleArmSplay: 0.2, lodRange, eyes: GLB_EYES,
    rigFace: { at: [0, -.056], y: 1.05, r: [.30, .29] },
    hinges: [{ node: "visor_pivot", axis: [1, 0, 0], angle: Math.PI / 2, when: "alert", seconds: 0.25 }] },
};
const BY_WEAPON = { shotgun: "taida", pistol: "allet", carbine: "layze", marksman: "layze" };
export const elfSkinForWeapon = (weapon, index = 0) => BY_WEAPON[weaponFamily(weapon)] ?? ORDER[index % ORDER.length];
export const ELF_SKIN_VARIANTS = 3;
const ORDER = ["taida", "allet", "layze"];
for (const elf of Object.values(ELVES)) requireRigLook(elf);
// The raid waits for them before its render warmup (game/raid-launch.js).
export const elvesReady = () => Promise.all(Object.values(ELVES).map(elf => preloadSkin(elf.url, elf.lodRange, elf)));
export function createElfAppearance(input) {
  const context = input.context;
  const id = Object.hasOwn(ELVES, context?.skin) ? context.skin : elfSkinForWeapon(context?.weapon, context?.index);
  const look = createChibiAppearance(input, ELVES[id]);
  return ELVES[id].hinges ? withHinges(look, input.root, ELVES[id].hinges) : look;
}

// Parts of the model turned by the actor's state (motion[when], a boolean):
// each eases over `seconds` from its exported rest to `angle` about `axis`.
function withHinges(look, root, hinges) {
  const parts = hinges.map((h) => ({ ...h, object: null, rest: null, k: 0, turn: new THREE.Quaternion(),
    axisVector: new THREE.Vector3(...h.axis) }));
  let clock = null;
  const reset = look.reset;
  look.reset = () => {
    reset();
    clock = null;
    for (const p of parts) p.k = 0;
  };
  const setPose = look.setPose;
  look.setPose = (name, phase, motion = {}, ...rest) => {
    setPose(name, phase, motion, ...rest);
    const now = motion.time ?? performance.now() / 1000, dt = clock === null ? 0 : Math.max(0, now - clock);
    clock = now;
    for (const p of parts) {
      p.object ||= root.getObjectByName(p.node) || null;
      if (!p.object) continue;
      p.rest ||= p.object.quaternion.clone();
      const target = motion[p.when] ? 1 : 0, step = dt / p.seconds;
      p.k = target > p.k ? Math.min(target, p.k + step) : Math.max(target, p.k - step);
      const k = p.k * p.k * (3 - 2 * p.k);
      p.object.quaternion.copy(p.rest).multiply(p.turn.setFromAxisAngle(p.axisVector, p.angle * k));
    }
  };
  return look;
}
// The gun sits as on Butter: same proportions.
createElfAppearance.actorProfile = BUTTER_ACTOR_PROFILE;
