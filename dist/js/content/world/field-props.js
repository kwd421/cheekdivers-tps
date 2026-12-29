// Open-field props (the trial maps of docs/level-design): low-poly rocks,
// logs and camp pieces made by our Terra workers (Blender, plain colour
// materials, no textures, 2026-11-17). Origin at the bottom centre, front +z.
// Colliders are one box each in model units (scaled with the prop); the
// stall's is its counter, the hut's its walls, the cart's its body. hull:
// bodies and rays meet the drawn model's convex hull in that box's place
// (prop-hulls.js, made by tools/props/prop-hulls.mjs): the rocks, logs,
// stump, stone wall and crates, not the props a hull would fill in (tent,
// stall, hut, cart, fences).
import fieldBoulderLowURL from "../../../assets/props/field/field_boulder_low.glb";
import fieldBoulderTallURL from "../../../assets/props/field/field_boulder_tall.glb";
import fieldBoulderPairURL from "../../../assets/props/field/field_boulder_pair.glb";
import fieldRockShelfURL from "../../../assets/props/field/field_rock_shelf.glb";
import fieldCliffBlockURL from "../../../assets/props/field/field_cliff_block.glb";
import fieldCliffLongURL from "../../../assets/props/field/field_cliff_long.glb";
import fieldFallenLogURL from "../../../assets/props/field/field_fallen_log.glb";
import fieldFallenLogLargeURL from "../../../assets/props/field/field_fallen_log_large.glb";
import fieldStumpURL from "../../../assets/props/field/field_stump.glb";
import fieldRiverStonesURL from "../../../assets/props/field/field_river_stones.glb";
import fieldStoneWallLowURL from "../../../assets/props/field/field_stone_wall_low.glb";
import fieldPicketFenceURL from "../../../assets/props/field/field_picket_fence.glb";
import fieldWoodBarricadeURL from "../../../assets/props/field/field_wood_barricade.glb";
import fieldBarrelPalletURL from "../../../assets/props/field/field_barrel_pallet.glb";
import fieldSupplyCratesURL from "../../../assets/props/field/field_supply_crates.glb";
import fieldCampTentURL from "../../../assets/props/field/field_camp_tent.glb";
import fieldMarketStallURL from "../../../assets/props/field/field_market_stall.glb";
import fieldGuardHutURL from "../../../assets/props/field/field_guard_hut.glb";
import fieldSupplyCartURL from "../../../assets/props/field/field_supply_cart.glb";

const box = (w, d, height, kind, sightBox) => ({ w, d, height, kind, ...(sightBox && { sightBox: true }) });
export const FIELD_PROPS = {
  field_boulder_low: { label: "낮은 바위", url: fieldBoulderLowURL, collider: box(2.2, 1.29, 0.89, "rock"), hull: true, lod: [0, 60], merge: true },
  field_boulder_tall: { label: "큰 바위", url: fieldBoulderTallURL, scale: [1.4, 1.4, 1.4], collider: box(1.7, 1.42, 2.01, "rock"), hull: true, lod: [0, 60], merge: true },
  field_boulder_pair: { label: "맞붙은 바위", url: fieldBoulderPairURL, scale: [1.4, 1.4, 1.4], collider: box(2.55, 1.12, 1.42, "rock"), hull: true, lod: [0, 60], merge: true },
  field_rock_shelf: { label: "긴 바위턱", url: fieldRockShelfURL, collider: box(3.47, 1.21, 0.85, "rock"), hull: true, lod: [0, 60], merge: true },
  field_cliff_block: { label: "이끼 절벽 덩이", url: fieldCliffBlockURL, scale: [1.5, 1.5, 1.5], collider: box(2.4, 1.37, 1.95, "rock"), hull: true, lod: [0, 60], merge: true },
  field_cliff_long: { label: "긴 이끼 절벽", url: fieldCliffLongURL, scale: [1.6, 1.6, 1.6], collider: box(3.79, 1.26, 1.41, "rock"), hull: true, lod: [0, 60], merge: true },
  field_fallen_log: { label: "쓰러진 통나무", url: fieldFallenLogURL, collider: box(3.07, 0.8, 0.92, "furniture"), hull: true, lod: [0, 60], merge: true },
  field_fallen_log_large: { label: "굵은 통나무", url: fieldFallenLogLargeURL, collider: box(3.47, 1.21, 1.3, "furniture"), hull: true, lod: [0, 60], merge: true },
  field_stump: { label: "그루터기", url: fieldStumpURL, scale: [0.8, 0.8, 0.8], collider: box(1.38, 1.28, 1.23, "furniture"), hull: true, lod: [0, 60], merge: true },
  field_river_stones: { label: "여울 돌무리", url: fieldRiverStonesURL, collider: box(2.35, 0.83, 0.56, "rock"), hull: true, lod: [0, 60], merge: true },
  field_stone_wall_low: { label: "낮은 돌담", url: fieldStoneWallLowURL, collider: box(2.725, 0.56, 0.86, "furniture"), hull: true, lod: [0, 60], merge: true },
  field_picket_fence: { label: "널 울타리", url: fieldPicketFenceURL, scale: [1.2, 1.2, 1.2], collider: box(2.6, 0.335, 1.5, "furniture", true), lod: [0, 60], merge: true },
  field_wood_barricade: { label: "널 바리케이드", url: fieldWoodBarricadeURL, scale: [1.2, 1.2, 1.2], collider: box(2.7, 0.453, 1.52, "furniture", true), lod: [0, 60], merge: true },
  field_barrel_pallet: { label: "술통 받침", url: fieldBarrelPalletURL, collider: box(1.55, 0.8, 0.72, "furniture"), hull: true, lod: [0, 60], merge: true },
  field_supply_crates: { label: "보급 상자 더미", url: fieldSupplyCratesURL, scale: [1.4, 1.4, 1.4], collider: box(1.55, 0.855, 1.37, "furniture"), hull: true, lod: [0, 60], merge: true },
  field_camp_tent: { label: "야영 천막", url: fieldCampTentURL, scale: [2.2, 2.2, 2.2], collider: box(2.0, 1.723, 1.655, "furniture"), lod: [0, 60], merge: true },
  field_market_stall: { label: "노점", url: fieldMarketStallURL, collider: box(2.4, 0.9, 1.0, "furniture"), lod: [0, 60], merge: true },
  field_guard_hut: { label: "작은 초소", url: fieldGuardHutURL, scale: [1.3, 1.3, 1.3], collider: box(2.0, 1.5, 2.2, "furniture"), lod: [0, 60], merge: true },
  field_supply_cart: { label: "보급 수레", url: fieldSupplyCartURL, collider: box(1.3, 1.8, 1.1, "furniture"), lod: [0, 60], merge: true },
};
