# Nearby loot result copy lifetime

## Narrow allocation change

`RaidInventory.nearby` previously mapped every stored container to a fresh
`{ id, ...container }` before checking any candidate. It now scans the same
`Object.entries` order using stored references, retaining only the selected
key, source and interaction record. Only a final stored-container winner is
shallow-copied, with `interactionRecord` applied last. Stored containers are
never written by this query; nested references such as `grid` remain shared,
as in the previous shallow copy.

For N stored containers, this removes N - 1 stored-container copies when a
stored container wins, or N copies when no stored container wins. This includes
intermediate winners superseded by a nearer eligible candidate. The eager
mapping result array is also removed. The `Object.entries` array and its entry
pairs remain, and floor, visibility, trace and hit-result allocations are
unchanged. These are source-derived allocation reductions, not measured CPU,
frame-time, garbage-collection or FPS gains.

## Selection and lifetime contract

- Preferred-ID matching uses an own enumerable `id` when present, including
  `undefined` or an empty string; otherwise it uses the entry key. This matches
  the previous `{ id: key, ...container }` precedence and does not promote an
  inherited or non-enumerable ID.
- The corpse candidate remains the same local literal, with `id` and `name`
  before the position spread and `searched` after it. It remains last, appears
  only on the current map with a nonempty corpse grid, and is returned directly
  if selected, with its interaction record attached. No extra corpse copy is
  introduced.
- Preferred-ID and empty-drop filtering, strict `dist >= best` rejection,
  enumeration/tie order, first matching own-crate lookup, height fallback and
  limit, room visibility and reach-trace obstruction checks remain in the same
  order. Their query counts and options are unchanged.

Current stored containers are plain records: authored loot comes from
`rules/inventory/loot.js`, ground drops and restored JSON from `rules/inventory/session.js`,
enemy loot from `RaidInventory.update`, and relay loot from
`rules/campaign/mission-runtime.js`. The current `nearby` path is synchronous;
`Visibility.updateRooms`/`isRoomVisible`, `WorldQuery.floorAt` and
`SightQuery.trace` do not reenter inventory selection or mutate these container
records. Reading their references during this call therefore does not require
an eager snapshot. Malformed non-plain records, accessor-backed or proxy-backed
containers and future reentrant query callbacks are outside these producer
assumptions; this change introduces no generalized compatibility machinery.

No callers changed. The existing traversal order remains: external-inventory
preferred reach checking during pre-movement inventory upkeep, or ordinary
closed-inventory selection after movement. The player inventory-open flag
retains the existing per-frame gate, so an active traversal update calls this
query at most once. The v185 prompt/action selection and HUD text caching are
unchanged; there is no cross-call or cross-frame loot cache.

## Verification limits

Source/diff review, `node --check dist/js/rules/inventory/raid-inventory.js` and
`git diff --check` only. No build, tests, harness, simulation, gameplay session,
browser/Mac work, commit, upload or publication was performed. Runtime parity
and actual performance remain unmeasured.
