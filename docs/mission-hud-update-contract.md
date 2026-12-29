# Mission HUD update contract

This source-only patch reuses `engine/ui/core/dom.js`'s existing `setText` helper for the
two mission HUD labels. The helper compares live `textContent` before writing,
so equal label strings no longer cause another text assignment. For the existing
constructor-created HUD nodes, selectors and string expressions retain their
evaluation order and update cadence. The helper adds its intended live
`textContent` read before the conditional write.
For an active mission without its item, the rounded distance is still calculated
on every eligible update. There is no cached element, cached mission state,
new abstraction or delayed display update.

Mission status checks, item counts, map input, channel timing/completion,
extraction, interaction prompts, map-dot updates and 3D marker animation retain
their existing paths. Actor movement, camera and rendering are untouched.

The v212 Mac CPU trace identified the whole `MissionRuntime.update` method in
`frame -> TraversalMode.update -> MissionRuntime.update`, not an individual
setter. The initial 35.519 ms attribution was invalid: only two of the 38
samples within the 46.123 ms RAF callback landed in this method, at +0.107 ms
and +0.127 ms. The next sample was at +35.626 ms, leaving a 35.499 ms unsampled
gap that cannot be assigned to the preceding function. RAF thread duration was
14.579 ms versus 46.123 ms wall duration; the enclosing RunTask had 16.325 ms
thread duration versus 47.904 ms wall duration. The reviewed factory outward
and return segments had MissionRuntime inclusive sample shares of 2.442% and
2.278%, respectively; those shares are not measured setter durations.

The method also contains map, channel and exit work. Repeated equal text
assignments are redundant in the inspected source, but this patch does not
target a proven large hotspot. Neither forced layout nor the cause of the
reported RAF outlier and 48.111 ms gap is established. Exact setter cost,
saved milliseconds and FPS benefit remain unknown.

Verification is limited to syntax/diff checks and independent read-only source
review. No build, runtime check, new test, harness, simulation, commit or
publication is part of this patch. Real-Mac performance and gameplay validation
remain pending.
