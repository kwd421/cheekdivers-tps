# 공용 체형과 의상 연결

협동슈터 3인칭에서 장비고에 들어가 흑뉴아를 선택한다. 가슴 크기를 조절하면 피부, 상의, 테두리와 중앙 솔기에 즉시 반영된다. 100%가 기존 흑뉴아의 기준형이다. 0%는 공용 기본형에 맞춰 옷의 두께와 여유를 남긴 상태다. 환경 설정의 ‘물리 흔들림’을 끄면 선택한 크기를 유지하며 보조 움직임만 멈춘다.

크기는 브라우저의 `reedline-settings.bodySizes`에 캐릭터별로 저장한다. 같은 브라우저에서는 같은 캐릭터에 동일한 값이 적용된다. 협동 방에는 기존 장비 코드로 캐릭터 ID만 보낸다. 충돌 판정과 사격 수치는 그대로다.

## 다른 공용 리그에 연결하기

1. `design/r41/common/common-body-armfit.glb`의 바인드 자세와 `Chest` 본을 기준으로 옷을 맞춘다. 피부와 같이 움직일 옷, 장식, 재봉선에도 아래 상대 모프를 넣는다. 단단한 부품은 대상에서 뺀다.
2. `dist/js/content/games/body-fits.js`에 캐릭터별로 고유한 `key`와 0~100 사이의 `defaultSize`를 지정한다. 같은 설정을 장비고 `kit.players` 항목과 `chibi` 외형의 `bodyFit`에 연결한다. 흑뉴아는 `shoulder.js`와 `view/actors/appearances.js`에 예시가 있다.
3. 게임에서는 `clipSource: COMMON`으로 뼈 동작을 사용한다. `bindBodyFit`이 포즈 확정 후 상체 가속도에 따라 움직임을 계산한다. 원본 GLB의 독립 재생용 `FitMotion0…7`은 게임용 GLB에서 뺀다. 머리카락 등 공용 본에 없는 동작만 공용 클립에 더한다. 별도 뷰어에서 애니메이션의 weights 트랙을 사용할 때는 그 트랙이 크기도 기본값으로 되돌릴 수 있으므로 크기를 믹서 갱신 후에 적용한다.

| 모프 | 용도 |
| --- | --- |
| `CommonFlat`, `ChestMedium` | 각각 0%, 50%에서 가중치 1. 100%에서 둘 다 0. 중간 구간은 선형 보간 |
| `FitAxisX`, `FitAxisY`, `FitAxisZ` | 각 축의 이동량 1당 최대 10mm. 몸과 옷에 같은 감쇠 분포를 사용 |
| `FitMotion0…7` | 흑뉴아의 기존 동작 25개에 기록된 재생용 모프. 실시간 계산과 중복 적용하지 않는다 |

## 재생성과 검사

저장소 루트에서 Python과 NumPy, SciPy로 `python tools/common-body/fit-r41.py`를 실행한다. 현재 저장소의 `design/r41/characters/renewa.glb`와 `design/r41/common/common-body-armfit.glb`에 있는 크기 및 운동 모프를 다시 계산해 같은 파일에 기록한다. 모프 수와 독립 재생 트랙을 유지한다. 게임용 파일은 이어서 `tools/rig/pack-r41.py` 상단의 명령으로 만든다. 다른 의상에 적용할 때는 기준 모델과 표면 재질, 영향을 받는 메시 목록 및 원본 동작 트랙 구성을 확인한다.

생성 시 41개 크기에서 허용된 실시간 이동 범위로 인해 면이 뒤집히는지 검사한다. 바인드 자세 기준이므로 동작 중 의상과 장비의 접촉은 별도로 확인한다. `node --import ./tools/tests/register-assets.mjs --test tools/tests/body-fit.test.mjs`로 저장, 보간, 물리 설정, 순간 이동과 복귀를 검사한다.
