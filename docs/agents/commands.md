# TPS 작업 명령

TPS 루트에서 Node 24를 사용한다. 새 사본은 `npm ci`로 준비한다. 개발 서버에 개발 API가 포함된 파일을 사용할 때는 루프백에만 연결한다.

| 목적 | 명령 |
|---|---|
| 작업판과 미반영 변경 | `git status -sb` 및 `git log --oneline -15` |
| 위치·호출자 찾기 | `python3 ~/.codex/skills/cheekdivers/scripts/context.py --repo . 주둔지` 또는 `rg -n "barracks" dist/js tools/tests` |
| 실제 배포 폴더 만들기 | `npm run build` |
| 로컬에서 공개판 열기 | `python3 -m http.server 8733 --bind 127.0.0.1 --directory deploy` |
| 개발용 빌드 | `node build.mjs --dev-api` |
| 개발용 실행 | `python3 -m http.server 8733 --bind 127.0.0.1 --directory dist` 후 `http://localhost:8733/?dev&seed=79` |
| 린트·규칙·테스트·빌드 | `node tools/check.mjs` |
| 실제 브라우저까지 포함 | `node tools/check.mjs --headless` |
| 일반판에서 직접 출격해 강 건너로 연사 | 일반 빌드에서 `node tools/headless/perf-river-play.mjs --out /tmp/live.json`. 주사율 제한 해제는 `--uncapped`, 2배 배율은 `--retina`, 수면을 더 넓게 보려면 `--wide`를 더한다. `--moving`은 수면을 넓게 본 채 옆으로 사격하고 두 차례 시선을 돌린다. `--reference 이전판.json`과 함께 쓰면 양쪽이 살아 있던 구간을 비교한다. [구형 물과 비교](../level-design/water-paint.md#일반판-다시-재기) |
| 이전 출격의 자원과 이모트 휠 | 개발 빌드에서 `node tools/headless/repeat-raids.mjs 45 6`으로 같은 맵을 반복한다. 갑판에서 DOM과 JS 힙, 버퍼 바이트를 보고 들판에서 기하·텍스처·프로그램 개수를 대조한다. [반복 검증](../porting/paint-proof.md#화면-설정을-바꾸고-출격을-반복할-때) |
| 강 건너편의 적 14명과 교전 | 개발 빌드에서 `node tools/headless/perf-river.mjs --fight --out /tmp/bank.json`. 여울에서는 `--wading`을 더한다. 각각 `--uncapped`로도 실행한다. 이전 물은 별도 빌드를 `--dist`로 지정한다. [조건과 한계](../level-design/water-paint.md#강가-실전과-교전-검사) |
| 다른 엔진용 과슈와 강물 | `node tools/porting/export-paint.mjs --out ../paint-check`를 실행한다. 비어 있는 폴더를 고른다. 기본값은 WebGL 2, GLSL 450, Godot이다. [재생·색 수정·네이티브 도구](../porting/paint.md), [검증 범위](../porting/paint-proof.md) |
| 강가와 수면 프레임 비교 | 개발 빌드에서 `node tools/headless/perf-river.mjs --out /tmp/river.json`. 별도 실행에서 `--uncapped --isolate`를 더한다. [측정 조건](../level-design/water-paint.md#수면-최적화-비교) |
| 생활관·강 건너기 | `node --import ./tools/tests/register-assets.mjs --test tools/tests/field-barracks.test.mjs tools/tests/field-water.test.mjs` |
| 차량·협동 인도 | `node --import ./tools/tests/register-assets.mjs --test tools/tests/job-cargo.test.mjs tools/tests/coop-truck.test.mjs` |
| 모델과 장비 | `node --import ./tools/tests/register-assets.mjs --test tools/tests/r41-faces.test.mjs tools/tests/r41-equipment.test.mjs` |
| 다른 엔진에서 대조할 맵 | [같은 번호 내보내기와 재검사](../porting/map-data.md) |

개발 빌드에서는 `node tools/headless/tps-play.mjs`로 갑판에서 출발해 이동과 지도를 확인한다. `node tools/headless/coop.mjs`는 네 명의 쓰러짐과 복귀 동기화를 검사한다. `node tools/headless/draw-batching.mjs --guard`는 기본 장면, 거점, 교전, 폭발 장면의 호출과 객체 생성을 잰다. 프레임 비교 때는 다른 브라우저 검사를 동시에 돌리지 않는다.

브라우저 검사는 빌드 폴더를 공유한다. 전체 검사 중에 빌드를 바꾸지 않는다. 개발 빌드는 배포 폴더를 지운다. 수동 확인이 끝나면 다시 `npm run build`를 실행하고 공개할 파일에는 개발 API와 원본 설계 파일이 없는지 확인한다.

[판정 방법](review.md)에서 확인 범위를 고른다. 도구가 정상 종료했어도 비교 위치나 소리, 손맛은 실제 자료로 확인한다.
