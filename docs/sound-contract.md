# Weapon sound range and hearing contract

Source-stage implementation and review record, 2026-10-09, updated 2026-10-11
for synchronous source notice receipt. This record does not
establish build, playback, playthrough or publication verification. Those stages
must be recorded separately when performed; no automated test or simulation was
used for this source review.

## Data and provenance

`WEAPON_RULES.soundRange` is the weapon's authored base gunshot radius, separate
from projectile/damage `range`. `WeaponRuntime.rules.soundRange` multiplies this
base by the existing attachment `noise` multiplier. Both player and NPC firing
read that same effective field.

| REEDLINE kind | Base SoundRange | Provenance | Coverage limit |
| --- | ---: | --- | --- |
| pistol / P-9 | 20.3 | `reference-glock-s-glick-lv-2` | Duckov Glock (the P-9's established damage mapping), https://escapefromduckov.net/ko/items/s-glick-lv-2 |
| carbine / C-5 | 25.6 | `reference-ak74u-s-ak74-lv-2` | Duckov AK-74U (low-tier mapping chosen 2026-10-21), https://escapefromduckov.net/ko/items/s-ak74-lv-2 |
| shotgun | 24.8 | `reference-mp155-shot-mp155-lv-2` | Duckov MP-155 (low-tier mapping chosen 2026-10-21), https://escapefromduckov.net/ko/items/shot-mp155-lv-2 |
| marksman / M-7 | 35.2 | `reference-m14-787` | Qualified M14 reference; later core/ADS/spread coverage is documented in `m14-core-spread-contract.md` |

M14 item #787 displays Sound Range 35.2:
https://escapefromduckov.net/items/br-m14-normal . README's existing M-7 section
previously referenced that page for semi-auto firing and the special module,
but did not consume its sound range. This patch adds that one numeric reference.
The page is community-displayed data; its current game-build provenance is not
independently verified. Its displayed site version is v1.27.0.

The user's example value 23.5 is not assigned to any weapon. No weapon identity
or whole-weapon mapping is inferred from that example.

The existing suppressor multiplier 0.35 is a REEDLINE-authored, unverified
attachment value. It now multiplies the common weapon radius for either shooter
and separately scales rendered shot volume. For the M-7, the resulting radius is
12.32. This is arithmetic from the reference radius and existing attachment,
not an original suppressor-stat claim.

## Inspected original source and limits

The public repository describes itself as a partial game unpacking for
developers. The inspected revision is the 2025-10-24 initial commit
`31af938308b9a9ee117fc82e47f17a942f5a95df`. Its game build/version is unknown;
this is not a claim about the exact latest original implementation.

- `ItemAgent_Gun.SoundRange` reads the item's `SoundRange` stat. The shared
  firing path emits `AISound.radius = SoundRange` at the world muzzle, with its
  holder and team. The inspected stat is named SoundRange, not NoiseRadius.
  https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/ItemAgent_Gun.cs
- `AICharacterController.OnSound` ignores same-team ordinary/combat sounds,
  projects positions onto the horizontal plane, and checks strict distance
  less than `sound.radius * hearingAbility`. That method has no sight-ray
  attenuation or minimum-strength eligibility gate. Its hearing default is 1;
  the character preset supplies the per-profile factor.
  https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/AICharacterController.cs
  https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/CharacterRandomPreset.cs
- `OnSound` synchronously overwrites the shared noticed flag, source character,
  timestamp, normalized planar emitter-minus-listener direction and exact
  sound position for every eligible event. `alert` bypasses the ordinary team
  filter, including an emitter hearing its own alert. The method has no living
  listener check or target/combat promotion. `AIMainBrain.MakeSound` invokes
  `OnSoundSpawned` before its separate player filter.
  https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/AIMainBrain.cs#L106-L114
  https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/AICharacterController.cs#L409-L444
  https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/SoundTypes.cs
- `AIMainBrain.FilterPlayerHearSound` uses 3D distance less than or equal to
  radius times the player's HearingAbility, enemy/visible-on-screen filtering,
  and a SoundVisable threshold. REEDLINE has no SoundVisable equipment/stat
  system; this patch does not invent one.
  https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/AIMainBrain.cs
- Scav's displayed Hearing Ability is 1:
  https://escapefromduckov.net/wiki/creatures/scav . The scav archetype explicitly
  records this reference. Other NPCs and the player currently use the common
  neutral default 1 unless their actor/profile provides a factor; those other
  factors have not been individually matched to original presets or equipment.

### Grenade (2026-10-21)

Duckov `Grenade.cs` (duckovsrc 31af938) emits an `AISound` of radius 20 on
each physics bounce, at most `makeSoundCount = 3` times and at least 0.3 s
apart, typed `unknowNoise` (`grenadeDropSound` when flagged dangerous). Its
explosion goes through `ExplosionManager.CreateExplosion`, which emits no AI
sound. REEDLINE now matches that: bounces emit a 20-unit `grenade` noise
(ordinary-noise adapter), the blast emits none. The previous 70-unit blast
"gunshot" was an unsourced value. Measured on basement-map1 before the
change: one blast moved 58 of 73 NPCs to investigate, out to 70 units.

## Emission and eligibility

`rules/combat/gunshot-sound.js` is the single player/NPC emission helper. Its position
is already a world-space muzzle, so it sets the SoundField height offset to 0.
Other body-based sound calls retain the previous +1 height offset. Weapon kind
and rendered-volume multiplier are stored before `onEmit` runs.

`rules/ai/sound-perception.js` contains the common finite-position, listener factor,
team/self filter and audibility calculations:

- NPC hearing: horizontal distance strictly below effective SoundRange times
  hearingAbility. Strength is `max(0, 1 - distance/effectiveListenerRadius)` for
  authored awareness/rendering only, never event selection or eligibility.
  There is no 0.13 threshold or wall ray in AI eligibility.
- Emission-time receipt and scheduled wakes share one planar audibility result,
  including hearingAbility. Later FSM consumption does not retest range/team
  after the listener or source has moved.
- Player sound reception: 3D distance less than or equal to effective radius
  times hearingAbility. Player direction cues and enemy gunshot playback share
  this reception result. This explicit 3D/inclusive distinction is preserved
  from the inspected source, rather than falsely claiming identical geometry.
- Zero/negative/non-finite radius, zero/negative/non-finite hearing factors,
  invalid coordinates and overflowed listener radii cannot produce audibility
  or divide by zero. Missing hearing factors use the common default 1.

### Synchronous source notice and event order (2026-10-11)

`AISystem` uses the existing `SoundField.onEmit` callback for baseline and
scheduled policies. Each nondisposed NPC receives an eligible sound
synchronously before player filtering, using its current root position. It
calls `Enemy.recordSourceSound` with the emitted position, actual source and
emission timestamp in the `SoundField.time` domain. The producer copies the
exact position and normalized planar direction into `SourceNotice`, sets
noticed and overwrites the shared notice. It does not call `noticeThreat`, set
`canSee`, choose a target or promote combat. Death alone does not unregister
receipt, but a dead NPC never receives a pending FSM receipt or wake and does
not run the living FSM. Disposal releases the receiver. No dead-listener
registry is added.

REEDLINE event names adapt the public sound types as follows:

- `alarm`, `allyHit`, `casualty`: `alert`
- `gunshot`, `impact`: `combatSound`
- `footstep`, `door`, `roll`, `whistle`, other ordinary kinds: `unknowNoise`

These are explicit adapters, not claims that the original produces REEDLINE's
allied-damage/casualty sounds. The existing NPC `isEnemy` affiliation supplies
same-team filtering for ordinary/combat events, including self sounds. Alerts
bypass that filter, including self alerts. No original faction or group
membership is inferred. There is no grenade-drop producer in this game and no
`foundDangerObject` adaptation is invented.

`SoundField` keeps only one pending receipt per living listener in a `WeakMap`.
Every eligible later sound overwrites it, regardless of distance strength or
evidence priority. The old 1.4-second retained-event pool and strongest/priority
scan are removed. `heard` takes that receipt once in constant time and retains
event-ID deduplication. It does not consume or reset the shared noticed flag.
A receipt is usable only while its copied position is still the shared notice
position and the shared notice remains noticed with kind `sound`. A later hurt,
target assignment, clear or restore replaces that position, so an older sound
cannot replay after newer shared evidence, even at the same timestamp. A later
sound may overwrite shared hurt notice as in the source; independent
`latestHurt` remains intact.

The existing FSM consumes the exact copied emitter point for ordinary
investigation, danger clues and heard-player combat pursuit. The deterministic
1.5-unit/whistle offsets and alarm `event.threat` substitution are removed.
An alarm's optional legacy threat payload is not interpreted as heard position.
The source actor's live root is never resampled by sound consumption. Territory
checks now see the exact emitter clue. Threat evidence ranking, visual priority,
combat certainty, existing route goals, search offsets, reaction timers and
FSM transitions remain authored REEDLINE behavior, not verified Duckov BT
configuration. Final movement may still project a clue to a standable point.

The public `CheckNoticed` default 0.2-second threshold and reset-even-false
semantics exist separately in `SourceNotice`; no fixed 0.2-second task schedule
or reset call is added to the FSM. No behavior-tree/group asset is available
to establish when or how those source tasks run. A pending receipt waits for
this game's next ordinary observation and is not given a guessed freshness
gate. Source notice ages use the emission clock; authored threat/combat memory
still uses `Enemy.clock` when interpreted.

Pending receipts are transient and are not restored/replayed after a save.
The shared notice/latest-hurt snapshot is handled separately. Old saved
approximate threat points are not retroactively reconstructed as sound receipt.
There is one listener pass per emission, with no added per-frame receipt scan,
obstacle query or physical sight query. Baseline now shares the same producer
pass as scheduled policy. This is a static cost description, not a measured
performance claim.

The previous 75-player/55-NPC marksman discrepancy and the other 55-NPC overrides
are removed. The previous minimum strength shortened unobstructed hearing to
0.87 of its event radius; that hidden boundary is removed.

### Urgent allied-evidence wake correction (2026-10-10)

Under the scheduled policy, explicit `allyHit` and `casualty` events bypass the
ordinary 0.12-second sound-wake throttle. They still require a living listener,
the same self/team filter and planar audibility check. These two kinds neither
read nor advance `nextSoundWake`; gunshots, impacts, alarms and whistles retain
the existing gate and timestamp update. Known friendly-fire damage remains an
ordinary `impact`, so it does not gain this exemption and its same-NPC-team
audible receipt is now rejected by the combat-sound adapter. Independent
physically witnessed damage remains on its existing sight-based path.

The wake correction only sets `thinkDelay` and `remoteDelay` to zero. As of
2026-10-11 the eligible shared notice is already written synchronously, before
the throttle. The authored threat/FSM interpretation still occurs in the next
normal `Enemy.update` observation and consumes only the latest surviving
receipt. It does not grant sight or a concealed attacker's live position.
An audible injury or death behind visual cover can bring that observation
forward even when a recent gunshot wake owns the ordinary throttle. A later
eligible emission can replace this pending alert; there is no preserved
casualty priority queue in the inspected source notice contract.

Multiple urgent events before the same listener update repeatedly assign the
same zero delays; they do not queue additional observations. Each still writes
the shared source notice in event order. Eligible urgent events can bring a
normal observation forward, including the distant actor update, but introduce
no extra update loop or sight query in the emission callback. Events arriving
after a listener's turn wait for its next system update. This is source-only
reasoning, not measured reaction latency or scheduler performance; no automated
test, simulation, build or screen inspection was performed for this correction.

## Hearing, rendering and combat are separate

Enemy shot audio is played once by `PlayerHearing.onSound` via its reception
path. `EnemyFire` skips the runtime's `onSound("shot")` callback, preventing
double playback. The old 35-unit gunshot playback/cue cutoff is removed.
Reload/empty sounds remain a separate legacy mechanical-audio path with its
existing 35-unit playback cutoff; no original range for those sounds is claimed.
Player self-weapon audio remains local to its existing runtime callback.

In player reception, distance strength, the existing minimum rendered-gain
floor and wall transmission affect playback volume only. The AI FSM retains
its authored strength-based ordinary-sound awareness gain. Occlusion does not suppress AI
eligibility or the received-sound cue. Direction cues are suppressed for a
currently visible, on-screen source after playback, so visual suppression does
not mute a heard shot. Their remembered point is the emitted sound point.
Footstep radii and travel cadence remain authored values; player reception also
uses the common 3D/radius-times-ability contract.

This source-backed eligibility supersedes the earlier assistant-authored
GAME_DESIGN notes about walls weakening AI hearing. Those notes were a previous
REEDLINE design choice, not evidence that the original source uses wall checks.
Rendered audio retains its existing wall-gain model as REEDLINE presentation.

Source notice receipt never sets `canSee` or bypasses visual recognition or
shot-lane checks. A generic gunshot remains an investigation clue without
visual confirmation. The later authored FSM's actual damage/casualty evidence
retains its separate combat-certainty behavior; it is not producer behavior
verified from `OnSound`.

## Verification boundary

Changed sound modules passed `node --check`, and their source/docs diff passed
`git diff --check`. Static review covered all current emitters, emission order,
baseline/scheduled receipt, dead/disposed lifetime, latest overwrite, equal-time
hurt supersession, one-shot consumption, exact-position FSM readers, unchanged
player geometry/rendering and the lack of a retained-event reader.

This record covers syntax parsing and static source/diff review only. There is
no claim here of tested playback, measured audibility, playthrough or published
behavior. Generated bundles/standalone HTML were not changed during this source
stage; any later build and publication require their own verification record.
No automated test, harness, simulation, state injection, new instrumentation,
build, commit, deployment, browser, screen or game input was used. Live reaction
ordering, hearing, sound playback, scheduling latency, ordinary play/save-resume
and gameplay feel remain unverified.
