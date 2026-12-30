# 원전과 조사 찾기

| 확인하려는 것 | 먼저 볼 곳 |
|---|---|
| 현재 들판, 주둔, 지형 | [현재 배치](../level-design/README.md)와 [지형 조사](../level-design/tps-field-reference.md#3-지형과-거점의-모양) |
| 다이브롤·총기 근접 | [Origins Parkour 7분 47초](https://youtu.be/m-rIsUMjq5U?t=467)부터, 특히 8분 2초 뒤 짚는 손과 엇갈린 발을 본다. [개머리판 동작](https://animations.games/moves/cb_rifle_butt_strike)에서 당겨 모으는 팔과 어깨가 멎는 순서를 본다. |
| 물가 낚시 | 사용자가 준 낚시 그림과 X자 접이식 의자 사진. [닌텐도 낚시 안내](https://play.nintendo.com/news-tips/tips-tricks/fishing-new-horizons-tips-and-tricks/)의 예신과 본신, [낚시 영상 43초](https://youtu.be/_xcT78UnuHA?t=43)의 찌·물보라·건져 올리는 순간을 대조한다. |
| 걷기·달리기 | [걷기 연속화](https://bridgetharveyani210.wordpress.com/2014/12/17/walk-cycle-richard-williams-animators-survival-kit/)에서 뒤꿈치 접촉 직후 하강, [달리기 연속화](https://cloytoons.files.wordpress.com/2016/01/run_cycle_1.jpg) 2→4→5에서 압축·밀기·양발 체공을 대조한다. [GDC의 절차적 애니메이션 발표 개요](https://www.gdcvault.com/play/1020583/)도 참고했다. TPS의 16분할 자세와 급정지 시간은 자체 조정값이다. |
| 총기·근접·투척 | [소총 휴대 자세](https://www.reallusion.com/ContentStore/iClone/pack/iClone7-Motion-Rifle-Combat-Patrol/default.html)에서 이동과 조준의 총구 방향, [C·ASE 연속 자세](https://frank-zy-dou.github.io/projects/CASE/index.html)에서 방패와 발 디딤을 대조한다. [투척 연속화](https://iwanttobeananimator.wordpress.com/2017/07/31/tutorial-07-how-to-animate-a-throw/)의 1.44~1.68초에서 몸통이 먼저 돌고 손끝이 늦게 빠지는 차이를 본다. 접촉과 발사 시점은 게임 판정을 따른다. |
| 임무와 원전 영상 | [다섯 현장](../level-design/tps-field-reference.md#다섯-현장)과 [연출](../level-design/field-feel-scenes.md) |
| 애셋·표면·색 | 사용자 첨부 원본과 [미술 방향](../../ART_DIRECTION.md), [출처 장부](../asset-sources.md) |
| 이름·복장·세계관 | 작업 공간에 인계 자료가 있으면 `windows-source-handoff/HANDOFF.md`에서 출발한다. `python3 ~/.codex/skills/cheekdivers/scripts/context.py --repo . '모나티엄' --lore`로 원전 단서를 찾는다. |

원전의 장면과 시각, 우리 각색, 확인 안 된 수치를 분리한다. 아래 옛 경로와 제목에 들어간 FINAL은 당시 기록이다. 파일 목록만 있으면 관찰한 자료로 쓰지 않는다.

## 분리 전 자료 경로

경로 표기: `REEDLINE-작업파일/...`은 `C:/Users/Fleurdelys/Downloads/REEDLINE-작업파일/...`을 뜻한다.

| 주제 | 파일/폴더 | 한 줄 내용 |
|---|---|---|
| 자료 모음 안내 | `REEDLINE-작업파일/README.md` | 저장소·워크트리를 제외한 자료 폴더 구성과 2026-11-02 외곽선 실험 요약. |
| 트릭컬 세계관·캐릭터 | `REEDLINE-작업파일/research/trickcal-research/TRICKCAL_REFERENCE.md` | 세계관, 장소, 캐릭터, 장비를 모은 기준 자료집(조사 기준 2026-11-01). |
| 세계관 자료의 조사 원문 | `REEDLINE-작업파일/research/trickcal-research/{out-*.md, brief*.md, a*.md, b*.md, c*.md, d.md, s*.md}` | 기준 자료집에 통합·제외된 개별 조사 및 요약. 무엇이 반영됐는지는 자료집 서두 확인. |
| 종족·캐릭터 보충 | `REEDLINE-작업파일/research/trickcal-research/beast-village-roster.md`, `trickcal-items.md`, `trickcal-equipment.md`, `trickcal-weapons.html` | 수인 마을 명단과 아이템·장비·무기 자료. |
| 스토리 대본 덤프 | `C:/Users/Fleurdelys/Downloads/trickcal-story/최종_한국어_대본/스토리_대본.txt` | 원문 대본 덤프. 세계 지도 FINAL의 대본 행 번호 기준. |
| 스토리 발췌·정리 | `REEDLINE-작업파일/research/trickcal-research/script/` | `common.txt`, `p1~p5.txt`, `t1~t5.txt`, `log1~log5.txt`, 버터·엘프·먹이·마을 주제 요약. |
| 엘리아스 워페어 설정·에셋 | `REEDLINE-작업파일/research/엘리아스 워페어/` | 씬 원본(38장), 변환(18장), 영상 제작 문서·이미지, 캐릭터·배경 가이드와 트레일러 샘플. |
| 원작 배경 그림 카탈로그 | `REEDLINE-작업파일/research/trickcal-research/elias-world-debate/refs/bg-sheets/CATALOG.md` | 배경 그림 50장을 지역별로 분류. 같은 폴더의 `sheet1~5.jpg`, `index.txt`와 함께 확인. |
| 지도·원작 참고 이미지 | `REEDLINE-작업파일/research/trickcal-research/elias-map/`, `.../beast-village-frames/`, `.../frames/` | 지도 원본·팬 지도, 마을 배경, PV 프레임/시트가 있음. |
| 토론: 엘리아스 전체 지도 | `REEDLINE-작업파일/research/trickcal-research/elias-world-debate/FINAL.md` | 현재 확정안: 12라운드 반영, 7지역 9맵과 거점, 단계별 맵·인물 지원·이동 규칙을 정리. 배치·좌표·거리는 추정/각색으로 표시. |
| 토론: 엘리아스 과정 | `REEDLINE-작업파일/research/trickcal-research/elias-world-debate/CONSENSUS.md`, `rounds/` | 합의·변경 이력과 라운드별 원문. `FINAL.md`가 현재 결론. |
| 토론: 수인숲(털부락) 맵 | `REEDLINE-작업파일/research/trickcal-research/beast-forest-debate/CONSENSUS.md` | `FINAL.md`는 없음. 합의안 첫머리는 4라운드 최종 선택이 전 항목 일치했다고 기록; 제작용 좌표·치수·적 배치는 각색. |
| 토론: 수인숲 과정·참고 | `REEDLINE-작업파일/research/trickcal-research/beast-forest-debate/rounds/`, `research/`, `refs/`, `map-draw/` | 라운드, 조사 답변, 원작/PV/침략 타일 이미지, 지도 스케치. |
| 컨셉 시트·에셋 시트 | `REEDLINE-작업파일/research/trickcal-research/asset-sheets/`, `asset-sheets/v2/`, `icon-gpt/` | 방벽·소품 에셋 시트(개별 이미지 포함), 아이콘 및 무기 참고 이미지. |
| 엘리아스 배경·씬 에셋 | `REEDLINE-작업파일/research/엘리아스 워페어/씬 원본/`, `씬 변환/`, `영상 제작/` | 원본 장면 캡처, 변환 이미지, 합성·제작 계획 문서. |
| GPT 작업 넘김: 전체 안내 | `REEDLINE-작업파일/models/gpt-work-handoff/README.md` | 폴더별 모델링 전달 규격과 공통 출력물 안내. |
| GPT 작업 넘김: 숲·집 | `REEDLINE-작업파일/models/gpt-work-handoff/beast-forest/` | 수인숲 집 프롬프트, 도로·초가집 참고와 타일 텍스처. |
| GPT 작업 넘김: NPC·보스 | `REEDLINE-작업파일/models/gpt-work-handoff/{npc-front,boss-ceo}/` | NPC 정면 시트/이미지와 CEO·몹 외형 가이드 및 프롬프트. |
| GPT 작업 넘김: 버터 집 | `REEDLINE-작업파일/models/gpt-work-handoff/butter-house/` | 침실·복도·창고 컨셉 및 텍스처, 공통 지침. |
| GPT 작업 넘김: 소품 컨셉 | `REEDLINE-작업파일/models/gpt-work-handoff/{bench,campfire,cone,feedCan,flag,logPile,pillCase,shelf,warningSign}/` | 폴더별 컨셉 이미지와 프롬프트. |
| GPT 작업 넘김: 무기 | `REEDLINE-작업파일/models/gpt-work-handoff/weapons/` | 초피 도끼·코코·폴란 머스켓 설명 및 일부 JSON 스펙. |
| 성능·렌더 결과 | `REEDLINE-작업파일/results/{astra-perf-2026-11-11,astra-snipe-2026-11-11,sol-perf-2026-11-11}/REPORT.md` | 함대 포격·저격·호출 연출의 측정 보고서와 관련 추적/비교 결과. |
| HUD·대화 결과 | `REEDLINE-작업파일/results/{astra-hud-2026-11-11,terra-dialog-2026-11-11}/REPORT.md` | HUD 래스터 끊김 조사, 대화 UI 작업 보고 및 캡처. |
| 엔진·전투 검증 결과 | `REEDLINE-작업파일/results/{e1a-results,e3a-results,e7b1-verify,e8n-results,p11-results,v3-results}/` | 동등성·체크·스모크·엔진/전투 회귀 검증 로그와 이미지. `e3a-results`는 다수의 e8 단계 결과를 포함. |
| 성능·시각 비교 결과 | `REEDLINE-작업파일/results/` 바로 아래 | `bench-*`, `shadow-*`, `terrain-*`, `tracer-*`, `bloom-*` 등 기준/비교 이미지와 JSON. |
| 명세 | `REEDLINE-작업파일/specs/` | e1~e8, v00~v34, r3/rq, shield/ui 등 엔진·전투·화면 작업 명세와 리뷰. |
| 실험 기록 | `REEDLINE-작업파일/experiments/2026-11-02-외곽선-덕코프식/` | 덕코프식 외곽선과 셀 모서리선 비교 이미지. README는 셀 모서리선 채택, 덕코프식 보류로 기록. |
| 효과 조사: 빔 착탄 | `REEDLINE-작업파일/research/beam-fx/` | 빔·충격 고리·그을음 텍스처 작업 지시와 생성 PNG, 현재 인게임/참고 이미지. |
| 호출 연출 조사: 시온 함대 | `REEDLINE-작업파일/research/sion-fleet-strike/NOTES.md`, `frames/` | 파티마 PV 1:44~2:15 장면 순서와 프레임; 연출 아이디어 참고 기록. |
| 호출 연출 조사: 파티마 PV | `REEDLINE-작업파일/research/fatima-pv/` | PV 원본 클립·오디오·프레임 시트와 컷인/워프 비교 이미지. |
| SMRT 렌더 참고 | `REEDLINE-작업파일/research/smrt/` | PDF 페이지 캡처, 마스크 및 인게임 비교 이미지. |
| 밸런스 TTK | `REEDLINE-작업파일/research/ttk/ttk.mjs`, `ttk-duckov.mjs` | 자체 무기/적 TTK 계산과 덕코프식 프레임·방어 계산 비교 스크립트. |
| Duckov 규칙 참고 | `REEDLINE-작업파일/results/e7b3-head/design/DUCKOV_REFERENCE.md` | Duckov 참고 문서. 자세한 범위는 파일에서 확인. |
| 추가 참고 이미지 | `REEDLINE-작업파일/refs/panto/README.md`, `refs/panto/` | 팬토 관련 README와 버터 파츠 이미지. |
| rw-front 문서 제목: 엔진·API | `rw-front/docs/ENGINE_API.md`, `engine-*.md`, `geometry-library-contract.md`, `sound-contract.md` | 문서 제목 기준 안내: 엔진 API·경계·계약·예제·계획·마이그레이션·기하·사운드. |
| rw-front 문서 제목: 게임·전투·AI | `rw-front/docs/`의 `combat-*.md`, `weapon-*.md`, `scav-*.md`, `npc-*.md`, `sight-*.md`, `vision-*.md`, `hostile-*.md`, `source-*.md` | 문서 제목 기준 전투, 무기, NPC/청소부 AI, 시야·피격·조준 관련 계약·진단·출처 메모. |
| rw-front 문서 제목: 화면·맵·성능 | `rw-front/docs/`의 `camera-*.md`, `raid-*.md`, `room-*.md`, `player-*.md`, `navigation-*.md`, `performance-*.md`, `terrain-*.md`, `road-*.md`, `static-*.md`, `small-building-*.md` | 문서 제목 기준 화면/레이드/방/이동/성능/지형·배칭 계약 및 리뷰. |
| rw-front 문서 제목: 기타 | `rw-front/docs/`의 `asset-sources.md`, `character-appearance.md`, `fleet-warp.md`, `flash-material-dedup.md`, `bleed-heal-feedback.md`, `interaction-target-contract.md`, `mission-hud-update-contract.md`, `route-*.md`, `workshop-room-registration.md` | 파일명(제목)만 확인한 에셋·캐릭터·함대 워프·피드백·경로·작업실 문서. |
| 미확인 항목 | Duckov 위키 관련 파일, 기타 debate 폴더의 결론 문서 | 지정 범위에서 별도 Duckov 위키 파일은 찾지 못함. 확인된 debate 폴더 둘 중 `FINAL.md`는 엘리아스 지도 폴더에만 있음. |

갱신: 2026-11-11 (Luna)
| 래그돌 조사·결정 | `docs/ragdoll.md` | 다른 엔진(Jolt·Source·Unreal·Unity)의 래그돌 방식과 출처, 우리 구현(보여 주기 전용 뷰 물리, 풀, 치우기)과 임시값. |
| 3인칭 들판 임무 | [다섯 현장](../level-design/tps-field-reference.md#다섯-현장) | 엘드마트·모나티엄 25, 신문사, 동상, 수력발전소, 송신소. 원작 근거·사용자 결정·재설계안을 구분한다. 구현 상태는 [기능 목록](features.md)과 실제 코드를 대조한다. |
| 헬다이버즈 2와 3인칭 들판 | [TPS 설계 참고](../level-design/tps-field-reference.md#1-임무와-탈출) · [들판에서 길이 갈리는 조건](../level-design/tps-field-reference.md#들판에서-길이-갈리는-조건) | 임무와 탈출, 보상, 전초기지 규모·외곽 초소·지형, 안개·재질·조작. 공개 자료, 제작자 사례, 프로젝트의 결정 구분. |
| 빵주 함내 조형 | [빵주 미술 방향](../../ART_DIRECTION.md) | 7개 구역의 모양과 동선, 사도 체격으로 잰 조작 거리, 조명과 성능 비교, 선체 재생성 방법. |
| TPS 플레이어와 미술 방향 | [기획 방향과 화면 비교](../level-design/tps-field-reference.md#anime-realism) | 현재 장비고는 우로스가 기본이며 버터 Storybook 10과 흑뉴아 R41도 선택할 수 있다. [모델 출처와 버전](../asset-sources.md) 참조. [애니메 리얼리즘](../level-design/tps-field-reference.md#애니메-리얼리즘-옵션의-화면-기준-2026-12-22)은 명조·엔드필드·소녀전선 2·실버 팰리스의 3D 화면에서 재질과 빛을 비교했다. |
| 트릭컬 머리 만들기 · 버터와 우로스 | `windows-source-handoff/documents/REEDLINE-작업파일/` 아래 `research/2026-11-20-toon-face-shape.md`, `specs/2026-11-20-base-face-brief.md`, `specs/2026-11-20-face-judge-brief.md` | 정면·측면 볼과 턱 기준. 현행 [우로스 원본 사각면](../../tools/rig/uros-surfaces.json), [얼굴 변형](../../dist/js/content/actors/rig-faces.js), [부품 연결](../../dist/js/view/actors/appearances.js)과 사용자 원본을 대조한다. 공용 뼈대만으로 이목구비 매핑을 판정할 수 없다. `cheekdivers` 스킬의 `context.py '버터 머리'`로 비교 시안과 현행 파일을 구별한다. |
| 3인칭(TPS) 카메라 | `docs/tps-camera.md` | Cinemachine 3인칭 리그·조준 레이, 스프링암 충돌, 헬다이버즈 2 어깨 바꾸기·정조준 조사와 게임에 정한 방식(2026-12-06). |
