# Scalar sight-volume query contract

## Current ownership after geometry extraction

The original scalar cleanup and its verification limits are recorded below.
Its unchanged `hitVolume` body now lives in
`dist/js/engine/lib/geometry/volume-query.js` as `intersectVolumeSegmentT`.
`dist/js/rules/game/sight.js` imports it under the original `hitVolume` local name;
`SightQuery.trace` and `traceProjectile` remain its callers. This relocation
preserves the arithmetic, boundaries and ownership contract below. See
`geometry-library-contract.md` for the extraction's separate source checks.

## Scope and ownership

Only the private `hitVolume` helper in `dist/js/rules/game/sight.js` replaces its
temporary containers with scalar locals. Its callers remain `SightQuery.trace`
and `traceProjectile`. The `localPoint` import is removed from this file; the
exported helper and its movement, floor, interaction and depth consumers are
unchanged.

Each call owns all of its scalars. No shared scratch, closure, callback, pool,
transform cache or setup allocation is added. Static collider records are plain
objects constructed by `WorldQuery.addCollider`; live door records are plain
objects refreshed in place by `updateDoor`. Every query continues to read its
current input record and endpoints.

## Arithmetic and boundaries

The two endpoint transforms retain separate angle fallback, cosine and sine
evaluations. Each reads endpoint x/z before the record angle, then computes
cosine, sine, x offset, z offset, local x and local z in the original order.
The formulas remain `dx * c - dz * s` and `dx * s + dz * c`. In particular,
the transformed endpoint difference is not replaced by a rotated world-space
direction, which could round differently.

All x, z and y slab inputs are evaluated up front, in that order, before any
slab can reject the segment. A numeric loop selects those scalar inputs and
processes the same x/z/y sequence. Width/depth bounds still use the original
`-record.w / 2`, `record.w / 2`, `-record.d / 2` and `record.d / 2` expressions.
The conditional swap uses assignments without arithmetic.

The slab body retains:

- `Math.abs(delta) < 1e-8` for parallel and near-parallel directions;
- strict outside comparisons, so origins on slab boundaries remain inside;
- the same `(low - origin) / delta` and `(high - origin) / delta` divisions;
- `Math.max(enter, t0)`, then `Math.min(leave, t1)`;
- `enter > leave` rejection, retaining touching intersections.

The a-frame checks still compute height and slope after successful slabs and
visit side -1, then +1. Their expressions retain the original grouping,
parallel threshold, crossing division, update branches and strict rejection.
No normalization, reciprocal arithmetic, finite-value guard, new epsilon or
clamp is introduced. Zero, signed-zero, infinity and NaN values therefore
retain the existing arithmetic/comparison path; this does not add support for
invalid gameplay inputs.

The final return expression is unchanged. `endpointT === 0` keeps inclusive
projectile endpoints and initial overlap. Other values retain the original
strict sight/sound endpoint tolerance. A zero-length segment inside a volume
is not newly rejected.

## Results and callers

`hitVolume` still returns only a scalar t or null. Its original local-point
objects never escaped, and no input is mutated. `trace` and `traceProjectile`
retain their candidate collections, filters, iteration order, hit descriptors,
sorting and return ownership. Sight ties retain the existing stable sorted
order; projectile `accept` still keeps the first record at equal t.

The static <= door choice in `ShotResolution.queryMuzzleObstruction` and the
static <= door replacement in `ProjectileFlight.advance` are unchanged. Actor
ties and `record.position.copy(from).lerp(to, limit)` still determine the same
contact-point ownership and interpolation. Exposure output points, retained
hit diagnostics and first-impact point copies are unaffected.

Current downstream uses include actor perception/disclosure, attack lanes and
melee, near-miss/casualty sight checks, sound gain, interaction/loot reach,
aim-warning clipping, muzzle obstruction, static flight caching and live door
flight checks. Ray cadence, sample spacing, terrain/roof logic and gameplay
rules are unchanged.

## Source constructions and profile evidence

Before this change, each helper invocation explicitly constructed two
`localPoint` result objects, one outer slab array and three inner slab arrays,
even if the first slab rejected the segment. Each processed slab with t0 > t1
also constructed a swap array, at most three per invocation. An a-frame volume
reaching its roof checks additionally constructed the two-side array.

For N invocations, the removed source constructions are 6N + S + A containers,
where S is the number of executed swaps (0 <= S <= 3N) and A is the number of
a-frame invocations reaching the roof checks (0 <= A <= N). The scalar helper
contains no explicit object/array construction. These counts exclude engine
iterator internals and all caller/downstream allocations. They are not measured
heap allocations or bytes: V8 may already eliminate some temporary values.

The supplied official allocation profile did not name `hitVolume` or
`localPoint`. Its sampled observe/decide -> transition -> trace path identifies
`Enemy.trace`, the AI diagnostic serialization/console method, rather than
`SightQuery.trace`. `ShotResolution.contact` runs after collision queries and
contains impact work and diagnostic serialization. Neither method's sampled
self bytes identify this helper's allocations. Missing named samples also do
not establish zero allocation. No FPS, CPU, GC or total-allocation improvement
has been measured or attributed to this cleanup.

## Verification limits

Verification covers source review, `node --check dist/js/rules/game/sight.js` and
diff/whitespace checks only. Runtime boundary and interaction parity remains
unverified, including rotated/parallel/reversed segments, endpoint overlap,
a-frame edges, live doors, equal-distance blockers and contact points. No tests,
harnesses, simulations, gameplay/browser/Mac runs, builds, commits or
publication are part of this source checkpoint.
