# Door query scratch and settled-update lifetime

## Last successfully applied progress

`updateDoor()` still performs the same damping and endpoint snap on every
call. Only afterward does it compare the resulting progress with the
registered door's `appliedProgress`, returning on exact equality. There is no
epsilon comparison, changed damping or early return based on `open` alone.
An unchanged intermediate progress, such as a repeated zero-delta update,
can also skip the identical derived work.

The marker starts unset on each new registered door instance and is assigned only after
the existing leaf transform, world-matrix refresh, center transform, angle
calculation and collider assignment finish successfully. A failure leaves
the previous marker intact, so the failed progress is not marked applied.
The marker belongs to the registered door instance, not its shared object
`userData`, the `WorldQuery`, or saved raid state.

`registerDoor()` immediately calls `updateDoor(door, 0)` with a numeric initial
progress and an unset marker, forcing the initial transform/collider
application. Raid inventory restoration writes the saved progress and then
calls `updateDoors(0)`: a resulting progress different from the marker still
applies, while identical progress keeps the already-applied transform and
collider. Endpoint snapping remains before the comparison in both paths.

This guard relies on a current-source invariant: between updates on a query,
`updateDoor()` owns leaf transform changes, while the door spec, closed/home
transform, scale, ancestry and ancestor transforms stay fixed. Other code
reads the leaf collider but does not rewrite it. Interaction changes the
open flag and restoration changes progress; neither mutates those fixed
inputs. If future code externally changes any of these inputs, replaces the
door object, overrides matrices, or rewrites the collider, it must explicitly
invalidate with `delete door.appliedProgress` before the next update, even
if progress is unchanged. Review this contract if refresh methods gain
callbacks or re-entry.

Door, object and collider identities, dynamic insertion/update order,
interaction entry anchors, lock/key checks, door event/audio callbacks and
the renderer/vision paths are untouched. Moving or newly snapped progress
continues through the original motion-specific transform and collider work.

## Ownership and matrix refresh

Each `WorldQuery` owns one `doorCenterScratch` vector, initialized before the
constructor can call `registerDoor()`. Every applied `updateDoor()` reads
the same `spec.center || [0, spec.h / 2, 0]` iterable as before and resets all
three components. Destructuring defaults each omitted or undefined
component to zero, preserving the original `Vector3` constructor's
per-component defaults. No previous door or frame supplies any component.
The scratch center is never retained by a door; unchanged progress reuses
the already-applied scalar fields in its collider record.

The existing `door.object.updateWorldMatrix(true, true)` remains in its
original position after door motion on the applied path. It still refreshes
the ancestor chain, door, and descendants. The reset center then applies the
refreshed `door.object.matrixWorld` directly. The earlier scratch change
removed the redundant `Object3D.localToWorld()` ancestor/door refresh; its
equivalent `Vector3.applyMatrix4()` operation remains. The settled guard now
skips this entire explicit query refresh when progress is unchanged.

`updateDoors()` continues visiting each door synchronously, with callers in
active traversal and raid inventory restoration. The current source has no
door-object matrix overrides or re-entry into `updateDoor()` from these
refresh paths. `Object.assign()` copies center scalars into `door.record`
before the next door update; the scratch vector is not stored in a door
record, returned, or passed to a callback. Review this lifetime if these
call paths or ownership change.

Authored door centers currently use either an omitted center or a full
three-number array. The component defaults also preserve partial-array and
undefined-component behavior without retaining values from a previous call.

## Source-derived work removed

- The earlier scratch change removed one temporary center `Vector3` and
  the second ancestor/door refresh per applied call. Construction adds one
  persistent vector per `WorldQuery`; the applied path retains its full
  `updateWorldMatrix(true, true)` refresh.
- The settled guard additionally skips leaf transform writes, that explicit
  full refresh, one center `applyMatrix4`, one `Math.atan2`, and one collider
  payload object/`Object.assign` per unchanged door. The fallback center
  array is also avoided on that path. Damping and snapping still run.

### Compiled Sawmill audit

`map-sawmill.js` authors seven building doors; `sawmill-districts.js` adds
five. `geometry.js` selects eleven hinges and one warehouse slide.
Each hinge has two direct mesh children. The sliding gate's panel remains
separate while `compileStaticWorld()` batches its same-material narrow ribs
and brace into one mesh, also leaving two mesh descendants.

In active traversal, the attached chain is scene, map root, building, door,
plus those two descendant meshes. The installed Three.js
`Object3D.updateWorldMatrix(true, true)` visits six nodes for each door:
three ancestors, the door and two descendants. If all twelve doors have
unchanged progress, one `updateDoors()` call therefore avoids 72 explicit
node visits, twelve center transforms, twelve `Math.atan2` calls, and twelve
collider payload objects/assignments. These are repeated node visits, not
72 distinct nodes. The count describes the compiled, scene-attached active
map; the construction-time layout query runs before compilation/attachment.

These are conditional source-derived operation counts, not timings.
Independent render refresh remains: Three.js WebGL rendering still updates
the scene graph through the existing renderer path. `VisionDepth.update()`
still refreshes each dynamic source with `updateWorldMatrix(true, false)`
before checking its proxy matrix and visibility. This guard does not remove
those visits, change vision invalidation, reduce render submissions, or
alter the existing vision-depth cache. Registration/entry-center vectors
and unrelated allocations are untouched.

## Verification limits

Verification is limited to source review, JavaScript syntax checking, and
diff/whitespace checks. No tests, harnesses, simulations, builds, browser or
device runs, commits, uploads, or publication were performed for this change.
The source-derived counts do not establish a measured FPS, CPU, or GC gain,
runtime gameplay parity, or resolution of any historical stall. Moving,
settled, registration and saved-progress paths were reviewed in source only.
