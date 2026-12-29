# Source-bounded NPC weapon handling

Source edit, 2026-10-11. This note records a limited alignment to the unofficial
partial source pinned at
[duckovsrc 31af938](https://github.com/obscurefreeman/duckovsrc/tree/31af938308b9a9ee117fc82e47f17a942f5a95df).
It does not establish parity with a verified current original-game build.

## Verified changes

- `AngularSpreadState.update` first composes with the entering ADS value,
  upper-clamps to that stance's maximum and recovers toward its base. Below-base
  recovery retains the source's 6× catch-up. ADS advances afterward. This is the
  `ItemAgent_Gun.UpdateGun` clamp/recovery/ADS order at lines 641–652; recovery
  continues to use composed growth × interpolated recovery ÷ effective cycle.
- `WeaponRuntime` has an explicit validated `actorMode`, defaulting to `player`.
  `EnemyFire` constructs NPC owners with `actorMode: "npc"`. NPC fire spends
  rounds but does not reduce condition. The source's durability branch requires
  the main character in a raid (lines 899–902). Player wear values and existing
  player condition/accuracy consumers remain the current REEDLINE policy.
- Zero-condition rejection remains before ammunition consumption, matching the
  source's broken-weapon guard at lines 821–825. A restored NPC weapon already at
  zero is still unusable; this patch neither repairs nor replaces it.
- Mapped NPC M-7 directions use one uniform yaw sample in
  `[-weaponScatterDegrees/2,+weaponScatterDegrees/2]`, converted once to radians.
  No additional role yaw error or random vertical component is added. The
  source's NPC `ShootOneBullet` branch rotates yaw alone (lines 938–949).
- NPC low-condition accuracy penalties are removed in both mapped and proxy
  paths. That source penalty is guarded by `Holder.IsMainCharacter`; NPC condition
  does not introduce extra angle error. P-9/C-5/S-12 retain their authored proxy
  yaw/vertical model and existing attachment ADS factor otherwise.

All line references above point to
[ItemAgent_Gun.cs at the pinned commit](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/ItemAgent_Gun.cs).
The existing owned M-7 attachment ADS scale applies once through the composed
weapon record, without the removed additional role contribution.

## Explicit incomplete composition

Only M-7 → M14 item #787 has a canonical angular data record. The other three
weapon identities remain proxies; their legacy radians are not M14 scatter
degrees and cannot inherit a source holder coefficient merely by scaling them.

Source `CurrentScatter` is `scatterBeforeControl × CharacterScatterMultiplier`
and the latter is `max(0.1, Holder.GunScatterMultiplier)`. The mapped REEDLINE NPC
path currently has the weapon component only. Removing unsupported role noise
does not establish the complete source `CurrentScatter` value.

The selected ordinary
[scav-low page](https://escapefromduckov.net/ko/wiki/creatures/scav-low) gives
holder scatter 0.65. Separately,
[AICharacterController.cs](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/AICharacterController.cs)
installs a `PercentageMultiply` modifier (lines 187–190) and assigns baseline
raw value 1, with running-target and offscreen overrides (lines 305–320).
[Stat.cs](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/ItemStatsSystem/ItemStatsSystem/Stat.cs)
applies `value × max(0, 1 + modifier.Value)` (lines 133–134). A raw modifier of
1 therefore contributes ×2. The correct total requires verified base holder
stats, applicable AI preset/modifier composition and an actual equipped weapon
mapping. Those fields are not established for REEDLINE marksmen, guards, named
actors or specials. Low 0.65 is not reassigned to them, and neither 0.65 nor ×2
is universally multiplied into proxy radians. No unused speculative
low-with-M14 consumer is introduced.

The linked [M14 record](https://escapefromduckov.net/items/br-m14-normal) has
reference-only crit rate 0.23 and factor 1.65 in `M14_CORE_REFERENCE`. Runtime
crit remains unimplemented: original bullet and holder crit composition are
unverified. Existing physical-head damage policy is not combined with random
crit, and ammo damage/crit/bleed composition is not guessed from caliber names.

## Scheduler and save boundary

The source calls `UpdateStates()` between scatter recovery and ADS advancement.
Our consumers still call the complete shared handling update before their fire
callback. Thus same-frame firing can use the newly advanced ADS value for growth
while the source gun-state step uses the entering value. This batch corrects
recovery/ADS ordering without claiming the complete trigger/ADS scheduler or
original trigger-buffer behavior has been ported.

The runtime actor mode belongs to the live owner. It is not added to item data,
saved mechanical clocks or angular version-1 records. Restored condition remains
unchanged; existing player neutral angular resume and NPC validated angular
restore remain in place, including their existing maximum clamp. Recovery-first
ADS updates can transiently leave scatter above the newly interpolated maximum;
the next handling update uses its normal upper clamp, and cold NPC restore keeps
the pre-existing restore clamp policy rather than replaying that intermediate
frame exactly.

Initial loaded supply, owned reserve, per-shell reload, reload cancellation,
ammo kind, weapon IDs, parts, cooldown clocks and already-paid flights are not
rewritten. NPC condition preservation cannot add ammo or replenish finite
reserve. No projectile/critical save migration is introduced.

## Verification boundary

Only source inspection, syntax checks and diff review were performed. Tests,
harnesses, simulations, instrumentation, screen/browser/input operations, builds,
commits and deployments were not run for this slice. Live ADS transitions,
saved NPC condition, yaw distribution, proxy accuracy, broken rejection and
finite reserve/reload behavior remain unverified by gameplay.
