# 엔진 사용법과 실행 예제 (E8n)

기준 HEAD는 `7e7abea5d09db1745a0ed2b141c364aacf82738d`다. 착수 시 작업 트리는
깨끗했다. 이 예제는 현재 API의 독립 조립이며 E8 전체 완료나 제품 확장 시스템 완성이 아니다.
제품 소스·맵·팩·산출물은 변경하지 않는다. 모든 명령은 저장소 루트에서 실행한다.

| 주제 | 실행 파일 | 검증 함수 | 실제 근거/소비자 |
|---|---|---|---|
| 무기 추가 | [content.mjs](../tools/examples/engine/content.mjs) | [validateContent](../tools/examples/engine/validate.mjs) | `content/pack.js: added/inheritedWeapons`, `content/inventory/items.js: createItem`, `rules/simulation/weapon-cycle.js: WeaponCycle` |
| 적 유형 추가 | 같은 content.mjs | 같은 validateContent, `runProofPath` 내부 단언 | `content/ai/archetypes.js: ARCHETYPES`, `rules/combat/damage.js: DamagePipeline`, `rules/inventory/session/quests.js: noteKill`, `rules/simulation/corpse-loot.js: createCorpseLoot` |
| 방 구성 | [room.mjs](../tools/examples/engine/room.mjs), [room-layout.mjs](../tools/examples/engine/room-layout.mjs) | `validateRoom`, [buildRoom.inspect](../tools/examples/engine/visual-prefabs.mjs) | `content/world/prefab-layouts.js`의 Layout 함수, `view/world/prefabs.js: buildPrefab/addPrefab` |
| 사용자 정의 행동 | [behavior.mjs](../tools/examples/engine/behavior.mjs) | `validateBehavior`, engine-examples.test의 빈 노드/없는 leaf 검사 | `engine/behavior.js: runBehavior`, 제품 대조 `rules/ai/enemy/decision.js: decide/BEHAVIORS` |
| 시각 효과 연결 | [visual.mjs](../tools/examples/engine/visual.mjs), [effect-adapters.mjs](../tools/examples/engine/effect-adapters.mjs) | [validateAdapters](../tools/tests/engine-example-visual-contract.test.mjs), [headless runner](../tools/headless/engine-examples.mjs) | `engine/particles.js: ParticleEffect`, `engine/flash-effect.js: FlashEffect`, `engine/lifecycle.js: Lifecycle` |

근거 경로는 `dist/js/` 기준이다. 새 실행 함수와 `window.engineExample`은 tools 전용이며
제품 `reedline` API에 추가하지 않았다. Node 예제는 JSON을 출력하고 오류 시 종료 코드 1이다.
import만 하면 CLI가 실행되지 않는다. 브라우저 공유 모듈에는 Node 내장 모듈·process가 없다.

## 무기와 적: 실제 규칙 경로

```powershell
node --no-experimental-global-navigator tools/examples/engine/content.mjs
```

`runContent()`는 인자가 없고 `{diagnostics, proof}`를 반환한다. 콘텐츠 표를 import하기 전에
`selectPack("proof", {proof: secondPack})`를 호출하고 동적 `load(file)`로 실제 모듈을 가져온다.
[second-content](../tools/acceptance/second-content.mjs)의 데이터와
[runProofPath](../tools/acceptance/proof-path.mjs)를 그대로 사용한다.
별도 diagnostics는 실제 ITEMS·WEAPON_RULES·ARCHETYPES·BASE_AMMO와 effectiveWeaponRules 조회값이다.
proof 반환 기록 자체에 damage/cycle/handling 표 값이 있다고 가정하지 않는다.

교육 fixture 값은 proofPistol damage=20, cycle=0.2초, proofGuard health=50이다.
pistol의 탄 구경 ammo9·핸들링 기준 `reference-glock-s-glick-lv-2`를 상속한다.
발사마다 rounds가 하나 줄고, 먼저 벽 접촉 후 주 표적 `proof-target`에 양수 피해가 발생해 사망한다.
`sawmill-scavs.progress[0]=1`, 시체 총 회수, 가방의 서로 다른 proofPistol 두 개가 기대 결과다.
실제 PlayerMotion → WeaponCycle → ShotResolution/ProjectileFlight → DamagePipeline →
적 상태/인지 → noteKill → createCorpseLoot → transfer → save/복원 경로다.
수치는 예제용이며 밸런스 근거나 성능 측정값이 아니다.

세션은 proof 내부의 `createMemoryStorage()`를 소유한다. 외부 localStorage를 설치하지 않는다.
무기 인스턴스 ID는 crypto UUID(없으면 기존 fallback)를 사용한다. proof 내부에서는 저장 전후
**원래 ID** 장부 전체와 중복 소유를 비교한다. 출력 ledger의 ID/parent는 순서에 따른 숫자로
정규화하므로 서로 다른 프로세스의 UUID가 같을 필요는 없다. 전체 정규화 기록을 두 fresh
프로세스에서 비교한다. WeaponCycle/전리품 RNG는 기존 proof의 주입값을 사용하며 전역 RNG를
교체하지 않는다. SourceNotice 수신자와 모듈 상태의 전체 해제 API가 없어서 runContent는
프로세스당 한 번만 허용한다. 재호출은 오류다. 다음 실행은 새 Node 프로세스다.

proof의 적은 숫자 root·hitPose와 일부 실제 상태/인지 메서드를 붙인 Record다. 제품 Enemy의
순찰·이동·전체 판단·외형 장면이 아니다. 주 표적 처치는 실제 사격 경로지만, 보조 `punch-front`는
기존 위치 복제 회귀 검사에서 health=0 뒤 finishEnemyDeath를 호출한다. 이 보조 처치를 실제
공격으로 완료했다고 해석하지 않는다. 기존 fixture는 수정하지 않았다. content의
`{weapon,role,mapId,room,start,target}`는 첫 장애물·특정 의뢰·레이드 준비 조건에 의존한다.
임의의 방/의뢰를 받는 범용 게임 생성기가 아니다.

`add`는 함수가 아니라 팩 데이터 필드다. added의 자동 추가 소비자는 items/weapons/enemies
세 표뿐이다. 새 총은 같은 kind의 add.items/add.weapons가 모두 필요하다. base는 기존 기본
무기 키여야 하며 새 총끼리의 연쇄 상속은 없다. 규칙은 얕게 병합한다. BASE_AMMO와 핸들링은
별도 inheritedWeapons 소비자다. ITEMS와 개별 항목은 얕게 frozen이고, 중첩 배열 전체 동결
계약은 없다. WEAPON_RULES/ARCHETYPES는 frozen이 아니다.

selectPack은 평가 전 한 번만 가능하다. 재선택·표 평가 뒤 선택은
`Error: Content pack selection is locked`, base 주입은 Reserved 오류다.
기존 키 충돌·무기 한쪽 정의 누락·잘못된 base는 평가 시 예외다. import 순서에 따라 ammunition
상속 검사에서 먼저 실패할 수 있다. [content-add.test](../tools/tests/content-add.test.mjs)의
9개 격리 사례를 재사용하고 새 테스트에서 재선택·잠금·unknown ID의 base fallback을 별도로 검사한다.
같은 프로세스에서 팩 이름만 바꿔 ESM 캐시의 표를 다시 만들 수 없다.

packed는 기존 QUESTS·recipes·stations에도 쓰인다. secondPack의 기존 `sawmill-scavs.tasks`
배열은 통째 교체되며 새 의뢰 ID 등록이 아니다. add.quests/add.behaviors/add.effects는 자동
소비되지 않는다. platform/pack-choice는 URL/저장소의 ID만 고르고 새 모듈을 import하지 않는다.
main.js의 첫 side-effect import 뒤 표가 평가된다. 제품 `?pack=example`은 tools 팩을 로드하지 않는다.

제품 확장을 위해 별도로 조사할 소비자는 다음과 같다.

| 경로 | 실제 연결과 남은 작업 |
|---|---|
| 외형 | `view/actors/weapon-models.js: createWeaponModel`은 WEAPON_VISUALS/WEAPON_BUILDERS를 kind로 조회한다. 새 kind는 base 모델을 상속하지 않는다. 이름은 P-9, 빌더는 buildLongGun fallback이므로 둘도 다르다. 제품 소비자는 `rules/combat/weapon-equipment.js: buildWeaponVisual`, `rules/combat/enemy-fire.js: EnemyFire`, prefabs, `rules/game/shelter-zone.js: showBoxGuns/tossToBox`다. `tools/world/weapon-studio.js`와 `tools/world/roll-studio.js`는 개발 외형 뷰다. |
| 적 생성 | `archetypes.encounterRoutes` → `rules/ai/system.js: AISystem/tierRoute`(sawmill populationRevision=2는 별도 경로) → `rules/ai/enemy.js: Enemy`의 guard fallback/route.profile 병합 → 모델·장비·인지·판단. 표 추가만으로 출현하지 않는다. Record는 생성자의 기본값·스폰·티어 보정을 재현하지 않는다. |
| 적 장비/전리품 | EnemyFire는 profile.weapon/tactic/role로 총·근접을 선택한다. createCorpseLoot는 role/named를 읽는다. 임의 적의 필수 필드 자동 보충은 보장하지 않는다. |
| 부착물/저장 | `rules/combat/weapon-mods.js: compatiblePart`는 MOD_RULES.weapons 목록을 검사한다. base 호환은 상속되지 않는다. 모델 조립·inventory-html·`rules/inventory/session/weapon-service.js`·save 복원에서도 검사한다. `save.js: restore`는 ITEMS에 없는 kind를 거절한다. 같은 proof 팩에서의 왕복 검증이며 base/kane로 전환한 저장 보존 보장이 아니다. |
| UI/노출 | `ui/inventory/inventory-html.js`는 ARCHETYPES의 역할 이름을 의뢰에 표시한다. `ui/inventory/icons.js`의 표현, 상점·전리품·의뢰 노출은 각각 연결해야 한다. 규칙 표 추가만으로 제품 등록이 끝나지 않는다. |
| 음향 | `view/audio/world-audio.js: weapon/shot`과 `content/audio/gun-sounds.js: GUN_SOUNDS`는 kind별 합성/샘플 경로다. 적 총성은 `rules/combat/gunshot-sound.js: emitGunshot` → SoundField → `ui/game/player-hearing.js: onSound/hear` → audio.weapon으로 흐른다. proof는 이 음향 장면을 검증하지 않는다. |

## 방: 배치 레코드와 장면 소비

```powershell
node --no-experimental-global-navigator tools/examples/engine/room.mjs
```

`runRoom()`/`createRoom()`은 인자 없이 새 레코드 네 개를 반환한다. 음수·소수 x/z, 기존 kind
pistol/carbine/shotgun/marksman을 사용하고 명시 spacing=2.5/floor=0.625와 생략 기본값
spacing=1.95/floor=0.1을 비교한다. 좌표는 미터·Y-up, 부품 position은 로컬이며 rotation은
라디안이다. colliders/stations는 월드 x/z다. rack의 station은 x+offset, z+0.9이고 gunBox는
x+0.8, z다. `validateRoom`은 계산 코드와 독립된 기대 위치·부품 순서를 검사한다.

네 Layout 함수는 이름에 ITEMS를 사용한다. parts는 box/cylinder/weapon/label/cardboardBox
다섯 형식이다. floor는 rack/gunBox의 root.y나 부품 y를 움직이지 않고 collider.minY에만
들어간다. trialItem만 상자와 이름표 높이에도 반영한다. 네 함수 모두 방 바닥/벽 생성기는 아니다.
prefab collider의 height/minY를 FlatSpace의 minY/maxY 형식에 변환 없이 넣지 않는다.
FlatSpace는 해석된 평면 상자·범위·바닥만 제공하며 동적 문·지붕·방 공개·엄폐가 없다.
coverBlock/coverProtects는 null이고 제품 공간은 WorldQuery다.

브라우저는 같은 createRoom 결과를 buildPrefab/addPrefab으로 소비한다. root.position은
(layout.x,0,layout.z)이며 buildPrefab의 colliders/stations는 layout 배열과 ===다.
map 배열은 별도 소유지만 push된 각 레코드는 원래 레코드와 ===다. parts 순서·로컬 변환·
실제 이름표 fillText 문구를 페이지 안에서 검사한다. 부품 내부 descendant 수를 parts 수와
비교하지 않는다. 기록은 가변이고 호출자가 소유한다. 실제 벙커의 map-bunker/ShelterStations를
설치하지 않으므로 F 상호작용이나 실내 공개·문 기능의 증거는 아니다.

## 행동: 동기 Boolean 트리

```powershell
node --no-experimental-global-navigator tools/examples/engine/behavior.mjs
```

`behaviorInputs()`는 새 tree/leaves를 반환한다. `runBehaviorExample({tree,leaves})`는 기본
입력도 제공하며 두 거리 사례의 `{result,ctx}` 배열을 반환한다. ctx/action/log는 예제 소유다.
runBehavior(node,ctx,leaves)는 seq의 첫 false, sel의 첫 true에서 단락한다. args는 leaf의
ctx 다음 인자로 전달한다. 가까운 사례는 near(3) → act(inspect,false) → fallback(wait,true),
먼 사례는 near(false) → fallback이다. unused는 호출되지 않는다. ctx 변경·빈 seq=true/
빈 sel=false·없는 leaf의 `behaviour leaf "absent" is not defined` 예외도 검사한다.

엔진은 스키마 검사기가 아니다. 여러 키가 있으면 seq가 sel/leaf보다 우선하므로 예제는 한 노드에
한 형식만 쓴다. 반환값은 Boolean 강제 변환이고 Promise도 기다리지 않고 true다. running이나
비동기를 지원하는 예제로 쓰지 않는다. 제품 decide는 공개 BEHAVIORS에서 profile.behavior 또는
default를 조회하지만 LEAVES는 비공개다. 미등록 behavior 이름 fallback/팩 leaf 등록 API는 없다.
독립 ctx/leaves 조립은 기존 API 사용이며 제품 Enemy에 leaf를 설치한 것이 아니다.

## 시각 효과: 독립 WebGL 장면

아래 명령은 구현돼 있으나 이번 워커에서는 실행하지 않았다. 기존 esbuild/three가 필요하며
설치는 하지 않는다. PNG는 dataurl로 번들링한다. bare three/PNG 소스를 직접 HTTP import하지 않는다.

```powershell
node tools/examples/engine/build-visual.mjs --out C:/Users/Fleurdelys/Downloads/e8n-visual-new
node tools/headless/engine-examples.mjs --out C:/Users/Fleurdelys/Downloads/e8n-results/examples-new
```

빌더는 --out 필수이며 저장소 밖의 새/빈 전용 폴더에 index.html/example.js만 쓴다.
realpath로 기존 상위 경로·junction/symlink 경계를 검사하고 저장소·상위 루트·비어 있지 않은
대상·해석 불가 링크는 거절한다. 기존 폴더를 삭제하지 않는다. 제품 build.mjs를 호출하지 않는다.
독립 페이지는 main.js·세션 저장 코드를 import하지 않는다. renderer는 고정 카메라의 직접
WebGLRenderer이며 layer 0을 유지하고 FX_LAYER=5를 enable한다. SCENE_DEPTH.on.value=0이고
제품 bloom/depth 합성 검증이 아니다. 자동 RAF가 없고 step만 시간을 진행시킨다.

BURNING_FIRE(toon-fire.js)와 MUZZLE_FLASH(muzzle-flashes.js)를 structuredClone해 중첩 값까지
예제가 소유한다. 원본 수치는 유지한다. Particle은 group/update(dt초)/stop/done/burst/dispose,
Flash는 root/show(age초)/life/dispose를 제공한다. Flash의 +Z가 축이고 update/stop/done은 없다.
Particle stop은 방출만 멈추며 잔여 입자는 update로 소멸한다. Flash는 수명 밖에서 숨고 age가
되감기면 재추첨한다. 전역 효과 등록 API·자동 Lifecycle 연결은 없다.

effect-adapters는 awake에서 장면 연결, update 한 곳에서만 갱신하고 fixedUpdate는 사용하지 않는다.
Particle은 done이면 remove하고 onDestroy에서 dispose한다. Flash는 숨김 상태로 Lifecycle에 남아
같은 객체를 재생하며 reset/dispose에서 해제한다. remove만으로 tick 밖에서 즉시 해제되지 않으므로
reset은 flushRemoved도 호출한다. 외부에서 효과를 중복 갱신하지 않는다.

| window.engineExample 명령 | 결과·실패 계약 |
|---|---|
| ready() | 현재 세대 Promise. 로드 감시는 효과 생성 전 설치한다. 실제 emitter/Flash uniforms.map과 이름표 map의 image 폭·높이/complete를 검사하며 CanvasTexture는 canvas 크기를 확인한다. 비활성 sceneDepth null은 대상이 아니다. 캐시 적중으로 onLoad가 없어도 완료한다. 15초 한도·URL별 onError 누적, compile/render 및 console.error 확인 뒤 resolve한다. 시뮬레이션 시간은 진행하지 않는다. 감시 콜백/타이머는 성공·실패·최종 해제 시 복원/정리한다. |
| step(n) | 준비 후 비음수 정수만 허용. 각 1/60초 Lifecycle tick과 render 후 snapshot 반환. 준비 중·실패·dispose 뒤 명시적 오류다. |
| stopParticles() | 방출 중지. 이미 끝난 Particle에는 무해하다. |
| restartFlash() | show(Infinity) → age=0 → show(0). 연속 두 번 호출해도 같은 identity에서 재추첨한다. 무작위 scale이 반드시 달라야 하는 계약은 아니다. |
| snapshot() | 세대·상태·emitter live/instanceCount/max·emitting/done·Flash age/visible/각 layer의 progress/time/scale·parent·활성/pending 수·fxMaterials·update/show/restart/reroll/dispose 관측·자원별 실제 dispose 이벤트·텍스처 상태·URL 오류·GPU·prefab 검사·과거 세대 이력. live/instanceCount는 emitters에서 읽는 예제 진단이다. |
| resetEffects() | 준비 상태에서만 기존 두 어댑터 remove/flush → 파괴 직후 기준 이력 → 새 세대 생성. 같은 scene/renderer/prefab 유지. 새 준비 Promise 반환. 중복 reset과 준비 중 step은 거절한다. |
| dispose() | 최종 종료, 중복 호출 무해. 준비 실패에서도 획득한 Lifecycle 항목 정리 → 소유 장면 루트 제거/해제 → 빈 scene 한 프레임 render → renderer.dispose. 이후 재생은 새 문서에서 한다. |

Particle은 emitter 두 개의 geometry/material 각 두 개와 fxMaterials 등록을 소유한다.
Flash는 quad material 8개와 glow geometry/material 각 하나를 소유한다. 실제 dispose 이벤트는
세대별 identity로 관찰한다. 공유 quad/텍스처 캐시는 남는다. 전체 GPU 메모리가 0일 필요는 없다.
가구 box geometry/material과 무기 캐시의 shared 표시는 존중한다. 최종 종료는 비공유 자원을
identity Set으로 한 번만 해제한다. 이름표 Sprite geometry는 Three 내부 공유이지만 shared 표시가
없다. `userData.dispose`로 이름표 texture/material만 한 번 해제하고 순회에서 다시 해제하지 않는다.
이름표 draw가 생성 중 texture.dispose를 호출하는 횟수는 생성 후 이벤트 계수에 포함하지 않는다.

최종 장면 정리 검증은 `scene-cleanup.mjs`가 prefab 생성 완료 후 등록한 실제 dispose
이벤트를 사용한다. `snapshot().sceneCleanup`에 비공유 geometry/material·이름표 map의
해제 횟수, 공유 표시 자원 및 Sprite 내부 공유 geometry의 미해제, 이름표 콜백 횟수,
루트 parent와 renderer 호출 이력을 남긴다. headless runner와 Node 테스트는 같은
`validateSceneCleanup`으로 비공유 자원·이름표의 정확히 1회 해제, 공유 자원 0회,
Lifecycle 종료 → 장면 자원 해제/루트 제거 → 빈 장면 render → renderer.dispose 순서를
검사한다. Node에서는 실제 Three 자원과 기록용 renderer로 정리 누락·중복 해제·순서 오류
8종을 검출한다. 실제 GPU 종료 검증은 후속 Chrome 실행에 남긴다.

제품 Particle 소비자는 FireFields(GROUND_FIRE), CandyBurst, LightShowcase(BURNING_FIRE)이며
Flash 팩토리는 weapon-equipment/EnemyFire/tracer-effects가 소비한다. 독립 어댑터 테스트는
기록용 효과를 주입해 수명·호출·정리 계약만 검사하며 GPU/텍스처 검증은 아니다.

runner는 새 임시 빌드 폴더만 정리하고 결과 JSON·사진·errors는 보존한다. --out 생략 시에도
저장소 밖 결과 mkdtemp의 절대 경로를 출력한다. navigate/evaluate/openGame 등 25초, 준비 15초,
전체 자식 프로세스 180초 한도다. 실패·signal·timeout은 비영 종료이며 실패 직전 snapshot 수집이
실패해도 최초 원인을 failure.json에 보존한다. 반환받은 game은 finally에서 닫는다. openGame이
핸들을 반환하기 전 Chrome 시작 실패/timeout은 기존 하네스의 내부 정리 한계가 있으며 성공을
주장하지 않는다. harness.errors는 Runtime exception/console.error로 HTTP 전체 목록이 아니다.
LoadingManager URL 오류도 별도 기록한다. 사진은 육안으로 빈 화면/가림 여부를 확인해야 한다.

## 검증과 잔여 항목

[engine-examples.test](../tools/tests/engine-examples.test.mjs)는 세 실제 실행 함수를 검증한다.
content fresh 2회 전체 기록 비교, 기존 9개 content-add 재사용, 선택 잠금 2종·unknown fallback,
CLI import 무실행·출력 경로 검사도 포함한다. 동일 검증 함수에 damage 진단값·shots.rounds·
ledger 소유 위치·station offset 변이와 행동 tree args/leaf 반환·이름 변이를 넣어 검출한다.
[visual-contract test](../tools/tests/engine-example-visual-contract.test.mjs)는 정상 어댑터와
dispose 누락/stop 뒤 update 누락 결함에 동일 validateAdapters를 적용한다. 구문/import 오류를
변이 검출로 세지 않는다. 모든 신규/수정 MJS는 500줄 이하·LF이며 제품 파일은 수정하지 않는다.

워커 실행: 두 새 테스트, 세 CLI(content fresh 2회 포함), 기존 acceptance-path/content-add/
architecture-boundaries/prefab-layouts/engine-lifecycle/session-regression 테스트, node --check,
CR 바이트/행 수·문서 링크·금지 경로 불변 검사. 실행 결과는 migration-status §43에 기록한다.
check는 테스트를 자동 열거하며 headless 블록에만 engine examples 단계를 넣었다. report 모드가
아니어서 실패는 최종 실패 목록에 들어가고 기존 production 복원/LF 정리 순서는 유지한다.

Claude 후속 검증은 미실행이다. 독립 GPU runner의 준비·30 step 입자·stop 뒤 120 step·Flash
재시작/종료·재생 중 reset·종료 뒤 reset 3회·자원/parent/fxMaterials 기준 복귀·사진 확인,
실제 HTTP 누락 texture의 ready reject와 URL/최초 원인 보존, 임시 사본의 check 실패 전달과
production 복원 로그가 필요하다. 그 뒤 전체 check --headless·별도 전 맵 smoke, 새 프로필의
base/kane production 벙커와 dev sawmill 30 step, 마지막 production 복원/LF/경계 재검사가 남는다.
E8m exporter의 마지막 navigate 오류만 검사하는 기존 한계와 미완료 기록도 유지한다.
독립 예제 성공은 제품 외형·음향·UI·전체 AI·임의 실내 방·bloom/depth 확장 지원 완료가 아니다.
