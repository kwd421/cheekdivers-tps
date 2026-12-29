# Unconfirmed gunfire investigation territory

Source-only correction on 2026-10-11, based on the existing movement-domain
rule in `design/AI_THREAT_RESPONSE.md` and the authored home/leash investigation
areas in `design/COMBAT_AND_POPULATION_REVISION.md`. This does not establish the
cause of a particular crowded encounter or copy a verified original-game rule.

## Decision boundary

For a `gunshot` or `alarm`, when there is no current physical sight, no active
combat certainty and no active direct-danger response, the proposed uncertain
investigation point must be inside the route's existing home/leash area. The
comparison retains the authored strict planar distance check and
`route.leash || 32` fallback. A route without `home` retains unrestricted sound
investigation.

The ordinary sound investigation now checks the exact emission-time position
copied into the latest source notice. The 2026-10-11 synchronous sound adapter
removes the previous `event.threat || event.position` substitution and
deterministic uncertainty offset. An alarm is heard at its emitter, not its
optional transmitted threat payload. See `sound-contract.md` for this
source-backed receipt change and the remaining authored FSM differences.
The shared `noticeThreat` fallback checks the point actually selected by
`ThreatResponse.notice`, because evidence-ranking rules can retain an older
point instead of the incoming sound clue.

## Evidence and current activity

The eligible sound is still received synchronously. Only its latest surviving
receipt is consumed once; later sound/hurt writes supersede older receipt.
`lastSoundId`, danger memory,
`ThreatResponse.notice`, its evidence renewal and existing reaction timing,
awareness and existing `heard`/`threat` diagnostics retain their prior paths.
The movement gate does not filter or discard threat memory.

A rejected destination does not replace `suspiciousPoint`, start or restart an
investigation, clear an existing sound-watch timer, stop the navigator or
request a new route. Existing patrol, return, suspicious observation,
investigation and search activity continues after any ordinary startle.
State-transition diagnostics are produced only for transitions that occur.

Noncombat investigation and search movement read `suspiciousPoint` or
`lastSeen`, so newly recorded rejected sound memory is not promoted into their
goals on a later update. The legacy `alert` normalization also checks its
`threat.point` fallback. Existing `suspiciousPoint` and `lastSeen` remain prior
activity rather than being subjected to a new universal boundary.

## Unchanged scope

Actual hostile hits, friendly hits, near misses, impacts, allied injuries and
casualties retain their established responses. Current sight, active combat
certainty and active defensive response are exempt from this uncertain-sound
movement check. Actual allied injury/casualty evidence can still establish
combat certainty without seeing the shooter. Visual recognition, combat
pursuit, attack gates and the existing territory check on uncertain player
sound clues during combat are unchanged.

The correction does not add a pursuit cap, search containment, an edge-of-area
goal, a new wait, a new AI state or a `holdOnSound` behavior change. Search
offsets, path traversal and navigation's existing standable-point projection
remain unchanged; this gate owns the proposed investigation clue, not every
subsequent path point or local search destination. Existing saves and threat
snapshots use the same fields, with no migration or reset.

## Verification limits

`dist/js/rules/ai/enemy.js` passed `node --check`; the owned-file diff passed
`git diff --check`. Static source review covered dangerous-sound consumption,
direct investigation, the shared threat fallback, later movement readers,
legacy alert normalization, evidence timing and the separate direct-danger
and combat paths.

No automated test, harness, simulation, state injection, new instrumentation,
build, commit, deployment, Mac access, browser access, screen inspection or
game input was performed. Live sound response, boundary-edge clearance,
repeated sounds, existing-route continuity, direct-danger/combat behavior and
save/resume remain unverified in ordinary gameplay. This is a source-level
boundary correction, not evidence that crowding or gameplay feel is fixed.
