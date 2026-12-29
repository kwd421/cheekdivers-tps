# Click-navigation blocked progress

Source-only correction to the production `PlayerController`, shared by traversal and bunker movement. The former check observed only the controller's own `resolveMove` result, before traversal AI could separate the player from NPCs. That accounting gap is source-proven; NPC separation has not been established as the cause of the observed v233 route timeout.

## Observation boundary

At the next active controller update, after roll/death/inventory guards, input cancellation, path-request handling and reached-waypoint removal, the remaining distance to the same waypoint includes any displacement after the previous controller update. No traversal finalizer or caller argument is required.

Three controller-owned fields retain the waypoint object, its best observed planar distance and the previous attempted step's positive `dt`. Each pending step is consumed once. At least `0.1 * previousStepDt` metres of improvement beyond that waypoint's best observed distance resets `blockedTime`; otherwise the previous step's `dt` is added. The best distance records every closer observation, including a subthreshold improvement, so retreat/recovery oscillation does not repeatedly earn progress. The existing `blockedTime > 0.7` cancellation and message are retained, with one active-update observation delay. Cancellation is checked before selecting the current movement waypoint.

An attempt is armed only when a positive-`dt`, positive-distance path step is about to run. Current `dt`, skipped frames and wall time do not enter the previous attempt's accounting. New orders, cancellation, changed/disappeared waypoints, planning/no-path updates and roll/death/inventory early returns clear all three fields and `blockedTime`. Successful roll start already cancels the path. Existing pause-menu, raid-inventory and death flows also cancel it. Bunker dialogs/inventory skip controller updates and freeze player X/Z, so they add no blocked duration; a retained pending sample represents only its last active step. A future pause/restore flow that moves X/Z while retaining a path would need the same reset.

Movement accounting still uses the displacement produced by this controller's own `resolveMove`: its `distance`, `lastMovement`, return value and animation inputs do not include later AI separation. Collision/floor resolution, NPC separation/chase, footstep inputs, waypoint acceptance and route limits/retries are unchanged. The trackers add no per-frame objects or arrays.

## Verification limits

`node --check dist/js/rules/actors/player-controller.js` and `git diff --check` passed. Source inspection covered both callers and the interruption/cancellation paths. No executable test, harness, simulation, build, actual gameplay, browser/Mac run, commit or publication was performed by the implementation worker. Fresh ordinary keyboard/roll/inventory/pause and click-navigation observation, including the opted-in real route and its post-update position/blocked-time result near the prior stall, remain necessary. This correction does not establish route completion, the timeout's physical cause or a performance improvement.
