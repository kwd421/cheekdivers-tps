# M-7 mapped core, ADS and angular spread

Source-only implementation, 2026-10-09, following published v172/cb77080.
This batch changes only marksman/M-7 core, ADS and weapon spread. No build,
deployment, gameplay, simulation or behavioral test was performed by this
implementation. Syntax/diff review does not establish live behavior.

## Reference and exact changes

- [M14 item #787](https://escapefromduckov.net/items/br-m14-normal): damage27,
  fire rate11.67, capacity20, reload3, range30.7, description-confirmed semi.
- Hip factors: base.349, max.884, growth.233, recovery.22, scale43 degrees.
- ADS factors: base.291, max1.03, growth.322, recovery.4, scale9.61 degrees.
- ADS entry.6 seconds; sound35.2 and the prior qualified M14 cursor recoil remain.
- Visible wiki header `v1.27.0` is not a verified original-game/export build.
- Formula/units reference is the unofficial partial source pinned to
  [31af938](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/ItemAgent_Gun.cs).
  Current-original equivalence is unverified.

Old M-7 core was damage62/capacity8/cycle.82/reload2.8/range72. Its player
spread was a 40/6-pixel resting disk, max92, shared bloom.42/settle1.3, with
exponential ADS12×aimSpeed. NPC spread was entirely separate role radians.

Selected core fields from `M14_CORE_REFERENCE` and the handling record from
`M14_HANDLING_REFERENCE` feed `WeaponRuntime.rules`.
That effective record applies existing attachment operations and supplies both
shooters. The effective cycle is 1/11.67 = .0856898029134533 seconds. The rules
cache includes kind, stat revision, ammo and parts; dynamic condition is not
cached. P-9/C-5/S-12 retain their own legacy data, not M14 or MPX defaults.

The 2026-10-10 reference-only correction records the same M14 page's
`critRate: 0.23` and `critDamageFactor: 1.65` in `M14_CORE_REFERENCE`.
`WEAPON_RULES.marksman` copies neither field, so they do not reach effective
rules, launched shots, saved shots or damage. They are verified displayed M14
metadata, not an implemented critical-hit system or a verified current-game
export. The existing player 1.65/NPC 1.55 global head policies are independent
authored consumers. See `shared-shot-resolution.md` for the pinned historical
critical pipeline and the remaining runtime/save requirements.

## Shared angular state

For ADS progress a, base/max/growth interpolate each stance factor×its scale.
Recovery is interpolated recovery coefficient×composed growth÷effective
runtime cycle. At full hip, base/max/growth are15.007/38.012/10.019 degrees;
at full ADS,2.79651/9.8983/3.09442 degrees. Unmodified recovery is respectively
25.7227806 and14.44475256 degrees/second.

The state upper-clamps to the composed maximum and moves toward the base.
Below-base catch-up uses the pinned source's×6 multiplier, not an immediate
low clamp. Each successful trigger adds composed growth after its shot and
clamps then to base/max. Failed fire attempts do not grow scatter; a shot that
spent ammunition against a blocked muzzle retains its existing spent-shot
policy and grows once. One M-7 projectile remains one trigger growth step.

Yaw sampling is uniform in[-scatter/2,+scatter/2] degrees, converted once to
radians. It rotates the deterministic intended direction around world up;
there is no additional weapon vertical disk/cone sample. Each runtime owns
one `AngularSpreadState`; AimRig and EnemyFire advance their own weapon state
once per live update using the same helper and effective rules.

ADS entry is linear at1/(.6/aimSpeed), exit at max(entry rate,4), reaching exact
0/1. The 2026-10-11 correction composes, upper-clamps and recovers spread using
the entering ADS value before advancing ADS, matching the pinned source's
spread/ADS ordering. The existing consumer still handles fire after the shared
handling update; source `UpdateStates()` sits between recovery and ADS. This
remaining trigger/ADS scheduler boundary is not claimed to be source-identical.

Mechanical fire remains one event per update. Cooldown overshoot is discarded
by the existing gate, so held-auto throughput is frame-quantized and need not
equal11.67 observed shots/second. Semi still needs a fresh click and has no new
buffer/catch-up scheduler. Original frame/input-buffer behavior is unverified.

## Player consumer and display

`sampleBaseAim` preserves the existing near-body/no-pointer forward fallback
and is shared by the shot and projected envelope. `sampleShotDirection` receives
the prepared shot's rules and obstruction-adjusted muzzle. Recoil is already
in the aiming screen center and is not applied again to the direction.

M-7 uses the canonical yaw width with the existing condition and crouch.8
dimensionless overlays. These remain authored adaptations. Its old additive
12-pixel movement penalty is not imported as degrees. Legacy guns keep that
pixel model unchanged. Held/ADS movement, lookahead and authored zoom modifiers
are not changed in this batch; anchored camera zoom uses the new ADS progress.

The mapped reticle draws a center dot and projected yaw endpoint ticks. The
same width supplies a conservative radius for hit markers. It projects using
the current camera and the player's clipped-muzzle policy, including the shared
close-target fallback. It consumes no RNG and does not feed camera tracking.
Scratch vectors/endpoints are reused. For correctness it still performs one
fresh visible-target actor scan and one chest-to-muzzle trace per mapped draw;
a successful-hit marker can invoke another envelope query. Null draw results
are not recomputed. No broad pre-kick/post-kick transform cache or performance
improvement is claimed.

## NPC overlays and timing boundaries

The 2026-10-11 correction makes mapped NPC directions sample only the uniform
canonical weapon yaw. The unsupported extra role yaw/vertical overlay and NPC
condition coefficient are removed. Unmapped proxy guns retain their authored
role yaw/vertical error and attachment adsSpread, without NPC condition penalty.
Canonical ADS scale still receives the owned attachment modifier once. Complete
holder scatter composition is unresolved: low Scav.65 is not assigned to
generic marksmen or multiplied into legacy proxy radians. See
`source-npc-weapon-handling.md` for the source and remaining holder fields.

Authored NPC ADS intent follows visible ranged attack intent during stationary
preparation/firing, excluding dry/melee/reload, tactical interval/cooldown,
reaction/flinch, crowd yield and combat advance. Existing lane/ally gates remain
authoritative for actual firing. This ADS-intent mapping is not a recovered
original behavior-tree rule and does not wait for full ADS before permitting a
shot. Tactical windups/windows, Scav.35 semi edges, recovery/advance clocks and
profile fireDamage are unchanged; none is used as weapon spread recovery rate.
NPC cursor recoil is not newly implemented. NPC runtimes now explicitly use
`actorMode: "npc"`, so firing does not consume condition; existing zero-condition
rejection remains. Player wear and low-condition accuracy paths are unchanged.

## Owned ammunition and save compatibility

Capacity20 is a storage ceiling, not a grant. Both `createItem` and
`createWeaponInstance` use a separate M-7 `initialRounds:8`: this is the existing
authored supply policy, with no original starting-ammunition provenance.
New M-7 items therefore start8/20, and the ordinary NPC default remains8 loaded
+16 reserve. Shop/loot/lab supply budgets are not silently expanded.

Existing saved instances are not refilled, clamped down or reconstructed by
this migration. Loaded rounds, reserve stacks, ammo kinds, IDs, condition,
parts and corpse contents remain under existing ownership. All valid old M-7
capacities fit the increased ceiling. Player reserve remains a bag-count
accessor, not a plain number to increment. Loading/reloading consumes owned
reserve; unload/ammo-swap/attachment transactions retain their staged policies.

Saved mechanical cooldown/reload clocks are restored unchanged through all
player and NPC restore paths. An action already in progress can finish once
on its old saved clock; subsequent actions use the new interval/reload. We do
not guess why an old cooldown existed or proportionally rewrite it. No ammo
transfer occurs during clock restoration.

New clock records additionally save version1 angular ADS/scatter state. NPCs
restore valid angular records, including below-base scatter without snapping
upward; old or invalid records reset only handling to a declared resting state.
Player cold resume deliberately resets every restored weapon's angular state
to ADS0 and resting hip scatter, and sets AimRig ADS0. The new camera has no
saved zoom pivot, so replaying saved player ADS would create a centered zoom-in
then release pulse. No old pivot is synthesized. Mechanical clocks and all
owned ammunition remain untouched by this handling-only reset. Existing
campaign save version1/2 compatibility is unchanged; no broad item validation
rewrite or guessed ammunition migration is added.

Player reset events remain authoritative: input inactive/outside, blur/hidden,
pause/UI, roll/death, holster and instance/parts changes clear scatter/recoil.
Player cold resume starts neutral even if the pointer is already inside;
ordinary live ADS release still uses the existing captured zoom lifecycle.
New saves do not guarantee uninterrupted player scatter across those reset
events, and those events never refill ammunition. NPC angular restoration is
unchanged by the player camera policy.

## Attachments, range and deferred fields

Owned `autoKitMarksman` remains auto trigger, capacity+2, damage×.85, ADS
scale×.85. On this base it yields capacity22, damage22.95 and ADS scale8.1685.
The confirmed [original M14 module](https://escapefromduckov.net/items/special-br-m14-1)
instead uses+4/−4/−2.5 and would yield24/23/7.11. Its additive operations are not
silently substituted. Other attachment formulas are unchanged.

Range30.7 feeds existing common damage falloff, NPC engagement/confirmed-combat
recognition and display. It is a wiki numeric value used in REEDLINE world
units; original meters/scale are not verified. Existing authored falloff is
full through range, linearly falls to.5 at twice range, and retains technical
reach≥320. Current-original over-range thresholds/curve remain unknown.

Projectile travel/speed, ammo and holder damage/crit composition, player/NPC
head policies, armor/penetration/wear, movement.82/.4, lookahead1.31, control,
flashlight and fire-mode numeric enum are untouched/deferred. A known reference
field can be deferred without pretending its consumer is implemented. This
batch establishes qualified source-backed core/ADS/spread, not complete M14
or current-original parity.

## Remaining live checks

Old empty/partially loaded/modified/AP saves and in-flight reloads; new8/20
factory allocation; finite reserve and full-inventory ammo swaps; hip↔ADS
release and×6 catch-up; semi/auto cadence; close/blocked muzzle and near-body
fallback; projection under zoom/DPR/camera kick; same-kind switching; cold
resume; NPC tactical interruptions/advance, mapped yaw-only and proxy role error,
NPC condition preservation/broken rejection and friendly hits.
These checks were not executed by the implementation worker.
