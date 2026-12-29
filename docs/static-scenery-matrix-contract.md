# Static scenery matrix contract

Source change, 2026-10-09. `batchSubtree` has an optional fourth argument,
`freezeWorldMatrices = false`. Only `compileStaticWorld` opts in for newly
merged building-body and map-root Mesh leaves. Roof/door batches and shared
actor, weapon and wearable callers retain live world updates. That initial
change left existing objects, parent Groups and terrain compilation unchanged.

Source change, 2026-10-10. `partitionInstances` also freezes only its newly
generated immutable scenery chunks, as described below.

Source-only completion, 2026-10-11, based on v247 source `39a4a88`.
The final `compileStaticWorld` stage also fixes the remaining ordinary
map-owned Mesh/Group local and world matrices within the conservative scope
described below. No runtime performance or visual acceptance is claimed.

## Initialization and immutable ancestry

Batch entry initializes the existing hierarchy, then bakes each source's
vertices into root-local coordinates. A new merged leaf has an identity local
matrix and the existing `matrixAutoUpdate = false`. After `root.add(mesh)`, it
initializes its world matrix with `updateWorldMatrix(false, false)` before
disabling `matrixWorldAutoUpdate`. Freezing before that initialization would
leave incorrect world coordinates under translated or rotated buildings.

Current sawmill, railyard, clinic, harbor and bunker factories complete all
authored placement before their final compilation. Their roots are identity
Groups, later added to the fixed identity renderer Scene. Building transforms
are authored before compilation and remain fixed; navigation moves cameras
and lights. World teardown removes and disposes the whole map. The opt-in
requires each frozen node and its full ancestry to retain those world transforms.

## Protected structure and ownership

- Interior fixtures acquire their building owner with world-preserving
  `building.attach` before batching. Building-body batches retain that owner;
  each building is protected from the subsequent map-root batch. Room visibility
  changes materials, uniforms and roof visibility, not building transforms.
- Roof/door descendants stay outside building-body batches, and their own
  optional batching remains unfrozen. Door movement retains live matrices.
- Animated wheel, rain and beacon branches, population `extraLootRoot` and the
  repairable bridge remain protected from map-root batching. Bridge repair can
  still hide debris and add new meshes under its retained original parent.
- The bunker quartermaster is posed and positioned during construction. Its
  controller is not exposed by the returned map or updated by BunkerMode;
  only the separate player receives runtime pose/equipment updates. Any vendor
  vertices already merged into map-owned scenery remain fixed.

Future vendor animation must protect its root before compilation. A future
animated branch inside a building must also enter that building batch's local
protected set, which currently contains only its roof and door. The opt-in is
not a general declaration that all objects accepted by `batchSubtree` are fixed.

## Partitioned instance chunks

Source review found that current eligible instances are tree trunks/crowns,
sawmill bushes and ground grass, harbor coastal grass, and straight/curved
railyard sleepers/ties. Their matrices are authored once and every current
call places them directly under the fixed map root. No eligible mutable source
or ancestor was found. Clinic rain is in `map.animated` and the existing
protected-ancestry walk excludes it. Wheel/beacon, `extraLootRoot` and
`repairBridge` protection stays unchanged; moving actors enter the Scene after
map compilation. No current roof/door branch contains eligible instances.

`partitionInstances` initializes the hierarchy at entry. Each generated chunk
retains its source-local matrix and the existing `matrixAutoUpdate = false`.
Immediately after `source.parent.add(chunk)`, `updateWorldMatrix(false, false)`
initializes its world matrix under the final parent, then
`matrixWorldAutoUpdate = false` freezes it. Instance transforms/colors,
collision-instance indexing, bounds, visibility, materials, layers, render
order, shadow flags, ownership and source/chunk disposal remain unchanged.
No per-frame work is added. Future mutable instanced branches, including any
actor, roof or door instances, must be excluded from partitioning before
compilation; this is a narrow contract for the current immutable sources.

## Future thawing

Before moving or reparenting a frozen node or any ancestor, re-enable
`matrixWorldAutoUpdate` on every affected frozen node, including affected
Groups and descendants, and recompute world matrices after final placement.
Changing a node's local transform also requires
restoring `matrixAutoUpdate` or explicitly calling `updateMatrix`. Re-freeze
only after the hierarchy is fixed again. Installed Three r180 still skips world
recomposition when `matrixWorldAutoUpdate` is false, even for
`updateMatrixWorld(true)` or a dirty flag. No automatic invalidation is added.

## Remaining ordinary map nodes

Finalization runs after all fixture adoption/reparenting, log/scenery batching,
instance partitioning and terrain partitioning. It first initializes the
finished hierarchy with `root.updateWorldMatrix(true, true)`, then disables
both auto-update flags only on objects whose exact prototype is
`THREE.Group.prototype` or `THREE.Mesh.prototype`. Existing frozen merged
leaves and terrain cells retain their matrices and flags; previously frozen
instance chunks are outside the exact-prototype scope. No nodes are removed.

The independent exclusion set contains every `map.animated` object, every
registered building roof/door, `repairBridge` and `extraLootRoot`. These and
any `userData.interactive` object exclude their entire descendant branches.
InstancedMesh, SkinnedMesh, BatchedMesh, Bone, Light, Camera and unknown
subtype branches receive no new freezing. The final scenery-batching `held`
set is deliberately not reused: it contains building roots, whose remaining
fixed body/fixture nodes are eligible for this finalization.

Current production factories finish placement before compilation; ordinary
AI-lab scenarios do likewise. Bridge lab compiles through `createSawmill`
before changing map metadata. Character, weapon and roll studios do not use
this compiler. Ordinary runtime player/NPC roots, corpses, dropped bags and
effects enter the renderer Scene separately after map compilation. The bunker
quartermaster's initial pose and placement finish during construction and its
controller is not exposed or updated at runtime; its remaining ordinary
map-owned nodes are fixed under this current contract. This is not a generic
immutability guarantee for arbitrary future map contents or actor roots.

Door swing/slide and restored progress remain live. Wheel/beacon rotation and
rain instance writes remain live, including beacon light/target descendants.
Bridge repair retains debris visibility changes and later mesh additions.
Population loot retains its post-compilation detach/re-add lifecycle. Roof
visibility and material/uniform changes remain unchanged; registered roofs
are conservatively excluded even though current code does not move them.
Fixed ancestors may contain live excluded descendants: native Three matrix
traversal remains intact, so those descendants still refresh from the fixed
parent matrix. The Scene, moving camera and sun are outside this finalization.

Remaining signs/material-array meshes, consolidated log-body meshes, meshes
below merge thresholds and retained/empty fixed Groups avoid local composition
and world multiplication while staying independently traversed and rendered.
There is one additional construction-time hierarchy initialization, no new
per-frame scan/cache/timer/diagnostic, and no traversal override. Geometry,
materials, visibility, bounds, layers, shadows, ownership and disposal are
unchanged.

## Work removed and measurement boundary

Each opted-in leaf avoids its parent-times-local world-matrix multiplication
during scene world updates. Its local composition was already disabled.
Traversal, frustum checks, draw/triangle counts, model-view/normal matrix work,
geometry, materials, shadows and gameplay remain unchanged.

For partitioned instances, the saving is exactly one parent-times-local matrix
multiplication per generated chunk per scene flush. Traversal, draws, shaders,
model-view/normal matrices and shadow traversal remain. No FPS or CPU benefit
has been measured; actual visual and performance QA is a separate step.

The reported v186 worst-route window spent 1.51 ms in `sceneWorldUpdate` and
9.035 ms in `rendererOther`, within 10.55 ms total render time. This change
targets only part of the former; it does not resolve the larger latter cost.
Those route conditions were not uniform, so they do not establish a causal
regression. No saved duration or FPS improvement has been measured for this
source change.

The supplied slow-trace main scene-world update averaged 1.516 ms.
`updateMatrixWorld` self 1023.8 ms over 900 RAF callbacks and
`multiplyMatrices` 825.2 ms are not additive attribution to these residual
nodes. This completion removes specific recurring matrix arithmetic, not all
scene-update work or variable CPU costs. Traversal, culling, draw/triangle
counts, model-view/normal matrices, shadows and gameplay remain. No saved
duration, CPU/FPS improvement or resolution of the remaining variable costs
has been measured; actual movement, visual and lifecycle QA remains separate.

Verification is limited to `node --check` and `git diff --check`, plus source
review. No tests, simulation, harness, build, browser/Mac execution, benchmark,
additional GPU query, commit or publication is part of this change.
