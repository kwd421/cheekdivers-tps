// The field props that exist as models (dist/js/content/world/field-props.js):
// id -> [w, d, height] m as they stand (the prop's own scale applied). A piece
// whose model is not here stands as a plain block (field-pieces.mjs STAND_INS).
export const FIELD_BOXES = {
  field_boulder_low: [2.2, 1.29, 0.89],
  field_boulder_tall: [2.38, 1.99, 2.81],
  field_boulder_pair: [3.57, 1.57, 1.99],
  field_rock_shelf: [3.47, 1.21, 0.85],
  field_cliff_block: [3.6, 2.06, 2.92],
  field_cliff_long: [6.06, 2.02, 2.26],
  field_fallen_log: [3.07, 0.8, 0.92],
  field_fallen_log_large: [3.47, 1.21, 1.3],
  field_stump: [1.1, 1.02, 0.98],
  field_river_stones: [2.35, 0.83, 0.56],
  field_stone_wall_low: [2.73, 0.56, 0.86],
  field_picket_fence: [3.12, 0.4, 1.8],
  field_wood_barricade: [3.24, 0.54, 1.82],
  field_barrel_pallet: [1.55, 0.8, 0.72],
  field_supply_crates: [2.17, 1.2, 1.92],
  field_camp_tent: [4.4, 3.79, 3.64],
  field_market_stall: [2.4, 0.9, 1.0],
  field_guard_hut: [2.6, 1.95, 2.86],
  field_supply_cart: [1.3, 1.8, 1.1],
};
export const FIELD_MODELS = Object.keys(FIELD_BOXES);
