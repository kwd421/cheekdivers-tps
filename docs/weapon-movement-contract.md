# Held player weapon movement

Source-only change following v186. Runtime play verification, build, commit and
publication are not part of this change. The live v186 build is unchanged.

## Qualified reference and original semantics

The selected [M14 item #787](https://escapefromduckov.net/items/br-m14-normal)
displays Movement Speed Coefficient **0.82** and ADS Movement Coefficient **0.4**.
These values are referenced only for marksman / M-7. Unidentified pasted weapon
statistics are not attributed to this weapon. The wiki's v1.27.0 badge does not
establish the original game build or its correspondence with the code snapshot.

Formula evidence is the unofficial partial-unpacking repository at fixed commit
`31af938308b9a9ee117fc82e47f17a942f5a95df`:

- [CharacterMainControl.cs 423–508](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/CharacterMainControl.cs#L423-L508)
  multiplies both character walk and run speed by the positive held gun movement
  stat. [GetGun 1411–1414](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/CharacterMainControl.cs#L1411-L1414)
  reads the current held gun, not every weapon in the equipment slots.
- [ItemAgent_Gun.cs 324–326](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/ItemAgent_Gun.cs#L324-L326)
  exposes the movement stat and caps the ADS walking stat at one.
- [Movement.cs 27–31](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/Movement.cs#L27-L31)
  multiplies the already composed character walk speed by the ADS walking stat
  when `IsInAdsInput` is true. Thus held M14 walk uses 0.82; its ADS walk uses
  **0.82 × 0.4 = 0.328** of the otherwise applicable walk speed.
- [CharacterMainControl.cs 332–350](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/CharacterMainControl.cs#L332-L350)
  rejects ADS input during a running action or while Running. Movement uses this
  boolean immediately; it does not interpolate its coefficient by the gun's
  separate [ADS progress 794–807](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/ItemAgent_Gun.cs#L794-L807).
- [Movement.cs 177–199](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/Movement.cs#L177-L199)
  separately accelerates velocity toward the chosen target. Immediate target
  selection does not mean immediate physical velocity in the original.
- [ItemAgentHolder.cs 41–51, 71–139](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/ItemAgentHolder.cs#L41-L51)
  requires the current held agent for the gun reference, clears that agent on
  empty-hand selection, and assigns the new gun reference before its draw delay.

The numeric reference and snapshot formula are verified independently. Matching
them does not establish full current-game movement parity or matching builds.

## REEDLINE data and consumption

`M14_CORE_REFERENCE` in `weapon-handling.js` owns the two sourced numbers.
`WEAPON_RULES.marksman` refers to them. Other base weapon entries have no new
movement tuning; missing fields keep movement **1** and ADS **0.58**.

`CombatSystem.movementRules` returns the existing `WEAPON_RULES` base entry for
`active.instance.kind`, or null when no weapon is held. It only reads the table:
no effective-rule recomputation, `partsSignature`, new object, inventory scan,
cache mutation or runtime state is added to the per-frame movement path.
`TraversalMode` passes that reference to `PlayerController.update` after the
existing `AimRig.update`. Bunker calls omit the optional argument and keep the
existing defaults. Movement has no new attachment modifiers: none are verified
for this batch, and the currently sourced coefficients are base weapon fields.

Only the active hand-held gun contributes. An M-7 in a bag or in the other
equipment slot does not slow movement. Holster sets `active` to null; the next
normal aim update disables aiming and the next movement update uses multiplier
one. Drawing an active M-7 already uses its base movement coefficient; drawing
is not a new movement-delay condition.

Normal player speed remains the existing stance selection (crouched 1.65,
sprinting 5.5, otherwise 3.25), multiplied by held movement, then the existing
healing 0.45, valid `player.aiming` ADS coefficient, weight factor and applicable
terrain-zone factors. M-7 replaces the ADS 0.58 with 0.4; it does not multiply
both. Weight thresholds/floors, overlapping terrain zones, stance values,
stamina use/recovery and movement/collision resolution are unchanged. These are
REEDLINE policies, not verified original values.

## Input, exceptions and scope

- Player gait and combat's walking pose share the read-only `player.moving`
  predicate: actual `lastMovement` speed above **0.01 world units/second**
  (a 1 cm/s noise floor under the existing world-unit label). This replaces the
  player's frame-distance cutoff and combat's separate 0.1 speed cutoff so slow
  combined stance/ADS/healing/weight/terrain travel can animate consistently
  across frame rates. Phase still advances by actual travelled distance using
  the existing stride formula, and zero actual movement does not advance phase.
  This is a REEDLINE gait threshold, not a sourced original weapon stat. The
  existing `max(dt, 0.001)` speed denominator remains unchanged.
- Pointer-outside rotation still uses its existing `moved > 0.001` frame-distance
  condition. At sufficiently slow travel/high frame rates it can retain prior
  facing. That aiming-direction-affecting threshold is outside this visual gait
  correction; movement speed, collision resolution and phase distance are not
  retuned to compensate for it.
- Preserve aim update before player movement and the existing `!aiming` sprint
  gate. RMB aiming continues to prevent Shift/toggle sprint. ADS movement switches
  on that boolean; M-7 spread retains its separate 0.6-second ADS progress.
- Keyboard 1/2/0 selection is still processed by `CombatSystem.update` after
  player movement. That frame uses the prior held weapon; the next frame uses
  the new weapon or empty hands. Selection through HUD or inventory before the
  movement call uses the current active reference. No input order is changed.
- Ongoing roll and a newly accepted Space roll return through `DodgeRoll` before
  normal speed composition. Roll distance, weight burden, timing, stamina and
  invulnerability remain separate and do not receive these gun multipliers.
- Inventory/death movement guards, healing order and existing ADS eligibility
  remain unchanged. REEDLINE does not reproduce the original movement
  acceleration. Its current AimRig also does not block ADS specifically for
  reload, healing or draw; the original running-action/Running gates are not
  newly implemented by this coefficient-only change.
- **NPC movement is outside this change.** NPC role patrol/chase speeds,
  preparation/attack locks, advance caps and direct crowd-yield displacement are
  untouched. The NPC has no existing common ADS 0.58 movement multiplier. Shared
  weapon data does not mean NPC movement consumes these fields.
- No new save field, stats revision, ammunition change or migration is added.
  Existing restore selects the held weapon (or holsters it), and the next normal
  movement call derives its base coefficients. Existing mechanical and angular
  runtime restoration remain unchanged.

## Verification still required

Only JavaScript syntax and source diff inspection are allowed in this batch.
No runtime speed result is claimed. After separately authorized build/play QA,
check measured ordinary M-7 hip/ADS/sprint/crouch movement and immediate RMB
press/release; M-7/P-9 switches and 0 holster including simultaneous movement;
bag/other-slot ownership; draw and attachment changes; roll start/active/finish;
healing, weight and terrain composition; pause/input loss and save/resume.
Include slow combined crouch/ADS/healing/heavy-load/terrain walking versus fully
blocked travel at different frame rates, with roll pose priority unchanged.
Confirm other guns and NPC movement retain their prior behavior. Observe
collision-resolved travel separately from unconstrained target speed.
