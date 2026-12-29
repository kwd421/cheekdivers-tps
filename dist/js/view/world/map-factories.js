// Assemble the selected pack with the existing model-slot wrapper.
import { BASE_MAP_FACTORIES } from "../../content/maps/base-factories.js";
import { fillModelSlots } from "../../engine/world/model-slots.js";
import { supportCoverSpecs } from "../../rules/combat/support-cover.js";
import { sandbags } from "./geometry/props.js";
import { supportDeployableModel } from "../combat/support-deployable-models.js";
import { callVehicleSpecs, STOWED_AT } from "../../rules/combat/support-cover.js";
import { modelProp, MODEL_PROPS } from "./model-props.js";
// Tiling floor / wall textures for map documents (surface-slots.js).
import "./surface-textures.js";
import { rulesOf } from "../../content/games/rules-of.js";
// Maps place GLB props (model-props.js); a raid waits for them to parse.
export { modelPropsReady } from "./model-props.js";
const withModels = (create) => (...args) => {
  const map = create(...args);
  map.wholeView = true;
  if (!args[1]?.only && rulesOf(map).supportCalls?.length) {
    map.supportCoverModels = [];
    for (const [, { size, look, sentry }] of supportCoverSpecs(map)) {
      const wall = look ? supportDeployableModel(look, sentry) : sandbags(map.root, 0, 0, 5, 0, size);
      if (look) map.root.add(wall);
      wall.visible = false;
      wall.userData.supportCover = true;
      wall.userData.deployLook = look;
      wall.userData.liveMatrix = true;
      map.supportCoverModels.push(wall);
    }
    // A call's vehicle (rules/combat/support-cover.js): its model is placed
    // now, stowed under the ground, its record made from it (world-query.js).
    for (const [kind, spec] of callVehicleSpecs(map)) {
      const id = Object.keys(MODEL_PROPS).find(key => MODEL_PROPS[key].vehicle === spec);
      modelProp(map.root, id, 0, STOWED_AT, 0).userData.deployCall = kind;
    }
  }
  fillModelSlots(map.root);
  return map;
};

export const MAP_FACTORIES = Object.fromEntries(
  Object.entries(BASE_MAP_FACTORIES).map(([id, entry]) => [id, {...entry, create: withModels(entry.create)}]),
);
