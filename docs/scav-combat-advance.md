# Ordinary enemy shoot/advance rhythm

## Observation and scope

The user observed enemies firing briefly, then advancing a little, apparently
within roughly one to three firing actions. They clarified that the movement
has a forward component toward the player, not a purely left/right strafe.
This is a gameplay observation. The original behavior-tree transitions, random
distribution, exact distances and a hard three-action rule are unverified.

REEDLINE applies this adaptation to ordinary unnamed/nonspecial ranged enemies.
Scavs retain AiFireWindow; guards and marksmen retain their existing weapon/burst
timing. Named/special actors and melee/dry weapons retain their existing movement
branches. No cover, concealment or retreat planner is introduced. The current
basic `scav-low` preset uses preparation 0.35s, trigger duration 0.2–0.5s and
inter-window interval 1–1.5s; actual bullets still use WeaponRuntime. See
[scav-low-baseline.md](scav-low-baseline.md) for the authoritative current
basic-preset scope. The earlier generic-Scav 1.1–1.8s interval is superseded.

## Explicit events and authored values

A completed trigger window with at least one successful weapon shot emits one
firing-action event. Other ordinary ranged enemies emit that event when their
existing burst completes. An interrupted, nonempty Scav window counts once too.
Bullets, pellets, rejected requests and zero-shot windows do not add actions. The window
finish transition is idempotent, so repeated gate rejection cannot recount it.

The combat sub-action is stationary → pending → moving → stationary. After an
initial sampled budget of 1–3 actions, the end event queues one short advance.
Each meaningful actual advance resets the action count and samples the next
budget. Planning acceptance, path failure and blocked attempts never reset it.
This 1–3 firing-action count is a REEDLINE adaptation, not the source's 1–3-second
combat move time. That duration, the original behavior-tree transitions and
trace-target probabilities remain unmapped; see the pending source fields in
[scav-low-baseline.md](scav-low-baseline.md).

The user increased the requested post-attack move from approximately 2m to 2.5m.
The primary requested distance is now a fixed 2.5 world units.
This is horizontal start-to-end displacement, not accumulated path length or
forward distance toward the player. These units follow REEDLINE's existing
meter convention; physical-scale parity with another game is unverified.
Navigation snapping retains the existing 0.05-unit allowance: accepted endpoint
displacement is capped at 2.55 (the requested distance plus 0.05). A blocked
primary/opposite step retains the existing 55% shorter fallback, now requesting
1.375 units. Collision, steering, arrival tolerance, lost contact or the movement
limit can shorten actual movement; it is not a guarantee that every move walks
exactly 2.5m.

Other authored values remain a modest signed 0.12–0.42rad forward-diagonal
variation, 2.1m/s walk speed and 0.35m minimum net progress along the accepted
step for a budget reset. There is no player-proximity stopping
distance, remaining-distance decrease rule or player-crossing cancellation.
When the player occupies the forward line, the angle widens toward a tangent;
at touching distance a side step is allowed instead of cancelling for proximity.
The fixed candidate order is the primary 2.5m diagonal, its opposite 2.5m
diagonal, then the 55% shorter fallback. Invalid endpoints are skipped; a blocked
straight segment no longer rejects an otherwise valid endpoint. Each candidate
can request the existing production A* route around terrain and solid objects.
This does not score firing positions. Endpoints retain the existing snapping,
short-distance, forward-intent and known-player chord-clearance checks. The
player's body spacing is 0.88m when root heights are within 1.2m; missing legacy
root height uses conservative clearance. Choices and endpoints are fixed once
per pending step. Failed or rejected routes try the next candidate without
resampling or following the moving player.

An accepted navigation request is not a completed path. While its status is
`searching`, voluntary movement and firing stay blocked. The first accepted goal
provides one cumulative request-wait budget from RouteFollower's existing
`min(8, 3 + goalDistance / 12)` seconds, approximately 3.21s for an unsnapped
2.5m goal. Later candidates and same-goal recovery requests share the remaining
budget. The shared path-work scheduling, 24,000-node cap, individual request
timeout and stuck recovery remain unchanged; no new navigation system or cache
is introduced.

Every `ready` request is checked before RouteFollower can consume it and move,
including same-goal recovery requests. Its nonempty finite path and navigation
goal must end at the fixed accepted endpoint; no partial path counts as success.
If body separation shifted the actor while queued, its current connection to the
first waypoint is rechecked. Every actual path segment must retain the known
player's clearance under the same current-root-height assumption; an existing
overlap may be left without moving farther into it. Dynamic bodies still use
existing local steering/separation, and world collision governs each real move.
Failure takes priority over RouteFollower's empty-route `arrived` flag. Arrival
also requires a validated complete route and actual endpoint distance below the
existing 0.14m NPC tolerance.

For this short combat action, accepted remaining route length plus accumulated
actual travel must fit within 2.5 × 1.6 = 4m, with a 0.001m numeric
allowance. A longer detour is rejected incrementally and tries the next fixed
candidate. Actual accumulated motion stops at a 4m threshold; its final existing
collision-resolved movement frame can cross that threshold. Separate physical
body pushes are not voluntary path travel. The first valid ready path sets one
travel deadline of
`max(1.6, pathLength / 2.1 + 0.35)` seconds, capped at approximately 2.255s by the
4m route limit. The 0.35s allowance covers modest steering/arrival overhead.
These are explicit REEDLINE gameplay bounds, not Unity navigation values.
Queue waiting is excluded from travel time; candidate changes and stuck recovery
do not reset travel time, travel distance or the deadline. Flinch/reaction pauses
the action's wait/travel clocks; the navigator retains its ordinary individual
request timeout. A player crossing or an endpoint farther from the player does
not alone abort an active step. Lost contact keeps the existing pursuit handoff.

## Safety and blocked fallback

Ordinary enemies' committed preparation/firing actions suppress voluntary
navigation and crowd yielding. EnemyFire owns this state through its existing
phase/aimTime/burst fields; AI only queries it, with no additional attack timer.
Collision separation can still displace a stopped body. Ordinary melee active
windup is 0.5s at the user's request; this is the pre-hit preparation/cue duration,
including ordinary dry/broken-weapon fallback, rather than a separate authored
strike animation. Its existing 1.15s recovery is unchanged. Named/special melee
retains 0.55s windup.

The retained ally-lane fallback can request a short tangent crowd yield if the
active NPC policy admits NPC contacts. Current same-side exclusion bypasses its
initiation; archived crowd-yield observations describe the earlier policy.
All current NPCs share the existing ally-group assumption, not a general
original-game faction system. See `shared-shot-resolution.md`.

The retained crowd-yield machinery allows movement even inside 1.8m of the
visible player. Only a nonfinite or nearly
zero direction length rejects this step for distance alone. The previous
near-range rejection could keep an enemy waiting indefinitely: no shot meant
no completed firing action to request CombatAdvance, and crowd yield was also
disabled. This fallback does not count as a completed firing action or change
the shoot/advance budget, movement size, cooldown or committed-attack lock.
Existing world collision and the neighbor endpoint check still reject moving
farther into a same-height body inside 0.88m; movement out of an existing overlap
is allowed. Crowd yield uses direct collision-resolved movement, not a searched
navigation goal. That endpoint check is not a swept-actor collision guarantee,
and live close-range behavior still needs manual observation.

Pending, active and actual terminal movement frames suppress firing. The active
branch precedes the normal valid-firing-lane stop rule. Reload/weapon clocks and
the firing interval still advance. Fresh preparation follows movement; current
range, exposure, facing, muzzle, stored/current physical lane and policy-aware
ally gates remain. The current same-side policy makes the ally gate a no-op.

An advance uses confirmed visual coordinates. Lost sight cancels its local
goal and resumes existing pursuit/search of the last confirmed clue. It never
reads the hidden player's current position. A valid firing lane alone does not
cancel an unfinished advance.

If all fixed candidates are blocked, unsafe, unreachable or exceed the short
detour bound without meaningful motion,
the budget remains due. A 1.5s retry cooldown allows stationary firing.
The next completed firing-action event after that cooldown may
queue another attempt. This explicit safety exception avoids permanently
disarming an enemy or forcing movement through geometry; the observational
three-action approximation is not an unconditional hard cap.

## Save and verification

Versioned saves for window and legacy-burst ranged enemies retain the action
count, sampled budget and remaining retry cooldown. An unfinished move restores
as pending and is replanned only through
fresh physical observation; saved visibility and stale paths never authorize
an advance or shot. Old/invalid records start a clean sub-action without
refilling health, gear, ammo or weapon clocks. Leaving combat, death and dry
weapons clear the sub-action.

This 2.5-unit and obstacle-routing change has source/static review only. No tests,
simulations, scripted input or automated gameplay were used for this change.
Actual distance and rhythm, blocked/near-target routing, planning wait, recovery,
LOS transitions and save/resume require manual observation before being called
verified gameplay.
