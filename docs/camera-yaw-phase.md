# Camera yaw preparation phase

Source-only correction following v193 (`22ef7ae2cd08c62ab69af6beea612319e8888962`).
No tests, harnesses, simulations, build, gameplay verification, commit or
publication are part of this change.

## Source finding

Raid tracking and ADS prepared the camera at the preceding yaw. The normal
`PlayerController.update` then applied Z/X rotation to `render.yaw`, but player
facing and combat aim rays still used that prepared camera. The later post-shot
camera update displayed the advanced yaw. Rotation therefore gave aim queries
and presentation different yaw phases within one frame.

## Correction and ordering

`PlayerController.updateCameraRotation(dt, render)` owns the existing Z/X step:
X adds, Z subtracts, both together cancel, at 1.15 radians per second. Each of
the two current callers invokes it once. Normal player movement no longer
mutates camera yaw.

- Raid mission/inventory upkeep still runs first. A settled extraction skips
  rotation because its raid no longer exists. Otherwise rotation precedes
  tracking and `AimRig.update`, which prepares final ADS projection and camera
  matrices before player-facing and combat aim rays. No extra raid camera
  update is added.
- Bunker dialog, inventory and Tab-open returns still precede player input.
  Before normal player update, rotation refreshes camera matrices only when a
  nonzero yaw step occurred. This lets facing unproject with the current yaw.
  Existing bunker tracking remains after movement and station interaction;
  frames without rotation receive no extra camera update.

## Preserved gates and phases

The rotation method returns without changing yaw for death, inventory-open or
an active roll. `GameInput.isDown` still supplies the input-active gate and the
existing held-key/between-frame-tap behavior. Input blur, page hide, document
hidden, editable-field focus and modifier shortcuts clear tracked input through
the existing handlers. Preparing and paused raid frames return before the new
call. The map overlay keeps its existing rotation availability while blocking
lookahead/ADS; no new map-specific input gate is introduced.

Active roll elapsed time still advances only in `DodgeRoll.update`, so the
pre-camera active-roll gate matches the earlier movement gate, including a
frame that finishes a roll. `DodgeRoll.tick` remains in movement and only
advances cooldown. A newly accepted Space roll and ordinary keyboard movement
use the already advanced yaw, preserving their prior camera-relative direction.
Space without movement still uses existing actor facing. Death cancellation,
roll distance/timing/stamina/invulnerability and crouch handling are unchanged.

ADS eligibility is still established before movement and its sprint/speed
composition. Player translation, AI/combat sequencing and post-shot camera
kick keep their original phases. Lookahead and ADS offset formulas, damping,
zoom pivot capture/release, spawn/restore camera and vision setup, and the
ordinary bunker post-movement tracking phase are unchanged. This correction
aligns yaw; it does not claim every camera translation or shot-kick phase uses
one identical transform.

## Verification and limits

The three changed JavaScript modules passed `node --check`, and the source
diff passed `git diff --check`. An independent read-only source review found
no concrete regression. Verification remains syntax and source/diff review
only. The two callers and input,
inventory, mission/extraction, pause, aim, renderer and dodge source paths were
inspected. No actual aiming, shot alignment, roll direction, focus transition,
HUD projection or camera-performance result has been measured. After separately
authorized build/play QA, check Z/X alone and together with stationary and
moving aim, ADS press/release/repress, Space start and active/finishing rolls,
inventory/dialog/Tab, pause/preparation, extraction/death and focus loss in
raid and bunker. Check normal no-rotation camera behavior separately.
