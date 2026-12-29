import { hd2FieldDocument } from "./mapgen/hd2-field.js";
import { DEFAULT_MAP } from "../campaign/definitions.js";
import { createField } from "../../view/world/map-field.js";

export const BASE_MAP_FACTORIES = {
  [DEFAULT_MAP]: {
    label: "들판 작전", generatorWorker: globalThis.__REEDLINE_FIELD_WORKER__,
    create: ({seed, faction, job, document} = {}) => createField(document ?? hd2FieldDocument(seed, {faction, job})),
  },
};
