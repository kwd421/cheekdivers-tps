# A안 — 시뮬레이션 Worker 분리 명세 (2026-11-17)

## 1. 왜 하는가

한 프레임의 일이 메인 스레드 하나에 몰려 있다. 2026-11-17에 잰 장면은 「마른 고원 중계소」, 1920×1080, 그림자 끔이고, 화면 안 적 30명이 싸우는 상태다.

- 메인 스레드가 쉬는 시간은 0.2%다. 한 프레임은 약 12 ms다.
- 그리기 4.5 ms와 브라우저 내부(드라이버) 1.4 ms가 시뮬레이션 약 6 ms와 순서대로 돈다.
- 시뮬레이션에서는 적 AI가 2.7 ms(이 중 화면 자세 1.35 ms), 전투가 1.2 ms를 쓴다.
- 시야 시스템을 꺼도 빨라지지 않았다. 병목은 그래픽이 아니라 한 코어다.

목표는 다음과 같다.
- 시뮬레이션(적 AI·이동·길찾기·청각·시야 판정, 사격·탄도·피격, 수류탄)을 Worker로 옮긴다.
- 메인 스레드에는 그리기·HUD·입력만 남긴다.
- 기대값: 메인 약 6~7 ms와 Worker 약 4 ms가 동시에 돌아, 1080p에서 120 FPS 근처. 추정치다.

## 2. 원칙

1. **엔진은 언제든 옮길 수 있다(사용자 2026-11-17).** 이 작업의 본체는 Worker가 아니라 시뮬레이션을 Three·DOM 없이 돌게 만드는 것이다.
   - W1~W5는 언리얼·고도·유니티로 옮겨도 남는다. 시뮬레이션 상태 스냅샷은 그대로 멀티플레이 복제 상태가 된다.
   - W6~W7(Worker 연결, 공유 메모리)은 브라우저 어댑터다. 옮기면 버린다. 그래서 얇게 만든다.
2. 단계마다 같은 스레드 안에서 먼저 동일성을 확인하고, 그 다음에 Worker로 보낸다. E1a의 `step()` 동일성 규칙을 그대로 쓴다. 불일치는 차단 조건이다.
3. Worker가 없는 경로도 계속 돈다.
   - 메인 스레드 실행: 저사양, 디버그, `?raid … &dev` 도구용.
   - Node 실행: 테스트용.
4. 규칙 코드는 SOLID 규칙(`docs/agents/rules.md`)을 따른다. 시뮬레이션은 화면을 모른다. 화면은 스냅샷과 이벤트만 읽는다.

## 3. 지금 시뮬레이션이 화면에 기대는 곳 (2026-11-17 코드 조사)

| # | 어디 | 무엇 | 바꿀 것 |
|---|---|---|---|
| 1 | `engine/hit-pose-source.js` ← `view/actors/courier.js` | 피격 볼륨이 courier 리그 노드(몸통·머리)의 `matrixWorld`를 읽는다. 몸통 위치·기울기는 `setPose`의 숙임·걸음 흔들림·움찔에서 나온다 | W1 |
| 2 | `view/combat/weapon-runtime.js` fire·`enemy-fire-view.js` muzzle (`rules/ai/firing-geometry.js`는 v106부터 호출 없음, W2에서 삭제) | 적 총구 위치를 화면 무기 노드의 `getWorldPosition`으로 읽는다 → W2: `rules/simulation/weapon-pose.js` 숫자 | W2 |
| 3 | `rules/game/sight.js` | 지붕 가림을 Three `Raycaster`로 화면 지붕 메시에 쏴서 판정한다 | W3 |
| 4 | `rules/game/sight.js`, `rules/game/traversal.js` | 플레이어·적 위치를 `actor.root.position`(Three 객체)에서 읽는다 | W4 |
| 5 | `rules/ai/enemy.js`, `rules/ai/system.js` | 규칙이 화면 메서드를 직접 부른다: `view.pose`, `mirror`, `mirrorYaw`, `visible`, `register`, `grave`, `labels`, `updateCues`, `audio`, `whistle` 등 약 20종 | W4 |
| 6 | 맵 데이터 | 충돌 기록·높이 격자·바닥면·문 상태·길찾기 격자가 맵 생성 때 Three 장면과 함께 만들어진다 | W5 |

이미 엔진에서 떨어진 부분도 있다. E 카드에서 `simulation/` 아래 순수 규칙으로 뺐다.
- 피해·탄약·스태미나·임무
- 적 위치 원본(EnemyMotion, E8h)
- 판단 주기
- 수류탄·연소 규칙

## 4. 카드

카드 하나는 리뷰 한 번과 검증 한 번으로 끝나는 크기다. 앞 카드가 끝나야 다음으로 간다. W2와 W3은 서로 독립이라 함께 진행해도 된다.

| 카드 | 내용 | 완료 조건 | 크기 |
|---|---|---|---|
| W0 | 측정 장면을 도구로 만든다. 「적 30명 화면 안, 싸우는 중」 헤드리스 시나리오(`tools/headless`)를 두고, 프로파일 표본으로 항목별 메인 스레드 비중을 출력한다. 프레임 시간은 같은 조건에서도 9.4~16.4 ms로 흔들리므로 비중으로 비교한다 | 같은 빌드를 두 번 재서 항목별 비중 차이 ±1%p 안 | Claude 1~2시간 |
| W1 | **판정 포즈 숫자화.** 피격 볼륨의 위치를 화면 노드 대신 숫자로 계산한다. 입력은 루트 위치·방향, 자세 이름·위상, 숙임·움찔·걸음 보폭이다. 지금 `courier.setPose`가 몸통·머리에 주는 값과 같은 식을 `simulation/`에 둔다. `hit-pose-source`는 이 숫자를 읽는다 | 정지·걷기·숙임·움찔·구르기·쓰러짐 표본에서 새 볼륨 행렬이 현재 값과 1e-5 안. 명중·헤드 판정 골든 동일 | Sol 2회, 4~6시간 |
| W2 | **총구 위치 숫자화.** 무기 마운트 오프셋(무기 종류별 데이터)과 W1의 몸통 자세로 총구를 계산한다 | 적 사격 골든(총구·탄도) 동일 | Sol 1회, 2~3시간 |
| W3 | **지붕 판정 데이터화.** 지붕 메시 대신 맵 데이터의 지붕 기록(상자·다각형·높이)에 광선을 쏜다. 같은 판정을 W5의 공간 조회 계약에 둔다 | 모든 실내 맵에서 격자 표본 시야 판정이 현재와 같음 | Sol 1회, 2~4시간 |
| W4 | **스냅샷과 이벤트로 바꾸기 (같은 스레드).** 규칙이 화면을 직접 부르는 대신, 프레임마다 두 가지를 낸다. 스냅샷: 적·플레이어 위치, 방향, 자세 입력, 상태, 체력. 이벤트 목록: 등록, 사격, 피격, 쓰러짐, 소리, 말풍선, 무덤. 화면은 이것만 읽는다. 위치 원본에서 `root.position`을 없앤다 | 규칙 폴더에서 `view.` 직접 호출 0, `root.position` 읽기 0(경계 검사기에 등록). 수용 시험·골든 전체 동일 | Sol 3~4회(묶음별), 8~12시간 |
| W5 | **월드 데이터 직렬화.** 충돌 기록, 높이 격자, 바닥면, 문, 길찾기 격자를 레이드 시작 때 한 번 숫자 배열로 만든다. 바뀌는 것(문 열림, 부서짐, 수류탄)은 이벤트로 보낸다. Rapier(수류탄 물리)는 Worker 안에서 따로 만든다 | 직렬화 후 다시 읽은 공간 조회가 모든 맵 표본에서 원본과 같음 | Sol 2회, 4~6시간 |
| W6 | **Worker 연결 (브라우저 어댑터).** W4의 시뮬레이션 루프를 Worker에서 돌린다. 메인→Worker: 입력 명령과 화면 크기. Worker→메인: 스냅샷(transferable 배열)과 이벤트. 시뮬레이션은 화면보다 한 프레임 앞서 돈다. 렌더 N은 시뮬레이션 N-1을 그린다. 개발 도구 `window.__reedlineRaid`는 대리 객체로 바꾼다 | 메인 경로와 Worker 경로의 이벤트 순서·결과가 같은 입력에서 같음. 입력 지연 증가 1프레임 이하. W0 장면에서 메인 비중이 그리기·HUD만 남음 | Claude 직접(앱 조립부), 6~10시간 |
| W7 | (선택) **공유 메모리.** W6에서 스냅샷 전달 비용이 0.3 ms를 넘을 때만 한다. `SharedArrayBuffer`와 이중 버퍼를 쓴다. 배포 헤더에 `Cross-Origin-Embedder-Policy: require-corp`를 추가한다(COOP는 이미 있음). Netlify·자체 서버·itch.io도 헤더만 같으면 된다 | 전달 비용 0.1 ms 이하 | Claude 2~3시간 |

합계는 Sol 9~11회, Claude 10~16시간 정도로 본다. 실제 크기는 W1·W4 명세를 쓸 때 다시 잰다.

### W5 결과 (2026-11-17)

- 직렬화: `rules/simulation/world-data.js` `serializeWorld(query, query.map)` → `{ header, buffers, transfer }`. 읽기: `rules/simulation/world-load.js` `loadWorld(data, WORLD_RECIPES)` → Three 없는 `WorldQueryRules`. 배치(블록별 Float64 숫자 + Int32 문자열·플래그, 나머지 키는 header extras)는 world-data.js 머리 주석에 있다.
- 지형(`height`·`waterAt`·`walkable`)과 바닥면 `heightFn`은 격자로 굽지 않는다. 맵의 해석식(강 곡선, 항만 해안, 계단식 경계)은 격자로 1e-5를 맞출 수 없어서, 함수를 만든 공장 이름과 인자를 데이터로 싣는다(`engine/world/recipes.js`, 목록 `content/maps/world-recipes.js`). 문서 높이 격자 값은 Float64 blob으로 간다.
- 길찾기 격자는 저장된 것이 없다. `Navigation`이 요청마다 `canStand`·`floorAt`을 표본한다. 읽은 세계에 `new Navigation(world)`를 그대로 쓴다.
- 증명: `tools/headless/world-data-parity.mjs`(맵 15개, 맵당 약 2,000점 × floorAt·canStand·resolveMove·nearby·overlap·circlecast·traceSolid·trace·소리·findStandable, 길 24개). 최대 오차 0. 지붕 메시는 아직 데이터가 아니라 양쪽 다 지붕 없이 비교한다(W3).
- 빠진 것: cover 기록의 `object`(화면 메시 참조, header `dropped`에 개수), 태그(건물·출구·스테이션 화면 객체), 차량 상태 목록(`query.vehicles`, 차량 규칙 기록; 상자는 dynamic에 있음).
- 레이드 중 바뀌는 것(W6이 이벤트로 보낼 것, 아직 연결하지 않음):
  | 이벤트 | 바꾸는 값 | 일어나는 곳 |
  |---|---|---|
  | 문 열림·닫힘 | `door.open`, `door.swing` | `rules/game/world-query-rules.js` `interactDoor` ← `rules/ai/enemy.js:227`(적), `rules/game/traversal-runtime.js:114`(플레이어) |
  | 문 잠금 해제 | `door.locked = false` | `rules/game/traversal-runtime.js:111` |
  | 문짝 자세 | `door.progress`, 문짝 기록 x·z·minY·maxY·angle | `traversal-runtime.js:122` `updateDoors` → `world-query-rules.js` `updateDoor` → `view/game/world-query.js` `poseLeaf`(Three 행렬) |
  | 엄폐물 부서짐·복구 | 기록 `disabled`, `hp`, `respawnIn`, `staticRevision` | `rules/combat/cover.js` `damage`(115~122), `update`(46~49) |
  | 차량 상자 이동 | dynamic 기록 x·z·minY·maxY·angle | `rules/game/vehicle-runtime.js:33,52` → `view/game/world-query.js` `poseVehicle` |
  | 차량 상자 성질 | `trigger`, `disabled`, `hp` | `rules/game/vehicle-touch.js:19`, `rules/game/vehicle-drive.js:59,66,205` |
  | 다리 수리 | 수리 다리 바닥면 켜짐(`surfaceStates`), 난간 기록 추가 | `rules/campaign/mission-runtime.js:31~32` |
- Rapier(수류탄): 직렬화하지 않는다. `engine/physics.js` `PhysicsWorld({ records, moving, map: { width, depth, height } })`가 `records` 상자, `map.height`를 1 m 간격으로 표본한 높이장, `moving`(=dynamic) 운동학 상자로 만든다(`rules/combat/grenades.js:46`). W6은 Worker 안에서 읽은 세계의 `records`·`dynamic`·`space`로 같은 호출을 하면 된다.

## 5. 계약 (W4에서 정하고 `docs/engine-contracts.md`에 추가)

- **스냅샷:** 행위자 하나당 고정 길이 숫자 묶음이다. 위치 3, 방향 1, 자세 입력(이름 번호, 위상, 숙임, 움찔, 보폭, 걷기 방향 2), 상태 번호, 체력, 보임 여부. 배열 순서는 행위자 번호 순서다. 행위자가 생기거나 없어지는 일은 이벤트로 알린다.
- **이벤트:** `{ type, actor, …값 }` 목록이다. 한 프레임 안의 순서는 지금 규칙이 화면을 부르던 순서와 같다. 화면은 이벤트를 받은 순서대로만 처리한다.
- **입력 명령:** 지금 `input` 객체에서 시뮬레이션이 읽는 값만 담는다. 이동 키, 조준점(월드 좌표), 버튼, 휠, 상호작용이다. 화면 좌표를 월드 좌표로 바꾸는 일은 메인이 한다.
- **시간과 난수:** 고정 `dt`와 시드 난수열은 시뮬레이션 쪽에만 둔다. 화면 연출 난수는 따로 쓴다.

## 6. 위험과 대응

- **입력 지연 1프레임:** 120 FPS에서 8 ms다. 조준선·크로스헤어는 메인이 그리므로 지연이 없다. 발사 판정만 한 프레임 늦는다. W6 완료 조건으로 잰다.
- **"보이는 걸 맞힌다":** 렌더 N이 시뮬레이션 N-1을 그리므로, 피격 판정은 같은 N-1 포즈로 한다(W1 숫자 포즈). 화면과 판정이 어긋나지 않는다.
- **디버깅:** 메인 스레드 실행 경로를 기본 개발 경로로 남긴다(원칙 3).
- **할당·GC:** 스냅샷 배열은 다시 쓰고, 이벤트 객체는 풀에서 꺼낸다.
- **AI 자세 계산:** 화면 자세(1.35 ms, 2026-11-17 자세 갱신 빈도 제한 뒤 약 0.9 ms)는 메인에 남는다. 이건 화면 일이다. W1 뒤 판정에는 쓰이지 않는다.

## 7. 하지 않는 것

- 렌더 Worker(OffscreenCanvas). 옮기면 전부 버리는 작업이다. 다시 볼 때는 W6 뒤에 잰다.
- AI 코드를 C++이나 WebAssembly로 바꾸는 것. 2026-11-17 측정에서 순수 AI 계산은 약 0.8 ms라 얻는 게 작다.
- 멀티플레이 네트워크 자체. 다만 W4의 스냅샷·이벤트·입력 명령 형식은 그대로 네트워크 복제 형식으로 쓸 수 있게 정한다.

### W4c 결과와 다인 규칙 결정 지점

- 스냅샷은 Float64 24칸/행, 플레이어 다음 적, 각 id 순서다. 상세 배치는
  `engine-contracts.md` W4c와 `ACTOR_ROW`에 있다. add/remove만 헤더·버퍼를 교체하고
  프레임 fill은 할당하지 않는다. 기존 중간 사건 경계를 유지하며 화면은 스냅샷을 읽는다.
- players 배열과 `{player: index, ...}` 입력 레코드를 연결했다. 메인이 GameInput과
  화면 조준을 수집하고 규칙은 독립 레코드만 소비한다. 구르기·좌석·보행/포즈 phase도 보존한다.
- **다인 규칙은 미정:** `AISystem.selectPlayer`의 대상 우선순위/전환·탈락한 대상 처리,
  공유 미션·탈출/채널을 개인별로 할지 여부, 실내 정지/소리 보류를 누구 기준으로 할지,
  각 플레이어의 전투·인벤토리·세션 소유권을 결정해야 한다. 기본 대상은 기존 첫 행을
  유지하며 가까운 사람 선택 같은 새 전투 규칙을 만들지 않았다. localPlayerIndex는 표시/입력용이다.
- 화면 광선→월드 beam 대조: 직교/원근 2,000표본, 최대 월드 오차 8.26e-11 m 이하.
  부동소수점 연산 순서 차이이며 별도 보정·골든 갱신 없이 수용한다.

- 성능(실제 GPU, 1920×1080, scale 1, runs 2): 초기 9b2a3023 소스로 만든 개발 번들을
  이 worktree 안에 보관한 뒤 최종 개발 번들과 `game.js`만 교대로 적용하여 연속 측정했다.
  다른 검증 브라우저 작업은 동시에 돌리지 않았다. 명령은
  `node build.mjs --dev-api`, `node tools/headless/perf-crowd.mjs --res 1920x1080 --scale 1 --runs 2`.

  | 지표 | 9b2a3023 | W4c |
  |---|---:|---:|
  | FPS (각 실행) | 92.045 / 89.014 | 88.750 / 88.393 |
  | 시뮬레이션 평균 busy 비중 | 51.262% | 51.590% |
  | AI 평균 busy 비중 | 12.330% | 12.357% |
  | GC 평균 busy 비중 | 0.399% | 0.391% |

  시뮬레이션 +0.328%p, AI +0.027%p로 기준 실행 간 비중 변동 안이다.
  평균 FPS는 90.53→88.57(-2.16%); 기준 두 실행의 차이 3.03 FPS보다 작다.
  W0 원칙대로 비중을 주 지표로 보며 유의한 성능 저하는 관측하지 않았다.
  최종 경로는 사건마다 변한 열만 쓰고 프레임 끝에 전체 행을 채운다.

- 최종 검증: `node tools/check.mjs --headless` 전체 통과(린트·단위/골든·시나리오·
  브라우저/Node 수용 기록·맵 지문·지붕 1,265,040광선·월드 데이터·셰이더 예열·UI).
  판정 포즈 14,220회 최대 오차 8.88e-16, 총구 80,796회 최대 오차 2.66e-15.

## W6a 결과 (2026-11-18)

- 공용 `createSimulation`과 Node 전용 조립, 데이터/입력 계약은 [simulation-assembly.md](simulation-assembly.md).
- 제재소/지하실 각 600프레임: ordered event types 동일, snapshot 최대 오차 9.44e-16 (허용 1e-6).
- 두 맵 모두 걷기·조준·발사·재장전·앉기·구르기, 추가 인벤토리 조작 및 Rapier 폭발 검증.
- 1920×1080/scale 1/적 30/각 2회: c20de3fc 89.057/86.829 FPS → W6a 87.392/89.489 FPS.
  simulation 평균 busy 51.842% → 51.138%, AI 12.561% → 12.030%, GC 0.390% → 0.379%.
  [원시 측정](w6a-perf-results.json). 전체 FPS 차이는 기준 실행 간 변동 안이며 성능 저하 없음.
- 경로 탐색은 벽시계 대신 결정적 작업량을 쓴다. 이전 실행의 완료 프레임 재현은 약속하지 않는다.
  W6b는 준비 완료·고정 dt·입력 레코드·재사용 출력 버퍼/이벤트 순서를 지킨다. Worker는 추가하지 않았다.
- 검증: `node tools/check.mjs --headless --jobs 2` 전체 통과. 기본 병렬 4개 실행의 Chrome CDP/로드 타임아웃은 동시 실행 수를 낮춰 재검증했다.

## W6b 결과 (2026-11-18)

- `?simworker` 또는 그래픽 설정의 시뮬레이션 분리로 다음 출격부터 선택한다.
  기본 메인 경로는 그대로다. 모듈 Worker가 W5 세계와 Rapier를 만들고 규칙을 실행한다.
  메인은 표시용 미러, HUD/UI, 입력 수집을 맡는다. 계약은 [simulation-assembly.md](simulation-assembly.md#w6b-worker-transport).
- 전송 스냅샷은 두 ArrayBuffer를 교대로 사용한다. 규칙의 원본은 detach하지 않는다.
  사건은 고정 tick 사이에서도 순서대로 모두 전달·소비한다. SharedArrayBuffer/COEP는 추가하지 않았다.
- 실제 GPU, field-mission 적 30명, 1920×1080, scale 1, 각 8초·2회.
  한 개발 빌드에서 메인 2회 → Worker 2회를 다른 GPU 검사 없이 연속 실행했다.
  명령: `node tools/headless/perf-crowd.mjs --res 1920x1080 --scale 1 --runs 2 --seconds 8`
  및 같은 명령에 `--worker`. [원시 측정](w6b-perf-results.json).

  | 지표 | 메인 | Worker |
  |---|---:|---:|
  | FPS (1회 / 2회) | 87.207 / 85.462 | 60.345 / 61.607 |
  | 렌더 busy 평균 | 36.858% | 24.056% |
  | 프레임 갱신 함수 busy 평균 | 50.791% | 55.166% |
  | AI busy 평균 | 11.899% | 0% |
  | 전투 busy 평균 | 3.454% | 0% |
  | 2D overlay busy 평균 | 8.369% | 17.431% |
  | GC busy 평균 | 0.340% | 1.625% |
  | Worker 통신+표시 busy 평균 | 0% | 54.313% |
  | 미러 적용 busy 평균 | 0% | 1.886% |
  | Worker step ms/프레임 (1회 / 2회) | — | 4.399 / 4.361 |
  | 스냅샷 복사+전송 ms/프레임 (1회 / 2회) | — | 0.0521 / 0.0529 |
  | 패킷 수신 지연 ms/프레임 (1회 / 2회) | — | 11.815 / 11.634 |
  | 추가 입력→렌더 지연 (평균 / 최대) | 0 | 1 / 1 프레임 |

- busy는 메인 스레드 non-idle 표본 비중이며 하위 행은 상위 행과 겹친다.
  도구의 `simulation` 행은 프레임 갱신 함수 전체다. Worker 모드에서는 규칙 실행이
  아니라 통신·이벤트 표시를 포함한다. step 시간은 1/240초 고정 tick의 프레임별 묶음이다.
- 스냅샷 비용은 사본 채우기와 transferable postMessage 호출의 송신 비용이다.
  별도 수신 지연은 표시 상태 직렬화와 메시지 큐 대기도 포함한다. 두 수치를 혼동하지 않는다.
  입력 지연은 요청/표시 frame ID로 측정했으며 물리적 입력 장치·모니터 지연은 측정하지 않았다.
- 평균 FPS는 약 29.4% 감소했다. 규칙은 Worker로 옮겨졌지만 모든 고정 tick의 표시 이벤트를
  소비하는 비용이 남아 성능 개선은 없었다. 기본값을 메인으로 유지한다.
- 검증: `node tools/check.mjs --headless` 전체 통과. 제재소·지하실 각 600프레임에서
  실제 Worker와 메인의 스냅샷 및 순서 있는 전체 이벤트 값이 정확히 일치했다.
- 최종 `node tools/headless/smoke-worker.mjs`: sawmill에서 1.502 m 이동, 사격 2회, 명중 1회, 쓰러짐 1회, 콘솔 오류 0건, 최대 추가 지연 1프레임.


## W6b 브리지 수정 (2026-11-18)

- 원인: WorkerFrames가 표시 dt를 1/240초 전체 traversal 여러 번으로 나누고,
  그 모든 tick의 표시 이벤트를 재생했다. 화면 프레임에 규칙/표시 traversal을
  한 번 실행하도록 메인과 맞췄다. 물리 내부의 고정 substep은 그대로다.
  이전 Worker step 4.3ms는 여러 traversal의 합이므로 메인의 한 프레임에서
  그대로 뺄 수 있는 비용이 아니었다.
- `game.feedback`의 전체 캔버스 draw와 그 안의 aim/drawAmmo는 표시 프레임당
  한 번이다. `feedback.update`는 효과 시간을 갱신하는 별도 사건이며 추가 draw가 아니다.
  `hud.update`, `ai.cues`, 위치·방향 갱신도 전체 traversal 반복 때문에 늘던 호출을 없앴다.
- `actor.pose` 소비자는 새 제한을 만들지 않는다. 기존 enemy.poseBody의 60Hz 게이트와
  피격 0.24초·반응·패턴 웅크림의 즉시 갱신 조건을 그대로 사용한다. 이전에는 즉시
  갱신도 240Hz 반복을 탔다. 미러의 숫자 상태 적용은 모델 setPose를 다시 호출하지 않는다.
- 입력/상태/순서 있는 이벤트를 순환 Float64 버퍼의 태그·숫자·변경분으로 보낸다.
  문자열/필드명은 처음 등장할 때만 전달하고, 수신 트리는 재사용한다. onmessage는
  버퍼를 보관하고 표시 프레임에서 한 번 해독·적용한다. 사건 spread push도 없앴다.
  기본 메인 경로는 기존 plain-object 사건을 그대로 쓴다.
- 상태 작성의 프레임별 world/door/vehicle/mission/weapon-pair/sessionFrame 객체 생성과
  미러의 행위자별 임시 객체를 제거했다. 입력은 규칙 소유 레코드로 복사하여 키 소비가
  delta 수신 트리를 변형하지 않는다. 버퍼 증설·새 모양·새 문자열은 필요할 때 할당한다.
- 한계: 브라우저 메시지/transfer 래퍼, typed-array 뷰, iterator 및 기존 규칙·화면의
  할당은 남는다. 양쪽 스레드 전체의 steady-state 무할당 조건을 충족했다고 주장하지 않는다.
- 검증: 실제 Worker 입력/출력 버퍼 왕복으로 제재소·지하실 각각 600프레임을
  60/144/90/40Hz dt로 대조해 스냅샷과 사건 순서·값이 정확히 같았다.
  빠른 프레임의 단발 입력, 배열 축소/재확장, optional 객체/undefined, 수신 객체 재사용도 검사했다.

- 최종 실제 GPU 측정: field-mission 적 30명, 1920×1080, scale 1, 각 8초·2회.
  한 개발 빌드에서 메인 2회 → Worker 2회, 다른 GPU 검사와 겹치지 않게 실행했다.
  명령은 `node tools/headless/perf-crowd.mjs --res 1920x1080 --scale 1 --runs 2 --seconds 8 --top 40`
  및 같은 명령의 `--worker`. [원시 수치·top40·스모크](w6b-bridge-results.json).

| 지표 | 메인 | Worker |
|---|---:|---:|
| FPS (1회 / 2회) | 83.648 / 86.787 | 91.510 / 90.457 |
| 렌더 busy 평균 | 37.425% | 36.942% |
| 프레임 갱신 함수 busy 평균 | 50.182% | 51.309% |
| AI busy 평균 | 11.703% | 0.000% |
| 전투 busy 평균 | 3.343% | 0.000% |
| 2D overlay busy 평균 | 8.461% | 8.652% |
| GC busy 평균 | 0.375% | 0.255% |
| Worker 통신+표시 busy 평균 | 0.000% | 50.443% |
| 미러 적용 busy 평균 | 0.000% | 8.164% |
| Worker step ms/프레임 (1회 / 2회) | — | 2.0866 / 2.0428 |
| 스냅샷 복사+송신 ms/프레임 (1회 / 2회) | — | 0.0423 / 0.0455 |
| 패킷 수신 지연 ms/프레임 (1회 / 2회) | — | 8.6168 / 8.6911 |
| 추가 입력→렌더 지연 (평균 / 최대) | 0 | 1 / 1 프레임 |

- 평균 FPS는 85.218 → 90.983, 6.77% 상승했다.
  두 Worker 실행 모두 두 메인 실행보다 빨랐다. 1000/FPS 기준 프레임 간격은
  11.735 → 10.991ms이며, 순수 메인 CPU 시간 측정과는 구별한다.
- busy 행은 non-idle 표본 비중이며 포함 관계로 겹친다. 원시 top40의 분모는
  도구 그대로 유휴 포함 전체 표본이다. step은 규칙 실행, 전송은 복사+송신,
  수신 지연은 상태 작성·인코딩·큐 대기를 포함한다. 송신 비용은 다음 응답에 실려
  집계 구간의 첫/끝 표본이 한 프레임 어긋난다. 입력 지연은 frame ID 차이다.
- 최종 `node tools/check.mjs --headless`: 전체 통과. 워커 스모크: 1.521m 이동,
  사격 2회·명중 1회·쓰러짐 1회, 콘솔 오류 0건, 최대 추가 지연 1프레임.
  프로덕션 빌드를 복원했고 기본값은 메인이다. README는 수정하지 않았다.

### 남은 임시 경로

자동 승인 검토가 검증된 TEMP 범위의 이전 Chrome 프로필 삭제와
정션 자체만 제거하는 명령을 모두 `blocked by policy`로 거부했다. 추가 사유는 제공되지 않았다.
아래는 이전 실행 23개와 이번 실행 시간대에 남은 프로필, 의존성 정션의 절대 경로다.
정션 대상 `rw-front/node_modules`는 삭제하지 않았다.

```text
C:\Users\Fleurdelys\AppData\Local\Temp\reedline-headless-0EifMw
C:\Users\Fleurdelys\AppData\Local\Temp\reedline-headless-1GJhwz
C:\Users\Fleurdelys\AppData\Local\Temp\reedline-headless-1RrYXJ
C:\Users\Fleurdelys\AppData\Local\Temp\reedline-headless-53cp9J
C:\Users\Fleurdelys\AppData\Local\Temp\reedline-headless-6zOXrT
C:\Users\Fleurdelys\AppData\Local\Temp\reedline-headless-Bfrpg8
C:\Users\Fleurdelys\AppData\Local\Temp\reedline-headless-bGxGEx
C:\Users\Fleurdelys\AppData\Local\Temp\reedline-headless-fqaGvL
C:\Users\Fleurdelys\AppData\Local\Temp\reedline-headless-h95BhY
C:\Users\Fleurdelys\AppData\Local\Temp\reedline-headless-IBdI4u
C:\Users\Fleurdelys\AppData\Local\Temp\reedline-headless-J9ebgF
C:\Users\Fleurdelys\AppData\Local\Temp\reedline-headless-KFXIEL
C:\Users\Fleurdelys\AppData\Local\Temp\reedline-headless-kPZFIT
C:\Users\Fleurdelys\AppData\Local\Temp\reedline-headless-KqkR3C
C:\Users\Fleurdelys\AppData\Local\Temp\reedline-headless-morMCS
C:\Users\Fleurdelys\AppData\Local\Temp\reedline-headless-ovG7bR
C:\Users\Fleurdelys\AppData\Local\Temp\reedline-headless-pKWhz4
C:\Users\Fleurdelys\AppData\Local\Temp\reedline-headless-pNd8dK
C:\Users\Fleurdelys\AppData\Local\Temp\reedline-headless-PqBjPA
C:\Users\Fleurdelys\AppData\Local\Temp\reedline-headless-S552w4
C:\Users\Fleurdelys\AppData\Local\Temp\reedline-headless-SIxfuf
C:\Users\Fleurdelys\AppData\Local\Temp\reedline-headless-uffIsr
C:\Users\Fleurdelys\AppData\Local\Temp\reedline-headless-WYviZu
C:\Users\Fleurdelys\AppData\Local\Temp\reedline-headless-xVylfw
C:\Users\Fleurdelys\AppData\Local\Temp\reedline-headless-y4o5YU
C:\Users\Fleurdelys\AppData\Local\Temp\reedline-headless-YwTqmF
C:\Users\Fleurdelys\AppData\Local\Temp\reedline-headless-Zxxnz6
C:\Users\Fleurdelys\Downloads\rw-w6b\node_modules
```
