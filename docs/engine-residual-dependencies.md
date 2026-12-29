# 엔진 실증 경로 이후 남은 실행 환경 의존성

작성·코드 확인: 2026-10-31. 기준 HEAD: `b2fb2b5d505122919ab88978d632131afe41be2a`.
**완료 범위는 실증 경로 완료이며, 게임 전체 엔진 중립화 완료가 아니다.**
이 문서는 [실행 계획](engine-execution-plan.md) §1 최종 수용 시험 6번·P11 마지막 항목과
[계획 v2](engine-plan-v2.md)의 E8 잔여 의존 보고를 보완한다. 새 최종 수용 시험 전체 통과 선언은 아니다.

집계 대상은 HEAD의 파일 목록이 아니라 현재 작업 사본의 `dist/js/**/*.js` 전부다.
시작 시 기존 변경: `dist/REEDLINE.html`, `dist/game.js`, `dist/index.html`,
`dist/js/actors/courier-appearance.js`, `actors/outline.js`, `combat/explosion-fx.js`,
`combat/weapon-equipment.js`, `game/occlusion-stencil.js`와 미추적 `core/material-clone.js`
(마지막 여섯 소스 경로의 기준은 `dist/js/`). 이 변경도 읽기 대상에 포함했다.
번들·배포 폴더·외부 패키지 소스·tools는 아래 파일 수에서 제외했다.

## 1. 전수 집계 방법과 결과

`rg`를 먼저 시도했으나 이 환경에는 설치되어 있지 않아 Node의 재귀 파일 열거를 사용했다.
단순 문자열 검색 대신 기존 경계 검사와 같은 esbuild 해석 방식을 사용했다.
각 파일을 단독 해석하고 import를 모두 external로 두어 직접 의존만 센다.
주석·문자열·객체 키·지역 변수로 가려진 이름을 전역 사용으로 세지 않는다.
파일당 각 열은 한 번만 증가하며, 최상위 폴더에 하위 폴더까지 합산한다.

- T: `three` 또는 `three/addons/…` import. 같은 파일의 복수 import는 중복하지 않는다.
- R: `@dimforge/rapier…` import.
- B: 아래 명령의 DOM·브라우저 전역 목록 중 자유 참조 또는 `globalThis.name` 참조.
- S: 브라우저에서도 쓰지만 Node에도 있는 실행 환경 API. B와 분리해서 센다.
- B∪S: 두 목록 중 하나라도 사용하는 파일. B+S와 다르다.

| 폴더 | 전체 JS | T | R | B | S | B∪S |
|---|---:|---:|---:|---:|---:|---:|
| `(root)` (`main.js`) | 1 | 0 | 0 | 1 | 1 | 1 |
| actors | 23 | 21 | 0 | 2 | 4 | 6 |
| ai | 19 | 3 | 0 | 2 | 4 | 4 |
| audio | 5 | 0 | 0 | 1 | 1 | 2 |
| campaign | 5 | 2 | 0 | 2 | 2 | 2 |
| combat | 39 | 16 | 0 | 9 | 5 | 11 |
| content | 3 | 0 | 0 | 0 | 0 | 0 |
| core | 20 | 10 | 0 | 6 | 5 | 6 |
| dev | 2 | 1 | 0 | 2 | 1 | 2 |
| editor | 1 | 0 | 0 | 0 | 1 | 1 |
| engine | 15 | 2 | 1 | 1 | 0 | 1 |
| fx | 3 | 1 | 0 | 1 | 0 | 1 |
| game | 35 | 22 | 0 | 17 | 12 | 18 |
| inventory | 24 | 0 | 0 | 5 | 5 | 7 |
| lab | 5 | 2 | 0 | 2 | 2 | 3 |
| lib | 8 | 0 | 0 | 0 | 0 | 0 |
| platform | 3 | 0 | 0 | 2 | 1 | 2 |
| simulation | 16 | 0 | 0 | 0 | 1 | 1 |
| world | 45 | 34 | 0 | 2 | 1 | 2 |
| **합계** | **272** | **114** | **1** | **55** | **46** | **70** |

재현 명령: 저장소 루트 PowerShell에서 다음을 실행한다. 디스크 출력·수정은 없다.
`FILES` 출력에는 해당 파일명·import 경로·검출 전역 목록이 포함된다.
`CLOSURE`는 아래 네 디렉터리 전체를 시작점으로 상대 import를 재귀 추적한 합집합이다.

```powershell
@'
import fs from 'node:fs';
import path from 'node:path';
import { buildSync } from 'esbuild';
const root = 'dist/js';
const files = fs.readdirSync(root, { recursive: true })
  .filter(f => f.endsWith('.js')).map(f => f.replaceAll('\\', '/')).sort();
const browser = `window document localStorage sessionStorage location navigator
requestAnimationFrame cancelAnimationFrame history AudioContext webkitAudioContext
innerWidth innerHeight devicePixelRatio Image ImageData HTMLCanvasElement HTMLElement
HTMLInputElement HTMLTextAreaElement HTMLSelectElement Element Node ResizeObserver
MutationObserver OffscreenCanvas getComputedStyle alert confirm prompt screen matchMedia
self top parent frames indexedDB FileReader open close addEventListener removeEventListener
dispatchEvent KeyboardEvent MouseEvent PointerEvent WheelEvent FocusEvent IntersectionObserver
HTMLImageElement CanvasRenderingContext2D Path2D DOMParser XMLHttpRequest Worker
OfflineAudioContext AudioBuffer GainNode WebGLRenderingContext WebGL2RenderingContext
FontFace Option`.split(/\s+/);
const shared = `performance crypto setTimeout clearTimeout setInterval clearInterval fetch
URL URLSearchParams Blob File TextEncoder TextDecoder queueMicrotask atob btoa structuredClone
AbortController AbortSignal DOMException Event CustomEvent WebSocket MessageChannel`.split(/\s+/);
const mark = '__residual_audit_';
const define = Object.fromEntries([...browser, ...shared].flatMap(n =>
  [[n, mark + n], ['globalThis.' + n, mark + n]]));
const records = files.map(file => {
  const r = buildSync({ stdin: { contents: fs.readFileSync(path.join(root, file), 'utf8'),
    loader: 'js', sourcefile: file }, bundle: true, external: ['*'], write: false,
    metafile: true, format: 'esm', platform: 'neutral', treeShaking: false,
    define, logLevel: 'silent' });
  const out = r.outputFiles[0].text;
  const imports = Object.values(r.metafile.inputs)[0].imports.map(i => i.path);
  const hits = names => names.filter(n => new RegExp('\\b' + mark + n + '\\b').test(out));
  return { file, imports, three: imports.some(s => s === 'three' || s.startsWith('three/addons/')),
    rapier: imports.some(s => s.startsWith('@dimforge/rapier')),
    browser: hits(browser), shared: hits(shared) };
});
const groups = {}, total = [0, 0, 0, 0, 0, 0];
for (const r of records) {
  const folder = r.file.includes('/') ? r.file.split('/')[0] : '(root)';
  const a = groups[folder] ??= [0, 0, 0, 0, 0, 0];
  [1, +r.three, +r.rapier, +!!r.browser.length, +!!r.shared.length,
    +!!(r.browser.length || r.shared.length)].forEach((v, i) => { a[i] += v; total[i] += v; });
}
console.log('COUNTS', JSON.stringify(groups), 'TOTAL', total);
console.log('FILES', JSON.stringify(records.filter(r =>
  r.three || r.rapier || r.browser.length || r.shared.length)));
const by = new Map(records.map(r => [r.file, r]));
function closure(file, seen = new Set()) {
  if (seen.has(file)) return seen;
  seen.add(file);
  for (const s of by.get(file)?.imports || []) if (s.startsWith('.'))
    closure(path.posix.normalize(path.posix.join(path.posix.dirname(file), s)), seen);
  return seen;
}
for (const dir of ['simulation/', 'lib/', 'content/', 'engine/contracts/']) {
  const set = new Set(files.filter(f => f.startsWith(dir)).flatMap(f => [...closure(f)]));
  console.log('CLOSURE', dir, set.size, [...set].sort(), 'DEPENDENCIES',
    [...set].map(f => by.get(f)).filter(r => r &&
      (r.three || r.rapier || r.browser.length || r.shared.length)));
}
'@ | node --input-type=module
```

목록은 `tools/lint/free-names.mjs`의 환경 이름도 대조하여 확장했다.
`window.AudioContext`는 B의 `window`로 잡힌다. `this.navigator`는 브라우저 navigator가 아니다.
`performance`, 타이머, UUID용 `crypto`, `structuredClone`을 사용한다고 Node 실행 불가인 것은 아니다.
`editor/map-document.js`의 S는 `structuredClone`이고, `simulation/weapon-rules.js`의 S는
선택적 `globalThis.crypto?.randomUUID?.()`다. Math·Date 등 기본 언어 내장은 이 표에서 세지 않는다.

한계: 열거한 전역 이름의 정적 참조 검사이지 모든 호스트 API의 의미 분석이 아니다.
계산된 `globalThis[key]`, eval/문자열 코드, 주입 객체의 DOM/Three 메서드, 실행 조건은 보증하지 않는다.
예를 들어 `core/dom.js`는 전역 참조 없이 전달된 element를 수정하고,
`core/material-clone.js`는 import 없이 재질·텍스처 객체를 다룬다.
`combat/weapon-runtime.js`도 Three import 없이 model의 clone/copy/updateWorldMatrix를 호출한다.
따라서 모든 열이 0인 파일을 엔진 중립 기능으로 간주하지 않았다.

## 2. 층 규칙과 현재 예외

기준 구현은 `tools/tests/architecture-boundaries.rules.mjs`, 실제 적용 목록은
`tools/tests/architecture-boundaries.test.mjs`다. 전체 272파일 집계와 경계 검사 그래프를 구분한다.

- 지정 ROOTS에서 상대 `.js` import를 재귀 추적한다. `three` 계열·`@dimforge/` import,
  미추적 외부 import·비 JS import·동적 import/require를 거부하며, 알려진 순환과 실제 SCC를 비교한다.
- `main.js`, `game/core/world/audio/fx/dev/lab/platform/actors` 경로는 기본 역의존 금지다.
  `combat/ai/inventory`는 폴더 전체가 아니라 `FORBIDDEN_FILES`의 조립·표현 파일을 금지한다.
  `ai/enemy/decision.js`, `combat/weapon-runtime.js`처럼 직접 import가 순수해 보여도 금지될 수 있다.
- `ALLOWED = {}`: 브라우저 전역 예외는 없다. 검사기 전역 목록은 window/document/localStorage/
  sessionStorage/location/navigator/requestAnimationFrame/history이며 위 전수 집계보다 좁다.
- `IMPORT_ALLOWED`: `engine/physics.js`의 `@dimforge/rapier3d-compat` 한 항목.
  PhysicsWorld 어댑터 교체 때 제거한다. Rapier 없는 규칙 경로와 Rapier 어댑터 검사는 별개다.
- `LAYER_ALLOWED`: `platform/memory-storage.js`(환경 무관 주입 저장소 예제),
  `world/prefab-layouts.js`(world 이름공간의 엔진 중립 배치 데이터). 둘 다 현재 상시 계약이다.
- `KNOWN_CYCLES = []`. 사라진/미사용 예외도 실패한다. `engine/` 전체를 별도 어댑터 층으로
  분류하지 않으므로 이 폴더 이름만으로 독립성을 판단할 수 없다.

이번 `node tools/tests/architecture-boundaries.test.mjs` 결과: fixture 104개,
메모리 변이 20개 검출, 실제 그래프 77파일·순환 0·위반 0.
출력의 `0 exception`은 `usedExceptions`(브라우저 전역 예외)만 뜻한다.
Rapier import 허용과 두 층 허용이 사라졌다는 뜻이 아니다.

## 3. Three/DOM 없이 Node에서 사용하는 규칙

직접 import뿐 아니라 상대 import의 전체 도달 집합을 위 명령으로 확인했다.

| 시작 범위 | 도달 파일 수 | 확인한 의존과 기능 |
|---|---:|---|
| `simulation/` 전체 16파일 | 35 | Three/Rapier/B 없음. 피해·사망·걷기·적 위치·스태미나·구르기·주먹·적 근접·판단 간격·무기 주기·투척·연소·시체 전리품·FlatSpace. 외부 도달은 content, inventory 항목/그리드, combat 규칙, lib. S는 items와 weapon-rules의 crypto |
| `lib/` 전체 8파일 | 8 | 벡터·행렬·스칼라·회전 사각형·볼륨·탄 통과·화면 좌표 수학·mixin. T/R/B/S 모두 없음 |
| `content/` 전체 2파일 | 2 | pack→pack-selection. 선택 상태·데이터 병합만 있으며 T/R/B/S 없음 |
| `engine/contracts/` 전체 6파일 | 6 | hit/hit-pose/physics/shot-space/space/storage 계약. T/R/B/S 없음; 계약 존재가 구현 독립성을 보장하지는 않음 |

추가로 경계 검사와 실증 경로가 실제 사용하는 `combat/shot-resolution.js`, `projectile-flight.js`,
`hit-volumes.js`, `shot-space.js`, `damage.js`는 lib 수학·주입 공간/배우/표현을 사용한다.
`inventory/session.js`와 session 메서드들은 저장소·슬롯을 주입받는다.
`inventory/inventory-intents.js`, `campaign/mission-rules.js`, `world/prefab-layouts.js`는
items 등의 규칙 import를 통해 값을 계산하며 DOM·장면 생성은 소비자에 남는다.
`engine/behavior.js`의 행동 조합, `engine/lifecycle.js`의 호출 순서도 표현 구현과 구분한다.

독립성의 조건도 있다. UUID 생성에는 crypto 또는 Date/Math 경로가 남고, 일부 규칙은 난수·콜백을
받거나 기본 난수를 사용한다. content 선택은 표 평가 전에 해야 한다.
`engine/hit-pose-source.js`는 import 없이 숫자를 복사하지만 주입 노드의
`matrixWorld.elements`·`updateWorldMatrix`·center/radii의 `toArray()` 프로토콜을 요구한다.
실증에서는 숫자 어댑터가 이를 제공하고 제품에서는 Three 노드가 제공한다.
`ai/enemy/perception.js`의 위협 반응은 Node에서 실행되지만 모든 시야·탐색의 제품 연결까지 독립적이라는 뜻은 아니다.

## 4. 실증 경로가 다루는 범위

`tools/acceptance/proof-path.mjs`는 실제 규칙을 load하여 다음 흐름을 조립한다.
`node-run.mjs`는 실행 전후 window/document/localStorage/location/navigator/requestAnimationFrame의
부재를 단언한다. `acceptance-path.test.mjs`는 navigator를 끈 별도 Node 프로세스에서
base/second 각각 두 번 실행하고 전체 정규화 기록의 동일성을 검사한다.

| 단계 | 실제 사용 및 단언 | 실증 밖 |
|---|---|---|
| 이동 | FlatSpace·PlayerMotion, 스프린트 소모, Roll 비용·벽 차단·무적 구간·쿨다운 | 제품 지형·계단·문·경로 탐색·카메라 입력 |
| 주먹 | melee 시계·재시도 거부·벽 뒤 후보 제외·앞 후보 선택·실제 DamagePipeline 몸통 피해 | 전체 적 근접 루프·표현·입력 |
| 사격 | WeaponCycle·ShotResolution·ProjectileFlight·숫자 판정 포즈, 유료 발사·벽 차단·기하 헤드 명중 | 모델 총구 샘플·조준 UI·적 사격 조립·전체 무기 표현 |
| 피해·적 반응 | 실제 archetype, enemyStateMethods/perceptionMethods, ThreatResponse/SourceNotice/SoundField, damage/bullet 통지, 주 대상 사망·의뢰 증가 | Enemy/AISystem 생성자·전체 FSM 순찰·탐색·지붕/지형 시야 |
| 전리품·저장 | createCorpseLoot·InventoryGrid·GameSession, 수량 보존·원래 ID 장부 왕복·중복 소유 없음 | DOM 루팅·제품 페이지 종료 저장·실제 localStorage·전체 레이드 재개 |

base는 pistol/scav, second는 시험 팩의 proofPistol/proofGuard와 다른 FlatSpace 방이다.
두 번째 콘텐츠는 `second-content.mjs`의 데이터 변경으로 같은 경로를 재사용한다.
mapId가 sawmill이어도 실제 제재소 맵을 생성하는 시험은 아니다.
표현 콜백은 비우거나 기록하고 `DamagePipeline(combat, null)`을 사용한다.
주 대상은 실제 사격으로 사망하지만, 보조 punch-front의 마지막 health=0은 위치 복제 회귀 준비다.
이를 주먹으로 처치하는 전체 전투 실증으로 확대하지 않는다.

이번 `node tools/tests/acceptance-path.test.mjs`는 base/second 모두 통과했다.
Node 결과는 기존 브라우저 수용 기록을 대신하지 않는다. 이 작업에서는 빌드·Chrome·전 맵 스모크·
운영 배포 경계·반복 출격 리소스 검사를 다시 실행하지 않았다.
Claude의 브라우저 최종 검증과 반복 출격 누수 수정은 [상태 문서 §44](engine-migration-status.md)에 있다.

## 5. 아직 섞인 기능과 다음 분리 단계

아래 소스 경로는 모두 `dist/js/` 기준이다. 다음 단계는 제안이며 이번 작업에서 구현하지 않았다.

| 기능 | 현재 코드와 남은 이유 | 분리 시 다음 단계 |
|---|---|---|
| 렌더·셰이더·최적화 | `core/renderer.js`, `bloom-pipeline.js`, `shadow-cache.js`, `static-batch.js`, `skinned-merge.js`; `actors/outline.js`; WebGL·Three 장면/재질/행렬·DOM canvas | 렌더 어댑터로 유지하고 입력 상태·자원 소유/해제 계약을 고정. 다른 엔진에서는 패스·셰이더를 재구현 |
| 캐릭터·포즈·총구 | `actors/courier.js`, `courier-appearance.js`, `courier-pose.js`, `butter-appearance.js`, `varyag-appearance.js`; Three 노드·GLTF·SkeletonUtils, 판정 앵커와 장착 위치 | 숫자 포즈와 시각 노드 연결을 나누되 소비 시점 행렬 갱신·총구 좌표를 비교 |
| 이동·조준·입력 | `actors/player-controller.js`, `dodge-roll.js`, `game/input.js`, `navigation.js`, `combat/aim-rig.js`; 규칙은 분리됐으나 카메라 광선·화면 크기·DOM 이벤트·pointer lock·경로 예산이 남음 | 입력 명령·조준 값·공간/탐색 계약을 확장. 실제 지형/문/구르기/저장 재개의 호출 순서 유지 |
| 전투 조립·연출 | `combat/combat-system.js`, `weapon-runtime.js`, `enemy-fire.js`, `damage-presentation.js`, `combat-feedback*.js`, `tracer-effects.js`; 모델·HUD·효과·콜백 실행 순서 결합 | WeaponCycle/피해 계산은 재사용하고 총구·자세·피드백 출력을 어댑터로 제한. cover.object 같은 표현 참조의 수명도 명시 |
| AI 시야·탐색 | `ai/system.js`→`game/sight.js`·`audio/world-audio.js`·`ai/enemy.js`; Enemy→모델·이름표. SightQuery는 지붕 proxy Mesh/Raycaster, 지형 및 문 조회를 사용. RouteFollower→Navigation, scheduling은 performance 예산 | 숫자 인지/위협 규칙과 시야/공간 구현·스케줄링을 분리. 지붕·지형·열린 문·음향 차단 동등성 검증. perception의 순수 import만으로 전체 AI 완료라 하지 않음 |
| 충돌·문·맵 조회 | `game/world-query.js`가 map.root 순회·localToWorld·Three 행렬·문 object 변환을 사용. `engine/collision.js`는 주입 world/sight에 위임 | authored/resolved 레코드와 동적 문 상태를 공간 어댑터 입력으로 분리. disabled/높이/좌표/업데이트 순서 보존 |
| 수류탄·화염·물리 | `combat/grenades.js`→`engine/physics.js`·WorldQuery·Three·fire/explosion 효과. `combat/fire.js`→particles/toon-fire; 계산만 simulation으로 분리 | 핸들 뒤 Rapier는 구현 의존으로 유지/교체. 투척 입력·쿨다운·소비·미리보기·물리 접촉·피해·AI 소리·표현을 나누고 순서 검증 |
| UI·상호작용 | `inventory/inventory-ui.js`, `inventory-input.js`, `inventory-html.js`, `pointer-drag.js`, `raid-inventory.js`, `engine/ui.js`, `game/game-menu.js`; DOM·이벤트·스타일·캔버스 | inventory-intents를 재사용하고 세션 명령/화면 모델과 DOM 어댑터를 분리. 전달된 element를 쓰는 core/dom도 표현 계층 |
| 오디오 | `audio/world-audio.js`의 window.AudioContext/webkitAudioContext·입력 이벤트·OfflineAudioContext, `sample-bank.js`의 fetch. SoundField의 AI 청취와 실제 재생은 별개 | 소리 발생 값/실내 공간 입력과 디코딩·재생·볼륨 설정 어댑터 분리. 사용자 입력 뒤 초기화와 종료 수명 유지 |
| 저장소·팩·옵션 | `platform/browser-storage.js`, `pack-choice.js`, `core/settings.js`는 localStorage; main은 URL/slot 조립. raid-inventory는 pagehide/visibility 이벤트 | GameSession의 SyncStorage 계약 재사용. 팩 선택·설정 저장·자동 저장 트리거를 각 플랫폼 구현으로 교체 |
| 미션·맵 UI | `campaign/mission-runtime.js`, `map-photo.js`; mission-rules 밖에 세션 쓰기·채널·다리 갱신·고리 메시·지도 사진·HUD | 미션 상태/명령과 world 변경·표시 어댑터 분리. 맵별 출구 덮어쓰기와 count/바닥 조회 순서 보존 |
| 맵 제작 | `world/map-*.js`, `geometry/`, `materials.js`, `prefabs.js`; 장면 생성과 충돌·상호작용·배치가 함께 생성됨. materials/buildings는 canvas/DOM도 사용 | prefab-layouts의 값 레코드 방식을 확장. 추출 JSON의 함수 클로저·동적 생성 누락을 복원하고 빌더를 교체. 자료 내보내기 완료와 맵 런타임 중립화를 구분 |
| 메인 루프·개발 도구 | `main.js`, `game/traversal.js`, `core/raid-render-warmup.js`, `dev/`, `lab/`, `game/map-editor.js`; rAF·DOM·URL·실시간 계측·렌더 조립 | sim-clock/Lifecycle 계약 위에 호스트 실행 루프와 도구를 유지. Node 규칙 스텝과 브라우저 준비·렌더·정리를 별도로 검증 |

## 6. 진행 기록의 카드별 잔여 서술과 현재 코드 대조

[engine-migration-status.md](engine-migration-status.md)는 누적 기록이다.
당시 잔여 목록을 그대로 현재 상태로 복사하지 않고 뒤 카드 및 실제 import/소비자를 우선했다.

| 카드·절 | 현재 판단과 차이 |
|---|---|
| P00 §1–8 | 당시 session의 location/localStorage·damage의 HUD 직접 쓰기·플레이어 root 위치 소유 기록은 현재 그대로 적용되지 않는다. E2/E3c/E5 이후 주입 저장소·DamagePresentation·PlayerMotion으로 변경. 문서의 과거 root 접근 개수는 이번 수치로 재사용하지 않음 |
| E1a·L3/L4 §9/14 | 준비·예열·개발 출격 순서의 브라우저 의존은 여전히 main/raid-render-warmup/dev에 있다. 로딩 개선·비교 시험은 호스트 분리 완료와 다름 |
| E2 §10 | GameSession의 저장소/slot 주입은 현재도 일치. 브라우저 저장소·팩·옵션·페이지 종료 트리거는 별도로 남음 |
| E3a/E3b §11–12 | 피해 계산 분리는 유지. E3b의 “items→pack이 import 때 location/localStorage 조회”는 현재와 다름: E7b2 이후 platform/pack-choice로 이동. UUID용 crypto는 여전히 남음 |
| E3c §13 | damage→선택적 presentation 구조 유지. 제품 DamagePresentation·피드백은 Three/DOM이므로 전체 전투 표현까지 독립화한 것은 아님 |
| E4 §15 | Rapier가 물리 어댑터에 남는다는 서술은 일치. 수류탄 전체가 혼합인 것도 일치하나 E8i에서 grenade-rules/burn 계산은 추가 분리됨 |
| E5 §16 | “속도·스태미나·구르기 계산·적 위치 소유가 기존 위치”는 부분적으로 낡음. E8a의 player-stamina/roll, E8h의 EnemyMotion 존재. 경로·조준·입력·표현은 여전히 controller/조립부. FlatSpace는 실증 공간 |
| S1 §17 | “판정 계산에 Three 수학”은 E7b1 이후 hit-volumes/projectile-flight/shot-resolution의 lib 수학으로 대체됨. 노드의 지연 갱신은 hit-pose-source에 남고 E8f에서 actors→engine으로 이동 |
| E6a–d §18/19/21/22 | WeaponCycle·ShotSpace·피해·사망 규칙 분리는 유지. 모델/총구/조준·cover 참조는 남음. E6c의 “적 위치는 root 소유”는 E8h로 대체됐지만 회전·시체 자세는 root 프로토콜을 사용 |
| R3/S2/S3/E8e §20/23/29/34 | 정적 행렬 동결·숨김 포즈 생략·소비 시점 갱신은 최적화다. 실제 courier/무기/시야 구현은 Three에 남음. 옛 숨김 setPose의 즉시 행렬 갱신 서술은 E8e 변경과 구분 |
| E7a §24 | ID/소유 장부·세션 복원 규칙은 사용 가능. raid-inventory-save의 제품 배우/장면 복원 연결과 페이지 저장 이벤트는 그대로 필요. 옛 actors/hit-pose-source 경로는 현재 engine/hit-pose-source |
| E7b1–3 §25–27 | 사격 수학·시체 전리품·팩 선택 분리 및 실제 Node 실증과 일치. Enemy/AISystem·SightQuery·모델·HUD·오디오·미션/UI·메인 루프는 여전히 잔여 기능 |
| E7b4 §28 | “실증 경로 완료”는 유지. 당시 예외 중 weapon-runtime(E8c), scheduling(E8d), core/math·core/mixin·actors/hit-pose-source(E8f)는 제거됨. 현재 예외는 §2 기준; E8l의 prefab-layouts 허용도 반영 |
| E8a/b §30–31 | 스태미나·속도·Roll·플레이어 주먹은 실제 simulation import이며 proof에도 들어감. controller의 경로/입력/방향과 맨손 표현은 남음 |
| E8c/d/f §32/33/35 | 규칙 직접 import·판단 간격 분리·lib/engine 이전은 실제 코드와 일치. scheduling의 실시간 경로 예산과 weapon-runtime의 모델 메서드는 잔여이며 순수 규칙 경로에서 제외 |
| E8g/h §36–37 | enemy-melee 값 규칙·EnemyMotion 위치 원본은 분리됨. 적 공격 시계/쓰기·경로·회피·회전·장면 거울은 조립부. 이 두 카드 전체가 proof-path에 추가된 것은 아님 |
| E8i/j/k/l §38–41 | 투척/연소 계산, 인벤토리 의도, 미션 값 규칙, prefab 배치 분리는 일치. 각 카드가 남긴 물리/씬/소리, DOM/세션 쓰기, 미션 연출, Three 빌더도 실제로 남음 |
| E8m/n §42–43 | 맵 자료·API 대응·효과 목록·독립 예제는 이식 자료이며 런타임 교체가 아님. 계획 v2 E8 행의 브라우저 미실행 서술은 뒤의 Claude 검증 기록보다 오래됨: 상태 문서에는 exporter 포함 check 및 예제 GPU/check 통과가 추가되어 있음. 실패 전달·팩별 제품 회귀는 마지막 기록에서도 별도 미실행. 이번에는 이 과거 브라우저 결과를 재검증하지 않음 |

따라서 후속 분리의 기준은 “폴더 이동”이나 “직접 import 0”이 아니라 실제 상태 소유권,
입력·공간 질의·효과·저장소 계약과 제품 호출 순서다.
이 문서의 집계·Node 확인은 잔여 범위를 명시하기 위한 근거이며 P10·E8 전체 완료를 뜻하지 않는다.
