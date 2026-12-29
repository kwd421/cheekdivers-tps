# Ground-cover startup contract

`dist/js/view/world/ground-cover.js` indexes road segments once per ground-cover
construction. The index is a candidate filter; only the existing
`segmentDistance(x, z, ...a, ...b) < path.w / 2 + 0.7` comparison excludes grass.
Road points and widths must remain immutable during construction, as they do
in the current sawmill caller with its pure river and height callbacks.

## Preserved output

- The seed remains `8841`, with 15,500 candidate iterations in the same order.
- Candidate coordinates, all preceding exclusions, random-call order, accepted
  instance order, height lookup, scale, rotation, geometry, materials, colors,
  matrices, and shadows are unchanged.
- Segments enter each bucket in the existing path/segment order. The index makes
  no random calls and does not alter roads, terrain, or rendering state.

## Conservative, bounded candidate index

- Candidates lie in `[-103, 103) x [-98, 98)`. Eight-unit cells cover that exact
  rectangle with 26 columns and 25 rows.
- A segment's endpoints bound every point selected by the narrowphase's clamped
  projection. Expanding the endpoint bounds by the exact exclusion radius
  therefore includes every point that can satisfy the strict distance test.
- The indexed bounds include an extra cell on every side. Indexed endpoints and
  radii must be finite, have magnitude at most 1,048,576, and use two-coordinate
  endpoint arrays. At that magnitude, subtraction and projection roundoff is
  far smaller than the eight-unit collar, including points near cell boundaries.
- A zero-length segment still gets its radius-expanded point bounds. Large
  widths are clipped to the grid, never capped in the narrowphase. Non-finite,
  extreme, negative-radius, or differently shaped inputs enter every bucket and
  keep the original narrowphase spread arguments.
- Each segment inserts into at most the fixed 650 cells. Bounds wholly outside
  the candidate rectangle can produce an empty insertion range. No grid loop
  scales with out-of-domain coordinates or a large width.

Consequently a bucket may contain extra segments, but cannot omit a segment
that would exclude one of the existing grass candidates. Equal exclusion
decisions preserve the complete random stream and the resulting instance data.

## Verification boundary

Syntax (`node --check`) and whitespace/diff checks are static checks only.
No game execution, output-comparison harness, simulation, or scripted gameplay
is required or introduced by this change.

The expected startup CPU benefit is unmeasured. It needs comparable manual
before/after browser Performance recordings of raid startup, plus a visual
check of ground cover and road clearances. This change is not evidence of a fix
for a separate moving-camera hitch at the first camp.
