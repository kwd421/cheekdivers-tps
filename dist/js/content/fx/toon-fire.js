import { packed } from "../pack.js";
import flameArt from "../../../assets/vfx/flame.png";
import smokeArt from "../../../assets/vfx/smoke.png";
import smokeOutlineArt from "../../../assets/vfx/smoke-outline.png";
import { GROUND_DECAL_LIFT } from "../maps/geometry/landscape.js";
const { flame, smoke, smokeOutline } = packed("media", "toonFire",
  { flame: flameArt, smoke: smokeArt, smokeOutline: smokeOutlineArt });

// Toon fire effects (engine/particles.js) from Wallcoeur's "Unity URP VFX
// Fire Toon Particle" (wallcoeur.itch.io; usable in any project, not for
// resale). Values are the prefabs' particle systems; the textures are the
// pack's flipbooks scaled to 768 px. The pack draws with the legacy
// Particles/Additive and Alpha Blended shaders at their default tint in a
// linear project: 2 x 0.5 (sRGB grey) in linear light = 0.435 of the
// particle colour (gain).
const TILES = [3, 3], SPIN = [0, Math.PI * 2], LEGACY_TINT = 2 * Math.pow(0.5, 2.2);
const fade = { c: [[0, [1, 1, 1]], [1, [1, 1, 1]]], a: [[0, 1], [0.4, 1], [1, 0]] };

// VFX_Fire: a burning fire (campfire, torch). Flames and glowing puffs burst
// from a point in every direction and rise.
export const BURNING_FIRE = Object.freeze([
  { texture: flame, tiles: TILES, blend: "add", gain: LEGACY_TINT, rate: 10, life: [0.8, 1], size: [0.4, 0.6],
    speed: [0, 0.5], gravity: [-0.3, -0.5], spin: SPIN, color: [1, 0.62, 0, 1], colorLife: fade,
    shape: { type: "sphere" }, max: 20 },
  { texture: smoke, tiles: TILES, blend: "add", gain: LEGACY_TINT, rate: 10, life: [0.5, 0.7], size: [0.4, 0.6],
    speed: [0, 0.5], gravity: [-0.3, -0.5], spin: SPIN, color: [1, 0.62, 0, 1], colorLife: fade,
    shape: { type: "sphere" }, max: 20 },
]);

// VFX_GroundFire_Circle: fire on the ground over a disc (the pack's 1 m ring
// spread over the whole disc: rates per m², from its 1 m rates over pi m²,
// GROUND_SCALE times the pack's particle size for a field metres across).
const GROUND_SCALE = 1.5;
export const GROUND_FIRE = Object.freeze([
  // The fire pool lying on the ground (GROUND_DECAL_LIFT: clear of road
  // ribbons).
  { texture: smoke, tiles: TILES, blend: "add", gain: LEGACY_TINT, flat: true, lift: GROUND_DECAL_LIFT, rate: 5 / Math.PI / 4,
    perArea: true, life: 1, size: 2 * GROUND_SCALE, spin: SPIN, color: [1, 0.43, 0, 1], shape: { type: "disc" } },
  // Flames.
  { texture: flame, tiles: TILES, blend: "add", gain: LEGACY_TINT, rate: 15 / Math.PI / 2, perArea: true,
    life: [0.5, 1], size: [0.8 * GROUND_SCALE, GROUND_SCALE], gravity: [0, -0.3], spin: SPIN, color: [1, 0.43, 0, 1],
    shape: { type: "disc" } },
  // Inked smoke, grey to black, fading in and out.
  { texture: smokeOutline, tiles: TILES, blend: "alpha", gain: LEGACY_TINT, rate: 10 / Math.PI / 3, perArea: true,
    life: [0.5, 1], size: GROUND_SCALE, gravity: [-0.2, -0.5], spin: SPIN, color: [0.54, 0.54, 0.54, 1],
    colorLife: { c: [[0, [1, 1, 1]], [1, [0, 0, 0]]], a: [[0, 0], [0.51, 1], [1, 0]] }, shape: { type: "disc" } },
]);
