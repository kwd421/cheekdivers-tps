// The enemies that stand at a generated field's sites, by site kind: which
// faction slots (factions/*.js siteRoles) and the round each walks.
// (field, centre, turn, rng); the top-down field generator posts them
// (random-field.js; the third-person field holds squads instead: site-squads.js).
// A depot's leader is the named foreman unless the map gives its own:
// { role, profile }, as a patrol squad's member.
import { enemy, ring } from "./field-pieces.js";

// How far past its site's edge a guard may go (m).
const SITE_PATROL_MARGIN = 15;
export const guardArea = (x, z, radius) => ({ shape: "round", x, z, radius: radius + SITE_PATROL_MARGIN });
// The nearest a guarded site stands to the spawn (m).
export const GUARDS_FROM_SPAWN = 48;

export const SITE_GUARDS = {
  camp(f, [x, z], turn, rng) {
    ["scav", "scav", "guard"].slice(0, 2 + (rng() < 0.5)).forEach((role, i) => enemy(f, role, ring(x, z, 5.5, 4, turn + i * 2)));
  },
  outpost(f, [x, z], turn) {
    ["guard", "scav", "scav", "guard"].forEach((role, i) => { const r = ring(x, z, 8, 5, turn + i * Math.PI / 2); enemy(f, role, i % 2 ? r.reverse() : r); });
  },
  ruin(f, [x, z], turn) {
    enemy(f, "scav", ring(x, z, 3.5, 4, turn)); enemy(f, "scav", ring(x, z, 10, 5, turn + 1).reverse());
  },
  tower(f, [x, z], turn, rng) {
    enemy(f, "marksman", [[x + 2.6, z + 2.6], [x - 2.6, z + 2.6], [x - 2.6, z - 2.6], [x + 2.6, z - 2.6]]);
    enemy(f, "guard", ring(x, z, 7, 4, rng() * 6));
  },
  // profile is copied: a document (JSON) shares no rows.
  depot(f, [x, z], turn, rng, { role, profile } = { role: "foreman" }) {
    enemy(f, role, ring(x, z, 3, 4, 0), profile && { profile: JSON.parse(JSON.stringify(profile)) });
    enemy(f, "guard", ring(x, z, 9, 6, 0.5)); enemy(f, "guard", ring(x, z, 9, 6, 3.6).reverse());
    enemy(f, "scav", [[x - 9, z], [x + 9, z]]); enemy(f, "scav", [[x, z - 10], [x, z + 10]]);
  },
};
