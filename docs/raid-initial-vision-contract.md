# First visible raid depth capture

Source candidate correction, 2026-10-10. The user reported broad angular ground-visibility sectors immediately after deploying/resuming and explicitly confirmed that one movement clears them. Read-only source review did not establish the platform-specific reason for the initial capture differing from a movement-triggered capture. This change does not claim a verified root cause or a visually confirmed fix.

## Loading-only ordering

RaidInventory restores the player position, heading, crouch and doors before PlayerVision is constructed. The constructor still initializes its ordinary uniforms and depth targets. The finite render-resource warmup still uses its own temporary target and does not write either live vision target.

Saved roll state is restored after weapon selection, mechanical clocks, neutral aim handling, holster and draw time. This reapplies the roll pose and current weapon mount after equipment restoration, so a weapon switch cannot overwrite the first displayed roll pose. The existing position guard is retained; restoration does not start a new roll, charge stamina, move the player or advance gameplay. This is a saved-roll presentation ordering correction, separate from the ground-visibility mask candidate below; its visual acceptance remains unverified.

TraversalMode.prepareFirstDraw runs under the existing opaque loading shield after warmup. It prepares the restored pose, camera, sun and occupied room, then calls PlayerVision.prepareFirstDraw before enemy disclosure and the normal-sized world draw. PlayerVision explicitly invalidates VisionDepth and refreshes its existing eye, heading, daylight range and floor-receiver uniforms. The ordinary VisionDepth.update path then captures all six near-cube faces plus the forward target with its existing proxy, culling, depth-comparison and renderer-state restoration logic. No fake position or heading change is used.

The preparation method is latched only after a successful refresh and executes once per PlayerVision instance. VisionDepth clears invalidation after a successful update; subsequent stationary frames retain the existing cache, while movement, heading/range changes and relevant moving doors retain their existing refresh conditions. A thrown refresh leaves invalidation pending and lets the existing first-draw failure handling clean up the mode.

No TraversalMode.update, AI/combat/vitals tick, player movement, clock advance, mission/inventory update or synthetic dt=0 simulation is introduced. The existing disclosure and presentation-only work follows the refreshed eye/range. This adds seven depth passes during loading, not seven passes per active frame and not an active-FPS optimization.

## Existing facing probe

The final loading refresh suppresses the existing facing probe. It adds no forensic event or synchronous GPU readback and does not consume the first-update or heading-change stages. Standalone ai-log retains its original initialized, first-update and heading-change records; perf-route retains its existing probe opt-out. No new diagnostic system, readiness loop or recurring readback is added.

## Verification and remaining acceptance

Only node --check for the three affected JavaScript modules and git diff --check are in scope. No tests, harnesses, simulations, build, commit, publication, browser or Mac execution are part of this source change.

Actual acceptance remains pending: deploy and resume the same saved location without moving, inspect the very first visible ground mask, and compare it with the mask after a small ordinary movement. Verify restored direction/crouch, house and tree occlusion, near-circle and forward-fan presentation, daytime/nighttime, and ordinary stationary cache behavior. Keep this issue separate from sunlight roof-shadow casting and performance measurements.
