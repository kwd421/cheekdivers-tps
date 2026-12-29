# Vision depth after real WebGL restoration

Source lifecycle repair, 2026-10-10. This addresses a separate confirmed source invariant gap: Three replaces its GPU resource caches after a real webglcontextrestored event, but the previous VisionDepth eye/heading/range cache did not invalidate its lost target pixels. It does not establish the root cause of the original Windows deploy/resume angular-mask report. The one-time first-draw recapture remains a separate candidate correction whose user confirmation is pending.

## Event-scoped repair

VisionDepth registers one restoration listener after its first completed capture stores the last successful eye, heading and range. Three's WebGLRenderer registered its own listener when RenderSystem was constructed, before VisionDepth exists. Its synchronous restoration handler therefore finishes recreating GPU properties, texture state and programs before the later VisionDepth listener runs.

The listener uses the existing invalidate and update path to capture all six near-cube faces and the forward target from lastEye, lastYaw and lastRange, the coherent inputs committed after the last successful capture. A later throwing update can write the live eye before it commits those cached inputs; restoration therefore does not combine that attempted eye with the previous successful heading/range. In ordinary successful operation the live and committed eye are identical. The recapture restores the depth presentation from those committed inputs, does not recompute a player pose or advance any world state, and does not invoke the facing forensic probe. Capturing in the event also repairs paused/dead campaign and AI-lab redraws, whose ordinary mode update returns before vision work. The already-existing renderer revision increment still requests their world redraw.

Disposed instances are ignored. The listener is removed before target/material disposal. If the context is still lost, either vision target has nonpositive dimensions, or the cached eye/heading/range is unusable, invalidation remains pending rather than clearing the cache. The canvas size is not used as a gate: the owned vision targets have independent fixed dimensions, so a zero-size canvas does not prevent their restoration. A thrown capture retains invalidation through the existing update path; this change does not add an automatic retry framework for a frozen mode after such an error.

No timer, polling loop, general render-revision invalidation, context-loss injection, diagnostic readback, simulation tick, movement, health/ammo change or first-draw-latch reset is added. Ordinary resize, sunlight-shadow toggles and visibility-return events do not invoke this handler. A real restoration adds one full seven-pass capture, outside the normal main-render GPU timer scope.

## Verification and remaining acceptance

Verification is limited to node --check on vision-depth.js and git diff --check. No tests, harnesses, simulations, builds, browser execution, forced-context-loss testing or publication were performed for this source change. Actual restoration behavior, frozen redraws and renderer-state parity remain runtime-unverified. Do not describe this source lifecycle repair as a reproduced cause or visually confirmed fix for the original Windows report.
