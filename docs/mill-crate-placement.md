# Mill front-apron tools crate placement

Source correction, 2026-10-09, against v197 source commit
`29c830ceafae3366036895b38f17a4cfe2177411`. This is an authored placement fix
for one existing sawmill crate. Runtime E-open acceptance is unverified.

## Source-proven wall overlap

In `dist/js/view/world/map-sawmill.js`, the first loot-producing loop lists nine
crates. Its fifth entry was `(40, -6)`. It has no explicit ID, so
`createContainer(spec, index)` in `dist/js/rules/inventory/loot.js` assigns
`crate-4`. Its table is `tools` and its container/model kind is `wood`.
The change replaces only that entry's z coordinate with `-4`; the list order,
ID, table, container kind, crate size and loot population count stay the same.

The mill is authored in `map-sawmill.js` at `(47, -14)`, with width 24,
depth 16, height 6 and type `warehouse`, without rotation. The `building`
factory in `dist/js/view/world/geometry.js` uses a 5.5-wide warehouse doorway and
two front wall segments of width `(24 - 5.5) / 2 = 9.25`. The left front
segment has local center x `-(5.5 / 2 + 9.25 / 2) = -7.375`, local z 8,
and depth 0.25. `addBuilding` transforms it to world center `(39.625, -6)`
and full-height wall bounds x `[35, 44.25]`, z `[-6.125, -5.875]`.
The old crate center `(40, -6)` is inside that solid wall, away from the
door opening at x `[44.25, 49.75]`.

`RaidInventory.nearby()` in `dist/js/rules/inventory/raid-inventory.js` requires
planar range below 2.6, height difference at most 1.8 and room visibility.
It then traces from the player's reach height to the crate center at 65% of
its collider height, using `{ vision: false, all: true }`. A hit on any
record other than that same crate rejects the candidate. `SightQuery.trace`
in `dist/js/rules/game/sight.js` intersects the same finite solid volumes used by
movement, including the mill wall. Excluding the crate's own shell does not
exclude that overlapping wall. This source evidence explains the invalid
placement; it is not a recorded live E-open reproduction.

## Exterior clearance

The existing `crate` factory defaults to size 1.25 and supplies a collider
of width 1.25 and depth `1.25 * 0.84 = 1.05`. At `(40, -4)`, its whole
collider footprint is x `[39.375, 40.625]`, z `[-4.525, -3.475]`.

- The nearest front wall edge is z `-5.875`, leaving 1.35 of planar
  clearance to the crate's rear edge. Its small front latch protrudes
  toward positive z, farther away from the wall.
- The existing solid cover at `(33, -3)` has width 4.5 and depth 0.7 in
  `map-sawmill.js`; its eastern edge is x `35.25`, leaving 4.125 to the
  crate's western edge.
- The existing conveyor in `dist/js/view/world/sawmill-equipment.js` is centered
  at `(47, 0)`, with width 2.7 and depth 10. Its western edge is x `45.65`,
  leaving 5.025 to the crate's eastern edge.
- The loading apron model in `sawmill-equipment.js` is centered at `(47, 0)`
  with width 30 and depth 13. Its bounds x `[32, 62]`, z `[-6.5, 6.5]`
  contain the relocated crate footprint.

The same loop still generates the model with `crate(root, x, h(x, z), z, ... )`
and creates the loot spec from those coordinates. `WorldQuery` still obtains
the crate's collider from `userData.collider` and its world transform.
No second crate, replacement collider, interaction exception, wall edit or
room-visibility change is introduced. The separately authored interior
`sawmill-tools` cache at `(40, -11)` in
`dist/js/content/maps/sawmill-population.js` is untouched.

## Initialized-raid migration

`initializeLoot` returns early for an already initialized raid, so changing
the map spec alone would leave its saved container at the old coordinates.
In the existing sawmill migration branch, the correction looks up only
`raid.containers["crate-4"]` and changes only z from `-6` to `-4` when both
x is exactly 40 and z is exactly -6. Other maps, missing containers and
containers at any other coordinates are untouched. Re-entering initialization
after migration does nothing, because the old-coordinate guard no longer
matches.

The existing container object and grid are retained. No item creation,
reroll, refill, ID change, quantity change, searched reset or discovery
mutation is added. The crate's y value is untouched, including an existing
null/absent y: `nearby()` retains its normal fallback to the matching world
crate's minY, then the queried floor height. Fresh crates also retain the
original `spec.y ?? null` convention. This migration adds no immediate save
or new snapshot timing; the normal session save lifecycle persists the
corrected coordinate. The pre-existing office document-case migration remains
unchanged.

## Verification boundary

Verification consists only of source inspection, `node --check` for the two
changed JavaScript modules and `git diff --check`. No tests, harness,
simulation, build, commit, publication, browser/Mac input or upload is part
of this correction. Ordinary real-player QA still needs to confirm exterior
approach, prompt selection and E-open for a fresh raid and a resumed old raid,
including unchanged contents and partially completed discovery. The geometric
clearance above is source-derived, not observed gameplay acceptance.
