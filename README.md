# 치크다이버즈 TPS

[공개판에서 플레이](https://reedline-dist.vercel.app/) · [들판과 병력 배치](docs/level-design/README.md) · [빌드·검사](docs/agents/commands.md)

혼자 또는 네 명까지 같은 들판에 강하한다. 두 현장을 처리하고 귀환한다. 실행 가능한 게임은 협동 3인칭 하나다. 저장소 안에 엔진, 게임 규칙, 캐릭터와 장비, 필드 생성기, 화면, 배포 설정, 협동 연결 서버가 함께 들어 있다. 과거 저장소를 내려받거나 원본 아트 폴더를 연결할 필요가 없다.

## 배포와 실행

공개 주소는 협동 서버의 허용 출처와 이전 북마크를 유지한다. Vercel 프로젝트 `reedline-dist`는 이 저장소의 `main`을 빌드한다. 공개판의 갱신 여부는 새 커밋의 배포 상태와 실제 게임 화면에서 모두 확인한다.

Node 24에서 확인한다. 루트에서 아래 순서로 실행한 다음 `http://localhost:8733`을 연다. 공개판에는 `deploy/`만 올린다.

```sh
npm ci
npm run build
python3 -m http.server 8733 --bind 127.0.0.1 --directory deploy
```

단독은 정적 파일만으로 실행된다. 온라인은 같은 출처의 `/signal`이 필요하다. [협동 연결](server/signal/README.md)과 [배포 설정](vercel.json)을 확인한다. 이전에 저장한 `?game=shoulder` 주소로도 같은 게임이 열린다. 다른 모드를 지정하는 URL로 게임을 바꿀 수 없다.

## 플레이

- `WASD`로 이동 중 `Shift`를 한 번 누르면 달린다. 서면 풀린다. 전투나 상호작용을 시작할 때 먼저 달리기를 풀고 그 입력을 처리한다. 갑판과 들판의 이동 입력이 같다.
- `Tab`으로 지도를 켜고 끈다. 지도를 연 채 마우스로 커서를 옮기고 `Alt`와 왼쪽 클릭을 함께 써서 핑을 찍거나 지운다. 포인터 잠금 중에는 지향 사격 감도와 화면 시야각으로 커서 이동량을 계산한다.
- 차량은 `Space`로 제동한다. 아케이드 주행에서 조향과 함께 쓰면 드리프트가 걸린다. `Shift`는 드리프트에 쓰지 않는다.
- 마트 운반차는 짐을 모두 싣기 전까지 보호되고 운전할 수 없다. 적재를 마치고 마트 경계를 넘어간 뒤 이 차가 파괴되면 운반은 미완수다. 나머지 현장을 처리하면 귀환할 수 있다.

## 어디서 수정하나

[작업 순서](AGENTS.md)에서 관련 자료만 골라 보고 [검수 기준](docs/agents/review.md)으로 같은 장면을 비교한다. 분리 전 기록은 조사용이다.

| 작업 | 시작점 |
|---|---|
| 기획과 지형 생성 | [들판 설계](docs/level-design/README.md) · [원전과 사용자 정정](docs/level-design/tps-field-reference.md) |
| 이동·장비·미션·협동 | [현재 기능과 코드 위치](docs/agents/features.md) · [코드 구조](docs/agents/structure.md) |
| 개발판·검증·포팅 | [명령어](docs/agents/commands.md) · [지형 내보내기](docs/porting/map-data.md) |
| 병력과 표면 | [자료 출처](docs/asset-sources.md) · [R41 패킹](tools/rig/pack-r41.py) |

[작업 안내](AGENTS.md)는 이 저장소를 기준으로 적용한다. 2026년 12월 29일 분리 전 조사 문서의 사내 경로와 장면 이름은 당시 기록이다.
