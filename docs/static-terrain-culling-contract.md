# Static terrain culling contract

Source change, 2026-10-09. Final `compileStaticWorld()` compilation partitions
large immutable `visionTerrain` meshes into 32-world-unit X/Z cells, after all
map construction, harbor ground recoloring, and scenery batching. This is a
draw-submission and static-transform optimization, not a terrain-resolution or
gameplay change.

## Preserved source data

- Each original indexed triangle enters exactly one bucket, selected by its
  world-space centroid. Its three original index values and winding are kept
  together, in original order within that bucket. No triangle is clipped,
  dropped, simplified, regenerated, or duplicated across cell boundaries.
- All original vertex BufferAttribute objects are shared unchanged. Position,
  normal, UV, color, normalized/component format and any extra attributes remain
  exact; no vertex-normal calculation or world-space attribute baking occurs.
  In particular, neighboring triangles retain the same original seam normals.
- Every chunk stays under the original parent with the original local/world
  transform, material, visibility, layers, frustum-culling flag, cast/receive
  shadows, render order, custom shadow materials and render callbacks.
- `visionTerrain` and the rest of the source mesh metadata remain present. Only
  a `staticTerrainChunk` marker and a descriptive chunk name are added.
- Terrain's existing `groundSurfaceHeight` closure retains its exact original
  position attribute and interpolation formula. Height queries, analytic height
  callbacks, collision/surface metadata, seeds and ground-cover placement are
  unchanged. Harbor's authored colors are already final when partitioning runs.

The supported sources are large (at least 4,096 triangles), complete indexed
triangle draws with a single opaque material, no morph targets, and private
geometry. Instanced, skinned, batched, interactive, non-frustum-culled, child-
bearing, shared-geometry and protected/animated subtrees are left alone. Small
AI-lab ground therefore keeps its original single draw. Current production
grounds meet these source conditions.

## Bounds, consumers, and ownership

Each chunk's local bounding box contains every vertex referenced by its index
subset, including the complete triangles that cross cell edges. Its bounding
sphere conservatively encloses that box. These explicit bounds are essential:
default geometry bounds computation would see the full shared position array
and restore whole-map bounds. Native camera and sun-shadow frustum culling can
then omit cells whose conservative bounds are entirely outside the frustum.

`staticTerrainChunk` excludes chunks from both later scenery batching and repeat
terrain partitioning. It prevents a repeated compile from merging the cells
back into one material-wide draw, or cloning/transforming the full shared
attributes per cell. The raid's final `batchStaticMeshes` also preserves
these chunks, so a larger field still uploads one shared vertex grid.
Paint layers use the same cells and skip those without any painted texels
in their bounds, including the linear filter's fringe.

Existing VisionDepth static baking reads `index.count` and referenced indices;
it still receives every original opaque terrain triangle with the same world
transform and structural marker, and makes its own independently bucketed
position-only proxies.
It does not clone or transform the full shared attribute array per cell.
VisionFloor/WorldQuery use unchanged height/surface APIs. PlayerVision shares
its material clone across same-material terrain cells. Renderer fitting uses
the explicit bounding boxes; mesh raycasts use explicit bounds and indices.

Vertex buffers remain shared by BufferAttribute identity in Three r180's
WebGLAttributes cache. The detached source geometry is deliberately not
disposed: its attributes are still used by the chunks and height lookup.
Existing main and lab world teardown removes the root, then disposes every
owned chunk geometry synchronously before rendering again. Removing a shared
attribute buffer more than once is a no-op in that cache. These chunks are
whole-map-owned: individually disposing one while siblings remain live would
remove their shared GPU attributes and is unsupported. Later code must not
mutate the static vertices or replace/recompute chunk bounds from whole arrays.

## Immutable chunk matrices

Partition entry initializes local/world matrices with `root.updateWorldMatrix`
before `source.clone(false)` copies them. Each chunk returns to the identical
source parent, then disables `matrixAutoUpdate` and `matrixWorldAutoUpdate`.
Current production terrain parents and map roots keep fixed identity transforms
under `RenderSystem.scene`; terrain callbacks do not mutate transforms. This
removes per-chunk local composition/world multiplication during scene updates;
scene traversal and culling still run.

Before a future chunk or ancestor transform/parent change, restore both flags
on affected chunks and update their local/world matrices after final placement.
In installed Three r180, `updateMatrixWorld(true)` still skips recomputing
`matrixWorld` when `matrixWorldAutoUpdate` is false: `force=true` alone cannot
refresh frozen leaves. No FPS or whole-machine speedup has been measured.

## Work removed and added

Before this change each visible terrain bounds intersection submitted the
entire ground to that render pass: sawmill 58,450 triangles, railyard 61,824,
harbor 76,400, clinic 18,000. These counts follow directly from the existing
PlaneGeometry segment dimensions and are not runtime measurements.

Afterward a render pass submits only intersecting cells' original triangle
subsets. Total world triangle count, material work per visible fragment,
terrain GPU vertex storage, player-vision proxy triangle count, visibility
depth resolutions/pass counts, sun settings and rendering resolution are
unchanged. No draw work is saved when all cells intersect a pass.

Added work is one final linear triangle-bucketing/bounds pass, per-cell Mesh,
BufferGeometry, index-buffer and bounds objects, and per-frame scene traversal,
frustum checks and draw calls for visible cells. The current origin-aligned
grounds span at most 64 cells (clinic 48); index subsets together contain the
same number of indices as the original ground. Scenery material batching is
unchanged. Smaller camera views can submit fewer terrain vertices; broad
overview or sun frustums can see most/all cells and pay more draw overhead.
The cost tradeoff is unmeasured, and this does not prove a 56–57 FPS or new-area
hitch fix.

## Verification boundary

Only syntax (`node --check`) and static source/diff review were performed. No
game execution, tests, simulation, output-comparison harness, build, browser,
benchmark, commit or publication is part of this change.

Manual validation remains necessary: compare the same machine, map, position,
camera direction, resolution and sun setting before/after; record frame-time
and submitted triangle/draw-call changes in ordinary traversal and whole-map
views; compare first arrival in a new area with a repeat pass; inspect terrain
cell edges while moving/turning, harbor cliff colors, lighting, sunlight and
player-vision occlusion at slopes/doorways; check height-dependent movement,
fresh entry, resume, map switch, reentry and resource release. Keep this change
only if the measured reduction outweighs the additional draw/traversal cost.
