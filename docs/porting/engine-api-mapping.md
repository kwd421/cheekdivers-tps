# E8m 엔진 API·계약 대응표

기준 입력은 [ENGINE_API](../ENGINE_API.md)와 [engine-contracts](../engine-contracts.md)다.
공유 몸체와 공간 API의 Unreal 대응까지 포함한 표는 [행위자와 공간 API 대응](../ENGINE_API.md#행위자와-공간-api-대응)에 있다.
API 이름의 대응은 후보이며 동작 동등성·바로 교체 가능성을 뜻하지 않는다. 이번 작업은 실제 이식이나 대상 엔진 실행을 하지 않았다.
보존할 규칙(R), 플랫폼/장면 어댑터 재작성(A), 렌더 재구현(V)을 함수·호출 경계로 나눈다.
경로는 `dist/js/` 상대다. 줄·심볼 근거는 마지막 장부에 연결한다.

## 대상 버전과 확인한 공식 문서

2026-10-31에 Godot **4.5**와 Unity **6000.0(6.0)**의 아래 버전별 페이지를 열어 역할을 확인했다.
아래 링크 기호만 표에서 API 후보로 사용한다. 다른 행의 “역할 후보”는 구체 API를 확인했다는 뜻이 아니다.

| 표기 | Godot 4.5 공식 근거 | Unity 6.0 공식 근거 | 확인 범위 |
|---|---|---|---|
| M 이동 | [CharacterBody3D](https://docs.godotengine.org/en/4.5/classes/class_characterbody3d.html) | [CharacterController](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/CharacterController.html) | 스크립트 이동·충돌 지원 후보. REEDLINE의 바닥/분할 이동과 동일하지 않음 |
| Q 광선 | [PhysicsDirectSpaceState3D](https://docs.godotengine.org/en/4.5/classes/class_physicsdirectspacestate3d.html) | [Physics.Raycast](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/Physics.Raycast.html) | 공간 광선 조회 후보. 끝점·trigger/layer·겹친 원점·skip 규칙 확인은 후속 |
| P 포즈 | [AnimationTree](https://docs.godotengine.org/en/4.5/classes/class_animationtree.html) | [Animator](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/Animator.html) | 애니메이션 조립·전이 후보; 논리 hit anchor를 외형 bone으로 바꾸라는 뜻 아님 |
| N 경로 | [NavigationAgent3D](https://docs.godotengine.org/en/4.5/classes/class_navigationagent3d.html) | [NavMeshAgent](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/AI.NavMeshAgent.html) | 경로 에이전트 후보. Godot 문서는 experimental이며 이동은 부모가 실행. 제품 A*·frame budget과 다름 |
| D 정의 | [Resource](https://docs.godotengine.org/en/4.5/classes/class_resource.html) | [ScriptableObject](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/ScriptableObject.html) | 데이터 컨테이너 후보. 런타임 상태·UUID·세션 저장 형식은 별도 |
| C 좌표 | [3D 소개의 좌표계](https://docs.godotengine.org/en/4.5/tutorials/3d/introduction_to_3d.html) | [회전과 방향](https://docs.unity3d.com/6000.0/Documentation/Manual/QuaternionAndEulerRotationsInUnity.html) | Godot는 오른손 Y-up·카메라 전방 -Z, Unity는 왼손 Y-up·+Z 전방, Euler는 degree/회전 순서 주의 |

REEDLINE은 Y-up 미터·라디안·Three 열 우선 행렬, actor forward=(sin(yaw),0,cos(yaw))다.
Godot 모델 전방 설정과 source actor +Z를 명시하고, Unity에는 축 반사/삼각형 winding/normal·쿼터니언 변환 어댑터가 필요하다.
숫자 행렬 16개를 그대로 대상 생성자에 넣지 않는다. target asset import 설정·프로젝트 scale·정밀도·Euler 순서를 고정하고 비대칭 회전/부모 scale 표본으로 검증해야 한다.

## 대응표

아래 묶음 ID는 뒤의 계약·진입점 커버리지 장부에서 재사용한다. 같은 행 안의 함수들은 역할을 공유해 묶었다.

| ID / REEDLINE 모듈·심볼·계약 근거 | 역할·입출력·부작용 | Godot 후보 | Unity 후보 | 보존 규칙 / 바꿀 어댑터 / 차이·미확인 |
|---|---|---|---|---|
| T · Lifecycle.add/remove/tick/dispose, simClock.dt; 계약 공통 | 초 dt, add 즉시 awake, 다음 frame start, fixed→update→late→destroy; order·serial 안정 순서 | 역할 후보: 자체 스케줄러+프레임/물리 콜백 | 역할 후보: 자체 스케줄러+Update/FixedUpdate 조립 | R: 1/60·최대5 fixed, 초과 backlog 축소, alpha, 프레임 중 add 지연. real dt 상한 .04, manual 큐0이면 dt0. native 콜백 순서에 맡기면 다름 |
| T · TraversalMode.update/prepareFirstDraw, main.simulate | 미션→인벤토리→카메라/조준→이동→시야→AI→전투→lifecycle→가시성→입력 정리 | 역할 후보: 명시 조립 노드 | 역할 후보: 명시 조립 컴포넌트 | A: 준비/정지/사망/벙커 분기 보존. 첫 draw를 dt0 simulation으로 대체 금지; 부작용은 dt0에도 가능 |
| I · GameInput.keys/pressed/consume/isDown/buttons/clicks/pointer; settings.bindingOf/actionKey/updateSettings/onSettingsChange | 입력 유지·프레임 소비·재매핑·저장/UI 알림 | 역할 후보: 액션 입력 어댑터 | 역할 후보: 액션 입력 어댑터 | R: 기본 논리 KeyF 등으로 정규화, Space/KeyC/Escape 소비 시점. A: DOM/pointer lock/URL/localStorage 제거, 키 안내는 binding 적용 |
| W · map factories, primitives/materials, prefabs/buildPrefab/addPrefab, prefab-layouts; E8l | R: Layout→parts 순서·world colliders/stations 동일 참조. A/V: box/cylinder/beam/sign/building/props/terrain·material/textured/canvasTexture/labelTexture 생성 | D+장면 빌더 역할 | D+prefab 빌더 역할 | 기본값·키 순서·seed RNG·label text, box args 마지막0 보존. Three Group/material 캐시 및 canvas는 재작성. 맵 JSON이 scene graph 완성본은 아님 |
| W · WorldQuery.floorAt/floorHeightAt/canStand/findStandable/resolveMove/nearby 및 문 API | 바닥·수평 충돌·동적 문·tag side effect | M/Q 후보+사용자 규칙 | M/Q 후보+사용자 규칙 | R: +.045, 경계1.2, 경사/발자국/step up/down, .11m 분할/밀어내기. disabled와 occludes 구분. 자세한 수치·문 local/world는 map-data 참조 |
| Q · SightQuery.trace/traceProjectile/traceSolid/clear/exposure/soundTransmission; Collision.raycast/circlecast/overlapCircle/contactAt/moveAndSlide/floorAt | 눈/탄/음향 필터, 최근접 t/record, 원 지형·roof triangles | Q+사용자 필터/샘플 | Q+사용자 필터/샘플 | R: ray 끝점 2mm/탄은 포함, tree 시야/탄/음향 차이·fence pass, traceSolid는 문 포함. circlecast 반지름 절반 샘플+8회 이분. native layers 하나로 모든 kind 의미 통합 금지 |
| W · CoverSystem.protects/rayHit/enemyShotBlock/damage, COVER_SHOOT_OVER | kind=cover 레코드와 장면 모델 연결, 반대편 보호·사격 차단·파괴 | 사용자 규칙+Q/V | 사용자 규칙+Q/V | R: 사수 4m 이내 넘겨 쏘기·먼 엄폐 무한 높이 차단, hp/disabled/staticRevision 변경. A/V: 모델 숨김과 물리 정적 재생성 제약 구분 |
| F · PhysicsWorld/loadPhysics/addBall/수치 접근/impact/remove/simulate/update/dispose; E4 | opaque frozen handle, 새 벡터/쿼터니언 값, setter wake, 시작 충돌 수·리스너 | 역할 후보: rigid-body 어댑터(구체 API 동등성 확인 필요) | 역할 후보: rigid-body 어댑터(구체 API 동등성 확인 필요) | R: 60Hz·5step, handle 소유·foreign/removed 오류·remove 멱등·콜백 중 상대 제거 순서. A: Rapier 객체 유출 금지. statics disabled 필터 부재/재생성 없음은 현재 제약. 대상 접촉 순서·CCD·heightfield 확인 필요 |
| G · TagRegistry.add/findByTag/findByName/hasTag; containers.nearestContainer/settleContainer/mountPersistent/unmountPersistent | 게임 객체 색인, 원 container/grid 참조·수평 거리/층 기준 | 역할 후보: 사용자 registry·상호작용 | 역할 후보: 사용자 registry·상호작용 | render mesh 아닌 객체 태그, 중복 ID/소유권·INTERACT_REACH·floorGap/검색 순서 유지. native 단일 tag와 다름 |
| M · Character.move/place, CharacterMotion.place/walk, readMoveCommand, MovementSpace, FlatSpace; E5/E8h | CharacterMotion이 발 위치와 수치 transform을 소유한다. Character가 이동 결과를 기록한 뒤 위치를 발행한다. | M+숫자 상태 어댑터 | M+숫자 상태 어댑터 | R: 좌표와 이동 확정 순서, 기존 위치 레코드의 참조, 실제 수평 이동 거리와 스냅샷 반영 시점을 보존한다. |
| M · player-stamina 전체 함수/PLAYER_MAX_STAMINA, Roll/DodgeRoll/ROLL_RULES; E8a | caller state 직접 쓰기, Roll이 elapsed/cooldown/direction 소유, 표현이 toss/placement | M/P+규칙 | M/P+규칙 | start 검사→toss 난수→commitStart→stamina/aim/path 쓰기; tireless는 지불만 생략, 비용 자격 유지. snapshot/restore 방향 복사·null 복원 의미. 카메라/입력·pose 어댑터 분리 |
| P · createCourier/appearance, setPose/setVisualActive/setWeapon/setOffhand/setStowed/setEquipment/refreshAttachments/hasClip/clipDuration/headBone/dispose; S1/E8e | 논리 torso/head와 외형, weapon mount/stow, Butter clip/motion/handBone/followMatrix | P+별도 hit anchor | P+별도 hit anchor | R: 숨김 setPose의 저장 matrixWorld는 낡을 수 있음. 소비 때 갱신, visual 복귀 때 최신 pose 전체 갱신. skin bones를 판정 원천으로 대체 금지 |
| P · createActorHitPoseSource.origin/count/isHead/readVolume/readFlightVolume; HitVolumeData | Character 소유 source→호출자 scratch에 값 복사(행렬16/center/radii/head) | 역할 후보: 앵커 수치 캡처 | 역할 후보: 앵커 수치 캡처 | R: 볼륨 순서/크기, 수치 앵커, 웅크린 자세별 형상, 조준·탄환용 볼륨 선택을 보존한다. |
| P · createWeaponStow/STOW_PLACES, character-weapon-mount.hold, createWeaponModel/updateWeaponAttachments, createNameLabel, wearables | 외형 장착/슬링/팔/label canvas·gear | P+장면 외형 빌더 역할 | P+장면 외형 빌더 역할 | A/V: 총구/support 좌표·회전·최신 bone 행렬, label redraw-on-change 및 dispose, shared 자원 소유. 새 weapon 규칙만으로 모델/오디오/UI 등록 안 됨 |
| A · ARCHETYPES/encounterRoutes, Enemy.transition/takeDamage/updateInert, AISystem, runBehavior; E8d | 데이터→추가 경로/tier→FSM/seq/sel/leaf, 결정 주기·소리·인지 | N은 이동 후보, 행동 평가는 자체 규칙 역할 | N은 이동 후보, 행동 평가는 자체 규칙 역할 | R: seq/sel 단락·leaf args, decisionInterval 입력 읽기·지연 시계/nextThink 쓰기 순서, scheduled wake·populationRevision. 경로 budget·avoidance는 native agent와 미동등 |
| D · resolvePlayerHit/resolveEnemyHit, hit contracts, Vitals.hurt/treat, DamagePipeline.apply/deal/resolve; E3a/b/c | pure 값 결과와 체력/장비 쓰기·사망·AI 통지/보상 분리 | D 정의+사용자 규칙 | D 정의+사용자 규칙 | R: player raw/후피해/실감소 차이·minHealth·enemy immortal/NaN·armorless, 출혈 RNG 호출 조건·순서, 단일 피해 입구. 어댑터가 세션/gear를 읽고 씀 |
| D · DamagePresentation/CombatFeedback, enemyDies/finishEnemyDeath; E3c/E6c | playerHurt/enemyHit(targetId)/enemyDowned/friendlyFlash/coverHit/confirm; e.point/from 값 복사 | V+동기 연출 역할 | V+동기 연출 역할 | R: ID 조회 실패 무동작, AI notify→enemyHit→receiveHit, 죽음 credit 중복 방지, null presentation 규칙만 실행. coverHit의 불투명 cover 참조는 과도기. 난수/카메라 feedback이 조준 결과에 영향 |
| S · weapon-rules/WeaponCycle/WeaponRuntime, weapon-equipment·CombatSystem; E6a/E8c | create/effective rules, 탄약·내구도·handling/reload/cooldown, fire callback muzzle | D+P 조립 역할 | D+P 조립 역할 | R: instance 참조 쓰기·free/random/onSound/onCancelReload 조회 순서. fire는 최신 world 총구를 재사용 Vector3로 전달, 동기 소비자가 복사. dry/cancel 조건·snapshot clocks 유지 |
| S · ShotSpace/createShotSpace, AimRig.captureShotAim/sampleTarget/twist/refreshHeadTargets, enemy laneClear/clearLane; E6b | 발사당 aim 값 한 번, 명시 muzzle→prepareShot→resolvePellet→finishShot→flight.advance/contact | Q+수치 탄도 | Q+수치 탄도 | R: live sight/world/cover로 위임, staticRevision 갱신·dynamic 문 매 tick, traceProjectile skip, head credit·pellet RNG·친군 필터·동일거리 tie. muzzle/aim를 native raycast 한 번으로 대체 금지 |
| S · body-shapes.intersectPose/intersectActor/prepareFlightVolumes/intersectFlightActor, ProjectileFlight | 몸체의 논리 포즈에 대한 광선·이동 구체 조회, 역행렬 캐시, 이동 중 상대 위치 | 역할 후보: 사용자 수치 교차 | 역할 후보: 사용자 수치 교차 | R: BULLET_RADIUS/패딩, anchor 순서·tick cache·빠른 거부, Vec3/Mat4 연산 순서·반사 scale을 보존한다. |
| B · melee 전체/MELEE_RULES, enemy-melee 전체/ENEMY_MELEE_RULES; E8b/g | cooldown/land의 caller 쓰기, 원 enemy 반환+새 normal, 지연 active/blocked 콜백 | 사용자 규칙+P/V | 사용자 규칙+P/V | R: 짧은 회로 읽기·land once·시계/타격/Deal·Swing 순서, RNG 없는 값 규칙과 모델 애니메이션 분리 |
| B · grenade-rules 전체/GRENADE/BLAST_RINGS/BALL, burn 전체/FIRE, Grenades/FireFields; E8i | 숫자 throw/ballistics/굴림·폭발/누적, 물리·바닥·피해·이펙트는 조립 | F 후보+규칙/V | F 후보+규칙/V | R: plan floor 1회·settle 조회 횟수, burnStep 1호출 최대1tick·읽기쓰기 순서, blast 적 배열→플레이어→오디오/연출. lifecycle fixed 순서·입력 lock·소비 유지 |
| B · SHIELD/recharge/shieldBlocks/HoltzmanShield, CardboardBox.toggle/wear/remove | 느린/빠른 탄·회피·armorless 차단과 charge·숨기 | 사용자 규칙+V | 사용자 규칙+V | R: shot/throw의 open, recharge/gap/붕괴·장비 소유, 상자 정지/움직임/기인지 AI 조건. 셸 재질은 규칙이 아님 |
| E · inventory.items/item-def/grid/ammunition/weapon-mods, corpse-loot | 정의·가격/중량/slot/load·1×1격자·소모/배치, corpse 장비 참조 | D+사용자 규칙 | D+사용자 규칙 | R: UUID/parts·원 gear 참조/삽입·RNG 순서/정의 freeze 차이. ITEMS import 경로에 pack 선택도 포함되므로 무조건 순수 디렉터리 아님 |
| E · GameSession/session 하위 전체·SyncStorage·browserStorage/memoryStorage; 공통/E2 | transfer/equip/merge/split/consume/shop/care/craft/raid/quests/weapon service/snapshot/restore/save/changed | 동기 저장 어댑터 역할 | 동기 저장 어댑터 역할 | R: slot2/3 외1, 키·메시지 성공=""/save boolean, ephemeral I/O 없음, 손상 원문 보존·쓰기도 실패 처리. snapshot은 live 참조 포함, save JSON 때 복사. UUID/시각·난수 주입 경계·idempotent 복원 확인 |
| E · inventory-intents 전체, UI/icons; E8j | query-only intent→UI가 세션 쓰기/DOM 처리 | 역할 후보: UI 노드 어댑터 | 역할 후보: UI 화면 어댑터 | R: locate/count/repairQuote 횟수와 clear/drag/action/notify 순서; attach/load 전 closest slot DOM 조회 예외. A: drag/page/grid 측정·HTML/menu/icons 재작성 |
| C · pack-selection/selectPack/takePackSelection, platform/pack-choice, pack.packed/added, CAMPAIGN/missionFor/progression | 최초 선택 잠금·병합/충돌 예외·해금/보상·의뢰 | D+부팅/선택 어댑터 역할 | D+부팅/선택 어댑터 역할 | R: 첫 import 전에 선택, default/추가/override·불변성·key 순서. URL/localStorage는 platform에 있음(contracts의 초기 E2 pack 설명은 이력; 현재 E7b/E8c 경계 우선) |
| C · mission-rules 전체/상수, MissionRuntime; E8k | 거리/층/requirement·count 지연 조회·귀환/준비/송신·HUD | 사용자 규칙+UI/V 역할 | 사용자 규칙+UI/V 역할 | R: floorAt 지연·count 횟수·channel 취소/완료→save/extract/queueMicrotask onExit·자동 귀환 leftRing. missionFor 목표·missionExits 덮어쓰기·다리 상태 보존 |
| U · ui.spacingReport/fitText, ui-kit/fonts, hud-ink, core/dom.setText/setPrompt | CSS/layout·Canvas 텍스트·변경시에만 쓰기 | 역할 후보: UI/폰트/그리기 | 역할 후보: UI/폰트/그리기 | A/V: Pretendard/Jua 용도·크기·간격·문구·입력 focus. DOM/canvas 측정은 네이티브에서 다시 검증 |
| O · WorldAudio.voice/noiseLayer/toneLayer/events, sample-bank.preload/play/has, SoundField/PlayerHearing | gain/filter/pan/reverb 수명·샘플 난수 선택; AI 청각은 별도 | 역할 후보: 오디오 bus/샘플 재생 | 역할 후보: 오디오 mixer/샘플 재생 | R: 거리/벽 전달·setSpace/indoorAt·카메라 상대 pan, effects/feedback/ambient/master 채널. WebAudio init/resume/dispose·녹음 asset 어댑터 재작성, 난수 순서 보존 |
| V · RenderSystem/settings, BloomPipeline/FX_LAYER/SCENE_DEPTH/fxMaterials, ParticleEffect/IrisWipe/outline/visibility | 카메라 투영·패스·깊이·시야·옵션·자원 수명 | 역할 후보: 렌더 패스/재질/입자 | 역할 후보: 렌더 패스/재질/입자 | V: effects-catalog 전체 수용 조건. 카메라 feedback→조준, 방 공개→actor 표시 연결 보존. 엔진 기본 bloom/particle과 동일성 보장 없음 |
| L · scalar/Vec3/Segment3/Mat4/mixin, rigid/static/skinned cache; R3 | 순수 수학/descriptor 묶음, 캐시·행렬 동결은 장면 부작용 | 사용자 수학+V | 사용자 수학+V | R: 연산순서·정밀도·RNG·getter descriptor, Object.assign으로 mixin 대체 금지. V: shared 소유권·cache key·보호 가지·명시 updateMatrix/needsUpdate |
| X · dev-api/ready/clock/step/observe/events/agent, tools 검증·acceptance proof path | 개발 관측·수동 시계·시드·명시 조작, 제품 dev 경계 | 역할 후보: 개발 테스트 포트 | 역할 후보: 개발 테스트 포트 | A: HTTP/CDP·DOM 도구 재작성, production에서 dev API 제거 유지. ready와 exporter readiness는 다름. 테스트 parity는 전체 게임/성능 동등성 증명이 아님 |

## 계약·진입점 커버리지 장부

| ENGINE_API 묶음 | 위 대응 행 |
|---|---|
| Conventions: freeze tables / mixin / GPU shared / lifecycle | L, T, E |
| Frame and lifecycle: Lifecycle, simClock, TraversalMode, GameInput, RenderSystem, settings | T, I, V |
| World building: geometry primitives/materials, prefabs/parts, map sections/object/static compiler | W, L, V |
| Queries: WorldQuery, SightQuery, Collision, PhysicsWorld, TagRegistry, AreaSystem, overlapShape/shapeOverlaps | W, Q, F, G, [행위자와 공간 API 대응](../ENGINE_API.md#행위자와-공간-api-대응) |
| Player movement: stamina/Roll/CharacterMotion/Character/controller/move-command/MovementSpace/FlatSpace | M |
| Interaction: Stations/containers | G, E |
| Actor view, skin and animation: courier/HitPose/ActorAnimator/Butter motion/action clips | P, S, [행위자와 공간 API 대응](../ENGINE_API.md#행위자와-공간-api-대응) |
| Other actor parts: dodge/stow/mount/weapon/label/wearables | M, P |
| Enemies: archetypes/Enemy/behavior | A, D |
| Combat: melee/grenade/burn/enemy-melee/interval/space/death/presentation/aim/damage/shield/shot/cover/hit/rules/cycle/runtime/equipment/system/vitals/feedback | B, A, S, D, W, P, V |
| Inventory and session: intents/corpse/pack/items/grid/session/storage/icons | E, C, U |
| Campaign | C |
| HUD/UI, Audio, Utilities | U, O, L |
| Testing/tools/dev API, 실증 경로·content add | X, C, S, E |

| engine-contracts의 모든 계약 제목 | 위 대응 행과 보존점 |
|---|---|
| 판정 포즈(S1), 숨김 적 논리 행렬(E8e) | P: 논리 앵커/복사/out·갱신 시점 |
| 공통 규약, 동기 저장소 | T/I/E/C/L: 초·순서·UUID·참조·저장 실패 |
| 피해(E3a), 적 피해(E3b), 피해 연출(E3c) | D/B/O/V: 반환량·가드·RNG·effect/통지 순서 |
| 물리(E4), 공간 조회(E5) | F/W/Q/M: opaque handle·필터·경계·새 반환값 |
| 적 위치 소유(E8h), 이동 명령과 위치 소유(E5) | M: W1–W9와 동일 객체 동기 mirror |
| 스태미나·구르기(E8a) | M: caller state·start/commit/toss·복원 |
| 무기 주기(E6a), 총구 입력(E6a) | S/P: item 참조·기계 시계·동기 총구 복사 |
| 사격 공간(E6b), 사격 조준(E6b) | S/Q: live 어댑터·aim 1회·head/RNG |
| 플레이어 맨손(E8b), 적 근접(E8g), 적 판단 주기(E8d) | B/A: 지연 조회·순서·판정만 순수 분리 |
| 행렬 소유(R3) | L/P/V: 보호 가지·명시 갱신·판정 소비 |
| 투척물(E8i) | B/F: 조회 횟수·순서·1회 최대1 tick |
| 인벤토리 의도(E8j), 미션·귀환(E8k), prefab 배치(E8l) | E/C/W: query/쓰기 순서·참조·파트 순서 |

PlayerController가 입력과 스태미나를 처리하고 Character가 CharacterMotion을 사용한다.
WeaponCycle은 규칙·아이템을 읽고 HeldWeapon은 수치 총구와 발사 이벤트를 전달한다. grenade-rules/burn은 import 없는 값 규칙이지만 Grenades는 Vector3·Rapier·렌더/오디오/입력을 조립한다.
prefab-layouts/mission-rules/inventory-intents는 ITEMS 등 규칙 테이블에 의존하며 prefabs/MissionRuntime/inventory UI는 각각 Three/DOM을 사용한다.
pack-choice는 URL·storage를 담당하고 pack-selection의 선택 잠금은 규칙이다. session은 주입 SyncStorage가 필요하며 UI와 분리됐지만 시간/UUID·Math.random은 남는다.
따라서 simulation/lib/contracts 또는 inventory/content/campaign 디렉터리 전체를 그대로 옮긴다는 결론은 내리지 않는다.

검증 전략은 기존 contract cases·acceptance proof path의 값/ID 장부/단일 시간순 로그를 대상 어댑터에 연결하는 것이다.
숫자형(double/float), 안정 순서, JSON undefined/-0/NaN, RNG 알고리즘과 공유 스트림, UUID 생성 시점·복사/참조·저장 schema를 먼저 고정한다.
대상 엔진 물리 backend·navigation bake·층/trigger·허용 오차·렌더 색 공간은 구현이 없으므로 확인 필요다. 이유는 API 역할 확인만으로 실제 호출 결과/시각 동등성을 알 수 없기 때문이다.

## 계약 묶음별 코드 참조 장부

| 대응표 묶음 | 실제 import·호출 경계의 파일:줄과 심볼 |
|---|---|
| T | [dist/js/engine/lifecycle.js:48](../../dist/js/engine/lifecycle.js#L48) → `tick(dt)` |
| T | [dist/js/engine/core/sim-clock.js:9](../../dist/js/engine/core/sim-clock.js#L9) → `dt(realSeconds)` |
| I | [dist/js/engine/input/input.js:10](../../dist/js/engine/input/input.js#L10) → `export class GameInput` |
| I | [dist/js/engine/core/settings.js:159](../../dist/js/engine/core/settings.js#L159) → `export const actionKey` |
| W | [dist/js/view/world/prefabs.js:35](../../dist/js/view/world/prefabs.js#L35) → `export function buildPrefab` |
| W | [dist/js/content/world/prefab-layouts.js:8](../../dist/js/content/world/prefab-layouts.js#L8) → `export function weaponRackLayout` |
| Q | [dist/js/rules/game/sight.js:103](../../dist/js/rules/game/sight.js#L103) → `traceSolid(` |
| Q | [dist/js/engine/collision.js:41](../../dist/js/engine/collision.js#L41) → `circlecast(` |
| F | [dist/js/engine/physics.js:129](../../dist/js/engine/physics.js#L129) → `simulate(` |
| G | [dist/js/rules/inventory/containers.js:24](../../dist/js/rules/inventory/containers.js#L24) → `export function nearestContainer` |
| G | [dist/js/engine/core/tags.js:5](../../dist/js/engine/core/tags.js#L5) → `export class TagRegistry` |
| M | [dist/js/rules/simulation/character-motion.js:2](../../dist/js/rules/simulation/character-motion.js#L2) → `export class CharacterMotion` |
| M | [dist/js/rules/actors/character.js:9](../../dist/js/rules/actors/character.js#L9) → `export class Character` |
| M | [dist/js/rules/game/move-command.js:2](../../dist/js/rules/game/move-command.js#L2) → `export function readMoveCommand` |
| M | [dist/js/rules/simulation/roll.js:29](../../dist/js/rules/simulation/roll.js#L29) → `export class Roll` |
| P | [dist/js/view/actors/courier.js:10](../../dist/js/view/actors/courier.js#L10) → `export function createCourier` |
| P | [dist/js/rules/simulation/hit-pose-source.js:18](../../dist/js/rules/simulation/hit-pose-source.js#L18) → `export function createActorHitPoseSource` |
| A | [dist/js/engine/behavior.js:9](../../dist/js/engine/behavior.js#L9) → `export function runBehavior` |
| A | [dist/js/rules/simulation/decision-interval.js:3](../../dist/js/rules/simulation/decision-interval.js#L3) → `export function decisionInterval` |
| D | [dist/js/rules/combat/damage.js:12](../../dist/js/rules/combat/damage.js#L12) → `export class DamagePipeline` |
| D | [dist/js/rules/simulation/player-damage.js:9](../../dist/js/rules/simulation/player-damage.js#L9) → `export function resolvePlayerHit` |
| D | [dist/js/rules/simulation/enemy-damage.js:9](../../dist/js/rules/simulation/enemy-damage.js#L9) → `export function resolveEnemyHit` |
| D | [dist/js/view/combat/damage-presentation.js:5](../../dist/js/view/combat/damage-presentation.js#L5) → `export class DamagePresentation` |
| S | [dist/js/rules/simulation/weapon-cycle.js:79](../../dist/js/rules/simulation/weapon-cycle.js#L79) → `fire()` |
| S | [dist/js/rules/combat/held-weapon.js:28](../../dist/js/rules/combat/held-weapon.js#L28) → `fire()` |
| S | [dist/js/rules/combat/shot-space.js:2](../../dist/js/rules/combat/shot-space.js#L2) → `export function createShotSpace` |
| S | [dist/js/rules/combat/aim-rig.js:264](../../dist/js/rules/combat/aim-rig.js#L264) → `captureShotAim()` |
| S | [dist/js/rules/combat/shot-resolution.js:35](../../dist/js/rules/combat/shot-resolution.js#L35) → `export class ShotResolution` |
| S | [dist/js/engine/body-shapes.js:58](../../dist/js/engine/body-shapes.js#L58) → `export function intersectPose` |
| B | [dist/js/rules/simulation/melee.js:21](../../dist/js/rules/simulation/melee.js#L21) → `export function selectMeleeTarget` |
| B | [dist/js/rules/simulation/enemy-melee.js:21](../../dist/js/rules/simulation/enemy-melee.js#L21) → `export function canMeleeAttack` |
| B | [dist/js/rules/simulation/grenade-rules.js:44](../../dist/js/rules/simulation/grenade-rules.js#L44) → `export function throwVelocity` |
| B | [dist/js/content/simulation/burn.js:28](../../dist/js/content/simulation/burn.js#L28) → `export function burnStep` |
| E | [dist/js/rules/inventory/inventory-intents.js:13](../../dist/js/rules/inventory/inventory-intents.js#L13) → `export function itemDropIntent` |
| E | [dist/js/rules/inventory/session.js:30](../../dist/js/rules/inventory/session.js#L30) → `constructor(` |
| E | [dist/js/engine/platform/memory-storage.js:5](../../dist/js/engine/platform/memory-storage.js#L5) → `export function createMemoryStorage` |
| E | [dist/js/rules/simulation/corpse-loot.js:7](../../dist/js/rules/simulation/corpse-loot.js#L7) → `export function createCorpseLoot` |
| C | [dist/js/rules/campaign/mission-rules.js:39](../../dist/js/rules/campaign/mission-rules.js#L39) → `export function exitRequirement` |
| C | [dist/js/rules/platform/pack-choice.js:11](../../dist/js/rules/platform/pack-choice.js#L11) → `selectPack(id)` |
| C | [dist/js/content/pack-selection.js:7](../../dist/js/content/pack-selection.js#L7) → `export function selectPack` |
| C | [dist/js/content/pack.js:30](../../dist/js/content/pack.js#L30) → `export function added` |
| U | [dist/js/engine/ui/core/dom.js:2](../../dist/js/engine/ui/core/dom.js#L2) → `export function setText` |
| O | [dist/js/view/audio/world-audio.js:218](../../dist/js/view/audio/world-audio.js#L218) → `voice(` |
| V | [dist/js/engine/core/renderer.js:364](../../dist/js/engine/core/renderer.js#L364) → `renderPreparedScene(` |
| L | [dist/js/engine/lib/mixin.js:4](../../dist/js/engine/lib/mixin.js#L4) → `export function mixin` |
| X | [dist/js/tools/dev/dev-api.js:43](../../dist/js/tools/dev/dev-api.js#L43) → `export function installDevApi` |
