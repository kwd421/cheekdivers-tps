# Log-cap batching contract

Source-only candidate, updated 2026-10-10. `trunkPile` in
`dist/js/view/world/geometry.js` consolidates the two caps of each newly owned log
geometry, then explicitly registers the original pile and its original bodies.
`dist/js/view/world/static-log-piles.js` merges eligible bodies within that pile only.
The material array remains `[bark, wood, wood]`.

## Preserved geometry and behavior

Installed Three r180 creates indexed `CylinderGeometry(0.34, 0.38, length, 10)`
groups `{start:0,count:60,materialIndex:0}` for the torso,
`{start:60,count:30,materialIndex:1}` for the top cap and
`{start:90,count:30,materialIndex:2}` for the bottom cap. The merge runs only
with three groups, the expected cap material indices and contiguous cap ranges.
It extends the top group's count to 60 and removes the bottom group, retaining
material index 1. Layouts failing this guard retain their original groups.

The cap-only step leaves index data, attributes and triangle order untouched.
The subsequent pile merge preserves all triangles, winding, positions, normals
and UVs, baking each direct log child's transform into pile-local geometry.
Indexed geometry merging retains the full attributes; complete triangles are
then reordered into one bark range and one cap range. The pile Group, its
transform and ancestry remain intact, including the truck load's nonuniform
scale. No transforms are inverted or baked across ownership boundaries.

The registry is a WeakMap of actual authored objects and original geometries
and material entries, not a name/shape heuristic. Admission requires the exact
two-group layout, 120 indices, 64 vertices and standard position/normal/UV
attributes. Original geometries must be unique in the map and have no ownership
metadata. Each body must remain a direct child, with no independent userData,
children, animations, event listeners, morphs, custom render/shadow/raycast
callbacks or custom shadow materials. Body scale must remain unit scale;
nonfinite or nonpositive-determinant local matrices are rejected. Shadow,
visibility, layers, frustum-culling and render-order state must match within the
pile and are copied. Protected animation, roof and door subtrees are skipped.
Unexpected layout/state leaves the whole pile unmerged.

Per-log material-array objects need not share identity: all three entries must
match by reference, including the two identical wood slots. Shared materials
are never edited or disposed. Only successfully replaced, detached, uniquely
owned body geometries are disposed. Torus rings are untouched by this pass and
retain their existing generic-batching path. Authored collider records and
gameplay references are unchanged; source inspection found no per-log gameplay
or animation references after initialization.

The pass runs after indoor fixture ownership and before generic batching,
visibility wrappers and vision-depth baking. Its output is an ordinary Mesh
with the original three-slot material array and two groups, so general static
batching still excludes it and cannot combine piles. Existing wrappers retain
the shared source materials and building/room ancestry. VisionDepth's ordinary
Mesh path still receives all opaque triangles, now in bark-then-cap order;
no InstancedMesh or collisionInstances is created. The box and sphere are
recomputed over the complete merged pile. Culling is now per pile rather than
per log, so a partly visible pile may submit more triangles than before.

Diagnostic mesh UUIDs, triangle ordering and raycast faceIndex values change.
Bottom caps retain material index 1 from the earlier cap consolidation. These
are identity/index changes, not intentional changes to gameplay surfaces;
normal floating-point transform rounding still applies. Future per-log or
cap-specific behavior requires keeping those bodies separate.

## Bounded rendering benefit

The sawmill authors nine piles and 92 bodies (`5 * 12 + 3 * 8 + 8`). With all
current guards satisfied, the source-derived body group count changes from
`92 * 2 = 184` to `9 * 2 = 18`, a reduction of 166 groups. This is not a measured
runtime draw saving. Actual main and shadow submissions depend independently
on visibility, frustum culling and shadow state, with coarser pile culling after
the merge. Triangle counts are unchanged; body mesh traversal is reduced.

Since v216, `RenderSystem.renderPreparedScene` resets `renderer.info` before
presentation preparation and temporarily disables `info.autoReset`. The CPU-side
draw/triangle counters read in `main.js` therefore aggregate body-depth capture,
shadow rendering and the main scene, rather than main-only submissions. Earlier
vision-depth passes are outside that reset-delimited group. `rendererOther`
includes this render work and CPU driver waits, minus measured scene-world
updates; it is not an isolated draw-submission duration or GPU duration.

The separate asynchronous GPU query is labelled
`presentation-capture-main-render-and-shadows`, with exclusions
`external-vision-depth` and `browser-presentation-compositor`. Its begin/end
brackets enclose body-depth capture inside `renderPreparedScene`, shadows and
the main scene. Older captures used the legacy `main-render-and-shadows` label
even though body-depth capture was already inside the interval; the label
correction does not change timing. This GPU command-stream interval may include
submission gaps; it is distinct from CPU draw counts and `rendererOther` timing.
No saved time or FPS improvement has been measured. Public v221 QA does not
validate this pending source-only candidate.

Verification is limited to source review, `node --check` and `git diff --check`.
No tests, harness, simulation, build, browser/Mac execution, benchmark, new GPU
query, commit or publication is part of this change.
