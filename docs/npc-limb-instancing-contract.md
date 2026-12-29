# NPC two-limb instancing pilot — reverted

## Reversal status and measured evidence

Reverted on 2026-10-10. `dist/js/view/actors/courier-appearance.js` and
`dist/js/rules/ai/enemy.js` are restored exactly to the clean v236 source
(`e4b4fabe42e58388a9485fba64bd900f053fcd02`). Existing NPC body and helmet
color batching remain. The limb-instancing option, packing, fallback and
disposal code are removed, rather than left disabled.

Actual Mac measurements of the published v237 runtime `918b493867b948c9`,
compared with v236:

- Lab 05: draw calls 316 → 300; triangles stayed 290120; CPU time
  2.897 → 2.839 ms; render time 2.043 → 2.077 ms.
- Lab 04, last five retained windows: draw calls 1189.91 → 997.98;
  triangle counts were nearly unchanged; CPU time 5.124 → 6.154 ms
  (+20.1%); render time 3.853 → 4.770 ms (+23.8%); AI actor time
  0.352 → 0.388 ms (+10.3%).

The Lab 04 combat and crowd states differed, so these values do not establish
that limb instancing caused the higher timings. Lower draw counts alone did
not demonstrate a performance benefit. This is a conservative reversal of
added recurring pose, bounds and ownership complexity, not a claim that the
pilot was proven to cause a slowdown. A restored-baseline comparison remains
to be run; the reversal itself has no new runtime performance result.

Runtime observations included moving limbs, weapon and shadow presentation,
reentry, and a dead actor lying on its side. Lab 08 showed damage 36, HP loss
and combat. The Console showed no errors. Instant flash restoration and joint
detail were not verified, and the full performance route was never run on
v237. These checks do not establish complete visual, cleanup, GPU, frame-time
or hitch parity.

The reversal worker ran only syntax and whitespace checks. It did not build,
commit, publish, use a browser or Mac, or add tests, harnesses or simulations.

## Historical implementation contract

The remaining sections record the removed v237 experiment. Their descriptions
and original verification plans are historical, not the restored source's
current behavior.

Source-only change, 2026-10-10, against clean v236
(`e4b4fabe42e58388a9485fba64bd900f053fcd02`). Only `Enemy` enables
`batchNPCLimbInstances`; the built-in courier requires `optimize` as well and
defaults the option to false. Player construction remains opt-out. Other
appearance factories, including Varyag/GLB, ignore this extra option.

## Exact scope and source accounting

There are exactly two new actor-owned `InstancedMesh` nodes:

- Four upper/lower arm segments share `sphereGeometry` and their exact existing
  plumage material. Their batch is an identity-local child of `rig.torso`.
- Six thigh/shin/knee pieces share the same sphere and their exact existing
  beak material. Their batch is an identity-local child of the actor root.

The ten original `Mesh` objects stay attached, with `visible = false`. Existing
`arms`/`legs` pose references and the procedural pose implementation are retained.
Torso, head, hands, feet, protected gear roots and weapons are outside this pilot.
There is no cross-actor pool, new cache, geometry merge, instance color, custom
shader, renderer hook or `createCourier` hook.

After the existing NPC rigid-color path, completely submitted live body meshes
change from `3 torso + 4 arm + 6 leg + 1 head + 2 hand + 2 foot = 18` to
`3 + 1 + 1 + 1 + 2 + 2 = 10`. This estimates eight fewer body submissions per
fully submitted color or shadow pass. It is not an observed renderer count or
measured improvement. Actor scene-node and scene-mesh totals grow by two because
the ten originals remain present. Gear/weapon and own-player depth/reveal draws
are separate from these body counts.

## Packing, ancestry and culling

The batches are created in the existing `finalize`, after the construction pose
and existing rigid visual compilation. `finalize` immediately packs both batches
and computes their bounding spheres; no subsequent pose call is needed before
the first loading, paused, color or shadow draw.

At the end of each existing `appearance.setPose`, all ten source local matrices
are freshly composed with `updateMatrix()` and copied with `setMatrixAt()`.
No source `matrixWorld` is read: optimized actors defer their visual world walk,
so those world matrices can describe an older pose. Each batch then sets its
instance matrix dirty flag and recomputes its aggregate local bounding sphere.
In Three 0.180, changing the instance matrix does not automatically invalidate an
already computed sphere. A render callback would run too late for culling.

Arm groups must remain direct, visible, identity-local children of the torso;
both source segments must still share that same group. Leg pieces must remain
direct actor-root children. Source locals require automatic local/world updates
and finite, positive scale, matching the authored nonsheared procedural poses.
Unsupported ancestry, arm-root transforms, manually managed source matrices or
reflected/singular source scales leave the originals active at construction.
If encountered during later sampled posing, both batches become hidden and the
ten source meshes become visible permanently for that actor. This fail-safe
does not retry, clone or dispose anything per pose; its buffers remain owned for
ordinary teardown. Changes made outside the existing pose cadence are not a
supported new limb-animation interface.

The identity batch locals are frozen; their world matrices remain live. A later
torso flinch/crouch transform therefore moves the arm batch exactly as it moves
the original arm hierarchy. The leg batch inherits the actor root, preserving
the original leg/torso separation. Later root separation, yaw, translation and
corpse rotation propagate without repacking. Hidden actors keep their existing
pose-sampling cadence; this does not opt into visual pose culling.

## Materials, shadows and ownership

Both batches borrow the exact source geometry and material references, with
the same cast/receive-shadow flags. Shared sphere attributes, colors and cached
material state are not changed. Positive nonsheared nonuniform source scales
use Three's stock instancing normal transform; no normal/shader override is
introduced. Built-in instancing can still require its own renderer program
variant and resource preparation; no program-count or startup-cost claim is
made.

Construction finishes before the existing blocker-stencil registration. Its
root traversal includes hidden originals and the new meshes; exact original
material identity gives both the same presentation wrapper. Generic NPC flash
enrollment also includes them and deduplicates by that exact original identity.
Thus the visible instances share their actor's existing emissive clone,
expiration restoration and repeat-flash behavior. There is no per-pose material
assignment that would overwrite a current flash. Player reveal/depth collection
and player-body flash selection are untouched.

Normal cleanup remains feedback, stencil presentation, then actor ownership.
Appearance disposal explicitly calls `InstancedMesh.dispose()` on both batches,
including a disabled fallback batch. In Three 0.180 this releases instance
attribute GPU buffers via the object's disposal event; geometry/material
disposal alone would miss them. Existing `ownedRoots` refresh includes both
nodes for normal removal. Shared sphere geometry and source materials are never
disposed by this pilot; existing private-asset cleanup is unchanged. The actor's
existing disposal guard prevents repeated cleanup.

## Costs and verification limits

Every sampled NPC pose adds ten source local compositions, ten matrix copies,
two dirty flags, two aggregate sphere recomputations over ten instances and
bounded ancestry/scale checks. The two matrix arrays contain
`10 * 16 * 4 = 640` bytes per actor and become dirty each sampled pose; hidden
actors do not force a GPU upload until submitted. The two new scene nodes add
world-matrix/traversal work. Original hidden nodes still participate in matrix
walks, stencil enrollment and flash ownership. Coarser batch frustum bounds can
submit more triangles at view/shadow edges even though the fully submitted
triangle count is unchanged.

The existing finite loading warmup intentionally exposes all hidden scene
nodes, so that preparation draw temporarily submits originals and batches. It
then restores their original visibility. This does not change the live body
count, but adds preparation work and makes warmup totals unsuitable for the
live 18-to-10 estimate.

Verification here is source review, `node --check` for the two edited JavaScript
files and `git diff --check`. No new tests, executable harnesses, simulations,
browser/game/Mac actions, build, commit or publication were performed by this
implementation worker. No FPS/GPU improvement or hitch fix is claimed.

Later QA should use the existing Lab 05 for hidden-to-visible limb/shadow parity,
weapon/reload/walk/ready and hit-flinch/flash restoration; existing Lab 04 for
multiple independently tinted actors and ordinary movement; then the existing
full performance route for matched CPU/render/GPU/frame-time evidence. Corpse
transforms, repeated raid teardown and player appearance/reveal parity also
remain to verify. No new test route is introduced.
