# Aim warning inverse-transform lifetime

Source-only change, 2026-10-11, based on v254 source
`6b26b3fb701712a9a3ea19f8bee0600a31673dcd`.

## Per-warning ownership and refresh

Each `AimWarning` owns one `Matrix4` scratch value. `show()` retains its
explicit `enemy.root.updateWorldMatrix(true, false)` before the segment loop.
The first segment accepted by the existing vision checks copies and inverts
that current world matrix. Both existing cloned endpoints then use
`applyMatrix4`, and all later accepted endpoints in this call reuse that inverse.
The next `show()` refreshes and recomputes it again; nothing is cached across
calls. A call with no accepted segments performs no inversion and never reads
the previous inverse. The scratch adds one setup allocation per warning.

## Same-result contract

Installed Three 0.180.0 implements `Object3D.worldToLocal` as
`updateWorldMatrix(true, false)` followed by `applyMatrix4` using a copied and
inverted `matrixWorld`. Current `PlayerVision.contains` and its room-visibility
query do not mutate endpoint inputs or root/ancestor transforms; the room query
only writes its own local-space vector scratch. No root or ancestor transform
changes occur inside the segment loop, and these synchronous calls do not
re-enter `show()`. Repeated
world refreshes therefore produce the same matrix already established by the
retained explicit refresh. The replacement uses the same Three matrix copy,
inversion and endpoint application, preserving their arithmetic and output.
Future transform mutations or reentrant callbacks inside this loop would
require reviewing this lifetime contract.

There is no determinant guard, identity fallback or endpoint suppression.
Three's `Matrix4.invert()` produces a zero matrix for a zero determinant;
`Vector3.applyMatrix4()` still performs its usual homogeneous division, with
the same non-finite endpoint behavior as the original `worldToLocal` calls.

Origin/end/segment cloning, trace and obstruction clipping, 32-segment sampling,
vision short-circuit order, accepted-segment ordering, position writes, draw
range, dirty marking, opacity, visibility and model ownership remain unchanged.
Hide/dispose behavior and all caller interruption, death, reload, recovery,
shot and warning-hide gates are untouched. No marker or gameplay logic changes.

## Work removed and scope

For `N` accepted segments, the old loop performed `2N` ancestry refreshes and
matrix copy/inversions in addition to the explicit refresh. The new loop keeps
that one explicit refresh and performs one copy/inversion when `N > 0`, zero
otherwise. All `2N` endpoint matrix applications and existing vector allocations
remain. At 32 accepted segments this removes 64 redundant refresh calls and
63 copy/inversions. The saving is limited to marksman windup warning frames;
the current sawmill revision 2 has one marksman. This is not an overall hitch
fix, and no saved duration or CPU/FPS improvement has been measured.

## Verification boundary and remaining QA

Independent source audit, implementation review, JavaScript syntax/diff
checks and the ordinary `npm run build` passed. No tests, harnesses, simulations
or instrumentation were written. Runtime observation of this change remains
pending; the v254 observations in `v254-runtime-review.md` precede this patch
and must not be represented as its gameplay or performance validation.

Actual gameplay QA remains necessary for moving/rotating marksman roots,
obstruction-clipped and partially/fully rejected warnings, repeated windups,
interruption/reload/recovery/death hiding, and map teardown/disposal. Visual
parity and any performance effect remain unverified; source-derived operation
counts alone do not establish either.
