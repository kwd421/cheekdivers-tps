# Varyag pose work reduction

2026-10-09: two narrow changes, without changing animation cadence or pose math.

- Zero/falsy rotation overlays return before bone lookup. Nonzero axes execute
  the same parent-space quaternion operations in X, Y, Z order, without the
  nested angle-array literals. This is a source-level allocation reduction;
  V8 allocation elimination and actual GC benefit have not been measured.
- Only the Varyag adapter opts into deferred visual matrix flushing. Ordinary
  runtime `setPose` refreshes logical torso/head/weapon/hit matrices immediately.
  Its sibling skin hierarchy is fully refreshed by the normal renderer before
  skinning, color and shadow submissions. The renderer's final update is not
  skipped: separation and combat can alter actor roots after pose sampling.

Construction through `finalize`, unoptimized duck appearances and visibility
reacquisition retain their complete hierarchy flush. Existing explicit visual
inspection can call `root.updateMatrixWorld(true)`; camera fitting already
refreshes the hierarchy. No new pose argument or animation state is introduced.
Varyag IK reads refresh their own ancestry. Current pre-render hit and muzzle
consumers use the separate logical anchors rather than imported skin bones.

A v178 Mac Chrome CPU trace at 1056x1016 showed recurring matrix/pose costs in
the active 23–50 second interval: `updateMatrixWorld` self 1239.5 ms,
`updateWorldMatrix` self 528.6 ms, and courier `setPose` inclusive 1556.1 ms.
Inclusive values overlap and must not be summed. This smaller-buffer recording
did not reproduce the 1750x1016 camp-return 34.3 ms frame spike. It supports
removing redundant recurring work, not a claim that these changes fix that
spike. Matched runtime performance and visual/gameplay parity remain to verify.

Source review and JavaScript syntax/diff checks passed. No test harness,
simulation or game execution was used to validate this source change.

## 2026-10-10: guarded pointBone ancestry reuse

Each `pointBone` checks the live `child.parent === bone` relationship. When it
holds, one `child.updateWorldMatrix(true, false)` refreshes the child, bone,
bone parent and their ancestors. Its existing four position/quaternion reads
then reuse those matrices, in the original order. If the relationship does not
hold, all four original refreshing reads remain. Solver helpers still refresh
by default; quaternion `localOrientation` remains the third argument.

Before the final bone quaternion write, the function changes only preallocated
scratch values, so the refreshed chain remains current. That write invalidates
the bone and descendant world matrices. Every subsequent `pointBone` performs
its own refresh, including the forearm solve after the upper-arm change. No
freshness is retained between calls, arms, poses or frames. The guard introduces
no object/array allocation. Normalization, zero/nonfinite handling and
Gram-Schmidt math remain unchanged.

The bundled rig has direct forearm/upper-arm and hand/forearm relationships on
both sides. A complete two-arm sample therefore performs four ancestor walks
inside `pointBone`, rather than sixteen. This is a structural call-count
reduction, not a measured timing or FPS improvement. Initial arm measurements,
rotation overlays, logical torso/head/weapon/hit refreshes, attachment, pose
cadence, construction/reacquisition flushing and renderer updates are unchanged.

The reconstructed v208 steady interval contains 3,371 callbacks and 206,515
point samples. `updateWorldMatrix` self samples attributable to collapsed
recursive solverPosition, refreshLogicalMatrices and solverQuaternion callers
are 2,946, 2,132 and 2,027 respectively: 7,105 of 8,467 total
`updateWorldMatrix` self samples. That aggregate includes unchanged logical
refresh and default-helper calls, so these samples are context for the target,
not work all removable by `pointBone` reuse. These are sample counts, not
milliseconds, and do not establish a cause of the recorded 33 ms gap or GC.
Verification for this source checkpoint is source review, JavaScript syntax
and diff/whitespace checks only; runtime performance and parity remain unverified.

## 2026-10-10: courier gear local matrices

The optimized default courier finalizes the exact helmet, vest and backpack
subtrees after hand/foot/head compilation and the initial pose. Each node whose
local matrix still auto-updates composes its current transform once before
disabling `matrixAutoUpdate`. Existing frozen batch leaves are untouched.
`matrixWorldAutoUpdate` stays live, so crouch, flinch, roll and actor movement
continue propagating from parents. Rig, body, weapon and Varyag matrices are
outside this change; `optimize:false` also retains its existing behavior.

Both template-cache instances and the 64-entry cache fallback pass through this
finalization. Equipment changes still toggle visibility; hidden gear remains
present for flash material enrollment and ordinary ownership/disposal. Any
future gear-local animation must restore local auto-updates or explicitly
compose its changed transform.

Static source accounting estimates 30 additional local compositions removed
per complete gear hierarchy update, beyond 19 already-frozen merged leaves
among 49 gear nodes. Traversal and world multiplication remain. These counts
are not runtime measurements or a claim of FPS improvement or a 34 ms hitch
fix. Verification is source review, `node --check` and `git diff --check` only;
no tests, harness, simulation, browser, build, commit or deployment was run.

## 2026-10-10: bounded optimized-duck matrix deferral

Only the optimized built-in courier opts into `deferVisualMatrixFlush` and the
separate `narrowDuckLogicalMatrixRefresh` flag. It does not opt into visual pose
culling: every `setPose` still samples its arms, legs and current weapon pose,
including hidden actors. Pose math, cadence, ownership and equipment behavior
are unchanged. `optimize:false` retains its complete pose-time hierarchy flush.

After an ordinary optimized-duck pose, `head.updateWorldMatrix(true, false)`
refreshes the head, torso, actor root and all ancestors. This includes the
player's DodgeRoll pivot/content between torso and root; refreshing torso with
parents disabled would leave those roll parents stale. The current attached
weapon then runs `updateWorldMatrix(false, true)`, keeping its descendants fresh
from the now-current torso matrix. Body, limbs and gear wait for the renderer's
complete visible-actor update. Varyag and other appearances retain the existing
root-ancestor plus logical-torso-subtree refresh.

Construction's initial pose still flushes the complete hierarchy before
`finalize`. Hand/foot/head compilation and rigid gear-local freezing are
unchanged for cache hits and the 64-entry fallback. The renderer's color and
shadow paths, paused/first draw, DodgeRoll's explicit update and
PlayerOcclusionReveal's full player-root update remain unchanged. Hit-volume
and muzzle reads independently refresh their logical anchors; hidden-NPC
pre-render gameplay does not consume body/gear world matrices. Explicit visual
inspection must continue refreshing the complete hierarchy itself.

This removes a redundant pose-time visual walk; it does not remove the visible
renderer walk, draw submissions or the player's reveal walk. No matched timing
or FPS improvement has been measured, and no fix is claimed for the 10.72 ms
render work or the recorded 34 ms frame spike. Verification for this source
checkpoint is independent static source review, `node --check` and
`git diff --check` only; runtime performance and visual/gameplay parity remain
to verify. No tests, harness, simulation, browser, build, commit or deployment
was run for this source change.
