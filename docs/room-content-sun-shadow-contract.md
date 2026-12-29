# Room-content sunlight shadow contract

Source correction against v255 (`54768baf7d39eb7538aaa3a615f0b40f1751c1c4`),
2026-10-11. The west workshop registration exposes a pre-existing shared
visibility mismatch: room content disappears from the normal color draw but
can still cast sunlight shadows onto visible terrain.

## Existing shadow path

`RenderSystem` uses Three 0.180.0 `PCFSoftShadowMap`. Its directional sun is
the only enabled shadow-casting light; the directional fill does not cast
shadows. Installed `WebGLShadowMap.getDepthMaterial` selects the object's
`customDepthMaterial`, otherwise its standard RGBA-packed `MeshDepthMaterial`.
It does not carry the color material's `onBeforeCompile` room discard into
that draw. Color concealment alone therefore leaves hidden drums, furniture
and floor slabs in the sunlight shadow map.

`WorldVisibility` now installs an owned depth material only on existing
shadow-casting, building-owned non-roof/non-wall meshes. Its standard depth
shader receives the same owner uniform objects as the color shader. Both
use one shared room predicate: the first inclusive local X/Z rectangle wins,
and a fragment is discarded only when that room is unoccupied and its local
Y is at least `reedRoomFloor - .25`. Fragments outside authored rectangles or
below the existing cutoff retain their prior behavior. Occupancy still
changes permissions through `updateRooms`; no separate shadow-room state is
maintained.

The shared world-position injection follows Three's morph, skin and
displacement vertex chunks, then applies batching, instancing and the model
matrix in the same order as `project_vertex`. Static merged geometry can
span multiple rooms: the workshop's slab and merged crate details are gated
per fragment rather than hidden as whole meshes. This does not toggle mesh
visibility or `castShadow`, which the separate physical vision path also
uses.

Structural walls, doors and authored building facades keep their original
sunlight-shadow behavior. Registered roof assemblies still hide through the
existing root visibility switch on entry and restore on exit. No foliage
cutaway, collision, AI sight, ballistic, sound or player-origin vision-depth
rule is added to the sunlight shader.

## Materials, cost and limits

Depth materials are cached at startup by building owner, original depth
override and source material identity. Single-material meshes therefore
retain separate texture/alpha/displacement variants while borrowing the
renderer-copied maps, alpha-test threshold, clipping planes and shadow face
side. The added room discard precedes the standard depth shader's existing
alpha and depth-packing work; those chunks are retained. Existing authored
multi-material room meshes are opaque signs with no alpha-tested or displaced
group silhouette, and retain the same room gate across all their groups.

This adds no render pass, geometry copy, render target, shadow-draw callback,
per-frame scene scan or CPU bounds work. It adds owned material variants and
the bounded room predicate to the existing sun-depth fragments. No measured
performance improvement is claimed.

Teardown restores each changed object's exact prior `customDepthMaterial`
reference alongside its original color material, then disposes only the
owned color/depth clones. Borrowed geometry, maps and original materials are
not disposed by this wrapper. No authored custom depth shader is present in
the current world source. A future supplied override is cloned and its prior
compile hook/cache key retained, but it must retain the standard shader
injection chunks; arbitrary replacement shaders are outside this contract.

Point-light `customDistanceMaterial` shadows are outside this change and none
are enabled in the current renderer. New multi-material meshes whose groups
require different alpha/displacement shader or texture state need a separate
review: Three's single object-level custom depth material does not provide
the default per-color-material variant cache. Dynamic material replacement,
new shadow casters added after visibility construction and changes to the
fixed building transforms are also outside the existing startup ownership
contract.

## Verification

Verification is source review, `node --check` and `git diff --check`. No new
test, harness, simulation, instrumentation or application execution was
added or performed. Runtime visual and performance acceptance remain
unverified; a successful build alone does not establish them.

After authorized publication, inspect the workshop from outside both
apertures, enter each room and cross the open south connection. Hidden slabs,
drums, crates and furniture should leave no independent terrain shadow;
visible-room content should retain its real shadows. Check the first-match
shared boundary, exit/roof restoration, other buildings' opaque signs,
structural walls/facades and repeat raid teardown/re-entry. Keep the separate
physical/player-origin vision behavior under its existing contract.
