# Terminal health feedback

2026-10-10, source-only correction following reported ordinary Chrome QA on
the public site while v200 was deployed: the death panel appeared while the
underlying player health number still read `1 / 100`. The normal UI did not
independently expose its build fingerprint, so this observation is not a
fingerprint-verified v200 reproduction. The source diagnosis used `7345ec38`.

## Cause and change

- `Vitals.hurt` and bleeding in `Vitals.update` clamp health to zero. A previous
  positive fractional health value can display as 1 because the HUD uses
  `Math.ceil(health)`.
- `CombatSystem.update` had two early death exits: after `vitals.update(dt)`
  and after projectile flight advancement. Both called `fall()` and returned
  before the usual `feedback.update(dt)`, leaving the cached health fill and
  number at their previous values. `fall()` marks the player dead, so later
  combat updates return without another feedback refresh.
- Each early death branch now calls the existing `feedback.update(dt)` once,
  immediately before `fall()`. The existing feedback owner writes the actual
  terminal health into its cached HUD nodes and consumes any pending health
  impact through the existing single-trigger path.
- The normal path already updates feedback before its final death check and
  is unchanged. Source review found exactly three `fall()` calls, all within
  `CombatSystem.update`; every one now follows one feedback update on that
  path. The early branches return, so they cannot also reach the bottom update.

## Preserved scope

Damage, bleeding, protection, treatment, ammunition, input, death/save ordering,
corpse handling and the one-kick health-impact latch are unchanged. No direct
HUD writer, replacement DOM ownership, timer or continuing dead-frame feedback
update was introduced. The terminal refresh uses the same animation update
already used by the normal path and does not advance it twice in a frame.

## Verification

JavaScript syntax (`node --check`) and diff whitespace/source review passed.
No tests, harnesses, simulations, build, commit, push, deployment, browser or
Mac access, or uploads were performed for this change. In a subsequent actual
v200 automatic route before this fix, the parent verified build fingerprint
`8adb99550ed915fd` and observed the death HUD at `0 / 100`. That run did not
reproduce the early-branch defect or verify this new fix; the result is
consistent with the already-correct bottom death branch. The reported public
site observation motivated this narrowly scoped correction, whose runtime
appearance still requires ordinary gameplay QA after the parent chooses to
build and deploy.
