# Source perception geometry and unresolved receiver binding

Source review, 2026-10-11, based on REEDLINE
`5784a015da243c028252927dee377c86fc9117d2` and the pinned public partial unpack
`31af938308b9a9ee117fc82e47f17a942f5a95df`. This is a documentation-only geometry
outcome. Production acquisition keeps its explicit existing REEDLINE adapter;
no unused source-geometry helper, replacement acquisition ray or binary-exposure
policy is shipped by this review. The separately implemented temporary hurt
search multiplier is covered by `source-notice-hurt-search.md`.

## Verified executable equations

The sources are
[AIMainBrain.DoSearch, lines 170–231](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/AIMainBrain.cs#L170-L231),
[SearchEnemyAround](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/NodeCanvas.Tasks.Actions/SearchEnemyAround.cs),
and
[CharacterMainControl.CurrentAimDirection](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/CharacterMainControl.cs#L309).

- SearchEnemyAround supplies search center as the agent transform position plus
  1.5 units upward, and direction as `CurrentAimDirection`. The latter getter
  returns `modelRoot.forward`, whose original transform binding is unavailable.
- Each candidate anchor is `collider.transform.position`, not necessarily its
  geometric center, character root, head, or main receiver's center offset.
- Absolute center/anchor height difference greater than four rejects.
- Distance is full 3D center-to-anchor distance. FOV uses the full 3D angle
  between the supplied search direction and center-to-anchor direction.
- Angle greater than half the configured angle rejects only when distance is
  greater than 1.5.
- Distance greater than selected search distance times the target character's
  `VisableDistanceFactor` rejects.
- Obstruction rejects only when checking is enabled, distance is greater than
  1.5 and the ray is blocked. Its endpoints are the search center and candidate
  anchor plus 1.5 upward, rather than the distance/FOV vector's endpoints.

Equality at four, half-angle, effective distance and 1.5 passes those respective
geometry thresholds. Near candidates still need height and range. Source
candidate-distance pruning, receiver/team eligibility and pickup handling are
separate from those thresholds. `OverlapSphereNonAlloc` enumeration and original
collider membership/placement are not recreated by supplying one player point.

SearchEnemyAround selects configured angle/distance or the agent's sight values,
optionally multiplies sight distance, latches qualifying hurt to double radius,
optionally applies the source night-angle factor using NightVisionAbility, and
checks obstacles when `useSight || checkObsticle`. Serialized task choices,
original nighttime factors, character visibility stats and normal/thermal
layer masks are not verified for the current project. No corresponding values,
curves, target order or `FowBlock` record mapping are invented here.

## Why the equations are not activated with a guessed anchor

REEDLINE's actor root is floor-level. Binding the source candidate directly to
that root while raising the observer center by 1.5 changes close-range behavior:
on level ground the center-to-root distance is at least 1.5, so the source near
bypass applies only at identical horizontal coordinates. A player one unit
straight ahead has about 56 degrees of vertical angular separation from a level
forward vector, exceeding the basic low's 50-degree half-FOV. Shipping that
unverified binding would introduce a nearby acquisition blind spot.

The existing own player body-hit sphere is centered at root plus 0.98 standing
or 0.78 crouched in `rules/combat/hit-volumes.js`, with radius 0.43. Using that own
receiver center as the source candidate instead would reduce the pitch/near
problem, but the required source ray endpoint would become root plus 2.48 or
2.28, above the current head. That different unverified binding could acquire
over cover. Separating the distance anchor from the ray anchor, flattening the
angle or changing source thresholds would change the confirmed equations.

The source's `mainDamageReceiver` is a serialized component reference. Its
capsule's height and center offset are adjusted in
[CharacterMainControl](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/CharacterMainControl.cs#L1642-L1648),
but that code does not recover its original transform position or establish
either proposed REEDLINE anchor. Main and head receivers, prefab geometry and
model-root transform bindings remain missing. An explicit safe binding is needed
before activating the source-shaped geometry, rather than hiding those gaps
behind a claim of collider parity.

## Current production adapter and independent firing gates

`Enemy.observe` retains planar actor-root distance, planar yaw-angle comparison,
strict distance/half-FOV thresholds and its close-contact adaptation: planar
distance below 1.25 and root-height difference below 1.2 bypass facing, while
physical exposure remains mandatory. Exposure still casts the existing eye at
root plus 1.58 to head at root plus 1.7 standing or 1.48 crouched, and torso at
root plus 1.04 standing or 0.8 crouched. A clear sample is required; exposure is
the fraction of those two clear rays. This is an explicit REEDLINE geometry
adapter, not the verified source geometry or source near-obstacle bypass.

Current world-record, wall, terrain and physical roof gates remain in the query,
including rendering-hidden roofs. The source's mask change does not justify
disabling those records. Authored ordinary radius selection, awareness
accumulation and its exposure/night/crouch factors remain; the qualifying-hurt
extension doubles the selected radius without replacing those adapters.

`perceptionDistance` and existing hit-perception diagnostics therefore continue
to report the actual planar production distance and the current exposure rays.
`visualSamples.torso` has no aiming consumer; it is still produced by that
unchanged exposure query. Physically confirmed head samples retain their existing
bounded fallback semantics, and `lastSeen`/`rootY` remain separate observations.

Firing is independently constrained by equipped reach, current/recorded physical
lanes, chest-to-muzzle clearance, facing, attack timing and contact eligibility.
No hurt notice, radius extension or deferred geometry proposal waives those
checks, grants blind fire, or stores a live hidden head as visual evidence.

## Verification boundary

This outcome is pinned source/call-path review and documentation diff checking.
No tests, harnesses, simulations, instrumentation, build, commit, deployment,
browser, screen, game or input access are performed. Acquisition thresholds,
obstruction, reaction feel, close combat and save/resume remain runtime-unverified.
The published source establishes the equations above; unavailable transform,
prefab and behavior-tree bindings prevent a complete production geometry port.
