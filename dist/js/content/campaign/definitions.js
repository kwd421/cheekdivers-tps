import { BASE_PACK } from "../base-pack.js";
import { packed } from "../pack.js";

// The pack supplies field data. A party can only select a shipped generator.
export const DEPLOYABLE = Object.freeze(Object.keys(BASE_PACK.maps));
export const DEFAULT_MAP = DEPLOYABLE[0];
const records = new Map(DEPLOYABLE.map(id => [id, packed("maps", id, { id })]));

export const mapFor = id => records.get(id) ?? {};
