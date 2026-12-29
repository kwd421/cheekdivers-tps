# Conservative terrain ridge-support rejection

## Evidence and scope

The saved v208 CPU profile's bundle fingerprint was `a4c8e5998d4e0b9f`.
Its hottest supplied game self node, anonymous raw line 52144:11 with 14,735
samples, maps to the returned `makeValleyHeight` closure at bundle line 52145
and `dist/js/view/world/sawmill-landforms.js:20`. A supplied stack includes
`advancePaths` -> navigation -> `canStand` -> sawmill height -> this closure.
These whole-profile sample counts include startup/input and are not durations.
At the initial checkpoint, negative time deltas had not been reconstructed,
so attribution to a particular long callback was unavailable. Subsequent
reconstruction using the official signed cumulative-delta interpretation and
stable timestamp sorting was validated. The resulting point samples remain
sample counts, not milliseconds; they do not establish a cause of a 33 ms gap
or GC.

Only zero-contribution ridge evaluations change. Terrain baseline/river
calculations, bridge ramps, query coordinates, gradient/footprint samples,
collision rules, navigation budgets and rendering matrices are unchanged.
No terrain cache, approximation, new data structure or setup allocation is
introduced.

## Support proof and assumptions

For the current radius-factor coefficients, sine bounds give
`0.865 <= radiusFactor <= 1.135`. A ridge contribution is nonzero only when
`v < 1.1`, so its normalized radial support lies below
`1.1 * 1.135 = 1.2485`.

After computing the original normalized dx/dz, the new guard rejects only
`abs(dx) > 1.25` or `abs(dz) > 1.25`, with both coordinates non-NaN. The
normalized radius is at least either absolute component. Rejected points are
therefore outside support with a conservative 0.0015 margin; the original
`smooth(0.76, 1.1, v)` clamps to exactly 1 and its ridge term is exactly +0.
The strict guard retains the original calculation at rectangle equality.
Rectangle corners can retain unnecessary work but cannot reject a point inside
the ridge support under ordinary floating-point math.

This proof depends on the five current finite authored records, positive
rx/rz and positive finite heights, the existing radius-factor coefficients and
the 1.1 smooth endpoint. Current source does not mutate these exported records.
Changing those assumptions requires reviewing or removing the bound; 1.25 is
not a general bound for arbitrary ridge coefficients or invalid records.

Each rejected ridge still executes `bank += 0` in its original position.
Non-rejected ridges retain their exact v expression, smooth expression and
arithmetic grouping/order. Ridge iteration and the final return expression are
unchanged. If either normalized coordinate is NaN, the guard falls through to
the original computation, even when the other axis is outside the rectangle.
Non-NaN infinities yield the same zero ridge term for the authored records;
baseline and final nonfinite propagation are left unchanged.

Thus each queried height preserves the original ridge sum. Existing
finite-difference gradients, footprint floors, bridge approaches and clearance
thresholds consume those same heights without resampling or approximation.

## Bounded operation reduction

Each rejected ridge skips one `Math.hypot`, one `Math.atan2`, two `Math.sin`
calls, radius-factor/division work and one `smooth` evaluation. The guard adds
scalar comparisons and up to two `Math.abs` calls. At most five ridge
evaluations are rejected per height query. Worst case rejects none and adds
guard overhead; complexity remains O(number of ridges).

Rejection frequency, net CPU benefit, allocation effects and FPS improvement
have not been measured. This change makes no claim about the recorded GC
pauses or individual worst frames.

## Verification limits

Verification is source review, `node --check dist/js/view/world/sawmill-landforms.js`
and diff/whitespace checks only. Production height/navigation parity remains
unverified. No tests, harnesses, simulations, gameplay/browser/Mac runs,
builds, commits or publication are part of this source checkpoint.
