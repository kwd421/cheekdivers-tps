# 치크다이버즈 TPS

이 저장소와 배포는 협동 3인칭 한 종이다. 소스, 엔진, 에셋, 빌드 도구와 방 서버 소스가 여기 있다. 부모·형제 폴더, 외부 저장소나 사용자 원본 폴더를 참조하지 않는다.
소스는 dist/js/와 dist/css/다. 최종 일반 빌드의 dist/index.html, dist/style.css, dist/game.js, dist/simulation-worker.js와 dist/bundle/도 커밋한다. 임시 개발 빌드와 deploy/는 커밋하지 않는다.
첫 수정 전에 [규칙](docs/agents/rules.md)과 [현행 TPS](README.md)를 확인한다. 과거 기록의 탑다운, 시나리오, 맵 편집기와 배포 방법은 이전 프로젝트의 이력이다.

## 작업 전에 꼭 (매번)

1. `git log --oneline -15` — 다른 AI도 이 저장소를 고친다. 최근 변경을 먼저 본다.
2. **있는 기능인지** [docs/agents/features.md](docs/agents/features.md)와 `dist/js` 전체 검색(여러 이름으로)으로 확인한다. "없다"고 말하기 전에 걸린 코드를 읽는다.
3. **조사·회의·결정이 이미 있는지** [docs/agents/research-index.md](docs/agents/research-index.md)와 [현재 설계](docs/level-design/README.md)에서 찾는다. 새 조사·토론은 그다음.
4. 파일이 어느 층(엔진 / 게임 규칙 / 화면 / 데이터)인지 말하기 전에 파일을 연다. 이름으로 판단하지 않는다.
5. 새 기능은 기존 시스템을 늘린다(옆길·맵 id 분기·ID별 예외 금지). 공용 함수 사용법은 [docs/ENGINE_API.md](docs/ENGINE_API.md), 바꾸면 같은 커밋에서 문서도 고친다.
6. 작업을 재개해도 최근 정정을 먼저 확인한다. `cheekdivers` 스킬이 있으면 해당 장을 읽는다. TPS 임무는 [다섯 현장](docs/level-design/tps-field-reference.md#다섯-현장)에서 해당 장면부터 본다. 사용자 정정이 생기면 같은 원인이 미치는 다른 작업을 확인하고 해당 설계 문서에 이유와 바뀐 판단을 남긴다. 첫 모델·화면을 만들기 전에 원작 장면과 실제 작업 동작을 대조한다. 손이 닿는 부품, 움직이는 물건, 작업 결과까지 어깨 시점에서 이어져야 한다. 테스트 통과만으로 미술·손맛·실플레이를 통과했다고 보고하거나 임시 모델을 완성판으로 배포하지 않는다.

## 목차

| 문서 | 내용 |
|---|---|
| [docs/agents/rules.md](docs/agents/rules.md) | 옆길 금지, 구조 규칙(SOLID), 엔진 규칙(자동 파이프라인·로딩 때 준비), 코드 규칙(500줄·LF·커밋), **게임 내용 규칙**(쓰러짐 표현, 짧은 문구, 글꼴, Duckov 수치, 색·문양), 알려진 함정, 성능 재는 법 |
| [docs/agents/features.md](docs/agents/features.md) | 이미 있는 기능 → 코드 위치 → 맵/팩 데이터 키 |
| [docs/agents/structure.md](docs/agents/structure.md) | 폴더 구조, 프레임 순서 |
| [docs/agents/commands.md](docs/agents/commands.md) | 점검·빌드·헤드리스·맵 도구 명령, 개발용 URL 파라미터, 개발 API |
| [docs/agents/research-index.md](docs/agents/research-index.md) | 자료조사·토론(FINAL=현재 결론)·명세·측정 결과의 위치 |
| [들판 설계](docs/level-design/README.md) | 지형과 거점의 설계 및 측정 |
| [docs/ENGINE_API.md](docs/ENGINE_API.md) | 공용 시스템·함수 사용법 |
| [docs/asset-sources.md](docs/asset-sources.md) | 에셋 출처 장부(새 에셋마다 한 줄) |
| `docs/*.md` (그 밖) | 개별 설계 계약·조사 기록. 해당 코드를 고칠 때 이름으로 찾는다 |
| README.md | 현행 동작과 검증 방법 |

## 자주 쓰는 명령

- 작업 자리: `git fetch` 후 `origin/main`에서 만든 worktree. 오래된 작업 폴더에서 바로 고치지 않는다. worktree를 지울 때는 [rules.md](docs/agents/rules.md) 「알려진 함정」의 순서대로.
- 커밋 전: `node tools/check.mjs` (린트·단위 테스트·빌드·줄바꿈). 작은 수정은 건드린 테스트만 `node --import ./tools/tests/register-assets.mjs --test tools/tests/이름.test.mjs`. 값만 바꾼 수정은 빌드만.
- 개발 빌드에서 `?dev&seed=79`로 확인한다. 실제 GPU 스모크는 `node tools/headless/smoke.mjs --seeds 79`를 쓴다.
- 커밋은 main에 직접, 메시지 끝 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. 기존 우로스는 필수 자산이다. 나머지 보류 작업(`dist/assets/characters/`, `tools/characters/`)은 커밋하지 않는다.
