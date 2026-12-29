# Reusable geometry library contract

## Scope and real consumers

`dist/js/engine/lib/geometry/rotated-rect.js` owns the existing `localPoint`,
`contains` and `circleContact` helpers. `dist/js/rules/game/world-query.js` imports
`contains` and `circleContact` for its floor, standing and movement queries,
and continues to export `localPoint` and `contains` from the original path.
Existing consumers such as `dist/js/game/vision-depth.js` retain that import.

`dist/js/engine/lib/geometry/volume-query.js` owns two separate existing query bodies:

- `intersectVolumeSegmentT` is imported as `hitVolume` by
  `dist/js/rules/game/sight.js`, serving `SightQuery.trace` and `traceProjectile`.
- `intersectVolumeRayDistance` is imported as `aimDistance` by
  `dist/js/rules/game/interaction-target.js`, serving the local loot/door choice in
  `selectInteraction`.

The library imports no game modules. It uses plain records and coordinate
inputs; the rectangle helper retains the existing `engine/lib/math/scalar.js` clamp.
No aggregate barrel, new result object, cache, flag or normal calculation is
introduced.

## Units, geometry and miss values

Records retain `x`, `z`, `w`, `d`, `angle`/`rotation`, `minY` and `maxY`.
Coordinates, sizes and contact depths are world units; angles are radians.
`localPoint` returns the existing local x/z object. `contains` returns a
boolean with inclusive rectangle boundaries and its existing margin.
`circleContact` returns the existing world x/z contact normal and depth, or
`null`; exact tangency remains a miss.

`intersectVolumeSegmentT(record, from, to, endpointT)` returns a scalar
fraction along the supplied finite segment, or `null`. It retains the existing
rotated box and optional `a-frame` checks. `endpointT === 0` keeps inclusive
projectile endpoints and initial overlap; other values retain strict endpoint
tolerance. `SightQuery` still chooses that tolerance.

`intersectVolumeRayDistance(record, ray)` returns the existing ray parameter,
which is a world distance when the world direction is normalized, or
`Infinity` on a miss or missing record. It retains a semi-infinite rotated-box
query, including zero for initial overlap. It does not apply the segment
helper's `a-frame` planes. No direction normalization is added.

These functions remain separate because their parameterizations, endpoint
policies, miss values and arithmetic paths differ. No finite-value guard,
epsilon, clamp or invalid-input behavior is added.

## Behavior and allocation preservation

All five moved function bodies are byte-identical to their pre-extraction
bodies. Only module ownership and the two public query names change.
Arithmetic grouping, evaluation order, comparisons, NaN/signed-zero paths,
input reads and result ownership are preserved. In particular, the segment
helper retains the scalar body with no explicit object/array construction
documented in `sight-volume-scalar-contract.md`; the other helpers retain their existing
local objects, arrays and contact results.

Callers keep their original local names and bodies. Broadphase candidate
collection, tie ordering, terrain and roof queries, vision/ballistic filters,
door state, hit points, damage and save formats remain owned by those callers.
GPU vision depth and room/roof disclosure are separate from these CPU helpers.

## Verification limits

Verification is limited to before/after source-body and caller-body comparison,
relative import review, JavaScript syntax checks and whitespace/diff checks.
No tests, harnesses, simulations, gameplay/browser runs, benchmarks, builds,
commits or publication are included. Runtime behavior and performance have
not been measured by this extraction.
