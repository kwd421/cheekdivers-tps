# NPC rigid-body diffuse-color batching

Source-only change, 2026-10-10, against the clean v234 checkpoint. Only `Enemy`
sets the built-in courier's `batchNPCBodyColors` option, which defaults to false
and requires `optimize`. Existing head, two hands and two feet are the entire
scope. Torso, moving limb segments, exact helmet/vest/backpack roots, weapons,
player appearance/reveal shaders and generic static-world batching are unchanged.
The Varyag/GLB factory ignores this extra appearance option.

## Source count

The existing material-UUID pass yields 28 default-duck body meshes:
3 torso + 4 upper/lower arm + 6 thigh/shin/knee + 7 head + 4 hand + 4 foot.
The NPC-only path merges the head to 1 and each hand/foot to 1, yielding
3 + 4 + 6 + 1 + 2 + 2 = 18. That is ten fewer body submissions per completely
submitted NPC color or shadow pass. Gear/weapon counts, triangles and player
body/depth/reveal copies are outside this accounting. These are source-derived
counts, not observed renderer totals or a measured render/FPS improvement.

## Eligibility and geometry

Color batching accepts only direct, visible, childless ordinary `Mesh` leaves
using a single plain `MeshStandardMaterial`. Every non-color material property
must match courier defaults (roughness 0.85, metalness 0), including opacity,
side/shadowSide, emissive/intensity, blend/depth/stencil state, fog/tone mapping,
maps, alpha state and shader hooks. Textures, custom material/shader/render hooks,
material arrays, private source materials, existing color/custom attributes,
custom depth/distance materials, morphs, restricted draw ranges, indirect or
interleaved buffers, reflected/singular transforms and unexpected metadata
leave the whole rigid root intact before any cache lookup/replacement.

Ordinary geometry groups on a single-material mesh are safe: Three 0.180's
`WebGLRenderer` material-array branch selects groups, while its single-material
branch submits `group=null` (`node_modules/three/src/renderers/WebGLRenderer.js`,
1784-1806). `WebGLShadowMap` likewise submits the single material with null group.
This covers the authored webbed foot's ExtrudeGeometry cap/side groups. Material
arrays remain rejected; groups are cleared only on newly allocated geometry.

Eligible leaves are partitioned by cast/receive shadow, renderOrder, layers,
frustum culling and exact supported occlusion metadata. Fresh nonindexed buffers
retain UVs and normals; local transforms and normal transforms bake into the same
rigid-root coordinate frame. Each source `Color`'s working-space RGB is repeated
in a new RGB color attribute. A separate cloned, compatible white material enables
built-in vertex colors. Source geometry/materials and the global `material()`
cache are never modified. Output local matrices freeze, while world matrices
remain live under poses and actor movement. Nothing is added per frame.

## Cache, wrappers and ownership

`RigidVisualCache` retains its 64-entry cap, detached node templates and shared
immutable geometry/material references. NPC keys include the color mode/version,
part/palette and source render/occlusion states; existing UUID keys stay separate.
Removed private source geometry is disposed once through the existing Set.
New merged geometry and white materials become shared only if the template is
retained. At capacity they remain actor-owned and appearance disposal releases
them. The helmet's exact protected root stays attached and independently visible.

Construction samples its initial pose and finalizes batching before
`traversal.js` registers scene blocker-stencil wrappers. Presentation clones keep
`vertexColors` and shader hooks. NPC hit-flash clones remain actor-local and
change emissive color/intensity, so baked diffuse colors stay independent of the
flash. Existing cleanup order (feedback, reveal, actor) stays unchanged. Player
construction never opts in; its head-local normal shader and template mode stay
unchanged.

## Verification limits

Checks: source review, `node --check` on the three edited JavaScript files and
`git diff --check`. No game, tests, harness, simulation, browser, build, commit
or publishing was run. Existing Mac QA must establish actual draw counts,
matched render/FPS impact, normal/color/shadow parity, emissive flash restoration,
equipment visibility and disposal across cache-hit and capacity paths.
