# Completed route panel summary

Source-only addition to the existing real-game `PerformanceRoute` panel. It makes the retained quantitative result ordinary visible text for accessibility reading when a local JSON download is unavailable. It does not establish new runtime results or a performance improvement.

## Terminal ownership and cost

The readout is scheduled once only after the route is `complete` and `captureClosed` is true. This uses the existing terminal transition ordering: the previous GPU window and CPU partial are offered before the boundary closes capture. While a terminal tail remains open, the existing capture-status line explicitly says the record is incomplete; no quantitative completion readout is produced yet.

A constructor-owned latch prevents repeated scheduling. Its zero-delay timer leaves the recording/RAF stack before traversing the existing, at-most-4096 retained records. The callback rechecks route/mode disposal, exact `mode.performanceRoute` identity, completion and closed capture. Disposal cancels the pending timer, and replacement ownership makes the callback return without reading records or creating UI. The already completed result can still be displayed if the player dies after invulnerability ends; live-world/death validation is deliberately not used for this historical result.

The work is one bounded traversal, four fixed accumulator rows and a small set of ordinary text elements appended inside the existing panel. It adds no sampler, GPU query, raw-frame/per-query array, download attempt, network/storage operation, export field/schema change, control or permission. Existing manual and opted-in automatic export remain unchanged. The added section is created only on terminal completion, is removed with the panel on disposal, and does not affect normal non-route gameplay.

Only when the completion section is appended, the panel receives a completed-state class and `tabIndex=0`. Its max height is the viewport minus the existing 42px top inset and a 12px bottom margin, using dynamic viewport height with a `vh` fallback; overflow scrolls vertically instead of leaving text below the body's hidden overflow. A focus ring identifies keyboard focus. Scroll/focus-navigation keys inside this completed panel stop propagating to live gameplay's global key handler, without preventing the browser's normal scrolling, button activation or Tab navigation. The listener belongs to the removable panel. Walking-panel layout and key handling are unchanged, and completion does not move focus automatically.

## Four walking-context rows

Rows are pass 1 outbound, pass 1 return, pass 2 outbound and pass 2 return. Only retained records whose existing `data.performanceRoute` has `state: "running"` and `phase: "walking"`, with an existing valid pass/direction, contribute. CPU sources are `frame-summary` and `partial-window`. GPU `emit()` spreads its existing context into the payload, so its route context is also `data.performanceRoute`, not an extra `context` nesting.

These are walking-context window aggregates, not an all-run average or a claim that every included frame physically moved. Planning, paused/suspended contexts and separately logged boundary frames are excluded from the four rows. Each row displays CPU window/frame counts and GPU window/valid-sample counts.

The arithmetic uses the producer's already rounded window inputs:

- FPS = `1000 * sum(frames) / sum(windowMs)`. Stored window FPS values are not averaged.
- Walking-window worst = `max(worstMs)`, not a whole-route worst.
- CPU submission, render submission and draw calls per frame = `sum(windowMean * frames) / sum(frames)`, from `cpuSubmitMs`, `profile.render` and `profile.drawCalls`. Partial windows have their own actual frame weights.
- GPU mean = `sum(meanMs * validSamples) / sum(validSamples)`; GPU maximum = `max(maxMs)` across windows with positive valid sample counts. No-sample windows retain unavailable GPU means/maxima and contribute no invented zero cost.

Missing/non-finite/negative metric fields become `확인 불가` (unavailable) for that metric rather than being replaced with zero. Invalid CPU frame/duration weights make the row's CPU aggregate values/frame count unavailable. Invalid GPU sample weights make the row's GPU aggregate values/sample count unavailable. Other metric-specific invalid inputs propagate unavailability only to the affected aggregate. Numeric zero remains a valid measured input where the producer allows it. Invalid-window counts are shown as a warning. Empty GPU-window counts and non-supported GPU status values are also shown when present.

### Worst-observed-frame window locator

Each row also shows the retained CPU window containing its highest valid finite, nonnegative `worstMs`. Selection happens in the same once-only closed-tail traversal and uses a strictly greater comparison, so an exact tie keeps the first retained record. It considers only the same retained running/walking `frame-summary` and `partial-window` sources; planning, boundary and GPU records cannot supply this locator.

Only a small derived object is kept for each row: the selected `worstMs` for comparison, its route waypoint/leg label, retained-record elapsed time converted from milliseconds to seconds, and that window's frame/sample count. No raw record references, new sampling, timestamps, export fields or schema/storage changes are added. The existing weighted numeric formulas and warning behavior are unchanged.

Provenance fields are validated independently: area must be a trimmed nonempty string of at most 80 characters, elapsed time must be finite and nonnegative, and the frame/sample count must be a positive integer. Missing or invalid fields show `확인 불가`; no suitable `worstMs` window makes the whole locator unavailable. A selected record with missing provenance is not replaced by a lower value or a later tied record. Selection does not repair unavailable aggregate metrics caused by other invalid window fields.

The labels explicitly call this the window containing the worst observed frame. `경로 구간` is the existing `context.area` waypoint/leg label, not measured player coordinates or an exact frame location. `창 기록 시각` is capture-relative window-record emission time, using the existing `record.elapsedMs` and capture origin. A `partial-window` is emitted on the next context-change frame under its previous context, so this time is not an exact window-end timestamp. It is also not the exact time of the offending frame, the walking duration or the route-start clock. The locator does not identify a cause, and row-level GPU aggregates are not asserted to come from that same CPU window. If records were dropped, the existing incomplete-capture warning still applies to the locator and aggregates: only retained windows are represented, with no claim about missing maxima or provenance.

## Separate transition/interruption readout

All existing retained `frame-transition` records are considered separately, without assigning their boundary frames to a walking row. Records marked `initialFrame` are counted and excluded. Finite positive `frameGapMs` values on non-initial records supply the reported gap count and maximum; zero intervals are not positive samples, and invalid values are counted/excluded with an explicit incomplete-maximum warning. With no positive intervals, the maximum is unavailable.

The readout labels this as transition/interruption scope and states that it is not folded into the walking-window averages or walking-window worst. It can include pause/resume or focus-return intervals, so a long interval does not by itself prove a gameplay hitch. It also does not measure every frame outside walking windows or provide a complete raw frame trace.

## Capture and GPU limits

Any dropped record marks the readout `기록 불완전` (incomplete), even when both route passes finished. The warning gives total drops and CPU-window, GPU-window and transition drop counts. Values then describe retained records only; missing records cannot be assigned to an invented pass/direction. The independent terminal result and optional export's existing completeness fields are unchanged.

Walking GPU windows retain their existing main-render-and-shadows elapsed command-stream scope. Timing can include submission gaps; vision-depth, presentation/compositor work and whole-PC GPU usage are outside it. Valid samples do not guarantee continuous or every-frame coverage. Existing lifecycle invalidation may discard a whole window before it is recorded, so this readout cannot certify the absence of unrecorded GPU work or lost windows.

The warning sums existing walking-window `errors`, `disjoint`, `invalidatedSamples`, `discarded` and `skippedDisjoint` counters. If any counter input is unavailable, that counter is labeled unavailable rather than shown as a complete zero count. These counts refer only to retained walking windows, not a new global timer audit.

## Verification limits

The route module passed `node --check`, and the owned-file diff passed `git diff --check`. Producer fields, frame/GPU tail ordering, weighted formulas, strict-tie window selection, independent locator validation and timer/disposal/ownership paths were inspected in source. No test, harness, simulation, actual gameplay, browser/Mac access, build, commit or publication was performed. Actual completed-route accessibility text and compact panel layout remain to be verified in fresh ordinary gameplay.
