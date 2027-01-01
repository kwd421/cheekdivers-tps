# REEDLINE engine and library API

## 현재 TPS에서 이 색인을 쓰는 법

먼저 [작업별 기능](agents/features.md)에서 경로를 찾는다. `rg -n '함수명' dist/js docs/ENGINE_API.md`로 **실제 선언과 호출**을 확인하고 일치하는 절을 읽는다. 아래 자료는 분리 전 계약도 보존한다. 옛 모드의 ID, 키와 예시를 현재 코드에 추가하지 않는다.

- [월드 생성](#world-building) · [공간 질의](#queries) · [지면 투영](#ground-projections) · [상호작용](#interaction)
- [캐릭터](#actors) · [적](#enemies) · [전투](#combat) · [협동 전송](#협동-출격-전송)
- [표시 객체](#runtime-render-objects) · [툰 재질](#toon-shading) · [소리](#audio-viewaudioworld-audiojs-worldaudio) · [프레임](#frame-and-lifecycle)
- [검사 도구](#testing-and-tools) · [유틸리티](#utilities) · [HUD](#hud-and-ui)

## 분리 전 계약과 이후 변경 이력

This is the pre-split design index. Only the third-person game ships here. Check the signature in this repository and [the TPS field guide](level-design/README.md) before extending an existing path. Older map modes, lobby selection and the shared progression inventory have been retired.

What the shared systems offer and how to call them. Read this before adding a
feature: extend the system that already does the job instead of writing a
one-off path. Paths are under `dist/js/`. Detailed behaviour contracts live in
the other `docs/*.md` files; this page is the index of entry points.

Keep it current: when a shared function is added, renamed or changes its
arguments, update its line here in the same commit.

- Content presentation: `ammunition[id]` supplies label/candy/tracer; `modelProps[id]`
  supplies URL, optional scale `[x,y,z]`, collider and LOD distances. Existing model
  slots and readiness use these selected records. `recipes[id]` defaults live in
  `content/inventory/recipes.js`.
- `media.items`, `media.ammunition` (Rusted/AP/Elite/normal), `media.bite`
  (wear, centres, rim, radius, tooth, angles, centre), and `media.status` supply
  inventory and status pictures. `media.cutin/beam/fleet/puff/support/warp/candy`
  supply the combat bitmap imports; cutin also supplies `cut` and `eye` anchors.
- `media.title` supplies art, prompt, title, favicon, logo (glyph record for the
  cheek animation, or image URL), cheek palette/anchor and start (`"cheek"` or
  immediate release). `createFigure(root, profile)` accepts a figure
  appearance record's bodyProfile; `appearances.shelter` (디아나) and
  `appearances.figures` (by id) pair that profile with appearanceFactory and
  preload, and `placeFigure(map, {x, y, z, yaw}, record)` stands one on a map. `maps[id].signs` supplies map-local
  sign labels without changing the sign renderer. Shared constructors receive
  these labels from their map callers: `bridge(..., {repairLabel})`,
  `streetVehicle(..., {medicalLabel})`, `busShelter(parent,x,z,label)`, and
  `urbanBlock(parent,layout,residenceLabel)` (fallback when layout.name is absent).
  The base sawmill uses `signs.repair`; clinic uses `signs.medical`,
  `signs.busShelter`, and `signs.residence`.

- `rules/ai/archetypes.js` `encounterRoutes(map, population = null, roll)`: 기본 순찰 경로를 사용하거나 `maps[id].population`의 `groups: [{id, spots, members}]`, `routes`를 배치한다. `members`는 생성 `id`, 역할·프로필·예비 탄약, `offsets: [[dx,dz], ...]`를 가진다. 기존 `pickSpawnSpots`와 구역 ID+추첨 순번 키를 유지한다. AI는 `encounterRevision`이 출격 기록과 같을 때 해당 맵의 인구 데이터를 전달한다.
- `rules/world/sawmill-sites-rules.js`: `sawmillReturnPosition(query, site)`, `sawmillStarterPosition(query, site)`는 `{x,z,radius}`, `sawmillCachePosition(query,x,z,site)`는 `{radius}`, `registerSawmillCache(query,stand,site)`는 `{collider}` 데이터를 받는다. 제재소 기본값은 `content/maps/sawmill-population.js`에 있다.
- `rules/inventory/loot.js` `claimFirstFind(raid, container)`: 맵 loot의 `firstFind: {group, items}`를 가진 상자를 처음 열 때 부른다(`RaidInventory.interact`). 그 묶음에서 출격 중 처음 연 상자에만 `items`를 더하고 `raid.firstFinds[group]`에 상자 id를 남긴다.
- `rules/game/linked-doors.js`: `doorSpec.link`가 같은 두 문은 열리지 않고(잠금 취급) F로 서로 오간다. 도착점은 상대 문의 반대쪽 `PASSAGE.gap` m. `AISystem.spawn({ role, points:[[x,z]], profile?, reserve? })`는 레이드 중 적 하나를 시작 적과 같은 `createEnemy`로 만들고 `onSpawn(listener)` 구독자(적 사격·패턴·탄 판정·외곽선·맵 스위치)에 알린다. `AISystem.pursuing()`(살아 있는 적 중 `state === "combat"`)이면 F와 전환 직전 모두 거절하고 문 이름표가 `door.pursued`가 된다. `doorSpec.extract: true`인 문도 같은 통로 문(`passageDoor(spec)`)이라 같은 F·추격 규칙을 따르되, 짝 대신 전환 순간 `MissionRuntime.extract()`(카운트다운 탈출이 끝날 때와 같은 성공 탈출·귀환)로 레이드를 끝낸다. 이름표 `door.extract`(귀환). `map.interiors: [{x,z,w,d}]` 안에 플레이어가 있으면 `AISystem.enterInterior(area)`로 구역 밖 적·시체 페이드가 멈추고 플레이어 총성은 들리지 않은 채 가장 큰 것 하나만 남는다. 나오면 `leaveInterior(at)`가 그 총성을 문 앞에서 한 번 낸다. 맵 문서에서는 door `link`(같은 값끼리 짝)와 room `interior: true`(그 방의 경계에서 1 m 더 넓힌 구역이 `map.interiors`, `content/maps/map-basement-rules.js` `roomArea`)로 같은 길을 쓴다(촌장집 지하실). 같은 파일의 `noteInReach`·`readNote`가 `map.notes`를 읽는다. 쪽지에 `talk: true`면 휠 이름표가 `note.talk`(대화), `offers: [{give:{kind:n}, get:{kind:n}}]`가 있으면 줄 다음에 교환 하나당 휠 항목 하나(`exchangeLabel`)가 붙고, 고르면 `GameSession.exchange(offer)`(`rules/inventory/session/shop.js`)가 가방·보안 주머니에서 give를 빼고 가방에 get을 넣는다(전부 아니면 없음, 거절만 토스트).
- `rules/inventory/loot.js` `createContainer(spec,index)`: `content/inventory/loot.js`의 `LOOT_TABLES`를 사용한다. 팩의 `lootTables[id]`로 `entries`, `draws: [최소 횟수, 무작위 범위]`, `fixed: [[kind,quantity,slot?]]`, `fixedBeforeItems`, `restoreMissing`을 덮어쓴다. 범위 0은 난수를 소비하지 않으며 `spec.items`도 추첨을 생략한다. `fixedBeforeItems`는 고정 지급을 명시 물품보다 먼저 배치하고, `restoreMissing`은 초기화된 출격에서 누락된 상자를 복원한다.

- `engine/lib/math/vec3.js` (`Vec3`, `Segment3`), `engine/lib/math/mat4.js` (`Mat4`): import 없는 사격 기하 수학. three.js r180과 같은 연산 순서; 벡터 입력은 숫자 x/y/z, `Mat4.setPosition(x,y,z)`, `scaleOf(out)`은 decompose의 부호 있는 scale만 추출.


폴더 경계: `engine/`은 공용 부품, `rules/`는 게임 판정과 상태, `view/`는 게임 표시·음향,
`ui/`는 게임 UI, `content/`는 데이터, `tools/`는 개발·검수 연결입니다.
혼재 파일은 기호별로 나뉘므로 데이터와 규칙을 각각 가져옵니다. 예를 들어 `ITEMS`는
`content/inventory/items.js`, `createItem`은 `rules/inventory/items.js`, `MEDKITS`는
`content/combat/vitals.js`, `Vitals`는 `rules/combat/vitals.js`에 있습니다.
`SupportCalls`·`WeaponRuntime`·`TraversalMode`의 게임 화면 조립은 `view/`에서 가져오며,
대화의 게임 테마는 `ui/story/`, 공용 투영·수명·내용 처리는 `engine/ui/`에 있습니다.

## Conventions

- **Rule tables** live next to the code that uses them. Many are frozen
  (`GRENADE`, `FIRE`, `ROLL_RULES`, `BLAST_RINGS`), but `WEAPON_RULES` and
  `ARCHETYPES` are mutable. `ITEMS` and its entries are shallow-frozen; nested
  arrays are not promised to be frozen.
  Balance values come from Duckov or the user; a comment names the source or
  the design date. Never repeat a value as a literal elsewhere: import it
  (`tools/lint/repeated-literals.mjs` flags repeats).
- **Method groups**: big classes are split into object-literal groups installed
  with `mixin(Class, ...groups)` (`engine/lib/mixin.js`), e.g. `GameSession`
  (`rules/inventory/session/*.js`) and `CombatSystem` (`rules/combat/weapon-equipment.js`).
- **Beams**: `beam(parent, a, b, width, color, round = 0.04)` uses the same
  edge radius as `box`. Pass `0` for a straight lattice member seen at distance.
- **Shared GPU data**: geometry and materials marked `userData.shared = true`
  are never disposed by the objects that use them. Everything else is owned by
  whoever created it and disposed there. `attachOutlines` gives the cached ink
  hull of a shared model the same lifetime as its source. The weak key is
  the source geometry itself. Two models can have the same UUID when a map
  replays a deterministic load sequence. A source can still have distinct
  hulls for different scales and for its assembled parts. Removing a held
  weapon must leave that hull available to its other copies. Private hulls
  leave with the mesh that owns them. Exception: Three Sprite geometry is
  internally shared without this marker. Name labels use `userData.dispose()`
  for their material/map; do not dispose their geometry or free the map twice.
- **Lifecycle objects** (below) own their per-frame work; nothing polls them
  from outside.

## Ground projections

`engine/render/ground-projection.js`: call `projectGround(mesh)` on ground artwork.
The source keeps its ordinary geometry, UVs, material, opacity, transforms,
parent visibility and disposal. It uses reserved layer **6**; do not enable
ordinary camera layers on it afterwards. The pass tracks projected artwork
through scene graph mutations. It tests source visibility, instance count and
opacity first and skips the capture when every source is dormant. Adding, removing, or reparenting a
subtree updates its registration immediately. Disposing the artwork's
material removes it from the source registry. `groundDecalGeometry(half, turn = 0)`
creates owned flat XZ artwork (full width/depth `2 * half`), with rotated UVs.
No floor-height sampling or per-mark terrain mesh is needed. Ring/circle geometry,
texture atlases, vertex colours, instanced particles and batched artwork use the
same API.

The field uses `TyreMarks` in `view/world/vehicle-marks.js` for braking and
lateral slip. A single fixed ink batch holds up to 384 rear-wheel track
segments for nine seconds. `vehicle-rig.js` records contact after posing the
wheels, including the interpolated pose of a remote vehicle. It flushes
once after all vehicles. Marks require speed above 1.6 m/s. A discontinuity,
loss of contact, tip or righting manoeuvre ends a strip.
On guests, `VehicleMotion` buffers `braking` alongside the wheel lifts.
Marks and brake lights use the same displayed sample with no extra wire field.
The nearest visible pair of fresh strips under the driven car (or a nearby
car when on foot) can flatten foliage. Each strip reuses the last connected
contacts on one wheel for up to 7 m, cutting off at turns. Grass recovers
between 1.8 and 3 seconds. This adds no new ground query or decal.

Gameplay projects fleet shadows through `projectGround` and blast
scorches, salvo warnings and ground light through `GroundDecalBatch`. Create the batch with
`(scene, material, capacity, { order })` with a `MeshBasicMaterial`; call `clear()`,
`stamp(at, half, color, opacity, turn)` for the active marks, and `flush()`
each frame. The batch owns its geometry and material. Additive decal batches
use a shared light atlas with canvas-space blending. Ink (non-additive) decal
batches draw premultiplied and meet in the ink atlas by their maximum
(`material.userData.inkCap`, `MaxEquation`): where marks overlap the ground is
no darker than under the darkest one alone. Flat emitters opt into
projection explicitly.

Live grenade warnings share two fixed `MeshEffectBatch` draws projected with
`projectGround`, one for the radius and one for the timer. A mortar includes
its predicted landing point in `grenade.create` as `c.target` alongside the
muzzle coordinates. The mark stays there while the round flies. Only a
physical collision sets the actual detonation point. A thrown grenade keeps
its moving marker. Beacons have no warning and skip the ground sample.
For hand throws the shoulder rules add `c.thrower`, the player's event actor.
Only the matching view samples the last drawn hand item. The view blends
its translation, rotation and scale into the round's pose over 120 ms.
The simulation, warning and hit test always use the original ballistic arc.
The iron shell draws up to 55 ms (2.6 m maximum) of unpowered slipstream
from the last two positions. The view interpolates this with the shell,
without extra network messages or a particle emitter.

`RenderSystem.groundProjection` owns `GroundProjectionPass`. Before the main draw,
it clips the full-resolution camera-depth capture and the artwork atlases
to the active artwork. Static receiver branches are spatially indexed
(`engine/render/ground-receivers.js` `GroundReceiverBranches`); the loading
warmup builds every branch's index (`pass.primeReceivers(scene)`, after the
warmup draw has put culling and visibility back: bounds read while everything
is shown unculled are none, and an index built then keeps every fixed branch
out of it for the whole raid), so the raid's first mark does not build them in
its frame.

For bounded marks the pass keeps a list of nearby fixed receivers. It stores
footprints in the fixed projection plane with the focus translation removed.
The query covers an extra 0.125 m on each side. Each current footprint
must fit inside a saved footprint padded by this margin, in order. A flash may
expire while its scorch keeps using the same list. Refresh the list on a
mismatch or when fewer than a quarter of the saved footprints remain.
Each draw still tests exact overlap, visibility, layers, LOD and moving
objects, then captures depth from the current camera. Unbounded artwork
and warmup bypass the shortlist.

Call `updateStaticPlacement(root)` when moving a fixed subtree. The placement
notification precedes the matrix refresh, so the pass drops that subtree's
cached bounds immediately and refits affected ancestor indices on the next
query. Multiple placements of a leaf before a draw share one refit. Moving
parts reuse their local reach records to avoid repeated weak key removal.
Adding or removing children invalidates the affected ancestry. Unrelated
indices survive both kinds of change. Dispose the pass to release the
placement listener. The combat profiler (`tools/headless/perf-combat.mjs`)
reports marked frames, full resets and local refits under `receiverIndex`.

The depth draw submits visible receiver candidates whose bounds overlap the
projector footprints. On opted-out surfaces the stencil marks the nearest
pixels and pushes their depth to the far plane. Artwork with shader-defined
bounds uses the conservative full-target path. The crop preserves the column
of each decal through the projector depth range, including raised and
vertical receivers.
The existing raid/shelter resource warmup calls `prepare(scene, camera, focus,
{ warmup: true })` while runtime samples are exposed, then draws the composite
and bloom. This includes dormant zero-opacity/zero-instance artwork without
changing its live state. Runtime warmup samples must use `projectGround` just
like the corresponding gameplay meshes, so the fogless linear-output artwork
variants are prepared under the loading shield.
During play, dormant sources are excluded from artwork draws as well as source
selection; they cannot draw with the unmodified source material by accident.
The depth pass selects camera LODs before excluding transparent surfaces. It
holds those selections for the capture so a renderer LOD update cannot make an
excluded surface write again. Automatic LOD updates resume for the color draw.
The transparent composite reconstructs visible world positions, checks receiver
eligibility in camera space, and projects before ordinary transparent effects.
Receivers do not occlude each other along the projection ray: a crate must not
punch a bright crate-shaped hole into the ship shadow behind it. It works
with perspective/orthographic cameras and bloom. Only sources previously on
`FX_LAYER` or passed to `glowing(mesh, gain)` enter a separate glow atlas; ordinary
range rings/scorches retain their non-blooming appearance (and do not start the bloom's
effect pass; nor does glowing artwork wholly outside the view). Each atlas (ink, light, glow) is cleared, drawn and read inside its own
sources' crop, and the composite's slope taps and scene-depth test run only where an
atlas holds ink. All marks share the fixed world
direction `(0.35, 1, 0.25)` toward the projector; this makes vertical faces receive
ink while preserving the footprint at the source plane's height. Normals and
heights come from rendered geometry, including moving doors and props.

How the ground is shared out between maps (`engine/render/ground-projection-levels.js`
`GroundLevels`) follows the camera's air, `RenderSystem.setHorizon(air)`, which calls
`groundProjection.setReach(metres)`:
- A camera looking down (no air, reach 0): one 2048² map over the view's own footprint
  at the focus' height, plus 12 m.
- A camera looking level (reach: its fog's end): nested maps about the focus, 16 m half
  width at 1.6 cm a texel, then up to four twice as wide each (32, 64, 128, 256 m at
  6, 12.5, 25, 50 cm), out to the reach. The widths never follow the camera's angle, so
  a mark keeps its sharpness and reach while the view tilts. Each level snaps to the
  coarser light grid and blends into the next over its outer tenth. A level is cleared
  and drawn only when a visible mark shows in it. Ink keeps 4096 × 2048. Light and
  bloom each use 2048 × 1024, for 96 MiB of RGBA16F in all. Normalized cells are
  shared. Scissors, texel padding and pixel centres follow the actual target.
`setReach` resizes the atlases: call it while loading. The composite takes the scene's fog
(the ground's own, so a far scorch fades with the ground under it; light only dims).

Mark animated cutout leaves with `userData.foliage` and bending tufts with
`userData.grass`. Spatial batches carry these flags into the projection pass.
After shader warmup these thin layers skip the receiver depth pass. The opaque
ground and trunks still occlude and receive marks. When spatial instances
are repacked, `receiverCells` holds the world spheres of their visible cells.
A packed batch is skipped only when all these cells miss the projector columns.
Sources without dependable bounds and warmup still draw conservatively.
The scene look flags its own shared materials with `userData.sharedLook`.
Instanced placements of shared props take a derived material with the same
look hooks, keeping live and fixed program selections independent.

Optionally set `root.userData.groundProjectionReceiver = false`: its opaque bodies
still occlude ink from the viewing camera, but do not receive the projection.
Descendant source artwork still projects. Actors now receive fleet shadows;
attaching an ordinary foot contact shadow does not opt their body out.
Opaque depth-tested, depth-writing meshes receive; transparent water/glass, outline
hulls and effect layers do not. Hidden parents and material alpha cuts are respected.
Removing the source from its owner removes the projection next frame without a
separate registry. The pass owns its render targets and composite; call `dispose()`
when destroying the renderer. It restores render targets, viewport/scissor, clear
colour, shadows and temporary material state even after capture errors. It sets
the renderer's viewport/scissor before the render target, so the target applies them
as three does (floored): `setViewport` alone rounds, and at a fractional pixel ratio
the frame was drawn with a viewport 1 px larger than the buffer whenever marks were in view.

The camera depth capture writes no colour; its target is flagged `screenPrograms`
(`tools/three-webgl.mjs`), so captured materials keep the screen's shader program
instead of switching program into the capture and back every frame.
(`screenPrograms` also gives a target the canvas's fog and clear colour space:
the main view's frame target, `engine/core/frame-passes.js`, draws as the canvas.)
Both captures draw through `renderThrough(renderer, scene, children, camera)`
(`engine/render/ground-projection-scene.js`): the main scene object with its
children swapped, plus the main draw's visible lights (`MainDrawLights`).
three keeps one light state per scene object, so a pass drawn through a scene
of its own (another light list) re-selects every lit material's program twice
a frame (about 30 materials, 2-4 ms of CPU on sawmill, 2026-11-29). Any extra
pass that draws lit scene materials does the same; the creation seal reports
it (below).

Limits: three extra captures while marks are present (four with glowing artwork; one more per wider level a
mark shows in); finite atlas resolution can soften thin marks at distant zooms, and from 16 m on to 1-5 pixels in a
level view. Projection is directional (not a simulated sun
or omnidirectional light). Camera depth resolves the visible surface. The displayed
cutaway/room state controls available receivers; transparent surfaces are excluded.
No projector depth bias or low-resolution occlusion mask is used. The source plane height anchors its
footprint, so elevated receivers shift naturally along the projection direction.

Validation: `node tools/tests/ground-projection.test.mjs`; GPU fixture without a
bundle: `node tools/headless/ground-projection.mjs --shot .tmp/ground-projection.png`. In the game, from the
third-person camera at 5-60 m and 0-40 degrees: `node tools/headless/ground-marks.mjs --out .tmp/ground-marks`.

Workspace validation (2026-11-12): lint/500-line/boundary checks and 37 runnable
tests passed, including projection state/failure restoration and selective bloom.
`security-config.test.mjs` and the build failed at esbuild's parent-directory read
(`Access is denied` in this sandbox). Existing build outputs were restored.
The GPU fixture timed out before Chrome connected, so pixel assertions and
in-game visual/performance verification remain unconfirmed.

2026-11-13 correction: 37 unit tests, lint, architecture boundaries and the
500-line check passed. Fleet tests now verify that live/warmup warp meshes
remain ordinary meshes and only actual ship shadows project. The GPU fixture
now checks continuous coverage behind a box and actor receiver opt-out.
Development and production bundles were generated with a temporary explicit
workspace-file resolver: native esbuild ancestor discovery is denied here.
GPU checks and `../beacon2.mjs` could not complete: Chrome's GPU process exits
with access denied (`-1073741790`). Late shader errors and final pixels remain
unverified in this environment; run the GPU fixture and beacon check locally.

## Frame and lifecycle

`engine/input/input.js` exports `lockDuringGesture(canvas, raw = false)`.
Call it during the input gesture before asynchronous preparation. Pass the
same preference to `GameInput.holdLock(want, raw)` on subsequent frames.
Simulation resets in third person use `resetInput(true)` to clear held actions.
While waiting for a pod, the camera retains a lock it already has. Pausing,
opening the inventory or leaving the browser still releases the pointer.
`PauseMenu` sets `GameInput.lockBlocked` while the menu is open and through
the release of the Esc key used to close it. A late lock grant is released
without reopening the menu. A second press can follow the first immediately.
An unsupported unadjusted request falls back to a plain lock. For angular input
read `lockedCounts`. For a pointer constrained to the canvas read `lockedMove`.
`view/game/tps-camera.js` owns sensitivity, ADS scaling and the optional
per-axis carry. `clearLockedMotion()` increments `lockEpoch`, discards both
counters and invalidates old camera motion. Only the first report of a
new lock is skipped, even inside a coalesced event. In the original profile,
automatic filtering runs on macOS. Trigger edges, fast flicks and long frames
settle immediately. Use `rawCameraInput()` on the sortie gesture to match the
camera's subsequent locks. When `directLookEnabled()` is true (saved profile
or `?look=direct` preview), both request a plain lock. The camera applies the
full movement in the current frame with a separate gain and ADS multiplier.
`view/game/player-input.js` exports `applyAimPointer(mode)` for `game.aim`.
Third-person worker and guest views keep the live pointer. They apply the
change in the mirrored `aim.recoilPitch` and `aim.recoilYaw` totals (radians)
once per update. These totals span weapon changes and count only camera
steps. Local rules and top-down views retain their pointer-based kick.
The sortie may already hold the lock before the mode's input exists.
`TpsCamera.prepareDraw()` only frames the player and sets the pointer policy.
It leaves lock changes to active play and real pauses. On activation,
`resetInput(true)` clears loading deltas and calls `centreLockedPointer()`
to reset a locked crosshair without rearming the first-report filter.
[Camera controls](tps-camera.md) describe the settings and measurement.

`RenderSystem.setHorizon(air)` accepts a distance range `fog`, a height
profile `heightFog` and optional `mist: [basinHeight, falloffMetres, amount]`.
Mist reaches full density `falloffMetres` below its world-space top.
Surfaces, characters and projected marks sample density along the sight line
and apply the added optical depth beyond the near distance.
The `sky` block takes `rise`, `deepen`, `glow` and `tint`. The sky dome
follows the eye and draws with the opaque depth already filled. Cloud shadows
and the sky share the same density field, with optional `cloudShadow.bend`.
The field look uses `sceneLook.light.rigHighlights` for cloth folds, trim and hair.
The same sun visibility attenuates fabric highlights and the lit side of hair.
The budget resets when the next scene has no override.

| Entry | Use |
|---|---|
| `engine/lifecycle.js` `Lifecycle` | Unity-order lifecycle for any object with optional `awake/start/fixedUpdate(step, life)/update(dt, life)/lateUpdate/onDestroy`. `add(object, { order })`, `remove(object)`. Render fixed-step motion as `lerp(previous, current, life.alpha)`. A raid owns one (`TraversalMode.lifecycle`). |
| `engine/core/sim-clock.js` `simClock` | Real time (dt capped at 40 ms) or manual fixed steps for tests (`manual`, `pending`); `slow(scale, seconds)`: the world's dt times scale for seconds of loop time (slow motion, a presentation's call). |
| `view/game/traversal.js` `TraversalMode` | A raid or the shelter (`{ shelter }`). `update(dt)`, `toast(message)` (mission/quest/door notices only), `zoom(delta)` (wheel goal; `easeZoom` eases and drives the head close-up). |
| `view/game/input.js` `GameInput` | `keys` (held), `pressed` (this frame), `consume(code)` (true once per press), `isDown(...codes)`, `buttons` (held mouse buttons), `clicks` (this frame's `{ button, x, y }`), `claim(button, event)` (optional, return true to use a mouse press before firing, including modifier clicks), `pointer { x, y, inside }`, `active`, `locked`. `claim = (button) => true`가 놓인 동안 게임 위의 마우스 누름은 게임(`buttons`·`clicks`)에 가지 않는다(소환 패널 배치). `resetInput(true)`는 키·버튼만 놓고 마우스 잠금은 둔다. 사용자 동작 중 미리 잠그기는 `engine/input/input.js` `lockDuringGesture(canvas, raw)`(새 입력은 걸린 잠금을 이어받고, `active`가 아닌 입력은 그동안 걸린 잠금을 풀지 않는다). 마우스로 도는 카메라는 매 프레임 `holdLock(want, raw)`: `raw`면 포인터 가속 없는 원시 잠금(`unadjustedMovement`, 거절하면 보통 잠금). 잠긴 동안 `lockedMove`는 포인터에 닿은 이동(창 가장자리에서 멈춤), `lockedCounts`는 온 그대로의 카운트(카메라 회전용); 읽은 쪽이 0으로 되돌린다. 새로 잠긴 뒤 첫 이동은 버린다(크롬이 잠기기 전 커서 위치에서 튄 값을 실음). `centredPointer = true`(조준점이 화면 가운데인 카메라)면 새 잠금 때 포인터를 가운데에 두고, 잠긴 누름이 HUD 버튼을 찾는 자리도 가운데다. |
| `view/core/renderer.js` `RenderSystem` | The view: `camera` (the active one), `size` (view height in m at the target, either projection), `target`, `yaw`, `elevation`, `cameraOffset` (shake, times `cameraOffsetScale`: 1, the third-person rig sets reach ÷ the raid camera distance), optional `cameraImpulse(out)` (write local pitch and yaw in radians to the supplied Vector2 and return true to rotate this draw only. The renderer restores the rotation and matrices before returning), `setProjection("perspective" \| "orthographic")` / `projection` (the game runs perspective, `CAMERA_FOV` 30 deg; `cameraDistance` follows from size); `setNearClear(m)` cuts away what is nearer than m in front of the target; `setHorizon({ fog: [near, far], heightFog: [start, falloff, floor], sky: { rise, deepen, glow: [strength, power], tint: [r, g, b] } } \| null)` gives a level camera its air: the fog's reach, its thinning with height (none = no height term). The engine fog (`engine/core/fog.js`, installed by the renderer for every fog material; `FOG_AMOUNT`/`FOG_HEIGHT`/`fogHeightUniform()` for a ShaderMaterial, as the ground marks use) is exponential, 1 - exp(-r²), r = (d - near) × 2√ln2 / (far - near), over d = the distance from the eye × exp(-(height over the eye - start) × falloff) (at most 2: high ground clearer, hollows and water mistier; at least `floor`, so a tall far thing still pales with distance); the data stays a linear [near, far] pair (THREE.Fog's near/far): half the fog at (near + far)/2 as three's linear fog had it, 94% at far (was 100%), 99.8% at near + 1.5(far - near); `fogAmount(d, near, far)` is the same curve on the CPU; while the sky dome is up the fog's colour is the sky's in the fogged point's direction (`SKY_COLOUR` `reedlineSky(dir)`: the dome's horizon-to-zenith gradient plus the sun's colour × glow strength × cos^power toward the sun, the function the dome itself draws; `setFogSky`, set by the dome each frame), from the map fog colour × `tint` near to the sky's far, so far land melts into the sky behind it; no dome (a camera looking down): the map's fog colour; a colour term that darkens or tints a built-in material (ambient occlusion, the sight shading) goes in before the fog with `beforeFog(fragmentShader, code)`, so a far surface fades whatever its shading and a sky dome (`engine/render/horizon-sky.js`: fog colour at the horizon, background colour overhead, the map's clouds drawn over their shadows: see `cloud-shadow.js`), null restores the renderer's own fog and no dome; `resize()`, `updateCamera()`, `render()`. Gameplay view values are in `view/game/gameplay-camera-scale.js` (Duckov screen distances). The campaign map record's optional `cameraScale` multiplies the gameplay framing and the perspective half-angle tangent during traversal. `aimDistanceReadout: false` hides the crosshair distance label. |
| `engine/game/world-lifecycle.js` `disposeWorld(render, world)` | On a full scene change, `clearWorld` first calls Three's existing binding-state disposal once, exposed as `renderer.releaseVertexArrays?.()` by `tools/three-webgl.mjs`. Only use this between worlds, after the last draw and before individual owners release their meshes. It drops vertex array bindings, leaving the normal owners of buffers, textures and programs responsible for disposal. `disposeWorld` unloads a map (its root out of the scene, its own geometry, materials and textures, animated parts) and wipes the canvas, so its last frame does not stay under what is shown next (the title, the ready room). `applyMapEnvironment(render, map)` sets the map's sky, fog and lights. |
| `rules/settings/settings.js` `initializeSettings(storage)` | Initialize with `SyncStorage` before creating settings consumers; applies saved values and key remapping to the same `settings` object without saving or notifying. |

### Gamepad haptics

`engine/input/gamepad-haptics.js` `GamepadHaptics(navigator)` owns the browser output.
Call `requestConnection()` directly from a user click and `restore()` for previously
granted devices. `setTriggers(left, right)` takes stable blocks from
`encodeTrigger({ mode, start, end, strength, frequency })` in
`dualsense-report.js` or `null` for neutral. `pulse({ duration, strong, weak }, scale)`
takes milliseconds and motor magnitudes from 0 to 1. Simultaneous effect types
take the maximum on each motor. `stop()` clears the triggers, pending pulses and active rumble.

`view/game/haptics.js` shares one output across raids and the shelter. It reads the
active weapons and existing view events (local weapon audio, damage, blast and
heard footsteps), including those replayed from the simulation worker. Author
effects in `content/input/haptics.js`. Weapons inherit by family when there is no
entry for their exact kind. Set an NPC's `profile.heavyFootsteps` to enable its
footstep pulses. They follow the existing audible step timing, range and wall
attenuation. `settings.controls.gamepadHaptics` is opt-in and saved per browser.

Desktop Chrome on Windows and macOS can use WebHID to send adaptive trigger
effects and compatible handle rumble over USB (`0x02`) or Bluetooth (`0x31`,
sequence and CRC), when the browser and OS expose the device. The fallback is
handle rumble via `vibrationActuator.playEffect("dual-rumble", …)` when Chrome
exposes that actuator for the DualSense. PCM haptics require a separate audio path.
See [Chrome WebHID](https://developer.chrome.com/docs/capabilities/hid),
[DualSense report layout](https://nondebug.github.io/dualsense/dualsense-explorer.html)
and [Gamepad API](https://w3c.github.io/gamepad/).

## World building

### World looks

`WorldLook` swaps an alternate world root into the existing color draw. Given a
builder instead of a root, it builds the view the first time it is enabled or
`alternate` is read (inside `creationSeal.allow`, then `onBuilt(root)`), not at load:
the greybox (~1.3M triangles on a field) is built only when shown; `built` is the view
if made (warmup culls its cells only then).
The greybox adapter reads the registered `WorldQuery` records and uses
`map.requiredRoutes` (lists of `[x, z]` points) and `map.landmarks` for overlays.
Set `map.greybox` to make it the default for a map. Graphics settings and
`?greybox=0|1` override the map default. The editor also toggles the look with G. The generated fields (random-field.js, hd2-field.js) open in their real look.

### Fixed sheets cut into cells

`engine/world/landscape-rules.js` exports `terrainView(width, depth, sx, sz, heightAt)`
for a centred, opaque grid with `sx × sz` cells. It returns the interpolated
`groundSurfaceHeight(x, z)` and `behindRidge(eye, x, top, z, radius)`. The latter
returns true only when a continuous strip of ground occludes the full
box. It is a rendering optimisation for distant bodies and fixtures. It does
not determine gameplay sight, collision or whether nearby shadows are cast.

`engine/core/static-terrain.js` `partitionStaticTerrain(root, held, cellSize)` cuts big
immutable indexed ground meshes into per-cell index subsets over the shared vertices, so
frustum and cell culling skip what is off screen. `userData.paintIntersects(box)`
on a painted layer also filters individual triangle bounds, including the texture's
linear filtering margin, as the layer is partitioned. A mesh with `userData.cellChunks = m`
is cut into `m`-metre cells even when it is held (animated only by its material) or
see-through: the field's river sheets (map-field.js, 64 m) were 446k + 156k triangles
drawn whole every frame. A chunk keeps the source's userData, material and render hooks.

An eligible 1 m height field opts into distance simplification by naming its
detail attribute in `userData.gridDetailMask`. The terrain partitioner
shares vertices and combines flat 2 × 2 patches in a second index range.
It keeps the cell borders and checks the height, colour, normal and mask.
The perspective colour pass switches to that range beyond 190 m from the
cell and back inside 180 m. Zoom increases both distances. The full range
is restored after the draw for raycasts and other passes.

`engine/world/geometry/grid-thin.js` `thinGrid` drops a strip grid's rows and columns
that a straight blend of their kept neighbours draws the same (per-attribute tolerance,
`cut` columns kept as seams, `span` the farthest gap along). `ribbon()` (landscape.js)
thins every ribbon with it (2 cm, rows at most 24 m apart): the field's level river
sheets went from 613k to 11k triangles, roads keep the rows and columns the ground bends.

### Primitives and materials (`view/world/geometry.js` re-exports `engine/world/geometry/primitives.js` and `view/world/geometry/*`)

| Function | Notes |
|---|---|
| `box(parent, x, y, z, w, h, d, color, round = 0.04)` | Centred box (rounded when `round`); geometry cached by size, shared. Returns the mesh. |
| `cylinder(parent, x, y, z, r, h, color, segments = 12, top = r)` | |
| `beam(parent, a, b, width, color)` | Box between two points `[x, y, z]`. |
| `mesh(geometry, material, parent, pos)` | Low level. |
| `sign(parent, text, x, y, z, w, h, bg, fg)` | Painted text panel. |
| `building(parent, { x, z, w, d, h, type, name, open, furnishings, rotation, backDoor, ... })` | Rooms, doors, roof; registered with visibility through `map.buildings`. `backDoor: true` adds a hinged door in the back wall (`userData.doors`). Set `userData.doorSpec.link` before the WorldQuery to make the door a linked door, or `userData.doorSpec.extract = true` for a door that ends the raid as an extraction (`rules/game/linked-doors.js`). |
| `crate`, `barrel`, `sandbags`, `fence`, `lamp`, `trunkPile` (`geometry/props.js`); `tiledFloor`, `hospitalBed`, `desk`, `bench`, `shopShelf`, `medicalCabinet` (`view/world/interior-props.js`); `streetVehicle`, `busShelter`, `dumpster` (`view/world/street-props.js`); `treeBatch`, `rock`, `terrain`, `ribbon`, `bridge`, `waterWheel` | Mesh builders only: they add meshes and return nothing to collide with. Push colliders yourself, or use a prefab. |
| `material(color, roughness, metalness)`, `textured(color, kind, repeat)`, `canvasTexture(w, h, paint)`, `labelTexture(text, opts)` (`engine/world/materials.js`) | Materials are cached by colour/kind. |

### Prefabs (`view/world/prefabs.js`)

A prefab is a function `prefab({ x, z, floor = 0.1, ... })` returning
`{ root, colliders, stations }`: meshes built about the prefab's own origin
(`root` placed at x, z), plus collision boxes and interaction points in map
coordinates. Put it on a map with `addPrefab(map, prefab)` (adds the root,
pushes colliders and stations). Existing: `weaponRack({ x, z, kinds, spacing })`,
`throwTable({ x, z, kinds: [[kind, colour]], spacing })`, `gunBox({ x, z })`, `trialItem({ x, z, kind })` (range item: F puts it in the bag and a quick slot, `session.takeTrialItem`).
New interactable furniture should be a prefab, not inline boxes plus separate
`solid()` and station records.

E8l: `content/world/prefab-layouts.js`의 `weaponRackLayout`, `throwTableLayout`,
`trialItemLayout`, `gunBoxLayout`은 같은 인자와 기본값으로 엔진 중립 레코드
`{ name, x, z, parts, colliders, stations }`를 반환한다. ITEMS 이름만 import한다.
parts는 순서 있는 목록이며 다음 다섯 종류를 지원한다.

| 부품 레코드 | `buildPrefab(layout)`의 Three 대응 |
|---|---|
| `{ type: "box", args }` | `box(root, ...args)`; 기존 인자 수 유지 |
| `{ type: "cylinder", args }` | `cylinder(root, ...args)` |
| `{ type: "weapon", kind, mods, position, rotation }` | 무기 생성 → position/rotation 설정 → add |
| `{ type: "label", text, x, z, height }` | 이름표 생성 → x/z 설정 → add |
| `{ type: "cardboardBox", y }` | 상자 모델 생성 → y 설정 → add |

`view/world/prefabs.js`의 `buildPrefab`은 Group의 name과 position(x,0,z)을 설정하고
parts 순서대로 만든다. 반환 키는 `{ root, colliders, stations }`이며 두 배열은
레코드와 같은 참조다. 레코드는 얼리지 않는다. 기존 네 prefab 함수는 받은 options를
그대로 해당 Layout 함수에 넘긴 뒤 빌더를 호출한다. 다른 엔진은 같은 parts를 순회해
자체 장면을 만들고 월드 좌표의 colliders/stations를 소비한다. 상세 계약은
`engine-contracts.md`의 E8l 항목 참조.

### Map sections

A long map is split into section functions (`sawmill-yard.js`,
`harbor-quay.js`, `clinic-hospital.js`, ...): each takes the map's locals it
uses as one object and returns the ones the map needs after it, and the map
calls them in its original order so the seeded RNG draws stay in sequence.
`tools/headless/map-fingerprint.mjs` proves a split left the map unchanged.
The map table is `tools/world/map-factories.js` `MAP_FACTORIES`.

### Map object

A map factory (`world/map-*.js`) returns `compileStaticWorld(map)` where `map`
has: `id, name, root, width, depth, height(x, z), colliders, buildings,
surfaces, loot, landmarks, cover, animated, spawn, stations, patrols`, and
optional flags (`interior`, `indoorLight`, `fullSight`, `wholeView`, `observerCamera`, `interiors`, `notes`, `retrySpawns`,
`trialArea`, sky/fog/light colours, `shadowBounds`). `height`, `waterAt`, `walkable` and a
surface's `heightFn` come from recipe factories (`engine/world/recipes.js`), not inline closures.
In document-built fields, `waterAt` tests for deep water above the triangulated ground.
Who is shown (`rules/game/player-vision-rules.js` `showsEnemy(map, sight, eye, enemy)`, the one place):
without a flag the view fan and rays from the player's eye; `fullSight` and `wholeView` (third person)
ask no ray: every enemy in the camera's view is drawn and depth hides it, except in unopened rooms and
except cloaked. An enemy that falls off camera is shown again first (`discloseFall`), so its body lies there
until it fades. A mark drawn over an enemy
on the page or the overlay (name, bar, number) asks `ai.marks.covered(enemy)` (`view/ai/actor-marks.js`):
with `wholeView`, true when lines from the camera reach none of its hit volumes; always false otherwise.
Marks standing in the world (a heavy shot's and a blow's star, the X, a blast's muffin, a pattern's beam) are drawn
over everything from above; with `wholeView` they take the depth test, lifted a little towards the camera
(`view/core/world-marks.js`: `standInWorld(material, lift, share)`, or `prepared: preparedInWorld(lift)` on a runtime object).
Use a numeric height with `ribbon()` to draw a fixed plane at that world Y without a ground overlay lift.

- **Collider record**: `{ x, z, w, d, angle | rotation (default 0), minY
  (default: the floor there), maxY | height (default 2), kind, name? }`, a
  rotated box (`WorldQuery.addCollider`); `kind` (`wall`, `furniture`, ...)
  decides sight and bullet rules. `hull` (optional, a key of
  `content/world/collider-hulls.js` `HULLS`): in the physics world (rays,
  balls, ragdolls and walking contacts) a static record uses that drawn
  model's convex hull. Its box indexes nearby cells. Kinds: `stone`
  (`map-field-rules.js` `stoneRecords(parts, h)`, a "stones" block's solid
  stones), `rock` (`rockCollider`, `rock()`'s stone) and the GLB props marked
  `hull: true` (`content/world/field-props.js`; their points
  `content/world/prop-hulls.js`, made by `node tools/props/prop-hulls.mjs`).
- `record.triangles` carries a static surface in local metres about
  `(x, (minY + maxY) / 2, z)` before yaw, nine coordinates per face.
  The field copies the rendered rock vertices once at load. Jolt reuses a
  named hull when available and builds its static mesh for irregular cliffs.
  Worker mirrors intersect these faces on both sides after the box test.
  Camera clearance tests the expected lens from the body on nearby candidates.
- `view/world/static-world.js` `compileStaticWorld(map)` merges static meshes by
  material. Objects that must stay live: vehicles, `userData.interactive`,
  entries in `map.animated`, building doors/roofs. A `userData.destructible`
  prop keeps its own meshes but freezes with the scenery as `userData.hideable`
  (never moves, may hide later): static batching and the shadow cache leave a
  hideable branch alone (its shadow stays live), and `SpatialInstances` draws
  its plain meshes as single placements, shown while the branch shows.
  `fillModelSlots` calls `userData.modelSlot.filled(sockets, clips)` after attaching
  the model, immediately or when loading finishes. Slots share the template's
  sockets (null if absent) and GLB animation clips. Each skinned copy has
  its own bones. A static model that arrives under a frozen placeholder
  freezes with it.
  Fixed cell matrices are immutable after preparation. A cell already
  expressed in world space can lend its static instance buffer directly.
  Other detail levels and outlines reuse a premultiplied copy only for the
  same instance attribute and equal world transform. Change `count` for
  density. Keep animated placements outside the fixed set.
  A whole fixed LOD whose last level is an empty group can stay dormant
  past its switch distance. The instance pass checks zoom, layer, the
  current level and hysteresis before skipping the branch. Leave that
  group empty for the life of the cell. The normal LOD update resumes
  on re-entry. Both paths use the same visibility and shadow lists.
  Ordinary Group/Mesh locals are frozen at compilation; protected roots carry
  `userData.liveMatrix` and their branches retain world updates. Writers of
  frozen map transforms must call `updateMatrix()` (doors before the existing
  world update; beacon/wheel after rotation). Interactive/unknown subtypes stay
  live. Static batching/shadow eligibility also checks ancestor `liveMatrix`.
  Actor roots and hit anchors are unchanged; see `engine-contracts.md` R3.
  The main scene does not auto-compose (no per-frame forced world pass):
  direct `.matrix` writers set `matrixWorldNeedsUpdate` (or use `updateMatrix()`).
  A child added under a frozen branch later (a GLB prop that finished loading,
  its outline twin) opens every fixed ancestor; `freezeLateChild` closes them
  again once the child froze, so the per-frame walk skips that scenery again
  (`engine/core/static-world.js`). Fixed LODs close too: Three picks their level while projecting the scene.

### Queries

| Entry | Use |
|---|---|
| `view/game/world-query.js` `WorldQuery` | `floorAt(x, z, out?)` fills the supplied floor record or returns a new one, `floorHeightAt(x, z)` for movement, `surfaceHeightAt(x, z)` for visual contact with the selected floor or ramp, otherwise the rendered terrain triangle (raw height if no mesh sampler is provided), `canStand(x, z, radius, height, opts)`, `findStandable`, `resolveMove(position, dx, dz, radius, height)`, `nearby(x, z, radius, out?)` appends to an optional accumulator with `add(record)` or returns a new Set, `roofHits(from, dx, dy, dz, distance, near, far, anyOnly?)` returns sorted roof intersections or a boolean with `anyOnly`, doors (`registerDoor`, `nearestDoor`, `interactDoor`, `updateDoors`), `tags` (TagRegistry). |
| `rules/game/sight.js` `SightQuery` | `trace(from, to, { vision, ignoreDoorId, all })` (eyes), `traceSolid(from, to, { skip } = {})`, `traceProjectile(from, to, { dynamicOnly, skip })` (bullets; fences/railings pass; `skip(record)` excludes records in both static and dynamic traces, e.g. an explosion's own body), `clear`, `exposure(eye, actor)`, `soundTransmission(from, to)`. Every system uses these so "what blocks" has one definition. |
| `engine/collision.js` `Collision` | `raycast`, `circlecast`, `overlapCircle`, `moveAndSlide`, `floorAt`, `contactAt` over the same records. |
| `engine/collision.js` `Triggers`, `bodyOverlaps` | Record flags `trigger` (movement passes, only overlapped; Unity isTrigger) and `kinematic` (moved by its owner only, never pushed; Unity isKinematic). `new Triggers().update(record, bodies, { radius, height })` returns `{ enter, stay, exit }` since the last call for that record (OnTriggerEnter/Stay/Exit); bodies are box records or cylinders `{ position, radius, height }`. `forget(record)`. Contract: `engine/contracts/space.js`. |
| `engine/areas.js` `AreaSystem` | `add(id, spec, { mask, onEnter, onExit })` registers a box or a round area. `update(bodiesByKind)` samples all areas before dispatching enter/exit callbacks. `overlapping(id)` reads the last step, while `overlaps(id, body)` and `containing(prefix, body)` query the current position. `remove(id)` and `clear()` forget tracked overlaps. |
| `engine/areas.js` `overlapShape(spec, items, at?)`, `shapeOverlaps(spec, body)`, `sphereDistance(center, point)` | One-off queries for a rotated box, a round area with optional height limits, or a sphere. `at(item)` returns a point or a body. Results are `{ item, distance }` sorted nearest first. Box/round queries account for body extents. A round area includes its horizontal edge for points unless `inclusive: false`. Its height limits (and a box's) include points on the boundary if `inclusiveHeight: true`. A sphere compares the 3D distance with its radius and includes the boundary when `inclusive: true`. An optional sphere `margin` is subtracted from the measured distance before comparison, so negative values inset the boundary. `shapeOverlaps` is the single-body boolean query; it also takes `{ shape: "polygon", points: [[x, z], ...] }` (the feet point inside an outline). |
| `engine/spatial-grid.js` `SpatialGrid.near(minX, minZ, maxX, maxZ, out?)`, `at(x, z)`, `SpatialCandidates` | `at` borrows one cell in insertion order, read only until the next change. Use an exact test on its candidates. `near` appends bodies to an optional accumulator with `add(body)` or returns a new Set. A `SpatialCandidates` accumulator keeps unique objects in insertion order. Call `clear()` before a query and read the first `count` entries of `items` before the next query. |
| `engine/lib/geometry/viewport.js` `viewportBounds(frame, storage?)` | A reusable storage object holds the six planes and the returned function. Each valid call with that storage updates the function in place. Give each simultaneous viewpoint separate storage. Reads the captured camera matrices and returns `(point, margin, height) => boolean` for a body outside the camera's clip volume with a horizontal margin in metres. The test is conservative at corners. Returns null until the frame has a captured viewport. |
| `engine/physics.js` `loadPhysics()`, `loadRaidPhysics()`, `physicsLoaded()`, `PhysicsWorld` | Jolt rigid bodies for props and throwables: `addBall({ position, velocity, spin, radius, restitution, friction, density })` (`restitution` is the ball's own bounce: scene colliders bounce 0 and the larger applies), `position(handle)`, `rotation(handle)`, `velocity(handle)`, `angularVelocity(handle)` return fresh plain values or accept an optional output object. At world setup, `reserveBalls(count, options)` reserves a fixed family of disabled bodies and colliders. `takeBall(pool, position, velocity, spin)` enables a lease and returns its handle, or `null` when all slots are live. `remove(handle)` disables and returns a leased ball to its reserve. Drop handle references after removal because a later lease reuses the handle. `setVelocity(handle, v)`, `setAngularVelocity(handle, w)` wake the body; `impacts(handle)`, `onImpact(handle, fn)` (one listener, null clears, receives opaque handle), `remove(handle)`, `simulate(step)`, `advance(step)` (a full step while a ball is in the world, otherwise only moves the moving records), `update(dt)`, `dispose()`. World: `new PhysicsWorld({ records, moving, roofs, map, hulls }, { queries })`: boxes, `shape: "round"` cylinders and `"a-frame"` prisms from records, and for a static record with `hull` the convex hull `hulls[record.hull]` (points `x, y, z, ...`, at most 32, in units of the record's box: x across `w`, z across `d` about its middle and turned with it, y up its height from `minY`; `engine/physics-static.js` builds one Jolt shape per kind the first time a world meets it, the raid's records at its world's build, and every record and later world shares it, scaled to each box; `hullStats` `{ kinds: { id: points }, ms }`; `engine/lib/geometry/hull-points.js` `hullPoints(xyz, max = 32)` reduces a point cloud to at most `max` of its hull's points; moving records stay boxes), kinematic `moving` records, roof triangle sheets, a terrain heightfield; `addRecord(r)` adds a collider later. Queries: `queries` names them with which records block each (`{ sight: r => ... }`, at most 6; terrain and roofs block all but those given as `{ blocks: r => ..., ground: false }`); `ray(kind, from, to, out?, maxT?)` → nearest `{ t, record }` or `null`, `rayAll(kind, from, to, hits?, maxT?)` → every body once, nearest first. `record` is the world record, `TERRAIN`, or `{ kind: "roof", owner }`. `kind` may end in `:static` (no moving records) or `:moving` (moving records only). `overlapUpright(kind, x, z, radius, minY, maxY, hits?)` → every record an upright body of that radius meets between heights minY..maxY (record maxY ≥ minY and minY ≤ maxY), once each, deepest first, as `{ record, x, z, depth }`: the unit sideways way out and how far (Jolt's broad phase finds the records, each record's own 2D contact `circleContact` gives the way out in doubles; ask a `ground: false` query; the hit objects are valid until the next `overlapUpright` call). `world.moving` is read live: records pushed into or spliced out of it join or leave at the next `settle()`/step. While a ball flies, `settle()` waits for the next step: moving records' bodies may be a step behind for rays (a record's `disabled` is read at once); `overlapUpright` meets moving records where they are now (not with `:static`), and the last ball's `remove` does the settle that waited. Balls bounce off every record whatever the queries. `settle()` puts the moving records where they are between steps (position, on/off, and the query layers their fields now give, e.g. a boarded vehicle's `occludes: false`). `loadPhysics()` retries after a failure; `loadRaidPhysics()` is it for a raid's start (raid launch, the simulation worker, the shelter await it so a raid asks the same world from its first frame; a failure warns and the raid runs on its own checks). The raid owns one world (a co-op guest builds one more of its own for its predicted walk, `view/net/coop-replica.js`; each world takes ~11 MB of Jolt's fixed 128 MB heap) (`rules/game/raid-physics.js` `RaidPhysics`, `RAY_QUERIES` sight/sound/bullet/move; built at once when `physicsLoaded()`, else when loaded; a build that fails rejects `prepared` and callers keep their own checks); `SightRules` asks it once built, and so does `WorldQueryRules` (`world.physics`: `resolveMove` and `canStand` push bodies out with the `move` query; before it is built, the collider cells). Before each ray it settles moving records when `world.movingRevision` changed (bump it wherever a door leaf or vehicle collider moves or changes what it blocks) and adds/switches static records when `world.staticRevision` changed. `addBall` returns a frozen empty handle owned by this world; removed/foreign access throws, removal is idempotent. Value/lifetime contract: `engine-contracts.md` E4. Characters are not bodies in it: they stay kinematic and only ask it. Ragdolls: `new PhysicsWorld(world, { ragdollBodies })` keeps room for them; `world.ragdolls` (`engine/physics-ragdoll.js` `PhysicsRagdolls`): `reserve(plan, count)` → pool (built at setup, out of the world; part shapes capsule, sphere or `box: { center, half }`, a one-part plan is one rigid body), `take(pool, frames, velocities, spins?)` → handle or `null` (spins: rad/s per part), `push(handle, part, x, y, z)` (m/s, part −1: every part), `damp(handle, k)` (keeps share k of the sideways speed), `read(handle, out)`, `awake(handle)`, `release(handle)`, `solver({ velocitySteps, positionSteps, sleepSpeed })`. Ragdoll parts have their own layer: they meet every record and each other, never balls, and no query sees them; a moving record with `trigger` (a car under way) is on a passing layer they go through. The raid's ragdolls are the view's own world (`view/actors/ragdolls.js`), not the raid's. |
| `engine/physics-ragdoll.js` · `PhysicsWorld.ragdolls` | A part may use `shape.hull = {points, radius}` with a flat list of local XYZ vertices in metres. On a borrowed single-part body, `pin(entry, true)` changes it to kinematic. `movePinned(entry, x, y, z, dt)` moves it to a world point over the step in seconds and preserves orientation. Use `pin(entry, false)` to release support, then `impulse(entry, x, y, z, point)` for an impulse in N·s at a world point. `release(entry)` returns it to the pool. |
| `engine/core/tags.js` `TagRegistry` | `add(object, tags, name)`, `findByTag`, `findByName`, `hasTag`. |
| `rules/simulation/world-data.js` `serializeWorld(world, map)`, `worldDataSize`; `rules/simulation/world-load.js` `loadWorld(data, book)` | W5: the WorldQuery as typed arrays + a JSON header (`{ header, buffers, transfer }`, layout in the file) and back, without Three. The copy answers floorAt/canStand/resolveMove/nearby, SightRules traces and Navigation as the original (`tools/headless/world-data-parity.mjs`). Roof meshes are not in it (W3). |
| `engine/world/recipes.js` `recipe(name, factory)`, `recipeBook`, `constant`, `not`, `offset`, `encodeValue`, `decodeValue` | A world function (map `height` / `waterAt` / `walkable`, a surface's `heightFn`) is made by a named recipe factory and keeps `fn.recipe = { name, args, key? }`, so world data can carry it. The pack's book: `content/maps/world-recipes.js`; a new map's terrain factory goes there. |


### Player movement (E5)

- `rules/simulation/player-stamina.js` (E8a): `initStamina(state, movement?)` (a game rule
  `movement: { walk, sprint, crouch, stamina: { max, drain, regen, regenMoving, delay, recover } }`,
  kept as `state.movement`: those legs and breath with no load tier; the shoulder game's),
  `selectSprint(state,length,crouched,healing,aiming,sprint,toggle)`,
  `stepStamina(state,dt,moving,load,limit)` (returns the load tier),
  `recoverStamina(state,dt,moving)`,
  `movementSpeed(state,tier,crouched,healing,aiming,rules,position,zones)`,
  `payRollStamina(state,cost)`, `holdRollStamina(state)`.
  Caller owns the six stamina fields; no copying or save-format changes.
  `PLAYER_MAX_STAMINA` is exported here only.
- `rules/simulation/roll.js` (E8a): `Roll(rules = ROLL_RULES)` (a game rule `dodge`, same keys,
  `PlayerController` passes `rulesOf(map).dodge`; `stamina`: a fixed cost; `dive: { flight, getUp }`:
  a dive, its distance by `diveProgress` within the flight, then lying until `getUp` s before the
  end; `diveLie(elapsed, rules)` 0..1 goes to `pose.lie`, the drawn hit volumes' `prone` shapes from .5
  (`hit-pose-source.js`, `content/combat/drawn-body.js`) and the view's procedural dive
  (`DodgeRollView.dive`); the shoulder game's: no invulnerability. The dive's body leans `dive.lean` rad
  about the hips (`PRONE_PIVOT` m up, `hit-pose.js`) and sinks `dive.sink` m in the rules' pose (`pose.lean`,
  `pose.sink`, read by `anchorMatrix`) as the view's pivot does (the view grounds the skin itself). With
  `dive.fire` she shoots lying: `diveHold(elapsed, rules)` 0..1 brings the gun up over `dive.ready` s once
  down and puts it down as long before `diveRest(rules)` (the get-up less `ready`); `DodgeRoll.proneFire`
  (share > .5; `PlayerController.proneFire`) opens the roll's aim and fire gates (`aim-input.js`,
  `combat-system.js`); `poseBody(..., { lie, dive, gunUp, mount })` (`proneBody`) turns the torso level
  and puts the body's weapon mount at `dive.gun` [up, ahead] m from her feet, in the rules and the drawn
  courier alike (`torsoZ`), moved `dive.gun[2]` m to her side (`torsoSide`, minus = her right); the shoulder game's
  `PRONE.gun` [.25, .15, 0] puts it under her chin in front of the chest, where both arms reach; the chibi state `prone` (`content/anim/chibi-humanoid.js`, param `prone`) holds the gun with the
  carry arms on the roll's body, and the procedural body (`chibi-procedural.js`, `f.prone` = `gunUp`) lies
  her out: legs straight (no duck), chest raised on the elbows, head up and shoulders forward by `PRONE_BODY`, the arm IK's
  elbows down to the ground (`PRONE_BODY.elbows`), the gun's hold in its aim pose (`holdPose`: ads at least
  `gunUp`), the standing hold's waist lean and body turn left out, no footing (`chibi.lying`). The mount
  (`character-weapon-mount.js` `setPose(name, gunUp)`) eases the gun from the roll's carry into the rules'
  hold (`weapon.rulesHold`, kept by the `weapon.update` view event) before the arms reach it. The TPS
  camera's pivot drops `TPS_CAMERA.proneDrop` m by `pose.lie` (`content/camera/tps.js`). She turns to the camera's aim at `dive.turn` and, with
  `dive.hold`, stays at `diveRest` while aiming (`advance(dt, load, limit, hold)`)) owns elapsed/cooldown/plain x/z direction;
  `active/invulnerable`, `tick`, `staminaCost(load,limit)`, `burden(load,limit)`,
  `start(x,z,yaw,flags)` returns cost or false, `commitStart()` follows toss
  presentation, `advance(dt,load,limit)`,
  `move(dt,position,space,crouched,load,limit)` returns `{next,yaw,moved}`,
  `cancel`, `snapshot/restore`. Just dodge: `justDodge()` (an attack the
  invulnerability blocked by `ROLL_RULES.justTo` s, once a roll) counts `justDodged` and returns
  `paid × ROLL_RULES.justRefund` stamina; `DodgeRoll.blocked()` (from `PlayerController.rollBlocked()`:
  `Vitals.onGuarded` for shots and melee, `EnemyPatterns.land` for patterns) refunds it
  (`player-stamina.js refundRollStamina`); `view/combat/just-dodge-view.js` reads the count
  (`content/fx/just-dodge.js`: `simClock.slow`, body flash, cue `justDodge`). `ROLL_RULES`, `rollProgress`, `FLIP_FROM`,
  `DIVE_DISTANCE` are defined here. Timing/ownership: engine-contracts.md E8a.
- `rules/simulation/character-motion.js` `CharacterMotion(x, y, z)` owns plain
  `position {x,y,z}` and the numeric hit/sight `transform { position, rotation }`.
  `place(x,y,z)` updates both positions in place. The transform can then carry
  fallen or seated offsets independently of the feet. `walk(dirX,dirZ,distance,space,radius,height)`
  returns horizontal distance after collision.
- `Character.place(x,y,z)` and `Character.move(dirX,dirZ,distance,radius,height)`
  write motion before publishing position. `RouteFollower` reads the committed
  position to measure waypoint progress. `Character.resolveMove(dx,dz,radius,height)`
  previews the same collision query for crowd yielding before placement.
  Use `actor.place` for teleports so the snapshot and view follow the simulation.
- `rules/game/move-command.js` `readMoveCommand(input)`: `{x,z,sprint}` from
  `isDown` only; Space/KeyC/Escape consumption stays in the controller.
- `engine/contracts/space.js` `MovementSpace`: fresh, nonmutating
  `resolveMove(position,dx,dz,radius,height)` and
  `findStandable(x,z,radius,altitude?,height?)`; flat-floor cases and height thresholds are in
  `engine-contracts.md` E5. Production adapter: WorldQuery (unchanged).
- `rules/game/world-query-rules.js` `actorMovementSpace(world, movement, spawnX, spawnZ)`
  supplies those queries and Navigation's clearance samples. The default
  `{ mode: "ground" }` uses the world directly. Set
  `{ mode: "flying", clearance }` on an enemy profile or actor body profile
  to move in a horizontal plane `clearance` metres above the spawn floor.
  The plane can cross water and low obstacles. Bounds, terrain above that
  plane, and colliders intersecting the body still constrain the route.
- An enemy route's optional `area` (outdoor document `enemySpawn.patrolArea`)
  accepts a round or rotated box area. `restrictMovement(space, area)` adds
  `inMovementArea(x, z)` and `limitGoal(start, point)`. Route following clips
  outside goals at the boundary before applying ordinary navigation clearance.
  A follower made with `crowdArrival` (enemy `profile.crowdArrival`, the
  third-person `everyUnit`) whose last point a crowd mate already stands on
  (within two body radii of it) arrives when it is within four radii
  (`route-follower.js` `CROWD_ARRIVAL`): squads clipped onto one edge no
  longer jitter there. Only
  the first `neighbors.mates` positions count as mates (enemies; the players
  follow them in the AI neighbour list).
  Direct movement and tactical navigation candidates still honor the boundary.
- `tools/simulation/flat-space.js` `FlatSpace({floorY=0,width,depth,colliders=[]})`:
  test/example adapter with rectangular bounds and rotated rectangular walls;
  implements resolveMove/findStandable, plus canStand for fixture validation.

## Interaction

- **Stations** (shelter): records on `map.stations` (`{ id, name, x, z, ...}`),
  found with `nearestContainer(table, position, { reach, floorGap, floorOf, skip })`
  and handled in `rules/game/shelter-zone.js` `ShelterStations.interact`
  (`trial` = rack gun, `throwTrial` = range grenade, `gunbox`, else opens a
  station screen).
- **Containers** (raids, `rules/inventory/containers.js`): one record shape for crates,
  bodies, ground drops and graves: `{ id, name, x, y, z, grid, searched,
  visual?, persist?, mapId? }`. `settleContainer`, `mountPersistent`,
  `unmountPersistent`, `INTERACT_REACH`, `INTERACT_FLOOR_GAP`.
  Landed support packs enter the same F stack through a round `overlapShape`
  query with the shared reach and floor gap. Their horizontal edge is open and
  the height limits are inclusive.

## Actors

`engine/render/actors/rig-file.js` accepts packed binary data and gzip URLs.
An explicit `?gzip` asset import asks `tools/game-bundle.mjs` to emit a
content-hashed gzip file. The reader recognises an already decoded HTTP
response, uses the native stream decoder when available and falls back to
Three's bundled fflate decoder. A normal `.bin` import remains raw.
`loadRigFile` starts the point and texture requests together. Packed hair
metadata is read from the manifest before either request completes.

For data maps that use Three's default `NoColorSpace` setting, call
`loadRawMap(url, { flipY = true, forCanvas = false } = {})` in
`engine/render/staged-prepare.js`. It decodes the image before the first
GPU upload. ImageBitmap takes its vertical orientation at decode time.
Use `flipY: false` for baked glTF light maps and `forCanvas: true` for
images to be cropped in their original pixel coordinates (the rig's
`atlas` list). The owning texture releases its bitmap on disposal.
Without ImageBitmap, the same call uses Three's ordinary texture loader.

Use matching `.json?rig` and `.bin?rig` imports with the same base path
to make a delivery copy. Register an optional face profile by its path
relative to `assets/characters`, without extension, in `content/actors/rig-faces.js`.
The build reads the pair and the profile's optional `topology` JSON from
`tools/rig/` and calls `packWebRig(layout, points, profile?, surfaces?)`.
Each entry of `surfaces` names one part and supplies flat `v`, `n`,
`quads`, optional `uv` and outline width `ow` arrays. Keep positions in
rig metres before fitting. List quad indices in winding order starting at
the desired diagonal. The build splits each ABCD into ABC and ACD. Match
this order on paint patches so they follow the same skin triangles.
Rigid parts keep their original joint. For skinned parts, supply `skin`
with one row per vertex containing one to four alternating bone index and
weight pairs in the original bind pose. Positive weights must sum to one.
To refit an existing seam without replacing the mesh, use `anchors` in
place of a quad surface. Each entry holds an array of coincident vertex
indices (including UV splits), a bind position, a single skin row and,
optionally, a normal and an outline width. To match a different rim
count, `patch: { first, count, indices }` replaces a run of triangles.
`first` and `count` count triangles, and the flat index list addresses
the original vertex slots. Keep both sides of a joint on matching
positions and weights after the face fit.
An optional `relax` uses `relaxRigWeights` on the original part before the
anchors are applied. Leave that part out of the runtime seam passes so
the facing edges keep the same weights as the garment.
The packer keeps the original textures, skeleton, animations and cloth.
Other parts go through `trimRigPatch(mesh, reindex?)` as usual.

The packer generates an optional `contour` index for ink and sun depth on
opaque, single-sided shells with outline widths. Meshoptimizer locks
the borders and all authored moving points and uses .0025 rig metres
of error on the remaining surface. Both passes share the posed skin.
`unpackPoints(data, arrayBuffer)` maps the packed attributes.
For fitted costumes, `dress.headFit` reshapes registered parts and
their outline normals together. Its optional `setback` moves the head
pivot back along rig Z in rig metres after binding, so the outfit, face,
sight references and proxy follow it together. Use `neckFit` only for a
neck without authored transition weights. A surface can specify `shut` as a sparse
map from vertex index to absolute closed-eye XYZ. The packer expands it
once. The loader fits both poses with `fitHead` and reuses the closed
buffer for blink deltas before batching. The signed `wink` uniform closes
one side independently. Its sign selects the side in local X.
A blinking mesh may supply `closedInk` (RGB) for its pale lashes. The
`squeeze` uniform controls its closed-lid shading independently of normal
blinks. The fringe pass uses the actual head heading and view elevation.
Only its marked index prefix can show through hair within 0.12 rig units.

Use `poses[name][vertexIndex]` for other absolute XYZ targets. The
packer stores offsets and `fitRigFace` fits both endpoints before batching.
`bindRigShapes(parts)` returns a per-copy function taking weights by
name, or null for a rigid face. Its position uploads cover only the moving
span of changed parts. Overlapping held shapes are reapplied within the
changed range. Successive updates before the draw share the union of
pending vertex ranges. `dressEyes` drives `grin`, `intent`, `laugh`, `hurt`
and `relief` from gait, shot age, hits, falls and landing. Replicas can
use the existing fire cue when the weapon pose is absent.
Optional `eyes` selects
a pair of mirrored iris `parts` on a dedicated map. `spots` are UV
catchlights, `horizontal` and `vertical` bound the tracking shift, `hurtY`
adds an optional vertical offset on a hit and `focus` sets the lid closure
while aiming. `wince` maps upper-body action names
to eyelid closures on their clip time. The rig samples the same timestamp
for face, clothing, pose fades and footing. `relaxRigWeights(meshes,
{ parts, passes, blend, cutoff }, jointIndices?)` smooths weights only on connected
triangles and welded seams within the listed panels. It normalizes
the retained influences to the authored width. Optional `dress.seams[].joints`
names the rig joints to include. The loader turns these names into a set of
indices. Vertices outside their original influence remain fixed. `hems` names chains
whose tails respond to travel. `strands` couples adjacent cloth strips.
A group can set `own` and override individual chain coefficients via
`spring` (e.g. `st` for stiffness and `dr` for damping).
Between 60 Hz spring steps, `RigActor.update` shifts each chain's current
and previous Verlet positions by the displacement of its posed root.
The skin, drapes and folds follow the pose without adding spring velocity.
`RigActor.update(dt, speed, camera, resample = false, wind = null, time = 0)`
can sample a gust at each fixed step ending at or before `time` (seconds).
Pass `wind.load(t)` in 0–1 and `wind.phase(t)` in radians. The pose owns
the attachment. Length, body and floor constraints run after the gust.

`dress.collarFit` shapes the selected packed `parts` before skinning.
Its `height`, `width` and `front` intervals taper a positive `inset` in
rest rig metres. Both surface and outline normals follow the deformation.
`dress.cuffFit` overrides `sag` and `slide` only on drapes whose bone is
listed in `names`. Each curve maps forearm slope in degrees to drop in
rig metres or a fraction of the original length along the arm. Bones in
`cuffFit.fixed` follow their parents without a drape driver.

`dress.capsuleFit` entries give a named strand collider new endpoints
(`a`, `b` in rest rig metres) and a `radius`, preserving its attached bones.
`dress.contactShade` gives selected bent `parts` a soft shade that follows
a `bone`. Its centre `at` and three positive radii `radius` use rest rig
metres. `tint` multiplies the surface colour under the centre. Each actor
updates one point from its own pose and shares it across those layers.

`batchRigParts(meshes, groups)` takes arrays of compatible piece names.
Only packed meshes with identical drawing policies and attribute layouts
are joined. Indices are rebased, retaining a common through-fringe prefix.
Texture pages and piece groups belong to the appearance descriptor. See
`view/actors/rig-skin.js` for UV bounds and opt-in atlas construction.

### Body and controllers

`rules/actors/character.js` `Character({ profile, headAnchor, team, vitals, ports })`
is the body used by both player and enemies. It owns `motion`, `yaw`, `team`,
`vitals`, `gear`, held `weapon` / `offhand` records (`{ instance, runtime }`
when equipped), `pose`, and `hitPose` built from the body profile's `hitVolumes`
through a hit volume provider (`rules/simulation/hit-volumes.js`
`createHitVolumeSource({ profile, hitVolumes?, transform, pose, crouched? })`,
`bodyProfile.hitProvider`, default `actorCapsules`: the volumes fixed to the
actor's root/torso/head/board anchors; walking does not move them, crouch,
roll, `motion.duck` and a flinch do). A provider takes the same object (the
whole profile, so a later one can read bones from it, e.g. volumes on
simulated bones for a third-person mode; it needs the pose in the
simulation) and returns a HitPoseSource. Character, the worker mirror and
the courier all build theirs through it.
`setPose` calls `poseBody(pose, name, phase, motion)` (`hit-pose.js`): no
walk bob or sway since 2026-11-28. The drawn torso (courier) runs the same
formula on its own copy, so the held gun lost its walk bob too; the drawn
and rules' muzzle matched before as well. A gun's hold pose crouch
(`visual.poses.*.duck`) is look only.
The spawn code supplies its `movementWorld`. `character-actor.js` wires the
body's ports to the controller's actor identity for snapshots and view events.

| Body command | Effect |
|---|---|
| `move(dirX, dirZ, distance, radius, height)` | Moves through the configured movement space and returns the actual horizontal distance. |
| `aim(yaw)` | Sets yaw in radians, updates the numeric hit transform, and publishes the turn. `actor.face(yaw)` also uses this command for placement and forced turns. |
| `fire(weapon?)`, `reload(weapon?)` | Ask the equipped weapon's runtime to act. Pass an explicit weapon record for an offhand or another selected slot. An absent runtime returns `false`. |
| `roll(x, z)` | Requests a roll from the equipped dodge part. Returns `false` when no dodge part is installed. |
| `useItem(kind, source?)` | Passes item use to the combat port, with `source` identifying the selected inventory item when supplied. Without that port, it calls `Vitals.treat`. |
| `setPose(name, phase, motion)`, `signalAnimation(signal, values)` | Sets the numeric hit pose or publishes a one-shot animation signal, respectively. |

`PlayerController` interprets movement, aim and roll input and reads combat
intent with `readCombatInput()`. `CombatSystem` handles equipment, action gating
and timing before forwarding fire, reload and item use to the body. `Enemy` is
the AI controller. Its behavior tree and route follower select movement and
aim, and `EnemyFire` uses the same fire and reload commands after checking
readiness and the firing lane.

### Actor view and skin

`view/actors/courier.js` `createCourier({ appearanceFactory, appearanceContext, bodyProfile, ...options })`
builds the presentation rig (root, torso/head anchors, hit volumes, weapon mount,
weapon stow) and asks the factory for the skin. The skin contract is in
`docs/character-appearance.md`. Returned API: `root, rig, hitVolumes, hitPose,
setPose(name, phase, motion), setWeapon(weapon, drawSeconds), setOffhand(weapon),
setStowed(list), setEquipment(values), refreshAttachments(), hasClip(name),
clipDuration(name), hasAction(action), animate(signal, lead), headBone(), dispose()`.
숨김 courier의 저장된 하위 `matrixWorld`는 낡을 수 있으므로 읽는 쪽이 `updateWorldMatrix`/`getWorldPosition`으로 갱신한다(HitPoseSource는 노드 행렬을 읽지 않는다). `setVisualActive(true)`는 전체를 갱신한다(E8e).

`rules/simulation/hit-pose-source.js` `createActorHitPoseSource(transform, pose, hitVolumes, crouched?)`
creates the body's `HitPoseSource`. Its API includes `origin(out)`, `root(out)`
(root position and XYZ rotation as `{x,y,z,rx,ry,rz}`), `pose`, `count`, `flightCount`,
`isWeakPoint(i)`, `readVolume(i,out)`, `readFlightVolume(i,out)` and `drawn`: the body as it is
drawn (`{ origin, flightCount, readFlightVolume }`, usable wherever the bullet queries take a
source), or null. A volume's `use` is `"aim"` (the cursor), `"flight"` (bullets), `"drawn"`, or
unset: all three. Two more marks are data on any volume: `weakPoint: true` (a hit on it is a
weak point hit: damage, hit mark, number, sound) and `part` (the body part's name, by which
armour is chosen: `"head"` is the helmet's and the fixed table's `head`, unset the body's). A
weak point need not be a head; today's bodies have one, the head (`HEAD`,
`content/combat/standing-body.js`). The standing figures' drawn legs, trunk and head are
`content/combat/drawn-body.js`.
The runtime view binds `model.hitPose` to this source. A standalone courier
can build a source with `createHitPoseSource(model, pose)`. Reads copy numeric
`HitVolumeData` into caller-owned scratch. Anchor matrices (root, torso, head,
board) are computed from the body's numeric transform and pose by
`rules/simulation/hit-pose.js` (W1).
`createCourier({ transform, pose })` binds those records; without one it owns a zeroed
numeric transform and pose. Moving a Three root or calling the drawing-only
`model.setPose` alone does not change hit coordinates. Rules call
`PlayerController.setPose` or `Enemy.poseBody` at the original pose phase;
`DodgeRoll` owns the roll time. Fallen transforms are written by the rules
and copied by the view.
Lifetime and query sites: `engine-contracts.md` S1.

`rules/simulation/weapon-pose.js` (W2) places the held gun as numbers:
`holdPlacement(out, mount, kind, side)` (the mount's hold on the torso,
`bodyProfile.weaponMount` or the default; character-weapon-mount applies it),
`swayHold(out, home, turn, rules, state)` (kick, reload dip, aim raise, shot
shake; `WeaponRuntime.holdHeld` writes `runtime.held`, the view copies it to the
node), `muzzlePoint(out, root, pose, held, muzzle)` (the muzzle's world point;
a cut-out drawn at least once shoots from its picture's gun tip, `boardMuzzle`,
`pose.boardMuzzle`). The gun-space muzzle is data:
`content/actors/weapon-builder-rules.js` `weaponMuzzle(kind)`, which the model's
muzzle node also uses. Enemy shots and the ally-in-line check read
`EnemyFire.muzzle(record, out)`; no weapon node is read.
The local shoulder view can specify `visual.sightRaise` (aim raise fraction)
and `visual.sightReach` (forward metres). `WeaponRuntime.holdAction(firing)`
supplies the same inputs to the visual hold and the firing pose. `sightPitch`
uses the bearing of the aim beam relative to the torso. With the muzzle tip
and mount available, it limits downward rotation to keep long guns clear
of the floor. The targeting ray stays on the selected point.

For a shoulder-view gun, `visual.sight.aperture` locates the rear notch or
optic in the aimed model's local metres. A long gun adds `seat` for the butt
and `comb` for the height halfway along its cheek rest. `slope` is rise per
metre toward the muzzle and `curve` is the extra rise at the ends in metres.
The rest ends 4 cm behind the aperture. `rail` lets the player's equipment
pool prepare a raised notch with `prepareWeaponSight`. Pistols omit the
stock and use `SIGHT_HOLD.pistol` for their pivot. The `brace` value in
`gunPose` eases with ADS and releases during a reload. Hip fire raises the
barrel without seating the stock. Optional `hipLift` raises a low grip in
metres and fades out as the stock seats. On a change of crouch the visible
mount eases to its new height and the chest sway filter starts fresh.
The ordinary hold still applies to
top-down play, paired guns, rolling and mounted players.
For a modelled gun, `createWeaponModel(kind, parts, false, { rack: true })`
reads the optional `visual.model.rackScale` before building the static
training rack's sockets and outline. The held gun keeps its fitted size.

Each `visual.hands.R` or `.L` can give a wrist offset in gun metres
(`palm`), orientation (`aim.fingers`, `aim.palm`) and three local X angles
in radians per finger (`curl`). Optional `thumb.spread` and `thumb.roll`
turn the first thumb joint around local Z and Y. The rotation is
`rest × Z(spread) × X(curl) × Y(roll)`. The same grip blend releases all
three angles. Paired guns mirror spread and roll on the left. A support
hand reads its own fit. An optional `trigger` array adds a small bend
(one angle in radians per index joint) to the resting `curl.Index` during
a shot. The right hand reads `gunPose.shot` and a paired left hand reads
`gunPose.offShot`, both in seconds since the respective gun fired.
The preview's hand fit reserves this travel below full closure.
A bone channel can have no weighted vertices.
The current four-digit hands still use the five-channel template, with
`Third` driving the outer fingertip. Check a skinned view from underneath
when fitting a grip. Wrist error alone cannot show an opposed thumb.

For integrated guns, set `bodyProfile.fixedWeapons` to an ordered array of
`{ muzzle, breech }` pairs in actor-local metres at the shot clip's launch pose.
`rootPoint(out, transform, point)` maps the selected pair to the firing point
and the start of the obstruction check. Each mount uses the equipped weapon's
rules and its own magazine, and accepted shots advance to the next mount.
The rigged appearance attaches flashes using its matching `muzzleBones` array.
Set `bodyProfile.aimHeight` for a body with a different height from the
standing aim plane. When the cursor ray hits an aim volume, the shot targets
that height above the actor's root.

### Toon shading

`engine/render/actors/nilo-toon.js` `niloToon(material, source = null)` turns a
`MeshToonMaterial` into the shared toon shader (characters, weapons, props, world;
`view/actors/sd-toon.js` `celShade(root)` makes the copies of PBR/Lambert
materials and passes the PBR original as `source`). Each light shades the albedo
through a ramp row of `engine/render/actors/toon-ramp.js` (`TOON_RAMP_ROWS`:
lit, a tinted band before the terminator, shallow and deep shadow; stops are
tint x saturation of the albedo, so the shade follows the surface colour).
`material.userData.toonRamp` names the row (default `surface`; `skin` for skin
materials; a GLB material sets it in its extras); `toonRampRow(name)` gives its
texture row and warns about unknown names in development builds. Painted AO
(`aoMap`) lowers the ramp coordinate (once; three's own AO step is dropped).
The standard metal path (`engine/render/actors/toon-metal.js`) uses `source.metalness`
(times the B of its metal-roughness map) and roughness (G): diffuse x
(1 - 0.96 metal), specular colour 0.04 -> albedo, a view-space chrome/gold matcap
(`toon-matcap.js` draws it in code at load, nothing to wait for) and, only when
the source has a normal or roughness map, a two-step cel highlight (metal colour,
white core) from a light fixed up-left of the camera. Ground layers
(`userData.celGround`) keep the plain NiloToon step.

The graphics setting `graphics.sceneStyle` is independent of the quality
preset. New profiles start in `"gouache"`. Loading older settings maps
`graphics.animeRealism` false to `"classic"` and true to `"anime"`.
`applyGraphicsSettings()` updates the shared `gouache`, `sunbreak` and
`animeRealism` flags from `engine/core/scene-look.js`. All are false in
classic mode. The painted path (`gouache`) is active in both `"gouache"` and
`"sunbreak"`. The additional `sunbreak` flag selects the latter's lighting.
Reuse the uniform objects in scene material hooks so a switch reaches the
current meshes, their shadow casters, the rig and the sky together.
For the field palette, blades and painted shore only, set
`material.userData.fieldStyle` and include `PAINT_STYLE` or `REALISM_STYLE`
where the uniform is declared. `setFieldStyle(material, painted)` selects
the prelinked `REED_PAINT` variant for both painted styles. Selecting
either of the other looks restores the shared uniforms. Warm both programs under the current
lights, including after enabling or disabling shadows in the options menu.

Gouache uses the same world-space colours and sunlight for the meadow
and the grass growing there. On non-face toon surfaces, `toonSunVisibility`
holds the first directional light's shadow after cloud attenuation. Read it
after lighting, before `<opaque_fragment>`. It defaults to 1 without shadows.
`MEADOW_LIGHT` blends by daylight and grass coverage so roads, stone and
water keep their own lighting. Grass biases the existing shadow coordinate
towards its roots. No second shadow lookup is needed.

`applyWorldDetails` enables canopy shadows on placed, cuttable trunks in
gouache. The crown's colour and depth passes share the same branch shape
and filled leaf centres. Only the near colour pass shifts the leaf UVs with
`shaderTime`. Keep the shadow cutout stationary for the cached sun view.
See the
[field comparisons](level-design/tps-field-reference.md#과슈로-그린-들판-2026-12-31).

The web style `"sunbreak"` (비 갠 하늘) adds a world-space light fan,
cloud crests and wet soil in existing draws. `engine/render/sunbreak.js`
contains the lighting and palette without importing Three. Pass the same
palette to `paperSwatches` and `paintAir`. Decode hex colours from sRGB once.
All shader arithmetic uses linear RGB. Use metres, positive Y up and XZ
on the ground. The unit view ray points away from the eye, the sun vector
towards the light. `skySunset.x` is daylight from zero to one. Use the same
cloud density texture, repeat addressing, wind offsets and threshold for
the sky and the mirror. `cloudSky(styles, CLEARING)` returns full coverage
for the new sky because the mirror stores its difference from the clear sky
even in gaps between clouds. `riverPaint(RAIN_WATER)` changes the colour
and reflection weight before foam. `RAIN_GROUND` uses the soil mask, slope,
contact and existing noise. Its shallow pools reflect a gradient and solar
highlight. The river alone has the bank profile and moving cloud detail.

The [paint exporter](porting/paint.md) reads the same atmosphere
(`engine/render/sky-paint.js`), ground lighting and display transforms
(`surface-light.js`) and wind (`grass-wind.js`) as the renderer. Keep the
data and formulas free of scene objects. `cloudPixels()` returns the noise
bytes. `cloudLevel(data, cover, scale, spread)` chooses the density threshold.
`cloudSlide(out, current, seconds)` updates the two UV offsets. The host
creates the sampler and shares it across the sky, water and meadow.

`engine/render/actors/toon-tints.js` defines the diffuse ramps and the
lookup used by the non-metallic grove. `rampBytes(rows)` generates linear
RGBA8 texels in row order. RGB multiplies the pigment, alpha stores half
the saturation. Bind with bilinear filtering and clamp at the edges.
`toon-ramp.js` wraps the complete data as a shared texture. The standalone
materials use only the `surface` row at v=0.5. `rampCoordinate` and
`RAMP_SHADE` supply the shared GLSL. Grass and terrain use their own light
response and do not sample the ramp.

`engine/render/water/shore-grid.js` exports
`sampleShore(height, [x0, x1, z0, z1], options)`. The result contains
`values` in world metres, `nx`, `nz`, `step` and `base`. The first sample
is half a cell from the minimum XZ corner. Store `values - base` as
binary16. Restore `base` before subtracting from surface Y. The renderer
owns the resulting texture and its lifetime.

In anime mode a material with `userData.toonFoliage` takes
transmitted sunlight. The face, vertex-face, fixed-light and skin shaders
retain their original ramps. Other lit surfaces combine diffuse sky and
sunlight. `toon-metal.js` exports `SURFACE_REFLECTION` for exposed metal,
coated panels and glass. Insert the chunk after the lights have supplied
irradiance and the material has supplied `toonM`, `toonR` and `toonF0`.
The shared `cloudField().texture` keeps cloud coverage and shape in RG.
BA contain independent grain for nearby surfaces. Packed surfaces with a smooth finish
sample the shared moving cloud bank along the reflected direction, using the
same layer height and horizon bend as the sky. The factory glass uses the
existing weathering sample for a treeline proxy and recessed light strips.
Neither draws a second view of the scene.

With this style enabled, call `setFlashLights(flashes, eye)` from
`engine/render/actors/nilo-toon.js` with the current blast records and
camera position before drawing. Two uniform slots hold the strongest
nearby bursts for 0.32 s by default. Optional `afterglow` sets a broader
light's duration in seconds (0.40 s for a heavy fireball) with a slower
fade. An empty list clears both slots. These lights
do not cast shadows. Ground materials read linear data from
`field_relief.webp` (see [asset sources](asset-sources.md)).

#### Daylight passes

The medium preset sets `settings.graphics.bloom` to `null`, which enables
bloom only for `"anime"`. Explicit booleans take precedence, including settings
saved before this option existed. Low sets false and high sets true.
When both this style and bloom are enabled, `BloomPipeline.daylight` uses
the main colour and depth before the FX layer. It reuses the bright and
two vertical blur targets in four fullscreen draws. RGB stores highlights,
alpha carries contact shading and the sun visibility mask. The projected
direction comes from `setFogSky`. Turning away or disabling the sky clears it.
The canvas path shares one depth copy with effects. SMAA reads the frame's
depth directly. Switching off bloom releases both uses of these targets.

`setFogSky(air)` accepts an optional `air.haze` (default 0). The dome,
surface shaders and projected ground effects share it through `fogSky.w`.
For matching CPU estimates, pass the height-adjusted depth and the same
coefficient to `fogAmount(depth, near, far, haze)`.

`RenderSystem.applyWorldDetails(root)` updates grass density on loading and
live settings changes. Only classic mode shows the static environment
outline batches. Actor outlines and their live instances remain separate.

Set `userData.toonGrain` before calling `niloToon` to add a matte surface
in local coordinates. The value from 0 to 1 controls the weave. A model's
named finish can specify `{ grain: 1 }` for cloth without requesting a
packed metal atlas or an extra UV channel. The value participates in
`lookKey` so materials with different weave strengths batch separately.

The ramp row and metal values are uniforms, not part of the program key: niloToon
writes them to `material.userData.lookKey`, and code that groups materials by
look (`engine/core/static-batch.js`, `engine/core/skinned-merge.js`) keys on it.
Program variants: plain, plain+AO, metal with or without highlight and with or
without its maps on the colour/normal UV set.
For a packed surface set `source.userData.packedSurface` and supply a
linear `normalMap`. RG hold tangent normal XY, B roughness and A metalness.
The shader reconstructs positive Z and samples these channels together.
Its specular term uses an analytic sky and ground reflection with a
cel highlight. The optional `glazedInDark` mask reads the colour map
before damage tint. Dark blue texels are smooth glass and neutral black
texels are rough seals. The `coated` ramp is the cool shade row.
`view/world/machine-finish.js` builds a shared atlas at load, stores its
coordinates in normalized unsigned short `uv2` and leaves the base UVs
alone. Each panel uses the dominant geometric normal for projection.
Faces sharing indices across a bend use a continuous oblique projection
on that connected component. Apply this before `celShade` and preserve
the attribute on merges. Rigid and instanced parts share the atlas and
use separate materials for their shader variants.
`AmbientField.attachContact(root, width, depth = width)` shares the foot shadow
geometry and material. Attach the chassis disc after the static scene look
so that the shared material still batches with the crowd.
Additional options come from `material.userData` (a GLB material's extras, copied
by `view/actors/chibi-skins.js`) and part of the program key and `lookKey`
(`-fixed`, `-face`, `-vface`): `toonFixedLight` gives the albedo through the ramp at the
lights' mean coordinate, whatever the lights' and the sky's colour and strength
(the grey common body); `toonFace` lights a face as ZZZ does: light and normal
flattened to the world-horizontal plane and the ramp cut to two tones, so the
model's head primitive carries a smooth head's normals (an ellipsoid's, baked by
`tools/common-body/build.py`) and the eye dent and cheek draw no shading.
`toonFace: "vertex"` does so only where the mesh's `_TOONFACE` attribute (float
scalar, 1 on the face) is set, so one mesh and one draw call hold the face and
the rest (the elf soldiers).

A `toonFixedLight` material without `toonFace` can set `toonScatter` and
supply `_SCATTER` (normalized unsigned bytes, four per vertex, imported as
`_scatter`). Red and green weight the skin and hair response. Blue and
alpha store the undeformed cheek coordinates, with 0.5 at the face centre
and 0.125 per radius. Place the cheek centres at ±2 horizontal radii.
Use zero coordinates outside the face. The shader offsets this pigment
along the view ray in the skin's bind frame. Reflections follow the
surface normal. This adds no transparent layer or separate draw. The
program key ends in `-scatter`. See `tools/props/canoa-surface.mjs`.

A face takes no sun shadow from its own wearer (helmet, brim, hair, visor, arms,
gun); a roof, a tree or a wall shades all of it with one value, which runs from
lit to shade while the head crosses the edge. That rule is its own GLSL piece,
`engine/render/actors/face-light.js`, for any character shader: `FACE_LIT` (the two
tones), `FACE_OPEN` (vertex stage: how open the head's centre is to the sun; define
`FACE_LIVE_SHADOW(at)` before it and put the `faceOpenUniforms` objects themselves
into the shader's uniforms) and `faceCentre(geometry, mark)`. It reads the still
world's depth that the static shadow cache hands over (`setFaceWorldShade`) and the
live shadow map from 1.2 m toward the sun. In `niloToon` the centre is
`userData.toonFaceAt` (rest pose). In a GLB, put the same `[x,y,z]` in the material extras of a face and its cheek layers so they share shadow coverage. `chibi-skins.js` otherwise estimates the centre from the lit vertices. Bake lighting normals separately from the geometric normals used to inset cheek pigment. Ramp
row `plain`: the skin row's steps without colour, for an unpainted body.
`FACE_OPEN_LIVE` is `FACE_OPEN` on three's live shadow map and `TO_SUN` the way to its sun:
used by the toon shader and by a rig actor's face (`rig-shaders.js`). One point's part of it,
`wornOpen(at, toLight)` (the same two reads, no disc), is what a rig actor's other parts take
per pixel (`FACE_OPEN_LIVE_FRAGMENT`, for a fragment stage with `<shadowmap_pars_fragment>`):
no shadow of her own hair, clothes or what she holds on her; her own still cast on the ground.

In TPS, `engine/render/sun-shadow.js` fades directional shadow occlusion
over the outer part of a 36 m half-width sun map. `sunShadowWeight` uses
the live matrix to measure distance from the ground focus in light space.
The fade spans 0.61–0.98 of that half-width (about 22–35 m). Outside it,
the shader skips PCF. Faces use the same weight at the wearer before offset
sampling. The centre follows the viewed actor or cinematic anchor.
Top-down keeps its 22 m half-width without this fade.
A rig actor's file (`engine/render/actors/rig-actor.js` `loadRigFile`) may be packed:
`tools/rig/pack-rig.mjs <in.json> <out.json>` moves each mesh's per-point arrays and index
into `<out>.bin` (the JSON's `buffers`; a mesh's `packed` key -> [type, byte offset, length],
`widths` key -> numbers a point). `rig-file.js` reads either form (`flat`, `widthOf`,
`pointCount`, `unpackRig`); Uros's 20 MB JSON ships as 53 KB + 12 MB.
Before packing it sets the line width (`ow`) of every open sheet edge that has another sheet of its kind (`k`)
within 2 cm behind it (along -normal) to 0: hair strands laid over hair draw no line of their own (`hideCoveredEdges`).
A rig actor's lines are every character's (`outline.js`): it marks each lined part
`userData.ownHull` and calls `attachOutlines` on its group. Such a mesh's twin is drawn from its own
vertices (no clustering) with its `outlineSmooth` (the common averaged normals; a rig's hair part keeps its own), scaled per
vertex by an `outlineScale` attribute if the geometry has one (a rig's `ow`), placed as the mesh places its
vertices (`placedAs`, which also turns `outlineSmooth`), and moved along the eye's sight line by
`userData.lineSight` (`{ metres, pars, uniforms }`, GLSL over the placed vertex `at`; `rig-shaders.js`
`lineBehind`, `overSight`). `new RigActor(data, maps, { light, lineLook, floorGap })`: `lineLook: "crayon"` gives
its lined parts' materials `userData.lineLook` and the crayon band's inner half (`crayonInside`). The optional `floorGap` sets the
minimum skin clearance in rig metres (default 0.01). A game dress can convert its
sole clearance from world metres using the actor scale. Pose the group before
sampling its height relative to the root, including the frame of a placement.
Each rig has its own `actor.flashAt.value` vector. Its first three components
give the warm light's world position and the last component its strength
(0 off, 1 full). The dressed appearance samples the brighter visible muzzle
in `beforeDraw` after weapon events and clears the value when neither hand
is firing. This adds no scene lights or draws.

### Actor animation

`riggedAppearance` accepts an array for a trigger with variants (for example
one fire clip per barrel). The `actor.animation` event selects it with `variant`.
For an authored aerial fall, the held fall cue can set `drop: { height, landAt }`.
These specify the clip's reference drop in metres and its landing time in seconds.
Set `bodyProfile.deathPose.drop` to include `dropHeight` from the actor to
its landing root in the fall event.

Skin bones are posed through their quaternions only
(`poseByQuaternion(bone)`, `engine/core/scene-matrices.js`): Three no longer
keeps their `rotation` Euler in step (writing `rotation` still sets the
quaternion); each quaternion write marks the skeleton posed, so its flat form
(the actor crowd, Scene rendering below) is worked out again. A pose keeps the
gameplay anchors (root, torso, head, board) fresh; the held gun's nodes wait
for the frame's scene update, and their readers refresh them
(`getWorldPosition`, `refreshWorld`). Arm bones' world matrices are not
refreshed by the arm IK (it reads its joints from `posed.chain`); readers of
a hand refresh it (`refreshWorld(hand, true)`).

Bodies other than the player are posed through the update-rate LOD,
`new UpdateRate(rows).due(state, distanceSq, time, key, subkey)`
(`engine/game/update-rate.js`): at most `hz` times per second by distance
(rows `{ within, hz }`), each owner on its own offset in the cycle, a changed
key (pose name, clip) at once. The game keeps the rows (content/actors/pose-rate.js):
the game rules' `poseRates` names the raid's rows (`shipped` by default; the shoulder
game's `shoulder`: every rule tick out to 60 m, because its camera looks along the
ground at far bodies); the graphics option `animationLod` (off by default, not in
the menu until the user approves how it looks) picks `far`, which slows bodies past
6 m to 30 poses a second and past 12 m to 15.

The `actor.pose` event carries stance, gait phase and `motion.moveSpeed` (m/s),
plus optional local `direction { x, z }` and weapon and hand layers. `actor.roll`
carries the roll progress input separately so the existing roll pivot and
weapon placement can sample it. `rules/simulation/animation-signals.js`
publishes ordered `actor.animation` triggers for `fire`, `melee`, `knock` and `fall`.
For `melee`, `lead` is the time to contact in seconds. Player triggers also carry
`kind` (fist or weapon ID). Co-op forwards the start once between snapshots.
The local action and guest pose use the same timing. `melee.strike` names
the attacking player and carries `contact` to the party. Only a hit briefly
checks the attacker's arms. Neither the clock nor the next attack shifts.
Both `melee.strike` and `enemy.melee` mark the contact frame even on a miss
and draw no strike effect.
Enemy falls also carry the body roll and the profile's choice of animated or laid-down fall.

`view/actors/actor-animator.js` `ActorAnimator` resolves timed `motion.action` through the
appearance's `animationClips` table, and starts one-shots through its
`animationTriggers` table. A trigger can supply `clip` and `impactAt` (seconds
into the clip), `hold` to keep the last frame, or `recoil` to record shot time.
The animator reads one-shot lengths from the appearance's `clipDuration(name)`
and samples against absolute time. The appearance applies clips with its own
rig or sprites. Signals with no mapping are ignored.
A player body profile can supply `animationDurations` keyed by action for
simulation-timed playback. The default timings are baked from Butter's clips.

On an armed upper-body action with `holdInHand`, an appearance can supply
`heldReactions[action]` with pitch, lean, twist, nod and tilt in radians.
`ActorAnimator.pose(motion, held)` evaluates this sway on the action clock
before the arms solve. The gun keeps its normal mount and the clip stays
available to the same actor unarmed. The sway does not move simulation anchors.
An entry with `reload: true` keeps the hold during a live reload if the GLB
provides `visual.reloadSeat`, the magazine base relative to the firing grip
in gun space (metres). The support hand follows that point on the posed
model, with its usual palm offset. Other actions, preview clips without a
running reload, and models without that fit retain the authored clip and hand carry.

`view/actors/rigged-appearance.js` `riggedAppearance({ url, bodyProfile, poses,
triggers, muzzleBone })` creates an enemy appearance that uses its GLB's own
bones and clips. `poses` maps stances to loops (`walk` uses gait phase), and
`triggers` maps actor signals to one-shots. The model supplies its bind pose
when no clip is mapped. `deathPose: { animated: true, floorOffset }` lets a
held `fall` clip finish before the usual fade. `muzzleBone` optionally carries
the flash through recoil. Author `hitVolumes` on the shared body profile and
set `radius`, `height` and `eyeHeight` for movement clearance and sight height.

Butter's skin (`view/actors/butter-appearance.js`) adds `hasClip`, `clipDuration`,
`handBone(side)`, `headBone()`, `followMatrix(boneName, out)` and reads these
`motion` fields: resolved `clip, clipTime, clipUpper` (sample a clip, optionally upper body),
`holdInHand` (gun stays in the right hand), `carryWeapon` (roll), `toss`,
`gunPose { ads, kick }`, `duck`, `flinch`, the hit sway's `swayPitch, swayLean, swayTwist, swayNod, swayTilt`
(rad, `rules/combat/hit-sway.js`), `direction` (gait blend), `ground`.

`createChibiAppearance(context, look)` shares that pose/IK path across skins.
`look` supplies `url, name, idleArmSplay` and optional `armDrop, armSwing,
scale, offset` (visual wrapper scale and model-local translation, before scale).
Gameplay anchors and weapon mounts remain owned by `createCourier`.
While a chibi ragdoll flies, rests or rises, its skinned meshes and outlines use
the posed hip displacement for frustum culling. Bind the ragdoll after the
wrapper and skin world matrices are current. Reset restores the original bounds.
The actor root and dropped items do not move with a fatal throw.
During the fall and spectator shots the third-person camera keeps the existing
sun shadow box on its anchor, since the inactive actor no longer tracks the sun.
The default player is the common body (`assets/common-body.glb`, made by
`python -X utf8 tools/common-body/build.py` then `node tools/common-body/lod.mjs`
(the game meshes: the head's 86k-triangle shape source reduced to 16k, and a far
level of body and head; the fade's range is in the file, GLB `extras.lodRange`,
which `preloadSkin` uses when the look gives none): the user's base body on Butter's
bone names with her clips; look `COMMON`). `?butter=old` selects Butter's own
model and `?butter=kit` the Charakuru comparison skin for this page load,
including production builds; it is not saved. All use `BUTTER_ACTOR_PROFILE`.
A look's data: `idleArmSplay`, `armDrop` (the model's A-pose), `stowBack` (how
far hair keeps a slung gun off the back, `weapon-stow.js`).
Regenerate its asset with `node tools/butter/import-kit.mjs [review.vrm] [output.glb]`.
The importer keeps mesh/texture bytes and rebases humanoid joints and inverse
bind matrices, then retargets every current Butter clip. Runtime shading is the
shared cel shader; VRM MToon and spring physics are not evaluated.

`combat.playAction(action, seconds, { full, hold, until, snap })` queues a
timed action (priority: throw > reload > action > heal, `actionPose()`).

#### Pose frame order (contract)

One actor's pose in a frame runs in this order; the steps lean on it, so a
replacement (the engine animation module) takes step 4's place and keeps
the rest where they are.

1. Rules: `Character.setPose(name, phase, motion)` writes the hit pose
   numbers (`poseBody(pose, name, phase, motion)`,
   `rules/simulation/hit-pose.js`; the rules' whole pose step) and publishes
   `actor.pose`; the roll writes them in `DodgeRoll.pose`. The player poses in
   `CombatSystem.posePlayer`, before the frame's weapon step. In third person,
   `HeldWeapon.publishHold(ads)` publishes the gun transform, moving parts and
   reload state first so the hands see the same shot age as the weapon.
2. View event delivery (`view/game/view-events.js`, the update rate for
   others) calls `courier.setPose` (`view/actors/courier.js`), which first
   resolves `motion.action` to a clip (`ActorAnimator.pose`) and drops an
   ended hand clip's fields (`snapFiringHold`).
3. `mount.setPose(name)`, then the logical torso and head nodes from the same
   `poseBody` on a drawn copy. The held gun hangs on that torso. `resumeHold`
   blends back from a carried clip or draw before the arms reach for it.
   In shoulder view the destination tracks the latest `weapon.rulesHold`.
   `createHoldTransition` eases abrupt crouch and magazine-cancel changes
   in actor space. A shot immediately takes its sampled orientation.
4. `appearance.setPose(name, phase, motion, held, offhand)`: the skin. A
   chibi skin (`butter-appearance.js`, on the engine animation module since
   plan cards A4a and A4b: `chibi-pose.js`): one-shot cue sample, then all in
   a pose buffer. Each frame
   `select(name, motion, t)` fills the parameters and runs the state graph once
   (the seconds since the last select its `dt`: `source.time` is the time in the state)
   (`content/anim/chibi-humanoid.js` `SOURCES`: its "*" transitions a
   priority list, the last unconditional, so a state put in front by data
   takes over while its condition holds, `chibi-sources.test.mjs`; each
   state says what it plays, layer by layer: `loop` a clip through masks
   (`loop.held`, `HELD_STANCE`: with a gun in hand whose hold gives no
   `bodyTurn` of its own, one frame of the pack's aiming clip by the gun's
   hands through mask `stance` instead of the loop, crossfaded; not under an
   upper-body clip; `aim: true` = only while aiming or just after a shot,
   eased over the loop by `AIM_STANCE`; `HELD_TURN`: the upper body's turn to a held gun by its hands while that stance is not on (procedural `bodyTurn`); `FINGERS`: the finger bones of a skin that has them (`<Thumb|Index|Middle|Ring|Third><1-3>_<L|R>`, the common body) curled about their own X between the open hand and the grip / support shapes (`chibi-procedural.js` `curl`), `palm`: the wrist's stand-off from the gun's point, and `aim`: the hand's own turn on the gun (where its fingers start to and the way out of its palm, the gun's space; `chibi-hands.js`); a gun's own fit of each hand (`visual.hands { R, L: { palm, curl, aim } }` from `content/weapon-holds.js`, made by the hold preview's hand fit `tools/editor/hold-hands.js` `fitHands`, `window.__reedlineHold.fitHands()`) wins over these, and all of it turns with the pose's move on the model; `CARRY`: the held gun and the hand
   targets ride the chest's motion, `carryHold`),
   `gait` the four-way node through its own mask, `arms` the arm layer,
   `carry` or `roll`, `body` the procedural body's inputs, `stand` or `roll`
   (the roll's duck, tuck, reach, plant), `fullBody`, `fadeKey`; a state whose clips the model
   lacks is left out of that model's graph at load), then `compute(...)`: rest,
   the state's loop and gait, the procedural turns in their order
   (`chibi-procedural.js`, every weight in `STANCE`), the state's arm layer:
   carry is the gun's hold (`weapon-hold-poses.js` on the engine weapon hold
   node, compiled with the gun). A draw from a visible sling or holster
   uses the existing hand-carry fade for `hold.drawSupport`. The free hand
   joins the grip as it comes forward. A direct hold or shot restores the
   normal support weight. Arm IK and the gun's shot kick follow
   (`chibi-arms.js`; the gun's data says what the off hand rides,
   `visual.support.follow`, and
   which kick it plays, `visual.kick` → the skin's `KICKS`: it
   first takes the last kick off the gun, `undoHandKick`; the bones are
   written before the kick reads the hand) or the arms hanging, roll the
   roll's hands (`ROLL_HANDS`), an upper-body clip; then the
   output fade from the last shown output, akimbo re-IK, the output kept for
   the next fade, then the rider pose or ground contact. At a window with
   a sighted gun, `ride(rider, atWindow)` uses the hold's pitch to lean
   over the sill. `replant(pose, weapon, offhand, brace, carry, atWindow)`
   fits the support hand and sight with the waist and neck. The elbows
   follow the grip on low hip shots. The simulation keeps the seat anchor
   and shot origin. On foot, `footing.ground(floor, now)` in `chibi-footing.js`
   returns the vertical offset in world metres for the dress. Using `FOOTING`, the hips come down to the lower
   foot, each foot goes to the ground under it by leg IK with the knee kept forward,
   turns with the ground's slope (over a step's edge it lies flat on the higher tread instead),
   and its toe and heel are kept over the ground; only a
   skin given the ground's height, `model.setFloor((x, z) => y)` — the player's view
   (traversal.js) and the enemy views (system-view.js) give it — and not in a
   full-body clip or a ragdoll; the sole's toe and heel come off the skin once,
   chibi-soles.js. The buffer is written to the bones once (two exceptions:
   a hugged long gun's frame writes it three times, at rest and after the output fade
   to read the chest, chibi-hug.js, then at the end; the one-handed kick reads
   the hand off the bones, so chibi-arms.js writes them before it). A shot works the
   gun's `visual.stroke` part (the shotgun's pump) back and forth
   (`weapon-runtime.js`, the `weapon.update` replay).
   The full-body state (`fullClip`: `fullBody: { mask }`, arms `hug`, body
   `tail`) plays the motion's clip from rest (`chibi-pose.js` `fullBody`),
   a long gun the clip carries hugged to the chest (`chibi-hug.js`, `HUG`;
   the chest and wrists follow the blended pose), the tail over it; a
   clip held on its last frame (the fall, `beforeDraw`) is sampled once and
   then copied.
   After grounding, a skin with `look.aim` fits the eye to the gun's axis
   and replants both wrists. The eye and cheek are head-pivot offsets in
   rest metres. `cant` is in radians, `relief` and `pistolRelief` are the
   preferred distances to the rear notch. The fit turns joints without
   changing limb lengths. `dress.press` selects the meshes and falloff radii
   for local cheek compression. The surface, outline and depth pass share
   the same deformed vertices and per-actor uniforms. A same-tick shot can
   request `RigActor.update(dt, speed, camera, true)` to resample the driving
   skeleton without advancing cloth twice.
5. `followHand` moves guns carried, tossed or held by a clip. Each hand's
   carry node keeps its offset and the source for the return over `HOLD_FADE`.
6. `stow.update()`: slung and holstered guns follow their bones.
7. Matrices: the gameplay anchors (the whole tree on the first pose or for a
   skin without `deferVisualMatrixFlush`).
8. An accepted shot calls `snapFiringHold`. It ends any carried hand clip,
   sets the sampled firing transform and yaw, then resamples the arms.
   `HeldWeapon.update(dt, sampled)` advances the weapon clock. The runtime
   already sampled in step 1 skips the second publication. A newly equipped
   gun, a top-down gun or an autonomous shooter publishes on update.
9. The draw: a held fall clip's `root.userData.beforeDraw` poses again, then
   the scene's matrix walk flushes the bones.

With the profiler open (F9; detail sections, not timed in the always-on
hitch record), it splits the event's time (`view/actors/pose-sections.js`
`POSE_SECTIONS`): `뷰: actor.pose ›` 스킨 자세, rest 리셋·출력 저장·뼈 쓰기, 클립 샘플,
걸음 4방향, 무기 hold, 절차 회전, 팔 IK·반동, 크로스페이드,
행렬 갱신 (refreshWorld), 손 따라가기, 멘 무기, 행렬 갱신 (courier).
Matrix refreshes the pose asks for go through `poseRefresh`.
A gun's model carries its hold record and node (`weapon-hold-poses.js` `prepareHold`, `weapon.holdState`, `weapon.holdNode`; `weapon.hold` points at the record while held, null when let go; letting go is `releaseHoldPose` only, which also restarts the node; a tool editing poses in place calls `holdPosesChanged`) and its kick record (`clip-layer.js` `prepareHandKick`, `model.handKick`: `live` while a kick lasts, `reset()`/`apply()` do nothing otherwise), both made with the model (`createWeaponModel`, with its `reloadPose`): those records are not made mid-raid any more. The skins' pose on the engine nodes (A4a) allocates about a third of what the old path did (heap sampling, sawmill, 30 enemies ringed, the player moving, swapping, firing, reloading, rolling: the skin's stance 2,668 → 851 KB/s; the rest is the full-body clips, matrix refreshes and the courier, cards A4b and after). The engine's flat math is fed typed arrays only (THREE matrices' elements copied in first: a math function given both kinds of array lost its optimised element access and boxed every number; posed-skeleton.js writeWorld, instanced-skin.js, chibi-arms.js). A gun put away under a kick takes the kick off with it (`courier.setWeapon`, `undoHandKick(old, true)`); a pooled gun's kick is forgotten (`stopHandKick`); a hold written back over a kicked gun (the mount's `hold` and roll pose, a roll's end, a carried clip's hand, `snapFiringHold` on a shot) marks the kick off it (`handKickOverwritten`), so the next undo takes nothing off. A gun's carried entry and its last hand matrix are made with it too (`stowEntry`, `stowFrom`).

#### Animation module core (`engine/anim/`, plan card A2)

The engine's animation core: numbers in, a pose buffer out, no three objects
and no AnimationMixer. The chibi skins (Butter, the elves, the figures) pose on
it since cards A4a and A4b (view/actors/chibi-pose.js, the full-body clips too); its steps are three r187's arithmetic in three's
order, and the unit tests compare them with three and with the chibi rig
space bit for bit (`tools/tests/anim-core.test.mjs`, `anim-ik.test.mjs`,
`anim-ik-glb.test.mjs`). Every fraction a call takes (a time, a phase, an
angle, a target) comes as `(array, offset)`, the way an actor's numbers sit
in its `ACTOR_ROW`: V8 boxes a fractional number passed into a call it does
not inline (16 bytes), never one read from a typed array.

| Entry | Use |
|---|---|
| `pose-buffer.js` `new PoseBuffer(count)` | One pose: per bone `q` (x, y, z, w) and `p` (local position), Float64Array. `copy(from)`, `copyBone(i, from)`, `setRotation`, `setPosition`, `slerpBone(i, to, ts, at)`, `readBones(bones)` / `writeBones(bones)` (rig order). |
| `rig.js` `new Rig({ names, parents, rest, scales?, base?, sides? })`, `rigFromBones(bones, top, { sides })` | A model's skeleton: names, parents (-1: under the rig node), `order` (parents first), its own copy of the rest pose, scales (fixed; uniform and positive to a relative 1e-4, `engine/lib/math/scalar.js` `uniformScale`, the chibi rig space's rule too, or an error), `base` (the rig node's place in model space: `matrix`, `q`; `top` is model space), `mirror[i]` (the other side's bone by the `sides` suffixes, e.g. `["_L", "_R"]`; a sided bone without its pair is an error). Make one per model file and keep it: clip sets are shared per (clips, rig). `index(name)` (-1 when the model has no such bone: it drops out). `mask({ include, exclude, weights, positionWeights, positions })` → `{ q, p, pullQ, pullP, rest }`: per-bone rotation and position weights, 0 left alone, 1 written, between = written then pulled toward rest by 1 - w (the chibi spine and head: half a clip's rotation, all of its moves). |
| `clip-set.js` `createClipSet(clips, rig)`, `sampleClip(clip, input, at, pose, mask?)`, `MIRROR` | Clips as samplers on rig bones, built once per (clips, rig) and shared; on a rig with sides each clip also as `"<name>:mirror"` (each track on `rig.mirror`'s bone, flipped across the body). `set.get(name)` → `{ name, duration, tracks: [{ bone, rotation, interpolant }] }`. `sampleClip` writes the clip at time `input[at]` (the caller clamps or wraps) through a mask. (`view/actors/chibi-clip-tracks.js`, the old bone-object form, is used only by tests now; deleted in A9.) |
| `nodes/hand-carry.js` `createHandCarry()` (A4b) | A thing carried by a hand through a clip, the courier's followHand arithmetic to the bit (three r187 order): `capture(hand, item, rootInverse)` keeps the item's place on the hand and on the body; `carry(hand, toss, main, parentInverse)` → `out` (position 0..2, rotation 3..6, scale 7..9 under the parent): on the hand, or on a toss (`toss.s` 0..1) thrown to where the hand will be, spinning in whole turns and blending back onto the live grip from `CATCH`; `keep(at)` (position 0..2, rotation 3..6) / `startFade(start, seconds)` / `fadeFrom(matrix, start, seconds)` the ease's start, `ease(now)` its smoothstep weight (-1: done), `blend(e, at)` in place, `cancelFade()`, `stop()` (no ease, no toss), `reset()`. Numbers only (matrices as 16; `lib/math/affine.js` `elementsInto(out, matrix)` copies a three matrix in). `fade`, `offsetReady`, `launchReady` (read). |
| `track-sampler.js` `trackSampler(track, rotation)` | A keyframe track's value = the track's own interpolant (linear, rotations by slerpFlat, or step; cubic spline falls back to three's), without its allocation: `sample(input, at)`, `evaluate(t)`. |
| `state-machine.js` `createStateMachine({ initial, states, transitions })` | A state graph as data: states `{ name, ... }` (the caller reads its source off them), transitions `{ from: name | [names] | "*", to, when }` and no other key (an error), `when` a JS function `(params, instance)` or `null` written out for always; a transition after an unconditional one in a state's list is an error when the graph is made (it could never run). `graph.instance()` per actor: `update(params, dt?, at?)` (dt a typed array; a plain number is an error) takes the first true transition out of the current state, as written (`when` left out: always); one to the current state keeps it, so "*" transitions are a priority list (a state added in front holds while its condition does, no flip-flop); at most one change a frame (`dt[at]` seconds added to `time` otherwise); `state`, `current`, `previous`, `changed`, `time`, `reset()`. Two states are never evaluated together. Instances are one class (shared code for every actor and graph; the chibi graph about 30 ns an update in Node, `anim-core`). |
| `nodes/cardinal4.js` `createCardinal4(rig, { sideCadence = 1.6, mask, absolutePhase = false })` | Four-way gait (`sampleGait`'s formula): `evaluate(out, forward, back, left, right, input, phaseAt, dxAt, dzAt, mask?)` (a mask per evaluate, a state's own, else the node's; one node per actor keeps one cycle across gait states) folds the direction clips in that order, each slerped in by w / (sum so far), at one cycle point; the cycle accumulates `0 < step < 1` phase steps (sideways up to `sideCadence` faster) and drops larger or backward ones, so it depends on how often it runs: one node per actor, every evaluated frame. With `absolutePhase` the input angle already includes cadence and the clip offset, so a walk can resume the run on the same foot even after a skipped update. `cycle`, `reset()`. False (nothing written) without a clip and weight. |
| `rig-ops.js` `createRigOps(rig)` | Model-space bone math on a pose buffer: `rotate(pose, i, input, at)` (axis `input[at..at+2]`, angle `input[at+3]`, premultiplied in the parent's frame: the chibi procedural turns, order matters), `modelRotation` / `modelPosition(pose, i, out, o)` (i = -1: the base; positions from the pose's current locals; a bone's chain matrix is kept while its locals and its parent's are unchanged, as the flat skeleton's `chain`). |
| `ik.js` `createTwoBoneIK(ops)` | `chain({ upper, lower, end })` (null when the model lacks a bone), `reach(pose, chain, input, at, assist?)` (target `input[at..at+2]`, pole `input[at+3..at+5]`): the end on the target as far as the bones reach (d ≤ l1 + l2 - 0.002), the elbow bent toward the pole, from the pose's current joints; each bone takes the shortest arc onto its joint: reachArm to the bit (`anim-ik-glb.test.mjs`: every golden frame of butter.glb and taida.glb). The optional `assist = { pivot, limit, bend }` allows a parent joint index to rotate by up to `limit` radians when the required extension exceeds the fraction `1 - bend` of the two lengths. The shortest arc keeps a bone's incoming twist and can flip a forearm that must swing nearly half a turn; the fix is on hold (plan, 보류: 팔뚝 비틀림). Two golden recordings' arms side by side: `node tools/anim/golden-arms.mjs <dir> <dir>`. |
| `nodes/weapon-hold.js` `compileHoldPoses(visual.poses, { linger, rate, aimAt, keys })`, `createWeaponHold()` (plan card A3) | A held gun's hold as numbers, `weapon-hold-poses.js` holdPose's arithmetic to the bit (`anim-hold.test.mjs`): pose choice (the aim pose while aiming past `aimAt` or `linger` s after a shot, the move pose while walking, else the still pose; `keys` names them in the data), easing on the simulation clock (`rate` /s, a step of at most 0.1 s; a new shot or a first hold snaps). The game's numbers: `content/actors/hold-ease.js` `HOLD_EASE` (the skins read the same). Compiled once per gun kind (null: one fixed hold; a copy: data edited live is compiled again). `hold.evaluate(poses, input, at)`: `input[at]` ads, `+1` seconds since the shot (Infinity: none), `+2` walking 0/1, `+3` simulation seconds, `+4..6` grip point, `+7..9` support point, `+10` the gun's body turn; `hold.out` `[0]` body turn, `[1]` duck, `[2]` lean, `[3]` support 0..1, `[4..6]` grip (firing hand target), `[7..9]` support point (off hand target), `[10..25]` the model's move on the gun's node (T(place) R(turn XYZ) T(-grip): the caller lays it on the model slot), `[26..28]` place, `[29..31]` turn. `hold.release()`: the next hold starts afresh. |
| `nodes/hand-kick.js` `createHandKick()` | The one-handed shot kick carried by the hand (the old `kickWithHand`'s matrix to the bit; laid on the gun by `clip-layer.js` `layHandKick`): `kick.solve(parent, po, handAfter, ao, handBefore, bo, grip, go)` → `kick.matrix`, the gun's move in its parent's space: the hand's move, keeping only the lift (pitch about the grip, Euler YXZ x) and the up/back push. |
| `clip-set.js` `layerClipDelta(clip, input, at, pose, mask)` | A clip at time `input[at]` laid over the pose as its change since its first frame, on the mask's bones' rotations (rotation × first⁻¹ × now; the pistol kick over the arm IK). |
| `sockets.js` `socketPoint(out, o, point, po, node, no, toModel, to)` | A socket (a point on a held thing's node: the hold's grip and support points, a GLB's Grip_R / Grip_L) in the IK's model space: through its node's world matrix, then world to model. The view supplies the matrices. |
| `output-fade.js` `createOutputFade(count, seconds = 0.15)` | The last step, after IK and kick: `source(clock, at, a, b?, c?)` (a changed key after the first frame holds the kept output), `apply(pose, clock, at, duration = seconds)` (blend from the held output over the specified seconds using `clock[at]`), `keep(pose)` (after the steps that follow the fade), `keepRotation(pose, i)` (save a later adjustment to joint i's local rotation for the next change before calling `source`, preserving positions, other joints and any active fade), `reset()`, `active`. |
| `ragdoll-rig.js` `createRagdollRig(rig, ops, spec, { scale, top })` | A rig's ragdoll plan (`spec`: `up`, `forward`, `friction`, `restitution`, `linearDamping`, `angularDamping`, `parts: [{ bone, parent, density, shape: { capsule: { to, radius, extend } } or { sphere: { reach, radius } }, joint: { cone: { forward, side, turn } } or { hinge: { bend: "forward"/"back", max } } }]`; sizes at the rig's height, `top` the model's top) → `{ plan, count, bones, part(boneName), capture(pose, world16, frames), apply(pose, frames, inverse16) }`. `plan` goes to `PhysicsRagdolls.reserve`; `capture` puts each part's world frame (7 numbers) from a pose, `apply` writes the parts' bones back into a pose (parents first; the root part's place through the model's inverse world matrix). Chibi spec: `content/anim/chibi-ragdoll.js`. |
| `pose-math.js` | The flat quaternion / vector arithmetic: `qMultiply`, `qNormalize`, `qSlerp(q, o, b, bo, ts, to)`, `qFromAxisAngle(out, o, a, ao)`, `qFromUnitVectors(out, o, f, fo, t, to)`, `qFromBasis`, `vApplyQuat`, `vApplyMatrix`, `vNormalize`. `qFromEulerXYZ`. Matrices: `engine/lib/math/affine.js` `composeAffine(out, at, p, po, q, qo, s, so)`, `multiplyAffine` (also the flat skeleton's and the instanced skin's), `multiply4`, `invert4`, `translation4`, `rotationX4`, `decomposeAffine(m, mo, p, po, q, qo, s, so)`, `elementsInto(out, matrix)` (three's Matrix4 arithmetic). |

Measured (Node, after warm-up, fractional inputs; `anim-core`, `anim-ik`, `anim-hold`), the engine nodes only (not yet the skins' path, above):
clip sampling, the gait node, the state graph, the output fade, slerpBone,
rotate, model positions and rotations, reach, the weapon hold, the hand kick, the kick layer and socket points allocate nothing per call (under 0.5 bytes, one-off warm-up included),
on a 10-bone rig and a 60-bone one alike.

### Other actor parts

| Entry | Use |
|---|---|
| `rules/actors/dodge-roll.js` `DodgeRoll` | Presentation and placement around owned `state: Roll`; `start(x, z)`, `cancel()`, `invulnerable`, `toss` (gun toss, `ROLL_TOSS.chance`). Numeric fields are read/written through `state`, never a compatibility façade. |
| `view/actors/weapon-stow.js` `STOW_PLACES`, `createWeaponStow` | Back slings and hip holsters following Chest/Hips bones. Set `traits.holster` to `waist` for a horizontal carry across the Hips that hides while seated, independent of slot. |
| `view/actors/character-weapon-mount.js` | Torso hold, akimbo spread, `hold(weapon)`. |
| `view/actors/weapon-models.js` `createWeaponModel(kind, parts, reserve, options)` | Uses the GLB or a family builder in `view/actors/weapon-builders.js`. Enemy profiles can select a different builder through `weaponLook` in options. It supplies the visual parts and grip points, keeps the original weapon's muzzle and uses a distinct cache entry. Attachments use `updateWeaponAttachments(model, parts)`. |
| GLB guns and holds | `visual.size` (of the builders' own metres; `content/actors/weapon-builder-rules.js`): a built gun (no `visual.model`) has its parts, moving groups, grips and muzzle (`weaponMuzzle`) by it (`builtSize(kind)`), and any gun its attachments and suppressor length (`mountSize(kind)`; a GLB gun's own size is `visual.model.scale`). `visual.aimRaise` (a hold row's `aimRaise`; `aimRaise(kind)`, 1 without): the share of the aim's raise (`swayHold`, 0.1 m up and 0.12 m forward) the held gun takes — 0 for a gun kept at the shoulder aimed or not. `visual.model` (`content/weapons.js`) draws a GLB through `buildModelGun`: the model in a slot at `at` × `scale`, firing hand `grip` (default `at`), support hand `support`, `muzzle`, and on a long gun `stock` (the butt's end; the model's `stockPoint`: NaN on a GLB gun without one, null on a built gun; a GLB `Stock` socket when the data has none), all metres on the held gun's node. Hands, one order whatever loads first: the data's `grip` / `support` (a saved hold in `weapon-holds.js`, else the definition) win; a hand the data leaves out takes the GLB's empty node `Grip_R` / `Grip_L` (a socket, read by `view/world/model-props.js`) when the slot fills (`userData.modelSlot.filled(sockets)`, now or on load), and the model's origin until then. The model carries `modelSlot` and `bodyTurn` (`visual.bodyTurn`, rad, minus = to the holder's right; the skin turns the upper body by it — spine and chest share it, `STANCE.spineTurn`; hips and legs stay on the aim — and the neck/head back to the aim), and the pose reads both off it. Poses: `visual.poses = { stand, move, aim }` (`view/actors/weapon-hold-poses.js` `holdPose(weapon, motion, walk)`, called by the skin; `releaseHoldPose(weapon)` puts the model back as built on stow, pool take and full-body clips): aim while aiming or 0.6 s after a shot (a new shot snaps to it, so the drawn muzzle is the rules'), move while walking, else stand, eased on `simClock.time` (the simulated seconds; the off hand eases with it); each `{ at, turn, bodyTurn, support, duck, lean }` — the firing grip's place on the node and the gun's turn about it (aim: the gun's own hold, so the rules' muzzle is the aim pose's), the body turn, whether the off hand holds `support` (false: it hangs), crouch 0..1 and waist lean; poses ease into each other. Needs a GLB gun (its model slot); a gun without poses keeps one hold. Holds are fitted in the editor's hold preview and kept in `content/weapon-holds.js` (`bodyTurn, scale, at, grip, support, stock, muzzle`, and `elbows` `{ L, R }` — each arm IK's pole while it holds the gun, the skin's model space, so an arm goes round the stock instead of through it; a side left out keeps the skin's `LIMBS` pole — per kind), which `weapons.js` lays over the definitions (any weapon, a pack's too; model fields only on GLB guns; a row for a missing weapon is skipped with a warning). The preview saves only into the file it read from the connected folder, changing its own row. |
| `engine/ui/actors/name-label.js` `createNameLabel(text, { height, color, row, reserve })` | Camera-facing tag (Pretendard). `sprite.userData.setText(text)` redraws only on change in the original texture. Pass a longest expected string as `reserve` for labels that change width. `userData.dispose()` releases the texture. |
| `view/actors/wearables.js` | `createHelmet`, `createCarrier`, `createBackpack`. |

### Enemies

Field enemy factions: one data file per faction in `content/maps/mapgen/factions/<id>.js` (`machine`: HD1 Cyborgs, `swarm`: HD1 Bugs, `psionic`: HD1 Illuminate), listed by id in `FIELD_FACTIONS` (`factions/index.js`; `FIELD_FACTION` = `"machine"`, the default). Shape: `{ id, roles, siteRoles, patrols: { members, variants? }, reinforcement: { members, delay?, height?, descent?, ... }, crossings?: { interval, members } }`. `roles` maps unit id to profile; a member is `{ role, profile }`, where `role` is the AI archetype it walks with (`ARCHETYPES`, guard when unknown) and `profile` one of `roles`. `siteRoles` names the unit for each site slot (`scav`, `guard`, `marksman`, `foreman`). `randomField(seed, shape, faction)` / `randomFieldDocument(seed, tries, options, faction)` (and the `field-random` factory's `create({ seed, faction })`) build the field with that faction: `fieldCombat(faction)` (`content/maps/mapgen/field-combat.js`) turns it into `enemyRules.roles` (site slot -> profile), `patrolWaves.members`, `patrolWaves.reinforcement` (delay 1, height 12, descent .75 unless the faction gives them) and `patrolWaves.oppositeCrossings` (only when the faction has `crossings`); the document records `faction`. Extra squad data (`variants`, `pool`, difficulty levels) is kept for later and not read yet.

Grey placeholder models: one format, `content/actors/grey-models.js` (format in its header: parts of box, sphere, cylinder, cone, octahedron, torus; optional eye, hit ellipsoid, fixed weapons, fall pose, walk bob, swinging parts; `drawn`: the body as drawn for exact-bullet games, a trunk and a head that is a weak point, while the one ellipsoid stays what the top-down games aim at and hit). Each faction keeps its models in `content/actors/grey-<faction>.js` and joins `GREY_MODELS` there; `GREY_BODIES` goes into `ENEMY_BODIES` and `greyAppearances(GREY_MODELS, ENEMY_BODIES)` (`view/actors/grey-appearance.js`) into `ENEMY_APPEARANCES`. A profile's `appearance` names the model.

`content/ai/archetypes.js` `ARCHETYPES[role]`: data only. Common fields: `name, health,
weapon, vision, combatVision, fov, notice, patrol, chase, range, tactic, critChance,
armorProtection, helmetProtection, named, movement, abilities, appearance`. Training
targets: `inert, immortal, regenDelay, regenPerSecond, dpsReset` (DPS and
total readouts under the feet). `rules/ai/enemy.js` `Enemy`: `takeDamage(raw, head,
penetration, armorless)`, `updateInert(dt)`, `transition(state, reason)`.
Decisions are behaviour trees: `engine/behavior.js` `runBehavior(node, ctx, leaves)`
with `{ seq }`, `{ sel }`, `{ leaf, args }` nodes.

`vision` and `combatVision` set the quiet and combat sight distances in metres.
`sight3d: true` makes heights count: sight is a cone and a distance in space (a calm
unit looks level, give or take 30 degrees) and a `pulse` reaches 2 m up and down;
without it nothing more than 4 m above or below the eyes is seen.
Combat uses `vision` when `combatVision` is omitted. Both use the existing
`fov` angle rule. Starting or continuing gunfire requires current sight of
the target, checked again on firing updates between decisions.

`map.enemyRules` layers `profile` defaults and `roles[role]` over the archetype,
followed by the spawn's profile. `profile.rangeAttack` starts attacks between
`minRange` and `range`. With `requireVisualContact`, an actor confirms a target
through its own cone and exposure or a visual alarm report. Sound and damage
supply investigation clues. With `rangeOnlyAfterContact`, a confirmed actor
uses live range to start another attack against that player. Solid geometry
still blocks its attacks. A visual flare requires the caller's own sight.
A running burst keeps going if the target leaves range. Profiles using only
`requireVisualContact` still need sight throughout the burst.

In third person, `profile.trace.lastKnown` lets guards cross their patrol
boundary to reach the last observation or an incoming shot's origin.
The squad's `reported` point outranks a near miss. A hit or report keeps
combat memory for at least the walk to that point at the slower of the
unit's patrol and combat speeds. Seeing the target again restores ordinary
nine-second memory. When sight breaks,
the unit finishes any committed shot or running burst, searches and returns.
With `enemyRules.squads.leader: false`, the AI indexes each mob once and
updates membership on spawn and despawn. Each mob picks a fresh sighting or
an accepted sound to investigate. A report carries the observed position.
Sight and firing checks stay local to each member. A hostile hit on any member
alerts the mob to the firing position or blast centre, even when armour stops
the hit or the victim falls. After a hit out of sight the mob shares the
longest remaining approach time once. Memory then counts down until there
is fresh evidence. A confirmed player hit without an origin can call for
support at the impact point. Sound alone can only start an investigation.
Other mobs' members can hear the impact within 12 m or witness it within 20 m.
Only those witnesses receive the bearing. They cannot relay a report or
request a drop on the strength of it.

A `burst` uses `rounds` or `duration`, with optional `damage`, `spread` (maximum
yaw deviation in degrees), and a projectile `blast`. `lockAim` fixes the
direction at the first shot while keeping per-shot spread.
`shotInterval` overrides the weapon interval in seconds. Enemy guns take
their defaults from `enemyRules.weaponRules`, independently of player rules.
An optional `windup` in seconds prepares each burst without a warning cue once
the target is in range and `cooldown` has elapsed. Cooldown starts after the burst.
`moveDuringCooldown` lets a confirmed pursuer advance between attacks.
`projectileSpeed` overrides the burst's projectile speed in metres per second.
An optional `projectileLook` on a burst or a gun selects its visual at
`tracer.begin`. The view keeps it until the next launch in that slot. Movement
and impact events do not repeat it. Speed and appearance leave `reach`,
the straight flight path and the configured impact `blast` independent.
Games that set `ballistics.tracer.shells` preload the `stubCrayon` and
`cannaShell` meshes. Both share the existing tracer slots and hide the
streak. The face points at the target. The mesh includes the short flickering
exhaust, so it draws in the same batch. Only the blast plays on impact.
`TracerEffects.trail(tail, along, distance, moved, spacing = .24, limit = 10)`
samples the exhaust path in metres. Both shells and aircraft rockets share
the 384-slot `ROCKET_SMOKE` emitter. Repeated positions add no smoke, and
each update emits at most `limit` puffs per trail.
`settle` fixes a burst's point of aim that many seconds before its first shot, and
`hurt: { seconds, spread }` multiplies `spread` for so long after the enemy was hit.
`reach` lets rounds fly farther than the `range` at which aiming begins.
With `sight: true`, a visible target may cross the outer range boundary
during windup while still within `reach`. The minimum remains in force.
`standoff` is how near `moveDuringCooldown` walks.
`aimTurn: { rate, within }` (`rules/combat/gun-turn.js`) gives a burst's gun its own turn: it follows
the player at `rate` degrees a second, prepares only once within `within` degrees, and fires
along its own line. On a body with `turret: [x, z]` (the upright axis; a grey model's parts marked
`turret: true` hang from it) the gun turns apart from the hull: its bearing is `enemy.viewYaw`, which
is where it sees and which reaches the view as the pose's `gunYaw`; another body holds the gun's
line while it prepares and fires. The `profile` shape of a skin accepts
`[points, width, taper, bevelSegments]` (`view/actors/weapon-model-parts.js`).
Leave the last value out for two bevel segments, or use zero for a cut edge.
A grey skin can specify its own `turret: [x, z]` for
the visible bearing, gun, flash and warning. The body profile still supplies the
firing line and hit volumes. On `tracer.begin`, `mount` identifies the firing turret's
actor. A third-person turret turns toward a hit or ricochet without needing
to see the shooter first. With `enemyRules.targetEquipment`, an enemy picks
the nearest visible living player in firing or melee range, including riders.
If none qualifies, it picks the nearest visible player, unoccupied call-in
vehicle or deployed sentry. Each candidate must clear its own sight check.
The attack retains its minimum range and an already committed shot or swing
keeps its target. A destroyed, stowed or carried body drops out of the list.
Equipment uses the same pursuit and firing rules as an occupant, with
the aim point at the centre of the body. Only a sighted player can start a flare.
The view samples its muzzle once, then joins the streak to the simulated
flight at the first visible tip. The muzzle can move afterwards without dragging
the streak. On `tracer.end`, a light blast (`look: "impact"`) against a solid
object keeps the hit and its point but clears the tracer's `impact` flag.
The blast supplies the flash and sparks. Actor and shield reactions stay intact.
`tell: true` shows the red star at the muzzle through the windup
(`enemy.aimTell` over 0 to 1, `view/combat/melee-cues.js`); `glow: "<name>"` heats the barrel instead
(a `BARREL_GLOWS` look in `content/combat/barrel-glows.js`, drawn on the barrel back from the muzzle
point, depth-tested, by `view/fx/barrel-glow.js`), and the gun keeps following through it. With `commit: true` a windup once begun ends in its
shot though the player leaves `range` or sight meanwhile (no ability takes the turn either); only the unit's
fall or the fight's end stops it. For units that allow live tracing,
`profile.trace: { force, reach }` is how far (m) a unit that fights keeps after a player it lost from sight
(25 and 35 when left out, `TRACE` in `rules/ai/enemy/perception.js`). `profile.turnRate` (radians a second)
limits how fast a body turns (3.8 when left out), and such a body slows down until it has turned.
A projectile `blast` triggers on impact or at flight reach. A `throw` with
`fuse` measures its fuse and cooldown from release. With `fuseAfterLanding` the fuse starts on landing
and cooldown starts on explosion. `backOff` steers a thrower outside its
minimum range. TPS shieldbearers, signallers and cannoneers close for melee
instead. A `melee` row's `reach` starts the windup. After `delay` seconds,
`enemy-fire.js` checks the solid trace and impact sphere (`radius` and
`centerDistance` along the committed heading), then applies `damage`.
`duration` spans windup and recovery. `knock` pushes a survivor in metres,
while `knockdown` holds one down in place for the given seconds.
A `ram` explodes at its destination or against a solid. `profile.fallBlast`
schedules an explosion when a foe falls, with an optional delay in seconds.
`profile.constitution: { health, decay, acting, woundedSpeed }`
(`rules/ai/enemy-constitution.js`) is a second pool after health: the
killing blow's overkill comes off it. An `acting` unit fights on with the
pool as its health at `woundedSpeed` and falls when it is gone (bleeding
`decay` per second; negative regrows). Otherwise it falls at once and its
`fallBlast` waits until the pool burns down at `decay` (immediate when the
blow overkilled the whole pool); that replaces the blast's `delay`.
A dash (`rules/combat/enemy-lunge.js`) runs for up to `dashTime` seconds.
`lockAim` fixes the point on the first warning. The field drone commits
within 8 m, waits 0.7 s and dives at 16 m/s even if the target leaves range
or another player steps closer. Other dashes acquire the point at launch,
or follow the target with `steer`. `selfDestruct` blows the attacker up
where it ends. Other dashes use `strike` and then `cooldown`.
With `turn` (degrees a second; needs `steer`) it can turn no faster than that: it runs past a
target that stepped aside, `overshoot` metres (3), strikes nothing and stands for
`stagger` seconds, as after running into a solid. The `lunge` ability takes the same three.
With `diveRadius` (metres from the housing centre), a locked flying attacker
leads the target once using its horizontal velocity, windup and flight time.
It flies straight through the predicted point. Each step checks the nose and
underside against solids and the path of the housing against on-foot bodies.
Only contact triggers `selfDestruct` and the optional positional `impactCue`.
A clear miss at `dashTime` releases the attacker without a blast.
A `kind: "melee"` attack with `range` (blade reach), `unarmed` and a `melee` row starts no ranged attack: a melee-only unit that closes in and strikes with its own delay and duration (field `machine` sawers). `unarmed` skips gun setup and
`combatSpeed` overrides the combat movement speed. A flying actor with
`movement.terrainFollowing` takes its clearance from the floor along its
route: `true` over the floor under each point, `{ slope, reach }` over the
floor's envelope that never climbs or sinks faster than `slope` metres a metre,
looking `reach` metres round (`rules/game/world-query-rules.js flightEnvelope`), so it flies up
before a hill or bank instead of being set to each step's floor. `enemyRules.alarmRadius` sends the existing alarm's player report to
living AI inside the sphere and lets responding guards pursue beyond their
patrol area while in combat. With `enemyRules.profile.requireVisualContact`,
the sender must see the player. With `rangeOnlyAfterContact`, receivers
acquire the player named by the report.

A `rangeAttack` of kind `melee` (no ranged part; set `range: 0` and give `melee`)
closes to melee reach and strikes. A kind `keep` has no attack: the actor holds
between `minRange` and `range`, backing off with `backOff`.
`combat.status` (`rules/combat/status-effects.js`) runs timed effects on any
actor: `apply(target, { kind, damage, seconds, slow, confuse }, source)`. One
of each kind runs and a new one restarts it. `damage` per second goes through
the pipeline as damage over time, `slow` sets `statusMobility` (player and
enemy movement), `confuse` sets `statusConfused` (reversed walking input). An
attack's melee row and a burst take an optional `status`; a melee row's or
its attack's `armorPiercing` reaches the strike.
`profile.shield: { health, regen, regenDelay }` (`rules/ai/enemy-shield.js`) layers
an energy shield over health and armor. A hit that lands while it holds is
absorbed whole, and it refills at `regen` per second after `regenDelay` seconds
without a hit. It sits on the enemy as `enemy.shield` and takes hits at the
same gate in `DamagePipeline.apply` as the player's Holtzman field.

`rules/ai/enemy-abilities.js` creates one part per `profile.abilities` entry.
Parts run during the existing combat action phase. `update(dt, enemy)` can
claim that attack turn, and optional `interrupt()` handles a hit reaction.
The built-in `{ kind: "signal", initialDelay, cooldown, windup, radius }`
uses the existing alarm and whistle. Older profiles can still use
`special: "signal"`. Boss sequences continue to use the attack-pattern part.
Setting `reinforcement: true` uses the shared signal allowance.
With `enemyRules.squads.placedSignals`,
the initial groups and incoming patrols share the same `PatrolAlarm` checks.
Groups unloaded by a drop cannot call in another drop. Visual calls require a
player in sight within `range` (m, flat) throughout the windup (15 m for 2 s
in third person). With `squads.hurt`, an attacked mob can also start one
windup per engagement from its captured attack point, beyond visual range.
Only one living member can signal at a time. A fall or stagger cancels its
attempt. The drop receives that point and no player reference. Both paths use
the same alarm cooldown and rearm distance. Further kinds:
`pulse` (a strike around the unit once a seen target is within `minRange`-`range`:
`windup`, `recovery`, `cooldown`, `radius`, `damage`, `knockdown`, `status`,
`sight`), `lunge` (a leap or charge as the committed motion: `speed`, `time`,
`steer`, `stopAt`, `cooldown`, optional `strike` row landing ahead of it,
`recovery`), `cloak` (`enemy.cloaked` hides it from players' sight:
`reveal` "combat" / "attack" / "never", `near` metres from a player at which it shows
anyway, `regen` health per second while hidden)
and `blink` (a teleport `minRange`-`range` metres away `when` "hurt" or a player
is `near`; `cooldown`, `failCooldown`). Parts may add `tick(dt, enemy)`, run
every frame in any state. For a `rangeAttack` unit a claiming part pauses the
attack between bursts. The patrol scheduler sends the flare view
event and schedules the drop.

`map.weaponRules.guns[kind]` overrides the player's weapon row for a raid.
Supported fields include `damage`, `cycle`, `capacity`, `reload`, `range`,
`tacticalReload` for a loaded magazine, and `firstShellReload` for an empty
per-shell weapon, `trigger`, `pellets`, `blast`, and for the "tier" armour
model and hit stagger `tier` (armour penetration) and `stagger` (the third-person game's rows:
`content/combat/tps-weapons.js` `TPS_GUNS` over the field's by `withGunRows`;
its grenade `TPS_GRENADE` in `grenadeRules`, whose `tier`/`stagger` every
blast hit carries). `scatter: { base, max, grow, fan?, recoverAfterCycles?, recover? }`
supplies angular spread and an optional fixed pellet fan in degrees.
Recovery starts after `recoverAfterCycles` firing cycles (default 2) and removes
`recover` × `grow` per cycle (default multiplier 0.6). For TPS guns with positive
`grow`, the delay is one cycle clamped to 0.12–0.30 s. Recovery from maximum
to base then takes 0.30 s.

`map.armorRules: { model, player: { default }, ... }` picks a game's armour
model for actor hits (`ARMOR_MODELS` in `rules/simulation/armor.js`; the
damage pipeline asks it for `{ flat, share }`: subtracted, multiplied).
NPC values come from `profile.armor`. Both tables accept fixed `head`,
`body`, `front`, and `rear` values. A plate is any other key: a number for
`front`/`rear` covers that half, `{ value, arc, facing }` covers `arc`
degrees in all, centred `facing` degrees off the front (positive to the
left); the strongest covering plate wins (`plateAt`). Anatomical contact
takes precedence over plates, then `default` (zero when omitted)
(`armorAt(profile, target, hit)`).
- `model: "hd1"` (the top-down co-op game): the value is subtracted;
  `armorPiercing: true` in a weapon row reduces it by 15 with a floor of zero.
- `model: "tier"` (the third-person game, Helldivers 2's): values are tiers
  1-6 (1 or none: no armour). The hit's penetration `tier` (`hit.tier`, Helldivers 2's
  scale: a weapon row's, a blast's or a call's `tier`; `armorRules.tier` when it names none: enemy rounds and
  blows) above it lands whole, equal lands `armorRules.equal` of it, below it
  bounces (`tierShare(armor, pierce, equal)`).
A fully blocked hit is a ricochet: the round's tracer breaks as on a wall
(`view/combat/tracer-effects.js`) and the word "도탄" shows over it unless
`armorRules.bounce: "impact"`. Other maps use Duckov equipment armor, and
critical credit is independent of the armor model.

`profile.partHealth: { <hit location>: health }` (`rules/simulation/part-health.js`
`partSpent`): a part with its own health (a fatal head, the hit volume's `part`).
What lands there after armour comes off it as well as the body's health; when
it runs out the damage pipeline deals the body the rest and the unit falls; the
hit's own damage (its number, `hit.damage`) stays what it landed, not the rest.
`null` for none (a squad member's row is spread over its archetype slot's
profile, `mapEnemyProfile`, so a missing key would take that one's).

A game rule `hitStagger: { seconds }` turns on hit stagger
(`rules/combat/hit-stagger.js` `staggerOnHit`, from `DamagePipeline.apply`):
a landed hit whose `stagger` (weapon row, blast) is at or over the enemy's
`profile.staggerAt` holds it `seconds` as a knocked enemy is held
(`enemy.forced = staggered(dir, seconds)`, `rules/simulation/knock.js`; not
down), which breaks off its attack and windup (`EnemyFire` interrupts every
held enemy). Each hit is weighed alone (a shotgun pellet by pellet), another
stagger starts the time again, and a knocked-down enemy stays down.
`staggerAt: null` (or none): never. Its flinch pose spans the stagger.
`step: { distance, seconds, most }` also pushes a staggered enemy back along
the round's way, `distance × min(stagger / staggerAt, most) / profile.mass`
m over `seconds` (the forced push: walls stop it).

`hitStagger.sway` turns on the hit sway (`rules/combat/hit-sway.js`
`HitSway`, made per enemy by `AISystem` from the rule, `enemy.sway`; kicked
by `DamagePipeline.apply` on every landed hit with a `stagger`; stepped by
`enemy.swayStep(dt)` each frame, knocked or frozen too): a damped spring
(`springStep`, `frequency` Hz, `damping` under 1) per angle, kicked the way
the round went in the body's frame: `swayPitch` back, `swayLean` to its
right, `swayTwist` its right shoulder back (by where it landed off the
middle), `swayNod`/`swayTilt` the head's (`parts.body`/`parts.head`: the
share each takes by the part hit). The first swing peaks at
`kick × size` (`size`: `stagger / staggerAt`, or `/ reference` for a unit
that never staggers, to `most / kick`; × `twitch` under the threshold;
`/ profile.mass`), every angle held to `most`. A game with the sway draws
no flinch (`motion.flinch` 0). The angles travel as pose scalars
(`SWAY_KEYS`, `ACTOR_ROW.swayPitch…swayTilt`, the co-op snapshot too) and the
skins lay them over what they play: the chibi rig on spine, chest and head
(`content/anim/chibi-humanoid.js` `SWAY`; an empty hand on the twist's side
swings back), the grey models all but the legs about the hips (or the
ground: a tank rocks; `model.sway`), a rigged model (the drones) whole about
its origin. No hit volume moves with it.

`map.supportCalls` adds entries from `content/calls.js` to the existing call
menu. A `delivery` cast dispatches a pooled pod and `packs` through the raid's
shared delivery store (`dispatch(call, at, from)`: `from`, where its beacon was
thrown from (`grenades` keep each throw's `from`, `onBeaconCall(kind, at, from)`,
`SupportCalls.cast(kind, at, from)`), turns the pod by `cargo.yaw` so its front,
+z with the doors, faces it, its packs laid across that front; none or under
.5 m: yaw 0. The view turns the pod, its packs' way out and the reinforcement
shot by it. Reinforcement pods face the player who threw the beacon.
A squad wipe has no thrower. `activationIncludesCast` measures `callSeconds` from
the beacon settling to arrival. The packs expire after `lifetime`. Collect
them through the normal interaction key to add up to each equipped gun's
`packRounds` and `maxReserve`, and fill consumables to the call's `restock` limits.

At touchdown `delivery.impact` goes through `Grenades.explode` once. In games
with exact ballistics, `impact.vertical` also checks the drop axis against
the enemy's current bullet volumes. A contact on a large hull counts as a
direct hit even if the hull centre is outside the 0.5 m footprint. The same
damage and armour rules apply once, with the struck part and `tier` 6.
Live teammates in the footprint take the hit. Riders remain down until
their doors open. Loose supply packs have no impact.

A `cover` cast uses `cover: { size: { w, d, height }, capacity }` to reserve
dynamic collider records and sandbag models before the raid. It places the
ordinary `cover` record at the beacon and starts the cooldown on deployment.
Destroyed slots are reused first, followed by the oldest deployed slot when
the pool fills. `map.unlimitedSupport` skips timers for calls marked
`allowUnlimited`. The map's value can be overridden with `?unlimitedSupport=0|1`.

A `cover.sentry` (one path with a vehicle's sentry: see Sentries below) uses
the pooled shell and cover path. Its `search`, `minRange` and `range` govern
targeting, `at` is its pivot, and `elevation: { min, max, flightTime }`
aims an indirect shot at the target's floor within those elevation limits.
`ammo` limits launches per deployment. The slot is released once it has fired
its last shell. Shells in flight still resolve. A `cover.breakable.wreck` with
a `blast` emits the same one-shot effects as a wrecked enemy at zero HP.
It deals no further damage. A shell playing the same sound supplies it once.
With `hold` and `tint`, the deployed model's `collapse(true)` folds the original
parts into a charred wreck. Reusing the slot cancels the fade and restores
the mount with `collapse(false)` before aiming it.
Expiry and ammunition exhaustion use `CoverSystem.disable` without effects.

On the deployed mortar, `aimPivot` turns above the stationary feet. Its
`elevationPivot` carries the tube and `muzzle` socket. `recoil(k)` moves both
detail levels and the socket up to 0.055 m back along the bore and stores
`recoilAmount` (0–1). The shell leaves the muzzle before recoil. The model and `lobVelocity` share the trunnion and bore dimensions in `content/combat/mortar.js`.
`cover.load(id, count)` starts the loader on target acquisition. The
Canoa mortar loads one round. Zero cancels a pending load when no target remains.
`cover.aim(id, yaw, elevation, fired)` updates orientation during aiming
and sets `fired` to true only on release. The view calls `load(count)`
and `fire()` from those events. `animate(dt)` advances the crew pose.
Both crew members turn with the mount. Only the tube tilts. The crew GLB shares
geometry, materials and samplers for `Idle`, `Look`, `Fire`, `Burst` and
`Dead` plus `Single`, `Salute` and `Finish`. Each copy owns its pose and clock.
`Single` seats the shell at source frame 35 and waits for the release
event at frame 86 before recoiling. Optional `volley` schedules extra
rounds about the first impact point. The public loadout leaves it unset.
`Look` layers the eyes over
three idle cycles. The gunner uses the 65 player joints and 22 additional
joints for the face and accessories. Each glove uses the thumb, index,
middle and ring chains. The pinky chain retains the player bind pose.
The view advances the rig between network snapshots.

`AISystem.spawn({ role, points, profile?, reserve?, once?, area?, arrival? })`
uses the same route setup as starting enemies. Points are `[x, z]` pairs.
`once` finishes at the last waypoint, `area` limits pathfinding and
displacement to an engine overlap shape, and `arrival: { height, descent }`
starts the enemy above its standing height and descends in the given seconds.
Outdoor `enemySpawn.patrolArea` becomes the route's `area`. The procedural field
sets its radius to the home site's radius plus 15 m.
`enemySpawn.mob` becomes `route.mob`, a shared response key for all marching
groups at one site. The key defaults to `route.group` for independent patrols.
Unkeyed routes stay independent. Departure spacing still uses `route.group`.
`enemySpawn.profile` is laid over the role's (as a patrol member's `profile`). TPS uses
`content/maps/mapgen/site-squads.js` → `placeSquads(f, grid, facilities, difficulty)`.
It reads the faction's `garrisonsHd2[difficulty]`, choosing the outpost roster by tier.
`SITE_SQUADS` is a fallback, **not** the machine faction's difficulty-five roster.
Individual post slots from older maps do not determine the TPS squad size.
`hd2-field.js` records positions in `patrolWaves.posts` including roadside crews.
A roadside crew has no named landmark. Recheck both lists and the actual map UI.
The third-person generator uses a faction's optional `reinforcementHd2` in place of
`reinforcement`. Both use the same pool format and difficulty conversion. The machine
faction changes one slot from `bulwark` to `shieldbearer`, keeping its order and group size.
The latter's `armor.shield` is a tier for direct contact with the `shield` body part.
The launcher model and drawn hit volumes share `ALLET_SHIELD` in `content/actors/simulation-body.js`.
Within 1.25 m, Allet commits to a shield shove. It lands after 0.4 s for
20 damage and pushes a surviving target 1.5 m over 0.25 s. The cycle takes
1.5 s. Her grenade launcher still fires single rounds at 8–24 m.
In TPS, walking into a stationary enemy removes only the inward component
of the player's step. A wall can pass the remaining overlap to the enemy.
Moving pairs and forced motion retain shared separation.
`onSpawn` and `onDespawn` observe membership changes. `despawn(enemy)` retires
a living actor and its combat and display records without creating loot.
On a field with `patrolWaves.onGround`, crossings, routes and drops stay inside
`ground` (an outline). The optional `walk: { width, depth, bits }` further limits
walkers to the metre cells connected to the start inside the mission. All
crossing patrols start over those connected cells so flyers can avoid a
start below a cliff. Flyers can still cross disconnected terrain. Rows run from
the north-west, low bit first, bytes in base64. An optional `walk.approach`
mask narrows extraction landings to connected cells with a short walk to
the pad. The live body test still applies.
A wave sends one of `patrolWaves.squads: [{ members, size? }]` (size `[fewest, most]` of
the list; without squads, `patrolWaves.members`). A drop draws whole groups of
`reinforcement.pool: [{ role, profile, groupSize? }]` rows, each once, until
`reinforcement.count`, as many times as `reinforcement.ships` (1 when left out: the shoulder
game's 2, two loads a call); without a pool it sends `reinforcement.members`
(`rules/ai/patrol-squads.js`). The raid view prepares a reserve of models and weapon
effects from the most of each unit any squad or drop holds, its standard squad limit,
two extraction lanes and the drop slots. Members accept individual `weapon` and
`profile` values. `patrolWaves.alarm: { realarmRange, cooldown, wait?, hunt? }` makes the flare an
alarm (`rules/ai/patrol-alarm.js`): each call drops one wave at the caller and sends one
hunting squad (none when `hunt: false`), never more; the alarm stays on while that drop is coming or any enemy is
in combat (its own sight and memory), and a new call needs the player `realarmRange`
from the last alarm point, the caller's `cooldown` and `wait` s since any call (0 when left out;
the shoulder game's 60); without it, one flare per squad. `patrolWaves.extractionDrops:
{ every, distance }` makes a defended extraction a great alarm instead of its two patrol lanes: a
drop at once and every `every` s, `distance` m from the exit, whatever the alarm's wait
(`patrol-alarm.js` `extractionDrop`), until the exit is no longer defended. A game rule
`extraction.stay: false` (the shoulder game's shuttle) needs no ring held while it comes: it lands
after `seconds` wherever she is (`MissionRuntime.defendedExit` null from then, toast
`mission.shuttleLanded`), and she boards inside the ring.
`patrolWaves.hearing` is given to every squad member as `profile.hearing`.
A `profile.hearing: { kind: metres | true }` hears only those sound kinds, capped
(`rules/ai/sound-perception.js`). `profile.crouchedSight` scales the quiet sight range for a
crouched player (0.78 when left out); `profile.seesCasualties: false` ignores fallen allies.
`enemyRules.callInRadius` makes a landed call beacon a `callIn` sound of that radius; a new
defended extraction is an `extraction` sound across the map. `enemyRules.onScreenOnly`
stops attacks and calls of an enemy off every player's screen (`AISystem.onScreen`),
`enemyRules.awakeRange` is how far from every player an enemy sleeps when calm (65 m when left out).
With `awakeOnScreen` the visible part of the third-person field keeps its
ordinary cadence past 90 m. Cross-country squads still walk off camera
at the distant 0.3 s cadence. Placed squads stagger departure by their
own member order, as crossing patrols do. Under the scheduled policy, patrol
paths can use the unused part of the combat slice after urgent paths run.
With `profile.crowdArrival` a patrol counts a waypoint occupied by a nearby
mate as reached for this pass. It can approach the same point next circuit.
`enemyRules.infiniteAmmo` gives every enemy gun endless rounds, and
`enemyRules.stateMarks: false` drops the "?"/"!" over heads. A game rule `enemyChanges`
(content/games) is laid over every map's `enemyRules`, and `patrolChanges` over its
`patrolWaves` except its `oppositeCrossings` (`content/games/rule-changes.js`, read by `rulesOf`): records merge key by key,
a list is replaced whole, `undefined` takes a key away. `patrolChanges.heavies` removes `heavy: true` squads from
walking patrols. A policy of `"garrison"` keeps them at sites and `"drop"` adds them to the random reinforcement pool.
TPS uses `{ radius: 50 }`. The first heavy member supplies `reinforcement.heavy` outside the infantry rolls.
At most one per call can join the first flight. Only live heavies and pending heavy arrivals within the
horizontal radius of the first portal (inclusive) block it. Recheck live positions at release. The extra unit
takes an infantry seat if the active limit would otherwise be exceeded. `enemyChanges.everyUnit` goes over every row that names a unit, `enemyChanges.units: { <unit id>: changes }`
goes over that unit's profile in every site guard, squad and drop row, and over a placed enemy's own
profile (`mapEnemyProfile`, `changedUnit`: a third-person site's squad member); the id is the profile's `unit`,
which `fieldCombat` writes from the faction's `roles` (the air drones have none). The shoulder game's
`everyUnit` takes `constitution` and `fallBlast` away (no second pool or blast on falling there). The shoulder game's
are `content/games/shoulder-enemies.js` (behaviour) with `content/games/shoulder-balance.js`
(health, armour tiers, `partHealth`, `staggerAt`, rounds' damage and speed; other factions' armour
as tiers by a stand-in `tierOf`). `patrolWaves.oppositeCrossings: { interval, members }` runs
the same crossing rules with an independent clock and squad limit. These
squads start in patrol and cross from the side opposite the last ground
patrol entry, or from the inward side before any ground patrol. The outside
guarantee is checked at `guaranteedAfter` even between interval checks. The view
reserves models for both crossing schedules and their fading bodies.

`patrolWaves.ground` is the outline of the field (`[[x, z], ...]`, written by `mapgen/field-edge.js`, by `mapgen/hd2-field.js` as its mission circle); with
`patrolWaves.onGround` squads start and go only inside it, not on the cut-off land beyond the edge.
`patrolWaves.normal.anySide` lets a squad come from before or behind where neither side has a way in, and
`normal.giveUp` takes away, unseen, a squad whose way to the player failed that many times (cut off from her;
left out: it keeps trying), the next one due at the next look.
`patrolWaves.spawnDistances` lists start distances in preference order (34 to 84 m when left out).
With `normal.passBy`, the ordinary scheduler in `PatrolWaves` selects a bearing from
an occupied site or map edge and a lateral offset within `normal.spread`.
It never recomputes an intercept from player movement. Each member must clear
`normal.minRange` from every active player and pass the camera and body checks.
`normal.pressure` caps nearby defenders and combatants. Pending arrivals and
incoming ground squads can block a route for one player while others remain eligible.
On a route with `files`, patrol pace follows group progress. Tick time left at
a path corner can cover the next navigation cell within the same movement budget.
After contact, a one-way route with `trace.lastKnown` resumes towards its last point.
Passing squads release their slot beyond `releaseDistance` after opening a 20 m
gap from the closest pass. A squad may leave beyond `retireDistance` or at a
finished or repeatedly blocked end beyond `minRange`, always as a whole outside
all views. Search, investigation and combat prevent removal.

Set `normal.first` and `normal.wait` to inclusive [min, max] timer ranges to use
the ground countdown. `normal.players` gives the rate for each live player count.
The strongest occupied site and completed objectives also affect the rate.
If full or no hidden route fits, retry one dispatch after `normal.retry` seconds.
Without `wait`, the existing chance rolls apply, including airborne crossings.
Extraction and alarm drops have separate clocks.

Without `passBy`, the existing scheduler reads `map.patrolWaves.normal`. Its `aheadChance`
selects a predicted crossing, with the remaining probability used for a
diagonal approach from behind. `maxLead` caps the prediction in metres.
Once a squad approaches a player and starts to move away, `turnDistance`,
`releaseDistance`, and `retireDistance` apply to the nearest squad member
and player. These distances govern the next crossing, release of the squad's
slot, and removal. Combat and searching protect the squad from removal.
One-way patrol legs and their approaches to an unseen combat target use
`RouteFollower.setCrossingGoal()`, which passes a greater remaining-distance
weight to `Navigation.request(start, goal, goalWeight)`.
The default weight is 1. Crossing searches keep the same clearance checks and
favor finding a usable detour within the shared frame budget. A looping squad
that fails a leg tries another crossing from its current position.

Flare drops start in combat with a copy of the target point reported when
the signal was sent. Ordinary perception determines when their own sight
enables firing. With `requireVisualContact`, extraction defence starts on
its route to the panel and gains combat evidence through sight or an alarm.
Other waves can use the panel as shared combat evidence on deployment.

Attack patterns: `profile.patterns: [id]` from `content/ai/patterns.js` `PATTERNS` (data:
`range, cooldown, weight, trigger: { struck }, alongside, steps`; a step: `seconds, repeat,
lock, track, tell (none: no warning), windup, crouch (0..1, the body's duck), move: dash|leap
(peak: fast up, faster down), hazard (path lane|throw|drop|topple; model, image or box;
vehicle { top, gear, startIdle }: a car heard through the vehicle events,
`rules/combat/pattern-vehicles.js`), hit (knock, down: s lying after it, grab: { seconds,
drag }, quake, burst: a blast look played as wide as the hit, breaks: n to the map's breakables
under it), pose, say, sayPlayer`; hazard `stays: { seconds, size }` (lies there solid, in
`world.dynamic`); shapes circle / lane / beam, a lane's or beam's `stop: { by: props|solid,
from: start|target }` (ends at the first thing on its line; `rules/combat/pattern-props.js`),
the field list at the top of that file; giant ones in `patterns-giant.js`), `profile.patternGap`,
pattern `then: [ids]` or `{ blocked, hit, miss }` (a chain by how the run went: a dash
stopped by something solid, a hit landed, neither; only one she is in range of), `rest: true`
(a pause: follows whatever the chain chance), rhythm by profile (`rules/combat/pattern-rhythm.js`):
`tempo: [{ above, cooldown, gap, chain, patterns }]` (health share rows: cooldown and rest
multipliers, chain chance, the ids it picks from there; warnings keep their length), `chainGap`, `breather: { after,
pattern }`, `poise: { amount, window, pattern, guard, quake }` (her damage in window s breaks
the run into the stagger pattern; mid dash/leap at that step's end); knocked down
(`enemy.forced`) its patterns stop; never the same pattern
twice in a row unless chained; every hit on an enemy reaches `EnemyPatterns.struck` (poise),
a strike may also start a trigger. `profile.strikeTaken: { fist: 0, "*": 1 }` (the player strike id scales the damage, `"*"`
any other; a weak point's is `weakPoint`), `profile.overlooks` (sees through walls),
`profile.backdrop` (a giant held on screen with poses; its look is data: `model` (a rigged GLB,
`content/fx/backdrop-models.js` key; `view/combat/backdrop-model.js`: poses `{ clip, at, reach,
glow: { socket }, bend }`, `hold`, the clip held to the run's charge so its contact frame meets the
hit, a reach arm turned and stretched to the run's aim point) or a photo (poses' `image`,
`content/fx/photo-media.js` keys; `view/combat/backdrop-photo.js`); shared easing and placement
`view/combat/backdrop-common.js`; `frames()` backdrops carry `pose`, `charge`, `aim`; boss
bar `ui/combat/boss-bar.js`), `profile.framing` (any enemy: while it is in play, alive and not
inert, the gameplay camera eases to `{ at: [x, y, z], follow, size, elevation, yaw }` and back
after, each key optional; `rules/game/traversal-controls.js` `framing()`,
`view/game/camera-framing.js` `CameraFraming`; set in a map doc's spawn profile), `profile.speakAt` (where its lines come from), `profile.drops`
+ `dropAt` (items lying on the floor when it goes down), `profile.downLine`, `vanishes`
(map lessons). Weak points: a map prop's `breakable: { hp, by, feeds, damage,
respawn, line }` (`rules/combat/cover.js`; by: "melee" | "shot" | "pattern" or a list; it
feeds the spawn id `feeds`; its outline red while it can break, `CoverView.weak`). Rules:
`rules/combat/enemy-patterns.js` `EnemyPatterns` (`combat.patterns`: `attach(enemy)`,
`owns(enemy)`, `running(enemy)`, `struck(enemy, hit)`, `update(dt)`, `frames()`);
the AI leaf `usePattern` picks one (`enemy.pickPattern(distance)`), `EnemyFire` skips an
owned enemy, `committedAttack()` returns `"pattern"`. Shape maths:
`rules/combat/pattern-shapes.js`, hazards `rules/combat/pattern-hazards.js`. View:
`view/combat/enemy-patterns-view.js` (ground marks, beams as bands of their width via
`BeamWarning` (`beam-warning.js`, on `AimWarning.clip`; a tell's `look`: `content/fx/beam-looks.js`
`laser` / `sight`; a tell with `until: "send"` goes as its hit step starts), bursts via
`GrenadesView.explode`), hazard bodies (model prop or box; a box's `glow` and `trail`) and backdrops `view/combat/pattern-bodies-view.js`.
The player is pushed or held through `player.forced` (`{ seconds, dir, speed, push, down }`
/ `{ seconds, at }`, `PlayerController.updateForced`; `player.downed` while lying: no
control or firing, her fall pose `playerDeathMethods.liePlayer`). Knocked down is one rule for
everyone (`rules/simulation/knock.js`). `knockedDown(dir, {knock, down, push}, speed)` builds the
forced record, `forcedPush(forced, dt)` runs its clock and gives the frame's push, and
`runOverHeading(at, dir, p)` is the heading for anyone a car runs over (ahead and out
to their side of its middle) — the pattern car's lane hit and a real car's run-over
both use it. An enemy takes the same record as `enemy.forced` (`rules/ai/enemy/knock.js`
`updateForced`, run by `AISystem` in place of its update, even frozen; `enemy.downed`;
no firing; `EnemyView.lie(enemy, share)` rolls it into `FALLEN_POSE` and back). Lines: `combat.say(targetFn, text)` (traversal wires it
to map lessons).

For a knock, `push` defaults to 0.25 s and `speed` to `knock / push` in m/s.
`recordFallPush(target, hit, launch)` applies `hitStagger.blast` to eligible
infantry in TPS. A fatal direct hit uses the impulse once. The area hit
moves survivors through collision checks. Armour can stop fragments while
the pressure still moves infantry on either side, without awarding damage. A blocked
line, a shield intercept, a seated rider or a mass above 3 prevents that push.
`hit.burstHeight` is measured above the floor at detonation. Below 0.75 m
the extra lift rises to full strength at 0.30 m, scaled by `pushScale²`.
The initial horizontal speed is `(blast.pushSpeed ?? launch.speed) * pushScale / sqrt(mass)`.
The TPS default is 10 m/s before scaling. Ground lift is capped at the weapon’s
launch speed. An optional `blast.maxLift` also caps vertical speed in m/s.
The recovery time allows for flight plus 0.12 s on ground bursts.
`blastDamage(distance, blast)` uses `innerDamage` (default `damage`) through
`innerRadius`. With `linear` or `quick` falloff, damage then tapers from
`damage` toward `edgeDamage` (default 0). At `radius` and beyond these
curves return 0, even with a nonzero edge. Armour applies after this step.
`shockwaveRadius(blast, launch)` extends the TPS reach by `launch.shockwaveExtra` (⅓)
except for direct landings (`vertical` or `slam`) and projected hits (`overhead`). Between the damage radius
and that outer edge, `shockwaveStep` gives a brief displacement that tapers
to zero without a damage event, hit marker or knockdown. Camera feedback
uses `blast.cameraRange` in metres and `blast.cameraPower` independently.
The view samples the decaying rotation at render time without modifying aim.
Both surviving actors and ragdolls use the horizontal launch speed directly. Vehicle `hit.launch` supplies its own
timing and mass limits. At 30, 50 and 70 km/h a head-on Grandeur hit sends
a standing player about 3.5, 9.7 and 15.3 m across open flat ground.
A wreck blast deals damage immediately. For each passenger it hurts,
`TraversalRuntime.update` releases the seat and delivers the impulse once
from the blast centre toward the visible exit position. Survivors cannot
board another vehicle while down. A missed or absorbed hit leaves the
passenger in place.
Co-op replicates the impulse in
`actor.animation` with `push.kind` of `"blast"` or `"ram"` and carries the ongoing
transform in the snapshot. The view keeps a survivor near the position
where they will stand up. On death, Jolt carries the body freely through
the scene, colliding with terrain and walls. Dropped gear stays at the
point of death and exerts no force on the body.
The view runs joint physics locally and releases a
fallen player model when it enters a reinforcement pod. See `docs/ragdoll.md`.

For airborne `knock` and `fall` events with a positive lift and a kind in
`CHIBI_RAGDOLL.throwKinds` (blast or ram), the chibi view blends
`CHIBI_RAGDOLL.flail` into the two arms and wrists after applying the
interpolated physics pose. The lowest collider's clearance above
`surfaceHeightAt` controls the fade back to the physical pose on landing.

## Combat

- `view/combat/support-calls-view.js` `updateLasers(casts)`: 포격 빔은
  `shell.hit ?? shell.time`에 착탄하고 `shell.time`의 폭발까지 유지한 뒤 사라진다.
  기함의 유지 시간은 기존 `flagship.grow`에서 나오며 일반 포격은 즉시 잦아든다.
  기함은 지면 플라스마의 `RAMP` 붉은 팔레트와 하강 입자 묶음 하나를 사용한다.
  `updateStream(group, age)`는 빔 로컬 +Y에서 원점으로 입자를 내려 보내며,
  캐스트 시간 기준으로 움직인다. 기존 지면 글로 텍스처의 작은 카메라 방향 입자이며,
  빔 표면의 UV 이동 속도(`LASER.flow / flow.repeat.y`)로 낙하한다.
  빔 폭이 커져도 입자 크기는 유지하고, 빔 종료 때 인스턴스 버퍼도 해제한다.
- `view/combat/fleet-shadows.js` `FleetShadows.update(fleets, player)`:
  호출 규칙은 `fleet.target: {x,z}`에 비컨 위치를 보관한다. 첫 게이트가 열릴 때
  플레이어 위치(`at`)와 비컨 방향(`dir`)을 한 번 고정하고 이후 배치·이동에 사용한다.
  겹친 좌표의 기본 방향은 -Z다. 모든 함선과 워프는 이 방향을 공유한다.
  함선 배치는 화면 경계와 무관한 무작위 타원 분포다.
- 표적 호출(`cast: "snipe"`)의 표적은 호출 데이터 `target: { pick, search }`로 고른다:
  `rules/combat/call-targets.js` `pickCallTarget(rule, enemies, at)`가 비컨 `search` m 안의 살아 있는 적 중
  `CALL_PICKS[pick]` 점수가 가장 높은 하나(같으면 가까운 쪽)를 돌려준다(없으면 null → 호출은 소모 없이 끝, 쿨다운 해제).
  `nearest`(가까운 순), `largest`(`bodySize` = 몸 프로필 반지름² × 높이). 새 고르기는 `CALL_PICKS`에 점수 함수 하나.
  착탄은 `hit: { damage, armorPiercing }`를 표적 하나에만(`damage.deal`의 `armorPiercing`, HD1 장갑 규칙에서 −15),
  이어서 `splash`는 `Grenades.explode`에 직격 대상을 `ignore`로 넘겨 주변에만 적용한다.
- `splash`와 기함의 `flagship.pulse`는 공용 폭발의 거리 감쇠와 관통을 쓴다. `overhead: true`는 수평 거리로
  적과 플레이어를 판정한다. 충격파나 지상 차폐, 엄폐물 피해, 별도 폭발음과 흔들림은 없다.
  기함은 `tick`마다 범위를 키워 `grow`초에 `flagship.blast.radius`에 도달하고 마지막에 한 번 폭발한다.
- 게임 규칙 `callsInWorld`(3인칭): 시온의 호출이 화면 위가 아니라 월드에서 보인다.
  저격은 조준경 없이 `view/combat/sky-shot.js` `SkyShots.update(dt, casts, camera)`가 호출 데이터 `sky: { height, lean, slant, sweep, settle }`로
  하늘의 조준 레이저와 탄(`tracer-effects.js`의 탄·착탄 그대로 + 탄 줄기·지나간 선의 잔광)을 그린다. `slant`는 하늘 점을 옆으로
  기울여 레이저가 비컨의 곧은 기둥과 겹치지 않고 비스듬히 내려오게 한다. 레이저·줄기는 `view/combat/sky-line.js` `SkyLine`:
  화면에서 굵기가 거리와 상관없이 같은 선(1080 px 기준 px, 가까이선 world m 이상, 흰 심+색 번짐, 끝점 점은 카메라 쪽으로 당겨 몸에 안 가림). 발사 시각은 `rules/combat/call-casts.js` `skyFire(call)`
  (명중 시각 `castSeconds`는 같음), 조준 높이는 캐스트의 `aim`(없으면 null).
  함대는 `new FleetShadows(scene, renderer, reserve, alone)`의 `alone`으로 그림자만 표시한다.
  `fleet-run.js`의 `runIn(t, pose)`와 `runOut(q, pose)`로 이동하고, 한 함대가 투영용 `MeshEffectBatch` 하나를 공유한다.
  각 그림자의 폭과 길이 절반을 인스턴스 배율에, 그림의 UV 양 끝을 `fxData`에 넣는다. 지면 투영 범위는 함선마다 계산한다.
  이 묶음과 `SupportMarks`의 예고 표시는 비활성 상태로 씬에 붙여 로딩 때 실제 버퍼를 올린다. `warmMeshes()`로 따로 준비하는 대상은 탑다운 워프 연출이다.
  `SupportMarks`는 모든 분대원의 점등 중인 예고 원을 `GroundDecalBatch` 하나로 그린다. 원이 커질 때도 지면 투영 패스가 경사를 따른다.
  비콘 신호광은 `support.beam`의 ID로 `grenade.draw`의 표시 물체를 찾고 `support.update.live`에서 ID가 빠지면 회수한다.

- `view/combat/beam-blast-fx.js` `BeamBlastFX`: 빔 폭발·신호탄 소멸·충전의 공용 표시.
  `spawn(ground, radius, muffin, normal, heightAt, parts, pace?)`, `update(dt)`, `dispose()`.
  `BEAM_PARTS.impact`는 지면 법선에 맞춘 인스턴스 쿼드에 색이 갈라진 고리,
  방사형 광선, 십자 섬광과 먼지를 가산 합성한다. 착탄과 동시에 표시하고
  플라스마의 `pace`와 별개로 0.52초 뒤 숨긴다. 모든 착탄을 고정 `MeshEffectBatch`
  한 번으로 그리며 `fxData.xy`에 정규화한 시간과 시드를 담는다.
  전기 아크는 두 리본 배치로 그리고 core에만 bloom을 적용한다.
  `new BeamBlastFX(scene, players)`는 분대원마다 연속 포격과 기함 충전·착탄이 겹칠 자리를 둔다.

- `rules/simulation/melee.js` (E8b) supplies `meleeStrike(kind)`, `createMelee()`,
  `startMelee(state, strike)`, `scheduleMelee(state, strike)`, `stepMeleeCooldown(state, dt)`,
  `stepMeleeLand(state, dt, active)`, `selectMeleeTarget(position, yaw, enemies, blocked, reach)`
  and `rawDamage(weakPoint, strike)`. Holding fire repeats at `strike.cooldown`.
  Contact and cycle times are 0.24/0.55 s for a punch and 0.34/0.8 s for either axe.
  `combat-actions.js` plays the punch in full and the chop from 25%, both linearly.
  An ordinary flinch preserves a pending strike. Forced motion, rolling, death,
  boarding or drawing a gun cancels it. See contracts E8b.
- `rules/simulation/grenade-rules.js` (E8i): `GRENADE`, `BLAST_RINGS`, `GRAVITY`,
  `QUICK_THROW`, `BALL`, `ROLL_DISTANCE`; `throwOrigin(p,yaw)`,
  `throwReach(origin,aim,yaw,quick)`, `throwVelocity(origin,dx,dz,reach,floorY,quick)`,
  `blastDamage(distance, blast = GRENADE)`, `aboveFloor(y,floorY)`, `rollLanding(t,v)`,
  `rollLeft(landed,t)`, `rollVelocity(landed,left,v)`, `rollSpin(w,left)`.
  3인칭에서는 `viewThrowVelocity(direction, view, out, aim)`으로 수류탄과 신호기의 빠른 투척과 미리보기를 맞춘다.
  손에서 전방 조준점까지의 3차원 거리가 36.5m 이내면 `max(0.2, 거리 / 28)`초에 닿도록 중력과 공기 저항을 보정한다.
  조준점이 멀거나 없으면 시선에 `lift` 0.214를 더하고 위로 들수록 28m/s에서 20m/s까지 감속한다.
  미리보기도 `BALL.linearDamping` 0.05를 반영한다. 파편 수류탄의 신관은 첫 착지부터 1.2초다.
- `content/simulation/burn.js` (E8i): `FIRE`, `firesCovering(position,fields,radius)`,
  `shedBurn(burn)`, `burnStep(burn,fires,step)` (`{raw,inFire}` 또는 null).
  일반 숫자 레코드의 쓰기 순서를 유지한다. 지대 수명·burn Map 생성/삭제·피해 적용은
  FireFields가 담당한다. 두 모듈의 입력·출력·호출 순서는 engine-contracts.md E8i 참조.
- `rules/simulation/enemy-melee.js` (E8g): `withinMeleeReach(from,to)`,
  `canMeleeAttack(enemyPos,playerPos,state,distance)`, `meleeWindup(profile)`,
  `meleeLine(enemyPos,playerPos)`, `meleeDamage(profile)`, `ENEMY_MELEE_RULES`.
  순수 값·판정 함수다. `meleeTargetPosition(from,position,body)`는 공용 충돌체 최근접점을
  사용한다. 위치는 미터/Y-up이며 입력을 변경하지 않는다.
  기본 reach가 거짓일 때만 state.aimTime을 읽고, 타격선은 새 일반 좌표다.
  시계 누적·비교와 모든 필드 쓰기·swing·sight.traceSolid·피해 적용은 enemy-fire에 남는다.
  자세한 계약은 engine-contracts.md E8g.
- `rules/simulation/decision-interval.js` (E8d): `decisionInterval(enemy)` returns the
  decision interval in seconds from `decisionPolicy`, `state`, `threat.active`.
  Import-free pure rule; input is read only. See contracts E8d.

- `engine/contracts/shot-space.js` `ShotSpace`: 사격 공간 조회 계약.
  `rules/combat/shot-space.js` `createShotSpace(combat)`는 호출 시점의 sight/world/cover로
  위임하는 동결 어댑터다. `traceProjectile(from,to,options?)`, `traceSolid(from,to)`(고정 벽과 문을 레이 한 번으로), `staticRevision()`,
  `coverBlock(origin,from,to)`, `coverProtects(at,from)`, `lineClear(from,to)`,
  `floorAt(x,z)`(현재 world의 바닥 결과를 그대로 반환).
- `rules/simulation/enemy-death.js` `enemyDies({alive,health})`: 사망 조건의 boolean.
  `alive && !(health > 0)`이므로 살아 있고 health가 NaN이어도 사망한다.
  `ShotResolution.finishEnemyDeath(target)`는 이름표·이동 정지·시체 자세를
  기존 순서로 적용하는 어댑터다.
- `view/combat/damage-presentation.js` `DamagePresentation`: 동기 연출 어댑터.
  `enemyHit(targetId,e)`, `enemyDowned(targetId)`, `friendlyFlash(targetId)`는
  현재 `combat.ai.enemies`에서 사망 여부와 무관하게 id로 찾고, 없으면 무동작.
  `enemyHit`의 `e.point`와 `playerHurt(e)`의 `e.from`은 `{x,y,z}` 값 또는 null;
  playerHurt는 hitFrom 호출 직전에 Vector3를 복원한다.
  `coverHit({point,aimRadius,aimRoll,fell,cover})`는 mark → 조건부 flash 순서이며
  cover는 object를 연출에서 읽는 과도기 불투명 record다.
- `AimRig.captureShotAim()`: 발사당 한 번 `{point: 새 Vector3, weakPointAimed, weakTargets, onActor}` 캡처.
  `enemyShotMethods.laneClear(chest,muzzle,target)`: 명시 좌표 두 구간의 단락 평가.
  `clearLane(record,target)`은 기존 시점의 총구 샘플 어댑터다.

| Entry | Use |
|---|---|
| `rules/combat/damage.js` `DamagePipeline.deal(hit, options)` | The one path for every hit (new attacks use only `deal` or, for shots, `apply`; call sites pinned by `damage-entry.test.mjs`, `engine-migration-status.md` §22). `hit = { target, raw, weakPoint, head, penetration, armorless, source, sourceId, from, normal, speed, blast, point }`; `weakPoint` = struck on a weak point volume (`raw` already counts it; what the mark, number and sound show; not the strike `"weakPoint"`, the breaking of a boss's breakable piece); `head` = the helmet's armour takes it, not the vest's; `armorless` = damage over time (skips armour and roll invulnerability). `speed` is a bullet's projectile speed and `blast` marks a grenade, both for the Holtzman field. `options = { marker, tone: "burn", sound: "punch", pellets, point, aimRadius, aimRoll }`. |
| `rules/combat/holtzman-rules.js` `SHIELD`, `recharge(charge, dt)`, `shieldBlocks(state, hit)` | Carried field (`SHIELD.kind`). `shieldBlocks({ charge, resumeAt, now }, { armorless, speed, dodged })` returns `{ block, charge, collapsed, pierce }`. |
| `rules/combat/holtzman.js` `HoltzmanShield` | On `combat.shield`: `open()` (a real shot or throw), `absorb(hit)` (from `DamagePipeline.apply`'s one shield gate, which also asks the target's own `shield`, e.g. an enemy's `profile.shield`; this field takes only its own player's hits), `update(dt)`. The coating is a twin on each solid mesh of the body and of guns worn or stowed. |
| `rules/combat/shot-resolution.js` | `prepareShot({ shooter, muzzle, rules, policy, aim, ... })`, `resolvePellet(shot, direction, i)` (direction: from `shot.origin`), `finishShot(shot)`; `SHOT_POLICIES.player/playerExact/npc`. In a game with `ballistics.eyes` the shot leaves from the line `lineOf(shooter, chest, muzzle, aim)` picks (`firing-line.js` `FiringLine`): the gun's when clear to the aim point, else the eye's straight over the gun when that is clear or ends half a metre and more past what stopped the gun (`shot.lift` m; the tracer is drawn on the straight line from the gun to where that path ends, `shot.liftReach` m along it), else the gun's, or none (`block`: the gun is in a wall). `short`: something takes the shot before the aim point, at `end`, on whichever line was picked (`AimRig.refreshLanding` marks it). Bullets fly (`projectile-flight.js`) and resolve at contact. |
| `rules/combat/cover.js` `CoverSystem`, `COVER_SHOOT_OVER` | Sandbag cover uses `protects(at, from)` and `enemyShotBlock(origin, from, to)`; games of exact bullets (`ballistics.js`) neither: the wall is its own solid, shot over by `firing-line.js`. Static and reserved dynamic breakables share `damage(record, amount, how)`. `disable(record)` retires the collider and updates its view and collision revision. |
| `engine/body-shapes.js` | `intersectPose(source, origin, direction, options)` tests a world ray against numeric body shapes. `intersectActor` reads `actor.hitPose` and returns null if absent. `intersectFlightActor(record, from, to, tick, limit, normalOut, radius, whole)` tests a moving sphere against the relative body motion. `intersectPose`'s `from` starts the query that far along the ray (a volume it starts inside is met there). Both first test a ball of `BODY_BOUND` (1.35 m) round the body; `whole: true` skips it for larger bodies, and `flightReach(source)` gives how far a body's bullet volumes reach on the ground (a broad grid's margin). `prepareFlightVolumes(source, cache, tick, radius)` caches the inverse transforms and the volumes' marks. A hit gives the struck volume's `weakPoint` and `part`; `weakOnly: true` asks for the weak points alone. The body profile supplies the gameplay volumes used by these queries. |
| `rules/simulation/weapon-rules.js` | `DRY_SHAKE`, `WEAPON_RULES`, `FAR_DAMAGE_FACTOR`, `COOLDOWN_CARRY`, `projectileReach`, `halfDamageDistance`, `damageAtDistance`, `createWeaponInstance`, `effectiveWeaponRules(instance, weaponRules?, shotInterval?)`, `weaponShotInterval(rules, weaponRules?, shotInterval?)`. The same interval resolver serves active weapons and projectile pool sizing. Instance IDs still use crypto/random fallback. |
| `rules/simulation/weapon-cycle.js` `WeaponCycle` | `(instance, { actorMode, free, weaponRules, shotInterval, onSound, onCancelReload, random })`; owns mechanical clocks, rules cache and handling. The map's `weaponRules: { fireRate: "reference" }` selects a gun's `referenceCycle` when present. A pack's custom `cycle` applies in both modes unless the pack also supplies `referenceCycle`. `shotInterval` takes precedence for a fixed attack. Intervals are in seconds and default to the gun's `cycle`. `fire/reload/reloadTarget/reloadProgress/cancelReload`, handling methods, `rules/dry`, `tick(dt)` (false only for ammo-change cancellation). No model/Three/DOM dependency. See engine-contracts.md E6a for ownership and timing. |
| `rules/combat/weapon-runtime.js` `WeaponRuntime` and `rules/combat/held-weapon.js` `HeldWeapon` | `WeaponRuntime` exposes the `WeaponCycle` API and computes the held pose and player muzzle from numbers. `HeldWeapon.update(dt)` advances the cycle and publishes the held state. `HeldWeapon.fire()` samples the player muzzle before advancing the cycle. `EnemyFire` supplies its own numeric muzzle in the shot callback. Consumers copy any reusable muzzle output they retain. |
| `rules/combat/aim-rig.js` `AimRig` | `twist()` (the one crosshair roll for shots and punches), `shot(rules)`, `sampleTarget(spread)`, `sampleBaseAim()`, `refreshLanding()` (`landing` { x, y, z, shown }: where a shot now would be taken before the aim point; exact games), `refreshWeakTargets()` (`weakTargets`: the enemies with a weak point under the crosshair, id -> its body part; weak point credit at firing), `ads`, `displayedRadius`, `gunView` (the game's shares of the player's gun numbers, rule `gunView` — scatter, pellet fan, range; null: the gun table's own), `reachShare` (its range share as a number), `exact`, `coneDegrees`, `samplePelletDirection(origin, aim, rules, i)`. Bare hands keep a fixed crosshair. |
| `rules/combat/angle-recoil.js` `AngleRecoil` | Kick in angles for a camera turned by the locked mouse (game rule `angleRecoil`: weapon family -> `{ pattern: [[up, right] degrees per shot], loop, jitter, ads, crouch, follow, reset, recoveryDelay, recovery }`, `content/combat/tps-recoil.js`). `shot(row, scale, random)`, `update(dt, movedPitch, movedYaw)` -> this frame's camera turn `step`; `lead` = the gun's angle past the camera (the crosshair's offset). `AimRig` uses it while locked in third person; `aim-input.js` puts `step` into the pointer offset the third-person camera turns by. Rule `aimRoll: false`: `twist()` does nothing. |
| `rules/combat/ballistics.js` `ballisticsOf(map)` | How a game's bullets are aimed, judged and drawn (rule `ballistics`, content/games): `{ exact, hitRadius, drawnRadius, drawnLength, aimHeight, eyes, weakPointDamage }`, metres. Without the rule: hit 0.15, drawn 0.045 x 2.4, not exact, `aimHeight` `SHOT_HEIGHT` 0.9 (how high above the player's feet enemies aim; also the top-down aim plane). `exact`: the aim point is the point the crosshair's ray meets (else the target's middle); spread and pellets fill a round cone (`scatterInCone`, `weapon-handling.js`), the player's (its circle is the crosshair) and the enemies' (`enemy-fire-shot.js`), as wide as the level spread it replaces (else they turn left and right only); a weak point is the one the bullet touches (`SHOT_POLICIES.playerExact`, else the one under the crosshair at firing); bodies are tested as drawn (`bulletBody`) and whole (else within `BODY_BOUND` 1.35 m); a sandbag wall is the solid it is, over which whoever sees over it shoots (`eyes`, next; else a full-height column that also shields the player behind it). Both sides' bullets. `eyes`: `{ standing, crouched }`, how high above the player's feet the picture looks from; with it a shot whose gun is blocked may leave from there (`firing-line.js`, above), an enemy's from its body's `eyeHeight`. `weakPointDamage`: times the damage of the player's bullet on a weak point, for every gun; without it the gun's own `critMultiplier` (1 for guns a game re-tables, `weaponRules.guns`). Enemies' bullets get no weak point credit in any game. |
| `rules/combat/grenades.js` `Grenades`, `GRENADE_KINDS` | `hold(kind, from)`, `holdRandom()` (G, with a `trialKind` override), `cancel()`, `aim(aiming, click)`, `throw()`, `throwFrom(actor, target, attack)`, `planArc(origin, target, distance, spec)`, `launchArc(plan, target, attack)`, `explode(center, blast?, options?)`. `launchArc` uses a reserved ball and accepts an impact fuse in `attack.spec`. Player fragmentation grenades merge `map.grenadeRules` with `GRENADE`. `PhysicsWorld.supportedOnSurface(handle, normalOut?)` returns the upward contact flag and optionally writes the support normal. It checks contact against Jolt's `mSpeculativeContactDistance` so a fast throw registers its first bounce. Blasts use `BLAST_RINGS` by default. Inside `innerRadius` use `innerDamage ?? damage`. For the remaining distance fraction x measured from the inner boundary to the outer one, `falloff: "linear"` multiplies damage by 1 − x and `"quick"` by 1 − √x. Use `false` for constant damage inside the radius. `options.source` sets attribution, `options.enemies: false` skips enemy actors, and `options.ignore` exempts the specified collider from occlusion and damage. Vehicle hulls with HP and breakables that list `"blast"` in `breakable.by` take damage at their nearest unblocked surface (see Vehicles). |
| `rules/combat/support-cover.js`, `support-sentries.js` | `CALLS[kind].cover` reserves colliders and models before the raid. A `breakable` record uses its own HP and hit rules. A `sentry` record adds the map-specified scan, arc, blast and lifetime to the same beacon deployment. A limited call spends one `uses` charge on successful deployment. On a blocked landing, a full deployment pool, or a vehicle in use or in transit, `combat.toast` sends the reason through the caller's existing `game.message` channel. Failed calls keep their charge and cooldown. |
| `engine/audio/sample-bank.js` `createSampleBank(sets, loopNames?, limits?, variants?)` | Sound sets (`{ name: [source] }`). A source can be a URL, a deterministic `sampleRate => Float32Array` mono recipe, or `{ url, offset?, duration?, fadeOut?, under?, loop?, sampleRate? }`. A positive `duration` in seconds cuts a region starting at `offset` during preload. For a region, optional `fadeOut` fades its last seconds linearly to silence at load, before any underlay. Regions of the same URL share one decode per bank and context. Without a duration, the optional `offset` skips a recording’s lead-in on one-shot playback (seconds before playback-rate scaling, ignored outside the duration). The optional `under` recipe mixes into each channel’s headroom at load and keeps the recording’s duration. PCM is prepared once per recipe and sample rate. Sets of three or more avoid consecutive repeats. Supply the native `sampleRate` consistently for all regions to keep lower-rate PCM when supported. Use `loopNames` or `loop: true` only for loop-only recordings. Await `preload(audio, excludedNames?)` during preparation (the optional Set is fixed on first access per context), then use `play(audio, name, voiceOptions)` (decoded clip through a pooled voice; `limits` `{ name: { voices, gap, fade, congested?, mix?, blend? } }`, FMOD's max instances and cooldown: at most `voices` of that set at once, the oldest faded out over `fade` s by `Voice.fadeOut(s)` for a new one, none started within `gap` s of the last; `blend: { variants, window, fade }` fades the preceding matching tail only after another listed variant starts within the window, in seconds. See `content/audio/sfx-sounds.js` `SFX_LIMITS`), `has(name)`, `loop(audio, name, voiceOptions, delay = 0, phase = 0)` (seconds of delay and a starting phase in [0,1), a seamless loop on a held voice: `set(level, rate)`, `place(at)`, `stop()`, `playing`; null when the pool has no voice for it, see Audio). Used by `content/audio/gun-sounds.js` (`<kind>:out/in/reload-start/reload-seat/empty`) and `view/audio/voice-lines.js`. |
| `engine/core/bloom-pipeline.js` `BloomPipeline`, `FX_LAYER`, `SCENE_DEPTH`, `fxMaterials` | Bloom graphics option (`settings.graphics.bloom`): the scene is drawn once, the optional [daylight passes](#daylight-passes) run when anime realism is enabled, then the FX_LAYER effects are drawn again alone into a half-size buffer (depth-tested in their shader against SCENE_DEPTH), blurred (UnrealBloom), and the blur is added onto the frame. `FramePasses` (`engine/core/frame-passes.js`) runs it for the main view: `over(scene, camera, frame)` (SMAA on) reads the frame target's own depth texture (no copy); `render(scene, camera)` (SMAA off or MSAA canvas) draws to the canvas and copies its depth first. `hold(width, height, canvasDepth, used = true)` (every bloom frame, and `FramePasses.warm` with bloom on) sizes the glow buffer and the whole blur chain (UnrealBloomPass bright and mip targets) and allocates them together (`initRenderTarget`) when the size changes (on a frame with nothing glowing, `used` false, buffers already held keep their old size until the next effect: automatic resolution steps do not remake them), plus the canvas depth copy on the canvas path (else that goes back to 1x1); `release()` returns them all to 1x1 while bloom is off; `warm` links the effect pass, the blur chain and the addition at the buffers' current size. `SCENE_DEPTH.map` holds the depth only during the effect pass (null otherwise: the frame target's depth must not be bound while it is drawn to). When the scene draw submitted no FX_LAYER object (its render list), the effect pass (and the depth copy) is skipped (after the first frame). The effect pass draws the FX_LAYER objects of that render list (not the scene again) as leaves; group `renderOrder` does not apply in it (three takes it only from groups on the camera's layers and no group is on FX_LAYER, as when the pass walked the whole scene). The ground projection composite is on FX_LAYER only while a glowing source projects inside the view (non-empty glow crop). |
| `engine/core/frame-passes.js` `FramePasses` (`render.frames`) | The main view's pass order and targets in one place; `RenderSystem.renderPreparedScene` calls `draw(scene, camera)`. With SMAA on, on a canvas without MSAA, the main scene is drawn once into the frame target "본 화면" (RGBA8 colour + depth-stencil textures, `screenPrograms`), bloom (if on) reads its depth and adds onto its colour, and it goes out to the canvas through SMAA (`PostAntialias.present`, every pixel written). Otherwise (SMAA off, MSAA canvas, another scene or target) the scene is drawn where it was asked, bloom through `BloomPipeline.render` (canvas depth copied only when effects were drawn): bloom alone does not take the frame target, which would cost a full-screen copy out every frame. Screen-size buffers are held only while their option is on: turning SMAA or bloom off gives them back (1x1) on the next main draw; turning one on or a path change (SMAA off with bloom on needs bloom's canvas depth copy) sizes and allocates them in that frame, not at the first glowing effect; a new canvas size does so for the frame target and SMAA's, and for bloom's at the next glowing effect (GPU storage only; no object or program is made). `ready()` (SMAA lookup pictures) / `warm(scene, camera)` before a raid (`view/core/raid-render-warmup.js`): makes every object and links every program by drawing each pass once — `BloomPipeline.warm` (effect pass, blur chain, addition) and `PostAntialias.warm` (edges, weights, blend) — with the frame target and SMAA buffers at the canvas size and allocated only if SMAA is on (else 1x1), and bloom's buffers (glow, blur chain, canvas depth copy on the canvas path) only if bloom is on (else 1x1). |
| `engine/core/renderer.js` `RenderSystem.setSceneLook(look, root)` | Pass an optional `sceneLook: {shadows, midtones, highlights, strength, saturation, haze}` and the map's world root through the environment. Palette values are sRGB colors. `strength` controls palette chroma, and `saturation` is the fraction of original color retained by the luminance-preserving grade after ACES. With `haze: {color, wind: [x, z], opacity?, light?, coverage?}`, banks blend the graded world surfaces toward the haze color. The nonzero wind vector is in world metres per second. `light` scales the haze color in linear RGB (default 1, range 0 exclusive to 3 inclusive). `coverage` widens the banks in the density texture (default 0, range 0–1). Opacity caps at 0.4 by default and eases to 22% of its value within 2 m of the player, returning to the full value at 10 m. The presentation frame loop drives `sceneLook.advance(dt)` in simulation seconds and passes the player position to `render(playerAt)`. Existing `haze: {color, depth: [onset, full], opacity?, edge}` uses the luminance-preserving ramp measured from the camera focus. Outline hulls, actors, HUD and bloom use their usual materials and passes. |
| `engine/render/cloud-shadow.js` `setCloudShadow(data)`, `slideCloudShadow(seconds)`; `engine/render/cloud-field.js` `cloudField()`, `levelFor(cover, scale, spread)` | Clouds: their shadows on the world and, in a level camera's sky, the clouds themselves straight over them. Both read one GLSL density `cloudDensity(xz)` (research `REEDLINE-작업파일/research/2026-12-18-toon-clouds.md`, after Horizon Zero Dawn's shape-by-coverage clouds): a 256² texture made once (mipmapped), red = smooth coverage noise read on a `spread` m tile (900) turned 37° against the green = inverted Worley billows (3 octaves) on a `scale` m tile (160), whose place the coverage bends (domain warp); density = coverage + (billow − 0.5) × 0.6. Coverage lays out separate clouds with open sky between, billows give round lumpy edges; the two tiles never line up, so no repeat shows. `levelFor` measures once (4 km square, as the shader reads it) the density level that leaves `cover` of the ground in cloud. Every toon material without a face mode (`niloToon`) multiplies its sun shadow (`niloShadow`) by `cloudShade()` (cut with the map's `soft`); `HorizonSky` (third person only) shares `cloudShadowUniforms`/`cloudSkyUniforms` and GLSL `CLOUD_SKY_GLSL` `skyClouds(sky, dir)`: the view ray meets a layer `height` m up (160), cut with a one-pixel (`fwidth`) edge in two tones, `light` (#ffffff) on a rim `rim` m deep (8) towards the renderer's sun and `shade` (#b4c1d6) for the rest, faded out from 0.4 × `reach` to `reach` m (1000). Map data `cloudShadow: { scale, spread, speed (3), wind ([x, z]), cover (0.28), strength (0.55), soft (0.012), height, reach, light, rim, shade }` via `environment({ cloudShadow })`; `false` or absent: off. `RenderSystem.renderPreparedScene` slides both noises by wall-clock seconds. Cost: no extra draws or passes; 2 texture samples per lit pixel and up to 4 per flat sky pixel. Curved clouds use up to 7 per sky pixel, or 8 with the anime-realism style enabled. Texture generation takes about 0.15 s once at load. Content: `content/maps/mapgen/random-field.js` looks (forest cover 0.28, rocks 0.2). |
| `engine/particles.js` `ParticleEffect(emitters, { radius })` | Flipbook particle effects (Unity Shuriken subset: rate, life, size, speed, gravity, spin, colour over life, point/sphere/disc/ring shapes, flat or camera-facing, add/alpha, gain): `update(dt)`, `stop()`, `done`, `reset()`, `dispose()`, `group`. An emitter's `mesh` (a BufferGeometry about its origin, size 1) draws a tumbling, two-tone lit solid per particle instead of the quad (one instanced draw); `recycle` lets a full emitter's `burst` take its oldest particle; `rest` is how high a landed particle's centre lies (× size, 0.5 without); `burst(count, at, direction, floor, tint, scale = 1, duration = 1)` takes an [r, g, b] tint. `scale` multiplies launch speed, `sqrt(scale)` multiplies size and `duration` multiplies lifetime. Each emitter reserves its particle records at construction. `reset()` clears live particles and resumes emission for the next lease. An emitter with no live particle is hidden; otherwise it is culled by a sphere refitted to its particles (quad reach included) each update. Effects in `fx/` (`content/fx/toon-fire.js`: `BURNING_FIRE` campfire, `GROUND_FIRE` fire grenade). |
| `engine/particles.js` `ParticleBatch(scene, material, capacity, options)` | Manually animated particles with a shared `MeshBasicMaterial`. Use `flat` for oriented quads, `pointSize` for point-sprite sizing, and `gain` for selective bloom. `near: true` thins billboards out close to the camera (next row). Submit transforms with `MeshEffectBatch`'s frame API. |
| `engine/near-view.js` `NEAR_FADE` (GLSL `nearFade(depth, size)`), `nearSize(distance, size)` | Camera-facing `ParticleEffect` quads and `ParticleBatch` with `near: true` fade from full opacity at 2.6 sizes to invisible at 1.4. Tumbling `ParticleEffect` fragments use five times the particle size and fade together around the centre of each instance. Effects in `view/combat/puff-blast-fx.js` scale the cloud, muffin and chips with `nearSize`. The short flash and flare stay. |
| `engine/render/effect-batch.js` `MeshEffectBatch`, `RibbonEffectBatch`, `EffectPool` | Reserve geometry and materials per appearance at load. A mesh batch uses `clear()`, `add(at, rotation, scale, color, opacity, ...data)` and `flush()`. Opt into `data` for the `fxData` vec4 shader attribute. A ribbon batch streams indexed strips via `add(path, at, sideX, sideZ, width, opacity)`. Batches own their GPU resources. With `{ fixed: true }`, a full batch skips further submissions. `EffectPool` (also available from `engine/lib/effect-pool.js`) reserves reusable records via `take()` and `release(record)`. A fixed pool returns `null` when its reserve runs out. `takeMatching(predicate)` leases the first matching record in free-list order or returns `null`. |

Flipbook emitters keep the allocated GPU buffers through idle frames and upload only the live prefix during playback.
The grenade puff cloud uses fixed mesh and billboard batches for the same reason. Keep the actual batches
in the scene during preparation so the warmup uploads the buffers that gameplay will use.
`blast.weight` defaults to 0. For a standard burst, 1 (mortar) and 2 (air strike)
spread dust, throw chips and stretch the plume lifetime using the same reserved slots.
On impact, a nearby plume of equal or greater weight and size up to 0.85 s old can
carry the lingering smoke for the group. Each follow-up keeps two lobes
for the hot core and ground wave. Heavy smoke uses a soft-edged instanced batch. Each impact retains its own flash,
core, muffin and scorch. A shared hit keeps a lower muffin at 42% width
with a 3.6× dissolve rate. Small rockets keep their independent plumes.
The muffin enters at 30, 60 or 90 ms respectively. The flash and pressure start
on contact. `weight` also selects the sound variation, including for wrecks.
Base smoke lives for 1.72–2.43 s. Muffin animation uses a 1.03 s clock scaled by weight and plume variation. A small
impact lasts 0.84 s. The `air` wreck effect lasts 2.04 s and `wreck` lasts at least 2.1 s.
These are visual lifetimes and never schedule another hit.
| `engine/game/iris-wipe.js` `IrisWipe` | Top-down deployments, linked doors and falls use a black screen with a round opening. `close(radius, seconds)` sets the target, `update(dt, anchor)` follows `IrisWipe.anchor(render, target, lift)` and `settled` reports completion. `play(steps, anchor)` runs on its own frames and finishes immediately in a hidden tab. `prime()` prepares the gradient off screen and `dispose()` removes it. Third person skips the wipe while keeping the loading shield through the first draw, the door jump and the simulation's return delay. |
| `rules/combat/cardboard-box.js` `CardboardBox` (`combat.box`, `player.box`), `createCardboardBoxModel()` | Quick-slot item with `hide: true`: `toggle()`, `wear()`, `remove(redraw)`; `worn`, `id` (per wearing). Still and worn, enemies that have not seen it go on or move do not see the player (`perception.js`, `boxSpotted`). |
| `rules/combat/fire.js` `FireFields` | `ignite(center)`, `inside(position)` (number of fires), `shed(actor)` (roll), stacks as after-burn ticks; `FIRE`는 `content/simulation/burn.js`에서 export. |
| `rules/combat/vitals.js` `Vitals` | Body health and armour. `hurt(raw, head, penetration, armorless, melee, immortal, flatArmor)` applies the configured damage policy. `treat(kind)` and bleeding are stepped for the player. `CombatSystem.vitals` reads the player's body vitals. |
| `ui/combat/combat-feedback.js` `CombatFeedback` | `hit(enemy, amount, weakPoint, ...)`, `hurt(amount, weakPoint, pellets, tone)`, `mark(point)`, `flash(root, color, duration)`; damage numbers (`NUMBER_*`). |
| `ui/combat/combat-hits-draw.js` `sightContact(feedback)` | The TPS reticle shows one local damage contact for 280 ms, a weak hit for 300 ms or a kill for 380 ms. The first 140 ms of a kill take priority over new hits. No X for cover or zero damage. |
| `view/combat/damage-presentation.js` `DamagePresentation(combat)` | Synchronous `playerHurt(e)`, `enemyHit(targetId, e)`, `enemyDowned(targetId)`, `coverHit(e)`, `friendlyFlash(targetId)`, `confirm({ downed, killCue })`; injected into `DamagePipeline(combat, presentation = null)`. Null runs rules only; transitional references and ordering: `engine-contracts.md` E3c. |
| `rules/combat/weapon-equipment.js` (CombatSystem methods) | `equip(id)`, `equipSlot(slot)`, `holdMelee()`, `holster()`, `syncEquipment()`, `holdTrial(kind, item)`, `akimboPartner(weapon)`, `setOffhand(weapon)`, `updateStowed()`. |
| `rules/combat/combat-system.js` `CombatSystem` | `useQuick(i)`, `playAction`, `gunPose()`, `unarmedStrike()` / `landStrike()` (hit at `STRIKE_LAND`), `shoot(model, rules, muzzle)`. |

- `rules/simulation/player-damage.js` `resolvePlayerHit(state, hit)` takes `{ health, minHealth, rank }` and `PlayerHitInput` and returns a fresh `PlayerHitResult` (`engine/contracts/hit.js`). Guards, bleed RNG and effects stay in `Vitals.hurt`. `Vitals.sheltered` blocks hits in the shelter. `Vitals.undying` refills the bar before applying a hit or bleed tick that would empty it.
- 들판 문서의 `bleedingEnabled: false`는 플레이어와 적의 `Vitals`에 적용한다. 출격 시 기존 출혈을 해제하며 의료품은 체력을 회복한다. 의료품 정의의 `healDescription`은 이 규칙에서 표시할 설명이다.

- `rules/simulation/enemy-damage.js` `resolveEnemyHit(state, hit)` takes `{ health, immortal, rank }` and `EnemyHitInput` and returns a fresh `EnemyHitResult` (`engine/contracts/hit.js`). `Vitals` uses this rule when `capDamage` is set. `Enemy.takeDamage` supplies the immortal floor and handles wake-on-hit and training DPS.

## Inventory and session

- `rules/inventory/inventory-intents.js` (E8j): `ammoDropHint`, `itemDropIntent`,
  `slotDropIntent`, `placementChoice`, `otherSide`, `emptySlotFor`,
  `rightClickIntent`, `quickTarget`, `itemMenuEntries`. 세션 조회와 아이템 규칙으로
  일반 의도 값을 반환한다. DOM·환경 API·세션 변경 없이 판정만 담당한다.
  입력·반환 모양과 UI 호출·쓰기 순서는 engine-contracts.md E8j 참조.
- `rules/simulation/corpse-loot.js` `createCorpseLoot({ weapon, gear, named, role, random = Math.random })`: `InventoryGrid(5, 6)`에 실제 잔탄·장비·전리품을 기존 순서로 배치한다. 주입 RNG는 전리품 확률에만 쓰며, `createItem` UUID는 전역 crypto 또는 Date.now/Math.random을 계속 쓴다. 장비 객체·무기 parts 참조를 보존한다.
- `content/pack-selection.js` `selectPack(id, packs = null)`, `takePackSelection()`: import 없는 원래 id 선택 보관함. select는 잠기기 전 한 번, take는 기본값 `""`를 반환하고 잠근다. 잠긴 뒤 select는 예외. `content/pack.js`가 take한 id를 검증하고 표를 만든다. 브라우저는 `main.js` 첫 import인 `rules/platform/pack-choice.js`에서 URL·저장값을 읽어 먼저 select한다.
- `content/inventory/items.js`: `ITEMS` (definitions in `items-weapons.js` and
  `items-gear.js`, built with `item-def.js` `item(...)`), `createItem(kind, quantity, state)`,
  `itemWeight`, `itemPrice`, `fitsEquipmentSlot`, slot names
  (`FIREARM_SLOTS`, `MELEE_SLOT`, `SLOT_NAMES`), `QUICK_SLOTS`, `quickUsable`,
  load (`MAX_WEIGHT`, `carryLimit`, `LOAD_TIERS`, `loadTier`), `UNARMED_*`.
  Every item takes one grid cell (`dimensions` is 1x1).
- `rules/inventory/grid.js` `InventoryGrid`: `place`, `canPlace`, `findSpace`,
  `move`, `remove`, `entry`, `count`, `consume`, `compact`, `resized`.
- `rules/inventory/session.js` `GameSession` (+ `session/*.js` groups):
  `new GameSession({ storage = null, slot = 1, ephemeral = false } = {})`;
  synchronous `SyncStorage` is required unless ephemeral. Slots 2/3 use separate
  keys; other values use slot 1. The caller parses URL parameters.
  `changed()` (save and notify; listeners via `onChange(fn)`), `grid(name)`,
  `locate(id)`, `count(kind)`, `consume(kind, n)`; storage (`transfer`,
  `equip`, `unequip`, `merge`, `split`, `takeGun`, `purgeTrial`), shop
  (`buy`, `sell`), care, crafting, quests (`noteKill`, `noteReach`, ...), raid
  (`startRaid(mapId, weaponKind = null)`, `extract`, `die`, `discard`), weapon service (`attachPart`,
  `loadAmmo`, `unload`), save (`snapshot`, `restore`). Training-range items
  carry `trial: true` and never survive leaving the range or a load.
  A campaign map record with `raidWeapons: [kind, ...]` prompts for an allowed
  weapon before a new raid. The session saves first, then equips the selected
  weapon with a loaded magazine. A replaced primary goes to the stash. The
  weapon and stashed gear settle with the existing raid save on result.
  들판 문서의 `fixedHour`(0~24 미만)는 출격 중 시계와 조명, 시야에 적용한다.
  이 출격은 `worldMinutes`를 진행시키지 않으며 귀환하면 캠페인 시각을 다시 쓴다.
- `engine/platform/browser-storage.js` `browserStorage`: synchronous browser adapter;
  accesses storage only when called. `engine/platform/memory-storage.js`
  `createMemoryStorage(entries = {})`: Map-backed string storage. Both implement
  `engine/contracts/storage.js` `SyncStorage`; see `docs/engine-contracts.md`.
- `ui/inventory/icons.js`: `itemIcon(kind)`, `slotHintIcon(kind)` (outline only).

## Campaign

- `rules/campaign/mission-rules.js` (E8k): `withinRadius`, `floorClose`, `exitReady`,
  `exitRequirement`, `extractSeconds`, `extractTitle`, `extractSound`,
  `prepSeconds`, `prepSound`, `exitPrompt`. ITEMS 이름만 import하는 순수 값 규칙이다.
  반지름·층 높이·채널·귀환 시간표·준비 동사·송신·HUD 문구 상수를 함께 제공한다.
  세션의 데이터 속성과 주입된 `count(kind)`만 읽는다. 바닥·입력·세션 쓰기와
  자동 귀환 고리는 `rules/campaign/mission-runtime.js`에 남는다.
  함수별 입력·출력과 호출 순서는 engine-contracts.md E8k 참조.

## HUD and UI

- UI kit (`css/ui-kit.css`): tokens `--ui-*`, components `.ui-panel`,
  `.ui-slot` (+ `.slot-small`, `.ui-key`, `.ui-count`, `.slot-art`),
  `.ui-pill`, `.ui-bar`, `.ui-menu`. `engine/ui/ui.js` `spacingReport()` and
  `fitText(root, selector, min)`; checked by `tools/headless/ui-spacing.mjs`.
- Fonts (shipped only): number-only readouts in ONE Mobile POP (`--ui-title`,
  `INK.numberFont`, weight 400), text in ONE Mobile (`--ui-text`,
  `--ui-label`, `INK.font`).
- Canvas overlay ink (`ui/combat/hud-ink.js`): `INK` colours/fonts,
  `inkText(ctx, text, x, y, color, outlineWidth)`, `inkStroke(ctx, width)`.
- `engine/ui/canvas-layers.js` `CanvasLayers({ className, layers: [{ name, paint(ctx) }], parent })`:
  stacked full-screen 2D canvases (bottom first, like Unity's nested canvases). Call
  `frame(widthPx, heightPx, scale)` every frame; each `paint` draws in units into a
  `DrawRecorder` (`engine/ui/draw-recorder.js`), and the layer's canvas is cleared and
  repainted only when its commands or starting state differ from last frame. A layer that
  drew nothing is hidden. `stats` = `{ painted, shown }` this frame; `dispose()`. A canvas
  drawn with `drawImage` must be marked by its owner with `markPainted(canvas)` after each
  repaint (an unmarked source repaints the layer every frame). The combat overlay's layers
  are the data table `OVERLAY_LAYERS` in `ui/combat/combat-feedback-draw.js`; an
  overhead health bar is one cached picture per visual state (frame fill, rows and
  white edge: `ui/combat/bar-layers.js`), drawn as one image per bar with one transform.
- `engine/ui/ui-warm.js` `defineUiWarm(run)` / `warmUi(shield)`: UI shown only now and then
  (a speech bubble, a canvas layer's `warm`) names `run()`, which draws it where and as it is
  shown in play and may return an undo. The loading flow calls `warmUi(screen.element)` after
  the first draw: the shield lets 2% through for a few paints, then the undo runs and the
  promise resolves once frames are steady (3 in a row under 25 ms or 1.5 frame periods, at
  most 2 s), so compiles the browser still runs do not land in the first raid frames. The
  raid loading screen (`ui/game/raid-preparation.js`) calls `endArt(iris)` before these
  paints: the video goes and, when it opens with the iris, it takes its opening shape.
- `engine/ui/sprite-stamps.js` `SpriteStamps(limit)`: UI pieces painted once onto small
  canvases (made with the cache, at load) and stamped with one `drawImage`; a layer never fills
  paths of its own each frame (the interaction pill's rounded rectangles on the 4K overlay held
  the 7900GRE at ~70 fps). `peek(key, scale)` / `get(key, wUnits, hUnits, scale, paint, arg)`
  (`paint(ctx, arg)` draws at 0,0 in units; repainted only when key, pixel scale or a loaded
  web font changes; `meta` keeps the caller's measures), `stamp(ctx, piece, x, y)` (top left,
  whole pixels). Animated pieces are baked in steps (the markers layer's ring pulse and wheel
  chevrons: `ui/combat/overlay-stamps.js`; the crosshair, hit X, stamina ring and bar pop:
  `ui/combat/aim-stamps.js`; the snipe scope and cut-in: `ui/combat/call-scope.js`).
  `engine/ui/fonts-version.js` `fontsVersion()` is the one font-load counter for every
  painted-text cache. In development builds `CanvasLayers` warns once per layer that fills or
  strokes a path itself (`DrawRecorder.paths`).
- World-anchored UI (`engine/ui/world-ui.js`, `render.worldUI`; Unity's
  WorldToScreenPoint + Canvas Scaler + anchors). Every world<->screen step goes
  through it; game code never projects with the camera itself.
  - `attach(element, target, { lift, offset, edge, place })` -> handle, `detach(handle)`:
    target is an `Object3D`, `{ x, y, z }` or a function returning one. Each draw
    (`RenderSystem.render`, after the camera moves) the element gets `left`/`top`
    in its own layer's units: the CSS zoom above it (`--ui-scale` on the HUD,
    the loading screen) is divided out by the engine, read once per element and
    again after a resize (`invalidateLayers()` for other zoom changes). Off the
    view (|ndc| > edge, default 1.05) or behind the camera it gets
    `visibility: hidden`; game code keeps `hidden` for its own reasons.
    `place(point, element)` replaces left/top for marks drawn another way.
    Used by enemy state cues (`view/ai/system-view.js` `cue`) and the hearing ring.
  - `layer(element | { scale })` -> `{ point(target, out, lift) }`: on demand, in
    that layer's units (the combat overlay canvas names `uiScale`). Irises
    (`IrisWipe.anchor(render, object, lift)`), the damage arrow, the call scope,
    the call menu.
  - `point(target, out, lift)`: viewport px (`x`, `y`) and clip values (`ndcX`,
    `ndcY`, `z`, `visible`). `ray(x, y, out)` / `rayIn(rect, x, y, out)`:
    viewport (or a canvas rect's) px -> world `{ origin, direction }` (mouse aim,
    clicks, placement, editors).
  - The math is `engine/lib/geometry/viewport.js` on a plain camera frame
    (`captureViewport`, `viewportPoint`, `viewportRay`, `viewportUnproject`,
    `rayDepth`, `viewportBounds`); `view/combat/frame-input.js` hands the same
    frame to the rules, whose aim beam (`rules/simulation/aim-beam.js`) and
    `combat-math.js` `project`/`screenRay` use the same functions (Worker too).
  - `viewportPan(frame, listener, point, share = 1)`: a sound's stereo pan
    (-1..1, unclamped) heard at `listener`, by the camera's horizontal right:
    its side over its ground distance, or over `reach` (the half-screen width
    at the listener's depth / `share`) when nearer. Top-down that is the screen
    distance (pan 1 at `1/share` of the half-screen); from the shoulder it is
    the direction, a sound behind the camera included. The one pan:
    `ui/game/player-hearing.js` sets `WorldAudio.panOf` with it (share 1.5).
  - `viewportBearing(frame, from, to)`: the way to a point on the ground against
    the camera's: 0 ahead, clockwise (radians), right behind the camera too. The
    third-person damage arrow (`ui/combat/combat-hud.js`) turns by it.
- Text policy: no toasts for visible actions; terse 합쇼체 game text.
- `engine/ui/core/dom.js` `setText(el, text)`, `setPrompt(el, text)` write only on change. `preparePrompt(el, reserve = 4)` builds reusable prompt pills during UI mounting.
- `engine/ui/core/dom.js` `setBarFill(el, percent, radius)`: 클립된 트랙 안의 체력·보호막
  채움. 0~100%로 제한하고 같은 반지름의 왼쪽 끝을 트랙 밖으로 빼서,
  왼쪽은 평평하고 오른쪽은 둥근 기존 모양을 유지한다. radius는 CSS px다.
- `engine/ui/core/dom.js` `setCooldownSweep(el, elapsed)`: status-icon host의 0~1 경과율을
  자식 `i` 안의 작은 CPU Canvas로 갱신한다(첫 호출에 생성·이후 재사용). 출혈·지원 호출 공용이며, 12시부터
  시계방향으로 어두운 덮개를 걷는다. 값은 0~1로 제한하고 0.001 단위로 표시한다.

### Display recoil

`CombatView.shotKick(nowSeconds, kind)` and `blastKick(at, blast, viewer, nowSeconds)` add impulses to damped responses. `sampleImpulse(out, nowSeconds)` samples displacement in radians. Sum incident vectors before limiting each band in `content/camera/tps.js`. Compensate for narrower camera FOV on output. Gameplay aim and projectile direction come from the existing aiming rules.

## Audio (`view/audio/world-audio.js` `WorldAudio`)

[Portable audio data, units and reference probes](porting/audio.md) cover the mix, sample banks, machine loops and synthesized PCM. The AI and the network send sound events independently from the local rendering budget.

`bank.follow(audio, name, options, elapsedSeconds, active)` returns the next handle for a finite machine track or null. Pass the previous handle on each update. It follows the replicated clock, seeks on late join or a discrepancy over 220 ms, and stops on clock reset or completion. A stale order cannot stop a voice reassigned to another event. A tracked cue in `CUE_SOUNDS` must not also be fired as a one-shot. `FieldAmbience` excludes long takes belonging only to inactive jobs during preparation. Unknown job pairs load all takes.

`FieldAmbience.update(audio)` follows the listener on the existing frame callback. It changes the mix at 180 ms intervals, rechecking the spatial grid when the listener moves half a metre or the static geometry changes. The listener uses the head position and the camera axes. For a placed source the spatial panner applies distance once. `airCutoff` narrows bandwidth in Hz beyond the near field. `PlayerHearing` supplies `audio.transmission(point, source?)` for obstructions. The transmission is an energy fraction. For gun bursts a shooter can reuse a path for up to 150 ms within 20 cm of both endpoints, subject to the static revision. UI and gameplay visibility are separate.

The persistent inventory uses `new WorldAudio({ samples: false })` for
`grab()` and the optional sortie bank (including the deck bed). Its eight voices skip
world noise, room impulses, weapon banks and field synthesis. Full worlds
reuse read-only generated clips at the same sample rate. Voices, playback
limits, routing and gain belong to the individual context.

Games can supply `battleMusic: { tracks: [[title, videoId], …] }`.
On `mode.player.inBattle`, each local view plays one random track and loops it in a visible
[YouTube player](https://developers.google.com/youtube/iframe_api_reference).
Sight of a combat target or an automatic sentry's valid firing solution marks
active players within `battleMusic.range` metres of the friendly participant.
The direct target is always included. Each worker snapshot carries its own flag.
Only with nonzero `settings.sound.master` and `settings.sound.music` (default 0.3),
the view prepares one paused 200×200 player at setup or in the options menu.
The HUD compensates for display density on resize. The iframe viewport and
its physical onscreen footprint both stay 200×200, without clipping its controls.
On contact it shows the player before requesting playback. While stopped it keeps
the same layout size but hides the player from sight and hit testing, avoiding
an iframe resize on each encounter. The sliders' product sets the volume. The 1.5 s rise starts on
playback. Losing sight for 5 s starts a 2.5 s fade, reversible until playback stops.
Pause and hidden tabs suspend playback. When autoplay is blocked, use Alt to
release the pointer and the player's own controls to start playback.

`hurt()` plays an incoming hit independently of the local shooter's
`hit(weakPoint, sound)` and `kill()` confirmations. The existing
`audio.play` event carries the hurt command, including across the worker.
`whiz(volume, at)` and `clink(volume, at)` place one-shot clips at the
nearest passing point or the grenade's point of contact. Clip limits
affect playback only. AI hearing still receives its own events.

In modes with `listening`, hits within 50 ms share a single contact.
Weak points use a faster attack sound. The reticle confirms a down.
In other modes `kill()` still plays its own cue.

Starts inside the cooldown are skipped. A refused start leaves existing
tails playing. When a new voice starts, the bank checks for any reassigned
slots before fading older voices. The optional `congested` budget
overrides `voices` and `gap` during output stalls. Sets sharing the same
`mix` object (`{ window, level }`)
attenuate subsequent arrivals using the audible gains of recent, live
voices. The window is in seconds and the reference level is a linear gain.
Two separate output compressors feed one soft ceiling with 6 dB of input
headroom. Normal signals retain their gain.

`prepare()` reserves 64 voices per world context with five source slots each.
It resolves after sample decode and fire mixing. The first attached layer connects
the selected direct, stereo or 3D path to its bus and optional reverb send. The
last layer disconnects it. Only synthesized layers use the envelope nodes.

An optional fifth argument to `bank.play(audio, name, options, delay, group)`
receives `group.add(voice)` when a sample starts, including after queued decode.
Check the captured `voice.order` before fading a previous sound. In spatial
play the gun mix normally keeps 12 recent world shots and 6 local shots across guns.
Older tails fade over 55 ms. Weapons using the same sample array share
one report per bearing within 22 ms and 30 degrees. The comparison uses
levels before overlap attenuation so an opposite shot cannot cause duplicate
starts. A shot over 3 dB louder can still play. These are playback limits only.

`resume()` wakes the prepared context on input. On a live spatial listener,
`engine/audio/output-watch.js` checks the render and available device clocks
every 250 ms. After successful playback, an unexpected suspension can resume.
A running context with active sources and a frozen clock for 1.25 s after
detection gets a suspend/resume request. A device clock stuck at zero counts
only after a positive timestamp during this uninterrupted run. Initial zeros
are ignored. Retries are at least 3 s apart.
Explicit pause and disposal take precedence. No device selection changes.

On contexts exposing cumulative `underrunDuration` in `playbackStats` or
`playoutStats`, 10 ms of new missing output in a check sets `watch.congested`
for 3 seconds. Each further such check extends the period. Missing counters,
device latency and older losses leave normal playback intact. This signal
never restarts the context. A sample limit can opt into a temporary
`congested: { voices, gap }` budget. Blast and laser sounds then keep two tails.
Only sounds subject to the cooldown double their minimum interval. The gun mix keeps six
world shots and folds overlapping reports within 45 ms and 60 degrees.
Louder arrivals can still play. Local shots, loops and HRTF stay unchanged.

`createSampleBank(sets, loops, limits, variants)` can pre-mix alternate recordings
once after decoding. `variants[name]` lists takes, each an array of `[sourceName,
gain, speed = 1, delay = 0, skip = 0, fade = .001]` layers (times in seconds).
Use `variant: 1` for the first mix. A zero or missing take uses the original set.
Each uses the existing set's cap and one playback voice. With optional
`accent: { offset, reach }`, takes above the offset within reach bypass the
repetition gap. Each starts separately, even on the same tick. Outside reach
the corresponding ordinary mix uses the normal cooldown. Both share headroom
and release the oldest tail when full. Friendly explosive weapons use
`sound: "muffin"` at three physical blast weights up to 55 m. The orbital charge uses `muffinFull` for the original
recording and the same heavy mix at a distance. Pods use a landing thud. Drones use `sound: false`
both when shot down and on impact. The incoming shell still sounds once.

`voice({ gain, at, relative, pan, cutoff, lowCut, send, life, bus, mix })` returns
a borrowed voice for `noiseLayer(out, buffer, options)`,
`toneLayer(out, options)` or `sampleSource(out, buffer, delay)`. Do not
retain a finite voice across events. A full pool ranks (`engine/audio/voice-pool.js`
`take(options, life, priority, audible)`) uses `mix.rank` from `content/audio/mix.js`.
In ascending priority, beds, ordinary placed sounds, local actions, contact or speech, and close warnings.
Below threshold a placed focus cue keeps ordinary world priority. Among equals, rank by
how loud each is heard now (`gain` times the listener's distance fall-off,
`heard(at)`; a one-shot fades over its life, a loop counts as last `set`). A new
sound takes the voice heard least when it outranks it and stops its sources;
else it is dropped and gets the pool's `sink` (a muted voice: callers need not
check; `playSample` makes no source for it). Only a successfully started, sufficiently audible accent can duck the mix.
`engine/audio/output-mix.js` applies one envelope per group after user controls. Warnings keep the effects
slider but use the feedback limiter. Overlap takes the lower level and extends the hold.
`voices.stats` counts `started`, `stolen`, `dropped`. Playback creates the
one-shot Web Audio source nodes. The input gain, filters, panner, send and
layer envelopes come from the pool. Events: `footstep, door, whistle, weapon(event, kind),
shot, clink, explosion, fire, swish, roll, punch, pin, bleedTick, hit, kill`.
Add a sound as a method here and call it as `ai.audio.name?.(...)`. AI hearing
is separate (`emitGunshot`, `ai.sounds`; see `docs/sound-contract.md`).

For local motion, `footstep(volume, at = null, side = 0)` accepts −1 for
the left foot and +1 for the right. Each foot plant sends `audio.play`
and `ai.soundStep` with the ring radius on that player's `game` channel. The local
view plays the step and its tutorial ring together. A direct sound can use `pan` without
a position. In spatial modes `roll(volume, at, direction)` uses the local
dodge's unit XZ vector. Other actors omit `direction` and stay at their
world position. With `relative: true`, `at` is a world-axis offset from
the listener. Call `listen` first. The source follows the listener with
the same 20 ms glide until its voice expires or is reused.

Where a sound is placed (`at`): by default the stereo pan `panOf(at)` (clamped
±0.85, `viewportPan`), no distance fall-off. `setListening(spec)` (a game's
rules `listening`, e.g. `content/games/shoulder.js`: `{ panning: "HRTF",
distance: "inverse", near, rolloff, far, fadeIn, loops: { reach, full } }`) gives every pooled voice a
PannerNode once (`engine/audio/voice-pool.js` `spatialize`; no nodes made per
play) and routes placed sounds through it: the distance fall-off and before /
behind / above are the listener's. `listen(at, frame)` puts the context's one
listener at `at`, turned as the camera frame looks (`engine/audio/listener.js`
`placeListener`; `ui/game/player-hearing.js` does it every frame at her head).
For HRTF output above 48 kHz, preparation compares two 100 ms offline
renders with a source in front. When the device rate produces a louder
response than 48 kHz, the pool trims that path only. The result is cached
per rate. Missing offline support leaves the gain at unity.
Changed source positions update the distance filter at most every 100 ms with a 55 ms glide. A held voice moves with `voice.place(at)` (30 ms glide); a sample-bank loop
(`SFX.loop(...)`) with `loop.place(at)`, `loop.set(level, rate)`, `loop.stop()`
(`loop(...)` returns null when all voices are louder). For a moving world
source, `voice.place(null)` and `loop.place(null)` send the same source to
the listener's direct output. The next world point restores 3D sound at
that point, keeping playback phase, bus, filters and the distance curve.
If a louder sound
takes a loop's voice, `loop.playing` becomes false. `ActorHums` and
`VehicleSound` retry on the next update. A placed loop rises from 0 over
`voiceOptions.fadeIn ?? listening.fadeIn` seconds. Call `set` each frame.
Running sounds of actors: `view/audio/actor-hums.js` `ActorHums` (a profile's
`hum`, `content/audio/actor-hums.js`; the nearest few loop, placed each frame):
with `listening.loops` they are heard from `reach` m and rise straight to full at `full` m,
on top of the panner's fall-off. Optional `cutoff` (Hz) uses the loop voice's
low-pass filter. The tank's `motor` loop carries the low exhaust rumble.
Only movement adds the separate `treads` rattle.
The air drone's 910 Hz filter and `rolloff` apply only to
the rotor. Its 1690 Hz dive warning retains the listener's distance curve
and accelerates from 3 to 12 pulses per second. Warnings have their own
`nearest` selection. Staggered warnings share the nearest active group's
power budget. Simultaneous pulses also cap their combined gain at the
strongest pulse after distance attenuation.

## Runtime render objects

`view/core/runtime-objects.js` defines scene-owned fixed pools with
`defineRuntimeObject(capacity, build, { reset, dispose, warm, warmAll, prepared })`.
The capacity can be a function of the raid passed to `prepareRuntimeObjects`.
`prepared(objects, raid)` runs once on a pool's objects at load and may return a
promise; `prepareRuntimeObjects` resolves with them all and the loading draws
wait for it (the item cards' pictures, `view/world/geometry/ground-items.js`), or
until the raid is cancelled. A wait on the network needs its own deadline there.
An SVG read as an image shows no picture file named inside it: draw the file
itself (`itemArt(kind)`, `ui/inventory/icons.js`).
`prepareRaidRender` builds the reserve and draws retained slots under the
loading shield. It shares `textureUploads(materials)` from
`engine/render/staged-prepare.js` with the ready room. This collects each
loaded image texture once from the materials and their uniforms, excluding
render targets and depth buffers. Uploads run in batches while programs
link. A single upload may take longer than the 12 ms batch budget. All
warmup draws still run before play, including on drivers without parallel
compilation.

Borrow with `acquireRuntimeObject(scene, definition)`, set
the live transforms and effect state, and attach the object to its scene.
An exhausted pool returns `null`. Keep the simulation running if a cosmetic
slot is unavailable. `releaseRuntimeObject(object)` detaches the object,
runs its reset and returns it to the reserve. Traversal teardown disposes
both held and idle slots. Keep shader-only fixtures in `defineRuntimeWarmup`.
After a warmup draw the fixture releases its geometry, its materials' private
textures, skeleton bone textures and batched or instanced data. Disposing
the material here could unlink a program before its first use. The bundled
Three shader cache uses weak material keys so a discarded fixture and the
images in its uniforms can be collected while the program remains linked.
Continue to dispose the materials and textures of actual gameplay objects
when their owners release them.
If a warmup mesh borrows a live actor's geometry or skeleton (the shield), mark
that mesh `userData.borrowed = true`. Teardown skips disposal of that object's
resources. Children still follow their own ownership rules.
What outlives a raid (the renderer's `worldUI`, a cached model) must hold nothing of it: detach marks
and dispose clones' skeletons in the raid's own `dispose`. `tileMap(id, span)` returns the caller's own
texture copy (disposed with its map); a cache that keeps it marks it `userData.shared` (`pathMaterial`).
Captures drawn before the scene each frame (`RenderSystem.presentationPasses`,
the own body's depth) are called as `prepare(warmup)`: the warmup draw runs
`preparePresentationPasses(true)`, and a pass then draws every variant it can
draw in play, in or out of view (`PlayerBodyDepth.warm`).

### A root shown outside a loading screen

`engine/render/staged-prepare.js` `stagedPrepare(renderer, root, camera, scene)`
for a root built in a frame-drawn screen with no loading shield (the ready
room's character, `view/game/ready-stage.js`). Call `work.step()` each frame
before the draw until `work.finished`, and draw the root only in frames where
it returned true: textures go up one a step, programs link in the driver,
then each program's first draw is made a few a frame at a size no pixel shows
(the driver builds its shaders at the first draw), and its shadow casters
cast only after its first picture. While `work.miniature` is true, skip rig and
cloth updates that depend on world scale. `work.cancel()` hands the root back early.
Pair it with `renderer.programFallback = () => null` round the screen's draw
so a program still linking is left out of a frame instead of waited on.
Measured 2026-12-19 (780M, ready room): one 2.6-3.2 s frame became frames of
0.26 s or less.

### Creation seal and shader fallback

`engine/render/creation-seal.js` `creationSeal` (installed by `RenderSystem`)
watches every Object3D, Material, BufferGeometry, Texture and shader program
three makes (a hook the build plugin `tools/three-webgl.mjs` adds to three).
The frame loop opens it for each live frame of a loaded raid or shelter
(`open(label)` / `close()`; loads close it). A creation inside an open frame
is a miss: development builds throw at the `new` (a headless run fails there),
production builds make it and record it. `reedline.creations()` (dev API) or
`creationSeal.report()` lists misses (`kind`, `type`, call site, count);
programs are recorded, not thrown, and the dev late-shader guard names their
draws. The guard arms when the loading screen lifts (`.raid-preparation`
removed or `.lifted`); its first draw under the black primed iris is still
loading. Build what a raid can show under the loading screen
(`defineRuntimeObject`, the spawn pools, `defineRuntimeWarmup`) instead.
`creationSeal.allow(fn)` permits creation for a rebuild the player asked for
(an option change), never for effects or spawns. Shader programs linked inside it
(`renderer.compile` in the rebuild) are kept in `creationSeal.allowedPrograms`, which the
dev late-shader guard passes. `creationSeal.created` counts
all creations by kind (the profiler's new-Object3D count).

Program churn: three calls `renderer.programReselect(material, object, lights)`
(build plugin hook) on every full program re-selection (`getProgram`:
parameters, cache key and lookup, with no compile). A material re-selected in
`RESELECT_RUN` (3) open frames in a row is churn: development builds log one
`[REEDLINE SHADER RESELECT]` console error per material (headless smoke
fails), production builds list it in `report().reselects` (`material`,
`object`, `reason` `lights` or `version`); `report().reselected` counts all.
`lights`: drawn by a pass with another light list (draw it through
`renderThrough`); `version`: `needsUpdate` set every frame. Output colour
space or tone mapping changes (the bloom glow target) take three's cached
variant path and are not churn.

While the seal is open the renderer never waits on a program the driver is
still linking (KHR_parallel_shader_compile): a built-in mesh material is drawn
with an already linked unlit stand-in of its colour, anything else (custom
shaders, shadow depth, lines, points) skips that draw, and the real program
is used from the first frame it is ready. The stand-ins are linked under the
loading screen on every geometry family (plain, skinned, instanced, batched).
Loading draws keep three's blocking path, so the warmup still links and
uploads everything. Measured (780M: the player's 27 materials switched to a new variant at once, 6 new programs):
the frame took 452 ms blocking, 35 ms with the fallback (the remaining cost is
three building and the browser validating the shader source).

### Shader basics: hash, time, safe normalize

`engine/render/shader-basics.js`. Every shader uses these instead of its own.

GLSL: `SHADER_BASICS` (a string, guarded by `REED_SHADER_BASICS`, so twice is
harmless): put it first in a ShaderMaterial's shader, or after
`#include <common>` in `onBeforeCompile`. WebGL2 (GLSL ES 3.00: three adds it
to every ShaderMaterial; a RawShaderMaterial needs `glslVersion`).
- `reedHash(float | vec2 | vec3)` → `[0, 1)`, `reedHash3(vec2 | vec3)` → `vec3`:
  PCG (`reedPcg(uint)`, `reedPcg3(uvec3)`) over the float's bits. Any input:
  lattice cells (`floor(p)`), pixels (`floor(gl_FragCoord.xy)`), seeds (pass
  the seed as another component: `reedHash(vec3(cell, seed))`). No
  `fract(sin(x) * 43758.5453)`: it loses bits on large inputs and differs between GPUs.
- `reedSafeNormalize(v, fallback)` (`vec2`, `vec3`): `fallback` where `v` has no length.
  `reedSafeDivide(a, b, fallback)`: `fallback` where `|b| < 1e-8`.

Time: shaders never get unbounded seconds (a float32 steps 2 ms after 4.5 h).
- `shaderTime` (`{ value }`, share it into a material's uniforms): the clock in
  seconds, wrapped at `SHADER_TIME_PERIOD` (3600, a multiple of the ocean sim's
  300 s loop and the line boil's 0.5 s). A shader reading it must loop in a divisor of 3600.
- `shaderTimePhase(period)`: where an effect is in its own loop, cut on the CPU in
  double precision; for loops set by data (a scroll speed, a tile size). Users:
  river ripples (84 m of scroll, `river-water.js`), the fleet laser's flowing
  map (`support-calls-view.js`). Cloud shadows wrap their own slide per tile
  (`slideCloudShadow(shaderSeconds())`), the line boil reads `shaderTime`.
  The ocean sim (`water/ocean-sim.js`) steps its own time by dt, wrapped at its 300 s loop.
- `shaderSeconds()`: the unwrapped seconds (CPU only).
- Driving it: the game frame loop calls `advanceShaderTime(dt)` (game time: it
  stops while the raid is paused, a manual clock steps it exactly);
  `RenderSystem` calls `tickShaderTime(performance.now() / 1000)` each frame,
  which moves it by the page clock only on pages without a frame loop
  (editors, previews). `skipShaderTime(seconds)` / dev API
  `reedline.fx.shaderTime(skip)` move it on (hours) for tests.

### Post anti-aliasing

`PostAntialias` (`engine/core/post-antialias.js`, docs/antialias.md) runs SMAA
when the canvas has no MSAA (`render.canvasMsaa`) while `postAntialias()` is
true (view renderer: `settings.graphics.antialias`). `FramePasses` calls
`present(frameTarget)` after the main scene (bloom included): edges and
weights read the frame target's colour, the blend writes every canvas pixel.
Before a raid: `await render.frames.ready()` (SMAA lookup textures uploaded),
then `render.frames.warm(scene, camera)`: `PostAntialias.warm` draws edges,
weights and blend once (programs linked; buffers at the canvas size with SMAA
on, else 1x1). Turning SMAA off in a raid gives the buffers back (1x1).

### Scene rendering and generated texture pages

Add ordinary Three objects and prefabs with `scene.add(root)`. The engine
selects display LODs, updates the visible transform hierarchy and culls draws.
Hidden branches are pruned. An unchanged local position, quaternion, scale
and pivot keep their composed matrix, and unchanged ancestry keeps the world
matrix. Explicit Three queries such as `getWorldPosition` and
`updateWorldMatrix` still resolve hidden anchors. Code that reads world
matrices between pose writes (arm IK, held weapons) calls
`refreshWorld(object, parents, children)` (`engine/core/scene-matrices.js`)
instead of `updateWorldMatrix`: the same matrices through the scene update's
change records, so unchanged nodes are not composed again and the frame's
scene update only compares what was refreshed. Code writing a manual local
matrix sets `matrixWorldNeedsUpdate`, or forces the update
(`updateWorldMatrix(false, false, true)`) before freezing it: three 0.187
composes a world matrix only when one is due, and a frozen object keeps the
world it had (static-world.js cell chunks: a wood's trunks kept the identity
and the world query put their colliders round the map's middle, 2026-12-19).
Authored fixed placement uses `updateStaticPlacement(root)`.

Compatible meshes batch automatically when they share geometry, material,
layers, draw order and shadow settings. A material can join a batch
with its stencil reference and write mask preserved when the stencil test
always passes, failed tests keep the existing bits and depth winners replace
them. Order-dependent stencil operations use individual draws. A transparent
material batches as it is: the batch draws its instances back to front and
sorts among the other transparent draws at the instances' centre. A batch is
named after its first member's nearest named node (the profiler's draw rows). Compatible
skinned bodies and their outlines use the same instancing path. Late objects, reparenting, visibility
and material changes are reflected on the next draw. Raid preparation reserves
buffers and shader variants for attached objects and detached pool leases.
Compatible skinned meshes share draws across actors using a bone palette for
each instance in the color, depth and shadow passes. Character creation also
runs the existing rigid-piece skin merge on eligible body and equipment
groups. They keep their original pose nodes. A piece whose only children are
outline twins (an ink hull) merges too; the twins hide with it and the merged
mesh takes the actor's outline. Merged meshes of one material family share
one material across actors, so a crowd of them is one batch. A mesh that
carries its own outline twin gets no second one from `attachOutlines`. Use `mergeVisuals: false` on an
appearance or character whose independent parts must remain drawable.
A rigged model drawn whole (`view/actors/rigged-appearance.js`: the drones)
loads with `preloadSkin(url, lodRange, { mergeParts: true })`, which runs
`engine/core/skinned-merge.js` `mergeSkinnedParts(root)` on the file as
loaded: sibling skinned parts with one material, bones, bone inverses, bind
and transform become one `SkinnedMesh` per material (vertices concatenated,
each where it was). Only rigid parts join (every vertex wholly on one bone)
whose bones no other part of the group uses, so the outline hull, clustered
per bone, is the parts' hulls. `<stem>_LOD<n>` levels merge per level under
one stem built from the parts' stems (`a+b+c_LOD0`), and only when every level
of that stem set merges, so `installProjectedLods` still pairs them. The
parts' GLB extras stay in `userData.mergedExtras`.

For a skinned GLTF rig, call `bindInstanceRig(mesh, flash, eyes)` from
`engine/render/instance-appearance.js` after installing the per-actor draw hook.
Keep those vectors alive. An eligible opaque rig carries its local light in
`reedInstanceLook`, its eye state in `reedEyes` when needed, and the face
weights in Three's instance morph texture. Its shader uses the actor's
world transform for normals, lighting and the head's shadow sample. A stencil
wrapper must preserve the hook, shader and shared light uniform. Transparent
rigs, other morphs and unrelated callbacks keep their own draw.

The renderer reserves full-height palettes at load. The WebGL build reads
`texture.userData.streamRows` on an ordinary contiguous DataTexture upload
to limit it to the active rows from zero. Leave it unset for a full upload.
Do not combine this with update ranges. A second mesh can read another
batch's texture for the same draw only if all its rows, in order, have
identical skeletons and palette revisions. Each batch owns and disposes
its original texture. During a draw, only active batch meshes appear in
`LiveInstances.root.children`. The complete pool returns on `end()`.

For a live instance stream with a fixed Float32 array, reserve its snapshot
using `prepareLiveAttribute(attribute)` and call `uploadLivePrefix(attribute,
count)` once packed. Only this path may write the array and request uploads.
An unchanged prefix keeps the current version and any pending upload.
Effects rewritten every frame can keep `uploadStreamingPrefix` directly.

Actor roots registered in `render.actorRoots` (children of the scene) are the
actor crowd (`engine/render/crowd/actor-crowd.js` `ActorCrowd`, `render.crowd`):
the scene's matrix walk leaves them out, and each frame the live instances'
collection runs the crowd, which takes every drawn unit in one pass over its
compiled plan (built from its flat tree, `engine/core/flat-tree.js`, and
rebuilt when a node in it gains or loses a child or a ground mark):
- a skeleton whose bones are posed by quaternion (`poseByQuaternion`) is flat
  numbers (`crowd/posed-skeleton.js` `posedSkeleton(skeleton)`): each bone's
  matrix in its rig's space (the bones' common parent), worked out after a
  pose and only then. The bones are not walked; a bone's world matrix is
  written only where a non-bone hangs on it (Allet's visor) or when three
  still draws a part skinned to it. Skin palettes come from these rig-space
  matrices, so an actor that only moves recomputes none. `posed.chain(i)`
  gives a bone's rig-space matrix from its current locals mid-pose (the arm
  IK reads its joints there). A pose marks its skeleton by writing any bone
  quaternion; a bone moved by position alone is marked with `markPosed(bone)`.
  The mark counts writes and every Skeleton over the same bones reads the one
  mark (`sharePoseMark`), each keeping the count it last saw: a body in two
  meshes with a Skeleton each (a body and a head, two LODs) all follow the pose.
  A skeleton with an unposed bone, a pivot or roots under different parents
  stays on the node path.
- its other nodes take the scene's one world-matrix rule from arrays kept per
  plan (`scene-matrices.js` `updateNode`);
- its drawn parts go to their batches with a record kept until the part
  changes (material, version, map, geometry, layers, shadow flags, render
  hook); a part alone in its batch still batches; a part out of the view and
  of the shadow's counts as drawn.
A unit whose every drawn part went into a batch this frame is hidden for the
draw so Three does not traverse it. A light, line, ordered group, ground mark
or unbatchable mesh keeps the unit in Three's traversal; its batched parts
then leave Three's draw (layers 0) and the skeletons it skins with get their
bone world matrices. Before its walk a unit runs `root.userData.beforeDraw`
once a frame (a presentation that animates while drawn, such as a held fall
clip; the scene walk runs it for its other roots). `render.crowd.update(scene,
camera)` walks the units' matrices alone (a draw outside the frame's own, the
raid warmup). Flags a unit's nodes carry (`renderPipeline`, `skinJoint`,
`groundProjectionReceiver`, a group's `renderOrder`) are read when its plan is
built.

A presentation copy of a material that differs only in emissive, opacity or
transparency (a hit flash, a fall's fade: `view/game/occlusion-stencil.js`
`cloneLookVariant(original)`, which calls `registerMaterialVariant(copy, base)`,
`engine/render/instance-look.js`) batches with its base: exact batches draw a
copy of the base (`lookMaterial(source, transparent, shear = false)`, cached
by source, transparency and shear) whose shader reads `reedInstanceLook` = (emissive x
emissiveIntensity, opacity) per instance; a see-through copy goes to the base's
see-through twin batch, which raid preparation draws with the base so its
program links under the loading screen. A copy that changes anything else
(stencil, shader) is not a variant and keeps its own batch.
Set `geometry.userData.instanceShear` only for non-skinned exact instances
with sheared transforms. This selects the inverse transpose for normals,
for example on fence wire following a slope. Ordinary batches keep the
cheaper rotation and scale path.
A rigid part with detail levels of its own (Allet's visor) batches per level and
keeps that level's shadow material.
Units that receive the sun's shadow and units that do not (under a roof,
`view/game/player-vision.js`) draw in separate batches. Raid preparation calls
`LiveInstances.prepare` once with every unit outdoors and once with every one
indoors (`PlayerVision.eachShade`), so either batch has room for them all and
an enemy walking through a door makes nothing. Another state that splits units
between batches in play needs the same.

The main view calls `SceneMatrices.update(scene, camera, true)` to collect
loose mesh and sprite candidates in transform order. Pass that object as
`sources` for the same draw only, with the same visible hierarchy.
Custom transform roots keep their own subtree walks. Omit it for alternate
views, warmup draws or changes of hierarchy. The actor crowd still walks
its own roots.

`LiveInstances.begin(camera, shadowFrustum, canCast, shadowCamera, sources)`
uses the union of camera and light coverage. Passing the sun camera lets
opaque batches pack its casters first and shorten only that shadow draw.
For off-screen static instances, `shadowReaches` tests a sphere swept along
the sun direction against the view. The shadow-only layer keeps valid
off-screen casters out of the colour draw.
Any other light uses the complete batch. See-through batches retain their
depth order. Call `StaticShadowCache.alignDepthForBlit()` before updating
the light frustum. The cache matches depth along the light axis as well
as the two axes in the map and recentres before a stale map is replaced.

Items dropped on the floor (`view/world/geometry/ground-items.js`) are readied as
they will lie: their pools take the occlusion materials at load (`prepared:
prepareBlockers`, `view/game/occlusion-stencil.js`, as held guns do), and their
batches are reserved with the casters off, as `StaticShadowCache.hold` leaves them
(`asHeld`, `engine/core/shadow-cache.js`). A mesh marked `userData.liesFlat` (the
icon cards) takes no occlusion copy, so every kind of card shares one batch.
A material swapped onto a unit in play keeps the occlusion state too: a windup
tell's light copy (`view/fx/tell-lights.js`) is itself an ordinary blocker
(`setOcclusionStencil(copy, false)`), and the rig gives back what each part wore
when the tell began (its load-time occlusion copy), so a drone that falls lit or
after a tell needs no copy made in a live frame.
`render.movingRoots` (the player's root) are moving roots that are not crowd
actors: like actors and batches, ground marks are not projected onto them.

The static shadow cache hides its fixed LOD proxy group during the normal
camera pass. Both a cache bake and a fallback to live shadows expose it.
For a movable fixture registered in the ridge cache, set
`object.userData.siteMoved = true` when it opens or breaks apart so its
rest bounds can no longer exclude moving pieces from the view.

Shadow proxies (`engine/render/shadow-proxy.js`): a caster's sun shadow drawn from a cheap
copy. `shadowProxy(mesh, cell, contour?)` uses an optional precomputed contour index when
proxies are enabled. Rig actors share that geometry with their outline for the part.
With no supplied contour, the function clusters the mesh's index at `cell` (vertex clustering over the
same vertices, so skinning and placed-vertex depth materials move it alike; vertices with other
bones, offsets or facing never merge; a part whose cover would shrink over 2 % or whose triangles
would drop less than 20 % keeps casting itself) and returns a copy on `SHADOW_LAYER`, which only
the sun's shadow camera sees (`seeShadowProxies`, renderer.js); the original stops casting. Rig
actors make one per part after their lines (`attachOutlines` takes only meshes that cast) (`SHADOW_CELL` 0.03 rig m, a rig file's `shadowCell` overrides, 0 = off):
Uros's shadow pass 111,855 -> 33,508 triangles with the same outline.

Set `root.userData.renderPipeline = false` to keep a subtree on Three's
ordinary transform and drawing path. Unsupported render callbacks, specialized
shaders, order-sensitive groups and incompatible geometry retain ordinary
draws. A shader that implements per-instance attributes may expose
`material.instanceAppearance` with a shared `material` and its `data`,
`uv`, `color` and `opacity` inputs. The shader consumes
`reedInstanceData`, `reedInstanceUv` and `reedInstanceTint` under
`REED_INSTANCE_DATA`, which the live instances define on that shared
material in both shader stages when they reserve its batch (three defines
`USE_INSTANCING` in the vertex stage only, so a fragment stage that tested it
drew every instance with the shared material's own uniforms). The shared
material draws only in batches. The muzzle flash (`engine/flash-effect.js`) uses one draw per kind.

`TextureAtlas` provides fixed-resolution pages, padded tiles and a shared
texture source. Use `tile.view()` as the map on an ordinary compatible mesh
or sprite. The engine gets the page and UV rectangle from the view, and the
tint and opacity from its material. Reserve tiles during preparation and
redraw mutable text into its region. Contact discs, ground item cards,
downed-actor marks and actor labels all use this path. A sprite whose map is
in no atlas is its own one-tile page (the whole texture, or none for a plain
sprite): sprites sharing that texture batch as tiles do (an effect's glows,
glints and tells, one draw per texture). Such a sprite on an actor batches
only with others, as a loose one does, so a one-off texture makes no batch.

Static placement cells keep their own LOD, culling bounds and gameplay
objects. The spatial batch combines eligible instanced cells (and the plain
meshes of hideable props) at draw time by geometry, material and LOD; branch
visibility is read once per ancestor a frame, and an outline whose colour
changed draws as itself until it is back. Twins that own their lines
(`userData.ownLines`: a cover's mark) batch together in a material of the
batch's own (`actors/outline.js` `batchOutline(twin)`), apart from the shared
twins of that colour. A shared variant of a line (`derivedMaterial`: a cut
trunk's) batches with the twins drawn with that same material. A LOD whose
every level draws through a batch is hidden from three for the draw once its
shown levels went into batches (`hideWholeLods`; shown again in `end()`): three
neither walks its subtree nor updates it again. Which LODs are whole is read in
`prepare`: nothing (a light, a mark, a late outline) may be added under one after
it. The main and live sun-shadow frustums select cells independently.

For a fixed instance cell whose levels all cast shadows and share one
`instanceMatrix`, `StaticShadowCache` (`engine/core/shadow-cache.js`) keeps
one sun-only instanced mesh using the nearest level's geometry and depth
material. The camera can switch to a billboard without changing the shadow.
A bake culls these meshes against the expanded sun frustum. The 4096 limit
caps texture resolution only, so the cached box still spans 1.5 times the live
box at high quality. The map owns the meshes and their shared buffers until
`disposeWorld`. Moving or hideable cells and LODs with a blank level retain
live shadow selection.

A map seen far across (a level camera) names `drawCell` (m) in its document
(`content/maps/mapgen/hd2-field.js`, 96): `compileStaticWorld({ drawCell })`
cuts the ground in cells that wide and calls
`partitionInstances(root, held, drawCell, { merge: true })`
(`engine/core/static-world.js`), which puts fixed instanced meshes of one
geometry, material and flags in shared cells under the root whatever element
placed them, small ones (under 64) too. A source with detail levels of its own
(`registerInstanceDetail`), several materials, data that is not plain values,
or under a parent that is turned, scaled, hidden or carries data of its own (a
building, a roof, a cover), stays as it was. Merged cells are frozen scenery:
their shadows come from the static shadow cache, as large batches' did. Collision placements (`userData.collisionInstances`) move to the root's
frame with their cell. Without `drawCell` nothing changes (32 m cells, each
source alone).

## Utilities

`engine/lib/math/scalar.js` (`clamp`, `lerp`, `smooth`, `random(seed)`, `segmentDistance`,
`angleDelta`, `smoothDamp(spring, target, time, dt)`: a critically damped spring's step on `{ value, rate }`, Unity's SmoothDamp;
`springStep(values, i, frequency, damping, dt)`: an underdamped spring toward 0 on a packed row, value at `i`, rate at `i + 1`, exact for any dt (overshoots and swings back; the hit sway's)), `engine/lib/mixin.js` `mixin`,
`engine/lib/math/hypot.js` (build.mjs injects it for every `Math.hypot` in the bundles: V8 does
not inline the native one, which boxed its numbers on every call; keep writing `Math.hypot`),
`engine/lib/object-shape.js` `ReuseList` (a list refilled every frame: `items[0 .. count)`,
`push`, `clear`, `cut(n)`; V8 frees an array's storage when its length is cut to 0, so
`length = 0` on a per-frame list made new storage every frame) and `sortPrefix(items, n, compare)`
(in-place insertion sort of a short prefix, no comparator boxing),
`engine/lib/page-waits.js` (`nextPaint()`, `delay(ms)`, `yieldTask()`: rAF/setTimeout in front, unthrottled task/worker-timer waits in a hidden tab, so loading keeps going in the background; use them for loading waits, not raw rAF/setTimeout), `engine/core/rigid-visual-cache.js`
`RigidVisualCache` (compile once, reuse merged visuals; `compile(root, key, protected, true)`
bakes plain palette colours into one vertex-coloured mesh and returns false when the root
does not qualify; gun models compile frame, slide, pump and magazine this way so every copy
shares them and a squad's guns draw as live instances),
`engine/core/static-world.js` `batchSubtree` (same-material meshes merged; `keepParts` keeps the
source pieces in `geometry.userData.parts` so `attachOutlines` draws each piece's own hull in one mesh).
The optional final `cellSize` argument groups root-level scenery batches by
world X/Z cells. Keep terrain chunks and meshes owned by a camera LOD intact
through the later raid batching. Terrain chunks share vertex buffers and carry
their own index ranges and frustum bounds.
For colour-baked rigid parts, each source geometry may carry `userData.outlineColor`
(a linear-space `THREE.Color`). When every retained part supplies it, `attachOutlines`
keeps those individual hull tints in vertex colours instead of averaging the merged mesh.
`view/actors/chibi-skins.js` uses this for opaque untextured toon leaves; textured skins
and transparent parts retain their original materials and draws.
A material may name its line's tint itself: `userData.lineColor` (linear r, g, b before the
darkening; in a GLB the material's extras). Give it to a model whose texture is an atlas, or
whose levels have textures of their own and must keep one line (the cars).

A source material with `userData.lineLook = "crayon"` gets the crayon line
(`engine/render/actors/outline-crayon.js`): its twin draws the band outside the silhouette
(`crayonShader`, one shared material for all such twins) and the material itself, wrapped with
`crayonSkin(material)` after `niloToon`, inks the band inside it (it stays batchable;
`crayonInside(shader, at)` is the same edit for any shader, given where its lines go and its normal,
view, colour and rest-position names, `shown: true` when the colour is already sRGB, and `scale`: a float vertex
attribute the band's width is times, as the hull's `outlineScale` (a rig's `ow`): a rig actor's surfaces).
A bare speck in the inner band shows the surface at most `CRAYON.speck` (linear luminance) lighter than the
ink, so a white surface's specks read like the elves' darker tooth, not as holes. The view
gives the paper height picture once (`setCrayonPaper(texture)`; until it loads the plain line
draws). Numbers in `CRAYON` (width, boil, `near`: full width up to that many metres, then thinner
with distance).

## Testing and tools

- Frame profiler (`engine/profiler/`, Unity Profiler + Frame Debugger): F9 in any
  build (or `?profiler` from load) opens it; closed, no hook is installed.
  `frame-profiler.js` `profiler` (one shared instance like `simClock`):
  `attach(render)`, `setEnabled`, `beginFrame(now)` / `endFrame()` (frame loop),
  `enter(label)` / `exit()` nested sections (self time), `enterDetail` /
  `exitDetail` (the same, timed only with the profiler open: skipped in the
  light mode below, e.g. the parts of `뷰: actor.pose`), `lapDetail(label)`
  (closes the open detail section and opens the next on one clock reading: a
  run of n sections takes n + 1 readings; the work between two counts to the
  next; 0.11 → 0.07 µs a section in Node, `frame-profiler-light.test.mjs`), `add(label, ms)`,
  `watch(label, owner, key)` (wrap a method while profiling), `mark(type)`
  (event lane), `syncGpu` (gl.finish wait), `toJSON()`. Per frame: CPU by
  section (frame loop pieces, rule regions between the `profile-*` boundaries,
  every view event type `뷰: <type>`, the RenderSystem steps in
  `render-probe.js` `RENDER_SECTIONS`), GPU ms per pass (timer query per render
  target / shadow segment), draws/triangles/program switches per pass, draws by
  source (`scene branch › named node · material`, CPU ms), shader links and GL
  creations/uploads with the draw that caused them, new `Object3D`s, view events
  (first-in-raid marked), `between` (browser style/layout/paint/composite/vsync),
  Long Animation Frame split, and `render.frameCounts()` (actors, off-view
  actors left out, actors drawn only through batches, world UI marks,
  matrix-walked nodes, bones left to flat skeletons, and the ground marks'
  artwork sources, objects drawn into their depth capture and opted-out
  surfaces stencilled there). A draw outside the screen pass is listed under
  its pass (`[바닥 투영 깊이] source · material`); the ground marks' two draws
  are sections of their own (`렌더: 바닥 투영 › 받는 면 깊이`, `› 자국 그림`). Three's own submit is
  split (`렌더: three 제출 › …`): its scene walk (render list init to finish),
  the sort, each draw's state, program and uniforms (`renderBufferDirect`),
  the GL draw calls and buffer / texture uploads; the self time left in
  `렌더: three 제출` is its per-object preparation (render callbacks,
  model-view matrices, lights). `frame.uploads` gives each upload by attribute
  name (or texture) and draw source as [count, KB, ms]; `frame.reselects`
  counts each time three chose a material's program again during a draw, by
  reason (`버전` needsUpdate, `조명 상태` a draw under another scene's lights,
  `출력` another render target output, `변형` instancing/skinning flags).
  `profiler-panel.js`: timeline (click a bar), sortable draw table, uploads,
  JSON export.
- Hitch record (`engine/profiler/hitch-recorder.js` `hitches`, always on in
  every build): the frame profiler's light mode (`profiler.setLight(true)`:
  no render probe or wrapped methods, sections timed 3 deep, deeper ones
  count to their parent, detail sections not opened, rule regions split at named boundaries only, view
  events counted per type (`countEvents`) but not timed: their time is in the
  region they were delivered in; one heap reading a frame (net change over
  the frame and the time after it); the last 240 frames kept) plus
  `profiler.frameStats()` (draw calls, triangles, new programs / geometries /
  textures, and the camera `[x, y, z, zoom]`: `frame.gl`), the GPU time per
  pass (`light-gpu-timer.js`: one reused timer query per pass segment — the
  shadow map, each named render target, the screen — and inside the main
  scene's draw one row per scene branch, "본 화면 · Scene › Group › Fixed
  scenery · <material>" ("화면 · Scene › …" with SMAA off): `frame.gpu`, with each row's draw calls and
  triangles in `frame.passes`; render targets carry `texture.name` for these
  rows; a record's `gpuTiming.reliable` is false when the rows add up to
  over 1.5 times the frame's wall time, as on tiled GPUs where the pass
  segments overlap). After repeated overlap (at least nine of twelve
  completed frames with results), the light recorder stops submitting
  queries for this renderer. It still counts draws and triangles per pass.
  `gpuTiming.skippedOverlap` counts affected frames in the report and
  `reliable` stays false. F9 and the separate GPU log keep their own timers.
  The profiler also exposes `profiler.onFrame(listener)` (each frame once its
  wall time is known; `null` when a raid loads). `hitches.attach(render,
  { live, context, storage })` (the frame loop): a live frame over 25 ms, or
  over twice the running median (120 live frames) and 12 ms, is stored with
  the 30 frames before it (a hitch within 30 frames joins the record; at most
  16 records, the mildest gives way). The raid's records go to local storage
  (`reedline.hitches`) in idle time, so the last raid's survive a reload;
  `save()` (F7, the pause menu's "끊김 기록 저장") downloads
  `reedline-hitches-<time>.json`: machine (GPU string, screen, buffer, DPR,
  cores), rule, live frames, median, and per record its context (map,
  enemies up / in combat, graphics settings), `steadyEvents` (types in every
  frame) and frames (`wall`, `cpu`, `between`, `waits`, `sections` slowest
  first, `events`, `firsts`, `gl`, `newObjects`, `heapKB`, `longFrame`).

- Animation golden (`tools/anim/golden.mjs`): `record --out <dir> [--root <checkout>]`
  runs `tools/anim/golden-scenarios.js` (Butter, Taida, Allet; idle, walk,
  run, strafe, crouch walk, aim, fire with a pistol and long guns, reload,
  roll and toss, throw, akimbo, punch, melee, fall; Canna's cannon stand, aim,
  move, fire) through the game's pose path with the real GLB clips in
  headless Chrome (`golden-page.js`): `performance.now`, `simClock.time` and
  `document.timeline` held, each gun's shot shake on its own seeded stream and Math.random seeded per scenario after it is built (independent of run order), the frame order
  above. Each frame keeps Float64 bone locals, torso/head nodes, gun matrices,
  drawn and rules muzzle points and hit volume matrices
  (`tools/anim/golden/`, gzip). `compare <a> <b> [--tolerance 1e-9] [--detail]`
  names the channels that differ and on which frames. `--shots <dir> --shot
  scenario:frame,...` draws those frames with the game renderer from the
  gameplay camera, close up and from the side; `tools/headless/pixel-compare.mjs
  <a> <b> [--diff <dir>]` compares two such folders pixel by pixel.
- `tools/headless/perf-pose.mjs [--dist] [--map field-mission] [--seconds] [--runs]`:
  30 enemies in a ring on the player in real time, the profiler's
  `뷰: actor.pose` total and parts per frame (a report tool).

- One command before a commit: `node tools/check.mjs [--headless]` (lints,
  unit tests, build and line endings; `--headless` adds scenarios, UI
  spacing, map fingerprints and read-only porting map data comparison).
- Lints: `tools/lint/free-names.mjs` (names used but never declared or
  imported), `unused-imports.mjs [--fix]`, `file-length.mjs` (500 lines),
  `repeated-literals.mjs`.
- Map fingerprints: `tools/headless/map-fingerprint.mjs` compares every map
  with `map-fingerprints.json`; `--save` after a deliberate map change.
- Unit tests: `node --import ./tools/tests/register-assets.mjs --test tools/tests/<name>.test.mjs`.
- Scenarios: `node tools/headless/scenarios.mjs` (run alone). The table and map
  choice live in `tools/headless/scenario-list.mjs`.
- Step equivalence: `node tools/headless/step-equivalence.mjs [--only name]
  [--out abs.json]` — the same scenarios with `step()` drawing each frame
  versus drawing once; compares dev-API state, events and the `Math.random`
  call count. Exit 0 only when every scenario is `same` and passing.
- UI spacing: `node tools/headless/ui-spacing.mjs`.
- Lint: `node tools/lint/repeated-literals.mjs`.
- Build and the other commands: see the table in `AGENTS.md`.
- Dev API in the page (`?dev` or `?ai-log`): `window.reedline` (full list at
  the top of `tools/dev/dev-api.js`): `ready, state, clock.manual, step, give,
  equip, fire, press, hold, explodeAt, throwGrenadeAt, enemy.*, observe,
  shootAt, moveTo, uiSpacing, ...`. Debug handles: `window.__reedlineRaid`,
  `window.__reedlineBunker` (with `ai-log`).
- `reedline.ready(timeoutMs = 60000)`: waits for grenade physics readiness, explosion shader warmup (`fxWarm`), and raid preparation completion.
- `reedline.clock.drawEach(on = true)`: `step()` waits one animation frame per
  fixed step and draws each one (`false`, the default: frames back to back,
  then one draw). `clock.manual(false)` turns it off again.
- `?manual-clock` (with `?dev`): the manual clock is on from `installDevApi`,
  so nothing advances by real time before the first `step()`.
- `reedline.__observe = (entry) => {}`: every event-log entry as it is noted,
  with a monotonic `seq`. Recording only; the log and `events()` are unchanged.
- Live headless session: `node tools/agent/live.mjs --port 8790 --query "..."`
  with `/eval` (body = async function body, `return` a value), `/nav?q=`,
  `/shot?file=`, `/errors`.

## 실증 경로 사용 예제 (E7b3)

`tools/acceptance/proof-path.mjs`의 `await runProofPath({ load, content })`가 실행 가능한
계약 예제다. load(path)는 dist/js 상대 모듈을 Node 파일 URL 또는 브라우저 HTTP URL로
import한다. content는 `{ weapon, role, mapId, room: { width, depth, floorY?, colliders },
start, target }`다. 기본 데이터는 base-content.mjs, 시험 확장은 second-content.mjs다.

1. 표 import 전에 `selectPack(id, { [id]: pack })`을 한 번 호출한다. base 주입과
   선택 잠금 뒤 호출은 예외다. takePackInjections()는 선택된 주입 표를 pack.js에 전달한다.
2. FlatSpace(room)와 CharacterMotion을 만들고 walk로 이동한다. FlatSpace는 MovementSpace와
   ShotSpace를 제공한다. traceProjectile은 제품 intersectVolumeSegmentT 및
   engine/lib/geometry/ballistic-pass.js의 ballisticPassThrough를 공유한다. 바닥은 floorY+0.05다.
   floorAt(x,z)는 {y}, staticRevision()은 0, coverBlock/coverProtects는 null,
   lineClear/clear는 !traceProjectile이다. 동적 문·지붕·엄폐는 없는 정적 예제 공간이며
   레코드는 생성 후 고정한다. 동적 갱신에는 제품 WorldQuery를 사용한다.
3. 실제 enemyStateMethods·perceptionMethods를 mixin으로 설치하고 ThreatResponse,
   SourceNotice, SoundField를 붙인다. root 앵커 볼륨과 transform 숫자 위치·회전을 createHitPoseSource에 제공한다.
   ShotResolution 생성 전에 적 목록·position·model.hitPose를 완성한다.
4. createItem 인스턴스의 WeaponCycle.fire() 성공 후 몸 기준 명시적 총구를 prepareShot에
   전달한다. resolvePellet → finishShot → flight.advance(now) 순서다. combat.elapsed,
   적 clock, SoundField.time을 함께 전진시킨다. advance가 commitContacts를 부른다.
5. 실제 DamagePipeline(combat,null) → takeDamage → enemyDies/finishEnemyDeath →
   session.noteKill(role,mapId), perception·AI 통지 순서를 쓴다. rules/ai/damage-notice.js의
   notifyDamage(ai,victim,hostile,options{casualty,from})(from = 공격이 온 곳, ai.squads.hurt면 같은
   무리(`route.mob ?? route.group`)에 reported, trace.lastKnown이 켜진 이웃은 피격음을 직접 듣거나 현장을 목격한 경우에만 같은 위치를 받음)와 rules/ai/bullet-notice.js의
   bulletPassed(ai,origin,end,shooter,struck,options)는 AISystem도 위임하는 실제 규칙이다.
   ai는 sounds·enemies·sight를 제공한다. null/무동작은 출력 연출·음향에만 사용한다.
6. createCorpseLoot를 레이드 컨테이너에 넣고 session.transfer로 옮긴다. 메모리 저장소에
   save 후 새 GameSession으로 복원한다. E7a 소유 장부의 원래 ID, 상태·수량·소유 위치·
   부착물 부모를 비교하고 중복을 검사한다. 환경 간 출력 기록에서만 ID를 순번으로 바꾼다.

팩 형식은 `add: { items: {kind: def}, weapons: {kind: {base, ...rules}},
enemies: {role: def} }`다. items는 item-def.js의 item(...) 결과와 같은 필드다.
무기는 items/weapons 둘 다 필요하고 base는 기존 무기여야 한다. added(table,BASE)는
기존 키 충돌 시 예외를 내고 추가 키를 뒤에 붙인다. 이후 packed 덮어쓰기를 적용한다.
inheritedWeapons(BASE)는 탄 구경·핸들링을 기존 base에서 상속한다.
ITEMS·항목은 동결하고 WEAPON_RULES·ARCHETYPES는 비동결로 유지한다.

| 데이터만으로 되는 것 | API 확장이 필요한 것 |
|---|---|
| 기존 트리거·탄종·장갑 규칙의 새 무기 값과 기존 형식의 새 적 role | 새 탄종·핸들링 모델·트리거 방식·피해 규칙 |
| FlatSpace의 방 크기·정적 장애물 배치 | 지형·동적 문·엄폐 등 다른 공간 구현 |
| 기존 packed 경로의 이름·문구·퀘스트 덮어쓰기 | 새 무기의 제품 외형·음향·UI 등록 |

acceptance-path.test.mjs는 브라우저 전역 없는 Node 자식 프로세스로 두 콘텐츠를
각각 2회 실행한다. acceptance-browser.mjs는 같은 예제·데이터를 페이지에서 실행하여
Node 기록 전체와 비교한다(check --headless 등록). ARCHETYPES는 허수아비 외형을 이름
`"scarecrow"`로만 두고 rules/ai/enemy.js가 팩토리로 바꾸므로, 실증 경로는 three에 닿지 않고
브라우저 시험에 import map이 없다. 제품 연결 검증의 범위와 결과는
engine-migration-status.md §27에 있다.

## 이식 대비 자료 (E8m)

[과슈·수면 셰이더 묶음](porting/paint.md)은 원본 미술값과 계산식을 함께 내보낸다.
`paint.json`이 정점·유니폼·샘플러와 좌표의 기준이다. 지형·빛·그림자·접촉점은
각 호스트가 제공한다. [검증 기록](porting/paint-proof.md)에 외부 실행 범위가 있다.

[이식 안내](porting/README.md)에서 [맵 자료](porting/map-data.md),
[엔진 API 대응표](porting/engine-api-mapping.md), [연출 목록](porting/effects-catalog.md)을 안내한다.
맵 JSON은 추출 시점의 관측 자료이며 게임 전체 복원이나 다른 엔진과의 동등성을 보장하지 않는다.
함수 클로저와 장면 자원은 별도 원본이 필요하며, 문 home은 부모 기준 로컬 좌표다.

### 행위자와 공간 API 대응

아래 API는 각 엔진에서 같은 역할을 맡길 후보다. 기존 조작감과 판정을 재현하려면
마지막 열의 계약을 이식 구현에서도 지켜야 한다.

| REEDLINE (`dist/js/` 기준) | Unity | Unreal | Godot | 이식할 때 보존할 계약 |
|---|---|---|---|---|
| `rules/actors/character.js` `Character` | 공유 `MonoBehaviour`와 [CharacterController](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/CharacterController.html). Duckov의 `CharacterMainControl`에 해당 | [ACharacter](https://dev.epicgames.com/documentation/unreal-engine/API/Runtime/Engine/ACharacter)와 게임 규칙 컴포넌트 | [CharacterBody3D](https://docs.godotengine.org/en/stable/classes/class_characterbody3d.html)와 게임 규칙 노드 | 하나의 몸체 구현이 이동, 체력, 장비, 팀, 판정 포즈를 소유한다. 지상·비행 모드와 적 능력은 프로필에서 공급한다. |
| `rules/actors/player-controller.js` `PlayerController`, `rules/ai/enemy.js` `Enemy` | 입력·AI용 `MonoBehaviour` 컴포넌트 | [APlayerController / AAIController](https://dev.epicgames.com/documentation/en-us/unreal-engine/controllers-in-unreal-engine) | 입력·AI용 `Node` 스크립트 | 입력과 AI가 각각 의도를 결정하고 같은 몸체 명령을 호출한다. |
| `view/actors/actor-animator.js` `ActorAnimator` | [Animator](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/Animator.html)와 외형별 컨트롤러 | Animation Blueprint와 [AnimMontage](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-montage-in-unreal-engine) | [AnimationTree](https://docs.godotengine.org/en/stable/classes/class_animationtree.html)와 `AnimationPlayer` | 외형별로 자세·동작을 클립에 연결한다. 사격·근접·쓰러짐 신호 순서, 타격 시점, 마지막 프레임 유지, 논리 판정 포즈를 보존한다. |
| `engine/areas.js` `AreaSystem` | `Collider.isTrigger`와 [OnTriggerEnter/Exit](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/MonoBehaviour.OnTriggerEnter.html) | `ATriggerVolume` 또는 겹침 이벤트를 내는 충돌 컴포넌트. [OnComponentBeginOverlap](https://dev.epicgames.com/documentation/en-us/unreal-engine/API/Runtime/Engine/Components/UPrimitiveComponent/OnComponentBeginOverlap) | [Area3D](https://docs.godotengine.org/en/stable/classes/class_area3d.html) | 대상 종류 마스크를 적용하고, 같은 스텝의 모든 구역을 검사한 뒤 진입·이탈을 전달한다. |
| `engine/areas.js` `overlapShape` / `shapeOverlaps` | [Physics.OverlapSphere](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/Physics.OverlapSphere.html) / `Physics.OverlapBox` | [UWorld::OverlapMultiByObjectType](https://dev.epicgames.com/documentation/unreal-engine/API/Runtime/Engine/UWorld) | [PhysicsDirectSpaceState3D.intersect_shape](https://docs.godotengine.org/en/stable/classes/class_physicsdirectspacestate3d.html) | 즉시 조회, 근거리 우선 정렬, 높이 범위와 구형 조회의 중심점 거리 규칙을 보존한다. |
| `engine/body-shapes.js` 몸체 충돌 형상, 광선·이동 구체 조회 | `Collider`, `Physics.Raycast`, [Physics.SphereCast](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/Physics.SphereCast.html) | `UPrimitiveComponent`, `UWorld::LineTraceSingleByChannel`, `UWorld::SweepSingleByChannel` | `CollisionShape3D`, `PhysicsDirectSpaceState3D.intersect_ray` / `cast_motion` | 논리 앵커의 타원체, 머리 구분, 이동 중 상대 위치와 시작부터 겹친 접촉을 보존한다. 기본 조회가 다르면 같은 수치 교차를 사용한다. |
| `engine/collision.js` `Collision.moveAndSlide` / `Triggers` | `CharacterController.Move` / `OnTriggerEnter/Stay/Exit` | [UMovementComponent](https://dev.epicgames.com/documentation/unreal-engine/API/Runtime/Engine/UMovementComponent)의 `SafeMoveUpdatedComponent` / `SlideAlongSurface`, 겹침 이벤트와 이전 접촉 집합 | `CharacterBody3D.move_and_slide` / `Area3D` 신호와 이전 접촉 집합 | 벽 미끄러짐과 바닥·단차 규칙, 레코드별 진입·유지·이탈 집합을 보존한다. |
| `engine/physics.js` `PhysicsWorld` (Jolt) | `Rigidbody` (PhysX) | 물리 시뮬레이션을 켠 컴포넌트. [Chaos Physics](https://dev.epicgames.com/documentation/en-us/unreal-engine/physics-in-unreal-engine) | `RigidBody3D` | 소품·투척물의 고정 스텝, 핸들 소유권, 최초 접촉 통지, 제거 규칙을 유지한다. |
| `engine/lifecycle.js` `Lifecycle` | [MonoBehaviour 실행 순서](https://docs.unity3d.com/6000.0/Documentation/Manual/execution-order.html)와 고정 스텝 스케줄러 | `BeginPlay` / `Tick` / `EndPlay`와 [Tick 그룹](https://dev.epicgames.com/documentation/en-us/unreal-engine/actor-ticking-in-unreal-engine) | [Node](https://docs.godotengine.org/en/stable/classes/class_node.html)의 `_ready` / `_physics_process` / `_process` / `_exit_tree` | 초기화, 고정 스텝, 프레임 갱신, 제거의 순서와 보간 계수를 유지한다. |
| `engine/behavior.js` `runBehavior` | [Unity Behavior](https://docs.unity3d.com/Packages/com.unity.behavior@1.0/manual/index.html) 또는 자체 트리 평가기 | [Behavior Tree](https://dev.epicgames.com/documentation/en-us/unreal-engine/behavior-tree-in-unreal-engine---quick-start-guide) | 스크립트로 구현한 트리 평가기 | AI 결정 틱마다 동기 Boolean 시퀀스·셀렉터를 단락 평가한다. 실행 중 상태를 유지하는 노드는 현재 계약에 없다. |

- `node tools/tests/porting-map-data.test.mjs`: 여섯 맵 구조·다섯 authored 지문·고정 회귀
  표본과 메모리 변조 검출을 검사한다. basement에는 기존 지문 기준이 없다.
- `tools/check.mjs --headless`: dev build 뒤/production 복원 전에
  `run("porting map data", ["tools/porting/export-maps.mjs", "--check"])`를 일반 실패 단계로 실행한다.
  일반 check에는 이 Chrome 검사를 추가하지 않는다. 실패는 최종 exit 1에 반영한다.
- exporter의 `--check`는 재생성한 JSON 문자열(끝 LF 포함)과 작업 트리 파일을 정확 비교한다.
  이는 누락된 시각 자료·클로저의 재구현이나 Godot/Unity 동등성 검증이 아니다.
- 지하실 `map.patrols`는 고정 시드를 `basementPopulation(doc, roll)`에 전달해 만든 예시다.
  출격별 편성의 개체 수 범위·확률·위치는 `map.mapDocument`가 보존한다.
- exporter는 루프 끝에서 errors를 검사하지만 harness.navigate는 맵마다 초기화하므로 앞선 맵의
  오류가 누락될 수 있다. 소유자가 맵별 로그를 확보하거나 누적 검사를 보완해야 한다.
  이번 E8m 작업에서는 빌드·Chrome·전체 check를 실행하지 않았다. 최종 검증의 미완료 항목은 상태 §42 참조.

## E8n 실행 예제와 계약 보완

한국어 사용법·다섯 주제의 실행 소스·검증 함수·소비자 추적은
[engine-examples.md](engine-examples.md)를 참조한다. tools 전용 API이며 제품 등록이 아니다.

- selectPack(id,packs=null)는 표 평가 전 한 번만 호출한다. pack.js 평가가 잠근다.
  add는 데이터 필드이며 items/weapons/enemies만 자동 추가한다. packed는 기존
  quests/recipes/stations도 덮어쓰지만 새 ID를 자동 등록하지 않는다. weapons.base는
  기존 기본 키만 허용하고 규칙은 얕게 병합한다. 새 총은 items/weapons 쌍이 필요하다.
  탄 구경과 핸들링은 각각 inheritedWeapons 소비자다. 모델·음향·아이콘·부착물 호환·
  상점/전리품/의뢰·팩 전환 저장 호환은 별도 연결이다. 제품 URL만으로 tools 팩을 import하지 않는다.
- prefab Layout의 parts는 로컬, colliders/stations는 월드 미터다. buildPrefab은
  배열 참조를 유지하며 addPrefab은 다른 map 배열로 같은 레코드를 push한다.
  rack/gunBox floor는 collider.minY만 바꾸고 root.y/부품 y는 바꾸지 않는다.
  FlatSpace의 minY/maxY 상자와 다르며 상호작용·문·지붕·실내 공개를 설치하지 않는다.
- runBehavior는 동기 Boolean seq/sel/leaf이며 빈 seq=true, 빈 sel=false다.
  없는 leaf는 예외, Promise는 기다리지 않고 true다. 스키마 검사가 아니며 seq가 우선한다.
  제품 BEHAVIORS는 공개지만 LEAVES는 비공개이고 팩 leaf 등록 API는 없다.
- ParticleEffect는 stop 뒤에도 update(dt초)해야 done이 된다. FlashEffect는
  show(age초)/life를 쓰며 update/stop/done이 없다. +Z가 축이고 되감으면 재추첨한다.
  레이어의 `crossed: true`는 첫 조각의 회전각을 뽑은 뒤 나머지를 반 바퀴 안에 같은 각도 간격으로 놓는다.
  `createGunFlash(size, scale)`은 총의 장착 배율(기본과 상한 1)에 `visual.flashScale`(기본 0.4)을 곱한다.
  플레이어와 적이 같은 총의 총구 불꽃과 수명을 공유한다.
  둘 모두 소유자가 장면·갱신·해제를 연결한다. 공유 텍스처/quad 캐시는 남는다.
  FlashEffect 조각은 `userData.noReceiveShadow`라 실내 그림자 전환(`view/game/player-vision.js`)에서
  빠진다. 빛을 받지 않는 풀 조각은 이렇게 표시해야 로딩 때 만든 묶음(`live-instances.js`)을 그대로 쓴다.
- Lifecycle.remove는 즉시 콜백을 막되 onDestroy는 flushRemoved에서 실행한다.
  tick 끝에 자동 flush되며 tick 밖에서는 명시적으로 flush하거나 dispose한다.
  예제 어댑터는 update 한 곳에서만 효과를 갱신한다.

독립 WebGL 장면과 기록용 어댑터 검증은 제품 bloom/depth 합성 검증과 구별한다.
빌드·GPU Chrome·실패 전달·팩별 제품 회귀의 후속 검증은 상태 문서 §43에 남긴다.

### Dialogue presentation

- `ui/story/speech-bubble.js` `SpeechBubble({text,parent})`: the head bubble (white rounded box, curved tail, green arrow; no name). `set({text})`, `place(x,y,visible)` places the tail tip, `dispose()`. `WorldBubble(render, target, {lift, seconds, text})` keeps one over a world point as a Lifecycle object. `StoryFrame(host, theme)` draws a box outline at the host's pixel size (`basic`, `thought`, `surprise`, `bubble`). Raid traversal uses one `BubblePool(render)` lifecycle entry. `say(target, text, seconds, follow?)` copies fixed world points or follows an actor via its position reader. Styles in `dist/css/dialog.css`.
- `ui/story/dialog-scene.js` `DialogScene(options)` creates a story overlay; `set(options)` replaces its content, `choose()` resolves to the selected one-based number (or null on disposal), and `dispose()` removes it. Options: `text`, `name` (centred pill), `theme` (`basic`, `thought`, `surprise`, `portrait`), `namePosition` (`center`, `left`, `right`), `portrait`, `background`, `fit` (`center`, `height`, `width`, `cover`), `backgroundColor`, `vignetteX`, `vignetteY` (0-1), `choices` (up to three), `onChoice`, `title`, `location`, `controls` (skip/auto/menu buttons) with `onControl(name)`, `parent`. Development API: `reedline.fx.dialog(options)` replaces the overlay, `dialog(null)` closes it and `dialogChoice()` reads the selection; `reedline.fx.bubble({text, seconds, on})`.

- `content/pack.js`: `packed(table, key, def)` merges base and selected pack records;
  `campaign`, `sideMaps`, `quests` supply narrative fields. Quest `tasks` overrides
  merge by index, retaining unspecified task fields; `label` supports fallback `packText`.
  `contentText(key, args = {})` reads selected `messages[key]` then base, and substitutes
  `{name}` arguments once. Explicit messages bypass fallback global replacement.
  Base narrative/game text is centralized in `content/base-pack.js` (`BASE_PACK`); generic UI stays shared.
### Pack presentation records

`view/actors/appearances.js` and `content/media.js` supply the base presentation
records through the existing `packed(table, key, defaults)` path. Select the
pack with `selectPack` before importing consumers, as with other content tables.
`appearances.player` / `appearances.enemy` contain `appearanceFactory`,
`bodyProfile`, and `preload` (an array of readiness callbacks returning promises).
`appearances.enemies` maps appearance names to whole records of the same shape;
these records take precedence over an explicitly supplied enemy factory, which
still precedes the default enemy record. Replace factory and body profile together.
An appearance may opt in to the raid spawn reserve with `spawnPoolKey(weapon)`.
Return a stable skin key when that skin is independent of actor ID and spawn
index, or `undefined` when it needs a fresh model. An appearance that keeps
animation state supplies `reset()` on the built appearance.
The player and default enemy readiness callbacks, plus named enemy callbacks,
feed the launch phases. `appearances.preload` can override `shelter`, `player`,
and `raid` callback arrays. Shelter callbacks and common runtime model props run
before map construction; its map models and player callbacks run afterwards.
Custom raid callbacks run sequentially after player callbacks. Built-in field
skins can load together. Both await map.ready and `modelPropsReady(map.root, runtime)`
before traversal construction and render warmup.
`view/world/model-props.js` loads a prop on placement and caches its promise and
template per model id across maps. `modelPropIds(root, runtime)` collects placed
model ids (including linked interiors) plus the runtime ids, which default to
the full model preload table. The ready room requests just the selected gun.
On a field with a fixed kit and no loot, `kitEquipment` includes party picks,
carried gear and possible deliveries. Held and dropped gear pools use that set.
The preload list also includes the enemy weapons from `fieldRoster`, including
patrol reserves. Unknown rosters, summons, custom loaders and later boss phases
keep the full preload table. No eager full-table load runs on import.
Existing model slot registration, hit anchors, warmup and disposal own the same
resources and lifetimes.

Outdoor map documents place modular walls with existing `row` records
(`model`, `step`, and an ordered `points: [{x,z}, …]` path). Rows of the same
wall kit join at shared coordinates. Each connected run has one scene group.
Collinear edges share one continuous movement and sight box. Turns and branches
share one post. Leave space between two row ends to make a gate. Procedural
layouts can use `wallRun(field, a, b, [{at, width}])` to cut openings in metres
from `a`.

Kits are data in `content/world/wall-kits.js`. The prop GLB supplies an extra
`WallRun` scene with centred `Panel_LOD*` and `Post_LOD*` meshes.
`modelPropInstances(parent, id, x, y, z, parts)` takes a map of mesh stems to
local instance matrices and loads them through the normal prop barrier. Each
prop can specify `instanceCellSize` and `instanceLod` for independent frustum
culling and detail selection for long runs. Each stretch uses the terrain
samples under its panels to set the vertical extent
of its upright box. `postEvery` is the target spacing in metres for optional
intermediate posts. The prop's default scene is used for standalone placements.

`engine/render/model-lod.js` reads GLB nodes named `*_LOD0`, `*_LOD1`, etc.
`modelLevels(root)` groups them by the name before the suffix. Passing `false`
collects a single prop's levels. `createModelLod(levels, distances)` mounts
prop copies and selects them by camera distance in metres.
For projected levels the material holds the previous and next fade bands
in `modelLodBands`. Keep the same uniform for colour, ink, depth and
distance. Different levels can share a program. Ink with different bands
must keep separate batches.
A model whose parts move has one such set per part, each under the part's own
node (`door_l` holding `door_l_LOD0`, `door_l_LOD1`): `installPartLods(copy,
distances)` mounts one LOD under each node, and every part shows the level the
first one takes. `modelProp` does this for any GLB with several stems; each
part needs the same number of levels. `rigVehicle` then turns the nodes.
For fixed instanced foliage, `registerInstanceDetail(mesh, geometries, distances,
cellSize, blend = false)` adds lower-detail geometry using the original instance transforms
and colours. Static-world compilation partitions the placements before
installing each cell's LOD. A detail level retains all placements in its cell.
Cells and detail levels keep the mesh's `customDepthMaterial`, and spatial
instancing batches meshes that share one (keyed by it). A level may instead be
`{ geometry, material, depth }`: drawn with its own material and shadow depth
material (the modelled trees' far cards). Use `null` as a final level after a fade
to skip all placement uploads and draws beyond the last distance.
The fixed grass cells with an empty last level, no blend, no shadow and all
leaves batched share a parent. Keep these generated cells and their levels
fixed. A list around the camera includes a margin for motion. Three still
selects each nearby level with its normal hysteresis and zoom. Changing a
leaf material allows the original mesh to draw again.
Set `blend` for a pair of canopy levels whose placements both batch and do not
cast shadows. The two shapes shrink and grow across the existing hysteresis
band. Each active placement uses a signed byte for coverage. Changes to that
byte leave the placement matrices alone. Other levels keep the discrete switch.

Leaf cards (`engine/render/leaf-cards.js`): tree crowns as flat cards that
turn to whatever camera draws them (the sun's shadow camera too), alpha-cut
by `leafClumpTexture(kind)` ("leaf" round bunch, "pine" a pine tier side on,
"oak" and "cedar" for the field sprays). `leafCardGeometry({ shape, cards, size, turn, seed })`
puts cards round a `sphere`, over a `cone` (`skirt`: how much of it from the
base) or one `flat` card; each corner's normal is the shape's, bent by the
corner's offset (the normal attribute's length is the shape's size), so the
toon ramp lights the crown as one round mass. `leafCards(material, { upright })`
adds the turning to a material whose own hook is already set (fill: toon,
depth: `MeshDepthMaterial` with the same map and alphaTest as
`customDepthMaterial`; the fill's `shadowSide` DoubleSide). Card centres stay
fixed in the mesh; only the corners turn. Default: the card faces the camera
fully (round bunches, which read the same from any side). `upright: true`
turns a tall card only about the mesh's up axis (cylindrical billboard).
`upright: "ground"` keeps the card vertical through the 61 degree gameplay
view and gradually turns it toward the lens between 62 and 80 degrees.
It requires a mapped card with `card.z` set to its half-size and `cardTop`
holding the overhead tile's UV centre and half-extents. The overhead view
keeps the instance's planted rotation. Crowns of cards do not receive shadows (a card
faces the camera, its shadow-map self faces the sun: stripes).
`treeBatch(..., { look: "cards" })` uses them (broadleaf: bunches round the
crown spheres, far fewer and larger; pine: one upright card per tier); data:
a field map's `terrain.trees` and `terrain.pines`: "model" (the default),
"solid" or "cards" (a pine's tier cards, upright or not, read as flat paper
triangles from under the tree).
Generated third-person fields use `treeBatch(..., { look: "canopy" })` for both
`terrain.trees` and `terrain.pines`. Oak sprays turn towards the camera.
Cedar sprays stay on their branches, with shorter shoots facing down between
the larger boughs. Both use the same cutouts for the close mesh and the
distant atlas. Root tips extend into the soil in proportion to their reach.

Modelled trees (`view/world/geometry/tree-models.js`, made by
`tools/props/trees.py` in Blender: `blender -b --python tools/props/trees.py --
dist/js/content/world/tree-models.js [preview.png]`): `treeBatch(..., { look:
"model" })` gives each tree one of its kind's crown variants (picked by its
place; one instanced draw per variant; the trunk stays the shared one). Simple
low-poly shapes that don't draw the eye, no leaf cards: a pine is 3-4 stacked
faceted cones (6-8 sides), each closed underneath by a shallow cone pointing
up into it; a broadleaf one or two faceted blobs (80-facet icospheres). Every
facet has its own normal (flat shaded); drawn in the props' material
(`material(color)`: toon, outlines, sun and cloud shadows).
The crowns start about 3.4 m up on a longer bare trunk (`MODEL_TRUNK`, 3.8 m
at scale 1 for "model" and "canopy", 2.5 m for "cards" and "solid"). A trunk's
collision instances carry its height (`trunk`, read by `addCollisionInstances`),
and the field tree's round collider is `trunkTop(scale)` (3.75 m × scale)
tall with chest radius 0.265 m × scale.
Use `treeModelVariants(kind)` for the close meshes. With `distanceDetail`,
`treeImpostors(kind, color)` gives the far level (52 m, 24 m cells).
Each crown uses one quad. The first shader compile schedules one bake of
each variant from the side and above. A 256² side view occupies one slot
per variant. All 128² overhead views share one extra slot on the same render
target. The material samples one view on foot and one directly overhead,
blending both only when looking down between 62 and 80 degrees.
`preloadSkin(url, lodRange)` uses `prepareProjectedLods` on a chibi template
and `createChibiAppearance` calls `installProjectedLods` on each rig clone.
An opt-in skin supplies matching single-material sibling meshes with the same
local transform and their rig in the same GLB. LOD0 is the original mesh.
`lodRange` holds fade bands in projected viewport-height fractions per model
metre. `[lo, hi]` is one band between two levels. A list of bands ordered near
to far, such as `[[0.068, 0.105], [0.058, 0.066]]`, joins levels 0-1 and 1-2.
The level count must be one more than the band count. Bands may not overlap.
`prepareProjectedLods` throws when either rule fails. Inside a band the two
levels use complementary pixel coverage for the body, outline and shadow.
Outside the bands exactly one level draws. Each level has its own shader
variant, keyed by its neighbouring bands. `installProjectedLods(clone)` takes
the bands from the prepared template. The raid warmup draws every level, so
all variants link before the raid. Name any parts that serve every level
outside the level sets so the same part renders across the transitions.

Projected rigs keep the level's fade settings on the mesh even when a
presentation material is active. Their outline thickness tapers between
0.0065 and 0.004 viewport heights per model metre. At or below 0.004 the
outline twin alone stops drawing. Lens zoom restores the line. The same
level still supplies the body, its shadow and the original hit geometry.

Outdoor builders can pass a shared `createRiverWaves(banks, surfaceAt)` instance
to `createRiverWater`. Both arguments are optional. Register every strip's
`step` and `dispose` with `map.animated`. `animateMap(map, dt, traversal)`
steps the shared water once per tick. The final strip releases the field's
bank profile, reflection targets, presentation pass and spectrum. Each strip
owns its own shore texture.

With a baked shore, both `gouache` and `sunbreak` use [painted water](level-design/water-paint.md).
The field collects tree, stone and bridge positions in a `RiverLandscape` and
calls `banks.bake(terrain.geometry)` once. Its profile stores heights and
clearances. Rays from the surface find nearby silhouettes, with colour from
the current sky, clouds and lights. Low water quality keeps the bank, the
sky gradient, highlights and foot contacts. High adds reflected clouds,
shallows lit through the water, smaller glints and denser bank sampling.

Expose `waves.reflection` as `map.riverReflection` when there is a bank profile.
`loadMap` calls `map.riverReflection?.mount(render, map.root)` once, after the
static geometry has been split. It borrows the resulting strips, excluding
levelled crossing duplicates. Keep each strip's material and transform intact
after mounting. The presentation pass projects only water geometry into two
320×176 colour buffers in one draw per visible strip. A second pass shades
broad colour on larger canvases. Both programs warm with the raid. For small
canvases and offscreen targets the main water material shades colour directly.
When no profile is mounted, previews can still show the sky and current.

The second pass also supplies `waves.reflection.cover` to the painted
terrain. Its RG16F attachment stores camera depth and a flag for fully
painted deep water. Only a covered bed behind the sheet may skip fine
surface shading. A zero `riverScreen` disables this path on small screens,
skipped passes and alternate views. The main water draw retains full
resolution shadow, foam, glint, wake and opacity calculations.

`SUN_EXPOSURE` from `engine/render/sun-shadow.js` provides `sunExposure()`
after `<shadowmask_pars_fragment>` for the painted water. With a single PCF
directional shadow, a lit centre sample skips the wider kernel. This can trim
the fringe of a shadow. Other light layouts keep the standard mask.
`skyClouds(sky, dir, out float cover)` also returns cloud coverage before
the curved layer's atmospheric fade. The two-argument call still returns RGB.
When sampling the cloud shadow in a nonuniform fragment branch, measure the
world-space pixel footprint before branching and use `cloudDensity(xz, footprint)`
for explicit mip selection. The one-argument call keeps implicit derivatives.

`fieldWater(lines).surfaceAt(x, z)` returns the height of the water sheet or
`undefined`. Check it against the actor's foot height. The visual query
includes shallow pools and follows the channel through a levelled crossing.
`crossings[i]` flags a straight, levelled shallow path centred over a channel.
Leave collision and movement on `deepLevelAt`, `shallowAt` and `slowZones`.
The view reads the visible squad's existing gait. A footfall leaves a ring
at its world position for 1.06 seconds. For a squad, compare landings at
`NETWORK_GAIT_SCALE` from `rules/simulation/coop-snapshot.js`. The interval
containing a planted foot counts on both screens even when the transmitted
angle rounds down. Solo play keeps the full angle.

The other styles and the mill share the original spectrum. It warms at
first draw and updates only when a visible strip uses it.
`setRiverWaterQuality("low" | "high")` applies to the shared FFT surface
path. Low updates at 12 Hz and keeps one slope sample and the sky reflection.
High updates at 30 Hz and includes the second slope sample, foam and sun glints.

`engine/render/water/shore-heights.js` `bakeShoreHeights(height, [x0, x1, z0,
z1], { texel = 0.5, max = 1024, near })` bakes the ground's height under a
stretch of water once at load into a half-float texture (heights above its
lowest, `base`; at most `max` texels a side; blocks of 8 x 8 texels that
`near(x0, x1, z0, z1)` says hold no water skip the height function). Pass the
result as `createRiverWater({ shore })`: the shader reads its depth (surface y
minus ground) without a depth pass, so the shallow colour, a darker deep
channel (1.4–3.5 m) and the shore foam (a thin line breaking into patches
by the small waves' crests) follow the real bank, under the same
waves, sky band and glints. Without `shore` they follow the ribbon's edges.
The field maps bake every water line (texels 0.5 m, coarser for water wider
than 20 m); a field document's `terrain.riverShore: "ribbon"` keeps the old
look. Where the ground is a terrain mesh (geometry/landscape.js `terrain()`),
bake `engine/world/height-grid.js` `drawnHeight(h, width, depth, resolution)`:
h as that mesh draws it (sampled at its vertices, two triangles a cell), so
the water's dry cut-off meets the drawn bank (the harbour sea; with the smooth
h a bank between two vertices showed the shaded ground under a see-through
strip).

`engine/render/grass-bend.js` `GrassBend` attaches one fixed uniform buffer
to a map root. `apply(material)` expects instanced triangles with a
`grassBladeRoot` (local XZ) attribute and roots at local Y=0. Supply the local
actor with `begin(key, position)`, up to two surface strips with
`press(head, tail, strength)` (world coordinates, strength from 0 to 1),
other actors with `offer(key, position)`, and publish contacts with
`step(dt)`. Ground blasts can call `wave(at, radius, width, strength)` after
the wheel strips and before other actors. Up to two expanding fronts share
the existing six slots, leaving room for the local actor. Keep the same key
while an actor moves. `setEnabled(false)` clears the contacts and bypasses vertex bend.
The ground-cover builder expands culling bounds using `GRASS_BEND_PADDING`.

For free cameras, `bend.apply(material, { allSides: true })` shades a double-sided
tuft with upward normals. Give each triangle one common `grassBladeRoot` for
all three corners. The free camera folds those corners to their roots within
1.25 m of the lens and restores them by 2.72 m in both styles. From 44 to
72 m they converge again so sloped cells leave no flat petals. The optional terrain
`moisture` grid (same layout as heights, 0–100) tints the ground and grass.
Woods parts accept `[x, z, scale, turn, broadleaf?, tint?]` with a shade multiplier.

`engine/render/grass-ink.js` `applyGrassInk(material, geometry)` adds the blade
edge coordinates to non-indexed triangles ordered root, root, tip. Call it
after installing the bend hook and before sharing attributes with LOD meshes.
The ink uses the world outline tint and fades with perspective depth and
projected blade width. It draws in the blade's existing pass.

`engine/core/settings.js` exports `physicsJiggle.enabled`. Optional spring-bone
updaters should read it before stepping their spring bones each frame. The
game's settings loader and live changes keep the flag in sync.

`media.voice` contains `lines` (the createSampleBank groups) and `level`;
`media.markers` contains `pouch` (a synchronous mesh factory) and `flag` (URL).
`view/actors/media.js` shares `flagMaterial` between the grave marker and the vehicle plate.
`media.title` contains `art` (URL) and `prompt`; `media.ui` maps existing CSS art
names to URLs. `content/loading-media.js` supplies `media.loading.load`, a lazy
callback resolving to the video URL. Media records use shallow packed overrides;
when replacing voice groups, supply the complete `lines` record. Base URLs,
levels, text, transforms and runtime marker registration remain unchanged.
## Campaign map metadata

`content/campaign/definitions.js`의 `CAMPAIGN`·`SIDE_MAPS`는 기존 레코드에
`packed("maps", id, record)`를 적용한다. `content/pack.js`의 base.maps가 현재
맵 규칙을 공급하고 선택 팩의 maps 항목이 같은 맵 레코드를 얕게 덮어쓴다.
`mapFor(id)`는 캠페인·사이드 맵 메타데이터를 조회하며, 벙커 등 목록 밖의 ID도
같은 팩 경로로 조회한다. 미등록 ID는 빈 레코드다.

- `audioSpace`, `weather`: 음향 프로필과 야외 시계의 날씨 표시.
- `exitOverrides`: 출구 ID별 실행 레코드 덮어쓰기. `upgrade`는 수리 완료를 읽고
  쓰는 기존 저장 키이며, `repairUpgrade`는 맵 교량 복구에 사용할 키다.
- `transmit`, `final`, `deliveryUpgrades`: 송신 가능 여부, 엔딩 진행도 대상,
  임무 제출 시 적용할 기존 업그레이드 키/값.
- `encounterRevision`, `extraEncounters`, `lightShowcase`, `performanceRoute`:
  기존 인구 리비전용 배치, 추가 순찰, 조명 전시, 개발 성능 경로 사용 여부.
- `startGround`, `essentialSupplies`, `lootMigrations`, `raidKit`: 시작 물품,
  필수 보급, 기존 상자의 좌표 보정, 출격 지급품. 물품 생성 순서는 유지한다.
- `armorShopUnlock`, `legacyHour`: 방어구 구매에 필요한 임무와 구형 저장의 시각.

`DEFAULT_MAP`은 캠페인 첫 맵, `PERFORMANCE_MAP`은 성능 경로가 지정된 맵,
`FINAL_MISSION`은 final 임무(없으면 마지막 임무)다. 저장 형식은 바꾸지 않는다.

### Combat presentation boundaries

- `ui/combat/combat-hud.js` `createCombatHud({ state, commands, screen, loadout })` returns the HUD
  operations as `combat.hudView` (`createHud`, `refreshWeaponButtons`,
  `refreshQuickButtons`, `refreshGrenadeButton`, `updateHud`, `updateStatus`).
  During reinforcement, `mission.update` calls `updateStatus(combat)` with the
  latest snapshot. It hides personal actions and keeps the squad shuttle
  countdown current even while normal weapon HUD updates are suspended. CombatView.bind
  keeps tracer forwarding and the renderer alias for this migration step.
- Actor `bodyProfile.deathPose` supplies `{ animated, floorOffset, roll? }`.
  EnemyView retains the selected data as `enemy.bodyProfile`; ShotResolution
  selects it before presentation, falling back to `rules/simulation/enemy-death.js`
  `FALLEN_POSE` (side roll 1.48, floor offset 0.43). Animated Butter/elf profiles
  use offset 0. `CombatView.enemyDeath(target, pose)` only plays the selected pose;
  its return value cannot change the rule position.
- A ground enemy with `wreck: { blast, hold, tint }` ends its attack with
  the hull on the floor, zero roll and the turret at its last displayed bearing. The
  `death` pose travels in actor snapshots. The skin's `wreck.pitch` (radians)
  and `wreck.drop` (metres) lower the barrel. `wreckEvent` emits
  `grenade.explode` once without dealing damage and reuses a matching
  incoming blast sound. After `blast.cookoff` seconds (0.46 for the carrier),
  a secondary flash accompanies the turret's `WreckPart` release in `Graves`.
  This visual burst adds no impulse. Use `look: "wreck"` and
  `muffin: false` to omit confectionery. `alarmVoice: false` silences the
  unit's shout. `AISystemView.grave` skips the marker and holds the charred
  model for `hold` seconds. `Graves` passes `tint` to batched metal through
  the instance's emissive channel and darkens other fade materials directly.
  It restores the original materials before returning the model to its pool.
- With `deathPose.drop`, a wreck flashes at the body's flight height plus
  `aimHeight`. Use `look: "impact", fragments: 3` for a short burst of metal
  without a floor mark. Guests receive the one-shot `dropHeight` for the
  falling rig. Set `charredMetal: true` on a rigged appearance to use the
  same burnt finish on its skinned parts. A self-destructing ram supplies
  its own blast once.
- `DamagePresentation.dissolve(options)` applies the existing dissolve effect
  to the player's visual root at the caller's original point in the update.

### Field terrain

`createField(document)` reads the outdoor height grid and paint over the
document's width and depth. `terrain.outskirts` extends the rendered ground
past those dimensions on each side. Optional `terrain.grassInset` reduces the
area seeded with grass tufts by that many metres per side. Movement and water
queries still use the full terrain and its existing slopes and river lines.

`randomFieldDocument(seed, tries, fieldShape)` records the independently
switchable `fieldShape.siteTiers` and `fieldShape.linkOccluders` flags. Both
default to true in `random-field.js`. With both false, the generator replays
the original layout. `sitePaths` contains walk-checked, unpaved bends around
the terrain occluders. Greybox draws them alongside the existing
`requiredRoutes` from the spawn through the depot to the exits.

The third-person game's field (`shoulder-random`) is made by
`hd2FieldDocument(seed, { id, faction, planet, difficulty })`
(`content/maps/mapgen/hd2-field.js`): the user's Helldivers-2 map generator
(`content/maps/mapgen/hd2/`, unchanged) makes the map and
`hd2-field-parts.js` writes it with the field document's existing elements;
the field's 0 is the middle of the map's height range (`zeroHeight`). Where
the game's walk grid does not reach every site and the extraction
(`fieldReachable`), the next seed's map is taken (`generator.seed` is the one
used). For it the field document also takes: water lines whose points carry `y`
(the surface there; `lineLevel(points)` in `map-field-rules.js`, such a line
cuts no bed, `levelled(points)`) and `deep` (m of water that stops a body;
`fieldWater().deepLevelAt` returns the surface less it); a block's `y` (the
height its foot stands at; none: the ground at its middle); blocks with `parts`
(`woods`: `[[x, z, scale, turn], ...]` pines and no others; look `stones`:
`[[x, z, size, height, turn, solid, y], ...]`, `y` (optional) where the stone
stands instead of the ground there, `stoneBoxes(parts)` gives the
solid stones' boxes to the builder's colliders and `Field.solids()`
(`stoneRecords(parts, h)` the map's records: those boxes from where each stone
stands to its drawn top, hull `stone`),
`trunkBoxes(parts)` the trees'). The stones are one instanced draw a block:
`rockBatch(parent, [{ x, y, z, s, turn, tall }], color)` (`rock()`'s stone).
`ribbon()` runs a closed line (its last point its first) on over its seam.
A mesh maker that knows its geometry is an open sheet sets
`geometry.userData.openSheet` (`terrain()` does): `static-world.js` then
casts it from both sides without searching its edges.
`MAP_IMPORT_LIMITS` allow 600 m maps and 500,000 document members (its 1 m
height grid); JSON text imports stay capped at 1 MB.

### Map-authored lessons

Room documents accept `startHealth` (fresh raid only), `openingLine`, prop `walkableTop` (top floor surface), room `outdoor` (an outdoor yard), hint `art` (a `content/media.js` HINT_MEDIA key: the picture at the hint's left; the text shrinks to the width left), spawn `y` (initial bed height), prop `station` + `name` (a shelter interaction point: `map.stations`, read by `ShelterStations`; the station sits at the prop's centre) and prop `note` + `name` (a line F reads: `map.notes`). The shelter is such a document (`dist/maps/chief-house.json`): `createShelter(doc)` in `view/world/map-bunker.js` builds it with `buildBasement`, adds what a document does not hold (`SHELTER_RULES`: the keeper, the training yard's prefabs, `trialArea` from a room) and compiles it with `finishBasement`. A new save (no raid, history or progress) starts in the map marked `firstRun` (`FIRST_RUN_MAP`, ScreenFlow `startGame`); its raid ends into the shelter like any other. `hazard` entities use x/z/w/d/h/rotation, `unlessRolling` and `checkpoint:{x,z}` and are drawn as strewn toy bricks seeded by their id (`view/world/toy-bricks.js`); MapLessons uses the existing roll invulnerability interval and fall/iris presentation, then restores health and position without settling the raid. `wakeOnHit` wakes an inert enemy on its first hit (which always leaves at least 1 HP); `dialogue` alternates WorldBubble lines and `hitLine` speaks once on waking. `meleeWindup` optionally overrides the standard windup. Actor `appearance` remains the model slot.

### Content pack selection and maps

`content/pack-registry.js` exports additional browser `PACKS` (base is reserved). `rules/platform/pack-choice.js` passes it to `selectPack(id, packs)` before consumers load. Registry imports must not consume `pack.js`.
Packs may supply `campaign` and `sideMaps` record arrays, `mapFactories: { id: { label, create, models?: false } }`, and `shelter: { create }`. Defaults live in `content/base-pack.js` and `content/maps/base-factories.js`. `MAP_FACTORIES` still applies `withModels`; document factories call the existing `createBasement(document)`.
`MissionRuntime` overlays `mapFor(id)` on the map document mission. `exitOverrides[id]` supplies exit names and settings; transmission creates `mission.item`. Base campaign saves retain `reedline.campaign.v1`; other packs append `.pack.<encoded id>` before the slot suffix.

3인칭 갑판과 전장은 `useTpsControls(true)`로 `ACTIONS`와 저장 항목 `settings.tpsBindings`를 선택한다. 타이틀과 다른 모드는 `useTpsControls(false)`로 `settings.bindings`를 쓴다. 입력은 `eventCode(event)`로 변환하며 안내는 `actionKey(id)`로 읽는다. 현재 목록에 없는 동작은 빈 문자열을 돌려준다. 3인칭 기본키 E 상호작용, Y 어깨 전환, F 경적은 기존 시뮬레이션 명령 `KeyF`, `KeyE`, `KeyT`를 유지한다. 지원 장비와 임무의 `{interact}` 표기는 각 기기의 설정으로 바꾼다.

`EmoteWheel(allowed, play)`은 T를 누르면 열리고 뗄 때 `EMOTES`의 중앙 또는 시계방향 8칸 중 하나를 `play`에 넘긴다. 전장의 협동 명령에는 선택한 동작 ID만 싣는다. 배우의 포즈 ID와 경과 시간으로 같은 동작을 그린다. 공용 리그는 `select` 뒤에 `emote(seconds, slot)`로 관절과 손 모양을 적용한다. `content/anim/challenge.js`의 키는 초당 30프레임 기준이고 실제 재생은 프레임 사이를 보간한다. 손목 키의 양손 표시 강도 다음에 왼손 동작 강도를 넣을 수 있다. `lead`에서 손바닥 방향, 팔꿈치 방향, 목과 머리의 기울기, 기존 손잡이용 손가락 자세(`curl`, `thumb`)를 함께 지정한다. 볼이 팔꿈치 앞까지 내려오는 체형은 외형의 `browShoulder`로 어깨 관절의 이동을 부모 좌표계에서 팔 길이의 비율로 지정할 수 있다.

아래 규칙 값은 맵에서 직접 읽지 않고 `rulesOf(map)`(`content/games/rules-of.js`)으로 읽는다: 그 맵의 게임 규칙(`content/games`) 위에 맵이 정한 값.
들판 문서의 `lootEnabled: false`는 전리품 상자·적의 소지품·다음 출격에서 찾는 장비 가방 생성을 끈다.
`rules/simulation/loadout.js`의 `encodeLoadout`과 `decodeLoadout`은 로컬 저장과 협동 준비실에서 같은 코드를 쓴다. 지원 슬롯마다 `kit.calls` 순서대로 `0`~`8`, `a`~`z`를 쓰고 `9`는 빈 슬롯으로 남긴다. 기존 선택을 보존하려면 새 호출을 목록 끝에 추가한다.
`kit.deck`은 갑판 이름이다. 이 값이 있으면 `view/game/ready-stage.js`가 장비 구성을 `view/world/geometry/flight-deck.js`의 `flightDeck(parent, kit, renderer)`에 넘긴다. `tick(dt, job, primary, launching)`은 `breadBridge` GLB와 `READY_MEDIA`의 행성 두 장이 준비되기 전에는 `false`를 반환한다. 선체는 `tools/props/bridge_build.py`로 만든다. `modelProp`이 전장과 같은 `finishModel`과 `celShade`를 적용한다. UV0은 무늬·법선 또는 장비 재질 표의 위치, UV1은 GLB 안의 조명 지도 좌표다. 창밖 해는 `setHorizon`으로 전장의 하늘을 쓴다. `deck-fittings.js`가 모델의 Rack·Route·Scope·Orrery 소켓을 채운다. 장비고는 `kit.primaries`의 각 전투 모델을 `modelPropsReady`와 `createWeaponModel`로 불러온다. 퇴장할 때 `dispose()`로 함내 자원만 정리한다. 화면의 `job`은 방장 선택을 따르고 변경될 때만 작전대 지도를 다시 그린다. `DECK_STOPS`가 장치의 위치·거리·표식 기준점이다. 가까이에서 흰 원을 누르거나 E를 누르면 `Navigation` 경로를 따라 각 대원의 자리로 이동한다. `DECK_LAYOUT`에서 만든 `WorldQuery`가 수동 이동·자동 이동·카메라 충돌에 같은 가구 배치를 쓴다. 방향 입력으로 자동 이동을 취소한다. 협동 갑판은 기존 비순차 채널을 통해 자리별 평면 위치와 방향을 10바이트로 보낸다. 이모트 중에는 슬롯 번호와 경과 시간(ms)을 붙인 13바이트를 보낸다. 방장은 발신자 번호를 연결에서 정하고 다른 대원에게 전달한다. `kit.jobs` 조합은 `content/ready-media.js`의 `sortiePair(kit, pick)`으로 방장의 선택과 짝을 읽어 갑판과 출격 로딩에서 같은 A·B를 쓴다. 전장에서는 `fieldWorks`의 순서가 표식과 연결된다. 처음 게임에 들어오면 갑판이 있는 게임을 먼저 보여 주고, 이전 선택이 있으면 그 게임으로 돌아간다.
게임이 `kit.players`에 `{ id, name }` 목록을 넣으면 준비실에서 각자 외형을 고를 수 있다. 첫 항목은 기존 코드 그대로 저장하고, 다른 항목은 코드 끝에 `-butter`처럼 ID를 붙인다. 목록에 없는 ID는 거부한다. `view/actors/appearances.js`에서 ID로 해당 모델을 찾으며 몸체 충돌 크기와 무기 규칙은 공유한다.
게임의 `kit.dropSlots`는 쓰러진 자리에서 총을 놓을 칸별 위치 `[dx, dz]`다. `rules/simulation/kit-session.js`의 `dropKit(session, world, at)`은 `session/raid.js`의 `placeDrop(raid, item, position)`으로 총마다 바닥 물품을 만들고 `kitSlot`과 남은 `spares`를 기록한다. 분대원은 가까운 총을 휠로 골라 E로 같은 칸에 장착한다. `GameSession.equip`은 교체한 총과 예비탄을 원래 자리에 두고 공유하는 `raid.dropRevision`을 올린다. 증원 때 `restoreKit(session)`은 `raid.kit`에 기록한 첫 선택으로 무기와 소모품을 다시 지급한다.
게임 규칙 `fallenBags: false`(기본 켬)이면 쓰러진 누구도 가방을 남기지 않는다: 플레이어의 남겨진 장비(파우치 표시)와 적의 깃발 배낭 표시·소지품을 만들지 않고, 적 `profile.drops`만 남는다. 몸 사라짐은 그대로(`view/game/graves.js` `spawn(..., null)`), 빨간 X는 `fallMarks`가 정한다. 협동슈터 두 게임(`content/games/field.js`, 그것을 잇는 `shoulder.js`)이 끈다.
게임 규칙 `warningStars`는 빨간 경고 별을 띄울 종류 목록이다: `"blow"`(근접 준비, 가슴), `"shot"`(rangeAttack `tell`, 총구), `"alarm"`(지원 요청 신호 준비 `enemy.signalWindup`, 가슴). 빼면 `["blow", "shot"]`(익스트랙션), 협동슈터 두 게임은 `["alarm"]`(`view/combat/melee-cues.js`).
게임 규칙 `fallMarks: false`면 누가 쓰러진 자리에 빨간 X를 띄우지 않고 그 풀도 만들지 않는다(협동슈터 두 게임, `view/game/graves.js`). 익스트랙션은 띄운다.

게임 규칙 `hearingCues: false`(기본 켬)이면 들린 소리 쪽을 가리키는 호(`ui/game/player-hearing.js`)를 만들지 않는다. 소리 재생·좌우 패닝은 그대로다.
`holdMapOnTab: true`에서는 소지품에 배정된 키(기본 Tab)를 누르는 동안 임무 지도를 표시한다.
`minimap: { span, radar: { range, seconds } }`이면 들판을 가로 `span` m의 지도로 표시하고, `seconds`마다 레이더가 `range` m 안의 적을 찍는다(`view/campaign/round-map.js`). 3인칭에서 지도를 누르고 있는 동안 마우스 잠금은 그대로이고, 마우스 움직임(`input.lockedCounts`)은 시점 대신 지도를 끌고(`RoundMap.drag`), 휠은 지도를 1~4배로 확대·축소한다(`RoundMap.zoomBy`, 규칙 `zoom`이 지도가 열려 있으면 탄종 메뉴·상호작용 선택보다 먼저 지도로 보냄). 걷기·달리기 등 이동은 그대로이고, 지도가 떠 있는 동안 마우스 버튼(사격·조준·수류탄)은 아무것도 하지 않는다(`readCombatInput`이 `input.uiBlocked`를 읽음).
`missionArea`가 있으면 같은 `RoundMap`에서 작전 지도를 표시한다. 지형 높이와 물 경계, 나무·바위·방벽은 로딩 중 한 번만 그린다. 실제 작전 경계 밖은 빗금으로 표시한다. 임무와 부속 지점, 귀환과 보급 상태는 기존 시뮬레이션 값을 따른다. 분대원 번호는 로컬 화면의 순서가 아닌 방 좌석 ID를 따른다. 처음 확대하면 내 위치를 기준으로 삼고 마우스로 옮긴 뒤에는 보고 있는 곳을 기준으로 확대한다. 포인터가 잠기기 전에는 화면 안의 커서 이동량을 쓴다.
`loadout: { slots, care }`이면 무기 줄·퀵슬롯 대신 카드 패널(`ui/combat/loadout-hud.js`)을 쓴다: 1~4가 `slots`, Q가 `care` 물품을 하나 쓴다. `support` 칸에는 `give` 보급 무기가 들어가고 귀환할 때 남겨 둔다. 총마다 예비 탄(`session.spares`)을 따로 갖고 탄종이 없다(T 안 씀).
`enemyWalkOnly: true`는 추격·수색·전투 이동에 적의 `profile.patrol` 보행 속도를 적용한다.
적 프로필의 `locomotion: "runner"` 또는 `"jumper"`는 달리기를 허용한다.
세 설정은 시뮬레이션 워커에 전달되며 생략하면 각각 기본 레이드 동작을 사용한다.

`map.extraction: { size, seconds, grace }` defines defended extraction.
At a ready panel, `MissionRuntime.extractionCommand()` supplies a contextual row
to the existing `SupportCalls.commandInReach` callback. A row provides
`{ kind, source, call: { label, code }, complete }`; the stable `source` identifies
the panel during input. `content/calls.js` provides `EXTRACTION_CODE`. The
countdown keeps running outside the zone during `grace`. Extraction completes
inside the zone. Grace expiry clears the channel and its defence patrol rolls.

`map.missionArea: { x, z, radius, seconds, blast }` is the circle a raid is fought in
(`rules/combat/mission-area.js`, one `MissionArea` per player in the raid's Lifecycle).
A player outside it has `seconds` to come back, which clears the count; at 0 one `blast`
(a `Grenades.explode` shell) lands on them. `combat.outsideRemaining` holds the seconds
left (null inside) and the HUD shows it with the `mission.areaReturn` text. A map without
the field has no such limit. `content/maps/mapgen/hd2-field.js` fills it from the
generator's `map.oob`.

### Ground materials and sight

Ground meshes can declare `userData.visionTerrain = true` to receive the
shared player sight mask. For a custom Three.js `ShaderMaterial`, include
`#include <common>` at global scope in both stages. After computing a
`vec3 viewWorld` in world space, place `/* player-vision: world */` in the
vertex shader. In the fragment shader, place `/* player-vision: color */`
after assembling `vec4 viewColor` and before writing it to the output.
PlayerVision shades its RGB with the same visibility and ambient field
as other ground materials. The shader keeps its alpha and live uniforms
and the marker comments are inert when the material is drawn outside a raid.

The shared `createRiverWater({ width, color, flow, waves, shore, seaRadius,
deep, cut, ford, crossing })` factory returns `{ material, attach, step, dispose }`.
Call `attach(mesh)` to register the surface as a sight and sun shadow receiver
and connect the wave animation to the renderer. For a field, pass the line's
deep-water threshold in metres, whether the bed was cut, its shallow flag
and the crossing flag. The mill can omit all four and the shore.
Tick `step(dt, traversal)` once per shared water simulation and call
`dispose()` for each water material at unload.

### Vehicles

Occupied vehicles add `vision: {range, angle}` (whole angle in degrees) to the
player's independently aimed sight. The cone starts at the vehicle centre;
engine, headlamps and broken state do not gate it. Both cones retain room/LOS
occlusion and share the world-aligned sight depth cube. `VisionDepth.update(eye)`
refreshes it when the eye or nearby occluders move. Seated and
boarding players run `stepStamina` with sprinting/moving false, so idle recovery
and the existing full-stamina ring dismissal continue.

An actor's optional `damageBody` exposes a destructible collider to ordinary
enemy melee. Perception remembers its bounds; `meleeTargetPosition` uses
`engine/collision.js` `closestBodyPoint(record, point, out?)` (rotated box or cylinder)
for reach and contact height, then the existing windup/line check and
`CoverSystem.damage(...,"melee")` apply. No vehicle-kind check is needed.
`Grenades` caches hulls and blast-sensitive props at load. Each detonation
reuses its scratch vector as `out` for the nearest point on the current collider.
That point determines reach, damage falloff and the line of sight. Explosions from
either side use `CoverSystem.damage(record, amount, "blast")`, including a tank
round with zero direct damage. The armed truck's gun shares the truck's HP.
A standalone sentry retains its own HP and deployment grace. A seated actor's
`damageBody` takes the incoming blast once for the occupant.

When a chassis sweeps across a breakable wire bay, the host passes
`CoverSystem.damage(record, hp, "ram", null, vehicle, normalSpeed)`.
The last argument is the absolute speed through the face in m/s. The
existing `cover.hide` event carries the side in b and this optional speed
in d. Observers fold that span at impact speed even if the vehicle has
moved on. Blasts omit the speed and use the free fall of the frame.

In TPS, `Grenades.blastObjects(center, blast, impulseOnly = false)` uses
the same hull point and occlusion trace for damage and pressure. For each
surviving vehicle in reach, `blastVehicle(v, origin, contact, distance, blast, reach)`
applies one off-centre Jolt impulse, even outside the damage radius.
Its vertical component points down for a burst above the roof, up otherwise.
It falls linearly to zero at the shockwave edge, starting at `blast.impulse`
(default `blast.radius * 1000` N·s), capped at 12,000 N·s and 6.5 m/s of vertical velocity change.
Optional `wreck.blast.impulse` (N·s) uses the impulse-only pass to push
nearby vehicles on destruction without applying damage again. The carrier
uses 12,000 N·s over 4.5 m and the mortar mount uses 5,000 N·s over 3 m.

`tickVehicle` returns true only on the first transition to broken.
`blast: {radius,damage,height}` calls `Grenades.explode(center,blast,{ignore})`
once. The Porter and Grandeur have 500 HP each and share a 120-damage blast
with a 6.5 m radius at 1 m height. Ignoring the wreck's own collider lets
this explosion reach the occupant.
Walls and doors still shelter other targets. With `look: "wreck", muffin: false`
the existing burst emits tumbling metal and sooty smoke. `WreckPart.pose(t, root, floor)`
animates a detached wheel and the armed truck's mount without changing
colliders. `restore()` returns each part to its original pose for reuse.

`MODEL_PROPS[id].vehicle` is a record of `content/world/vehicles.js` (`VEHICLES`;
its header lists every key: body box `w,d,height`, `drivable`, speeds, `gears`,
`shift`, `handbrake`, `steer`, `arcade`, `mass`, `body`, `wheels`, `doors`, `seats`, `lamps`,
`start`, `hp`, `ram`, `crash`, `horn`, `engine`; metres, seconds,
radians). Any GLB whose wheel/door nodes are named in that record gets the
same rules and rig; `tools/props/vehicle_split.py` puts such a GLB together: the
body, the driver's door cut along an outline (rim, plain inside, frame and a dark
cabin built by `vehicle_door.py`) and the wheels, each with a near and a far level.
Vehicle branches stay live through static compilation, batching and shadow
caching. `WorldQuery.vehicles` holds the rules records (`vehicleRecord`,
`rules/game/vehicle-drive.js`); `poseVehicle(record)` updates the model and its
rotated box in `query.dynamic` (`kind:"vehicle"`, `hp`: bullets take it through
the cover path of `shot-resolution.js`; at 0 the car is `broken`, the box stays
solid). `poseVehicleView(record, pose)` draws an interpolated pose without
moving that collision box. During dismount the camera can pass its outgoing
collider as the optional third argument to the query returned by `solidPast(owner)`.
A vehicle with `wheels` is a Jolt wheeled car once the raid's physics
is built (`rules/game/vehicle-body.js` `vehiclePlan(spec)` turns the data into
mass, springs, tyres, engine torque, gear ratios and brake torques that give
the data's speeds, accelerations and braking; `attachVehicles(vehicles,
physics)` puts each in the world, `create-simulation.js` on `whenReady`);
before that it does not move. The record follows its body (`followBody`: place,
yaw, pitch, roll, speed along the nose, wheel `lifts`); speed lost faster than
grip can take it is a crash (`crash.from`/`damage`). `driveVehicle(record,
{x,z,handbrake,arcade}, dt)` picks the gear (the old shift rules; up a hill a gear
that loses speed drops one and holds until the slope eases; it holds its brakes
while the gear goes in) and turns the keys
into pedals for the body; `coastVehicle(record, dt)` does it with no one at the
wheel (the engine out, rolling down as off the throttle, the brake held once
it is almost still); `shoveVehicle(record, x, z)` is an impulse on it (a body
it runs into). `tickVehicle` runs doors, the starter and HP for every vehicle
each frame; `tickVehicles` runs coasting and the box's `touch` for every
vehicle no one drives. The engine side is `engine/physics-vehicle.js`
`PhysicsVehicles` (`world.vehicles`; `PhysicsWorld.addVehicle(record, plan)`
puts a moving record's body as a chassis with a Jolt `VehicleConstraint`:
`drive(handle, {forward, right, brake, handBrake, gear, clutch, turn, yawRate, tyres})` (`turn` rad/s: the body itself turned at that rate each step and its way with it, a creature's turn; data `steer.turn`), `place(handle, {x, y, z, yaw, up})` (`up`: the ground's unit normal it sits square to; a re-enabled record's `up` is used, set by a call's landing, `rules/combat/support-cover.js` `vehicleSeat`),
`push(handle, impulse, at)` (N·s at a world point), `upright(handle, rate, lift)` (spins it back toward upright at `rate` rad/s, `lift` m/s up once; returns the angle still off; `followBody` calls it after `UPRIGHT.after` s on its side or roof, data `spec.upright`), `read(handle, alpha, out)` (roll reads past 90°) the pose between the last two fixed steps;
the world steps while a vehicle is awake, `RaidPhysics.fixedUpdate` hands it
the step clock).

Optional `spec.hulls` is an array of flat, convex XYZ point clouds in the same local metres as the wheels. `vehiclePlan` gives Jolt one compound body for rays and rigid contacts, including the open bed and its rails. Its centre of mass and inertia come from the original box. The driving footprint and seat interaction volumes stay unchanged.

With `command.arcade` and `spec.arcade` the same gearbox uses `engage`,
`shift` and `reverseDelay` in seconds. Opposite input brakes before reversing.
Driving straight, the roll key (Space by default) brakes all wheels.
Steer with Shift (also Space in arcade mode) at 5.5 m/s with two wheels
grounded to begin a drift. It can continue down to 4 m/s, even while coasting.
In arcade mode, releasing the key while holding the turn reduces the drift
request by `driftRelease` per second. The rear tyres keep sliding until the
request drops to 0.6. Straightening releases sooner and opposite steering
restores grip immediately.
During a drift, `yawRate` turns the chassis while preserving linear momentum,
pitch and roll. The slip target is limited to `min(slideAngle, 10 / speed)`
radians. `response` smooths yaw and steering toward the target, with requested
yaw capped at `yawLimit` (2.3 rad/s). Measured slip drives countersteer.
`PhysicsVehicles.drive` accepts a stable `tyres` preset with optional
`front` / `rear` lateral grip, `longitudinal` grip and `brake` torque
multipliers. The preset is applied only when it changes. Removing it,
coasting without a driver, disabling or placing the body restores the wheel plan.
An intact vehicle tilted more than 1 rad at less than 2 m/s for over 2 s
starts righting at 2.5 rad/s with an initial lift of 2.5 m/s. It releases
within 0.35 rad of upright or after 4 s. `spec.upright` overrides `tipped`,
`after`, `rate`, `lift`, `done` and `most`. The speed threshold is fixed.

`surfaceTilt(out, yaw, up, share = 1)` computes pitch and roll for the ground
normal without changing the heading. During a vehicle drop, the cast eases
toward this attitude and leaves the wheels at `handle.unloaded`. A positive
`impactSpeed` on the record is consumed once at reactivation. `place` accepts
the same optional speed in m/s into the surface. A vehicle plan can set
`settle: { damping, seconds }` to soften just the first stroke. The normal
per-wheel damping returns at expiry, drive input or deactivation. The call
passes 40% of the normal approach speed up to 4 m/s. The current plan uses
0.24 damping for up to 0.7 s, with unchanged spring rates and travel stops.
The view, simulation worker and co-op guest share the same wheel `lifts`
relative to their authored hubs. Buffered guests keep the last airborne
sample through first contact. The authoritative chassis and its sentry stay
on the same transform during rebound.

In third person, each `spec.seats` entry gives a role, foot position
(`at`), interaction point (`entry`) and optional `door` index. Coordinates
are local metres. `vehicleEntryPoint` places the prompt and the interaction
box together. `availableSeat` checks the closest matching door or boarding
point before checking availability. An occupied or reserved place blocks
that attempt. `boarding[i]` reserves the place until its own door closes.
`occupants[i]` holds the seated player, whose `vehicleSeat` is i or −1 on
foot. Only seat 0 drives or changes the engine state. Without a driver the
vehicle coasts even with riders. E gets out at the current seat's side
or the rear gate. To change seats, get out and board at the other entry.
F sounds the driver's horn. Y faces forward at the wheel or switches shoulders
as a passenger, including while parked.

The host sends each actor's `vehicleIndex` and `vehicleSeat` together.
Render remote riders from those fields, including when the driver leaves.
`weapon.sentryShot` carries the vehicle index so all four views can play
the same belt and casing effects without sharing a rider's private HUD.

The view reads each actor's `vehicle` and `vehicleSeat`. `PlayerView.pose`
passes the window or bed stance to the chibi pose after the clip fade.
`PlayerView.seatRider(seat, rig, dt)` runs after `animateVehicles` and places
the actor on the drawn chassis. The gunner takes the yaw pivot's transform
and solves each hand against `sentry.model.grips` in the elevation pivot's
local frame. `TpsCamera` follows the trunnion for this seat and the foot
anchor for other passengers. `TPS_CAMERA.vehicle.gunnerSide` and
`gunnerUp` offset the sight line in metres. `overSeat` lifts the camera
arm over the drawn cabin while preserving the player's viewing direction.

`doors[i].exitZ` offsets the dismount position along
the vehicle's forward axis in metres (default 0). Keep it clear of the
closing panel. A hinge authored beside the body follows the body's
shake while retaining its rest transform and part LOD order. A guest's
`VehicleMotion` interpolates `doors` with the chassis before the rig
applies the opening angle.

Below 2 m/s the chassis is solid. Otherwise `vehicle-touch.js` checks each
new contact with a walking player or enemy once, including a former driver.
`runOver(record, body, contact)` uses relative speed along the surface normal.
Separating bodies take no hit. With car mass M, body mass m (80 kg times
profile mass), and reduced mass μ = Mm/(M+m), energy ½μv² gives a launch
speed of `FALL_PUSH.ram.speed` × v√(μ/m). Travel time is twice the upward
speed divided by gravity, clamped from `KNOCK_SECONDS` to the blast push
duration. Below `spec.runOver.from` the walker stays upright. At or above
it, the walker spends `spec.runOver.down` seconds on the ground (4 m/s and
0.5 s for both cars). Above `spec.ram.from` the
usual damage per excess m/s and armour tier apply. Stepping out at speed
calls the same method without a contact and causes a fall without damage.

The player's side is the
`TraversalRuntime` mixin `rules/game/vehicle-runtime.js` (driving, the HP
prompt), built from `vehicle-boarding.js` (getting in and out by the door),
`vehicle-touch.js` (chassis contacts) and `vehicle-noise.js`
(engine and horn noise the AI hears). What happens to a vehicle goes on
`record.events` by name (`rules/game/vehicle-events.js` `VEHICLE_EVENTS`: start,
stop, shut, gear, shift, crash, ram, broken, hornOn, hornOff); `tickVehicles` publishes
them once a frame with `publishVehicleEvents(listener, vehicles)` (also used by
`rules/combat/pattern-vehicles.js`). It sends each event to
`listener.vehicle(name, {vehicle, impact, at})`, clears it, then sends
`listener.vehicleEngine({vehicle, speed, top, gear, at})` for each running
vehicle. `WorldAudio` uses `view/audio/vehicle-sound.js` and
`content/audio/vehicle-sounds.js` `VEHICLE_SOUNDS`. Each `start` opens one
engine per vehicle across the squad. Sound events use the same vehicle
index as the seat snapshot. Temporary hazards get negative IDs. Each view
compares its local seat to the matching vehicle. Riders hear their own
vehicle events in the centre. Outside listeners hear the starter, engine
and horn follow the car until its `stop` or `broken`. Boarding and leaving
a running vehicle change the output of held voices in place. The optional
`engine.cabinGain` trims the running loops for riders in 3D. A single terrain loop blends between dry rolling noise and water, following the same rider and exterior placement. The engine layers use
`fadeIn: 0` and rise over 0.4 s after `spec.startIdle ?? engine.startIdle`.
The `shut` event groups doors
that finish closing together after boarding or leaving. Its `spatialOnly` sample
plays at the vehicle in 3D with a low-pass `cutoff` in Hz. Combat cues the same way:
`localCue(owner, key)` in `rules/simulation/audio-events.js` sends `audio.play` to the owner's view for personal confirmations. Use positional cues for shared world sounds.
For rolls and weapon sounds shared with the squad, use `playerSound(player, name, a, b, c)`
from the same module. It preserves the actor ID through the worker and co-op replay.
The owner gets the directional roll and local weapon feedback. Other listeners
hear the roll at its origin and the weapon at the shooter's position.
For listener-only sounds dispatched by name, pass the owner’s combat actor to
`playerSound(combat, name, ...args)` instead. Supply only the 0–3 arguments
the view needs. A near miss carries its position to each listener it passed.
A wound, melee effort or grenade pin reaches only the affected player.

`listener.cue(name, detail)` (`WorldAudio.cue`, `view/audio/cue-sound.js`) plays
`content/audio/cue-sounds.js` `CUE_SOUNDS[name]` (`{ bank, sample, gain }`, `{ synth, volume }`,
or `{ tones: [layers as WorldAudio.toneLayer], gain, send, life }`;
no entry: silent). Names: `EnemyPatterns.cue` `"pattern:event"` (start, tell, move, send,
strike, land), `MapLessons` `"role:appear"`, the just dodge's `justDodge`,
a snipe cast's `"<call>:aim"` (rules `callsInWorld`). In 3D the view plays
`"<call>:land"` on `cover.place` and `"enemy:melee"` on a nearby swing.
`weapon.set` argument `c` flags a local slot swap for `"weapon:swap"`.

`WorldAudio.explosion(volume, at, sample, panLevel)` and
`fizzle(volume, at, snaps, panLevel)` use `panLevel` only for screen
panning. With 3D listening the panner applies the distance curve once.
Optional `stepAt(at)` returns the bank name for a footfall and defaults
to the local player when `at` is omitted. `ActorHums` keeps the nearest
loops per sample. `blend` controls sharing of the group's audible power.
Optional `rolling = { sample, gain, full, rate, perSpeed }` adds a movement
loop that reaches full level at `full` m/s and releases after .35 s at rest.
`view/world/vehicle-rig.js` draws every copy of a vehicle model (filled by
`modelProp`): `animateVehicles(dt, daylight)` (once a frame, after combat) rolls
the wheels by how far the group moved along its nose and steers the front ones
by how it turned, so a model moved by anything (an enemy pattern's hazard)
needs no call; a group with `userData.vehicleState` uses that record's steer,
brakes, engine, doors, shake and HP. Lamps are additive glows and separate soft
fans from each `lamps.head` position, settling onto terrain by `beam.peak` and
fading to zero at `beam.length` (10 m). `animateVehicles(dt,daylight,ground)`
accepts `ground.height(x,z)` and `ground.blocked(from,to,ownCollider)`; traces
leave the lamp and exclude its own body. Off means opacity 0, keeping materials
in shader warmup. They are meshes,
not scene lights. Forward gears 1-4 use separate up/down thresholds and a shift
hold; reverse is -1.
`createSampleBank().loop` overlaps recording ends for a continuous wrap.

### Player muzzle and rider seat (W4b preparation)

`rules/combat/weapon-runtime.js` `playerMuzzle(out, player, mount, side)` returns
three world coordinates using the current `player.hitPose`, `holdPlacement`,
`swayHold`, and `attachedMuzzle(instance)`. Sample before `cycle.fire()` changes
kick/shot age. Hand clips and hold/draw fades affect the visual gun only.
On a successful player shot, `snapFiringHold` ends the displaced hand clip
and hold fade and draws the gun at that sampled numeric hold before `onShot`.
The interrupted clip stays suppressed until the clip input changes.
`side` is null, "main", or "offhand"; `mount` is the actor's weaponMount data.
`weaponAttachments` in weapon-mods owns compatible, first-per-mount selection;
weapon-builder-rules owns the shared attachment dimensions.

A loaded vehicle with a rider socket receives `restSeat: [x,y,z]`, in metres
in the vehicle's yaw frame (model scale baked once). `TraversalRuntime.seatRider`
updates the player's hit/sight transform at the former seating phase from this
point and the vehicle's x/y/z/yaw. The view still seats the visible hips on the
animated socket. Without a socket, both paths retain their former fallback.

### Frame presentation events (W4b-3a)

A traversal owns one `ViewEvents` (`rules/simulation/view-events.js`), shared by
player, enemies, AI, mission and inventory. `emitView(owner, type, values)` copies
plain values immediately into `{type, actor, values}` records. Nested objects and
arrays remain plain structured-cloneable data (including Infinity, -0, null and
booleans); no flattening or decoding is needed. Records and nested payloads are
pooled by type: do not retain them after the frame without copying.
`positionView`, `yawView`, `poseView`, and `dpsView` write hot events directly into
pooled payloads; `viewValues(owner, type)` hands any event's pooled values record
to fill (an event emitted every frame or per actor per frame makes no payload object). Pose inputs are copied into pooled objects because callers may
mutate them again before a drain. `AISystem.actorsById` registers each created
actor; ordered `actor.dispose` consumption removes it after prior events replay.
Whole-system disposal clears the map. Models retain pose inputs for cues and
reactivation, so the consumer copies each pose into a reusable per-view object
with `copyViewValues(target, source)` before applying it.
Numbers three's math reads (a position, a turn, a matrix) travel in payloads
as typed arrays (Float64Array): `copyViewValues` copies a typed array into
one of the same kind (`set`), and the worker wire sends one whole and decodes
it as a Float64Array; the frame's matrices are Float64Arrays
(`engine/lib/geometry/viewport.js`, `createFrameInput`). A plain number array
is not safe there: V8 turns it generic ("object" elements) when optimised code
that also met mixed arrays stores into it or merely reads it, and a generic
array handed to three's math turned the matrices it met generic (2026-11-29:
the actors' on the main thread, the camera's and the scene's in worker mode
and on the co-op host). Caught by `tools/headless/perf-pose.mjs` (also
`--worker`), which fails on any generic or holey scene matrix after the
fight, and `tools/tests/number-arrays.test.mjs`).

`view/game/view-events.js: drainViewFrame(mode, steps)` consumes the ordered list
once per frame while advancing the traversal's presentation boundaries. Add new
combat/game events to this existing list/dispatcher. Setup/prepared frames use the
same consumer without a simulation iterator. Camera aim enters as a six-number
`player.aimRay` before movement; `aimFromRay` intersects at the updated height.
Exact event names, timing, units and setup exceptions: `engine-contracts.md`, W4b-3a.

### Combat presentation events (W4b-3)

Combat shares `player.events`. `combatEvent(combat, type, a, b, c, d)` copies
plain arguments into the existing type pools without a rest-argument array.
`combatId` identifies retained resources; `combatKey` gives weak identities to
pattern warnings/hazards. Retired grenade/fire/weapon resources are released by
their consumer. Actor references use the existing `actorsById` map.
`view/combat/view-events.js` and `weapon-events.js` extend `applyViewEvent`.
Do not retain pooled payloads: projectile, support and pose consumers own copies.

`captureCombatInput` writes camera matrices, viewport and zoom to `PlayerInput.frame`.
The rules calculate the aiming ray and muzzle from numeric poses.
`createFrameInput` initializes the simulation's action
durations from the player's body profile or Butter's defaults. Aim rules use numeric
`screenRay`, `groundRay`, projection, direction/rotation and recoil scale math.
Zoom is applied by the traversal view between aim policy and weak point ray queries.
`HeldWeapon` owns the cycle/held pose and emits model updates; the consumer supplies
home/posed inputs at the `combat-input` boundaries (after player pose and equipment).
Camera kick is consumed before the existing camera update. No per-event allocation
is needed for weapon updates, flashes, warnings, projectile flight or camera kick
after their type pools have warmed.

### Game frame presentation (W4b-3)

`gameView(owner,type,a,b,c)` extends the same `ViewEvents` pool with fixed-arity
plain snapshots; `statusView(runtime)` writes four player display flags/values.
`interactionViewEvent(runtime,stack,pick,missionPrompt,inventoryPrompt)` writes
pooled marker values rather than passing live door/vehicle objects. Consumers
copy retained framing/marker payloads into their own reusable storage.
`TraversalRuntime` receives `{events,frameInput:{movement:{yaw},near}}`, not a
view port. The existing drain supplies these numbers after camera aim, and
shelter held-position input before interaction. Camera zoom state lives in the
view adapter; profiling timestamps are taken at named drain boundaries.
See `engine-contracts.md` W4b-3 for event names, boundaries and setup exceptions.

### Actor snapshots and indexed controls (W4c)

- `ActorSnapshot.reset(players, enemies)` changes membership/header and allocates rows only there.
  `fill()` reuses the Float64 buffer; `write(actor)` updates one existing row.
  Hot ordered events use `writePosition`, `writeYaw`, `writePose` to write only changed columns.
  `remove(actor)` rebuilds membership on disposal. `ACTOR_ROW` defines the 24-value row.
- View drawing reads `actorFrame(actor)`; it returns a reused view-owned record, not a rule transform.
  Existing event payloads still carry clips, weapons and effects. See `engine-contracts.md` W4c.
- `TraversalRuntime.players`, `commands` and `playerIndex` select the acting player; camera/HUD/input
  use the host's `localPlayerIndex`. AI chooses among active players and receives an optional
  `selectPlayer` policy. Patrol placement checks every active player's viewport.
- `PlayerInput(index)` carries consumable keys/buttons, world aim and ordered wheel values.
  `view/game/player-input.js` captures and finishes local commands. `updateAimBeam`
  converts each input's numeric viewport and the simulation's recoil-adjusted crosshair
  into world-space ray axes.
- Browser entry/input/flow assembly now lives in `view/game/` (the `*-assembly.js` modules),
  and pack URL/storage selection in `view/core/pack-choice.js`; simulation reads no browser input.

## W6a simulation assembly

`createSimulation({ map, world, seed, players, session, onExit })` builds and steps
the rules without views. Give each entry in `players` its own `input`, optional `body`,
`spawn` and `session`. The top-level `session` supplies player zero's session.
`step(dt, inputs, actions)` consumes inputs by index and routes actions by their
`player` field. `onExit(index, session)` reports that player's settled session.
See [simulation-assembly.md](simulation-assembly.md) for readiness, input records, buffer ownership,
setup attachment seams, deterministic navigation and browser fixture recording.

## Raid simulation Worker

Single-player raids use the module Worker by default. Turning off
`settings.graphics.simworker` selects main-thread simulation on the next raid.
If a single-player Worker fails to start, raid setup can use the main-thread
runner. A cooperative host runs the Worker with the existing network pipeline.

The single-player frame captures input, sends one traversal step, then applies
its snapshot and ordered events before submitting that display frame. The main
thread yields to the browser while waiting for the response. The request and
display use the same frame ID. Physical input-to-display timing also depends
on Worker turnaround and the browser's refresh deadline.

`SimulationWorker` owns startup, input capture and transferable buffers.
`createWorkerMirror` attaches the existing views to the presentation records.
Late actors request models from the raid's prepared spawn pool, with the
same appearance index as the main-thread runner.
Each display dt runs one traversal in either mode. Events, state and input use
recycled numeric delta buffers. Treat decoded values as borrowed until the
next frame. The sender reuses the plain presentation copy of each effective
weapon rule record for as long as its simulation counterpart is current.

In development builds, `?mainthread` and `?manual-clock` select the local
runner for direct rule inspection. `?simworker` explicitly selects Worker mode.
State snapshots, position changes, health edits and explosions on the developer
API also work with the solo Worker. Worker edits apply in its next transaction.
See [simulation-assembly.md](simulation-assembly.md#w6b-worker-transport) for the wire contract.


During raid setup, `prepareStaticShadow(root)` can reserve shadow copies for
a pooled model before it enters the static shadow cache. `hold(root)` places
them and `releaseHeld(root)` removes them before the model returns to its pool.
A shot record is borrowed from `prepareShot` through `finishShot` and remains
owned by projectile flight while any pellet is active. Contact and feedback
records are borrowed through the current contact batch. Copy values that need
to outlive the batch.

## 협동 출격 전송

`CoopRoom.open(code, map)`에서 공개 매칭은 `code`를 비우고 게임의 맵 키를 전달한다. 신호 서버의 `/match`가 같은 맵 키와 게임 번들 버전에서만 자리를 배정한다. `RtcTransport`의 네 번째 인자는 ICE 정책이다. 공개 매칭은 루프백 개발 환경을 제외하고 `relay`, 기존 친구 초대는 기본값 `all`을 쓴다.

주요 임무가 있는 시뮬레이션은 `onExit(index,session,report)`로 좌석 순서의 `members[{result,count}]`, 임무 순서의 `objectives[{id,done}]`, 경과 시간 `seconds`를 보낸다. `count`는 각 전투 시스템의 `creditKill`이 집계한다. 방장은 먼저 탈출한 대원에게도 나머지 대원의 종료 때 기존 순차 채널로 결산을 갱신한다. 작전 중인 대원의 화면은 전환하지 않는다. `ui/game/sortie-report.js`는 현장 종료와 개인 갑판 복귀를 구분한다.

`kit.jobs`가 있으면 출격 장비 코드에서 준비 여부와 예약 숫자 0 다음 한 자리가 임무 번호다. 예전 진영 숫자 0~2는 읽고 무시하며, 임무 번호가 없는 저장값도 읽는다. TPS는 `FIELD_FACTION`으로 출격한다. 방장이 고른 본거지 임무의 `partner`가 외곽 임무다. 방장의 선택과 시드로 `map.mission`과 `map.mission.second`를 함께 만들고, 각각의 `origin`과 `branch`를 사용한다. `fieldWorks(mission)`의 순서가 작업 지점 키 `work:<순번>:<비트>`와 `mission.update.jobs[]`의 순서다. 분대는 두 현장을 동시에 진행할 수 있고 두 곳의 마무리 연출까지 끝나야 귀환이 열린다. 플레이어마다 진행 중인 상호작용은 독립이고, 작업장의 `workMask`, `turn`, `progress`는 권한을 가진 시뮬레이션에서 한 번 갱신하여 `mission.update.jobs[]`의 각 레코드로 전달한다. `map.worksites`는 현장별 첫 블록 종류를 키로 삼는다. 작업장의 움직이는 부분은 `workLive` 아래 두고 `workUpdate(clock, mask, turn, progress, motion)`에서 화면에 반영한다. 동상은 각 장치의 진행도와 손잡이 조작자 ID를 보낸다. 발전소는 `breakable` 물막이 파괴 후 수로가 차면 바늘 위치를 `rpm`으로 전송하고 동기 구간의 조작을 방장이 확정한다. 게스트는 움직이는 값만 프레임마다 보간하며 작업 완료와 담당자 변경은 즉시 적용한다.

현장 작업은 `content/campaign/field-jobs.js`의 `work.points`에 둔다. E로 잡은 동안 WASD를 장치의 절대 위치로 바꿔 기존 포인터 두 축에 보내며 호스트의 `moveTool`이 누적 회전, 왕복, 정렬과 당김을 판정한다. `mission.update.jobs[i].tool`은 본인이 잡은 지점의 비트다. 작업 지점은 시야가 트인 10m 안에서 `CombatFeedback`의 흰 원을 쓰고, 바로 앞에서는 E 안내로 바뀐다. `site.branch`는 두 작업장의 최소 거리(m)이며 원격 지점은 `mission.branch`의 좌표와 방향을 쓴다.

- `wheel`은 `laps`, `pull`과 `polish`는 `strokes`, `scan`은 `lanes`를 읽는다. `axis`가 있는 연마대는 완성한 범위와 움직이는 패드 위치를 분리한다. `work.machine`과 `runs[].source`는 부지 원점에 대한 상대 좌표이며 `fieldWork`에서 한 번 월드 좌표로 바꾼다. 작업음은 지점 또는 가동 중인 기계에서 낸다.
- `tune`은 접시의 `pan` 및 `tilt` 값으로 실제 `mast`를 겨눈다. 각 축의 위치를 보존하고 구동 중에는 `tool:servo`, 정렬되면 `tool:radio`와 탑의 `tool:response`를 재생한다. `balance`는 레버로 설정한 `flow`, 관성이 있는 `rpm`, 회로별 `dial.loads`를 구별한다.
- `type`에서 `place`로 사진과 제목을 골라 `edition = 사진 번호 × 3 + 제목 번호`를 만든다. 번호는 0부터 세고 변경 때만 `selectCue`를 낸다. `ink`는 롤러, `impression`은 교정지를 보며 당기는 인쇄 손잡이다. `switch`는 호외 적재 후 사용하는 송출 스위치다. 교정부터 살포까지 같은 지면을 사용한다.
- `cargo.handoff`의 `motion`, `seconds`와 수취점이 인계 동작과 판정을 정한다. 반경 진입만으로 물건을 넘기지 않는다. `load0…3`, `carrier0…3`, `handoff0…3`으로 동시 인계를 구분하고 `saved`는 인계가 성립할 때만 바뀐다. `cargo.escape`가 있으면 화물 워프에서 `unloaded`와 도착한 `sent`를 구분한다. `flight0…3`에 던진 위치와 경과율, 해당 물건의 비트를 담는다. 호스트가 비행 종료를 판정하며 시점 변경이나 운반자 이탈은 비행을 중단하지 않는다. 분대 귀환은 두 임무 모두 마무리해야 열린다.

`hd2FieldDocument`의 3인칭 본거지와 외곽 시설에는 각각 지형 스탬프의 `rise`, `lanes`를 사용한다. 본거지 안쪽에는 `keep`으로 높인 안뜰과 낮춘 보급로가 있다. `stores` 좌표의 `supplySites` 항목에 `ammoOnly`가 있으면 탄약 팩 한 개만 둔다. 보급 호출의 구성은 유지한다.

`view/game/coop-flow.js`가 일반 출격 준비에 `{ room, raid, index, session, authority, players }`를
넘긴다. 맵 팩토리의 `create({ seed })`는 같은 시드의 지형과 배치를 만들며, 인자를 생략하면
기존 출격과 같은 기본값을 적용한다. 로비의 무기 선택은 `createCoopSession(mapId, weaponKey)`로
변환한다. 협동 세션은 각각 메모리에 만들고 캠페인 슬롯과 분리한다.

`RtcTransport`의 `sendReliable(bytes, size)`, `sendSnapshot(bytes, size)`, 수신 콜백과
누적 바이트 카운터가 전송 경계다. 신뢰 채널의 `backlogged`가 참이면 호스트는
그 게스트의 입력 확인 번호만 `null`로 넘겨 새 델타 생성을 보류한다. 대기 중에는
일회성 사건을 보존하고 연속 갱신은 재개 시 최신 상태만 보낸다. 두 배열은 각 사건의
`at`(앞선 연속 갱신 수)로 원래 순서를 복원한다. 이미 인코딩한 신뢰 델타는 버리지 않는다.
발소리·비행 중 탄·플레이어 총구 섬광의 갱신은 20Hz로 추려도 개수가 달라진다.
이를 사건 배열에 담아 뒤따르는 HUD·장비 메뉴의 델타 슬롯을 유지한다.
게스트가 화면마다 처리하는 카메라 추적·갱신과 차량 표시 호출은 전송하지 않는다.
TPS에서는 호스트 워커 입력과 게스트 조작 모두 그 프레임의 카메라 회전을 반영한 뒤 기록한다.
게스트는 무덤·감지 파동·폭발·명중 효과를 그리는 동안 자신의 프레임 시간을 쓴다. 사망 동작은 일회성 사건이며 발걸음에는 직전 전송부터 누적한 이동 거리를 쓴다.

게스트의 입력 전송은 초당 최대 40회다. 클릭·키 누름·방아쇠 해제는 순서를 보장하는 채널로 보내고, 사이의 이동과 시점은 재전송 없는 역방향 스냅샷 채널로 보낸다. 이동에는 두 월드 행렬과 마지막 기준 입력 번호가 있다(223바이트). 이미 적용한 번호나 다른 기준에 속하는 표본은 버린다.
`motionInput: 2`에서 줌이 바뀌면 투영 행렬 두 개도 다음 기준 입력까지 매번 포함한다(351바이트). 기준 입력은 347바이트다. 최근 20개 입력 안에 기준 입력도 적용 회신도 없으면 28개 대기 한도 전에 기준 입력을 갱신한다. 줌이 멈추면 바뀐 투영도 기준 입력에 반영한다. 이전 호스트의 `motionInput: true`는 투영 변경과 20회마다 기준 입력을 보내며 `shortInput`은 순서가 보장된 채널에서만 행렬을 생략한다(91/219/347바이트).

연결 응답에서 `deflate`를 지원한 상대에게만 방장이 1,024~64,000바이트 상태 메시지를 압축해 본다. 줄어든 결과가 16,000바이트 이하면 한 번에 보내고 기존 수신 버퍼에 푼다. 나머지는 종전 분할 형식이다. 패킷 간 압축 이력은 없다.
`queuedPeers`는 한 참가자에게 보낼 데이터가 밀리기 시작했을 때에만 해당 비트를 켠다. 이때 위치와 입력 회신은 계속 보내고, 연속 표시 갱신을 약 150ms 단위로 모은다. 일회성 사건은 순서를 유지한다. 기준 위치는 평소 위치 전송 40회마다(약 2초) 갱신한다. 방장 화면의 프레임 수와 무관하다. 로스터가 바뀌면 표시 상태와 새 기준 위치를 함께 보낸다. 심한 적체와 재접속 중에는 기존 `backlogged` 처리가 우선이다.

F8이 열려 있으면 `RtcTransport.sampleLatency()`가 2.4초 간격으로 선택된 ICE 경로의 `currentRoundTripTime`을 읽는다. 게스트의 입력 확인 시간은 입력 전송부터 실제로 적용된 번호가 처음 회신될 때까지의 왕복 시간이다. 두 수치는 각각 로컬 시계로 얻고 별도로 핑 패킷을 보내지 않는다.

F8의 연결 경로는 선택된 후보 쌍에서 읽는다. 내 쪽에 TURN이 있으면 `relayProtocol`이 브라우저에서 중계 서버까지의 실제 전송 방식이다. 방장은 상대의 발소리 청취 반경에 2m 여유를 두고 먼 적의 보행 거리를 제외한다. 실제 감쇠와 청취 판정은 각 화면에서 한다. 게스트의 적 방향은 이미 받은 스냅샷을 보간하고, 표시용 속도는 0.01m/s 단위다. 전투 판정에 쓰는 원본 값은 바뀌지 않는다. `GUEST_TICKS`에 속하는 이펙트와 카메라 갱신은 각 화면에서 처리한다.
`capturePlayerInput`은 브라우저의 `settings.controls.arcadeDrive`를 로컬 대원의 입력에만 기록한다.
워커는 대원별로 복원하고 협동은 기존 입력 플래그의 13번 비트를 쓴다. 운전석에 앉은 대원의
`input.arcadeDrive`만 주행에 적용하며 설정이 없는 클라이언트는 기본값인 꺼짐으로 처리한다.
창 크기나 카메라 배율이 0인 동안은 입력 번호와 기준 행렬을 유지한다. 게스트의 HUD 수류탄
버튼도 해당 대원의 `combat.grenades.holdRandom` 명령을 사용한다.
출격 중 WebRTC 연결이 중단되면 해당 연결만 전송을 보류하고 호스트가 `restartIce()`를 요청한다.
기존 방의 인증된 상대와만 SDP를 다시 교환하며 같은 슬롯과 데이터 채널을 이어 쓴다.
신호 전송이 일시적으로 실패하면 한 번 재시도한다. 방이 닫힌 경우에는 재시도하지 않는다.
18초 내 복구하지 못하거나 채널이 닫히면 정리한다. 호스트는 0.5초간 새 조작이 없는
게스트의 이동과 사격 입력을 놓고 다음 입력부터 다시 적용한다.
3인칭에서는 엄폐 윤곽과 거리 검사를 끈다. 다른 시점에서는 해당 플레이어가 범위에 들어가고 나갈 때만 전송하고 엄폐물 파괴는 모두에게
알린다. `CoopWire.encode`는 압축한 실제 크기를 검사한다. 한도를 넘으면 크기 0을
반환해 기존 `sendReliable` 경로가 해당 연결만 닫는다.
채널 종료와 송신이 겹치면 해당 연결만 닫고 오류를 `[REEDLINE COOP]`와 상대 번호로 기록한다.
개발용 `reedline.worker.state()`의 `links`에서 각 연결의 전송량, 대기 바이트, 마지막 오류를
확인한다. `player`와 `players`에는 차량 번호와 좌석 번호, 역할과 호출 종류가 들어간다.
시야는 게스트별 행위자 프레임에서 읽고 적 표시를 프레임마다 한 번 갱신한다. 폭발과 차량
충돌의 충격은 한 번씩 전달하며 탄착점과 명중 판정은 `tracer.end`에서만 보낸다.
행위자 변환은 신뢰 채널의 기준 프레임에 대해 양자화한 델타를 보낸다.
게스트는 기준 프레임과 맵 행 순서가 맞는 최신 델타를 받아 원격 행위자를 보간하고,
로컬 이동은 지형 충돌 쿼리로 예측한 뒤 권위 위치와 마지막 적용 입력 번호로 보정한다.

협동 출격 준비 화면은 장면을 데운 뒤 `waitForParty()`가 끝날 때까지 입력을 막는다.
호스트는 각 게스트의 READY 또는 연결 종료를 기다린다. 게스트는 READY를 보낸 뒤
호스트가 첫 시뮬레이션을 진행한 신뢰 프레임을 받아야 한다. 초기 장면을 위한 0번
프레임으로는 시작하지 않는다. 진행 중에는 마지막 적용 번호보다 최대 28개 앞서서
입력을 전송한다. 확인이 늦어져 멈춘 동안의 입력을 한꺼번에 재생하지 않는다.
연결 전 대기 시간이 18초를 넘긴 게스트는 방을 떠나 같은 장비와 코드로 다시 참가할 수 있다.

게스트는 기존 행위자 프레임의 `death` 자세와 `phase`(초)로 쓰러지는 동작을 재생한다. 포드 안에서는 `visible`이 꺼진다.
증원 대기 중에는 호스트와 게스트 모두 적과 차량을 계속 본다. 협동 메뉴는 열어 둔 사람의 입력만 막는다.
메뉴를 열어 둔 채 쓰러져도 Esc로 닫을 수 있고 조작은 복귀 후 돌아온다.
호스트의 개인 결과가 먼저 나오면 게스트가 각자 결과를 받고 떠날 때까지 시뮬레이션을 유지한다.
호스트가 직접 방을 닫으면 남은 게스트에게 연결 종료를 알린다.

### 분대 증원

워커는 각 대원의 증원 대기 여부를 `combat.reinforcing`의 참·거짓으로 전달한다.
`traversalFrozen(raid)`는 혼자 플레이할 때의 일시정지와 최종 쓰러짐 연출에서만 월드 애니메이션을 멈춘다.
혼자 쓰러지거나 전원이 쓰러져도 복귀하는 포드가 있으면 `stepRaid`가 협동과 같은 순서로 적·차량·효과를 갱신한다.
적은 쓰러진 대원을 표적으로 삼지 않고 순찰과 수색을 계속한다. 3인칭에서 `extraction.portal`을 켜면 `size`는 포탈의 지름이다. 충전 시간은 분대가 공유하고 진입은 대원별로 판정한다. 쓰러져도 충전은 계속된다. 재투입 대기 중인 대원은 포탈에 들어갈 수 없다.

들판의 `missionCalls`에 증원이 있다. 생존자가 Ctrl을 누르고 ↑ ↓ → ← ↑를 입력한 뒤 신호기를 던진다.
분대가 공유하는 `SupportDeliveries`는 출격 인원당 5회를 합산한다. 남은 횟수가 0이면 120초 뒤 한 번만 충전한다.
`fall()`은 쓰러진 대원을 한 번만 `waiting`에 넣는다. `reinforce(at, from)`은 대기 순서대로 기존
`delivery`를 시작한다. 포드를 배정할 때만 대기열에서 빼고 1회를 쓴다. 신호기가 겹쳐도 대원마다 포드는 하나다.
분대원 호출 대기 안내는 아직 현장에 살아 있는 동료가 있을 때만 보인다.
신호기로 호출하면 착지점을 중심으로 대원별 포드를 나눠 투하한다. 혼자 쓰러지거나 전멸하면 `autoDrop`이
마지막으로 쓰러진 자리에서 30m 떨어진 원 위의 임의 방향부터 검사한다. 모든 대원이 작전 구역 안에서
서고 나올 수 있는 곳 중 적과의 간격이 `clearance`(기본 8m, 3인칭 24m)에 포드 대열 너비의 절반을
더한 거리 이상인 곳을 우선한다. 포위되면 설 수 있는 곳 중 간격이 가장 큰 지점을 고른다.
해당 반경에 설 곳이 없으면 5m씩 좁히고 마지막에는 출발 지점을 쓴다.

3인칭에서는 쓰러진 뒤 3초간 본인 모습을 보여 준다. 관전 카메라와 증원 예약은
`content/games/shoulder.js`의 `reinforceDelay`를 함께 쓴다. 일찍 호출하면 포드와 착지점을
바로 배정하고 대원별 `combat.deathAge`에 따라 남은 시간만 기다린다. 3초가 지난 뒤 호출하면 바로 낙하한다.
유예 중에도 월드와 재충전 시계는 계속 진행한다. 강하와 호출 효과는 낙하 시작부터 모든 대원에게 보인다.

`mode.aimFollowCamera.spectating`은 관전 중인 분대원 객체이며 대상을 따라가지 않을 때는 `null`이다.
쓰러짐을 보여 주는 동안 `Ragdolls.fallPosition(root, out, velocity)`은 해당 캐릭터를 그릴 때와 같은 비율로 보간한
골반의 월드 좌표를 `out`에 담아 반환한다. 숨겨졌거나 물리 계산이 끝났거나 다시 일어날 몸이면 `null`을 반환한다.
선택 인자 `velocity`에는 골반의 선속도를 기록한다. `Recall`은 비행 궤적을 앞질러 포탈의 위치와 각도를 한 번 정하고, 몸이 포탈을 지나는 부분부터 `fallPlane`으로 잘라낸다. 공중에서 몸의 속도와 크기는 바꾸지 않는다. 바닥에서는 발밑에 포탈이 열리고 중력으로 내려간다. 카메라는 마지막으로 보인 위치를 유지한다.
`frameFall`은 `combat.deathAge`가 유예를 채우면 생존자를 고른다. 관전 대상이 쓰러지거나 이탈하면
분대 순서로 다음 생존자를 고르고, 탑승 중에는 보간된 차체와 좌석을 따라간다.
`mode.player`와 입력 주체는 유지한다. `capturePlayerAim`은 관전 중 쓰러지기 전 각도만 보내고 조준점을 비운다.
본인 강하의 `ReinforceCamera`가 시작되면 관전을 마친다.

`map.spawn.dive`와 `reinforce.dive`가 켜진 첫 출격은 플레이 준비가 끝난 첫 틱에 `SupportDeliveries.deploy(states)`를 한 번 호출한다. 출발 좌표와 장비를 보존하고 분대 증원 횟수는 쓰지 않는다. 3인칭 첫 출격과 증원은 `APOSTLE_DIVE`로 5초간 내려와 지면에 박힌다. 양손을 짚고 올라온 2.08초에 `reinforced()`가 복귀시키고 0.62초 뒤 조작을 넘긴다. 기본 냉장고 증원은 착지 1.3초 뒤 문이 열리고 1.6초 뒤 복귀한다.
솔로와 협동 모두 첫 생존 프레임에 체력을 최대로 채우고 출혈을 없앤다. `Vitals`와 세션 값은 동시에 바뀐다.
`death.clear`를 받으면 `CombatFeedback.clearHits()`가 이전 피격 표시와 잔상을 지우고
체력 숫자와 막대에 즉시 100/100을 표시한다. `Vitals.guardSeconds`는 각 호출의 `holdSeconds`와
조작 복귀 후 2초간 직접 피해와 화상을 막는다. 3인칭 `hitText: false`는 본인과 적의 피해 숫자를 모두 끈다.

`SupportDeliveries.snapshot(out, playerIndex)`의 `mine`은 본인의 증원에서만 참이다. `owner`는 분대 원래 순서다. `SupportDeliveriesView`는 `snapshotRow`로 대원을 연결해 일반 포즈를 동기화한 뒤 `present()`에서 강하 자세를 적용한다. `APOSTLE_DESCENT`가 본인의 강하를 위에서 따라가다가 얼굴을 비추고 어깨 시점으로 돌아온다.
`ApostleDive`의 불길은 3인칭 첫 출격과 증원에서 대원마다 하나씩 그린다.
카메라를 향하는 면에선 사도를 돌아볼 때마다 불길이 시선을 따라 돌아갔다.
낙하 속도와 방향으로 기울인 입체 메시 둘레에 UV를 붙이고, 낙하 거리로 무늬를 움직인다.
대원 순서에 따라 색과 시작 위상이 달라진다. 접지와 멀미 완화 설정에서는 이 메시를 숨긴다.
발밑의 매끈한 반구나 같은 간격의 점멸도 속도를 읽기 어렵게 했다.
[오리온 재진입 앞창 영상](https://images.nasa.gov/details/GOPR1149) 11분 13초와 11분 21초의
서로 다른 방향으로 짧게 밝아지는 빛, 사용자가 제공한 파티마 영상 3.12초의 갈라진 형태를 참고했다.
원본 영상을 게임에 포함하지 않는다. 검수할 때는 실제 강하 속도, 한 순간에 시점만 한 바퀴 돌리는 장면,
그리고 머리카락과 불길의 겹침을 각각 확인한다.
[W-1 측면 카메라](https://www.youtube.com/watch?v=qw4DseiPu7E&t=182s) 3분 2초에서는
가느다란 잔상 사이에 굵은 빛이 불규칙하게 튄다. 발 앞에 연속된 테두리를 두면 방패처럼 보여서
가닥마다 끊기는 높이와 밝아지는 순간을 따로 잡았다.
긴 머리가 접힐 때는 이웃한 두 프레임의 머리 안쪽도 대조한다. 강하 후반에 한 프레임만 갈색으로
덮였던 것은 머리카락 뒷면의 윤곽이 선 폭만큼 밀리면서 앞면을 통과했기 때문이다.
양면 머리카락의 윤곽에는 해당 면의 깊이 기울기와 선 폭에 맞춰 polygon offset을 준다.
수관을 지나면 `WorldVisibility.canopyFocus`에 강하 위치와 탑뷰 가중치를 담는다. 렌즈 앞의 잎만 기존 디더링으로 걷어내고 그 아래 잎과 줄기·충돌은 유지한다.
어깨 시점으로 돌아가거나 도중에 종료하면 가중치는 0이 된다.
호출자와 다른 동료의 시점은 유지한다. 냉장고를 쓰는 경우 하차 중 본인의 빈 냉장고가 어깨 시점을 가리면
가려지는 동안에만 해당 냉장고를 본인 화면에서 숨긴다. 하강 중 조준이 풀리면 `CinematicCamera`는
하차 시 조준이 풀린 뒤의 시야각으로 부드럽게 복귀한다.

냉장고를 타는 증원은 `REINFORCE_LOOK.drop`으로 낙하 연출을 조정한다. `dropHeight(descent, extraHeight)`는
기본 32m 포물선에 68m를 더한다. 추가 낙차의 45%는 등속, 55%는 시간의 8제곱에 따라 움직인다.
출발 고도는 100m이고 5초째에 약 78.8m/s로 닿는다. 카메라와 음향은 `REINFORCE_DROP`의 시간을 공유한다.
보급과 미리보기는 기본 궤도를 쓴다. 착지 1.45초 전부터 낮은 울림, 0.42초 전부터 바람 소리가 들리고
0.12초 전에는 `GrenadeBurst.gust`가 지면을 따라 먼지를 민다. [NASA/JPL의 착륙 영상 해설](https://science.nasa.gov/image-article/apod-2021-february-20-perseverance-how-to-land-on-mars/)에서
접지 직전 지표에 생긴 먼지 자국을 참고했다. 영상과 소리는 게임에 가져오지 않았다.

본인 탑뷰는 포드에서 점차 멀어졌다가 착지 0.42초 전부터 10.7m에서 7.1m로 다가온다.
수직 시야각은 53도에서 65도까지 넓어진 뒤 착지 순간 54도가 된다. 카메라가 아래로 한 번 눌렸다가 복원된다.
`ReinforceCamera`는 `RibbonEffectBatch` 하나에 최대 64개의 흰 기류를 미리 준비한다. 포드 높이로 위치를 계산해
중앙은 비우고 가장자리를 스쳐 지나가게 한다. 접지 즉시 기류를 끈다. 어지러움 완화는 기류와 카메라 눌림을 끄고
간격과 시야각을 고정한다. 카메라 흔들림을 꺼도 착지 반동이 없어진다.
[속도별 시야각과 주변부의 입자 연출](https://elliotdev.gg/adding-the-feeling-of-speed/)과
[Xbox 카메라 접근성 지침](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/117)을 참고했다.

충돌 시 `reinforce.impact.sound`는 기존 폭발머핀 녹음을 재생한다. `SupportDeliveriesView`는
같은 프레임의 하강음·낮은 충돌음·문소리를 각각 한 번만 재생하며 본인 포드, 더 잘 들리는 포드 순으로 고른다.
착지 직전 먼지 10개는 냉장고 밑에 밀착한다. 무거운 착지에 공용인 `GrenadeBurst.slam`은 경사에 맞춰
먼지 24개와 회전하는 흙덩이 12개를 불규칙한 부채꼴로 함께 퍼뜨린다. 중심 먼지 10개까지 한 대에 56개다.
미리 준비한 입자 방출기 세 개를 쓰며 1.1초 안에 모두 사라진다.

전멸하면 `stepRaid`가 같은 증원을 자동 호출하고 포드가 열릴 때까지 공용 시계를 진행한다. 남은 횟수만큼
복귀하고 나머지는 대기한다. 남은 횟수와 복귀 중인 대원이 모두 없을 때 전멸 처리를 마친다.
마지막 생존자가 탈출하면 추가 호출을 하지 않는다. 접속이 끊긴 대원은 대기열에서 빠진다.
설정은 `content/combat/support-pod.js`의 `REINFORCE_POD`에 있다.
문이 열린 뒤 `threshold` 0.43m에서 보이기 시작해 `walk` 1.12m를 더 걷는다. 어깨 시점으로 돌아갈 때
본인의 빈 포드가 시야를 가리면 로딩 중 `Graves.prepareBody`로 준비한 재질을 `setBodyOpacity`로
전환한다. 완전히 가려지는 구간에는 본체를 `SHADOW_LAYER`에만 남겨 지면의 그림자를 유지하고,
시야가 트이면 원래의 레이어 마스크와 재질을 복원한다. 다른 대원의 화면과 포드 수명에는 영향이 없다.

`cast: "salvo"`에 `orbital: { model, size, height }`를 지정하면 비콘 위치로 한 발만 내려온다.
비콘이 움직이는 차체나 포탑에 붙으면 `anchor`로 접점을 갱신한다. 착탄 순간 위에서 한 번 더 검사해 지붕에 직격하면 그 지점을 따라간다. 부착 상태는 `shell.attached`로 내보낸다.
`shell.hit`은 호출 시전이 시작된 뒤 착탄까지의 초(`blasts.start`)다. 착탄하면 `shell.landed`가 켜지고
`<호출>:land` 음향을 한 번 재생한다. `blasts.seconds` 후 `shell.time`에 호스트가 `grenades.explode`를
한 번 실행한다. 협동 화면은 `support.update`의 `shell.fired`에서 투하물을 숨긴다. 함대 연출은 `warps`가 있어야 한다.

Flyover calls (user 2026-12-18; Helldivers 2's Eagles): a call with `cast: "flyover"` (`rules/combat/flyover-cast.js` `FLYOVER`, registered in `CASTS`) flies `plane.model` (a model prop with `flown: true`, preloaded by `content/world/model-preloads.js` from every call's `plane`) along a reference line fixed when the cast starts, with minimum altitude `plane.height` m above the beacon. The strike reference crosses the beacon `plane.over` s into the cast at `plane.speed` m/s, along the thrower-to-beacon line (`course: "along"`) or across it (`"across"`, side at random); `planeAt(cast, t, out)` gives its position, and the cast ends once the reference is `plane.away` m past. `run.pattern` makes the cast's `shells` (`{ at, side, time, launch, shot, blast, fired }`, as a salvo's, but with no `warn`: no laser, `support-calls-view.js` skips them): `"line"` (`from`, `length`, `count`: rounds where the guns reach as it passes, up to `side` m off the course; `gun`: heard as one gun run, cue `"<call>:gun"`, as the first leaves the plane), `"carpet"` (`count`, `spacing`, `drop`: bombs landing along the strike line), `"rockets"` (`search`, `volleys`, `per`, `gap`, `range`, `speed`, `spread`: at the enemy with the most `profile.health` within `search` of the beacon, followed until launch; `direct: { damage, tier, reach }` on that target). Each shell bursts at its `time` through `grenades.explode(at, blast)`; its pass is heard as cue `"<call>:pass"`. The view (`view/combat/flyover-view.js` `FlyoverView`, made by `SupportCallsView`) has one plane per player and flyover kind and a fixed pool of streaks (`SkyLine`) and bombs, all made at load. A blast's `falloff: "linear"` deals `innerDamage` inside `innerRadius`, then `damage` falling to 0 at `radius` (`blastDamage`); its `tier` (Helldivers 2's armour penetration, 0-11; `outerTier` past `innerRadius`) is set on the hit as `hit.tier` for armour tiers (the HD1 flat armour ignores it). A blast may be drawn smaller than it hurts (`drawn`: the radius the view draws, `scorch`: its mark's half width, m). The course is fixed by where the beacon was thrown from. `flyoverBlastSlots(kinds)` sizes the view’s blast pools at load. Each player can call the same plane. Gun rounds reserve ground marks, short flashes and spray separately from the heavy cloud emitters. The impact event already supplies the height of the ground under the blast. Call groups: `CALL_GROUPS` (`content/calls.js`) `{ <group>: { rearm } }`; a call with `group` has `uses` per rearm: when every call of that group in `mapCalls` has none left, `SupportCalls.rearming` holds the group for `rearm` s (no call of it is `ready`), then their spent uses are cleared. `SupportCalls.wait(kind)` is the longer of the cooldown and the rearm; `span(kind)` the whole of it; `support.update`'s `cooldowns` pairs are `[kind, left, span]` and the menu sweeps by `left / span`.

An optional `plane.path` curves the approach and departure around the attack
line. Attack aircraft travel along this axis at `path.pass` m/s, offset by
`-path.trail` m at `plane.over`. The strike timing still uses `plane.speed`.
Choose `entry` and `exit` so that every release falls on the straight section.
The aircraft levels at `path.low` with matching pitch rates through the pull-up.
For a powered pass, `path.pullTime` (default 1.1 s) sets the time scale
of this transition. Keep the last cannon release ahead of the low point.
A model may define `muzzle` in the same coordinates as the jet nozzles.
That socket carries a reserved gun flash and starts each tracer at its
release pose. The pass cue includes the time for a trailing gunship to cross
the beacon. `blast.soundLevel` scales the impact sound only (default 1).
Bombs inherit its velocity and slow along the axis to meet the scheduled
ground impacts. `planeAt(cast, seconds, out, attitude?)` writes world position into
`out` and the tangent's YXZ yaw, pitch and roll in radians and vertical
velocity `rise` in m/s into a supplied attitude. The relative curvature
`pull` brings out the wingtip trails in a straight pull-out as well as
in a bank. The view and the payload
use the same function. `RibbonEffectBatch.wake(scene, points, capacity, name, fog = true)`
creates a fixed strip batch for passing aircraft, falling pods or ballistic
rounds. It shares the material setup and skips ground receiver captures.
`RibbonEffectBatch.addFacing(path, eye, width, opacity)`
writes one tapered ribbon through exactly the batch's number of points,
newest first. A full fixed batch skips the ribbon. `plane.path.tip` places
the trails at the wing tips. On the aircraft model, `MODEL_PROPS[model].jets`
lists each nozzle as `[x, y, z, radius]` in GLB units, facing aft along local
−Z. `FlyoverView` draws all active jets with one fixed `MeshEffectBatch`
and optional bloom. Plume length follows the climb and the hover manoeuvre.
`MODEL_PROPS[model].rack` gives the rocket origin in units of `plane.length`.
`FlyoverView` mirrors X by wing, applies the release attitude and samples
rocket smoke every 0.54 m, up to 24 puffs per update per rocket.
The blast view samples terrain at activation
and uses `gridHeight` for its moving arcs. Damage still queries the world.

A plane that hovers (`plane.hover: { brake, seconds }`, the armed truck): it slows evenly from `speed` over `brake` m to a stop over the beacon at `over`, stays `seconds`, then speeds up evenly over the same distance and flies on (`planeAt` follows it; the cast lasts till it is `away` m past). `run.pattern: "drop"` (`vehicle`: a `VEHICLES` key, `hang` m under the plane, `hold` s into its stop, `blast`: the landing's) drops a vehicle. A call with `run.vehicle` has one vehicle record (`deployCall`) held from the load as the cover slots are (`rules/combat/support-cover.js`): the view places its model prop under the ground (`STOWED_AT`, `view/world/map-factories.js`) and `WorldQuery` makes the record from it, `reserveCallVehicles(map, world)` (in `createSimulation`) makes bare ones for a world without models. A held record is `stowed` (not drawn, `vehicleInReach` skips it); the cast takes it (`takeCallVehicle(combat, kind, at)`: none while someone is in or boarding it or it is `carried` already, or with no room at the beacon — `world.canStand` over its half diagonal and height, as a sentry's `canDeploy` without the actor check (what stands there is crushed) — then the call goes out unspent) reset as a new record where it stands, `carried` under the plane (posed each frame through `world.poseVehicle`), lets it fall at `launch`, and at the shell's `time` it stands on the beacon; `poseVehicle` keeps a call vehicle's collider off while `stowed` or `carried` (both mirrored to the view). The landing blast passes its own body (`explode(..., { ignore })`). The flyover view draws no shell for `shot: "vehicle"` (the vehicle's rig draws it).

Sentries (`rules/combat/support-sentries.js` `SupportSentries`) share the mount, ammunition and firing interval. `readySentry(record, spec, owner, yaw)` activates a mount on deployment or landing. A carried mount has no owner.

- A `CALLS[kind].cover.sentry` mortar belongs to the caller. It picks the nearest
  reachable enemy between `minRange` and `range` horizontally, capped by optional
  `search`. Without a target it sweeps and levels at the rates in `idle`.
  Canoa tracks one target within 8–70 m and fires a single shell at the ground
  beneath it at release. The first aim and load take `aimSeconds` (1.68 s).
  The next aim and load overlap the end of the 3 s reload. Losing the target
  restarts aiming from the current pose. `grenades.planArc` solves the bore,
  elevation (35–89°) and velocity together. `grenades.launchArc` consumes the
  shared plan on release. The pooled `SHELL` uses `gravityFactor: 10` and zero
  linear damping for a nominal 1.3 s flight. The muzzle plays `sentry.launchSound`
  (`cannaCannon`) separately from the impact. Damage is 600 within 2.5 m and
  250 beyond that out to 6 m, without falloff. Both zones use AP3. In TPS,
  tier 2 light armour takes full damage, tier 3 medium takes 60% and tier 4
  heavy armour blocks it.
- A `VEHICLES[key].sentry` gun takes aim and trigger only from the live occupant of the `gunner` seat. The gunner's input point under the crosshair (or the camera direction without a pick) is transformed into chassis space every step, even between rounds. Holding the primary button fires every `interval` seconds. In locked third person the gunner uses `angleRecoil.mounted`. Its `settle` (seconds) damps the kick between rounds before regular recovery. The next aim ray includes that kick, so only free aim adds the separate barrel climb. The existing `weapon.sentryShot` event drives the flash, belt, rearward stroke and grips for everyone. Releasing the trigger stops firing immediately. The gunner's `ShotResolution.prepareShot` uses the actual tilted and shaken muzzle, pivot as `breechAt` and chassis as `ignore`. Damage credit and hit confirmation go to the gunner. The truck does not scan for enemies.

`sentryGunRules` (`rules/simulation/weapon-rules.js`) is the gun's row as the game has it (`effectiveWeaponRules`), `round` fields changed. A gun never points under `lowestElevation(spec, yaw)`: the line from the pivot that keeps `margin` m over each of its mount's `clear` boxes, plus `scatter`. The pivot is `at` in the mount's frame (`x`, `y` or `minY`, `z`, turned by `yaw` or `angle`). `record.aimYaw` (rad, about the mount) and `aimElevation` (degrees) are where it points; a cover slot sends them as `cover.aim`, a vehicle carries them in its mirrored state. Models: `view/combat/support-deployable-models.js` `supportDeployableModel(look, spec)` (`carrotMortar`, `gunTurret`: `aimPivot` turns, `elevationPivot` tilts; `gunTurret` fills from the GLB `spec.model.id` (a `MODEL_PROPS` id, preloaded for every vehicle that has one), its named parts in `model.head` turning, in `model.gun` tilting about `model.at` (the trunnion, on the barrel's line), `model.base` staying on the floor (all remaining parts by default), each group one mesh by `mergePainted` (engine/render/model-lod.js: every part painted its material's colour under one vertex-colour material; a part whose material has a map (one per group: the panel's emblem) keeps its UVs and the mesh takes the map (drawn with 8x anisotropy), the other parts sampling it at the material's `userData.blank` (glTF material extras), a white area; `paintPiece(mesh, name, color)` recolours one named piece of such a mesh (its vertex colours, one buffer update); a gun turret with `model.feed { parts, links }` moves its belt one link toward the gun each shot (`root.feed()` on `weapon.sentryShot`, `root.feedStep(dt)` each frame from the vehicle rig: the pieces' vertices, its outline drawn from the same ones); `mergeByMaterial` is the one-mesh-per-material form), `muzzle`/`eject` points on the gun, `ejectDir` the way its wrapper flies, `root.loadRound(ammo)` paints the parts in `model.round` (the belt's candies) the round's `wrapper` colour (its gun's own round at first, `sentryGunRules`; a shot of another kind repaints them); each gun shot sends `weapon.sentryShot` (the vehicle index, the round's `ammoKind`) and the view throws the round's wrapper from the model's eject point (`WeaponEquipmentView.ejectFrom`, the game's rule `wrappers`)) posed by `aimDeployable(object, yaw, elevation)` from `CoverView.aim` and from the vehicle's rig (`view/world/vehicle-rig.js`, standing on `spec.sentry.floor`); a `stowed` vehicle's group is hidden, and a vehicle that is no longer `broken` gets its own materials back. `prepareShot` takes `breechAt` (the mount pivot in world space), `marker` (false: the shot's hits on enemies and cover give the player none of her own gun's feedback, crosshair X or confirmation; the damage number and flash stay) and `ignore` (a record the shot and its muzzle check pass; `ProjectileFlight` passes it in its static and door traces); `ProjectileFlight.configure` reserves rounds for every vehicle gun sentry.

On a crew-operated `gunTurret`, `model.pintle.feet` uses the gunner's vehicle-local
foot point. The footboard follows yaw only. `model.grips` gives left and right
hand centres relative to the trunnion before elevation. Both grips and the
rear sight turn and tilt with the receiver. `model.pintle` names the loaded
parts supplying the four existing finishes. Optional `model.fit` scales
individual pieces around their centres and translates them before the merge.
Selecting `model.base` omits unused parts such as the old sensor and motor.

A mounted gun transforms its pivot offset and its direction through the
chassis yaw, pitch and roll. The mount stores local angles. The sight
check starts at the transformed pivot. On an armed vehicle, `tickVehicle`
advances `shakeTime` while the starter, engine or an impact shakes the bed.
`vehicleShake` supplies the same local rotation to the rig and the gun.
It moves the pivot, muzzle and shot direction after tracking, so the motors
cannot instantly cancel vibration. After a lined-up shot, `release` seconds
allow follow-through at the same cadence along the real barrel.
`recoil.kick` adds elevation in degrees per shot and `recoil.settle`
gives its decay time in seconds. `readySentry` clears both on deployment.

`ballistics.friendlyFire` includes both sides in first-contact and splash
tests. A hand-fired round excludes its shooter. `canUsePersonalGun(player)`
permits individual guns on foot and in a `window` or `bed` seat. The
passenger's own muzzle starts the shot. Window seats keep free look but
block shots aimed back across the cabin. The vehicle mirror carries
`hullHp` for the seated HUD. Drivers and gunners see hull health in place
of the ammunition for their stowed gun. The reticle, `lineOf` and projectile
skip the firing car and its occupants. A mounted gun also skips its mount
and occupants. Ownership still controls credit.
`ballistics.ricochet` supplies two colours for a deflection
using the same flash pool. In perspective the spark angles out from
contact past the reticle. Its size follows the field of view up to a
fixed world limit. The candy fragments still start on the plate.
`groundDistance(a, b)` in `engine/areas.js` gives
horizontal centre distance in metres without building a sorted hit list.

`deliverySlots(map, players)` in `rules/combat/support-deliveries.js`
returns the same ordered `{ call, site }` reservations for simulation and
view, using each game's merged call rows. A fixed site holds individual
pickups with an availability mask. It takes no pod slot from a call.
A delivery impacts in a pod. Bags become available in order at `packReadyAt(i)`.
Map stock is loose and can be picked up at each bag from the start.
For a flying reinforcement with
`reinforcement.formation`, a flare carries a list of flight positions,
headings and unload times. One arrival slot covers the whole request.
Only start the approach once the reservation is free. Copy the flight
values before the event pool is reused. `interval` is in seconds,
`separation` and `clearance` in metres. A ground arrival retains its
existing timing.

Per-game calls: a game's rules may hold `callChanges: { <call>: changes }`; `rulesOf(map).calls` is `CALLS` with them merged key by key (`mergeRows`), and `SupportCalls.calls` reads its calls from there (else `CALLS`). The third-person game makes Sion's snipe the railcannon (`content/games/shoulder.js`); the others keep `CALLS.sionSnipe`. A snipe without `hit` deals its `splash` to everyone in it, the target too.

Virtual cameras (`engine/render/virtual-camera.js`, Cinemachine-like; extends `CinematicCamera`, so `aim`/`apply`/weight/hide options are the same): `new VirtualCameraBrain({ length, shots, impulses }, options)`. A shot `{ name, t, blend?, follow?, at, to?, look?, lookAt?, damping?, aimDamping?, fov, fovTo?, noise? }`: from `t` till the next shot, the camera rides `follow` (a target name) at offset `at` (dolly to `to`), aims at `look` + `lookAt`, zooms `fov` -> `fovTo`; `damping`/`aimDamping` (s) trail moving targets; `blend` (s) eases from the shot before (0 = cut); `noise` hand-held sway; `impulses: [{ t, amp, decay }]` jolts. Set `motionScale` (default 1) to scale both sway and jolts without altering the shot path or blend. Targets: `"anchor"` (the aim's anchor) or any name set with `point(name).copy(...)` each frame. A step back in time or over .5 s snaps to the targets (scrubbing). The reinforcement shots: `content/camera/reinforce-cinematic.js`; the editor's shot preview `?edit=cine` (`tools/editor/cine-preview.js`: the game's pod `view/combat/pod-body.js`, squad pods, dust, a rig rider walking the rule's numbers, a scanned desert set `tools/editor/cine-set.js` from `assets/cine-desert/`, not committed; `window.reedlineCine { restart, step(dt), pause }`).

When a cinematic shot can dip into terrain, pass the drawn height function
as `ground(x,z)` and a minimum eye height in metres as `groundClearance`.
It samples the blended lens once per active frame, after camera shake.
The apostle landing uses 0.6 m. No sample is taken on an inactive shot.

Cinematic camera (`engine/render/cinematic-camera.js`, `Renderer.cinematic`, default `null` = the game's own camera): `new CinematicCamera(keys)` with `keys: [{ t, at: [x,y,z], look: [x,y,z], fov }]` (metres from an anchor, eased between keys, fov = vertical degrees); each frame `aim(anchor, heading, time, weight)` and `Renderer.updateCamera` lays it over the game camera last (`apply`; weight 0..1 fades it, 0 releases the camera's fov/near/far through `render.resize()`). Perspective cameras only. The reinforcement pod's shots are data in `content/camera/reinforce-cinematic.js` (`REINFORCE_CAMERA`: the Helldivers 2 reveal's fall, impact, dust, rise and pose, now on `VirtualCameraBrain` shots below; no squad wide shot), driven by `view/combat/reinforce-camera.js` from `SupportDeliveriesView.update`. `SupportDeliveriesView` uses `APOSTLE_DESCENT` for third-person missions with a dive, and `REINFORCE_DESCENT` for third-person pod rides. Both follow the local rider. Only the `?reinforce-cam` preview uses the staged `REINFORCE_CAMERA` shots with lighting and extra pods. Key channel `shake` (a small time-sine wobble added to stand and look, keyed only around the impact as in the trailer). Options `{ hideLayers, hideMaterials }`: camera layers it turns off while it shows (world name labels are on `NAME_LABEL_LAYER` = 7 in `engine/ui/actors/name-label.js`; 5 is `FX_LAYER`, 6 `GROUND_PROJECTION_LAYER`) and `hideMaterials: () => materials` it sets `visible=false` (the map's ground marks: give their material `userData.worldMark = true` and `userData.lookKey` so static batching keeps them in a batch of their own; `markedMaterials(scene)` finds the batch copies).

Cinematic atmosphere (`engine/render/cinematic-atmosphere.js`, `Renderer.atmosphere`, default `null`): the look of a shot over the raid's own, the way `CinematicCamera` is its camera. `new CinematicAtmosphere(spec)` with `spec: { ground: { size, shadow }, sun: [x,y,z], keys: [{ t, fogC, fogNear, fogFar, sunC, sunK, ambK, exposure, skyTop, skyMid, skyLow, glare, haze, rigTint, rimC, rimK, rigFogK, rigFogFar, groundC, wall, eyeGlow }] }` (a channel a key omits keeps the key before's; one the first key omits stays undefined and its reader's fallback is used; smoothstep between keys; sRGB colours). `aim(time, weight, anchor)`, and `Renderer.updateCamera` calls `apply(render)` after the camera: it writes the fog, sun, light shares, exposure, a sky dome (`engine/render/sky-dome.js`: gradient, sun glare, haze; plus an open haze wall that stands in for fog on far flat unlit objects), a ground sheet (fogged colour; flat greybox grounds draw unlit and unfogged) with a shadow catcher over it, and `RIG_LOOK` (`engine/render/actors/rig-look.js`: shared uniforms the rig actor shaders read: tint, backlight rim, dust haze, and `sceneK` = `RIG_SCENE.take` x (1 - weight): the scene's light and fog give way to the shot's). Its parts (`parts`) are added to the scene once, at construction, so the raid's shader compile sees them. While it is engaged the sun is held (`Renderer.sunLocked` makes `setSunHour` skip) and `ShadowCache.suspended` makes three's full shadow pass run (the static shadow cache would drop the dynamic shadows). Weight 0 restores every value it touched. `spec.ground.sheet: false` leaves the ground sheet out (a scene whose ground is lit and fogged). `rigFogFar`: the distance at which the dust has a rig actor wholly (default the fog's far); `eyeGlow`: `RIG_LOOK.glowK`, how much a rig actor's glowing parts shine. Content: `REINFORCE_CAMERA.atmosphere`, `.staging` (squad pods: real `PodBody` fridges, shown while the shot runs) driven by `view/combat/reinforce-staging.js`; film-only particle emitters (`GrenadeBurst.film`: dust wall, thrown rock; no flash, no fire trail) are in `view/fx/grenade-burst.js`; `clear()` drops everything in flight.

Rig actors (`engine/render/actors/rig-actor.js`, `rig-shaders.js`): `loadRigActor({ rig, bin?, textures, light, relax?, glow? }, renderer)` (`relax`: arm rest over the rig file's; `glow: { match, tint }`: parts that shine through a shot's dust, `rig-glow.js`, faded by `RIG_LOOK.glowK`) loads a rig file (bones, spring chains, parts, textures `<part>_t.png`; packed: see `loadRigFile` above) into a `RigActor` (`group`, `update(dt, speed, camera)` = fixed 1/60 s steps of walk/stand pose, chain sim and re-skin; parts that follow one bone move by matrix). Its toon light (`light`) is a direction in the actor's own frame: turned with its group each drawn frame (`faceGhosts`), not with a bone. Its tones (as drawn) can take the scene's light as the shared toon shader lights a colour (the brighter of the direct lights and of ambient, hemisphere and probe, over pi; then tone-mapped and written as every lit material) and the scene's fog as three fogs its own materials (`rig-look.js` `lookLit`, `lookHaze`; the materials have `lights: true`, `fog: true`). How much is one switch, `RIG_SCENE_LIGHT` in `rig-look.js`: `"colour"` (light colour and strength, fog), `"strength"` (strength and fog, colour neutral: white stays white), `"none"` (its colours as drawn, no fog); it sets `RIG_SCENE` `{ take, hue }`, the defaults of `RIG_LOOK.sceneK` and `sceneHue`, and a cinematic atmosphere sets `sceneK` to `take` x (1 - its weight) while its own tint, rim and dust dress the actor. Whole rig characters are data in `content/actors/rig-players.js` (`RIG_PLAYERS`: `uros`, her shipped files `view/actors/uros-files.js`), used by the reinforcement shot preview `?edit=cine`; `actor.up` is the world's up in the rig's space (default +y; `view/actors/rig-dress.js` sets it from the group's world turn each frame, so a body laid down outside its pose — a dive's lean — still has its chains fall to the ground and stop on it): gravity, the floor (`floor`: a height along `up`), rides, `hangFrame(q, hang, up)` and the skinning's floor (`bendLow` along `bendUp`) all read it; laid down (`1 - up.y` by `LAID_DOWN`) a chain without `hang` (robe flaps) lets go of its standing shape (spring weaker by `LAID_LOOSE`, `own` off) and falls flat, and a chain with `hang` (hair) is held close (gather; a `settle` chain lets go over its seconds as she gets up) and lies on her back; a body moved past its pose (`rig-dress.js` `settle()`, a dive lowered onto the ground after it is posed) sets the floor anew, `actor.ground()` lifts what is under it onto it, and the next frame's simulation keeps that floor (not the one of the pose before the move, which let a lying body's robe sink under the ground); in the raids the player is Uros dressed on the common body (`view/actors/appearances.js`). See-through face layers (alpha parts, eyes-through-hair ghosts at 20%) draw before the scene's particles (renderOrder below 2), so dust in front covers them. Sleeves hang from the rig file's `drapes` (`rig-drape.js` `Drape`): turned about the vertical by the way the limb points; as a limb hangs (no heading of its own) that heading leans to the rig's front (+z), so the cloth lies flat beside the body (at the made pose, `bind()`, to the side, as the cloth was shaped).
