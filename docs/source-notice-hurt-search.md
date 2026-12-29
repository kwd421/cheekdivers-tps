# Source notice and temporary hurt search

The 2026-11-19 [enemy sight rule](ENGINE_API.md#enemies) replaces the doubled
hurt-search radius described below. The source notice still records hit clues.

Source-only alignment, 2026-10-11, based on REEDLINE
`5784a015da243c028252927dee377c86fc9117d2` and the pinned public partial unpack
`31af938308b9a9ee117fc82e47f17a942f5a95df`. This note supersedes the approximate
nine-meter hit-point description in `hostile-hit-bearing-order.md` and the
unconditionally fifteen-meter basic-combat search description in
`scav-low-baseline.md`. Their other authored behavior/persistence boundaries
remain applicable. This is a bounded producer/predicate/radius port, not runtime
or full original-AI parity.

## Pinned executable evidence

- [AICharacterController.OnSound, OnHurt, IsHurt, isNoticing and
  SetNoticedToTarget](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/AICharacterController.cs)
- [SearchEnemyAround](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/NodeCanvas.Tasks.Actions/SearchEnemyAround.cs)
- [CheckNoticed](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/NodeCanvas.Tasks.Conditions/CheckNoticed.cs)
- [AIMainBrain search and obstruction masks](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/AIMainBrain.cs)

`OnHurt` ignores buff/effect damage callbacks. Every other callback overwrites
noticed, latest damage, source, hurt/notice time, normal and notice position.
With a source character, it copies that character's current root position;
without one, the point is self root plus damage normal times three. The source
identity is a reference, but this producer does not continuously refresh its
captured point. `IsHurt` tests strictly younger than the configured threshold
and finalized damage at least the configured damage threshold.

`SearchEnemyAround.OnExecute` separately latches `IsHurt(1.5,1)` plus source
character/main-receiver existence. It does not require source life or an enemy
team. Search doubles its selected radius when latched; it does not widen the
angle or guarantee acquisition. The missing serialized behavior trees do not
establish which source preset executes which task/configuration.

## Shared producer API

`SourceNotice`, owned by each `Enemy`, stores one event-ordered notice and a
separate latest-hurt record. `Enemy.recordSourceSound(event)` accepts an already
eligible `{position,source,sourceId?,time}` event and records exact copied event
position, source reference/stable ID, time and normalized planar bearing at
receipt. It has no threat transition, awareness, visual or targeting effect.
Eligibility and synchronous sound delivery belong to the sound producer, not
this record API. Sound changes the shared notice without changing latest hurt.

`recordSourceHurt` accepts `{finalDamage,source,sourceId,time,normal,
isFromBuffOrEffect?}`. Zero, subthreshold and source-less non-buff hits overwrite
the latest record too; they cannot leave an earlier qualifying hit active.
The hurt notice direction keeps the supplied damage normal. If a source root
exists, its position is copied inside this callback before deferred deaths move
any roots. No launch-origin substitution or later live source-position lookup
is used for that notice point.

`checkNoticed(now,threshold=.2,reset=false)` uses strict age comparison and
clears noticed after evaluation whenever reset is requested, even for a false
answer. It does not automatically clear an expired flag. `noticeFromCharacter`
returns the stored reference only while noticed is true, without another age
gate. `setNoticedToTarget(target,now)` copies the target/root adapter position,
source/time and normalized 3D direction, but leaves the noticed flag unchanged.
No current behavior-tree consumer or leader/group sharing is invented.

The authored scheduled sound consumer uses the exact copied position delivered
by the synchronous receipt path. Its combat sound, danger clue and suspicious
point no longer apply deterministic uncertainty offsets or substitute an alarm's
separate `event.threat` payload. The receipt path discards an earlier sound if a
later shared sound/hurt/target write has replaced its notice-position object.
It does not resample listener position or choose an older stronger sound at
observation. The existing FSM/territory/reaction interpretation remains authored;
no missing behavior-tree timing or automatic combat transition is imported by
the producer.

## Impact, aggregation and classification

`ShotResolution.applyImpact` records one hurt per accepted actor contact after
existing protection/final damage, before batch death finalization. HUD damage,
pellet counts, health changes, flashes, death credits, kill cues and paid flight
still use the existing aggregate paths. `commitContacts` does not record a
second aggregated hurt. Summed subthreshold pellets therefore cannot satisfy
the one-point threshold. A later zero contact can invalidate the earlier hit
even if the shot's displayed aggregate damage is positive.

The existing aggregate hostile reaction consumes that aggregate's last contact
notice point. It no longer invents a nine-meter reverse-bearing point or reads
the source root again during reaction. The stored point can guide the existing
authored pursuit, but cannot set `canSee`, `lastSeen`, `lastSeenHead`, exposure or
an attack permission. Friendly-impact handling records the same primitive and
uses the captured point under the existing `friendlyHit` classification; it
does not promote that classification into hostile combat. Existing NPC
same-side collision exclusions remain unchanged.

The recorded finalized scalar is this project's existing returned
post-protection contact result. This port does not replace original/current
armor, elemental minimum-damage, difficulty, critical or lethal-overkill math.
The reusable producer accepts finite signed scalars, as literal OnHurt has no
positive-damage gate; any value below one replaces and invalidates an earlier
qualifying hurt. Current ordinary dealt-damage contacts remain nonnegative.

The unarmed strike supplies the player actor identity and actual `takeDamage` result instead
of hard-coded reported damage ten. Its reverse attack-direction normal is an
explicit REEDLINE adapter, because no original collider normal exists in this
authored unarmed strike. Projectile contacts consume `hit.normal` from the selected
existing REEDLINE volume: ellipsoid inverse-transpose radial gradient or player
sphere radial normal. SourceNotice copies that borrowed synchronous normal
before flight scratch is reused. For a start-inside `t=0` contact this is the
selected volume's radial gradient, not an actual boundary-contact claim. Exact
center/degenerate normals may be null; reverse travelled direction is the
explicitly non-parity fallback. The original collider shapes/anchors remain
unavailable.

## Search lifetime and physical gates

Each new `Enemy.observe` is this implementation's search-action boundary. It
latches qualification from the latest event at the observation's current shared
time. Eligibility is age strictly less than 1.5, finalized damage at least one,
and a still-existing source character/receiver adapter. A dead source qualifies
while its receiver still exists. No team, source-alive or source-target-priority
condition is added.

The multiplier applies after selecting the existing ordinary range, including
ordinary quiet concealment and environment cap. An ordinary low combat range
of fifteen becomes thirty for a qualifying observation; a player-derived
twenty/thirty-two-meter cap is not reapplied after doubling. Quiet low search
retains its existing night/crouch factors before the same multiplier. Other
roles retain their existing configured quiet/combat/weapon-expanded selection
and receive only the same temporary multiplier. No profile is permanently
enlarged, weapon reach changed, FOV widened or extra physical query introduced.
Cached observation between scheduled searches retains its existing semantics;
it does not refresh the hurt timestamp.

Every current wall, terrain and physical roof gate remains active, including
render-hidden roofs. The source's qualified search removes only the named
`FowBlock` bit from its selected serialized normal/thermal mask. There is no
verified source-layer mapping for REEDLINE world records, so this mask adaptation
is deliberately omitted. This is not an instruction to ignore walls.

The source's collider-transform anchors, 3D search distance, height/close-contact
rules, overlap ordering and one obstacle ray differ from this project's planar
range/FOV, close-contact adaptation and head/torso exposure rays. Those physical
geometry adapters are preserved rather than presented as full original collider
parity. Search still requires their successful physical exposure result.
Activation of the source-shaped candidate geometry is deferred because the
original serialized receiver-transform binding is missing. A floor-root
substitution creates a nearby pitch/FOV blindspot; a body-center substitution
raises the source ray endpoint above this project's head/cover geometry. Neither
is silently accepted as the original binding. See
`source-perception-geometry.md` for the verified equations and this blocker.

## Coherent time, persistence and lifecycle

New notice/hurt records use `SoundField.time` for emission, impact and physical
observation. A distant enemy's local `Enemy.clock` can lag until its accumulated
update; stamping new hurt in that local domain would incorrectly age it by the
pending delta on the next observation. This shared time avoids that race. The
existing authored threat/reaction clocks remain in their prior local domain.

Snapshots store finite nonnegative notice/hurt ages, finalized damage, copied
points/normals, notice flag/kind and stable source IDs, never raw actor graphs.
Restore validates those records, resolves current actors by stable player/enemy
IDs after all actors restore, and rebases timestamps to current shared time
minus saved age. It does not grant another .2/1.5-second lifetime. An absent
source resolves null and cannot qualify. A notice and latest hurt can refer to
different sources after later sound, and remain independent on restore.
Persisted IDs require the actual currently present registered source reference
and matching identity; a supplied ID alone cannot recreate a source-less hit.
Disposal before capture or failed ID resolution clears the persisted identity,
so a later repeated save/load cannot resurrect that missing source.
Legacy saves without this record start empty; old approximate threat points or
combat kinds never manufacture damage/source provenance. Actual visibility is
reset by the existing restore path and hurt qualification is latched only by a
new physical observation.

A registered current gameplay actor is the project's character/receiver
adapter. Enemy construction and ShotResolution's player registration establish
receiver presence. Enemy/CombatSystem disposal mark those receivers absent;
ordinary death does not. Enemy disposal also clears its own notice references.
This adapter is not an assertion about original DamageReceiver component or
collider lifecycle parity.

Already-paid saved projectiles retain their existing source role/ID resolution,
effective damage/speed and launch payload. A later restored contact records its
new current impact-time source root; no launch snapshot is used as hurt origin,
and no payment, ammunition, damage-factor or velocity is recalculated. Existing
actor/contact batching and death order stay intact.

## Remaining unknowns and verification boundary

The source producer does not establish REEDLINE's immediate combat certainty,
awareness one, alarms, flinch/reaction/turn timers, four-second recognition
shortcut, evidence forgetting, fire-window orchestration, stationary attacks,
post-fire movement or target-selection priorities. These remain explicitly
authored policies because their behavior-tree consumers/assets are missing.
No original faction, group membership, thermal layer, target visibility factor,
night-vision asset or alternate source actor priority is inferred.

Verification is source/call-path review, `node --check` for owned JavaScript and
`git diff --check`. No tests, harnesses, simulations, new instrumentation, build,
commit, deployment, browser, Mac, game, screen or input access are performed.
Occlusion, range edges, hurt/sound ordering, dead-source lifetime and save/resume
remain runtime-unverified.
