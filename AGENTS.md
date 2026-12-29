# 치크다이버즈 TPS

협동 3인칭 전용 저장소다. 엔진, 게임, 에셋, 빌드와 방 서버는 여기서 독립 실행한다. 외부 원전은 관찰용이다. 분리 전 저장소를 빌드에 연결하지 않는다.

## 첫 수정 전과 재개할 때

1. **범위와 기준판**을 찾는다. 최근 정정, 멈춘 일, 보존할 것, 미해결 검수 의견을 먼저 확인한다. `git status -sb`, `git log --oneline -15`, `git rev-list --left-right --count HEAD...@{u}`로 작업판을 식별한다. 원격이 필요한 경우 fetch 후 비교한다. 로컬 **앞선 커밋과 미커밋 작업**을 버리거나 옛 원격판 위에서 시작하지 않는다.
2. [작업 규칙](docs/agents/rules.md)과 [현재 게임](README.md)을 읽는다. 설치된 `cheekdivers`의 해당 장과 아래 작업별 자료를 연다. 긴 문서는 목차에서 해당 절만 고른다. 출력이 잘리면 빠진 행부터 끝까지 이어 읽는다.
3. 사용자가 직접 하려는 행동, 원본에서 확인한 차이, **어떤 결과면 다시 할지**를 짚는다. [현재 기능](docs/agents/features.md)과 `dist/js/`에서 동의어·호출자를 찾고 판정, 동기화, 표시까지 실제 코드를 연다. 자료 조사와 현재 구현을 구별한다.

| 이번 작업 | 먼저 확인할 곳 |
|---|---|
| 지형·주둔·길·병력 | [들판](docs/level-design/README.md) · [원전과 조사](docs/agents/research-index.md) |
| 임무 | [다섯 현장](docs/level-design/tps-field-reference.md#다섯-현장) · [장면별 요구](docs/level-design/field-feel-scenes.md) |
| 모델·환경·화면 | [미술 방향](ART_DIRECTION.md) · [출처](docs/asset-sources.md) · 사용자 지정 이미지 |
| 움직임·입력·효과·음향 | [game-feel](docs/agents/skills/game-feel/SKILL.md) · [장면별 요구](docs/level-design/field-feel-scenes.md) |
| 공용 코드·통신 | [구조](docs/agents/structure.md) · [API 색인](docs/ENGINE_API.md) · [협동 서버](server/signal/README.md) |

## 결과를 넘기기 전

- [검수 방법](docs/agents/review.md)대로 원래 실패한 장면을 다시 본다. **경고 원문과 재확인 근거**를 대조한다. 해결되지 않은 지적을 통과로 보고하거나 미완성 상태로 공개하지 않는다.
- [명령어](docs/agents/commands.md)에서 작업에 맞는 검사를 고른다. 소스는 `dist/js/`, `dist/css/`다. 일반 빌드 산출물인 `dist/index.html`, `dist/style.css`, `dist/game.js`, `dist/simulation-worker.js`, `dist/bundle/`은 소스와 함께 커밋한다. 개발 빌드와 `deploy/`는 제외한다.
