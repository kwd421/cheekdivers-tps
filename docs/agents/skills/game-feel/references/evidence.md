# 손맛을 설계할 때 쓸 근거

자료를 그대로 연출 공식으로 만들지 않는다. 논문은 어떤 질문을 할지, 개발자 설명은 어떤 결정을 왜 했는지, 실물은 무엇이 움직이는지 찾는 데 쓴다. 각 항목의 적용 예는 설계할 때 검증할 가설이다.

## 재미가 생기는 규칙과 플레이 흐름

| 실제 사례와 출처 | 새 게임에서 시험할 질문 |
|---|---|
| [Celeste 개발자의 입력 허용 범위](https://www.maddymakesgames.com/articles/celeste_and_forgiveness/index.html) · 발판을 벗어난 직후에도 점프를 받는다. 착지 직전부터 버튼을 누르고 있으면 착지 프레임에 점프한다. | 사람 눈으로는 이미 성공한 타이밍을 입력 순서나 한 프레임 차이로 버리는가? 개입한 뒤에도 일부러 기다리거나 취소할 수 있는가? |
| [Returnal 제작사의 전투 설명](https://blog.playstation.com/2021/04/28/returnal-survival-guide-housemarques-gameplay-tips-for-atropos/) · 무피격을 유지하면 추가 공격이 쌓이고 피격되면 초기화된다. | 익숙해질수록 같은 도구로 실제로 더 잘할 수 있는가? 더 가는 위험과 지금 확보할 이득을 미리 판단할 수 있는가? |
| [Bejeweled와 Peggle의 피드백 분석](https://www.raymazza.com/post/the-holy-trinity-of-feedback) · 하나는 연쇄가 일어날 기회를 늘린 판을 제공하고 다른 하나는 절묘한 한 발이 될 순간에 시간과 구도를 바꾼다. | 내가 만든 연쇄가 다음 결과로 넘어가는 경로가 보이는가? 이미 판정한 중요한 사건과 아직 결과가 열린 기대를 구분하는가? |
| [Left 4 Dead 개발 발표 78–82쪽](https://cdn.cloudflare.steamstatic.com/apps/valve/2009/ai_systems_of_l4d_mike_booth.pdf#page=78) · 팀원 중 가장 큰 압박을 따라 긴장을 쌓고 잠시 유지한 뒤, 남은 교전이 끝나야 숨 돌릴 시간을 센다. | 적을 더 만들지 않는 동안 아직 남은 공격에 시달리는가? 진짜 저점에서 정리하고 동료와 다음 선택을 할 수 있는가? |
| [Helldivers 2 개발팀의 협동 소개](https://blog.playstation.com/2023/07/06/first-details-on-helldivers-2-co-op-and-combat-gameplay/) · 일부 중화기를 동료가 옆에서 다시 장전해 준다. | 둘째 사람이 기여한 결과가 바로 첫 사람의 다음 행동을 어떻게 바꾸는가? 서로의 동작만 보고 협력할 수 있는가? |
| [Hades 제작진이 밝힌 반복 설계](https://blog.playstation.com/2021/08/05/the-origins-of-hades-out-next-week-on-ps5-ps4/) · 성공과 실패를 모두 이야기 진행에 활용한다. | 실패 뒤 이번 시도의 흔적, 배운 것, 다음 선택이 남는가? 자동 재시도나 의미 없는 보상 없이도 다시 해보고 싶은가? |

## 손과 화면, 소리의 연결

- [Astro Bot 개발진](https://blog.playstation.com/2024/07/29/first-look-astro-bot-limited-edition-dualsense-wireless-controller/)은 발밑 표면과 도구의 작동을 컨트롤러의 촉감과 연결한다. 기기별로 줄 수 있는 정보를 고른다. 터치에서는 엄지로 가려지는 영역, 패드에서는 진동이 없을 때의 단서, 키보드에서는 키를 쥐고 있을 때의 반복을 본다.
- [Tetris Effect의 Hydelic 인터뷰](https://splice.com/blog/hydelic-q-and-a/)에서 화면 속 입자의 움직임까지 보고 타격음의 잔향과 폭을 조정한다. 효과음을 단독으로 들어 고른 뒤에도 실제 화면과 함께 밀도, 빈 박자, 소리 꼬리가 가리는 다음 행동을 다시 본다.
- [Persona 5 UI 제작 발표 취재](https://www.famitsu.com/news/201711/13145540.html)에서 메뉴 단계마다 각도와 명도를 바꿔 중요한 정보를 드러내고, 3D 동작에서 마지막 자세가 정해진 뒤 그에 맞춰 2D 장면을 그린다. 결과 화면에 들어올 때 직전 물체의 방향·형태를 이어받도록 하고, 확정된 정보가 한눈에 읽히는지 살핀다.

## 움직임과 효과

- **성공에 따라 달라지는 반응**. [Kao 외, CHI 2024](https://hcirxiv.org/2024.chi.757/)의 온라인 실험은 1,699명이 플레이한 액션 RPG에서 성공에 연동된 반응이 유능감, 호기심, 행동이 영향을 주었다는 감각을 높였다고 보고한다. 실험의 단순 증폭 조건은 반대로 작용했다. 이 결과는 뇌의 도파민 측정이나 모든 게임에 통하는 상수가 아니다. 마지막 한 번, 맞은 곳, 성공도에 따라 실제로 다른 결과를 보여 준다.
- **작은 입력이 일으킨 큰 변화**. [프로토타이핑 회고에서 말하는 손맛](https://www.gamedeveloper.com/design/oil-it-or-spoil-it-)와 [Lovato의 게임 피드백 사례](https://www.gamedeveloper.com/design/squeezing-more-juice-out-of-your-game-design-)는 행동 하나에 충분한 반응을 주면서 주된 게임 규칙을 이해시키는 일에 주목한다. 스위치가 들어가면 설비 전체가 순서대로 깨어나고 맞은 쪽으로 파편이 움직이게 한다.
- **연속음과 개별 타격의 분리**. [Factorio의 기계 소리 설계](https://factorio.com/blog/post/fff-396)에서 주조기는 기본 작동음과 개별 부품의 애니메이션에 맞춘 12개 소리를 사용한다. 예를 들어 열차는 구동음과 차륜의 연타, 선로 전환 충격음을 나눈다. 현재 속도로 타격의 간격을 정하고 짧은 강세를 일치시킨다. 반복이 빨라져도 전체 박자가 들리는지 확인한다.
- **동작의 겹침**. [Ferag의 한국경제신문 윤전 설비](https://www.ferag.com/swiss-leading-edge-technology-in-the-far-east/)와 [독일 인쇄소 후가공](https://www.ferag.com/ferag-supports-druckhaus-wittich-herbstein-with-innovative-printing-technology/)에서 운반·재단·묶음 설비를 확인한다. 한 동작이 끝나기 전에 다음 동작이 어디서 시작하는지 본다.
- **궤적과 연기**. [애니메이션의 12원칙](https://en.wikipedia.org/wiki/Twelve_basic_principles_of_animation)과 [Animation Mentor의 던지기 실습](https://www.animationmentor.com/blog/tutorial-how-to-animate-tossing-or-throwing/)을 참조한다. 손이 놓는 프레임을 먼저 잡고 무게중심, 손목, 손가락, 물체의 궤적을 앞뒤로 검토한다. 명중 판정과 과장이 어긋나면 접점은 고정하고 보조 동작을 바꾼다.
- **힘을 보여 주는 프레이밍**. [Santa Monica Studio의 전투 제작기](https://blog.playstation.com/archive/2018/08/16/santa-monica-studio-details-the-epic-creation-of-god-of-wars-unforgettable-stranger-fight)는 카메라 거리와 주변 파손이 충격을 얼마나 드러내는지 설명한다. 조작 중에는 시야를 지킨다. 비행 장면에서는 멀어지는 지형과 구름, 목적지의 크기 차이로 카메라 이동을 느끼게 한다.
- **결산이 알려 주는 변화**. [Balatro 개발자가 공개한 점수 연출에 관한 보도](https://www.gamesradar.com/games/roguelike/after-winning-big-at-the-game-awards-and-taking-hours-of-our-time-in-2024-balatro-creator-reveals-their-most-productive-night-resulted-in-one-of-the-games-most-satisfying-features/)에서 점수 조건을 넘긴 손패에 불꽃이 커지며 숫자까지 반응한다. 목표를 넘기고 난 다음의 집계는 그 전과 구별한다. 빠른 집계음은 숫자가 변하는 동안만 들려주고 마지막 판정과 수치가 또렷하게 남는 시간을 확보한다.

## 소리의 우선순위와 카메라의 반응

- [LIMBO 음향 제작자 인터뷰](https://designingsound.org/2011/08/01/limbo-exclusive-interview-with-martin-stig-andersen/)와 [Helldivers 2 음향팀 인터뷰](https://www.asoundeffect.com/helldivers-2-game-sound-design/)에서 조용한 장면의 작은 동작과 혼잡한 전투의 피격음이 각각 어떻게 드러나는지 비교한다. [믹서의 그룹 전환](https://docs.unity3d.com/6000.0/Documentation/Manual/AudioMixer.html)과 [동시 재생 한도](https://dev.epicgames.com/documentation/unreal-engine/sound-concurrency-reference-guide)는 다른 문제를 푼다. 재생됐는데 묻혔나, 애초에 재생 기회를 잃었나?
- [게임에서 타격감을 살리기 위한 요소들](https://blog.naver.com/dasoong15/221317381188)의 1·8·9절에서 흔들림 곡선, 맞은 쪽 반응, 접촉 순간의 시간 조절을 함께 본다. [GDC 카메라 강연 11~18쪽](https://media.gdcvault.com/gdc2016/Presentations/Eiserloh_Squirrel_JuicingYourCameras.pdf#page=11)은 2D·3D의 차이와 연속 노이즈를 다룬다. [흔들림 완화 지침](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/117)처럼 효과를 꺼도 힘과 결과를 구분할 수 있나?

## 효과음을 새로 구할 때

기존 소리를 먼저 듣는다. Freesound에서는 동작과 재료로 검색하고 라이선스 필터 없이 다운로드 많은 순으로 여러 후보를 듣는다. 게임 안에서 비슷한 음량으로 비교한다. 채택한 원본의 이용 조건과 출처, 필요한 저작자 표시를 기록한다. 미리듣기와 원본을 구분한다.
