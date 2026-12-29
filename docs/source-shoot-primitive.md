# Pinned Shoot action primitive

## Evidence and boundary

The public, unofficial source archive is pinned to commit
`31af938308b9a9ee117fc82e47f17a942f5a95df`:
[NodeCanvas.Tasks.Actions/Shoot.cs](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/NodeCanvas.Tasks.Actions/Shoot.cs).
This is evidence for that archived primitive, not an official guarantee about
the current shipped game or its missing behavior-tree assets.

The isolated task's observable order is:

1. On execution, initialize the semi timer to 0.35 seconds, hold the trigger and
   emit an immediate semi edge. Stop movement when shooting while moving is
   disabled, then sample duration uniformly from the supplied range. A
   nonpositive sampled duration ends the source action immediately; the selected
   REEDLINE profile's duration range is strictly positive.
2. On update, add the current delta to the semi timer, stop movement again when
   shooting while moving is disabled, then if the timer reaches 0.35,
   emit one edge and reset the timer to zero. Hold the trigger and finish when
   action elapsed time reaches the sampled duration. Thus the first update
   produces another edge, and the terminal update requests fire before ending.
3. Stop or pause releases the held trigger.

No mechanical-readiness gate, preparation delay, rest interval, action-count
movement schedule or reaction/forget orchestrator exists inside this task.
Its externally supplied range and movement setting do not establish the
unavailable graph's actual bindings or transitions.

## REEDLINE integration

`AiFireWindow` ports the action's separate held/edge signals, timer
initialization, reset-to-zero rule, duration sampling and terminal-update order.
The action opens independently of `WeaponRuntime.cooldown`. Semi edges can be
rejected by the equipped weapon's cycle. Automatic weapons consume held intent;
semi weapons consume edges. Neither rejection nor a large delta queues catch-up
shots. There is no fixed bullet quota or guaranteed second bullet.

The source execution and update hooks map to REEDLINE's opening frame and
subsequent active frame updates. `EnemyFire` advances relative clocks, retains
all physical/safety checks, consumes this frame's intent, then completes expired
windows after processing the records. An unsafe final frame can close a window
without firing; the source ordering does not bypass an obstruction, lost contact,
range/facing decision, reload gate, movement action or other existing gate.

The user-approved stationary action is retained. Opening and each gated active
update stop the existing navigator; preparation/fire commitment also suppresses
voluntary movement. This does not infer a source setting for moving fire.
Collision separation remains independent of that voluntary movement lock.

The basic `scav-low` preparation delay 0.35 seconds, trigger-duration range
0.2–0.5 seconds and rest range 1–1.5 seconds remain the selected profile inputs.
Preparation overlapping the rest interval's final 0.35 seconds, reload closing
an action, flinch suppression with active duration continuing, and nonempty
action counting are explicitly retained REEDLINE adaptations for the absent
graph. The 1–3 actions followed by the requested 2.5m combat advance are unchanged.
Guard/marksman legacy burst orchestration, named/special branches and melee
timing are outside this Shoot-window primitive.

The raid pause menu explicitly releases window trigger intent; it is the only
production writer setting the raid's `mode.paused = true`. Other `state.paused`
writes pause container discovery, not the raid. The existing traversal pause
freezes simulation clocks. Resume emits no stored shot: it needs the next gated
request. Death/hiding warnings and disposal also release intent. This port does
not change or clear an already launched paid projectile, ammo or reload/cycle
clocks.

## Save compatibility

Version 2 stores relative window and semi elapsed times, preparation elapsed,
remaining rest time, sampled durations and shot count. Trigger signals are
transient and restore released. Saving after execution preserves the semi timer
at 0.35, so the normal first update produces its sourced edge. No global clock
deadline, queued shot or refunded action is serialized.

Version 1 converts valid remaining clocks with `windowDuration - windowRemaining`
and `0.35 - semiRemaining`, preserving current action progress and the old
next-edge delay without creating a new opening. Missing, malformed or out-of-range
records retain the existing safe preparation reset. Equipment, paid flights,
health and mechanical clocks are owned by their existing save paths. Fresh
physical observation still gates every restored attack.

## Verification

Only source inspection, syntax checks and diff checks are permitted for this
change. No build, tests, harness, simulation, instrumentation, browser/screen
inspection, scripted input, commit or deployment was used. Actual cadence,
interruptions, terminal-frame behavior and save/resume remain unobserved in
gameplay. Mapped NPC handling and player-only durability/condition rules are
documented separately in `source-npc-weapon-handling.md`.
