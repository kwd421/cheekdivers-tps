# Sign-side batching contract

Source-only candidate, 2026-10-09, based on public v187 (`a102a7a`). Only
`sign` in `dist/js/view/world/geometry.js` consolidates the first four side groups
of each newly owned sign geometry. The six-slot material array remains
`[background, background, background, background, label, background]`.
The earlier unpublished log-cap merge is unchanged.

## Preserved geometry and behavior

Installed Three r180 creates indexed `BoxGeometry(w, h, 0.08)` groups with
starts 0, 6, 12, 18, 24 and 30, each with count 6 and material indices 0–5.
The first four groups cover +X, -X, +Y and -Y. The +Z front at material index 4
uses the label texture; the -Z rear at material index 5 uses the background.

The merge requires six groups, identical first-four materials, the original
material-index sequence, positive triangle-aligned counts, contiguous ranges
starting at zero and complete indexed-buffer coverage. Layouts failing this
guard retain their original groups. The merged range is derived from the
actual first and fourth groups; no face ranges are hard-coded. For the current
constructor this leaves `{start:0,count:24,materialIndex:0}` plus the untouched
front `{start:24,count:6,materialIndex:4}` and rear
`{start:30,count:6,materialIndex:5}`. The rear is not moved before the front to
create a two-group layout.

Index data, vertex positions, normals, UVs, winding and triangle order are
untouched. All 12 triangles remain. Label textures, materials, depth/stencil
state, mesh/parent transforms, geometry ownership, disposal, shadows, culling,
visibility, collision and gameplay stay unchanged. Material-array meshes
still bypass general static batching.

`material(bg)` caches the background object. Current room/visibility clones
cache by source material and per-mesh context; stencil blocker and
player-vision wrappers likewise reuse the same source material/context.
Therefore the side slots remain identical after these wrappers. Signs retain
`visionOccluder = false`, so vision-depth baking still excludes them.
Side ray hits formerly using material indices 1, 2 or 3 now report 0; front
and rear retain 4 and 5. Triangle `faceIndex` remains unchanged. The current
ray consumer resolves the identical background material through the array
and has no side-index gameplay dependency. No sign-specific group-dependent
render/shadow callbacks or custom depth/distance materials are installed.
Future distinct side materials, index-dependent behavior or group-dependent
callbacks need review or separate groups because callback invocation count
drops.

## Bounded rendering benefit

Three's main and shadow renderers submit each visible material group
separately. Each participating sign therefore changes from six to three
main-pass submissions and six to three sun-shadow submissions when that
pass renders the sign. Object traversal, per-mesh frustum tests, geometry
updates and triangle counts are unchanged. The main renderer also loses
three render-list entries and three per-item model-view/normal-matrix
calculations; the shadow renderer already computes model-view once per mesh.

The sawmill authors 17 unconditional signs: 12 named-building labels,
`FOREST SERVICE`, `SAFE LOAD 5T`, tower `07`, `REPAIR` and `STARTER SUPPLIES`.
One additional `RETURN` sign depends on the north-return standability check.
The upper bound is 51 fewer submissions per pass for 17 signs, or 54 if all
18 exist and submit. Actual counts depend independently on sign visibility,
camera/shadow frustum culling and shadow state. The same local change applies
to other calls to `sign`; their scene totals are not quantified here.

Installed Three resets `renderer.info` after shadow rendering, so reported
draw/triangle telemetry covers the main pass only. `rendererOther` includes
shadow work and other render work, including possible CPU driver waits; it
is not an isolated draw-submission or GPU duration. No saved time or FPS
improvement has been measured. Public v187 QA does not validate this
unpublished candidate.

Verification is limited to source review, `node --check` and
`git diff --check`. No tests, harness, simulation, build, browser/Mac
execution, benchmark, new GPU query, commit, push, deploy or upload is part
of this change.
