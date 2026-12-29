import { FIELD_FACTION_MACHINE } from "./machine.js";
import { FIELD_FACTION_SWARM } from "./swarm.js";
import { FIELD_FACTION_PSIONIC } from "./psionic.js";

// The enemy factions field-random can be generated with, by id. A faction is
// data only (docs/ENGINE_API.md, "Field enemy factions"); a new one is a file
// here and one entry below.
export const FIELD_FACTIONS = Object.freeze({
  [FIELD_FACTION_MACHINE.id]: FIELD_FACTION_MACHINE,
  [FIELD_FACTION_SWARM.id]: FIELD_FACTION_SWARM,
  [FIELD_FACTION_PSIONIC.id]: FIELD_FACTION_PSIONIC,
});
// The faction a field takes when none is asked for.
export const FIELD_FACTION = FIELD_FACTION_MACHINE.id;
