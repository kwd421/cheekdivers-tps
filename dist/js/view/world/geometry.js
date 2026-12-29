// Map-building kit used by every map: re-exports the pieces in ./geometry/.
//   primitives  cached boxes, cylinders, beams
//   props       crates, barrels, sandbags, fences, lamps, log piles
//   structures  bridges, water wheels
//   landscape   terrain, ground ribbons (roads/paths), trees, rocks
//   ground-items  an item lying loose on the floor (a one-item drop)
export { mesh, box, cylinder, beam } from "../../engine/world/geometry/primitives.js";
export { trunkPile, crate, fortification, formation, barrel, sandbags, fence, lamp } from "./geometry/props.js";
export { groundItem } from "./geometry/ground-items.js";
export { bridge, waterWheel } from "./geometry/structures.js";
export { treeBatch, rock, rockBatch, terrain, reshapeTerrain, ribbon } from "./geometry/landscape.js";
