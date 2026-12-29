# Preserve hostile-hit evidence across cached sight

Source-stage correction, 2026-10-09, reviewed against
`0985804e177bf2a4fe55458593800d67b03156fe` (v191). This is a REEDLINE event-order
fix, not a claim about the original game's internal AI. Only source inspection,
JavaScript syntax and diff checks were performed. No tests, harnesses,
simulations, builds, browser/Mac gameplay, commits or publication were performed
for this change.

## Source-proven loss window

`Enemy.canSee` is assigned by `Enemy.observe`, not refreshed when damage arrives.
`Enemy.update` advances the actor clock each update but runs observation only
when `thinkDelay` reaches zero. A previous visual observation can therefore
remain cached after the player has moved out of physical sight.

1. Physical observation confirms point A and `lastSeenTime = tA`.
2. Before another observation, the player leaves that sight line. A surviving
   enemy receives a travelled player projectile at `tB > tA`, while its cached
   `canSee` is still true. `ShotResolution.commitContacts` passes the shot's
   stored launch origin to `Enemy.receiveHit`; it does not use the player's
   current hidden position.
3. `receiveHit` supplies the existing approximate 9m reverse-bearing clue B to
   `noticeThreat(..., "hit")`. Previously, ongoing visual combat rejected B
   from `combatPoint` because the hit branch required `!owner.canSee`; the hit
   rank 5 also failed the fallback comparison against contact rank 6.
4. `noticeThreat` forces `thinkDelay = 0` (and the scheduled policy's
   `remoteDelay = 0`). The next observation can reject physical sight, but the
   newer incoming-hit bearing had already been discarded. Pursuit then retains
   old visual A unless independent newer sound evidence happens to replace it.

This sequence is static source reasoning, not a reproduced gameplay failure.
Gunshot hearing can mask it: after sight loss, a newly heard player event can
create `combatSound` and redirect pursuit. That fallback is not guaranteed.
`soundAudibility` rejects an NPC outside the effective planar hearing radius,
including a suppressed shot's reduced radius. Also, `SoundField.heard` skips
event IDs already consumed by an earlier observation; `observe` advances
`lastSoundId` even while sight holds. A later projectile impact does not
re-emit the launch gunshot. The victim's own hit alarm is self-filtered and
cannot supply its own `combatSound`.

## Minimal correction and target priority

`ThreatResponse.notice` now records `combatPoint`, `combatNotedAt` and
`combatKind` for every valid hostile `hit`, regardless of cached `canSee`.
It retains the existing finite-point guard and existing combat-duration branch.
No new visibility query, timer or state field is introduced.

The unchanged `Enemy.combatTarget` controls which recorded evidence is used:

- While `canSee` is true, confirmed visual memory remains the target for the
  current encounter. Recording hit B does not replace `lastSeen` or grant sight.
- Once `canSee` is false, a hit overrides eligible visual memory only when
  `combatNotedAt` is strictly newer than `lastSeenTime`. Equal-clock visual
  contact wins. A hit and visual observation on the same actor-clock value are
  deliberately not ordered more finely by this change.
- An actually heard player clue still overrides the selected bearing only when
  its existing `combatSound.time` is strictly newer.
- A later successful physical observation calls `confirmVisualContact`, updates
  `lastSeen`/`lastSeenTime`, clears `combatSound` and records fresh `contact`,
  replacing the retained hit evidence through the existing contact branch.
- Existing `combatStartedAt` continues to exclude an earlier encounter's visual
  memory. Ally-hit/casualty severity comparisons and their target-selection
  behavior are unchanged; a victim location does not acquire hit priority.

Severity values, certainty durations, reaction timing and general `threat.point`
selection are unchanged. In particular, the separate general-clue
`hitAfterLostContact` gate still requires `!owner.canSee`; this patch retains the
hit specifically as combat evidence without changing that clue's semantics.
Known friendly fire still uses `friendlyHit`, which is absent from
`combatDuration`, so it does not receive this hostile-hit recording behavior.
FOV, exposure, facing, weapon reach, muzzle/ally gates and attack rules remain
unchanged.

## Save/resume review

The existing `ThreatResponse.snapshot` already includes `combatPoint`,
`combatNotedAt`, `combatStartedAt`, `combatKind` and `combatUntil`. `restore`
already validates the point and numeric timestamps and accepts `hit` as a
combat kind. No save schema or migration changes are needed.

`RaidInventory` saves the threat snapshot beside the actor's `clock`,
`lastSeen`/`lastSeenTime` and `combatSound`; restoration restores the actor clock
and visual memory before the threat. Thus the newly retained hit and its
ordering relative to visual/sound timestamps use the existing persistence path
without resetting certainty or encounter start. Actual visibility is still
re-evaluated by ordinary observation after resume.

Legacy saves without `combatUntil` still recover only unambiguous visual combat
or contact/lost-sight memory. Old hit/casualty clues without hostile provenance
are not promoted by this patch. A hit discarded before this correction cannot
be reconstructed from an older save.

Manual follow-up remains necessary to observe a real cached-sight interruption,
the no-fresh-sound case, equal-clock/later visual priority and save/resume. This
source correction is not a claim that those gameplay checks have passed.
