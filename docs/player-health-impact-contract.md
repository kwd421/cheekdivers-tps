# Player health impact feedback contract

2026-10-09, source-only fix for a heal and hit in the same update:

- On the normal living-player path, `CombatSystem.update` advances treatment
  before firearm/melee impacts and updates feedback afterward. Previously a
  completed medkit could mask a hit because feedback saw only net health change.
- `Vitals.hurt` optionally calls `onHealthImpact(before, after)` only when
  actual health decreases. Protection, treatment interruption, bleeding,
  invulnerability, damage return values and hit audio/direction stay in their
  existing paths. Bleeding in `Vitals.update` does not call this callback.
- `CombatFeedback` owns that callback and latches the maximum pre-impact
  health until its next update. Confirmed impacts and the existing net-loss
  fallback share one trigger, so multiple hits within an update produce one
  displayed kick/body flash. The latch is then cleared; a later hit restarts
  the existing single-rise/return kick, with its 0.19-second envelope unchanged.
- The fill and number use current health. On impact consumption, the trail
  retains pre-impact health and is bounded below by current health. Disposal clears
  pending feedback and removes the callback only if it is still this owner's.
- Enemy feedback, kill cues, recoil and the larger HUD layout are unchanged.

Verification is limited to JavaScript syntax and diff/source review. No tests,
harnesses, simulations, build, commit, push, deployment, browser or Mac access
were performed. Runtime appearance and gameplay remain unverified.

## Overhead hit emphasis (2026-10-10, source-only)

- The shared canvas `bar` path increases the peak tilt from 0.12 to 0.18 radians
  (about 6.9 to 10.3 degrees) and adds a uniform scale pulse from 1 to 1.14.
  Both use the existing single 0.035-second attack and 0.19-second total
  rise/return envelope. The direction, restart behavior and absence of repeated
  oscillation are unchanged; at rest the bar returns to its original size.
- The white lost-health segment increases from 10 to 14 canvas pixels in height
  and from 8 to 12 in shadow blur. Its exact horizontal lost-health span, full
  opacity, 0.32-second hold and rate-7 trail damping remain unchanged. No extra
  damage or widened cosmetic HP loss is introduced.
- These drawing changes apply to player and visible NPC overhead bars, including
  the existing player bleeding ticks. The actual red fill, current health number,
  pending green healing-preview amount and timing, damage/bleeding logic and
  larger HUD styling and trail behavior are unchanged.
- JavaScript syntax and diff/source review are the only verification for this
  tuning. No tests, harnesses, simulations, build, commit, deployment, browser or
  Mac access were performed. Runtime scale, tilt and white/green legibility still
  require ordinary UI QA before publication.
