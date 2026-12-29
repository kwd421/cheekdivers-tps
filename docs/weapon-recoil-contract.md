# Player recoil connection and provenance

Recoil source slice, 2026-10-09. The later `m14-core-spread-contract.md`
migrates the M-7 core, angular spread and ADS duration for both shooters.
Movement coefficients and NPC cursor recoil remain outside these slices.

## What was already connected

The previous recoil was not merely camera shake. AimRig's offset was added to
the screen aim, published as `input.aimPointer` for player aiming, and consumed
by `sampleTarget` for the actual shot. Its tracking branch erased both the
offset and remaining target kick whenever the mouse moved more than 0.5 CSS
pixels after 0.1 seconds. Normal tracking could therefore mask the recoil.

The new path is one additive displacement:

1. Absolute browser pointer coordinates remain immediate.
2. `RecoilDisplacement` applies each shot impulse over a finite interval.
3. The clamped pointer plus displacement becomes AimRig's `screen` and
   `input.aimPointer`. Reticle center, the unspread head-target gate and the
   player controller use that position.
4. `CombatSystem.shoot` prepares the obstruction-adjusted muzzle origin, then
   `AimRig.sampleShotDirection(origin, baseAim)` samples the existing spread
   around this same recoil-bearing aim. No second recoil rotation is added.
5. Only after the shot has resolved does `AimRig.shot(rules)` enqueue the next
   kick and grow bloom once. Dry fire and unsuccessful runtime fire do neither.

Mouse movement does not erase displacement or compensate a second time. It
moves the effective cursor 1:1, alongside the independent finite recoil and
recovery. This is an absolute-browser-input adaptation, not a claim of the
original game's cursor-warping input parity.

`sampleTarget(false)` is deterministic and no longer consumes random numbers.
The initial recoil-only change preserved the existing spread/core policies.
The later M-7 core/spread contract supersedes those M-7 values; the shotgun
cone, head policies, muzzle obstruction, sound and owned ammunition stay intact.

## M-7: qualified M14 recoil reference

Only `marksman` / M-7 maps to the established [M14 item #787 reference](https://escapefromduckov.net/items/br-m14-normal).
The visible wiki header is `v1.27.0`; the underlying original game/export build
is not independently established. The unit interpretation comes from the
version-unverified public snapshot pinned at [31af938](https://github.com/obscurefreeman/duckovsrc/blob/31af938308b9a9ee117fc82e47f17a942f5a95df/TeamSoda.Duckov.Core/InputManager.cs#L828-L903).

The named consumers in `weapon-recoil.js` and `AimRig.shot` are:

- Vertical factor: random sample in 0.927–1.073, multiplied by 55
- Horizontal factor: random sample in −0.381–0.619, multiplied by 42
- Axis scale: both multiplied once by the existing attachment recoil modifier
- Viewport scale: browser CSS height / 1440; render DPR does not scale it again
- Application: 0.08 seconds, capped by the successful shot's actual `rules.cycle`
- Recovery: starts after 0.2 seconds since the latest shot AND after every
  pending impulse has finished applying
- Recovery speed: 150 reference pixels/second, scaled by CSS height / 1440

Vertical is applied along the projected player-to-aim screen direction;
horizontal is applied along its browser-Y-down perpendicular. M-7 no longer
uses the old authored 0.58 ADS recoil reduction or authored 69-pixel cap. No
separate ADS recoil multiplier is asserted from the reference.

The later M-7 core migration replaces the old authored 0.82-second cycle with
1 / 11.67 seconds. Recoil still clamps application against the successful
shot's effective runtime interval, with no separate source-rate constant.
Damage/capacity/range/ADS/spread coverage is documented in the later contract;
the owned auto module remains authored, and complete M14 parity is not claimed.

## Other player guns: authored, unmapped values

P-9, C-5 and S-12 do not receive M14 or example MPX numbers. They retain their
own original REEDLINE CSS-pixel kick / sideways magnitudes (8 / 3, 11 / 5,
19 / 7), attachment axis multiplier and 0.58 fully-ADS magnitude multiplier.
Their authored per-shot endpoint caps remain 42, 57 and 64.5 CSS pixels
respectively; these are not strict per-frame radial invariants after edge
movement changes the applied displacement.

Their finite application and recovery-start periods are 0.1 seconds. Linear
recovery speeds are newly authored 40, 34 and 46 CSS pixels/second respectively,
replacing the old exponential recovery coefficients. These values are
implementation choices, not observed or verified original weapon values. They
are initial tuning for roughly 0.20 / 0.32 / 0.41 seconds of recovery from one
unmodified full hip-fire kick, giving the pistol a shorter recovery than the
shotgun. They do not reproduce the old exponential curves or establish the
same perceived feel; sustained fire and hand tracking still need live review.
They remain CSS-pixel values rather than being silently reinterpreted as normalized
M14 reference pixels. Actual firing intervals cap application for every gun.

## Accumulation, clipping and lifecycle

Each successful shot owns its remaining impulse. A subsequent shot does not
overwrite unfinished application; every pending vector completes over its own
remaining time. The latest shot restarts the recovery clock. Long-frame
recovery only uses the part of the frame after both recovery gates have passed.
Recovery moves to exact zero at a finite linear speed.

Application is split at pending-impulse completion boundaries, with visible
viewport clipping enforced before any recovery portion of the same
frame. This prevents a long frame from recovering from an invisible clipped
kick before visible displacement was bounded.

Viewport clipping discards excess applied displacement and only cancels
pending components pointing outward into that edge. Inward/lateral motion is
preserved. Legacy authored magnitude caps bound the proposed endpoint when a
shot is queued, then only its bounded delta is applied over the finite interval.
The cap does not project or steer the displacement along a radial arc every
frame. If the pointer moves to an edge during application, clipping can change
the applied offset while preserving an inward remainder. That previously
capped remainder can then finish slightly beyond the legacy endpoint radius;
the viewport bound still applies. The mapped M-7 uses the viewport limit.
Neither kind of clipping banks an
invisible impulse that could later recover into motion.
The old separate correction that forcibly pushed a sideways goal back in front
of the projected body is removed. Legacy caps are preserved, but that extra
body-relative steering is not part of the new additive cursor model.

Recoil, bloom and the current head-target set reset on:

- Equipped instance or attachment-signature change, including same-kind guns
- Holster, roll start, death and disposal
- Pause-menu opening, despite the paused traversal early return
- Window blur, page hide and document hidden events
- Aim updates with inactive input, pointer outside the canvas, inventory/map
  blocking, no active weapon, roll or death

Reset republishes the immediate raw-pointer center. It does not replace the
existing ADS zoom press/release capture or smooth lookahead. ADS progress keeps
its previous authored transition; a normal release continues through the
camera controller's captured-pivot rebase.

Model lift/slide and camera/hurt kick remain distinct visual layers. Their
units are not interpreted as cursor pixels, and the recoil axis scale is not
multiplied by attachment modifiers a second time in the shot-direction hook.
The existing camera kick is rendered after shot resolution and may change the
projection by a few pixels in that tick; this slice does not claim an exact
post-kick rendered-ray match or refactor the camera update order.

## Verification boundary

The source was traced across AimRig, player aiming, the adjusted muzzle and
shared ShotResolution path, WeaponRuntime success/cycle notification, input
focus clearing, pause and death/disposal paths. Static syntax and diff checks
are allowed. No automated tests, harnesses, simulations, scripted gameplay or
manual play were run for this slice. Build/publication and live recoil feel,
edge clipping, burst accumulation and interrupted ADS checks remain separate
completion gates.

## 2026-10-22: pistol, carbine, shotgun mapped

The three remaining guns now use their Duckov wiki rows in the same reading
as the M14 (factor range x scale, application, recovery start, recovery speed
in reference pixels per second at 1440 lines; no ADS reduction):
Glock s-glick-lv-2 (0.833-1.167 x 30 / -0.5-0.5 x 30, 0.05 s, 0.08 s, 550),
AK-74U s-ak74-lv-2 (0.714-1.286 x 31.5 / -0.364-0.636 x 29.7, 0.05 s, 0.1 s, 550),
MP-155 shot-mp155-lv-2 (0.857-1.143 x 94.5 / -0.5-0.5 x 68, 0.08 s, 0.2 s, 550).
The authored kick/side/timing values and their 0.58 ADS multiplier are removed.
