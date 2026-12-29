# Player health HUD update contract

2026-10-09, source-only repeated-query and inline-write reduction:

- `CombatSystem` creates, populates and mounts `vitalsHud` before constructing
  `CombatFeedback`. The three player-health children are not replaced during
  that owner's lifetime. Each new traversal creates a new combat/feedback
  instance; combat disposal removes its HUD after feedback disposal.
- `CombatFeedback` caches the fill, trail and number nodes per instance. Its
  update no longer performs the four previous health-node selector queries.
- Fill width, trail left and trail width are compared with their current
  inline values before assignment. The live DOM remains the source of truth,
  so a cleared style can still be restored on the next update. `setText` keeps
  its existing live-text guard and receives the cached number node.
- Update order, health strings, `Math.ceil(health) + " / 100"`, trail arithmetic
  and animation timing are unchanged. Trail width is still evaluated every
  update even when health is unchanged. There is no rounding, epsilon cutoff,
  cadence change, pooling, array change or draw/projection change.

JavaScript syntax, whitespace checks and the production build passed. Gameplay,
interaction parity and performance for this patch remain unverified. No tests
or simulation were added or run. The existing public v184 gameplay inspection
precedes this patch and cannot establish its runtime behavior or FPS effect.

CSSOM may normalize fractional percentage strings. The live-string guard can
still repeat an assignment for those values; it is not a guarantee of zero
writes for every unchanged fractional health/trail value.
