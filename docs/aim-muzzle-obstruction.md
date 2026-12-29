# Mapped HUD and paid-shot muzzle obstruction

2026-10-09, bounded source correction based on v192 source
`e117b5b2acfb720a897f5a42033d58489029a279`.

## Source-derived mismatch

`AimRig.projectedAngularEnvelope` used `SightQuery.trace` with `vision: false`
to clip the M-7 mapped yaw envelope's origin. `ShotResolution.prepareShot`
instead used the endpoint-inclusive `traceProjectile` static query followed by
its `dynamicOnly` live-door query, choosing the nearer result with static winning
an equal-`t` tie.

Legacy `trace` excludes terrain endpoints and samples only interior planar
fractions. A planar segment of 0.8 units or less has no interior terrain sample.
Its solid/roof endpoint tolerances also differ from the ballistic query. Source
review therefore establishes that the HUD could project from an unclipped or
differently clipped muzzle while an actual paid shot was blocked. This is a
source-derived display inconsistency, not a reproduced gameplay observation.

## Shared query and preserved behavior

`ShotResolution.queryMuzzleObstruction(chest, muzzle)` now owns the existing
static-then-dynamic ballistic queries and nearest-result selection. Both shot
preparation and mapped envelope projection call it. It returns a blocker only;
it does not prepare or launch a shot, allocate a shot ID, freeze rules, consume
ammunition, sample RNG, apply recoil, or grow scatter. It does not mutate the
input vectors or gameplay state; SightQuery retains its existing query scratch.

- Chest height remains root position plus 1.05 for both callers.
- Paid-player clipping remains `chest.lerp(muzzle, blocker.t)` on the separate
  origin vector. Display clipping retains its algebraically equivalent
  `muzzle.lerp(chest, 1 - blocker.t)` on its reused origin vector.
- Static results still win exact static/door ties; live doors are not cached.
- A blocked player shot still spends its existing trigger, shows the short
  impact, and launches no flight. NPC muzzle obstruction still aborts through
  the existing policy and callback. Neither path changes in this correction.
- Shot IDs, rules snapshots, launch order, recoil, RNG, angular spread,
  target sampling and condition/crouch overlays are unchanged.
- `CombatSystem` constructs ShotResolution before AimRig. AimRig reaches the
  already-owned resolver through `combat`; no new module import or import cycle
  is introduced.

Each mapped envelope invocation now performs the same two required
chest-to-muzzle ballistic queries as shot preparation, replacing its one legacy
trace. Its existing visible-target actor scan and reused projection vectors
remain. There is no third obstruction query, duplicate shot preparation,
cross-frame cache, new sampling cadence, or background scan. Legacy pixel-disk
weapon HUD paths remain unchanged. This supersedes the one-trace display cost
description in `m14-core-spread-contract.md`; no FPS or runtime-cost improvement
is claimed.

## Verification boundary

Source review, JavaScript syntax checks for the two changed modules, and
whitespace/diff checks only. No tests, harnesses, simulations, build, gameplay,
browser/Mac session, commit or publication were performed. Actual close terrain,
roof/solid endpoint overlap, live-door clipping and projected HUD appearance
remain unverified in gameplay.
