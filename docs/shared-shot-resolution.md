# Shared ranged-shot resolution and projectile flight

Names since 2026-12-12: what this record calls head credit is weak point credit
(any hit volume marked `weakPoint`; today the heads). `headAimCritical` →
`weakPointAimed`, `headTargets` → `weakTargets` (id → body part),
`refreshHeadTargets` → `refreshWeakTargets`, `geometricHead` → `weakContact` and
`part`. The current wording is in ENGINE_API.md (damage.js, ballistics.js).

Implementation contract for the bounded travel slice built on v174 source
`62e395fe74336b90bdc704948e83039736e2abd9`. This replaces the former immediate
full-ray resolver described in this document. Syntax/source review is separate
from build, publication, gameplay and measured performance verification.

## Numeric scope and provenance

| Weapon | Weapon-base projectile speed | Basis |
|---|---:|---|
| M-7 / marksman | 121 | Qualified M14 #787 Bullet Speed reference |
| P-9 / pistol | 110 | Explicitly authored `legacy-visual-fallback` |
| C-5 / carbine | 110 | Explicitly authored `legacy-visual-fallback` |
| S-12 / shotgun | 110 | Explicitly authored `legacy-visual-fallback` |

Speed means game-world distance units per simulation second. The selected M14
field comes from [M14 #787](https://escapefromduckov.net/items/br-m14-normal).
Its wiki version badge does not establish a matching original executable/data
build. Referencing this field does not validate the rest of the fictional M-7.
The other speeds reuse the previous cosmetic pace as an explicit local gameplay
choice, not an original numeric mapping. `effectiveWeaponRules` rejects
non-finite/non-positive authored speed.

The consumer chain is supported by the unofficial source snapshot
`31af938308b9a9ee117fc82e47f17a942f5a95df` (2025-10-24; game build unknown):
[gun BulletSpeed getter](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/ItemAgent_Gun.cs#L231)
feeds [context.speed = gun stat × holder multiplier](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/ItemAgent_Gun.cs#L958-L969).
The [holder getter](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/CharacterMainControl.cs#L818-L828)
uses its calculated stat, falling back to 1. The projectile
[forms velocity from the context direction and speed](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/Projectile.cs#L160-L168),
then [caps delta at 0.04 seconds, applies gravity, and clips this frame's distance
to remaining reach](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/Projectile.cs#L176-L188).
If still alive, it [adds normalized direction × that distance to
position](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/Projectile.cs#L298-L301),
with no unit conversion. The gun supplies a normalized direction. Its
[aim marker](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/AimMarker.cs#L149-L198)
displays raw muzzle-to-aim `Vector3.Distance` followed by ` M`. Thus one world
unit equals one displayed M in that snapshot; physical metres and current-retail
parity are not established. REEDLINE's M-7 base 121 matches the selected field.
The later bounded low-NPC holder slice below implements one selected modifier;
other character/ammunition speed mappings remain unestablished. No separate
ammo-speed factor was seen in `ShootOneBullet`; general stat modifiers remain possible.

The current M-7 core remains damage 27, capacity 20, range 30.7, reload 3 seconds,
and cycle `1 / 11.67`; the older proposal's 0.82-second M-7 cycle and 0.2-second
fastest-cycle assumption are obsolete. Existing ammunition/attachment handling,
head multipliers, per-pellet damage and protection are unchanged.

`projectileReach(rules) = max(320, range * 4)` remains a technical limit.
Effective range remains a damage parameter. `damageAtDistance` remains the
existing shared evaluator, including its 0.5 floor. This slice adds no gravity,
positive damaging radius, wall/unit penetration continuation, new ammunition
stats/effects, random crit model or new distant damage curve.

### Bounded scav-low holder correction, 2026-10-10

The user-selected [scav-low reference](https://escapefromduckov.net/ko/wiki/creatures/scav-low)
supplies holder gun damage 0.82 and gun bullet speed 0.65. The pinned unofficial
[per-bullet damage/speed consumer](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/ItemAgent_Gun.cs#L958-L983)
establishes multiplication semantics: weapon damage × ammunition bullet-damage
multiplier × holder damage multiplier ÷ shot count, and weapon bullet speed ×
holder bullet-speed multiplier. This is evidence for coefficient ownership,
not a copied implementation or proof of a matching current game build.

`EnemyFire.shotFactors` applies the imported profile fields only when role is
`scav`, `referencePreset` is `scav-low`, and the profile is unnamed/nonspecial.
Its damage factor 0.82 replaces the former authored basic-Scav 0.48/0.58 factor;
they are not multiplied together. Existing REEDLINE shotgun `rules.damage` is
already damage per pellet, so it is not divided by eight again. Other NPCs keep
their authored `fireDamage` or 0.58 fallback; the player keeps damage factor 1.
Both imported low coefficients are checked for finite valid values.

`prepareShot` accepts a finite positive `projectileSpeedFactor` (default 1),
copies the weapon rules, and freezes their speed × factor into `shot.rules`.
For this preset, current 110-base weapons travel at 71.5 world units/second;
an equipped M-7 travels at 78.65. These are corrected speeds for existing
REEDLINE weapons, not named PM/TT-33/TOZ-66 weapon mappings. Launch diagnostics,
travelled collision segments, contact diagnostics and persistence use that same
effective speed. Player and non-low NPC factors remain 1. Shared weapon rules,
sound radius, damage range, weapon identity, ammunition, rounds and reload clocks
are not changed by the holder-speed correction.

Scatter 0.65, runtime use of critical-chance gain -0.3, elemental modifiers,
original ammunition `BulletDamageMultiplier`, global difficulty/AI combat factors
and named weapon mapping remain deferred. The historical critical-gain formula
is verified below; the current basic enemy's final critical rate is not mapped.
Existing scatter/head/protection/ammunition policies
remain local compatibility behavior. Applying two holder coefficients does not
establish exact original final health loss or full creature/weapon parity.

## Ownership and tick order

`CombatSystem` owns one `ShotResolution`; it owns one `ProjectileFlight`.
Player and NPC callbacks still sample their existing directions and share the
same emission, finite travel, nearest-contact and impact implementation.

`WeaponRuntime.fire` still consumes ammunition and condition and starts cooldown
at emission. Sound, muzzle flash, recoil, spread sampling and scatter growth
remain at emission through their existing callbacks. A launched payload freezes:

- Numeric shot ID, player/NPC role, stable source ID (`player` sentinel for player)
- Weapon kind/item ID, selected ammo, effective speed, holder speed factor and provenance
- Muzzle-origin position, normalized direction, launch time and technical reach
- Effective damage/range/armor penetration and NPC role damage factor
- Head multiplier policy and the new player's firing-time head-aim boolean
  (saved head-eligible actor IDs are retained only for legacy player flights)

Mutable shooter/weapon/cursor state is not a damage input. Killing a shooter or
swapping, unloading, modifying or removing its weapon does not cancel paid flight.

Traversal first moves the player, advances doors and updates AI movement/spacing.
Combat advances its clock, updates Vitals, prepares the player's current pose,
then advances existing flights before accepting new firing. Lethal arrival falls
the player and returns before either side can fire again that tick. New shots
are born at the current combat clock and first travel next tick. Pause stops
combat time; inventory/map/search screens retain their existing world behavior.
The existing simulation delta cap is unchanged.

Chest-to-muzzle obstruction remains an immediate paid-shot exception: player
shots clip to the nearest obstruction and show a short contact; NPC pellets abort,
show the obstruction effect and cancel pending firing intent. No damaging record
starts beyond the obstacle. Fire-time consumption/sound/spread still occur.

## Environment and actor collision

Every flight advances one finite straight segment, clipped to remaining technical
reach. The earliest eligible environmental or actor fraction terminates that
pellet. World blockers win exact actor/world ties. Actor ties retain enemy roster
order, with the player after NPC candidates.

`SightQuery.traceProjectile` is a separate endpoint-inclusive ballistic query.
Default sight/sound `trace` tolerances and terrain sampling are unchanged.

- Launch/restoration caches only immutable static solids, physical roof proxies
  and terrain along the remaining ray. Static colliders use WorldQuery's existing
  cells; dynamic records are excluded. A `staticRevision` change rebuilds the
  remaining cache. Future mutation/removal of static geometry must invalidate it.
- Live doors are queried over each travelled segment using their current animated
  collider. The current dynamic collection contains doors only. This is a bounded
  per-flight × door-count scan, not a full static/scene scan.
- Slabs include both endpoints and initial overlap. Roof rays include both ends
  without changing camera cutaway behavior. Zero-length queries never normalize
  an empty direction.
- Terrain includes both endpoints, samples no more than 0.8 spatial units apart,
  and refines the first observed above/below crossing with eight bisections. This
  remains procedural-height sampling, not an exact swept terrain mesh.
- Existing `bulletPassThrough`, fence, wire-fence, railing and grating exemptions
  remain. Solid walls, trunks and roofs still stop bullets.

A local reusable 5-unit actor grid is built once per active-flight combat tick.
It indexes previous/current root bounds expanded by the existing 1.35 broad-phase
radius. Only crossed local cells supply collision and near-miss candidates.
Empty-flight ticks only remember roots, avoiding grid/cell-string construction
while preserving the first subsequent travel tick's movement history.

Enemy geometry remains the existing articulated ellipsoids; player geometry
remains the two crouch-adjusted spheres. Relative-root translation sweeps a moving
actor against the projectile segment. End-frame orientation/pose/crouch are used;
this is not exact rotating/skinned continuous collision. Enemy volume inverses
are prepared lazily at most once per local actor/tick. Only unique logical anchor
ancestry is updated, never the hidden Varyag visual/bone subtree.

Important retained fidelity limit: NPCs beyond the existing 65-unit threshold
can still update logical movement/pose at approximately 0.3-second cadence.
The relative sweep covers observed previous/current root displacement, but does
not make those far poses continuously fresh. Nearby pose/rotation sampling retains
the existing tick quantum. Door rotation similarly uses the live end-frame
collider rather than an exact continuously rotating-door sweep. AI scheduling
and corridor wake redesign are explicitly outside this slice.

## Contact, damage and feedback

Each pellet stops on its first eligible live actor or blocker. Owner exclusion,
player-to-NPC damage and NPC-to-player damage remain. The explicit shared contact
field `includeNpcs` is true for player shots and false for current NPC shots
(`npc-ignore-same-side`). All current NPCs count as one side; no distinct faction
system is implied. Flight excludes these NPC candidates before hit-volume
intersection, so an allied NPC neither takes damage nor stops the bullet, even
when entering its path after emission. Dead actors remain excluded; this
introduces no corpse collider policy.

`EnemyFire.friendlyInLine()` clears its blocker and returns immediately under
the identical active NPC policy. This covers the current safety lane and both
stored-aim veto sites, including their ally-wait/crowd-yield initiation. The
existing ally-lane machinery remains available if an eligible contact policy
needs it later. Body collision/separation, world/static/live-door collision,
chest-to-muzzle obstruction, physical LOS/range, turning, weapon cycle/reload,
committed attack and the 2.5-unit combat advance are unchanged. This change adds
no query, candidate collection or per-frame allocation.

### Same-side source evidence and limits

In the pinned unofficial community snapshot
`31af938308b9a9ee117fc82e47f17a942f5a95df`,
[projectile receiver filtering](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/Projectile.cs#L213-L219)
skips same-team receivers before damage, penetration and stopping; the gun
supplies its holder's team. No ally veto was found in the examined
Shoot-to-Trigger-to-gun ready/fire path. Serialized behavior trees and masks were
not available, and the installed original-game version is unknown. This supports
the bounded coherent policy here, not a claim that all original AI decisions or
the current installed game behave identically. The all-NPC side assumption and
removal of ally-driven firing delays are explicit REEDLINE choices. No general
faction system or original source implementation is imported.

At contact, falloff uses total muzzle-to-contact travelled distance. Current
armor durability/protection and player dodge are read at arrival. Newly fired
player shots use their frozen firing-time head-aim boolean for head/critical
credit, with multiplier 1.65 and the same credit-selected helmet/body routing.
Physical actor contact is still required; anatomical head contact and a matching
aimed-at target ID are no longer extra gates for new player shots. Legacy saved
player flights without that boolean retain the old gate until they finish.
NPC actual head contact retains multiplier 1.55 and profile damage factor (default 0.58,
with the selected ordinary scav-low holder factor 0.82 replacing that policy).
The existing `takeDamage`, `Vitals.hurt` and shared protection formula are reused.

### Verified critical references and remaining pipeline differences, 2026-10-10

The [M14 #787 page](https://escapefromduckov.net/items/br-m14-normal) displays
Crit Chance 0.23 and CRIT DMG Multiplier 1.65. `M14_CORE_REFERENCE` now records
these as `critRate` and `critDamageFactor`, explicitly reference-only.
`WEAPON_RULES.marksman` selects named core fields and copies neither value;
`effectiveWeaponRules` spreads that selected rule record, not the reference
object. Neither new field reaches launched/saved shots or the damage path.
No value is assigned to P-9, C-5, S-12 or an NPC profile by this correction.
The wiki badge does not prove the data matches the pinned source or a current
official executable. This is a metadata/provenance correction only.

The historical comparison report's anatomical helmet-routing recommendation is
not an approved fix. In the pinned unofficial snapshot
`31af938308b9a9ee117fc82e47f17a942f5a95df`,
the [gun's crit stat getters](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/ItemAgent_Gun.cs#L239-L241)
read calculated weapon stats. The
[launch-time composition](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/ItemAgent_Gun.cs#L984-L989)
is:

- Rate = weapon CritRate × (1 + holder GunCritRateGain + ammunition crit-rate gain)
- Factor = (weapon CritDamageFactor + ammunition factor gain) ×
  (1 + holder GunCritDamageGain)
- For the [main-character firing branch](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/ItemAgent_Gun.cs#L930-L940),
  rate is then replaced by the firing-time `AimingEnemyHead` boolean as 1 or 0.

The examined [mouse head-selection path](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/InputManager.cs#L603-L673)
sets a single boolean from a screen ray's HeadCollider hit and adjusts the aim
point. It does not attach a target ID to the critical payload. The projectile
[copies rate/factor to each DamageInfo](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/Projectile.cs#L246-L268).
[Health rolls on damage receipt](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/Health.cs#L330-L362)
and uses that same critical flag for the damage factor, HeadArmor/BodyArmor
selection and helmet/body durability wear. The examined path does not derive
this flag from the struck collider's anatomical head identity. It also applies
separate difficulty, armor and NPC-vs-NPC AI factors; displayed base damage
alone therefore does not establish final health loss.

The later user-requested bounded player correction captures one boolean in
`CombatSystem.shoot`: the existing `AimRig.refreshHeadTargets()` query has at
least one eligible enemy head. The query's alive/visible eligibility and head
geometry are unchanged. It runs for both hip fire and ADS, with no new right-mouse,
ADS, nearest-target or aim-radius gate. `prepareShot` stores `headAimCritical` as
a non-writable, non-configurable property before pellet emission. All pellets
share that shot and boolean; cursor movement, equipment changes, the aimed-at
enemy's death and contact with another enemy cannot recompute it.

The consumer path is `CombatSystem.shoot` → `ShotResolution.prepareShot` →
`ProjectileFlight.launch/advance` → `ShotResolution.contact/applyImpact` →
`Enemy.takeDamage` (or the existing `Vitals.hurt` route) → `resolveProtection`.
At a valid actor contact, new player shots use the boolean directly as `head`:
true applies the global 1.65 factor once and selects helmet protection/wear;
false applies no head factor and selects body protection/wear, even at a physical
head contact. Target-ID matching and arrival-time anatomical head contact do not
gate new player credit. `headTargets` remains only for legacy saved-player fallback.
Walls, terrain, doors, muzzle obstruction, misses, owner/side filtering, actual
collision, reach and distance falloff retain their existing behavior; aiming at
a head cannot itself cause damage. Current NPC shots still derive `head` solely
from `hit.geometricHead` and retain their global 1.55 factor and armor routing.
Feedback continues to use the applied credit flag. Contact diagnostics keep
`head` as that damage/armor/feedback credit, separately log actual anatomical
`geometricHead`, and report the captured `headAimCritical` (null for legacy/NPC).
Player launch diagnostics also report the captured boolean, so a critical body
contact is not falsely reported as an anatomical head contact.

There is no added critical-rate roll or weapon/ammunition/holder crit composition,
and no second multiplier layered onto the existing head multiplier. The player
1.65 happens to match the displayed M14 factor, but remains a global policy value,
not a consumer of `M14_CORE_REFERENCE.critDamageFactor`. This bounded correction
follows the historical projectile-wide boolean contract, not a verified current
official-game implementation.

The [scav-low page](https://escapefromduckov.net/ko/wiki/creatures/scav-low)
lists Gun Crit Rate Gain -0.3. This is a gain term in the historical formula,
not a standalone chance or an additive subtraction of 0.3 from weapon rate.
Only hypothetically, an M14-equipped holder with that gain and zero ammunition
crit-rate gain would compose 0.23 × (1 - 0.3) = 0.161 before any main-character
override. Ordinary basic enemies currently use authored P-9 equipment, with
some Sawmill routes using S-12; these weapons and their ammunition crit fields
are unmapped. The example is not a configured Scav rate and does not justify
importing M14 values into their profiles.

Broader parity work would still need established weapon/ammunition/holder data
and a deliberate critical-rate/factor composition, frozen in the launch and save
payloads. It must preserve the distinction between new player firing-time credit,
legacy paid flights and the unchanged NPC contact policy, avoid double multipliers
and avoid rereading shooter stats at arrival/resume. Physical head contacts without
player firing-time aim credit still use the body route. Current routing remains
an authored compatibility choice; neither its physical hit geometry nor the
historical unofficial source establishes current official-game parity.

The later bounded low-cover AI correction (`combat-readiness.md`) can select an
already-confirmed exposed head sample when the physical torso lane is blocked.
This intentionally increases head-contact frequency for head-only exposure;
the existing 1.55 multiplier, helmet routing/protection, scatter and flight/contact
resolution are unchanged. A candidate is not automatic head credit: the actual
arrival-time volume contact still decides it.

A dodging player still terminates the intersecting pellet with no damage or impact
spark. It does not let that projectile pass through to a later victim.

Same-tick contacts aggregate by shot/victim. Damage/protection run per pellet;
geometry stays live until that tick's contact batch ends, so a lethal early pellet
does not make siblings pass through a newly fallen target. Death, reactions,
notifications, summed damage/pellet feedback and HUD text finish in that tick,
without waiting for other pellets that may still be flying. The batch that
actually crosses health to zero owns casualty provenance; earlier nonlethal
friendly/player batches cannot relabel another shot's kill. Later-tick pellets
see the then-current live/dead world.

Contacts within a tick use the current active-list order, rather than sorting
sub-frame contact fractions. Swap-remove retirement can change that order.
Different same-tick pellets/sources consequently consume current armor and earn
lethal credit in that discrete order. Batch-live geometry does not claim exact
sub-tick impact chronology. Feedback/death are dispatched at the tick boundary.

A persisted per-shot kill-cue ledger permits one confirmation sound over all
pellets/victims/arrival ticks. Existing kill-X rendering is retained. Firearm
markers project the actual contact point using the contact-time camera and a
fixed 12-pixel marker radius; they no longer read an unrelated later cursor.
Existing unarmed-strike marker behavior remains. Incoming/friendly-hit bearings use the
frozen launch origin. Diagnostics distinguish `shot-launch` and
`projectile-contact` with the same shot ID. Both log simulation time; contact
also logs flight age and speed, exposing the tick-quantized launch/arrival gap
without a new sampling loop. Contact time/age are tick-end timestamps, whereas
travelled distance stops at the interpolated contact within that tick. Therefore
distance divided by logged age cannot establish exact speed without the final
tick delta. The C-5 witness of 7.97 units at logged age 0.0826 seconds is compatible
with 110 assuming approximately 60 Hz; the missing final delta prevents an exact
speed reconstruction.

Near misses use only actually travelled, wall/actor-clipped segments and local
listeners. Projectile flight dispatches `bulletPassed` only when the same
`includeNpcs` contact policy admits NPCs: player projectiles retain NPC near-miss
clues, while current NPC projectiles cannot send ignored allies hostile
`nearMiss` clues. This gate is local to projectile flight; gunshot emission,
hearing, unrelated `noticeThreat` callers and body spacing are untouched.
A per-projectile/listener ID set records the first proximity/LOS
encounter, including blocked attempts. It prevents repeated LOS/threat reactions
on subsequent segments and survives resume. Short segments are included. Reverse
bearing remains uncertain; no hidden shooter's current location is disclosed.

## Pooling, visuals and work bounds

Paid flight records have their own reusable free-list pool and active list.
They are never overwritten to reuse a tracer. Setup/re-equipment derives capacity
from current effective weapons and the actual NPC roster:

- Player envelope: largest available pellet count ×
  (`ceil(longest available lifetime / fastest available cycle) + 2`)
- Each armed NPC: its pellets × (`ceil(its reach / effective speed / cycle) + 2`)

The current base mixed-player envelope is 288 records, using the M-7 cycle and
S-12 pellet count. Base NPC contributions with the two-shot margin are M-7 33,
C-5 17, P-9 16 and S-12 48. Effective current equipment is included; ammo/reload/
windup only lower these conservative bounds. Capacity never shrinks and grows
safely if needed, rather than evicting/dropping an already-paid shot. This is an
algorithmic envelope, not measured saturation/performance verification.

The selected low preset uses the same `EnemyFire.shotFactors` result for envelope
sizing and shot emission, without a duplicate 0.65 constant. Its base NPC
contributions are P-9 23 (+7), C-5 25 (+8), S-12 64 (+16), and an equipped M-7
50 (+17). Player and other NPC contributions stay unchanged. Each additional
CPU slot owns a plain record, four `THREE.Vector3`s and one near-miss `Set`;
it creates no geometry, material or mesh. The cosmetic visual count remains 48.
No measured byte count or frame-cost claim follows from this source arithmetic.

Remaining distance is authoritative lifetime. At 320 units, base lifetimes are
about 2.91 simulation seconds at 110 and 2.64 at 121. No short cosmetic TTL or
effective-range cutoff truncates gameplay.
For the low holder, corresponding unblocked technical lifetimes are about 4.48
seconds at 71.5 and 4.07 at 78.65. Earlier obstruction can stop a flight, but it
is not assumed when deriving the conservative pool envelope.

The existing 48 visual slots are cosmetic only. Recycling one detaches its
previous projectile's visual pointer while flight continues. Streak front/back
follow actual travelled position/direction. Contact creates a spark that fades
independently; a technical-range end is silent. No geometry/material is created
per flight tick. Shared tracer geometries are disposed once on teardown.

Work is one static environmental trace at launch/restoration, a live-door segment
query per active flight, one grid build per active tick, local candidate checks,
lazy logical transforms and one near-miss encounter/LOS attempt per listener.
There is no per-flight per-tick full-roof/terrain trace, all-NPC collision/near-miss
scan, scene-triangle query or JSON serialization. Existing AI planning, visibility,
all-pairs spacing and other systems remain separate performance costs.

## Persistence and lifecycle

`RaidInventory.capture` is capture-only. Its lifecycle-owned `beforeSnapshot`
hook runs through a reentrancy guard in `Session.snapshot`, covering every existing
`Session.save`/`changed` route, corpse-container saves, explicit suspend/save,
page hide/visibility hide and exported snapshots. It does not create timers,
periodic saves, notifications or recursion. Disposal saves before clearing its
own hook; a newer owner hook cannot be cleared accidentally.

`raid.projectiles` version 1 stores combat clock/next ID, active shot payloads,
per-pellet position/direction/travelled distance/last-advanced time/near-miss IDs,
and per-shot kill-cue state. New shots also save the holder speed factor as
metadata alongside their already-effective speed. Older shots missing this
factor retain their captured effective rules and use metadata factor 1.
Restoration never multiplies saved speed by the current profile factor again;
already-paid old damage/speed payloads are not retroactively changed.
`snapshotShot` now explicitly stores new player `headAimCritical` as a boolean,
and `restoreShot` restores it with the same non-writable/non-configurable property.
This is an additive field within version 1. NPC shots store null and continue to
use physical head contact. A missing or null player field means legacy credit:
the saved `headTargets` ID set plus actual anatomical head contact, with the old
1.65 multiplier and routing. A nonempty old ID set is not promoted into a new
shot-wide true value. Saving a resumed legacy flight writes null explicitly,
so repeated suspend/resume preserves its old behavior until contact/expiry.
Other field types are rejected as malformed through the existing restore warning
path. No current cursor, target health, weapon stat or new random draw reconstructs
the flag, and no launch, ammunition, spread or recoil is replayed for it.
`restoreShot` selects today's policy by saved `sourceRole`, rather than saving
an obsolete policy object. Thus resumed NPC shots also ignore same-side contact
and allied near-miss dispatch. Saved velocity/speed, damage, travel and ammunition
are unchanged; old saved near-miss IDs remain harmless under the dispatch gate.
Remaining reach is derived from saved reach minus
travelled distance. Shot-local contact batches are synchronous and already
flushed at snapshot boundaries. Doors also store bounded `progress`, with the
legacy open/closed fallback for old snapshots.

Restoration occurs after player/NPC equipment, weapon clocks, actor state and door
progress, then `updateDoors(0)`. It rebuilds static caches and cosmetic positions
without ammo consumption, gunshot sound, recoil or launch spread replay. Missing
projectile state in old saves means an empty queue. Malformed headers/records are
warned and ignored; null flight entries and duplicate shot/pellet records cannot
break ordinary resume, and the next shot ID is clamped positive.

Ordinary suspend preserves the captured state before combat disposal releases
records. Extraction returns before combat and clears outstanding flights; settled
raids cannot receive a late hit. Player death clears flight under the existing
corpse/raid settlement policy. Dead NPC source ownership remains valid until its
paid records finish. Mode disposal releases the queue and scene visuals once.

## Verification record and remaining limits

The later firing-time player head-credit correction was checked with
`node --check` on `combat-system.js` and `shot-resolution.js`, plus
`git diff --check` and read-only review of the launch/contact/armor/save consumers.
No screen, UI or browser interaction, gameplay execution, test, test harness,
simulation, build, deployment or commit was performed for this correction.
Manual QA is pending under the screen prohibition: hip fire and ADS firing-time
head aim followed by body/other-enemy contact; a false aim flag followed by physical
head contact; cursor movement/aimed-target death during flight; every pellet
sharing the captured flag; blocked/missed shots; unchanged NPC head/body routing;
and save/resume of new true/false and legacy missing/null-flag flights, including
a second save of a resumed legacy flight. Syntax/static checks establish neither
those live outcomes nor screen feedback quality.

The 2026-10-10 critical metadata/provenance correction was checked with
`node --check dist/js/rules/combat/weapon-handling.js` and `git diff --check`.
Repository source search finds the new crit fields only at their declarations;
the selected runtime-field consumers remain unchanged. No build, publication,
gameplay, test harness or simulation was performed for this correction.

The later same-side policy slice was checked with `node --check` on
`shot-resolution.js`, `projectile-flight.js` and `enemy-fire.js`, plus
`git diff --check`. Static review must not be read as confirmation that the
previous Lab04 actor-6 ally stall is resolved in actual play. Manual acceptance
still needs a crowded firing lane (NPC shoots through its ally, hits player,
does not injure/alert the ally through near-miss), player hits/near-misses,
wall/door/muzzle blocks, and save/resume of an outstanding NPC projectile.

Source-stage checks: `node --check` on all 13 touched gameplay modules and
`git diff --check`. Independent read-only review covers collision/arrival,
pooling, save lifecycle and mixed same-tick casualty attribution. No tests,
test harnesses, simulations, scripted gameplay/input, state injection, gameplay
execution or performance measurement were run for this source implementation.
Build, publication and any permitted manual verification belong to the parent
release workflow. Actual moving targets/doors, dodge, eight-pellet aggregation,
armor/contact timing, late-owner death, suspension/resume and measured frame cost
remain gameplay/performance acceptance risks, alongside the approximations above.
