# Ordinary Scav trigger-window contract

This change separates AI trigger intent from the shared equipped weapon cycle.
It applies only to ordinary ranged Scavs. Named specials, guards, marksmen and
explicit melee actors retain their existing timing branches.

## Current basic-low timing data

The current basic `scav` uses the user-selected `scav-low` preset. See
[scav-low-baseline.md](scav-low-baseline.md) for its authoritative values,
bounded scope and unresolved source-field mappings.

- Shoot delay: 0.35 seconds
- Trigger-active duration: one sample from 0.2–0.5 seconds per window
- Inter-window interval: one sample from 1–1.5 seconds per completed or
  interrupted active window

Current source: [scav-low wiki](https://escapefromduckov.net/ko/wiki/creatures/scav-low),
wired through the basic profile in `dist/js/content/ai/archetypes.js`.
The earlier [generic Scav reference](https://escapefromduckov.net/wiki/creatures/scav)
used a 1.1–1.8-second interval; that value is historical and superseded for the
current basic preset.
The pinned unofficial source archive's [Shoot action](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/NodeCanvas.Tasks.Actions/Shoot.cs)
holds a trigger for a uniformly sampled supplied duration. Execution emits an
immediate semi edge and initializes its semi timer to 0.35 seconds, so the first
update emits another edge. Later edges use the 0.35-second reset-to-zero timer.
Its full behavior-tree graph and field bindings are unavailable; preparation,
rest and the transition ordering below remain explicit REEDLINE adaptations.
See [source-shoot-primitive.md](source-shoot-primitive.md) for the bounded
primitive port and its verification limits.

## Runtime semantics

An eligible Scav prepares for exactly 0.35 seconds before its first window.
There is no separate one-second startup AI cooldown, fixed one-shot quota, or
extra 0.22-second NPC windup between bullets in this branch. The base delay is
not divided by the legacy attachment aimSpeed overlay.

While an automatic window is active, the AI requests fire each frame. Existing
WeaponRuntime.fire owns the equipped cycle, ammo, condition, reload readiness,
attachment-modified trigger and shot callback. The action opens regardless of
the remaining mechanical cooldown. Semi-auto receives an edge at opening,
again on the first update, then whenever the elapsed semi timer reaches 0.35
seconds. Each later edge resets that timer to zero. The same mechanical cycle
may reject any edge; no rejected edge is queued for later. Automatic weapons
consume the hold signal, while semi weapons consume the edge signal. Both
signals are produced independently of that weapon's trigger mode.

Each active update advances its timers and sends the edge/hold request before
checking action completion, including the terminal frame. Duration is a trigger
window, not a guaranteed bullet count or a two-shot promise. No catch-up shot
loop is added after a long frame.

The interval is measured from window end to next-window eligibility. The next
0.35-second aiming preparation overlaps the interval's final 0.35 seconds, so a
continuously clear fight does not secretly add another delay. Blocked sight,
reload or interruption can postpone the next window. Timings are quantized by
ordinary frame updates.

All current combat state, attack intent, physical exposure, equipped reach,
facing decision, current/stored target lane and muzzle gates remain. Ally gates
now follow the shared NPC contact policy: current same-side NPCs neither block
projectiles nor delay firing (`shared-shot-resolution.md`).
Aiming follows the latest confirmed visual record. Preparation and firing are
stationary. Completed nonempty firing windows can now queue a short
forward-diagonal advance during the interval, using the separate event-based
combat sub-action in [scav-combat-advance.md](scav-combat-advance.md). Readiness
or reload alone does not request closer approach. The trigger-window migration
itself left actual-hit combat certainty and quiet recognition/reaction/night
logic unchanged; the later basic-low corrections are described in
[scav-low-baseline.md](scav-low-baseline.md).

The bounded partially exposed-target correction in `combat-readiness.md` retains
torso preference. When that physical lane is blocked, Scavs may aim at the latest
confirmed successful head sample while still passing current/stored physical
and policy-aware ally gates. A clear torso with an ally keeps torso aim; current
same-side exclusion bypasses the old wait/yield. This adds no
vision rays or live hidden head tracking and does not alter window clocks.

Brief flinch/startle suppresses shots and pauses preparation when the same
visible fight continues. An active window's duration still expires during that
interruption, so repeated hits cannot extend it indefinitely. Lost sight,
crowd yield, blocked lanes or reload closes an active window into one interval
and resets preparation. Repeated rejection does not repeatedly sample or
restart that interval. Before opening a window, rejection only resets aiming.
Dry/broken weapons keep existing melee fallback. User pause releases the trigger
intent and freezes simulation; resume requires a fresh gated frame request.
Reload suppression and flinch behavior above are retained REEDLINE orchestration,
not behavior established by the isolated source Shoot task.

## Equipment and sound

This timing change left player trigger input and weapon cycles unchanged.
The later marksman-only core migration is documented in `m14-core-spread-contract.md`.
NPC windows use the
same WeaponRuntime; unmapped guns retain authored weapon cycles. Slow shotguns
remain slow, and automatic conversion still
changes trigger mode without removing the mechanical cycle. Capacity, reload,
range, scatter, damage and other existing weapon effects remain authoritative.
Only Scav aiming stops using the old NPC aimSpeed division.

The v166 common SoundRange emission, audio ownership and mechanical sound paths
are untouched. Player/NPC shot and hit-pipeline unification is a separate change.

## Save migration

New version-2 saves preserve relative elapsed aiming/window/semi clocks,
remaining interval time, sampled durations and window shot count. Version-1
remaining window/semi clocks migrate to equivalent elapsed clocks without
reopening the action or replaying an already consumed opening edge. Held/edge
signals are transient and restore released. No raw combat.elapsed deadline is used.
Restored Scavs wake their normal physical observation before firing; saved
visibility never grants an attack. Health, gear, ammo, condition, reload clocks
and combat evidence are not refilled or reset.
Exposure-derived head eligibility is transient and cleared on restore. The
existing saved firing target is not permission for a new head fallback; Scavs
select from their next confirmed ordinary observation.

Old ranged Scav saves without window state discard incompatible legacy AI
aimTime/burst/cooldown values and begin clean preparation. Mechanical weapon
clocks restore normally. Existing dry-weapon melee timing retains its legacy
clocks. Invalid new timing records safely reset preparation rather than
inventing a sampled burst.

## Verification limits

At source review time, only syntax and diff checks had been completed. No tests,
simulations or automated gameplay were used. A later build or publication does
not by itself verify behavior: return fire, interruptions, weapon cadence and
save/resume need manual observation before being described as verified gameplay.
