export { LONG_GUN_MOUNTS } from "../../content/actors/weapon-builder-rules.js";
import * as THREE from "three";
import { longGunInputs, SMG_TIP, LONG_GUN_MOUNTS, PISTOL_MOUNTS } from "../../content/actors/weapon-builder-rules.js";
import { fillModelSlots } from "../../engine/world/model-slots.js";
import { box, beam } from "../../engine/world/geometry/primitives.js";
import { steel, edge, dark, profile, tube, muzzle, guard, rearPad, sights } from "./weapon-model-parts.js";

// Weapon model builders by kind: each draws its gun into the given groups
// (root; slide, pump and magazine move) and returns where its support hand
// sits ([x, y, z]), and the firing hand (gripPoint) when not at the default;
// the muzzle is data (content/actors/weapon-builder-rules.js weaponMuzzle). Long guns share one builder that varies by
// kind; a new gun is a new builder here.
// Where attachments sit on a build (weapon-models.js): suppressor length,
// optic height (and whether it needs a riser), magazine y/z.
function buildPistol({ root, slide, magazine }) {
  let supportPoint;
  profile(
    root,
    [
      [-0.1, 0.07],
      [0.245, 0.07],
      [0.245, 0.025],
      [0.12, 0.018],
      [-0.01, 0.018],
      [-0.045, -0.19],
      [-0.135, -0.18],
      [-0.082, -0.015],
      [-0.105, 0.015],
    ],
    0.061,
    "#506b67",
  );
  profile(
    root,
    [
      [-0.078, 0.022],
      [0.015, 0.009],
      [-0.032, -0.178],
      [-0.132, -0.17],
    ],
    0.074,
    "#405b58",
  );
  // Its underside 6.5 mm inside the frame (2.5 mm z-fought at the pistol's 0.6 size).
  box(slide, 0, 0.103, 0.06, 0.066, 0.079, 0.34, steel, 0.008);
  box(slide, 0.034, 0.111, 0.031, 0.006, 0.032, 0.066, dark, 0.002);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i++)
      box(
        slide,
        side * 0.035,
        0.105,
        -0.091 + i * 0.013,
        0.006,
        0.058,
        0.004,
        edge,
        0.001,
      );
    for (let i = 0; i < 6; i++)
      box(
        root,
        side * 0.039, // 1.5 mm into the grip (0.5 mm off it z-fought at the pistol's 0.6 size)
        -0.07 - i * 0.014,
        -0.07 - i * 0.003,
        0.007,
        0.005,
        0.052,
        "#284542",
        0.001,
      );
    box(root, side * 0.0405, 0.027, -0.032, 0.01, 0.014, 0.035, edge, 0.002);
  }
  guard(root, 0.024, -0.005, 0.113);
  box(magazine, 0, -0.194, -0.087, 0.085, 0.028, 0.105, dark, 0.005);
  sights(slide, -0.084, 0.2, 0.141, 0.02);
  muzzle(root, 0.233, 0.109, 0.025); // its bore 1 mm proud of the slide face (flush, they z-fought)
  // +X is the support hand's side when the holder looks along +Z.
  supportPoint = [0.038, -0.078, -0.025];
  return { supportPoint, mounts: PISTOL_MOUNTS };
}
export function buildLongGun({ root, slide, pump, magazine }, kind) {
  let supportPoint;
  const { shotgun, marksman, finish, rear, tip } = longGunInputs(kind);
  if (marksman) {
    tube(root, -0.23, 0.12, 0.43, 0.029);
    profile(
      root,
      [
        [-0.43, 0.15],
        [-0.21, 0.18],
        [-0.17, 0.13],
        [-0.31, 0.06],
        [-0.34, -0.07],
        [-0.43, -0.1],
      ],
      0.083,
      finish,
    );
    box(root, 0, 0.195, -0.325, 0.091, 0.049, 0.21, finish, 0.009);
    profile(
      root,
      [
        [-0.055, 0.1],
        [0.023, 0.095],
        [-0.026, -0.18],
        [-0.103, -0.165],
      ],
      0.065,
      dark,
    );
    rearPad(root, rear, 0.025, 0.24);
  } else {
    profile(
      root,
      shotgun
        ? [
            [-0.43, 0.075],
            [-0.28, 0.105],
            [-0.15, 0.045],
            [-0.07, 0.155],
            [-0.073, 0.017],
            [-0.15, -0.115],
            [-0.265, -0.085],
            [-0.43, -0.15],
          ]
        : [
            [-0.43, 0.08],
            [-0.26, 0.12],
            [-0.14, 0.055],
            [-0.03, 0.095],
            [0.15, 0.15],
            [0.365, 0.15],
            [0.365, 0.065],
            [0.09, 0.032],
            [-0.035, 0.018],
            [-0.13, -0.12],
            [-0.25, -0.083],
            [-0.43, -0.15],
          ],
      0.087,
      finish,
    );
    rearPad(root, rear, -0.035, 0.23);
    if (!shotgun)
      for (const side of [-1, 1]) {
        for (let i = 0; i < 3; i++)
          beam(
            root,
            [side * 0.051, -0.1 + i * 0.05, -0.395],
            [side * 0.051, -0.035 + i * 0.037, -0.24],
            0.005,
            "#725039",
          );
      }
  }
  const bodyLength = shotgun ? 0.27 : 0.3;
  box(root, 0, 0.135, 0.052, 0.083, 0.112, bodyLength, steel, 0.011);
  box(root, 0.044, 0.144, 0.072, 0.005, 0.048, 0.109, dark, 0.003);
  box(slide, 0.049, 0.139, 0.076, 0.014, 0.023, 0.05, edge, 0.003);
  if (marksman) guard(root, -0.01, 0.017, 0.075, 0.07);
  else guard(root, -0.065, 0.007, 0.14, 0.085);
  tube(root, (0.17 + tip) / 2, 0.166, tip - 0.17, shotgun ? 0.025 : 0.019);
  muzzle(root, tip + 0.001, 0.166, shotgun ? 0.025 : 0.02);
  if (shotgun) {
    tube(root, 0.375, 0.094, 0.45, 0.022);
    box(pump, 0, 0.096, 0.32, 0.1, 0.09, 0.25, finish, 0.012);
    for (const side of [-1, 1])
      for (let i = 0; i < 6; i++)
        box(
          pump,
          side * 0.052,
          0.097,
          0.216 + i * 0.04,
          0.005,
          0.02,
          0.021,
          dark,
          0.002,
        );
    box(root, 0, 0.134, 0.55, 0.044, 0.105, 0.033, edge, 0.004);
    sights(root, -0.045, 0.58, 0.19);
    supportPoint = [0, 0.043, 0.32];
  } else {
    profile(
      magazine,
      [
        [0.061, 0.085],
        [0.137, 0.085],
        [0.17, -0.13],
        [0.081, -0.145],
      ],
      0.055,
      marksman ? "#5a6661" : dark,
    );
    for (const side of [-1, 1])
      for (let i = 0; i < 3; i++)
        beam(
          magazine,
          [side * 0.03, -0.116, 0.09 + i * 0.022],
          [side * 0.03, 0.037, 0.067 + i * 0.022],
          0.005,
          edge,
        );
    if (marksman) {
      box(root, 0, 0.153, 0.315, 0.105, 0.13, 0.3, finish, 0.009);
      for (const side of [-1, 1])
        for (let i = 0; i < 5; i++)
          box(
            root,
            side * 0.054,
            0.146,
            0.203 + i * 0.054,
            0.005,
            0.035,
            0.035,
            dark,
            0.003,
          );
      box(root, 0, 0.211, 0.052, 0.066, 0.04, 0.3, steel, 0.003);
      box(root, 0, 0.236, 0.14, 0.056, 0.022, 0.57, steel, 0.003);
      for (let i = 0; i < 21; i++)
        box(
          root,
          0,
          0.252,
          -0.125 + i * 0.027,
          0.065,
          0.011,
          0.012,
          edge,
          0.002,
        );
      // Iron sights on the bare rail (no built-in scope): a rear notch on
      // the rail, a front post on the handguard.
      box(root, 0, 0.27, -0.1, 0.058, 0.025, 0.035, dark, 0.004);
      box(root, 0, 0.243, 0.44, 0.018, 0.05, 0.026, edge, 0.003);
      supportPoint = [0, 0.055, 0.3];
    } else {
      box(root, 0, 0.195, 0.25, 0.07, 0.028, 0.24, dark, 0.004);
      for (let i = 0; i < 5; i++)
        box(
          root,
          0,
          0.211,
          0.17 + i * 0.04,
          0.032,
          0.006,
          0.017,
          edge,
          0.002,
        );
      sights(root, -0.057, 0.503, 0.184);
      supportPoint = [0, 0.02, 0.27];
    }
  }
  // The right hand on the pistol grip, its finger at the trigger.
  return { supportPoint, gripPoint: [0, -0.05, -0.11] };
}
// AK-74U: short barrel with its muzzle booster, wooden handguard under a gas
// tube, a short curved magazine and the skeleton stock unfolded.
function buildSmg({ root, slide, magazine }) {
  const wood = "#956946", tip = SMG_TIP;
  box(root, 0, 0.135, 0.04, 0.08, 0.105, 0.26, steel, 0.011);
  box(root, 0, 0.196, 0.03, 0.066, 0.022, 0.24, dark, 0.006);
  box(slide, 0.047, 0.15, 0.115, 0.016, 0.02, 0.04, edge, 0.003);
  box(root, 0, 0.145, 0.245, 0.078, 0.07, 0.15, wood, 0.012);
  tube(root, 0.245, 0.198, 0.15, 0.017, wood);
  tube(root, (0.17 + tip) / 2, 0.155, tip - 0.17, 0.016);
  muzzle(root, tip + 0.012, 0.155, 0.026);
  profile(root, [[-0.07, 0.09], [-0.02, 0.09], [-0.055, -0.1], [-0.115, -0.09]], 0.05, "#5b3a26");
  guard(root, -0.04, 0.012, 0.1, 0.07);
  profile(magazine, [[0.035, 0.085], [0.11, 0.085], [0.165, -0.1], [0.09, -0.125]], 0.05, "#7a4a2c");
  for (const y of [0.17, 0.085])
    beam(root, [0, y, -0.09], [0, y - 0.02, -0.34], 0.009, steel);
  box(root, 0, 0.115, -0.35, 0.03, 0.13, 0.03, steel, 0.006);
  sights(root, 0.03, 0.36, 0.2);
  // The right hand on the pistol grip, the left under the handguard.
  return { supportPoint: [0, 0.07, 0.24], gripPoint: [0, -0.04, -0.07] };
}
// A gun modelled as a GLB (its visual.model, content/weapons.js): the model
// (world/model-props.js) in a slot at `at` (returned: the hold preview moves
// it), scaled by `scale`. The hands, one order whenever the GLB loads: the
// data's grip (firing hand) and support (saved holds, weapon-holds.js, or the
// definition) win; a hand the data leaves out takes the GLB's socket (Grip_R,
// Grip_L) once the slot fills, and the model's origin until then; the stock
// (butt end) likewise from the data or the Stock socket. Its muzzle:
// weaponMuzzle; attachment mounts the pistol's or the long guns'.
export function buildModelGun({ root, pump, reloadPose }, { id, at, scale = 1, grip, support, stock, mounts, shield }) {
  const slot = new THREE.Group(), gripPoint = new THREE.Vector3(...(grip ?? at)), supportPoint = new THREE.Vector3(...(support ?? at)),
    // The butt's end on a long gun (against the shoulder); NaN without one.
    stockPoint = new THREE.Vector3(...(stock ?? [NaN, NaN, NaN]));
  const place = (point, socket) => point.set(...socket.map((v, i) => at[i] + v * scale));
  slot.position.set(...at);
  slot.scale.setScalar(scale);
  slot.userData.modelSlot = { id, filled(sockets) {
    reloadPose.insert = slot.getObjectByName("Magazine")?.position ?? null;
    if (!grip && sockets?.Grip_R) place(gripPoint, sockets.Grip_R);
    if (!support && sockets?.Grip_L) place(supportPoint, sockets.Grip_L);
    if (!stock && sockets?.Stock) place(stockPoint, sockets.Stock);
  } };
  // Shoulder and hand motion move both pieces. During the shove only the
  // shield and its grip advance, along the same axis as the support hand.
  if (shield) {
    const panel = new THREE.Group();
    panel.position.fromArray(shield.at).sub(slot.position);
    panel.rotation.x = shield.tilt;
    panel.userData.modelSlot = { id: shield.id, scale: shield.scale };
    slot.add(pump);
    pump.add(panel);
    supportPoint.fromArray(shield.grip).multiply(new THREE.Vector3(...shield.scale))
      .applyEuler(panel.rotation).add(panel.position).add(slot.position);
  }
  root.add(slot);
  fillModelSlots(slot);
  return { slot, shove: shield ? pump : null, supportPoint, gripPoint, stockPoint, mounts: mounts === "pistol" ? PISTOL_MOUNTS : LONG_GUN_MOUNTS };
}
export const WEAPON_BUILDERS = { pistol: buildPistol, smg: buildSmg, carbine: buildLongGun, shotgun: buildLongGun, marksman: buildLongGun };
