// A game's word on the units and patrols its maps carry (rules-of.js). A map
// holds its faction's numbers, shared by every game that plays it; a game
// that fights at other distances lays its own over them here, as data:
//   enemyChanges   enemyRules' own keys; `profile` key by key; `units`:
//                  { <unit id>: changes } over that unit's profile wherever
//                  the map has it (site guards, patrols, drops), after
//                  `everyUnit`: changes over every row that names a unit
//   patrolChanges  patrolWaves' keys; the crossings from the other side
//                  (oppositeCrossings: the air drones) keep the map's own
//                  rules but for patrolChanges' `oppositeCrossings`: its
//                  keys over theirs (a game's drones from as far as its patrols),
//                  their members by `units` as everywhere;
//                  `heavies`: sites only ("garrison"), random pool ("drop")
//                  or one per call with a local exclusion { radius }.
// Records are merged key by key, a list is replaced whole, and `undefined`
// takes a key away.

const record = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);
export function mergeRows(base, changes) {
  if (!record(base) || !record(changes)) return changes;
  const out = { ...base };
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined) delete out[key];
    else out[key] = mergeRows(base[key], value);
  }
  return Object.freeze(out);
}

const each = (list, change) => list && Object.freeze(list.map(change));

// Sites have already taken their armour from the map's full roster.
function assignHeavies(waves) {
  const { squads, reinforcement, heavies } = waves;
  const heavy = heavies && squads?.find(squad => squad.heavy)?.members[0];
  if (!heavy) return waves;
  const patrols = squads.filter(squad => !squad.heavy);
  if (heavies.radius > 0 && reinforcement?.pool)
    return { ...waves, squads: patrols, reinforcement: { ...reinforcement, heavy } };
  if (heavies === "garrison") return { ...waves, squads: patrols };
  if (heavies !== "drop" || !reinforcement?.pool) return waves;
  return { ...waves, squads: patrols, reinforcement: { ...reinforcement,
    pool: [...reinforcement.pool, ...squads.filter(squad => squad.heavy).flatMap(squad => squad.members)] } };
}

// A unit's profile with a game's changes for it (enemyChanges.everyUnit, .units[id]);
// a profile that names no unit (`profile.unit`, field-combat.js) keeps its own.
export function changedUnit(changes, row) {
  const { units = {}, everyUnit = {} } = changes ?? {};
  return row?.unit ? mergeRows(mergeRows(row, everyUnit), units[row.unit] ?? {}) : row;
}

// enemyRules and patrolWaves with a game's changes laid over them.
export function withChanges(rules) {
  const { enemyRules, patrolWaves, enemyChanges, patrolChanges } = rules;
  const common = Object.fromEntries(Object.entries(enemyChanges ?? {}).filter(([key]) => key !== "units" && key !== "everyUnit"));
  // One changed profile per unit: equal members stay equal (patrol-squads.js counts them).
  const profile = row => changedUnit(enemyChanges, row);
  const member = row => row.profile?.unit ? Object.freeze({ ...row, profile: profile(row.profile) }) : row;
  const crossing = waves => waves.members ? Object.freeze({ ...waves, members: each(waves.members, member) }) : waves;
  const out = {};
  if (enemyRules && enemyChanges) {
    const merged = mergeRows(enemyRules, common);
    out.enemyRules = Object.freeze({ ...merged, ...(merged.roles &&
      { roles: Object.freeze(Object.fromEntries(Object.entries(merged.roles).map(([slot, row]) => [slot, profile(row)]))) }) });
  }
  if (patrolWaves && (enemyChanges || patrolChanges)) {
    const merged = assignHeavies(patrolChanges ? mergeRows(patrolWaves, patrolChanges) : patrolWaves), { members, squads, reinforcement } = merged;
    const { oppositeCrossings } = patrolWaves, { oppositeCrossings: crossingChanges = {}, ...waveChanges } = patrolChanges ?? {};
    out.patrolWaves = Object.freeze({ ...merged,
      // They take the waves' rules where they have none (patrol-waves.js): here as the map has them,
      // then the game's own changes to them.
      oppositeCrossings: oppositeCrossings && crossing(patrolChanges ? mergeRows(Object.freeze({
        ...Object.fromEntries(Object.keys(waveChanges).map(key => [key, patrolWaves[key]])), ...oppositeCrossings }), crossingChanges) : oppositeCrossings),
      ...(merged.barracks && { barracks:Object.freeze({ ...merged.barracks, members:each(merged.barracks.members,member) }) }),
      ...(members && { members: each(members, member) }),
      ...(squads && { squads: each(squads, squad => Object.freeze({ ...squad, members: each(squad.members, member) })) }),
      ...(reinforcement && { reinforcement: Object.freeze({ ...reinforcement,
        ...(reinforcement.heavy && { heavy: member(reinforcement.heavy) }),
        ...(reinforcement.pool && { pool: each(reinforcement.pool, member) }),
        ...(reinforcement.members && { members: each(reinforcement.members, member) }) }) }) });
  }
  return out;
}
