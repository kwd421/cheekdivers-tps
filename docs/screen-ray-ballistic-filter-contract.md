# Screen-ray and ballistic-filter source contract

## Shared screen conversion and scratch ownership

`dist/js/engine/lib/geometry/screen-coordinates.js` exports
`screenToNdc(out, x, y, width, height)`. Screen x/y and viewport width/height
are pixels. `out` is a mutable Vector2-compatible object whose `set(x, y)`
returns itself. The existing expressions produce dimensionless NDC x/y, write
them to the caller's `out`, and return that same object. No clamping,
normalization or invalid-input guard is added.

The only consumers are `AimRig.refreshWeakTargets` and `sampleTarget` in
`dist/js/rules/combat/aim-rig.js`. Each AimRig owns one dedicated `rayNdc` Vector2;
it is separate from `screen`, which remains recoil-adjusted pixel state.
There is no module-global scratch. The helper retains no input or output.
Calls with distinct outputs are independent; each call overwrites its output.

The installed Three.js `Raycaster.setFromCamera` reads the coordinates
synchronously to write its internal ray, without retaining the coordinate
object. Reusing `rayNdc` after that call cannot change an already-written ray.
The existing shared Raycaster still provides synchronous mutable ray state;
this change does not introduce support for reentrant actor queries or retaining
that ray across another AimRig ray preparation.

Both conversions keep their original divisions, multiplication/subtraction
grouping and camera call positions. Camera/ADS update ordering, query cadence,
random draws, visibility/head eligibility and actor hit ordering are unchanged.
`sampleTarget` retains its original fresh Vector3 result and off-pointer clone.
PlayerController, AimWarning and all other screen conversions are untouched.

## Private ballistic predicate

`dist/js/rules/game/sight.js` owns a private `ballisticPassThrough(record)` predicate
and private four-kind array: fence, wire-fence, railing and grating. The helper
retains `record.bulletPassThrough || kinds.includes(record.kind)`, including
short-circuiting before the kind read. The array is never exported or mutated.
These are game query rules, not geometry-library rules.

`SightQuery.trace` retains its earlier disabled/ignored-door checks and vision
occlusion filter. The new predicate runs only after those checks and only for
`!vision`, exactly where the former inline ballistic expression ran.
`traceProjectile` retains `record.disabled || predicate(record)`, so disabled
records still short-circuit before any pass-through property read.

Candidate collection/order, dynamic/static separation, terrain/roof work,
strict sight endpoint tolerance, inclusive projectile endpoints, t/null/all
return ownership, hit sorting and equal-distance ties remain unchanged.
No new cache, query result, broadphase integration or policy flag is introduced.

## Source construction change and verification limits

For R executions of the two AimRig conversion sites, R explicit temporary
Vector2 constructions are replaced by one Vector2 per AimRig instance.
For P ballistic evaluations that reach the kind test, P explicit four-kind
array literals are replaced by one private array at module initialization.
Other query/result constructions are unchanged.

These are source construction counts, not measured heap allocations or bytes;
V8 may eliminate temporaries. No FPS, CPU or GC improvement is claimed.
Verification is limited to source comparison, scratch-lifetime/dependency
review, JavaScript syntax and whitespace/diff checks. No runtime queries,
tests, harnesses, simulations, benchmarks, builds, commits or publication are
included. Existing deployed v211 QA runs against its unchanged artifact.
