# 엔진 작업 카드 v3 — 엔진과 게임 전체 분리

작성: 2026-10-31. 코드 기준: `88f53af52fc4624d46dab4c7302d7334253a7e32`.
이 문서는 계획이다. 아래 새 경계·계약·파일 배치는 구현 완료 사실이 아니다.
[v2](engine-plan-v2.md)의 실증 경로 완료를 이어 제품 전체를 대상으로 한다.
[잔여 의존 보고](engine-residual-dependencies.md) §5의 모든 기능을 포함하고,
[진행 기록](engine-migration-status.md) §44와 [공용 API](ENGINE_API.md)를 기준으로 삼는다.
v2의 보존 조건·난수 추적·자원 수명 검증은 승계한다. 실제 Godot/Unity 이식,
새 게임 기능, 밸런스 조정, Worker/WebGPU 도입은 이 계획에 포함하지 않는다.

## 1. 완료의 정의

다음은 채택을 제안하는 목표 경계다. 기존 폴더 이름이 곧 경계를 뜻하지 않는다.

| 층 | 맡는 일 | 허용 의존과 완료 조건 |
|---|---|---|
| 엔진 중립 기반 | 수학·기하, 생명주기, 일반 공간/물리/저장/표현 계약, 재사용 가능한 실행 도구 | 게임의 아이템·적·맵·임무·밸런스를 import하지 않는다. Three/DOM/Rapier 및 그 객체 프로토콜이 없다 |
| 게임 | 이동·사격·피해·AI·임무·인벤토리·저장 정책, 콘텐츠·맵 생성 규칙, 화면 모델과 연출 명세 | 기반과 계약만 사용한다. `simulation/`도 게임 규칙이다. 숫자·ID·값 레코드와 명시된 서비스만 주고받는다 |
| 구현 어댑터 | Three 렌더/장면/판정 앵커, Rapier, DOM/Canvas/WebAudio, 저장·입력·호스트 시계 | 구현 객체를 소유한다. 범용 구현은 게임을 import하지 않는다. 게임별 모델·효과·화면 연결은 별도 게임 표현 바인딩으로 분류한다 |
| 실행 조립·도구 | 브라우저 시작, 팩 선택, 각 구현 연결, 개발 API·에디터·lab | 양쪽을 연결하되 규칙 원본을 소유하지 않는다. 제품 경로와 도구 경로를 각각 검사한다 |

Three는 렌더/장면/공간 구현 어댑터와 명시된 게임 표현 바인딩에만 남긴다.
DOM·브라우저 전역은 브라우저 어댑터·브라우저 표현 바인딩·시작/도구 호스트에만 남긴다.
Canvas 텍스처를 만드는 구현은 Three와 브라우저 양쪽으로 분류한다.
Rapier import는 물리 백엔드 한 파일에만 남기고, 게임은 기존 opaque handle 계약만 사용한다.
게임별 외형과 셰이더를 범용 엔진으로 이름만 바꾸어 넣는 것은 완료가 아니다.

모델의 `root`, `matrixWorld`, `clone/copy`, DOM element, `cover.object`가 게임 계약을 넘어오면
직접 import가 없어도 미완료다. 상태는 게임이, 시각 객체는 어댑터가 소유한다.
조회가 숫자를 반환하는 시점, 동기 효과 호출 순서, 핸들의 무효화와 해제 책임까지 계약에 둔다.
렌더와 무관한 전체 게임 실행은 Node에서 가능해야 한다. 제품 공간·물리·표현 연결은
실제 GPU 브라우저에서 별도로 검증한다. FlatSpace만 통과해서 실제 맵 완료로 판정하지 않는다.

### 숫자 목표와 측정 범위

잔여 보고 §1의 esbuild 집계 명령을 현재 HEAD에서 재실행했다. 읽기만 했으며 결과는 같다.
대상은 `dist/js/**/*.js`; 번들·deploy·tools·외부 패키지는 제외한다.

| 항목 | 현재 | 최종 목표 |
|---|---:|---|
| 전체 JS | 272 | 고정 목표 없음. 모든 파일을 한 소유 층에 등록, 미분류 0 |
| Three 직접 import 파일 | 114 | 게임+중립 기반 0, 허용 어댑터/표현 바인딩 밖 0 |
| Rapier 직접 import 파일 | 1 | 게임+중립 기반 0, 물리 백엔드 1, 그 밖 0 |
| 브라우저 전역 B 사용 파일 | 55 | 게임+중립 기반 0, 허용 브라우저 구현/호스트 밖 0 |
| 공용 실행 환경 API S 사용 파일 | 46 | 총수 축소 목표 없음. 게임의 시간·ID·난수·I/O 의존은 계약과 주입 지점으로 전수 설명 |
| B∪S 사용 파일 | 70 | B와 S를 따로 계속 보고; B+S로 합산하지 않음 |
| 미등록 경계·역의존·순환·임시 예외 | 현재 전체 범위 판정 없음 | 각각 0; 구현 어댑터는 순수 경계의 예외가 아니라 별도 층 |
| 기존 게임 수치·저장 형식·맵 지문 변경 | 기준 HEAD | 변경 0, 동작 회귀 0, 수정 소스 파일 500줄 이하 |

전체 Three 114와 B 55를 0으로 만드는 계획이 아니다. 기존 렌더와 웹 UI는 계속 필요하다.
파일 분할로 총수가 증가할 수 있으므로 매 카드에 전체 수와 층별 수를 함께 기록한다.
전수 집계는 정적 이름 목록의 검사다. `core/dom.js`, `core/material-clone.js`,
`combat/weapon-runtime.js`처럼 인자로 받은 구현 객체를 쓰는 경우는 별도 소비자 검토가 필수다.

## 2. 확인한 출발점과 보존 규칙

- `simulation/`, `lib/`, `content/`, `engine/contracts/`는 잔여 보고 §3의 독립 경로다.
  새로 다시 구현하지 않는다. `WeaponCycle`, `PlayerMotion`, `EnemyMotion`, 피해/연소 계산,
  `GameSession`의 SyncStorage, `inventory-intents`, `mission-rules`, `prefab-layouts`를 확장한다.
- `engine/physics.js`에는 이미 핸들 계약이 있다. Rapier 제거를 새 성과로 요구하지 않는다.
  현재 경계 검사에는 Rapier import 허용과 memory-storage/prefab-layouts 층 허용이 있다.
  `0 exception` 출력만으로 이 허용까지 사라졌다고 기록하지 않는다.
- `engine/hit-pose-source.js`는 Three import가 없지만 `toArray`, `matrixWorld.elements`,
  `updateWorldMatrix`를 소비한다. 숫자 포즈 계약과 노드 샘플 구현을 구별해야 한다.
- `WorldQuery`는 root 순회·localToWorld·문 object를, `SightQuery`는 지붕 proxy Mesh와
  Raycaster를 사용한다. `Navigation`과 `ai/scheduling.js`에는 performance 기반 작업 예산이 있다.
- `MissionRuntime`은 출구 복사 뒤 제재소 다리와 항구 출구를 수정하고 HUD·고리도 만든다.
  `raid-inventory-save.js`는 root 회전·무기 외형·문 object까지 복원한다.
- `map-factories.js`에는 다섯 레이드 맵과 weapons/character 도구 맵이 있다.
  벙커는 main에서 따로 생성한다. 기본 smoke의 다섯 맵만으로 전체 완료라 하지 않는다.
- `TraversalMode.update`의 실제 분기와 순서를 유지한다. 미션/인벤토리, 카메라/조준,
  이동/문, 시야/AI, 전투, lifecycle, 표시/입력 정리 사이를 임의 재배치하지 않는다.
  준비·pause·사망·귀환 분기도 보존한다. 같은 프레임에 옛/새 규칙을 동시에 실행하지 않는다.
- 미터·Y-up·라디안·부동소수 연산 순서, 배열 순회, RNG/UUID 호출 위치와 횟수를 보존한다.
  표현도 난수를 소비한다. 기록 어댑터가 표현 난수를 없애 후속 규칙을 바꾸면 실패다.
  난수 스트림 분리·고정 경로 예산 전환·물리 알고리즘 교체는 이번 작업에 섞지 않는다.
- 밸런스 값과 원본 표, shallow freeze/가변성, 참조 공유, 저장 ID와 런타임 ID 의미를 유지한다.
  불일치가 나오면 원인을 해결한다. golden `--write`, 지문 `--save`로 차이를 승인하지 않는다.
- LF·500줄 제한을 지킨다. 메서드 분리는 기존 mixin을 사용한다.
  보류된 `dist/assets/characters/`, `tools/characters/`는 구현 카드의 수정 범위에도 넣지 않는다.

## 3. 공통 검증과 카드 운용

각 번호가 Sol의 한 번 구현·Astra의 한 번 리뷰 단위다. 큰 기능명은 묶음 색인일 뿐이다.
한 카드가 둘 이상의 상태 소유권 전환을 요구하면 구현 전에 번호를 세분화한다.
특히 아래 맵/외형 반복 카드는 명시한 파일군을 한꺼번에 바꾸는 승인이 아니다.
매 구현 단위에 직접 소비자·변경 파일·신규 파일·허용 경계를 확정하고 Astra가 명세와 diff를 검토한다.
현재 문서 작성에서 구현이나 리뷰 에이전트를 실행했다는 뜻은 아니다.

모든 카드의 완료 기준에는 다음 G가 포함된다. 문서/검사기 전용 카드도 기준선을 바꾸지 않는다.

**G — 공통 수용:** 사격 추적·시나리오 추적·전 맵 smoke가 기준과 동일하고,
`node tools/check.mjs --headless`가 통과한다. session golden·맵 지문도 동일하다.
호출 순서·피해·탄약·AI 상태·소유 장부·RNG 소비를 비교한다. 경로/행 번호와 실시간 측정값은
분리해서 보고하되 게임 결과 차이를 잡음으로 버리지 않는다. 상태 §44의 과거 꼬리 차이는
새 허용 규칙이 아니다. V00에서 현재 HEAD 반복 실행으로 재현·설명한 필드만 정규화한다.

| 검증 기호 | 실행과 판정 |
|---|---|
| 경계 | `node tools/tests/architecture-boundaries.test.mjs`; 해당 신규 루트 등록, 간접 import·역의존·순환·금지 전역 및 금지 객체 프로토콜 사례 검증. 전수 T/R/B/S 집계도 기록 |
| 저장 | `node tools/tests/session-regression.test.mjs`, dev 빌드의 `node tools/headless/save-resume.mjs`; 원래 ID·중복/유실·재장전·문·시체 상태 비교 |
| 스텝 | dev 빌드의 `node tools/headless/step-equivalence.mjs --out <결과.json>`; drawEach 두 방식의 상태·이벤트·난수 비교 |
| 맵 | dev 빌드의 `node tools/headless/map-fingerprint.mjs`, `node tools/porting/export-maps.mjs --check`; 여기에 authored/resolved·동적 동작 사례를 추가. JSON 일치만으로 클로저 복원을 입증하지 않음 |
| 표시 | 기존 UI spacing/예제 검사와 동일 카메라 스크린샷, 가림·총구·포즈·UI 조작·음향 발생 순서 비교 |
| 수명 | 같은 맵 반복 출격→귀환→정리, 공유/소유 GPU 자원과 리스너·물리 핸들·힙 추세 비교. 준비 실패/취소와 로딩 중 dispose 포함 |

실행 순서: 기준/후보 각각 빌드·단위 검사 → dev 빌드 → 추적·시나리오·스텝·저장·smoke 등
카드별 비교 → 마지막 `check --headless`와 production 복원/LF 확인.
`node tools/headless/smoke.mjs --out <결과.json> --shots <폴더>`는 check 밖에서 별도 실행한다.
check에는 step-equivalence와 아래 사격/시나리오 상세 추적도 자동 포함되어 있지 않다.
headless는 실제 GPU Chrome을 쓰고, 비교 빌드·seed·초기 저장·입력·dt·팩·환경을 기록한다.
런타임 산출물은 해당 구현 때 갱신하지만, 이 계획 작성에서는 빌드나 다른 파일 변경을 하지 않는다.

사격/시나리오 상세 추적은 상태 §44의 `Downloads/e3a-results/trace-p11.json`,
`fire-p11.json` 기록만으로 재실행 명령이 보장되지 않는다. 현재 `tools/headless/`에는
독립 fire/trace 실행기가 없다. V00이 이를 확보하기 전에는 새 비교 통과를 선언하지 않는다.
과거 수명 측정 도구도 `Downloads/p11-repeat.mjs` 미커밋 기록이므로 V00에서 확보한다.

## 4. 기반과 실행 환경 카드

아래 소스 경로는 별도 표기 없으면 `dist/js/` 기준이다. 새 이름/위치는 제안이다.
모든 계약 변경 카드는 `engine/contracts/`, `docs/engine-contracts.md`, `docs/ENGINE_API.md`를
함께 갱신하고 직접 소비자를 같은 카드에서 연결한다. 표의 검증은 G에 더하는 항목이다.

| 번호·범위 | 바꿀 파일 군 | 완료 기준 | 검증 방법 | 선행 |
|---|---|---|---|---|
| V00 기준선 재현 | tools/headless 하네스·추적/반복 출격 도구, 상태 문서 | 현재 HEAD의 추적·smoke·저장·스텝·자원 기준 확보. 외부 도구가 없으면 관측 전용 실행기를 저장소에 추가; 제품 규칙 변경 없음 | 같은 빌드 두 번 비교, G, 각 맵 오류 수집. 추적 자체가 RNG/실행을 바꾸지 않는지 확인 | 없음 |
| V01 전수 경계 장부 | tools/tests/architecture-boundaries 관련 파일, 잔여 보고 | 272파일과 간접 도달을 모두 분류. 기존 ROOTS 밖 혼합 파일의 제거 담당 카드 지정. 중립 기반→게임 역의존도 검사 | 금지/허용 fixture·변이 검사, T/R/B/S 동일 집계, 미분류 탐지 | V00 |
| V02 옵션·팩·호스트 서비스 | core/settings.js, platform/pack-choice.js·browser-storage.js, content/pack-selection.js, main.js | 설정 값/키 바인딩 규칙과 브라우저 읽기/저장 분리. 팩 표 평가 전 선택 유지. ID/난수/시계 주입 경계 명세 | 저장 실패·슬롯·팩 잠금·키 변경·설정 적용 시점; 경계 | V01 |
| V03 DOM 입력 | game/input.js·input-buffer.js·move-command.js, traversal-controls.js의 입력 연결 | DOM 이벤트/pointer lock과 게임 입력 상태 분리. press/consume/blur 의미 동일 | 키 재설정·held/pressed·클릭·포커스 상실·pause; 스텝·표시 | V02 |
| V04 렌더 서비스와 자원 | core/renderer.js·render-resources.js·raid-render-warmup.js, bloom/shadow/static/skinned 계열의 연결부 | 렌더 API·준비·resize·dispose 계약 확정. 기존 최적화 구현은 유지하고 소유 층 등록; 게임 객체를 받는 입구만 값/핸들로 제한 | 표시·수명; shader/배치 변경 없이 프레임 카운터 비교 | V01, V02 |
| V05 오디오 출력 | audio/world-audio.js·sample-bank.js·gun-sounds.js·hit-sounds.js·voice-lines.js, 호출 연결부 | 소리 명세/실내 입력과 재생 구현 분리. AI SoundField는 재생 성공에 의존하지 않음 | 사용자 입력 뒤 초기화·볼륨·디코딩 실패·종료; 난수/호출 추적·수명 | V02 |

V04는 렌더러를 새로 쓰는 카드가 아니다. 실제 게임 규칙이 발견되는 개별 렌더 파일은
해당 소비자 카드로 돌리고, 무관한 최적화·셰이더 재작성까지 같은 diff에 넣지 않는다.

## 5. 공간·포즈·이동 카드

| 번호·범위 | 바꿀 파일 군 | 완료 기준 | 검증 방법 | 선행 |
|---|---|---|---|---|
| V06 정적 공간 입력 | game/world-query.js 생성/등록부, engine/collision.js, core/tags.js | 장면 순회/좌표 해석 어댑터가 resolved 레코드를 공급. 순수 질의는 root 없이 동작. authored와 resolved를 혼동하지 않음 | 기본 높이·회전·중복 등록·disabled·지형/계단 경계; 맵·경계 | V01 |
| V07 문 상태와 변환 | world-query.js의 registerDoor/updateDoor/poseLeaf 및 문 소비자 | 문 상태·충돌 레코드와 Three 문짝 분리. parent 기준 home·월드 좌표·열림/잠김·갱신 순서 동일 | 회전 부모·닫힘/열림 도중 탄도·저장 복원; 맵·저장 | V06 |
| V08 시야·음향 공간 | game/sight.js, combat/shot-space.js, player-hearing.js 연결부 | 지형/문 판정과 지붕 Raycaster 구현을 계약으로 격리. 지붕 proxy는 구현에 남김 | traceSolid의 문 차단, fence/railing 통과, 지붕·고저차·음향 차단; 사격 추적 | V07 |
| V09 탐색과 시간 예산 | game/navigation.js, ai/route-follower.js·scheduling.js | 탐색 입력/출력과 시간 공급 주입. 큐·우선순위·기존 시간 예산 유지. 실시간 스케줄을 결정적 고정 작업량으로 바꾸지 않음 | 같은 시간 응답 기록 재생으로 frontier/상태 비교, 실제 GPU 추적, 경계 | V06, V02 |
| V10 판정 앵커 | engine/hit-pose-source.js, actors/courier.js·courier-hit-volumes.js·varyag-profile.js | 숫자 HitPoseSource와 노드 샘플 어댑터 분리. 호출자가 소유한 출력에 값만 복사 | readVolume/readFlightVolume 호출/행렬 갱신 순서·숨김 재표시·머리 명중; 사격 추적 | V04 |
| V11 장착·총구 | actors/character-weapon-mount.js·weapon-stow.js, combat/weapon-runtime.js·weapon-equipment.js | 장착/총구/반동 시각 메서드는 바인딩에 한정. 무기 주기 상태와 모델 root 결합 제거 | 재장전·양손·부착물·총구·clearLane·reserve 해제; 저장·수명 | V10 |
| V12 플레이어 조립 | actors/player-controller.js·dodge-roll.js, simulation/player-motion.js·roll.js 소비부 | 기존 motion/roll/stamina를 쓰는 게임 제어기가 모델 없이 실행. 방향·구르기 상태도 값으로 소유 | 걷기·경사·구르기·부담·순간이동·거울 동기 시점; 저장·스텝 | V03, V07, V09, V10 |
| V13 카메라와 조준 | game/aim-follow-camera.js·gameplay-camera-scale.js, combat/aim-rig.js·aim-rig-draw.js | 카메라 정책/조준 결과와 Three 투영·화면/커서 표현 분리. 광선과 목표는 값으로 전달 | hurtKick→카메라→조준 순서·ADS·확대·화면 경계; 사격 추적·표시 | V04, V12 |

## 6. AI·전투·물리 카드

| 번호·범위 | 바꿀 파일 군 | 완료 기준 | 검증 방법 | 선행 |
|---|---|---|---|---|
| V14 적 상태와 자세 | ai/enemy.js·enemy-state.js, actors/name-label.js 연결부 | EnemyMotion 유지, yaw/사망 자세/표현 연결 분리. 이름표/외형 생성자는 바인딩 소유 | 생성·회피·사망·재개·숨김 상태; 저장·스텝 | V09, V10 |
| V15 AI 판단·군중 | ai/system.js·enemy/decision.js·enemy/crowd-yield.js·tactics.js·combat-advance.js·system-cues.js | 전체 FSM/순찰/탐색 조립은 값 배우와 공간·시간 서비스만 사용. 시각 cue는 출력 | 순찰→경계→전투·소리 반응·시체 양보·근접 시계; 시나리오 추적·경계 | V08, V09, V14, V05 |
| V16 플레이어 전투 조립 | combat/combat-system.js·combat-actions.js·ammo-switch.js·weapon-recoil.js, vitals.js 연결부 | 발사/재장전/치료/퀵슬롯/주먹 상태와 표현 호출 분리. 기존 계산·DamagePipeline 재사용 | 발사 불가·빈 탄창·회복 중단·주먹 착탄·중복 피해 없음; 사격 추적·저장 | V11, V12, V13 |
| V17 적 사격 조립 | combat/enemy-fire.js·enemy-fire-shot.js·ai-fire-window.js, ai/firing-geometry.js | 숫자 총구·사선·무기 상태 입력으로 적 사격 실행. 적/플레이어 정책은 억지로 통합하지 않음 | clearLane·사격 창·산탄·지연 명중·사망 직전 사격; 사격/시나리오 추적 | V15, V16 |
| V18 피해와 효과 전달 | combat/damage.js·damage-presentation.js·combat-feedback*.js·tracer-effects.js·gunshot-sound.js·melee-cues.js | 피해 규칙의 대상/엄폐 표현 참조 제거. ID/값의 동기 출력, 표현 객체 수명은 어댑터 소유 | 한 프레임 다중 타격·cover 제거·중복 처치·HUD/소리/RNG 순서; 표시·수명 | V05, V17 |
| V19 보조 전투 상태 | combat/holtzman.js·holtzman-rules.js·cardboard-box.js·player-death.js | 방어막 상태/상자 은폐/사망 진행과 코팅·모델·iris 분리. 기존 상수 그대로 | 차단/충전·상자 노출·사망 애니메이션 종료와 귀환; 추적·표시 | V18 |
| V20 물리 공급 | engine/physics.js·contracts/physics.js, combat/grenades.js 생성 연결부 | 기존 핸들 API 뒤 Rapier 백엔드 주입. 공간 입력은 레코드 계약, ready/오류/늦은 완료/dispose 명시 | 제거/외부 핸들·접촉 순서·지형·구독·준비 중 종료; 수명·경계 | V06, V07 |
| V21 투척 상태 | combat/grenades.js, simulation/grenade-rules.js 소비부 | 투척 선택/소비/쿨다운/폭발 상태를 표현과 분리. 예측 궤적과 실제 물리는 별개 유지 | 취소·퀵 투척·미리보기·탄 개수·접촉/폭발/AI 소리 순서; 추적·저장 | V13, V18, V20 |
| V22 연소와 폭발 표현 | combat/fire.js·explosion-fx.js·explosion-shaders.js, engine/particles.js·flash-effect.js, fx/* | 화염 장/누적 상태는 게임, 입자/섬광은 구현. 공유 텍스처와 개별 자원 소유 유지 | 고정 스텝 연소·구르기 털기·stop 뒤 잔여 입자·dispose 1회; 예제·수명 | V21 |

V19의 세 기능은 V19a 방어막, V19b 상자, V19c 사망의 순차 구현 단위다.
V22도 V22a 화염 상태와 V22b 효과 구현 경계로 나누어 리뷰한다. 숫자 규칙을 다시 쓰지 않는다.
V15는 V15a 생성/큐 조립, V15b FSM 판단, V15c 군중 회피/시각 cue 연결 순으로 구현한다.
각 하위 카드는 표의 검증을 모두 적용하며 앞 하위 카드에 의존한다.

## 7. UI·세션·미션 카드

| 번호·범위 | 바꿀 파일 군 | 완료 기준 | 검증 방법 | 선행 |
|---|---|---|---|---|
| V23 인벤토리 명령/화면 모델 | inventory/inventory-ui.js·inventory-input.js·inventory-intents.js | 의도 판정 재사용, 세션 명령과 표시용 값 분리. DOM 객체가 명령에 섞이지 않음 | 이동·합치기·장착·분할·오른쪽 클릭·실패 시 상태; 저장·경계 | V02, V03 |
| V24 DOM 인벤토리 | inventory/inventory-html.js·pointer-drag.js·icons.js, engine/ui.js·core/dom.js | DOM 생성/드래그/측정은 브라우저 바인딩. 게임 화면 모델 소비만 수행 | UI 간격·드래그 취소·메뉴·키 안내·중복 리스너; 표시·수명 | V23 |
| V25 레이드 저장·루팅 | inventory/raid-inventory.js·raid-inventory-save.js·loot.js·discovery.js | 저장 값과 배우/문/외형 복원을 분리. pagehide/visibility 저장 트리거는 호스트. ID 소유 원본은 세션 | 시체·상자·문·무기 재개와 원래 ID 장부; 저장·추적 | V07, V14, V16, V23 |
| V26 미션 상태 | campaign/mission-runtime.js·mission-rules.js, game/shelter-zone.js | 채널/탈출/준비/세션 쓰기는 게임. floor/count/소비/저장 순서 그대로. 벙커 서비스도 화면과 분리 | 출구별 조건·취소·다리 업그레이드·귀환·벙커 상호작용; 저장·추적 | V07, V25 |
| V27 미션 표시·메뉴 | campaign/map-photo.js·mission-runtime.js 표시부, game/game-menu.js·pause-menu.js·iris-wipe.js | 지도 사진/고리/HUD/메뉴/화면 전환은 바인딩. 미션의 월드 변경은 명시 명령 | 항구 출구 덮어쓰기·지도·다리 전후·옵션·pause·탈출 중 화면; 표시·맵 | V04, V24, V26 |

## 8. 맵·시각 콘텐츠 카드

맵은 배치 JSON 추출만으로 끝내지 않는다. `height/heightFn/enabled` 같은 함수,
문 부모 변환, 생성 시 난수와 식생, 다리 수리, animated/extraLootRoot 연결을 유지해야 한다.
게임은 순서 있는 배치/재질/외형 명세와 게임 레코드를 만들고, 빌더는 이를 Three로 구현한다.
JS 순수 함수 보존과 완전 직렬화 중 선택은 열린 결정 D2다.

아래 `x` 카드는 대량 구현 단위가 아니라 반복 카드의 명세다. 적힌 하위 번호마다 따로
범위·완료·검증·선행을 적용한다. 각 번호 안에서도 500줄을 넘길 원본 단위는 역할별로 나눈다.

| 번호·범위 | 바꿀 파일 군 | 완료 기준 | 검증 방법 | 선행 |
|---|---|---|---|---|
| V28a 원시 도형/재질 명세 | world/geometry/primitives.js·materials.js, world/prefabs.js·prefab-layouts.js | 기본 배치/재질 요청과 Three 생성 분리. 기존 네 prefab 계약·배열 참조 유지 | prefab 사례·자식 순서·재질/텍스처 공유·맵·표시 | V04, V06 |
| V28b 건물 명세 | world/geometry/buildings.js·building-furnishings.js | 방/문/지붕/가구를 값 레코드와 빌더로 분리 | 로컬/월드 좌표·방 등록·열린 문 공개·맵 | V28a, V07 |
| V28c 지형 명세 | world/geometry/landscape.js·structures.js, core/static-terrain.js | 보행/시야/물리 지형 입력과 렌더 지형을 구별하되 샘플 값 보존 | 경계·높이·Float32 변환·다리/경사·맵 | V28a, V08, V20 |
| V28d 소품 명세 | world/geometry/props.js·ground-items.js, interior-props.js·street-props.js·urban-buildings.js·ground-cover.js | 장식 배치와 충돌/상호작용을 분리. 장식의 RNG도 원래 순서 | 배치 목록·RNG·맵 지문·표시 | V28b, V28c |
| V29x 맵별 생성 전환 | 아래 맵별 파일군 | 해당 구역 생성이 장면 객체 없이 명세/게임 레코드 생성. 제품 빌더 연결까지 완료 | 구역별 authored/resolved·배치 순서·맵 지문·export --check·해당 맵 smoke | V28a–d, 앞 구역 카드 |
| V30x 캐릭터 외형 | 아래 외형별 파일군, actors/sd-toon.js·outline.js 바인딩 | 게임 선택/외형 명세와 렌더 팩토리 분리. 판정 앵커를 시각 skin으로 대체하지 않음 | 포즈·장착·숨김 재표시·옵션·자원; 사격 추적·표시·수명 | V10, V11, V04 |
| V31 무기 외형 | actors/weapon-models.js·weapon-builders.js·weapon-model-parts.js·wearables.js | 게임 무기/장비 선택과 Three 생성 분리. 종류/부착물 ID로 연결 | 무기별 장착·부착물·수납·총구 좌표; 저장·표시 | V11, V28a |
| V32a 방 공개 정책 | game/visibility.js, player-vision.js의 정책 연결부 | 방/문/플레이어 상태에 따른 공개 결과와 메시 가시성 적용 분리 | 들어간 방·열린 문 너머 방·외부에서 입구 열기·실내 미탐색; 맵·표시 | V07, V08, V28b |
| V32b 시각 패스 연결 | game/vision-*.js·ambient-field.js·indoor-lighting.js·occlusion-stencil.js·player-body-depth.js·player-occlusion-reveal.js | AO/가림/조명/깊이 패스는 어댑터. 게임 입력은 값/핸들로 제한, 셰이더 동작 유지 | 실내외·방/지붕·낮밤·숨김 적·옵션; 표시·수명 | V32a, V04 |
| V33 맵 동적 연출 | world/map-animations.js, game/graves.js·light-showcase.js, 미션 다리 바인딩 | 동적 게임 상태/명령과 시각 애니메이션·장면 쓰기 분리 | 다리 수리·회전 물체·시체·불꽃·정적 행렬 보호; 맵·수명 | V27, V29x, V22 |

V29의 실제 순서는 다음과 같다. 같은 맵 안은 아래 순서로, 마지막 번호에서 최상위 factory를 닫는다.
중간 카드는 바뀐 구역만 새 빌더로 연결하고 나머지는 기존 경로를 유지해 매번 제품 비교가 가능해야 한다.

| 하위 번호 | 파일군과 책임 |
|---|---|
| V29a1 / a2 | `world/map-bunker.js`의 배치/스테이션 → 벙커 factory 연결 |
| V29b1 / b2 | `world/map-basement.js`의 JSON 해석/방·문 명세 → 지하실 factory 연결 |
| V29c1 / c2 / c3 / c4 | `sawmill-landforms.js` 지형 → `sawmill-yard/sites/equipment` 구역 → `sawmill-districts/population/workers-row` 구역 → `map-sawmill.js` 생성 순서/함수/수리 연결 |
| V29d1 / d2 / d3 | `rail-assets/buildings/utilities` 명세 → `railyard-freight.js` 배치 → `map-railyard.js` factory |
| V29e1 / e2 / e3 | `clinic-building/residences` → `clinic-hospital.js` → `map-clinic.js` factory |
| V29f1 / f2 / f3 / f4 | `harbor-assets/districts/interiors` → `harbor-yard.js` → `harbor-quay.js` → `map-harbor.js` factory |

위 표의 각 묶음에 여러 파일이 있으면 **파일별 한 카드**로 확정한다(예: V29c2-yard,
V29c2-sites, V29c2-equipment). 공통 helper 변경은 먼저 따로 끝낸다. 전체 맵을 한 번에 다시 쓰지 않는다.

V30은 V30a courier/courier-pose/courier-appearance, V30b butter-appearance/butter-pouch,
V30c varyag-appearance/varyag-locomotion, V30d kane-appearance, V30e viewer-appearance(둘 다 2026-11-04 keep/kane 브랜치로 이동),
V30f scarecrow-appearance 순이다. 각 번호는 1단계 기존 factory 계약 전환,
2단계 외형 명세/데이터 이전의 두 카드로 구현한다. 2단계는 1단계 뒤에 같은 검증으로 닫는다.
새 모델 제작이나 에셋 수정은 없다.
V31도 weapon-model-parts → weapon-builders → weapon-models/장비 연결의 세 하위 카드로 구현한다.
V32b는 패스별 한 카드로 확정하며 패스 간 합성 순서를 바꾸지 않는다.

## 9. 제품 전체 조립과 최종 수용 카드

| 번호·범위 | 바꿀 파일 군 | 완료 기준 | 검증 방법 | 선행 |
|---|---|---|---|---|
| V34 게임 실행 조립 | game/traversal.js·traversal-controls.js, core/sim-clock.js 연결부 | 레이드/벙커 게임 실행기가 주입 서비스로 동작. Three/DOM 생성과 표시 갱신은 별도 조립, 기존 프레임 분기·순서 동일 | 전체 스텝·추적·저장·G; 준비/정지/사망/귀환 | V03–V33의 모든 제품 경로 |
| V35 브라우저 시작/종료 | main.js, core/raid-render-warmup.js·production-boundary.js, world/map-factories.js | URL·rAF·준비/취소·팩 선택·렌더 자원은 호스트. 게임에 window 핸들 전달 없음 | production boundary·base/kane 새 프로필·모든 맵 시작·취소/실패·수명 | V34 |
| V36a 개발/에디터 | dev/*, game/map-editor.js, editor/map-document.js | 개발 API는 게임 서비스+표현 조회 바인딩만 호출. 에디터 문서와 DOM 구현 분리 | 기존 API·편집 저장/재로드·도구 전용 배포 제외; 경계 | V35 |
| V36b lab/스튜디오 | lab/*, world/weapon-studio.js·character-studio.js·roll-studio.js, game/review-camera.js·performance-route*.js·frame-diagnostics.js, core/frame-rate-overlay.js·gpu-* | 도구별 호스트와 게임 콘텐츠 분류 완료. 각각 독립 하위 카드로 소비자 전환 | 실제 등록 진입점별 로딩/종료·진단·표시·production 제외 | V36a, V30x, V31 |
| V37 전체 게임 무표현 실행 | tools/acceptance·tests, 게임 실행기 테스트 조립 | 작은 proof 외에 실제 맵 레코드·전체 AI·미션·투척·루팅·저장/재개 경로를 Node에서 실행. 브라우저와 동일 입력 계약 사용 | 실제 기록 공간/시간/물리 응답 재생 및 브라우저 교차 비교. 재생 시험을 백엔드 동등성으로 과장하지 않음 | V34, V35 |
| V38 경계 폐쇄/수용 | 전체 파일 장부·경계 검사, API/계약/이식/상태 문서, tools/check 연결 | 숫자 목표 충족, 미할당 파일/숨은 구현 객체 참조/임시 호환 경로 0. 제품과 도구의 소유·실행·해제 문서화 | G 전부·경계·맵·저장·표시·수명·Node/브라우저·실패 전달 | 모든 앞 카드 |

V36b는 lab·스튜디오·진단을 한 diff로 합치지 않고 진입점별로 리뷰한다.
V37도 이동/AI, 전투/물리, 미션/저장 세 경로를 순차 카드로 닫는다.
최종 수용은 벙커와 다섯 레이드, 등록된 도구 진입점을 빠짐없이 확인한다.
check의 각 신규 단계가 실패하면 최종 exit가 실패하고 production 복원이 실행되는지도
별도 임시 사본에서 검증한다. 관측 자료 exporter는 맵마다 오류를 수집해 앞 맵 오류 누락을 막는다.
기존 자료의 실패 전달 미실행 기록을 자동으로 완료 처리하지 않는다.

반복 출격 수용에는 상태 §44의 지하실 안정 기록과 제재소 힙 증가 미조사 기록을 구분한다.
새 누적 누수가 없어야 하며, 남은 증가를 기존 문제라고 단정하지 말고 같은 기준선과 비교한다.
다른 엔진에서의 셰이더/외형 재구현까지 완료했다는 주장은 이 수용 결과에 포함하지 않는다.

## 10. 의존 순서와 중간 목표

1. V00→V01에서 기준선과 전수 장부를 고정한다. D1·D2·D3은 관련 구현 시작 전에 결정한다.
2. V02–V13에서 호스트·공간·입력·포즈의 실제 서비스 경계를 만든다.
3. V14–V22에서 전체 AI/전투/물리를 연결한다. V23–V27은 자기 선행 카드 뒤에 진행한다.
4. V28과 맵별 V29, 외형 V30/V31, 가시성 V32, 동적 연출 V33을 각각 닫는다.
5. V34–V38에서 전체 조립·도구까지 분류하고 Node 실행과 제품 수용을 마친다.

표의 선행 관계가 번호 순서보다 우선한다. 같은 파일·소비자를 수정하는 카드는 순차 진행한다.
중간 목표는 (1) 전수 분류 100%, (2) 게임 실행 경로 T/R/B=0,
(3) 콘텐츠 생성 경로 T/R/B=0, (4) 제품·도구 전체 허용 경계 밖 T/R/B=0이다.
각 단계에서 분모와 미완료 파일 목록을 남긴다. 전체 import 수 감소율을 완료율로 사용하지 않는다.

## 11. 열린 결정

**확정 (2026-10-31, 사용자):** D1–D5 모두 추천안(A; D3은 A 필수·B 추가 목표)으로 정했다.

아래는 코드가 정해 주지 않는 프로젝트 선택과 당시 검토한 선택지다.

| 결정 | 선택지 | 추천과 영향 | 결정 시점 |
|---|---|---|---|
| D1 물리적 배치와 재사용 단위 | A 같은 저장소 안 기반/게임/어댑터/호스트 경계 / B 별도 엔진 패키지와 버전·배포 | **A**. 먼저 실제 경계를 검사하고 이후 패키지화. B는 공개 API·의존 배포 정책까지 추가 범위가 됨. 게임 표현 바인딩은 어느 쪽에서도 범용 엔진과 분리 | V01 장부 뒤, 경로 이동 전 |
| D2 맵/시각 콘텐츠 형식 | A 순수 JS 생성 함수+값 명세 / B 전부 직렬화 데이터+별도 연산 스키마 | **A**. 현 함수 클로저·난수 순서·동적 수리를 보존하기 쉽다. B는 height/enabled 등을 나타낼 스키마와 평가기를 추가해야 하며 기존 exporter JSON만으로 대체 불가 | V28 전 |
| D3 무표현 실행의 물리 보장 | A 실제 공간 데이터와 기록 물리 응답으로 전체 게임 계약 검증, 실제 Rapier는 브라우저 검증 / B Node에서도 동일 Rapier를 실행해 통합 검증 추가 | **A를 필수, B를 추가 목표**. A도 게임 전체 규칙 실행을 요구한다. B는 Node 로딩/초기화·수치 동일성을 별도 검증하는 추가 카드가 필요하며 현재 확인된 지원으로 단정하지 않음 | V20/V37 명세 전 |
| D4 재사용 범위 | A 게임 규칙은 REEDLINE 소유, 범용 기반/구현만 엔진 / B 탄도·인벤토리·AI까지 범용 엔진 상품으로 일반화 | **A**. 현재 ITEMS·ARCHETYPES·세션·임무 정책을 억지 설정 API로 바꾸지 않는다. B는 다중 게임 요구사항과 API 설계가 추가로 필요 | V01 전 |
| D5 두 번째 실행 백엔드 | A Three/WebGL·DOM·Rapier 유지하며 계약과 기록 어댑터로 분리 검증 / B Godot/Unity 등 실제 두 번째 구현도 완료 조건 | **A**. v2 범위와 동작 보존을 잇는다. B 선택 시 엔진 선정·에셋/셰이더 재구현·교차 수용을 별도 계획으로 추가 | 구현 착수 전 |

## 12. 작성 시 확인과 미실행

현재 HEAD와 깨끗한 작업 트리, 지정 문서, 실제 import/소비자와 테스트 실행기를 읽었다.
잔여 보고의 전수 집계를 읽기 전용으로 재실행하여 272/114/1/55/46/70을 확인했다.
코드 근거의 주요 입구는 WorldQuery의 생성/문 등록, SightQuery 지붕 조회,
Navigation/advancePaths의 시간 예산, createHitPoseSource의 노드 샘플,
WeaponRuntime의 모델 조작, MissionRuntime의 출구/다리 처리,
RaidInventory 저장 복원, TraversalMode의 초기화/update, main의 준비/취소 경로다.
계획 문서만 작성했으므로 빌드·게임 테스트·새 수용 시험은 실행하지 않았다.
이 문서의 카드 완료 표시는 모두 미착수다.
