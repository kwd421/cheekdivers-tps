# v255 observed play coverage

Observed on the user's Mac in the existing Chrome work tab on 2026-10-11 UTC.
AI Lab runs reported runtime `951457d8aaa8b4d0`. Existing UI, ordinary inputs,
and existing diagnostics were used; no new tests, state injection or instrumentation.
These observations do not verify later workshop registration changes.

## Bleeding and healing

Natural enemy damage produced a surviving player with the explicit bleeding
status. The overhead green predicted-heal segment was visible during treatment.
After a subsequent natural bleed, observation invulnerability preserved the
bleeding status and HP 11 while the guard was eliminated. With invulnerability
disabled again, HP changed from 11 to 10 without another direct hit, and the
body flashed before returning to its normal appearance.

Completing a bandage consumed one item (2 to 1) and removed the bleeding status.
With invulnerability still disabled, HP 9 remained unchanged between game time
58.1 and 78.5 seconds. Body appearance was normal in the follow-up view.
The exact 0.5-second tick interval was not measured, audio was not available to
the observer, and campaign partial-tick save/restore was not covered by the lab.

## Scav-low recent-hurt acquisition

In Lab 04, actor 9 (`ai-lab-patrol-8`, scav-low) had neither direct sight nor a
last-seen target before one surviving body contact. The contact dealt 22 damage
at a recorded 16.04m distance. Its matching `hit-perception` event reported
distance 17.00m, `effectiveRange: 30`, `canSee: true`, and `visual-contact`.
This is an observed acquisition beyond the ordinary 15m range after valid hurt.

Without another contact, approximately 1.93 game seconds later the actor was
15.44m away and had no direct sight, tracking its last clue. This is consistent
with expiry but does not establish its cause: no explicit range-rejection cue
was captured. Exact 1.500-second, damage-threshold and invalid-source branches
remain unverified. A prior contact with overlapping actor 5 was a different
role and is excluded from this evidence.

## Other limited checks

- The Sawmill office marksman fired, and existing logs recorded projectiles
  blocked by walls/rocks. The red warning's attachment and appearance/disappearance
  were not clearly identified; its visual regression check remains incomplete.
- One normal new raid and two normal save/resume cycles preserved a left-facing
  player before movement, with no detached dark shape reproduced. These were
  daytime, empty-handed, near the starting camp. The full directional/circular
  visibility boundary was indistinct, and the normal run did not expose a
  runtime fingerprint. This is not a general FOV or indoor-restore pass.
- In a subsequent normal RANGER POST visit, opening the exterior door retained
  the roof, entering hid it, and exiting restored it. Front/rear room crossings
  showed the newly occupied room's furnishings and concealed the previous room's
  furnishings in both directions. The whole roof stayed hidden while indoors.
  After saving in the rear room and resuming, the same furnishings and roof
  state were visible before movement input. The first rendered frame itself and
  the normal-run runtime fingerprint were not captured. This checks the already
  registered RANGER POST, not the pending workshop fix. The clock's fixed
  outdoor/weather suffix was excluded as an occupancy indicator.
- Each completed observation ended with only the work game tab set to
  `about:blank`. Other tabs were preserved; raw captures/logs were not uploaded.
