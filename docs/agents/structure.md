# 코드 구조

2026-12-29부터 이 프로젝트는 협동 3인칭 전용이다. `content/games/shoulder.js`가 실행 규칙과 시작 장비를 정한다. 들판은 `content/maps/mapgen`에서 만들고 `view/world/map-field.js`에서 그린다. `rules/game/move-command.js`의 입력을 갑판, 야외, 협동 예측이 공유한다. `rules/inventory/session.js`가 소지품과 출격을 관리한다. 개발 도구는 공개 빌드에 포함하지 않는다.

## 지금 수정할 곳

- `dist/js/content`는 데이터와 맵 생성, `rules`는 시뮬레이션과 판정, `view`는 화면과 음향, `engine`은 게임에 독립적인 서비스를 맡는다. [기능별 진입점](features.md)과 [작업 규칙](rules.md)을 따른다.
- `tools/tests`는 동작 계약, `tools/headless`는 브라우저 관찰, `server/signal`은 방 연결을 다룬다. [실행 명령](commands.md)과 [협동 서버](../../server/signal/README.md)를 확인한다.
- 분리 과정은 [변경한 파일](#2026-12-29에-나눈-파일과-이유)에 남겼다. 아래 옛 구조는 해당 함수가 남아 있는지 확인한 뒤 참고한다.

## 분리 전 구조와 프레임 순서 기록

[AGENTS.md](../../AGENTS.md) 목차에서 연결. 기능별 위치는 [features.md](features.md), 공용 함수 사용법은 [ENGINE_API.md](../ENGINE_API.md).

```
dist/js/
  main.js            진입점: 세션, 맵 팩토리, 출격, 메인 루프(simClock.dt)
  engine/            게임 의미 없는 렌더·물리·충돌·수학·입력·공용 UI 부품
                     core/, render/, world/geometry/, lib/, input/, ui/, audio/, platform/
  rules/             게임 판정·상태·실행 순서: actors/, ai/, campaign/, combat/,
                     game/, inventory/session/, simulation/, settings/, world/, editor/
  view/              게임의 3D 표시·음향·외형·맵 생성 연결:
                     actors/, ai/, audio/, campaign/, combat/, core/, game/, fx/, world/
  ui/                게임 HUD·메뉴·인벤토리·대화 테마: audio/, combat/, core/,
                     game/, inventory/, story/
  content/           값·목록·배치·팩 선택/병합: actors/, ai/, audio/, campaign/,
                     combat/, fx/, game/, inventory/, maps/, settings/, simulation/, story/, world/
  tools/             개발·편집·검수·계측: dev/, editor/, game/, lab/, simulation/, world/
                     저장소 루트 tools/와 구별한다.
  game/vision-depth.js  이번 이동 표에서 제외한 기존 파일
  rules/settings/settings.js   플레이어 옵션 저장 스키마·변환·게임 키 연결
  content/settings/settings.js ACTIONS·옵션 목록·기본값
  engine/core/settings.js     저장·변경 구독·물리키·배율 처리
  ui/game/game-menu.js  Esc 메뉴 카드 + 옵션 화면(레이드 pause-menu, 벙커 공용)
  view/game/ambient-field.js  충돌 기록으로 굽는 AO: 맵 로드 때 위에서 본 가려짐 지도(4칸/m,
                     가려짐+바닥 높이)를 CPU로 계산, 셰이더는 픽셀당 1회 읽기. GTAO(화면 공간)
                     대비 16ms → 측정 오차 수준. 옵션 "주변 차폐(AO)"
  engine/render/actors/outline.js  캐릭터 외곽선(엔드필드식 인버티드 헐): 뒷면만, 부드러운 노멀 방향으로 화면
                     픽셀 단위 확장, 본체 색을 어둡게. 강체 조각은 2.5cm 정점 클러스터링한
                     단순 헐(적 1명 17.9만 → 1.05만 정점). 옵션 "외곽선"
  engine/core/skinned-merge.js  적(오리) 조각 ~50개를 재질별 SkinnedMesh로 합침. 조각은 숨긴 채 뼈로
                     남아 포즈를 그대로 따름(가중치 1). 적 1명 = 뼈대 1개, 같은 생김새는
                     지오메트리 공유. 적 10명: 드로우콜 ~1,000 → ~210
  engine/core/static-batch.js  고정 월드를 BatchedMesh로(Unity 6 GPU Resident Drawer와 같은 발상):
                     레이드 시스템이 개별 메시를 다 읽은 뒤, 고정·보이는 말단 메시를 셰이더
                     모양(색 제외)별 BatchedMesh 인스턴스로 옮김. 색은 인스턴스 색, 컬링은 평평한
                     인스턴스 목록. 지붕·문·전리품·움직이는 것(matrixAutoUpdate)은 그대로.
                     제재소 623메시 → 52배치, 마당 드로우 519 → 284, 메인 스레드 −1.35ms
  engine/core/shadow-cache.js  정적 그림자 캐시: 고정 그림자 물체를 한 그룹에 모아 그림자 상자 1.5배 넓이의
                     캐시 맵에 따로 굽고(해가 1° 움직이거나 플레이어가 캐시 끝에 가까워질 때만),
                     매 프레임 그림자 패스는 캐시를 한 번에 복사(깊이 포함)한 뒤 움직이는 것만 그림.
                     굽기 1회 ~0.8ms, 메인 스레드 −0.8~1ms. 해 경로는 RenderSystem.setSunHour
  engine/core/tags.js       태그·이름 색인(Unity CompareTag / Godot 그룹). 맵마다 WorldQuery.tags:
                     충돌 기록은 kind로(wall, crate, tree…), door(+locked), building(+type,
                     이름), exit, station, enemy(+역할, 이름). 렌더 메시가 아니라 게임 물체에
                     붙인다(정적 배칭이 메시를 합침). hasTag/findByTag/findByName, 개발 API
                     reedline.find(tag) / named(name)
content/games/       한 엔진의 세 게임: 은신처(익스트랙션, 덕코프 규칙·탑다운), 들판 작전(field.js: 헬다이버즈 1 규칙·탑다운·시작 장비), 3인칭 작전(shoulder.js: 들판 작전 + 3인칭 시점·자기 총 배율).
                     맵은 base-pack의 `game`으로 자기 게임을 적는다. 규칙은 어디서나 `rulesOf(map)`으로 읽는다
                     (게임 규칙 + 맵이 정한 값). 들판 출격은 rules/simulation/kit-session.js의 새 세션, 저장을 건드리지 않음.
                     출격 준비: ui/game/ready-room.js(화면), view/game/ready-flow.js(방·장비), ready-stage.js(카드의 캐릭터),
                     rules/simulation/loadout.js(고른 장비 값·방에 담는 코드)
                     view/game/title-flow.js: 시작 화면에서 게임 고르기, 돌아가기
dist/maps/           JSON 맵 문서(지하실, 버터의 집 등 방 맵)
tools/tests/         Node 단위 테스트   tools/headless/  하네스·스모크·시나리오
tools/bench/         WebGL/WebGPU/Godot 렌더 벤치
```

프레임 순서(`rules/game/traversal-runtime.js` update): 미션 → 인벤토리 → 카메라 → 조준 → 플레이어 이동 →
시야 → AI → 전투 → **lifecycle.tick**(수류탄 등 엔진 객체) → 가시성 → 입력 정리.
새 게임 객체는 가능하면 `traversal.lifecycle.add(obj)`로 생명주기에 넣는다.

## 2026-12-29에 나눈 파일과 이유

| 파일 | 기존 코드와 경계 |
|---|---|
| `content/maps/mapgen/field-climate.js` | 옛 시험 맵이 가진 날씨와 레이더 값만 현 생성기에 남겼다. 지운 맵을 불러올 필요가 없다. |
| `rules/ai/barracks.js` | 기존 증원 배치와 호스트 병력 목록을 쓴다. 투하와 달리 한 문에서 한 명씩 나오며 중단된 순번을 보존해야 한다. |
| `view/world/geometry/field-cladding.js` | 기존 건물 부품을 재사용한다. 문과 날아가는 판재는 고정 배경과 별도로 움직여야 한다. |
| `view/world/geometry/factory-hall.js` | 큰 공장의 지붕 채광창·하역구와 소형 숙소의 부재 배치가 다르다. 공통 판재와 색상은 같은 것을 쓴다. |
| `tools/rig/r41_glb.py` | 장비와 병사 패커에서 GLB 읽기, 감면, 맵 패킹을 한 번만 구현한다. |
| `tools/headless/tps-controls.mjs` | 삭제한 모드 선택 단계 대신 단일 갑판·장비·강하 순서를 모든 브라우저 측정에서 공유한다. |
| `tools/headless/tps-play.mjs` | 물리와 입력 단위 검사로는 갑판에서 실제 키를 눌러 출격하고 지도 커서를 움직였는지 알 수 없다. |
| `tools/tests/coop-truck.test.mjs` | 수송 판정 검사에 포함되지 않는 호스트와 손님의 차량·결산 동기화를 다룬다. |
| `tools/tests/field-barracks.test.mjs` | 경보와 다른 문 출동의 중단, 횟수, 접근 거리와 상한 예외를 검사한다. |
| `tools/tests/mortar-rig.test.mjs` | 삭제한 모드의 시험 장면 없이 기존 박격포의 리그·급탄·반동 검사를 유지한다. |
| `tools/tests/r41-equipment.test.mjs` | 얼굴 검사만으로 잡을 수 없는 손·총구·방패와 예비 병력의 실제 장비를 대조한다. |

`design/r41/`는 재가공할 원본이다. 출력 모델과 외장 텍스처의 출처는 [에셋 장부](../asset-sources.md)에 있다. HTML·CSS·번들·워커·라이선스 목록은 빌드 산출물이다.
