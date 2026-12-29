# W6a: 화면 없는 레이드 조립

`rules/simulation/create-simulation.js`의
`createSimulation({ map, world, seed, players, session })`이 공용 진입점이다.
`world`에 W5 `serializeWorld` 결과를 주면 `loadWorld`로 재구축한다.
`map`은 spawn/patrols/loot/mission/exits 등 규칙 데이터이며 scene/root는 필요 없다.
`players`의 각 원소는 `{ input?, body?, spawn?, session? }`이다. 배열을 생략하면 한 명으로 출격한다.
각 플레이어는 자기 `PlayerInput`, 가방·장비, 임무 시전, 차량 탑승 및 지원 요청 상태를 가진다.
맨 위의 `session`은 0번 플레이어에 사용하며, 세션이 없으면 임시 GameSession을 만든다.
복원할 세션은 조립 전에 전달한다. 월드 컨테이너와 출구 준비 상태는 같은 레이드에서 공유한다.
한 플레이어의 탈출·쓰러짐은 해당 세션을 정산한다. 콜백은 `onExit(index, session)`이다.

```js
const sim = createSimulation({ map, world, seed: 1 });
await sim.ready; // Rapier WASM 준비
const input = sim.commands[0];
input.active = true;
input.keys.add("KeyW");
input.movement = { yaw: 0 };
const { snapshot, events } = sim.step(1 / 60);
// 공개 전송 데이터만 복사한다. snapshot.actors는 규칙 객체이며 전송하지 않는다.
const packet = { header: structuredClone(snapshot.header), rows: snapshot.data.slice(),
  events: structuredClone(events) };
sim.dispose();
```

`sim.step(dt, inputs, actions)`의 `inputs`는 플레이어 배열 순서의 값 레코드다.
`actions` 원소는 `{ player, path, args }`이며 `player`의 기본값은 0이다.
공용 단계에서는 문·차량·적 AI·순찰·월드 시계를 프레임마다 한 번 진행한다.
플레이어마다 따로 투영 행렬과 뷰포트 크기를 전달한다. 순찰대는 활동 중인 모든
플레이어 화면 바깥에 나타나며, 적은 시야에 들어온 활동 중인 플레이어를 우선한다.

브라우저 `TraversalMode`도 같은 함수를 호출한다. `target`/`setup`은 기존 생성 시점의
표현 어댑터 연결 예외다. Node는 둘 다 전달하지 않는다. 브라우저는 `steps` iterator의
기존 경계에서 이벤트를 소비하고 입력 레코드를 갱신한다. `step`은 소비자 없이 끝까지 돈다.
월드 빌드는 브라우저 어댑터에 남지만, 그 결과를 기록한 이후 Node에는 GLB/Three/DOM이 필요 없다.

## 옮긴 데이터와 결정성

- `content/actors/simulation-body.js`: 몸 프로필, 앵커, 명중 볼륨, 무기 장착점과 손 포즈 여부.
  `packed("bodies", ...)`로 교체한다. 규칙은 외형 팩토리의 반환값이나 로드된 GLB를 읽지 않는다.
- `content/actors/clip-durations.js`: Butter 클립 길이. 재베이크는
  `node tools/butter/bake-clip-durations.mjs`. 기존 roll-lift 베이크는 그대로 사용한다.
- hitPose는 액터의 수치 transform/pose만 읽고, 모델의 포즈는 별도 사본이다.
  그림판 몸의 카메라 방향은 입력의 `camera: { yaw, elevation }`로 전달한다.
- W5 헤더에 roofs/rooms/vehicles, 문에 placement를 추가했다. 문 회전/슬라이드,
  차량 콜라이더, 방 공개와 시야는 수치 규칙으로 재구축한다.
- 인벤토리 상태/장비 갱신, 오디오 명령, 대사 위치, 피드백은 기존 ordered events를 사용한다.
  수류탄은 화면 없이 동일한 Rapier PhysicsWorld를 생성한다.
- 레이드별 난수/ID 스트림은 `context.run` 범위에만 적용한다. 렌더링 난수와 섞이지 않는다.
  외부에서 규칙 메서드를 직접 호출하는 도구는 이 범위로 감싼다.
- 경로 탐색의 벽시계 마감은 호출당 0.012 작업 단위의 결정적 시계로 교체했다.
  이전의 실제 실행 시간에 따라 달라지던 완료 프레임은 유지할 수 없으므로 이 정책을 양쪽에 적용했다.
  프로파일용 `performance.now`는 진단에만 남으며 판정에 쓰이지 않는다.

## 재현과 W6b 계약

`tools/tests/simulation-script.mjs`가 독립 TPS 세션과 월드를 생성한다. Node와 워커에서 같은 입력을 600프레임 재생해 행과 이벤트 순서를 대조한다. 브라우저 쪽 월드 전송과 이동은 `node tools/headless/world-data-parity.mjs`로 검증한다.
`architecture-boundaries`는 조립 함수를 루트로 따라가 Three/DOM 도달을 차단한다.

W6b는 `ready` 이후 고정 dt로 실행하고, 키/버튼 Set을 포함한 PlayerInput을 복원해야 한다.
`aim`, `movement`, `camera`, `frame`은 로컬 화면 어댑터가 채우는 값 레코드다.
`frame`의 투영 행렬과 화면 크기로 시뮬레이션이 반동이 반영된 조준 광선을 만든다.
뷰포트 없이 조작하는 도구는 `aimBeam`을 직접 전달할 수 있다.
이벤트/스냅샷 버퍼의 재사용 및 setup 이벤트 순서를 보존해야 한다. 원본 snapshot.data를
transfer해서 detach하지 말고 사본을 보내거나 버퍼를 교환한다.

## W6b Worker transport

- Entry: `dist/js/simulation-worker.js`, bundled as the same-origin module
  `dist/simulation-worker.js` (also in deploy). Existing CSP permits `worker-src 'self' blob:`.
  Rapier and its WASM are bundled; no CDN, SharedArrayBuffer or COEP is needed.
- Start sends `simulationMap(map)`, W5 `serializeWorld` arrays once, session snapshot and
  seed. Worker calls the same `createSimulation`, waits for Rapier, then sends frame 0.
  Preparation cancellation and construction errors terminate the Worker.
- Each step sends `{frame, dt, input, commands, buffer}`. `input` is an array indexed
  by player, and `start.players` can supply multiple player specifications. Input comes from the same
  `capturePlayerInput`, `capturePlayerAim`, `captureCombatInput` as the default path,
  including world aim, keys/buttons and camera-derived values. UI operations use
  the simulation command allowlist. Map switches and enemy placement are published
  from the simulation alongside inventory and mission state.
- One step uses the supplied display dt once, exactly as the main-thread traversal.
  The former 1/240 s outer loop repeated presentation several times per display frame;
  physics retains its own internal substeps. Events are neither dropped nor reordered.
- Reply is one frame message containing the transferable actor snapshot and a second
  Float64 buffer for ordered events, state and header. `WorkerWire` interns strings,
  writes numeric/tagged deltas, and decodes into retained containers. Input uses the
  same transport in reverse, including Sets; restoration copies into rule-owned input
  so consuming a key/click cannot mutate the delta decoder's retained state.
- `WorkerViewState` reuses actor/resource/HUD/mission/door/vehicle records. The plain
  object event producers and main-thread consumer are unchanged. Decoded containers
  belong to the bridge; consumers must copy values they intend to mutate or retain.
- The actor snapshot retains W4's Float64/24-column layout. Two snapshot and two
  event buffers circulate; the rule snapshot never detaches. Input buffers return
  with the reply. Growth/new shapes/strings allocate on demand; stable shapes reuse
  payload storage. Browser message envelopes, transferred-buffer/typed-array wrappers
  and JS iterators still allocate: this is not zero total allocation on either thread.
- Render N submits simulation N before applying/drawing N-1. If N-1 is late, the loop
  asynchronously waits rather than drawing N-2. Input/UI handlers remain responsive;
  a missed deadline lowers FPS. Only one step can be in flight.
- Main mirrors map actor IDs to views and apply snapshots/events in order. The shipped
  browser client attaches one local player. The simulation output includes every actor
  and records each player's visible enemies separately. Per-client output assembly and
  transport are work for the networking step.
- Direct-rule `reedline` methods report unavailable in worker mode. A dev-build-only
  `reedline.worker` diagnostic surface supplies scenario setup, input and timing for
  the benchmark/smoke; it is not a proxy of the complete dev API.
- `node tools/headless/perf-crowd.mjs --worker --res 1920x1080 --scale 1 --runs 2`
  measures completed Worker/render transactions, busy CPU shares, display-step
  time, snapshot copy+postMessage sender cost, delivery delay and sequence latency.
  The postMessage duration is carried in the next reply (the send must finish before
  it can be timed); aggregates therefore shift that component by one frame.
  Delivery delay includes queueing/presentation serialization and is reported separately
  from snapshot transfer cost. Latency is simulation-to-render frame distance, not
  physical display/input-device latency. `smoke-worker.mjs` checks walk/fire/hit/fall.
