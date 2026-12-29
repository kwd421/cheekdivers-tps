# Basic enemy: user-selected scav-low baseline

The 2026-11-19 sight rule supersedes the sight values and hurt-range expansion
described below. See [enemy sight](ENGINE_API.md#enemies) for the current rule.

Source correction, 2026-10-10, against
`7e83435db512952da35d31fb4bc44e0b2078514a`.
The selected source is the Korean
[Zero Zone 넝마꾼 / scav-low page](https://escapefromduckov.net/ko/wiki/creatures/scav-low),
not the regular `scav` page used by the previous timing note. The runtime role
remains `scav`; `referencePreset: "scav-low"` records the selected provenance.
This note supersedes the old generic Scav timing values and the basic-Scav
weapon-expanded recognition description in `scav-fire-timing.md`,
`scav-combat-advance.md` and `combat-certainty.md`.

## Later source-alignment update (2026-10-11)

The historical sections below describe the earlier bounded correction. The
current public-source alignment is indexed in `public-ai-alignment.md`. Recent
qualifying hurt now doubles the selected search radius, sound ingestion uses
exact synchronous receipts, and hurt clues capture the source actor at impact.
Source Shoot intent also no longer waits for mechanical readiness to start.
The original collider/layer and behavior-tree bindings remain unavailable;
these changes do not establish complete original AI parity.

## Values connected in this bounded correction

- Display name: 넝마꾼
- Base/new-spawn HP: 35
- Sight distance: 15; field of view: 100 degrees
- Reaction reference: 0.65, stored as the existing `notice` parameter
- Outdoor night reaction factor: 1.5, applied to the awareness denominator
- Forget time: 8 seconds since the latest accepted genuine evidence
- Hearing ability: 1
- Shoot preparation delay: 0.35 seconds
- Trigger-active duration: sampled from 0.2–0.5 seconds per window
- Inter-window interval: sampled from 1–1.5 seconds
- Gun-holder damage multiplier: 0.82
- Gun-holder projectile speed multiplier: 0.65

Sawmill's basic `scav` routes no longer override the shared baseline with
early/later HP 45/55 or later `notice` 0.45. Their redundant sight/FOV overrides
are also removed, so basic routes on every map inherit the same preset.
Sawmill weapon choice, reserve, condition, protection, authored scatter,
home/leash and patrol coordinates remain equipment/map adaptations. Early/later
equipment differences are not separately verified original creature variants.
Guards, chargers, marksmen, named bosses and specials retain their distinct
profiles; no unverified source creature is assigned to those roles.

The `notice` value is consumed by the existing awareness gain denominator,
together with distance, exposure and stance. It does not impose an exact
0.65-second wait. This is a value alignment within REEDLINE's current recognition
model, not a completed recreation of the source reaction algorithm.

`AiFireWindow` already consumes the three timing fields. Window duration is
trigger intent, not a bullet quota. The equipped `WeaponRuntime` still owns
actual trigger mode, cycle, ammunition, condition and reload. The existing
REEDLINE transition rule overlaps the next preparation with the interval's final
0.35 seconds; the source behavior-tree transition ordering is not established.

## Bounded gun-holder coefficient slice

`gunDamageMultiplier` and `gunBulletSpeedMultiplier` are consumed only for
`route.role === "scav"`, unnamed/nonspecial actors with the explicit
`referencePreset === "scav-low"`. `EnemyFire.shotFactors` selects 0.82 as the
single ranged `damageFactor`, replacing the former basic-role fallback 0.58 and
the removed Sawmill early/later 0.48/0.58 overrides. These legacy factors do not
multiply or bypass the imported coefficient. Other NPC roles retain their
existing damage overlays; this slice does not change melee damage.

`ShotResolution.prepareShot` copies the equipped rules and freezes
`projectileSpeed × 0.65` once for that launched low shot. Shared flight,
launch/contact diagnostics and save snapshots use this effective speed. Restore
uses the saved effective speed rather than reapplying the current profile;
older records without factor metadata default the metadata to 1 without
recomputing their saved velocity. Shared equipped weapon rules and player shots
are not modified. Flight capacity planning uses the same speed factor to account
for the slower shot's longer lifetime.

At arrival, the existing shared damage path applies `rules.damage × falloff ×
0.82 × existing head policy`, followed by existing protection. Current legacy
`rules.damage` is already a per-pellet value, so this slice adds no second pellet
division. Original ammunition damage, global difficulty and AI combat scaling,
random critical hits, character scatter and specific original gun mappings are
not established by connecting these two holder fields. See
`shared-shot-resolution.md` for the bounded shared-flight contract and source
formula evidence. This is source-verified wiring, not live gameplay validation.

## Sight and equipped firing range are independent

For an unnamed/nonspecial basic `scav`, confirmed combat now observes within
`profile.vision`, which is 15 for this
preset. Equipping a longer-range weapon no longer changes that sight distance.
Quiet observation retains its crouch factor; night no
longer shortens it. As in Duckov's SearchEnemyAround, night narrows the view
angle instead: `sightAngle × lerp(0.2, 1, nightVisionAbility 0.5)`, 100° → 60°
(2026-10-24). Confirmed combat retains the previous omission of quiet
concealment multipliers. There is no permanent 2× combat sight rule. The later source-alignment update
adds only the verified recent-hurt predicate: latest damage at least 1, age
strictly below 1.5s and a present source receiver, latched at fresh observation.
It doubles the selected radius after the existing ordinary cap; a normal
basic-low combat search can therefore become 30 for that temporary window.

Damage still immediately establishes combat state and wakes observation through
the existing threat response, consuming the source actor position captured at
impact. This can provide a hidden attacker position as a remembered clue, but
does not grant physical visual contact or continuously track that actor. Existing turning, FOV and physical head/torso exposure
queries still decide `canSee`; the hit clue is not a firing target without sight.
Other roles keep their previous selected combat radius, with the same
qualifying-hurt multiplier applied to that selected radius.

The separate equipped range check remains in decision and shot selection,
including the compatibility fallback when no weapon runtime exists. Current and
recorded physical lanes, muzzle clearance, facing and ally gates are unchanged.
No blind shot, continuous hidden-player aiming, wall bypass, extra sight query or
projectile trace-distance substitution is added.

## Source fields still pending semantic mapping

- Combat move range 8 and combat move time 1–3 seconds: connected 2026-10-21.
  `CombatAdvance.tryRandomMove` walks to a random reachable point 1–8 units from
  the actor for at most a sampled 1–3 s (Duckov `MoveToRandomPos` semantics; the
  source sets `ai.combatMoveRange`/`combatMoveTimeRange` from the preset). The
  trigger stays the existing 1–3 fired-action budget, and the centre (the actor)
  and 1-unit minimum are assumptions: the behaviour-tree wiring is not in the
  source dump.
- Patrol radius 8: not connected to the authored patrol routes. Patrol speed 1.6
  is not a radius.
- Charge false and charge cooldown 2–4 seconds: no direct source-field mapping.
  Basic Scavs retain the non-charge `flank` role and the existing dry/broken-weapon
  melee fallback. Those policies do not recreate a source charge action.
- Minimum/maximum trace-target probabilities 0.3/0.7: connected 2026-10-21.
  As in `CharacterRandomPreset` (`ai.traceTargetChance = Random.Range(min, max)`),
  each scav rolls its chance once at spawn. On lost visual contact in combat it
  rolls once per confirmed sighting: success keeps the existing last-point
  pursuit, failure holds position facing that point until combat memory expires.
  Where the source tree consumes the chance is not in the dump; the once-per-
  sighting roll is an assumption. Force-trace distance 0 needs no code.
- Character scatter 0.65: connected 2026-10-21. The P-9 now carries the Duckov
  Glock scatter (weapon-handling.js), and NPC shots multiply the gun's current
  scatter by `gunScatterMultiplier` (source `CurrentScatter` =
  scatterBeforeControl × max(0.1, holder GunScatterMultiplier)).
- Remaining source character/weapon coefficients and elemental modifiers are
  outside this correction. Critical-chance gain -0.3 is not connected to
  REEDLINE's head policy. Original
  ammunition, difficulty and AI combat factors remain pending; the two connected
  holder coefficients do not establish full source damage or accuracy parity.
- The wiki's TOZ-66/TT-33/PM Item Pool is under Loot → Drops. It does not establish
  equipped-weapon probabilities, so no equipped pool or probability is imported.

The user's later movement distance 2.5m and ordinary melee preparation 0.5 seconds
remain separate approved REEDLINE tuning. They are not overwritten by source
movement fields. Existing save restore continues to preserve saved health and
equipment rather than resetting a survivor to the new base HP.
`raid-inventory.js` restores `enemy.health = state.health`, then sets the display
maximum to `max(new profile.health, saved health)`. A valid old survivor above
35 therefore retains that HP without overflowing the health bar. The old save
does not persist its original maximum separately: a wounded 40/55 survivor can
display 40/40 after this existing compatibility rule. This patch preserves that
rule without a health clamp, refill or new migration.

Saved trigger windows outside the corrected interval range use the existing
invalid-record preparation reset. Health, equipment, ammunition and mechanical
weapon clocks are not refilled by that reset.

## Bounded outdoor-night awareness and evidence forgetting

These additions apply only to `route.role === "scav"` with the explicit
`referencePreset === "scav-low"`, unnamed and nonspecial. Other roles keep their
existing night/awareness and 9/18/24-second event-specific memory policies.

`PlayerVision.isNight` exposes the same `daylight < 0.3` threshold as the existing
night label. During an actual successful physical low visual observation,
`WorldVisibility.isIndoor(enemy.root.position)` checks authored room geometry
through the existing `roomCells` spatial index and `roomIn` height/bounds check.
It neither scans every building nor depends on player room disclosure, entered
rooms or hidden roofs. The query is skipped for other roles, daytime, failed
vision and intervening cached-vision frames.

For a low enemy outdoors at night, the existing awareness gain denominator uses
`notice × nightReactionFactor`, or `0.65 × 1.5 = 0.975`. Distance, physical
exposure, crouch, sight distance and LOS remain separate existing factors.
Direct-hit/confirmed-combat recognition still bypasses the awareness threshold.
This is an explicit REEDLINE awareness adaptation of the source factor, not an
exact 0.975-second reaction timer or verified source behavior-tree parity.

The explicit REEDLINE interpretation of `forgetTime: 8` is that the most recent
accepted genuine evidence keeps memory-driven pursuit/search alive for at most
8 seconds. `ThreatResponse.lastEvidenceAt` uses the saved `Enemy.clock` domain.
Fresh physical vision refreshes it even before awareness reaches combat, without
granting combat merely for a glimpse. Accepted new sound refreshes it in both
the combat-sound pursuit branch and general hearing branch. Accepted direct-hit,
near-miss, actual allied damage and first witnessed casualty events also refresh
it. Unknown sounds remain clues; they do not establish confirmed hostility.
Ignored friendly gunfire, discarded footsteps, sound wake notifications alone,
cached `canSee`, route arrivals and state transitions do not refresh it.

Low `lostSight` is not evidence and cannot extend threat, combat, defensive or
cautious deadlines. Genuine low threat events use 8 seconds instead of the
legacy 9/18/24 values, and cautious memory gets no extra 12 seconds. New scheduled
vision/hearing and due first-casualty observations are processed before expiry.
Every normal enemy update checks the scalar deadline before decisions/movement;
expiry itself introduces no sight or indoor query. For distant enemies, the
first normal update after the deadline follows the existing 0.3-second cadence.

At expiry, last seen/head, visual samples, suspicious/threat/combat points,
combat sound and combat-search center are cleared. Attack intent/firing stance,
navigation and CombatAdvance are cancelled, and memory-driven states return.
The old 17-second investigation and 12-second search budgets cannot append a
tail after the same evidence expires. Seen-casualty and sound-ID dedup remain,
so forgetting cannot reread the same corpse or old sound as new evidence.

Save snapshots persist `lastEvidenceAt`; resume does not grant another 8 seconds.
Normalization runs after all per-enemy clue and firing/CombatAdvance fields have
restored. Older saves infer the latest valid genuine `lastSeenTime`, combat-sound
time, or original genuine threat/combat noted time, excluding `lostSight` and
self-derived state/duration timers. Inferred deadlines cap old memory clocks;
missing or invalid evidence timestamps expire memory. Older saves may therefore
forget earlier when they lack a genuine evidence timestamp. Saved HP, equipment,
ammunition, mechanical weapon clocks and seen casualties are preserved, without
any new save refill. Source field wiring and this documented interpretation do
not establish the original game's exact evidence-refresh semantics.

## Verification boundary

Only source/static review, `node --check` and `git diff --check` are permitted for
this correction. No tests, harnesses, simulations, browser state injection,
build, commit or deployment are part of it. Live return fire, range boundaries,
occlusion, reaction feel and save/resume are not gameplay-verified by these checks.
