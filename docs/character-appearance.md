# Replaceable enemy appearances

The actor API remains `createCourier()`. Campaign enemies use the original procedural duck, as do players and studios. The Lab still offers either appearance.

## Ownership

- `view/actors/courier.js`: stable world root, logical torso/head anchors, body posture/flinch, equipment delegation and lifetime.
- `content/actors/courier-hit-volumes.js`: four explicit gameplay ellipsoids, the head marked as the weak point (`weakPoint`, `part`). Visual triangles never define hit coverage.
- `view/actors/character-weapon-mount.js`: canonical torso-relative weapon attachment and roll placement. The existing weapon runtime still owns firing/reloading and the muzzle/grip/support coordinates.
- `view/actors/courier-appearance.js`: default duck geometry, wearables, batching and appearance-only cleanup.
- `view/actors/courier-pose.js`: default duck limb posing and weapon hand placement.

AI supplies pose intent and flinch strength. It does not reach into visual bone/rig internals. Movement, perception, health, armor rules and navigation are unchanged. The original duck uses its matching logical anchors, four hit ellipsoids and canonical weapon mount. The optional humanoid body profile calibrates the Lab's Varyag hit ellipsoids and weapon mounting; the same hit-intersection and muzzle-based ballistics code consumes either set of transforms.

## Enemy-only construction option

`TraversalMode(map, render, canvas, session, onExit, { enemyAppearanceFactory })` passes the optional factory to `AISystem` and then each `Enemy`. Campaign construction omits this option, so every route and role receives the original duck default with no GLB preload dependency. The Lab preloads its optional factory before constructing a Varyag scene. There is no global appearance switch and no player factory change.

The synchronous factory receives `{ root, rig, options, animator, context }`:

- `root`: actor-owned world transform; do not replace, rescale or reparent it.
- `rig.torso` / `rig.head`: actor-owned gameplay anchors; do not replace or take ownership of them.
- `options`: appearance colors, equipment flags, optimization/diagnostic settings from the existing actor profile.
- `animator`: per-instance sampler for authored one-shots. The actor delivers its animation signals to this sampler.
- `context`: enemy `{ id, role, index }`, or null for non-enemy construction. A factory can choose one pilot actor and delegate other instances to exported `createCourierAppearance(contextObject)`.

Attach only the instance's visible objects. Return:

- `setPose(name, phase, motion, weapon)` — required, deterministic application of current intent; do not advance an animation clock here. Calls can repeat. `motion.flinch` is available for an imported visual's own bones. Logical flinch is applied after default duck limb posing to preserve existing behavior, but before humanoid posing so IK follows the final weapon transform.
- `animationClips`, `animationTriggers` — optional maps from action and trigger signals to the appearance's clips. Timed actions arrive in `setPose` with the resolved clip. A rig or sprite renderer can read the running one-shot with `animator.sample()`. See the Actor animation section of `ENGINE_API.md` for timing and trigger fields.
- `setEquipment(values)` — required; update visual gear only. It must also be safe when the asset has no separate gear.
- `dispose()` — required; detach and free only instance-owned visuals/materials/skeleton state. Do not dispose logical actor anchors, the weapon, or shared GLB source assets.
- `finalize()` — optional once-only construction hook after the initial pose, used by the duck to batch fixed visuals.
- `gear`, `arms`, `legs`, `setupProfile` — optional legacy inspection/diagnostic fields, not required by enemy AI.

The facade retains `root`, `rig`, `hitVolumes`, `gear`, `setPose`, `setEquipment`, `setWeapon`, `dispose`, `height` and `radius`. Default duck dimensions and hit ellipsoids remain unchanged. Enemy factories may declare actorProfile, an explicit gameplay calibration selected by Enemy and passed as bodyProfile; arbitrary skin triangles never infer it.

## Imported-asset work still required

Preload the chosen GLB before constructing the raid, then close over that template in the factory. Clone skeleton/animation state per actor. Align its scale and feet origin to the existing gameplay body. Solve authored hands or IK against the canonical weapon grip/support positions; the skin must not silently move the gameplay muzzle. Give shared geometry/textures and instance-private materials/skeletons explicit ownership.

The Lab's optional Varyag provider preloads through GLTFLoader. Its authored locomotion mapping is described below; other procedural overlays do not advance an AnimationMixer clock. A future animated provider needs an explicit once-per-update clock hook rather than advancing time in repeated `setPose` calls. Player replacement remains separate: the roll controller captures root children at construction. The 2026-10-09 own-player natural-material reveal was superseded by the user’s 2026-10-10 corrections: body-only cyan UV surface dots, curved rim shading and a dimmer head crown now mark the rigid courier’s actually occluded portions. Exact helmet/vest/backpack subtrees and weapons are excluded, while visible body and equipment keep their natural materials. One bounded own-body nearest-depth capture selects the real surface before the depth/stencil copies blend local glow. This path still does not support a SkinnedMesh player; see docs/player-room-visibility.md. This enemy-first seam does not claim to solve those player-specific integration tasks.

## Verification

Source review, JavaScript syntax and build checks are used. No automated tests or scripted gameplay were added. Default appearance/pose, weapon grip/reload, body/head hits, flinch, death and teardown still need normal manual regression after deployment. The source GLB was inspected and rendered offline. In-game v158 animation, fitting and performance still require manual verification.

## Supplied Varyag asset: enemy adapter

`varjager_soldier.glb` was supplied by the user. It contains one skinned primitive (4,817 vertices / 6,961 triangles), one 512x512 embedded base-color texture/material and 44 joints, with no animation clips or morph targets. The file embeds no usage/license statement; provenance and reuse rights are not independently established here.

The Lab appearance selector loads and clones its full scene with SkeletonUtils. Original bind matrices/armature transforms stay intact. Asset geometry/material/texture are immutable cache-owned; each instance owns its skeleton. Build embedding keeps the standalone HTML portable. Campaign enemies now select the original duck; player appearance remains unchanged.

Basic walking, posture, flinch and weapon-hand IK are procedural fallbacks, not authored clips. Baked helmet/armor cannot be toggled separately; role protection rules still determine damage. varyag-profile.js explicitly defines humanoid hit ellipsoids, head anchor and actor-space weapon origin (-.10, 1.33, .10). It does not stretch bones. Muzzle position changes through the normal actor mount before WeaponRuntime captures its home pose. Skinned meshes disable frustum culling to prevent stale bind-pose bounds clipping animated limbs.

Native arm reach is about .558m; the old right-hand grip target is about .869m from the anatomical right shoulder, and the support target about .960m from the left shoulder. The explicit mount profile addresses this mismatch. The arm solver rotates bones with natural reach clamping; authored animation retargeting and finer weapon-specific hand fitting remain separate follow-up work.

## v159 silhouette calibration

User feedback: the humanoid looked too thin next to the duck at the same camera zoom. A separate visual wrapper scales width by 1.25 and depth by 1.15, leaving height unchanged. Original asset bytes and bind hierarchy are untouched. Gameplay hit widths/depths and mount offsets use the same factors. IK is solved in the wrapper-local unscaled frame; weapon grip targets are converted into that frame, and hand orientation is orthonormalized finger-first. Repeated bone subtree world-matrix refreshes are removed; lazy ancestor refreshes serve intermediate reads and the actor performs one final full flush. No measured speedup is claimed.

## 2026-10-10: original campaign ducks restored

Campaign raid construction now selects the existing default appearance instead of the Varyag factory. This restores all enemy roles together, including their profile colors and separately toggled helmet/vest/backpack. The supplied GLB and Lab selector are retained. Raid preparation still paints its input shield, supports cancellation, warms render resources and waits for the first draw; only the campaign's GLB load and its obsolete asset-specific error are removed.

The default duck's visible body ellipsoids and four hit volumes have identical centers and radii in the same logical torso/head hierarchy. In idle actor-local units, its main torso is 0.890 wide, 1.220 high and 0.700 deep; its head is 0.766 wide, 0.790 high and 0.710 deep, centered at y=1.450. The prior Varyag profile's chest hit volume was 0.725 wide, 0.760 high and 0.483 deep; its head hit volume was 0.450 wide, 0.440 high and 0.437 deep, centered at y=1.730. These are authored volume dimensions, not a runtime measurement of the animated GLB silhouette. Varyag's visual wrapper and hit profile apply the same 1.25 width / 1.15 depth factors; source review alone does not establish a GLB mesh-to-hit mismatch.

Keeping the humanoid profile with duck geometry would raise the visible duck head by 0.280 and leave its 0.766 width paired with a 0.450-wide hit volume. The restored default therefore selects the original duck's anchors, weapon mount and hit volumes together. No new scaling or hitbox tuning is added. Existing hit-query/damage/headshot/armor code, enemy AI, movement rules, actor API dimensions (height 1.91 / radius 0.48), route IDs and save schema are untouched. Decorative beak, limbs and wearables still have no separately added hit volumes, as in the original duck.

This restoration is verified by source/diff review and JavaScript syntax checks only. Build, deployment and ordinary manual checks of visibility, aiming/body-head hits, weapons/reloads, posture/flinch/death, raid re-entry and saved-raid resume remain required. No test harness, simulation or browser code injection was added.

## v160 authored locomotion

Quaternius Universal Animation Library Standard (CC0-1.0) provides the donor Idle_Loop and Walk_Loop. An offline conversion maps donor bone axes to the original Varyag bind skeleton, retaining target limb translations/scales. Compact quaternion-only channels are bundled separately from the unchanged model; no second model/texture load or runtime retarget is required. Attribution is retained beside the asset and in THIRD_PARTY_LICENSES.txt.

Only pelvis/spine/neck/head and leg/foot/toe channels drive locomotion. Original shoulder/arm setup and procedural weapon grip IK remain. Enemy.update supplies its canonical clock and a smoothed locomotion weight once per simulation update; setPose is a repeatable sample, not an independent clock. Walk sampling follows distance-driven phase. Procedural walking leg swing is removed rather than layered on top of authored gait; duck/flinch overlays remain.

The supplied Standard set has no rifle clips or eight-direction strafe set. This first integration uses an in-place forward walk, not directional strafing, planted-foot IK, calibrated running, authored reload or authored death. Root translation remains under game movement. Foot sliding and locomotion transitions require actual browser review. A rendered offline candidate is not a claim of complete runtime animation verification.

## Hidden appearance work

Varyag opts into cosmetic visibility gating. AI movement, sensing, time, weapon and logical hit anchors continue to update while hidden, but bone clip sampling/IK and forced traversal of the invisible skin stop. Reacquired visibility samples the current cached pose before rendering, not a stale frame. Lab reveal-all temporarily refreshes the skin for its observer render and restores the real visibility afterward. Default duck posing is unchanged. This removes identified unnecessary work; actual campaign timings are required before claiming an FPS improvement.

## v161 camera and visible frame diagnostics

Bunker and raid cameras use the same bounded cursor lookahead, with bunker retaining its room-centered neutral framing. ADS shifts the orthographic camera around the pre-zoom cursor point rather than zooming only about the viewport center. Projection is updated before existing aim rays; recoil remains independent.

A default-visible FPS overlay uses the existing RAF loop in both campaign and Lab. It shows rolling frame cadence, average interval and drawing-buffer dimensions, updates text at most every 600ms, and can be toggled with FPS or F8. Background transitions reset samples; foreground stalls remain measured. Pause/death stop measurement instead of presenting frozen-render RAF cadence as gameplay FPS. The overlay measures presentation callback cadence, not isolated CPU or GPU execution time.

## v162 reaction, frame budget and camera comfort

Actual surviving hits raise awareness immediately and enable a short 4-second armed-recognition window, but combat still requires ordinary field of view, range and physical exposure. Incoming direction remains separate from visual confirmation. Lower-ranked sounds cannot overwrite an active defensive bearing; fresh hits can replace stale contact after sight is lost. Investigation labels now distinguish hit-bearing pursuit from sound investigation. Manual Lab08 contains one enemy in open space to avoid friendly-fire confusion when observing this behavior.

The default 3D pixel-ratio cap changes from 1.7 to 1.25; UI stays native-resolution and the old 1.7 option remains available in the pause menu. At unchanged CSS viewport with device ratio at least1.7, this renders about46% fewer color-buffer pixels, at lower 3D sampling sharpness. This is a rendering-quality tradeoff, not evidence of a measured FPS improvement.

Camera lookahead uses critically damped continuous velocity (omega18), retaining the same bounded extent and independent ADS pivot. This targets camera-motion comfort only; no separately delayed vision mask, extra raycasts or render passes are added.
