# Sawmill small building-body batches

Construction-only change, 2026-10-10, based on live v238 source
`7204a3875554cb74048d8e0097bda6c5eff70265`.

## Scope and preserved contract

Only the fixed building-body call in `compileStaticWorld()` selects a minimum
of two when `map.id === "sawmill"`; other maps retain six. The generic
`batchSubtree()` default, separate roof/door calls and map-root minimum remain
six. Lab 06 (`bridge`) calls `createSawmill()`, which compiles with the Sawmill
ID before the lab changes it to `ai-lab`, so it receives the same batches.

The existing key is unchanged: material UUID, cast/receive shadows, occluder,
vision-occluder permission, vision-terrain flag, player-occlusion kind and
render order. Existing fixture adoption and per-building ownership stay intact,
including fragment-position room permissions. Roofs, doors, registered animated
objects, the repair bridge and other held objects keep their existing protected
boundaries. Vertices still bake through the exact root-local transform; merged
leaves retain their frozen local and world matrix initialization under the final
fixed parent. No per-frame work, authored geometry, materials/window colors,
terrain, colliders, rooms or actor code changes.

## Source-derived opportunity and tradeoffs

The prior read-only audit identified 149 fewer template meshes per completely
submitted pass across the 12 authored Sawmill buildings: 60 window frames,
mullions and sills; 22 doorway trim; 48 default crate bodies and labels;
18 cabin chair parts; and one mill upper-window strip. This is a source-derived
estimate, not a measurement. Bounds-dependent adopted fixtures are excluded
from that count. Counted candidates use shared cached Box/RoundedBox geometry
and have no returned direct references; no custom layers or render callbacks
were found in those authored candidates. This does not establish that the
generic compiler is safe for arbitrary future content.

Smaller groups can require more construction-time nonindexed baking and merged
geometries. Broader merged frustum bounds can submit additional triangles.
Runtime performance, actual draw counts and appearance remain unverified;
no runtime improvement is guaranteed.

## Verification boundary

Source review, `node --check dist/js/engine/core/static-world.js` and
`git diff --check` only. No executable tests, harnesses, simulations, build,
browser/game/Mac execution, benchmark, commit or deployment was performed for
this source change.
