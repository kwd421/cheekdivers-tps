# Synchronous navigation candidate floor reuse

2026-10-11, source-only reduction in `Navigation.segment` and `destination`.
Each visited candidate obtains one fresh local `floorAt` result, passes it
through the existing `stand`/`canStand` `floorSample` option, and uses its Y
only after clearance succeeds. No floor data is reused across candidates
or calls.

`canStand` retains every walkability, gradient, independent four-point
footprint, height and collider check in the same order, including live
door-open/locked filtering. Segment subdivision and its initial-position
floor query, 0.18 spacing, 0.42/0.62 step limits and early returns are
unchanged. Destination retains its original-first, ascending-radius,
ascending-angle candidate order, selected coordinates and null return.

Reuse is supported by current production callbacks: authored map height,
water and walkability checks are read-only, the sawmill bridge `enabled`
only reads `bridgeRepaired`, and its approach
`heightFn` calls the pure height function. `nearby`, `contains` and
`circleContact` only read plain collider records. These navigation calls
have no yield or mutation callback; mission bridge repair and door updates
occur outside them. Each candidate still reads current floor/surface state
and independently checks current doors. Stateful/re-entrant callbacks,
getter-backed records or custom world/stand overrides would require a new
equivalence review.

One `floorAt` call and result object is removed per candidate whose
`stand` succeeds, even if segment then rejects its height step. Candidates
whose `stand` rejects retain their original floor-query count. A wholly
standable n-sample segment therefore goes from `1 + 6n` to `1 + 5n`
`floorAt` calls. A successful destination removes exactly one call, from
six to five at its accepted candidate; earlier rejected candidates are
unchanged. An unsuccessful destination removes none.

These are source-operation counts, not measured CPU/FPS gains. Navigation
request caching/edges, budgets, cadence and movement are unchanged; faster
segment work can affect progress within existing wall-clock budgets, so
identical path-completion frames are not established. Verification is
source review, JavaScript syntax and diff/whitespace checks only. No tests,
harnesses, simulations, instrumentation, builds, game/device runs, commits
or publication were used. Generated bundles remain unchanged.
