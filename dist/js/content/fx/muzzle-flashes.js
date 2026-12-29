import { GUN_FLASH_LIFE } from "../weapons.js";
import { packed } from "../pack.js";
import longArt from "../../../assets/vfx/flash/long.png";
import sideArt from "../../../assets/vfx/flash/side.png";
import frontArt from "../../../assets/vfx/flash/front.png";
const { longTexture, sideTexture, frontTexture } = packed("media", "muzzleFlash",
  { longTexture: longArt, sideTexture: sideArt, frontTexture: frontArt });

// Binbun's "Muzzle Flash VFX" (Godot, CC0; dist/assets/vfx/flash), variant
// 01 of two sizes, retimed for our guns (engine/flash-effect.js plays them;
// pack units are metres, scaled per use). Curves are the life
// curves of the dissolve: [[x, y, tangent], [x, y, tangent]].
const LONG_CURVE = [[0, 0.191845, 1.35258], [1, 1, 0.169788]];
const SIDE_CURVE = [[0, 0.409091, 0.688372], [1, 1, 1.01501]];
const FRONT_CURVE = [[0.240924, 0, 1.85571], [1, 1, 0.347757]];
// Shader settings of the pack's materials.
const FLAME = { edge: 0.4, colorSmooth: 0.6, fadeBasic: 0.121, fadeDirection: 1, noise: 0.5, cutoff: 0.02 };
const STAR = { texture: frontTexture, type: "front", edge: 0.8, colorSmooth: 1, fadeBasic: 1, fadeDirection: 0, cutoff: 0.1,
  count: 1, scale: [0.8, 1.2], curve: FRONT_CURVE };
const long = (size, center) => ({ ...FLAME, texture: longTexture, type: "along", size, center, at: 0.05, count: 3,
  explosiveness: 0.8, scale: [0.8, 1.2], curve: LONG_CURVE });
const side = (size, center) => ({ ...FLAME, texture: sideTexture, type: "along", size, center, at: 0.05, count: 4,
  explosiveness: 1, scale: [0.85, 1.15], curve: SIDE_CURVE });
const COLORS = ["#ffb000", "#ff6000"];

// Brief ivory core, then two tangerine tongues that separate and go
// out inside one shot interval. Cross each pair so both can't turn
// edge-on from the shoulder. No extra glow shell in front of the sight.
// By the first 60 Hz frame the curve has already eaten 45% of the
// sprite. Keep its bright base until the two tongues start to shrink.
const crossed = { count: 2, crossed: true, explosiveness: 1, fadeBasic: .74, fadeDirection: .4,
  noise: .19, edge: .22, colorSmooth: .46, scale: [.86, 1.12] };
export const MUZZLE_FLASH = { life: GUN_FLASH_LIFE, colors: ["#fff7c1", "#f56216"], layers: [
  { ...long([1.22, 1.12], .51), ...crossed, grow: [[0, .94, 1.5], [1, .18, -.9]] },
  { ...side([.95, .72], .31), ...crossed, grow: [[0, .74, 2.2], [1, .59, -1.2]] },
  { ...STAR, size: [.98, .98], at: .15, cup: [.12, 2], grow: [[0, 1, .3], [1, .22, -.9]] },
] };
// "Small": a shorter flame and the star.
export const SHORT_FLASH = { life: 0.2, colors: COLORS,
  layers: [long([1.5, 0.8], 0.35), { ...STAR, size: [0.5, 0.5], cup: [0.4, 2] }],
  glow: { radius: 0.15, height: 0.4, at: 0.4, fade: 0.15 } };

