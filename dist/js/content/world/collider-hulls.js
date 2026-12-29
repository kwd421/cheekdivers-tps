import { stoneCorners, boxUnits, ROCK_BOX, STONE_BOX } from "../maps/geometry/landscape-rules.js";
import { PROP_HULLS } from "./prop-hulls.js";

// The hull kinds a collider record may name (record.hull): each the drawn
// model's convex hull, at most 32 points (x, y, z, ...) in units of the
// record's box (engine/physics-static.js recordShape builds one Jolt shape
// per kind and every record of it shares that). A raid's physics worlds get
// them as world.hulls (rules/game/raid-physics.js, view/actors/ragdolls.js).
//   stone: a "stones" block's solid stone (map-field-rules.js stoneRecords);
//   rock: rock()'s stone in its turned, sunk box (landscape-rules.js rockCollider);
//   the GLB props marked hull (field-props.js; prop-hulls.js).
export const HULLS = Object.freeze({
  stone: boxUnits(stoneCorners(0, STONE_BOX.sink), STONE_BOX.w, STONE_BOX.height, STONE_BOX.d),
  rock: boxUnits(stoneCorners(ROCK_BOX.angle, ROCK_BOX.sink), ROCK_BOX.w, ROCK_BOX.height, ROCK_BOX.d),
  ...PROP_HULLS,
});
