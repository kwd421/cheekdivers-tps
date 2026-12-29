# Player navigation cancellation evidence

This bounded diagnostic change preserves the controller state that an existing
`cancelPath()` clears. It is not a movement fix or a physical-blocker diagnosis.
The v239 factory stop's later `blockedSeconds: 0` did not establish that no blocked
episode occurred: cancellation resets the timer before the existing route
snapshot, and the last prior sample was 3.883 seconds earlier.

## Capture and lifetime

The controller owns one `lastPathCancellation` latch, initialized to null and
cleared by each new `moveTo()` order. `resetPathProgress()` does not clear it.
Only an existing `input.diagnostics` cancellation of an active destination,
request or nonempty path captures it, immediately before the ordinary reset.
Later empty-path cleanup leaves the captured cancellation intact. No history,
waypoint object, actor reference or Object3D is retained.

The latch contains only the cancellation `reason`,
`samplePoint: controller-before-cancel`, player X/Z, first path-waypoint X/Z (or
null), remaining path-point count and pre-reset blocked seconds. Existing
controller branches label `movement-blocked`, `unreachable`, `keyboard-movement`
and `escape`; callers without a label remain honestly `external-cancel`.
Keyboard/Escape consumption retains its existing short-circuit order.

## Existing log and export

At existing coarse snapshot boundaries, `PerformanceRoute.progressSnapshot()`
copies the optional latch into `routeProgress.lastPathCancellation`, rounding
numeric fields with the existing `progressNumber` helper. The outer
`blockedSeconds` still describes its own snapshot boundary; the nested value
describes the earlier controller cancellation. Neither should be read as a
window mean or as evidence naming a colliding NPC or object.

The existing pre-stop `terminalProgress` freeze, terminal outcome, CPU tails,
record cap and JSON export remain unchanged. The pre-pause/suspend/stop snapshot
still precedes that route operation's own cancellation, so this addition does
not retrospectively insert that later cancellation into the frozen snapshot.
It preserves an already-observed controller cancellation for those snapshots.
This supersedes the older statement in `performance-route-contract.md` that no
controller cancellation state is retained. There is no separate navigation
schema, record type, event, hook, timer, polling, per-frame object or actor scan.

Full cancellation metadata is opt-in through the existing `ai-log` diagnostics
(which `perf-route` already enables). Normal campaign movement, collision,
navigation, AI, waypoint acceptance, the >0.7-second blocked threshold, route
orders/limits, invulnerability and frame/observer/visual behavior are unchanged.
The read-only collider audit found wall collision independent of v239's render
merge. A crowded 1.75-metre corridor may legitimately block movement, but this
capture does not prove that explanation or justify a cause-specific fix.

## Verification limits

Both edited JavaScript modules passed `node --check`; `git diff --check` passed.
Source inspection covered the capture guards, scalar ownership, reset/new-order
lifetime, input short circuit and existing terminal freeze/export flow. No test,
harness, simulation, game/browser/Mac execution, build, commit or publication was
performed by the implementation worker. Actual cancellation capture and route
completion remain unverified; no performance improvement is claimed.
