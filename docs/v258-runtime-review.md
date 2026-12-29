# v257–v258 wagon and combat observations

These observations used the existing Mac Chrome work tab and official game
interfaces on 2026-10-11 UTC. No new tests, instrumentation, state injection or
campaign unlock bypass was introduced. Raw records remained on the Mac.

## Wagon preview and campaign boundary

The environment viewer identified the open brown freight wagon nearest the
central crossing, with its center openings and two side ramps. Toggling the
existing roof control exposed the plank floor and green crate, while the side
panels, bogies, chassis and couplers remained present. Restoring the roof showed
the curved shell again. No obvious missing geometry or console warning was
observed. This preview did not independently verify its runtime fingerprint.

The environment viewer has no gameplay room-visibility or player-collision
context. Therefore it does not verify outside cargo concealment, room ownership,
floor traversal, contact-effect concealment or the later v258 floor metadata.

Normal campaign return succeeded, leaving the player in the bunker. Railyard
was still locked behind extraction and submission of the Sawmill transport
ledger. No new raid or ledger retrieval was started solely for this check.
Actual gameplay acceptance of the wagon changes remains outstanding.

## Guard advance after the AI changes

The existing AI Lab 08 and its logging UI verified runtime `87759ccb8b1824c1`.
An ordinary guard was observed in open, flat space with the existing observation
invulnerability and unlimited ammunition controls. The campaign was unchanged.

Five advance segments had net straight-line displacements of 2.369–2.384m,
leaving 0.117–0.132m to their destinations. This agrees with a target about
2.50m away and the existing arrival tolerance below 0.14m. The logged firing
action counts before those advances were 2, 3, 2, 3 and 1; these are actions,
not individual projectile counts. Every observed advance had a component
toward the player. No shot log occurred inside the recorded advance segments.

Positions were rounded to 0.01m, giving up to approximately 0.014m error in a
calculated displacement. Accumulated path length, physical separation pushes
and exactly zero velocity at every firing instant were not established.
The guard observation does not establish scav-low Shoot-window timing.

This is a regression observation after the recent AI changes. It is not the
first validation of the 2.5m rule: v242 had already recorded ten arrivals with
2.370–2.387m net displacement and 0.115–0.129m remaining distance.

The Lab was paused before the screen-tool connection ended. The initial
attempt to blank the work tab failed. After reconnection, the existing Lab was
confirmed paused at 32.5 seconds with no observed input/focus conflict; the work
tab alone was changed to about:blank and verified. Other tabs and apps were
left untouched.

## Bounded source audit

A separate read-only audit of v258 checked per-contact hurt qualification,
synchronous sound notice replacement, Shoot trigger/mechanical cooldown
separation, relative-age restoration and stationary ordinary attacks. It found
no actionable counterexample to the implemented contracts described in
`public-ai-alignment.md`. This is source-review evidence, not proof of every
runtime path or original-game parity. Missing behavior-tree and prefab bindings
remain limitations; this review does not supply those missing settings.
