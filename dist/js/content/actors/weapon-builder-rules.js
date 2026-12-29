import { WEAPONS, weaponFamily } from "../weapons.js";

// The built AK-74U's barrel tip (gun-space z, m; weapon-builders.js buildSmg).
export const SMG_TIP = 0.4;
export function longGunInputs(kind) {
  const shotgun = kind === "shotgun",
    marksman = kind === "marksman";
  const finish = shotgun ? "#657b74" : marksman ? "#a09168" : "#956946";
  // Stock: 4 cm shorter and about 3 cm trimmed off its top and bottom at
  // the butt (user, 2026-10-28).
  const rear = marksman ? -0.44 : -0.43;
  // The barrel's tip (gun-space z, m).
  const tip = marksman ? 0.66 : shotgun ? 0.61 : 0.54;
  return { shotgun, marksman, finish, rear, tip };
}
// R41 equipment from the supplied armoury. Local metres in the same
// frame as the common weapon hold. The two Kites' authored weaponMount
// rotations are the patrol poses. During fire the bore faces straight +Z.
export const AEGIS = { id: "r41Aegis", at: [.36, -.11, .342], tilt: .15, scale: [1, .929, 1],
  grip: [.03, -.0275, -.271] };
// Empty fits use the rig's own palm offsets, including the shorter mittens.
// Aegis has a vertical bar. Wrap the palm around its outer side, instead
// of leaving the wrist itself at the grip centre at full extension.
const hands = { R: {}, L: {} };
const shieldHands = { R: {}, L: { aim: { palm: [-1, 0, 0], fingers: [0, .23, 1] }, palm: [.05, 0, 0] } };
const bell = { hands, id: "r41Bell", at: [.01, 0, 0], grip: [.01, -.177, -.03], support: [.01, -.163, .084],
  muzzle: [.01, -.087, .473] };
const rifle = { hands, elbows: WEAPONS.marksman.visual.elbows, bodyTurn: -.62 };
const kiteStand = { at: [-.1276, -.2544, -.0193], turn: [-.072, .46, .526], bodyTurn: -.32 };
const novaStand = { at: [-.1116, -.2785, -.0736], turn: [-.028, .705, .59], bodyTurn: -.32 };
export const ENEMY_GUNS = Object.freeze({
  kiteOriginal: { ...rifle, id: "r41Kite", at: [-.0677, -.113, .016], grip: [-.0677, -.157, -.119],
    support: [-.033, -.136, .016], muzzle: [-.0677, -.042, .597], stock: [-.0677, -.0833, -.443],
    poses: { stand: kiteStand, move: kiteStand, aim: { lean: .12 } } },
  kiteNova: { ...rifle, id: "r41Nova", at: [-.0677, -.091, .02], grip: [-.0677, -.15, -.134],
    support: [-.034, -.139, .035], muzzle: [-.0677, -.024, .601], stock: [-.0677, -.073, -.444],
    poses: { stand: novaStand, move: novaStand, aim: { lean: .12 } } },
  helios: { id: "r41Helios", at: [-.035, -.05, -.025], grip: [-.035, -.05, -.025], support: [-.005, -.079, .11],
    muzzle: [-.035, .054, .5585], hands, bodyTurn: -.59 },
  shortLauncher: { ...bell, bodyTurn: -.62, poses: WEAPONS.carbine.visual.poses },
  shieldLauncher: { ...bell, hands: shieldHands, shield: AEGIS },
});

// Where a gun's shot leaves (gun space, m, before a suppressor): a modelled
// gun's from its definition (visual.model.muzzle), a built one's just past its
// barrel (weapon-builders.js, by family as createWeaponModel picks them). The
// model's muzzle node and the rules' muzzle (rules/simulation/weapon-pose.js)
// both stand here.
export function weaponMuzzle(kind, look) {
  const glb = ENEMY_GUNS[look] ?? WEAPONS[kind]?.visual.model;
  if (glb) return glb.muzzle;
  const family = weaponFamily(kind), size = builtSize(kind);
  const tip = family === "pistol" ? [0, 0.109, 0.239] : family === "smg" ? [0, 0.155, SMG_TIP + 0.03] : [0, 0.166, longGunInputs(kind).tip + 0.006];
  return size === 1 ? tip : tip.map(v => v * size);
}
// Give the stock room beside the cheek as the barrel rises or drops.
// Distances in metres, times in seconds. Linger also drives the grip blend.
export const SIGHT_HOLD = Object.freeze({ linger: .6, dropTime: .18, groundClearance: .08,
  // Stock seat from the normal mount and its arc as the shoulders tip.
  pocket: { side: -.027, up: .114, forward: -.141, fall: .047, tuck: .012, swing: .046, draw: .045 },
  pistol: { lift: .181, reach: .333 },
  // Bring the grip up with the barrel to keep it in reach from a crouch.
  down: { outside: .112, lift: -.055, reach: -.032 }, up: { outside: .036, lift: .041, reach: -.101 } });

// How much of the aim's raise a held gun takes (visual.aimRaise, 1 without;
// rules/simulation/weapon-pose.js swayHold): 0 for a gun held at the shoulder
// whether aimed or not (content/weapon-holds.js).
// In shoulder view leave space for the pitched barrel next to the cheek.
// Other shooters (including enemies) keep the same world-space muzzle.
export function aimRaise(kind, sight = false) {
  const look = WEAPONS[kind]?.visual;
  return (sight ? look?.sightRaise : undefined) ?? look?.aimRaise ?? 1;
}
// Clearance for the wrists on short guns in shoulder view (metres).
export function sightReach(kind, sight = false) {
  return sight ? WEAPONS[kind]?.visual.sightReach ?? 0 : 0;
}
// A gun's size (visual.size, of the builders' own metres; 1 without). A built
// gun: its whole model, grips and muzzle by it (builtSize; a modelled gun's
// are its model's, visual.model.scale). Any gun: its attachments and the
// suppressor's length by it (mountSize; view/actors/weapon-models.js).
export const mountSize = (kind) => WEAPONS[kind]?.visual.size ?? 1;
export const builtSize = (kind) => WEAPONS[kind]?.visual.model ? 1 : mountSize(kind);

export const LONG_GUN_MOUNTS = Object.freeze({ suppressor: 0.26, optic: 0.24, riser: true, magazine: [-0.185, 0.13], floor: -0.15 });
export const PISTOL_MOUNTS = Object.freeze({ suppressor: 0.19, optic: 0.13, riser: false, magazine: [-0.25, -0.087], floor: -0.21 });

export function weaponMounts(kind) {
  const model = WEAPONS[kind]?.visual.model;
  return (model ? model.mounts === "pistol" : weaponFamily(kind) === "pistol") ? PISTOL_MOUNTS : LONG_GUN_MOUNTS;
}
