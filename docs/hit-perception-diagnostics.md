# Hit perception diagnostics

The 2026-10-11 source review keeps the production planar/two-ray geometry
adapter described below. It does not substitute original collider anchors or
the source's 1.5-unit near-obstacle bypass. See
`source-perception-geometry.md` for the verified equations and binding blocker;
the temporary hurt radius extension is described in
`source-notice-hurt-search.md`.

With the existing `?ai-log` option enabled, a surviving actual hit arms one
`[REEDLINE AI]` event named `hit-perception`. It reports on successful visual
combat recognition, or on the first ordinary perception update at least 1.5
seconds after the first hit. Repeated hits do not postpone that deadline or
produce an event per bullet. A new episode can arm only after the existing
four-second recent-hit window expires.

The event uses the observation's actual horizontal distance, effective range,
FOV, angular error, current yaw and target bearing. It also includes crouch,
base vision, vision scale/limit, exposure, `canSee`, state and awareness after
the vision branch, first-hit time/source/damage, current enemy/player root
positions, latest hit age and episode age. `rejectionReasons` distinguishes
range, FOV and physical occlusion; it does not claim occlusion when the normal
range/FOV gate skipped exposure.

Only when the ordinary observation is inside the range/FOV gate but has zero
exposure does this report make two additional vision traces. They match the
existing head/torso exposure sample heights and report each first blocker's
kind, segment fraction `t` and available primitive volume bounds. Synthetic
terrain/roof blockers may have no volume bounds. No full collider or Three.js
object is serialized.

This is observation only: it changes no perception thresholds, awareness rules,
state transitions, steering or attacks. With diagnostics disabled, it adds no
raycasts, report allocations or console output. Syntax and source checks do
not establish the cause of a live campaign encounter; the corresponding event
is needed before selecting a behavior correction.
