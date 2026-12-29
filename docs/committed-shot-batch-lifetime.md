# Committed shot batch lifetime

## Ownership and release

`ProjectileFlight.dirtyShots` is a reusable, per-tick contact batch. A stopped
projectile adds its shot before releasing the flight record. `release()` clears
the record's shot reference and removes the shot from `shots` when its last
pending pellet ends, but the contact batch still needs that payload through
`ShotResolution.commitContacts()`.

Previously, the batch was cleared at the start of the next active-flight tick.
When a contact tick ended the last active flight, later idle ticks returned
before that clear. The final committed batch could therefore retain its shot
payloads until another active-flight tick, `clear()`, or combat disposal. This
was bounded last-batch retention, not an accumulating leak, evidence of a
retained previous raid, or a GPU-resource ownership issue.

`advance()` now clears `dirtyShots` immediately after `commitContacts()` returns.
The Set is reused, and the existing pre-collision clear remains. This releases
the completed batch's ownership on the same tick without waiting for another
flight. Shots with pellets still in flight remain owned by their active records
and the `shots` map. Their rules, head eligibility, kill-cue state, and pending
counts are unchanged.

## Contact and feedback order

`commitContacts()` consumes the Set synchronously. It first finishes enemy
deaths across the whole tick's batch, then processes each shot's hit feedback
and clears that shot's `feedbackHits`, and finally clears `deathCredits`. It
does not retain the Set or defer its iteration. Its downstream calls receive
targets, values, or positions rather than the batch; feedback records keep
their own data and player hurt direction copies the source position.

The new clear runs only after those steps return and before actor history is
advanced. Collision batching, same-tick sibling collisions against living
geometry, death credit, feedback order, and actor-history order are unchanged.
No exception wrapper was added: a thrown commit still interrupts advancement
as before, and this change makes no recovery guarantee for a partial commit.

## Verification limits

Verification is limited to source review, JavaScript syntax checking, and
diff/whitespace checks. No tests, harnesses, simulations, builds, browser or
device runs, commits, or publication were performed. This is a source-level
batch-ownership correction; no heap reduction, memory-usage benefit, or FPS
benefit has been measured.
