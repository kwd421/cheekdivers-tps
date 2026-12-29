# Small repeated-query reductions

2026-10-09, source-level changes without cadence or approximation changes:

- `RaidInventory.nearby` performs its identical planar `Math.hypot` and
  `dist >= best` rejection before scanning collider records for a crate or
  looking up its floor. Candidate order, preferred ID, empty-drop filtering,
  corpse candidates, strict distance ties and near-candidate height/LOS rules
  are unchanged. No spatial cache or throttling is introduced.
- `makeValleyHeight` evaluates the current pure sawmill `riverX(z)` once per
  query instead of three times. Its sole caller is the authored sine function.
- The sawmill height wrapper reuses its original `baseHeight(x,z)` value in
  bridge ramps, preserving arithmetic order and sequential updates of `y`.
  Terrain shape, navigation sampling and all height thresholds are unchanged.
- `SightQuery.trace` passes its per-trace candidate `Set` to
  `WorldQuery.nearby`, which appends without clearing. Callers that omit the
  optional accumulator still receive a fresh `Set`. For planar distance `d`,
  the existing `max(1, ceil(d / 2)) + 1` sample calls no longer allocate their
  own temporary `Set` or copy its records into the trace's candidate `Set`.
  The per-trace candidate `Set` remains local; no shared scratch state is used.
  Dynamic records are still added first on every sample, with live references;
  sample order, `xx`-outer/`zz`-inner cell order and record order are unchanged,
  preserving stable equal-`t` hit ties. Filters, ignored doors/crates,
  vision/bullet pass-through, endpoint/floor/terrain rules, ray cadence,
  sample spacing, actor count and `traceProjectile` are untouched.
- `PathRequest.step` passes its immediately preceding `floorAt(x,z)` result
  to the existing `Navigation.stand` floor-sample argument for each direct-path
  sample. This removes the identical center-floor query in `WorldQuery.canStand`.
  The current authored terrain, water, walkability and surface callbacks are
  read-only during this synchronous sample. The sawmill bridge's `enabled`
  callback reads `bridgeRepaired`; approach `heightFn` calls the pure height
  function. No mutation occurs between the original floor query and `stand`.
  Every sample still obtains a fresh floor result, so bridge repair and other
  live surface state remain visible without a cross-sample or cross-frame cache.
  The independent footprint samples, gradient and collider checks, their order,
  0.18m sample spacing, height inequalities, deadlines and path-work budgets are
  unchanged. `segment`, `destination`, request-local A* samples and
  `resolveMove` are untouched. Faster sample work can allow more samples within
  an unchanged wall-clock budget; identical path-completion frames are not
  established by source review.

The smaller-buffer v178 actual CPU trace identified recurring inventory-nearby
and terrain-height work. It did not reproduce the full-size frame spike, and
does not establish a speedup from these edits. Source/diff and JavaScript
syntax checks passed; actual performance and interaction parity remain to
verify. The sight-candidate change reduces the source-derived temporary
allocations and copy loop only; it establishes no FPS or whole-PC speedup.
The direct-path change removes one center-floor query and its result allocation
per examined direct sample; its actual cost and interaction parity remain to
verify in production gameplay.
No simulation, game execution or test harness was used for this patch.

## Movement-local floor reuse

2026-10-11, source-only reduction in `WorldQuery.resolveMove`:

- The private `traversable` helper returns its already-computed center floor
  on success and `null` on either failure path. Its callers use truthiness,
  preserving the original diagonal, X-only, then Z-only fallback order and
  continuing to the next microstep when all three fail. The selected candidate's
  floor replaces the immediately repeated center query before collision.
- That selected floor remains fixed throughout the existing collision loop,
  preserving its vertical filters even when a contact changes X/Z. A local
  `hadContact` boolean accumulates successful contacts across all four passes;
  it is not reset when a later pass has no hit. Any contact forces a fresh
  final `traversable` call, even if corrections return to the original point.
- Only when the entire collision loop has no contact can its final
  `traversable` reuse the selected success: X/Z and old Y are unchanged, so
  its center and four radius-footprint queries would be identical. All
  `canStand` checks remain, including its independent radius-minus-0.006
  footprint, stricter 0.55 height tolerance, gradient and collider checks.
- The final successful floor is passed through `canStand`'s existing
  `floorSample` option and supplies the accepted Y. The explicit option
  object replaces that invocation's existing default `{}` object; no extra
  floor result, array, persistent cache or shared scratch is introduced.

Reuse is confined to one synchronous microstep. Current height, water,
walkability and surface callbacks are read-only. In the sawmill, the bridge
`enabled` callback only reads `bridgeRepaired`, and approach `heightFn` calls
the pure height function. Mission bridge repair and door updates occur
outside each `resolveMove` call. `nearby`, `contains` and `circleContact` have
no mutation callbacks; they read plain collider records. No callback or yield
can change those inputs between the reused evaluations. Each new movement
call still reads live bridge and door state. If future callbacks become
stateful, re-entrant or mutate surfaces/colliders during collision, this
lifetime must be reviewed; zero contacts alone would no longer prove reuse
validity.

Subdivision, fallback order, collision candidate/pass order, four-pass limit,
0.003 correction, radius, actor height, 0.42/0.62 step limits, 0.6/0.55
footprint limits and 0.95 gradient limit are unchanged. Navigation methods,
sampling, work budgets, cadence, movement and blocked-progress thresholds are
untouched.

For an accepted microstep, center reuse removes three `floorAt` calls and
their result objects: before collision, inside `canStand`, and accepted Y.
For an accepted wholly contact-free microstep, skipping the final
`traversable` additionally removes five calls: its center and four footprint
queries. These counts do not overlap. A single-microstep accepted
contact-free call therefore goes from eighteen to ten `floorAt` calls,
including the unchanged initial-position sample. Rejected candidates and
contacted steps have different counts. Existing footprint arrays remain;
skipping an identical helper call also avoids that call's footprint array
constructions. These are source operation counts, not measured allocations,
CPU savings or FPS improvements.

The supplied actual v246 Mac trace identified recurring `_floorAt`,
`canStand` and `resolveMove` work, but does not measure the saving from these
edits or the eligible branch frequencies. Their sampled inclusive costs
overlap and must not be added. This reduction does not establish a fix for
historical route blocking or gameplay parity. Verification is limited to
source review, JavaScript syntax and diff/whitespace checks; no tests,
harnesses, simulations, builds, game/device runs, commits or publication are
part of this checkpoint.

## Path bookkeeping

2026-10-11, source-only reductions in `PathRequest.edge` and `advancePaths`:
The edge retains its first endpoint sample for only the final substep. Its
sole caller supplies integer lattice neighbors with deltas -1, 0 or 1, so
interpolation at `i === count` is exactly the endpoint and the same cache
key. The request-local sample Map is not cleared or replaced during the
synchronous edge check. Endpoint-first rejection, every intermediate sample
and every height comparison, including the final 0.42/0.62 limits, remain.
An edge reaching its final substep avoids one cached `sample` lookup and
key calculation; an earlier rejection avoids none. No floor query is removed.

The final pending-path count scans the existing dense enemy array with the
same `request?.status === "searching"` predicate, including dead enemies.
It avoids the temporary filtered array; the initial alive/searching filter,
queue order, report metrics, timing calls, per-request `workMs`, budgets and
cadence are unchanged. These are source-operation savings, with no measured
CPU/FPS gain or hitch-cause claim; completion frames are not established.
Verification uses source review, JavaScript syntax and diff/whitespace checks
only, without tests, harnesses, simulations, instrumentation, builds,
game/device/browser runs, commits or publication.
