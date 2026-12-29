// Every recipe factory this pack's maps make world functions with (ground
// height, water, walkable ground, floor height rules; engine/world/recipes.js).
// A loaded copy of a raid's world (rules/simulation/world-load.js) rebuilds
// them by name from this book. A new map's terrain factory is added here.
import { recipeBook, constant, not, offset } from "../../engine/world/recipes.js";
import { withHeightGrid } from "../../engine/world/height-grid.js";
import { fieldWater, fieldHeight, fieldDeepWater } from "./map-field-rules.js";
import { deckRise } from "./bridge-rules.js";

export const WORLD_RECIPES = recipeBook([
  constant, not, offset, withHeightGrid,
  fieldWater, fieldHeight, fieldDeepWater, deckRise,
]);
