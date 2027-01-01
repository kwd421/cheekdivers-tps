# 애셋 출처 장부

[직접 제작](#우리-애셋) · [과거 추출 기록](#클뜯) · [공개 자료](#공개자료) · [미확인](#미확인) · [외부 이용 조건](#외부-라이선스)

도입할 때 파일·원작자·원문 URL 또는 제작 근거·이용 조건·수정 내역을 함께 남긴다. 디자인 관찰에만 쓴 자료와 배포 파일을 나눈다.

게임에 들어가는(번들되는) 그림·소리를 출처별로 나눕니다. 새 애셋을 넣을 때마다 여기에 한 줄 추가합니다.

클라이언트에서 추출한 파일은 참고용으로만 봅니다. 새로 게임에 넣는 자료는 플레이를 직접 녹음하거나 그림을 새로 제작·재가공하는 등 별도로 만듭니다. 파일명 변경, 크롭, 형식 변환만으로 끝내지 않습니다. 아래 ‘클뜯’ 항목은 기존 사용 이력을 확인하기 위한 기록입니다.

- **우리 애셋**: 우리가 만든 것(GPT 그림, Hunyuan/Blender 모델, 코드로 그린 것, 직접 자른 것 중 원본이 우리 것)
- **클뜯**: 트릭컬 클라이언트에서 추출한 데이터(아틀라스, Spine 모델, 그 렌더)
- **공개자료**: 공개된 공식 자료(PV, 일러스트, 나무위키 아이콘, 플레이 녹음)에서 자른 것
- **외부 라이선스**: CC0 등 라이선스가 있는 제3자 자료
- **미확인**: 출처를 기록에서 확인하지 못한 것

## 우리 애셋

| 파일 | 내용 |
|---|---|
| `props/field/bigwood.glb` · `props/field/apple.json` · `ui-art/rr-bigwood.webp` | 사용자 프로젝트 모델 브랜치 `c8ddb085`의 `design/r41/bigwood/boarding/Bigwood-Embark.glb`를 TPS용으로 다시 내보냈다. 기존 골격과 조형을 유지하고 큰 텍스처를 WebP로 변환했다. 원본의 대기·보행·점검·웃음·사격을 편집했다. 손바닥 탑승과 도약 하차에 측면 보행, 사격 준비와 반동, 웃으며 뽀큐하는 동작을 추가했다. 투사체는 같은 모델의 사과 부분이다. 지원 선택 그림은 들판에서 직접 탑승한 화면이다. 이 프로젝트 안에서 사용한다. |
| `dist/js/view/world/{meadow-sheet,gouache}.js` | 풀잎·꽃이 핀 풀·이삭의 윤곽을 캔버스 곡선으로 직접 그린다. 지면의 붓 자국, 자갈과 암석층, 먼 산의 명암에는 프로젝트에서 생성한 기존 질감과 노이즈를 함께 쓴다. |
| `dist/js/engine/render/sunbreak.js` | 비 갠 하늘의 하늘빛, 구름, 빛줄기와 젖은 표면은 기존 게임의 노이즈 텍스처를 써서 직접 작성한 셰이더다. [스즈메의 문단속](https://suzume-tojimari-movie.jp/)의 맑은 하늘과 먼 풍경, [날씨의 아이](https://tenkinoko.com/)의 구름 사이로 드는 햇빛과 [너의 이름은.](https://www.kiminona.com/)의 황혼 색감을 관찰했다. 공식 이미지는 참고용으로만 보았으며 게임에 포함하지 않았다. |
| `sfx/structural-failure.mp3` | Sound에서 이 프로젝트용으로 생성한 구조재 파손, 낙석, 금속 파단, 철골 변형, 지면 충돌 다섯 효과음의 음높이·대역·레벨을 조정해 섞었다. 0초에 첫 파단, 1.55초에 잔해 충돌, 4.65초에 차단봉, 5.721초에 하중을 받는 철골, 7.363초에 바닥판 충돌과 돌 구르는 소리가 들어 있다. 배포 파일에는 합친 모노 녹음만 포함한다. |
| `view/world/geometry/{field-quarters,field-cladding,guard-post,r41-command,yard-paving}.js` | 사용자 제공 R41 네 장의 색·재료 대비와 [감시초소 시공 사진](https://www.portaking.com/observation-towers/guard-towers/)의 구조를 관찰해 만든 자체 절차 모델이다. 사진과 게임 원본 데이터는 넣지 않았다. |
| `ui-art/elfriday.webp` | 사용자가 준 엘리아스 데일리 뉴스 지면, [하이디 소개](https://youtu.be/NlOkmc6vaCo?t=49), 모나티엄 25 편의점 사건에서 각색한 취재 사진과 제호를 사용했다. 제미나이 작업에서 재구성한 삽화와 새로 쓴 기사로 앞면 9장, 뒷면, 필름, 인쇄 전 지면을 한 장에 조판했다. |
| `ui-art/eldmart-sign.webp`, `ui-art/eldmart-wrappers.webp`, `ui-art/eldmart-cooler.webp` | [모나티엄 25 행사 매장](https://note.com/togarashi73/n/n764572a77f51)과 [편의점 집기 사진](https://www.arneg.co.kr/en/installations/cu-convenience-store_02)을 참고했다. 간판과 과자, 음료 포장화는 OpenAI 이미지 생성으로 새로 그렸다. |
| `sfx/parcel-gate.mp3` | Sound로 생성한 포탈 개폐음에 같은 프로젝트의 `workbench.mp3` 포장지와 기포, `body-thud.mp3`와 `throw-whoosh.mp3`를 섞었다. 손을 떠날 때의 마찰음, 수납 충격 3종, 마지막 수납 뒤에 이어지는 폐쇄음이 들어 있다. |
| `view/world/statue-workshop.js` | 절삭기·금박 롤러·회전 손잡이·천·제막 줄은 자체 절차 모델이다. 기존 `props/ceo-drop.glb`의 복제본에 목재와 금박을 입혔다. |
| `view/world/mill-waterworks.js` | 수력발전소·물막이·수로·밭은 공용 수차와 공장 재질로 제작했다. 사용자 제공 배경의 색감과 당근·사탕수수 자료를 참고했다. |
| `ui-art/flight-deck.webp` | 2026년 12월 29일 교체 전의 작전 준비 배경화. 제공된 함교의 주황색 구조와 빵주 설정을 참고해 OpenAI 이미지 생성으로 만든 무인 갑판 각색화. 대원이 걷는 공간은 별도 3D 장면이다(2026-12-24). |
| `ui-art/captains-log.webp`, `mission-imprints.webp` | 2026-12-29 기존 귀환 일지와 빵 도장을 바탕으로 OpenAI 이미지 생성으로 그린 제본지와 완수·미완수 잉크 자국. 손잡이는 기존 `bun-stamp.webp`를 쓴다. |
| `ui-art/flight-log.webp`, `bun-stamp.webp`, `bun-seal.webp` | 2026-12-29 OpenAI 이미지 생성으로 만든 제본 원화, 나무 손잡이 인장, 찍힌 잉크. 사용자가 준 테마극장 장면의 잎과 별, 한쪽 볼이 나온 해를 바탕으로 빵주 비행일지 소품으로 각색했다. 사진·판정·대원 기록은 플레이 결과로 조합한다. |
| `loading-descent.mp4`, `loading-descent-{2,3,4}.mp4`, `ui-art/descent.webp` | 빵주 3000, 기존 강하 좌석과 우로스, 함교의 행성, 하늘, 화염과 구름 재질을 3D로 렌더했다. 소리 없는 60fps 영상과 첫 프레임. 현재 출격 인원에 맞춰 한 편만 로드한다. 로딩이 길면 4초 이후 구름 구간만 반복한다. |
| `props/bbangju-3000.glb` | 사용자 제공 브랜치 `assets/r41-bbangju-3000`의 빵주 3000(15e38ce5). 메시와 UV를 유지하고 4096픽셀 원화 한 장을 2048픽셀 WebP로 축소해 탑재. |
| `props/launch-seat.glb` | 2026-12-29 기존 빵주 조종석을 `tools/props/bridge_build.py -- launch`로 분리하고 회전 받침 대신 분사구 두 개를 모델링했다. [트릭컬 1주년 방송](https://www.youtube.com/watch?v=KwyszclDKD8&t=2977s)은 동작 참고용이다. |
| `props/bread.glb` | 제공된 조종석 그림과 [파티마을 소개 PV](https://www.youtube.com/watch?v=DDMUN1b8oXA) 미리보기, [공개 장면](https://trickcal.patima.kr/prelaunch/)의 작업실·식당·화분, 이미지 생성으로 만든 구도 시안을 참고해 Blender에서 직접 만든 선체와 가구. [기구와 조형 자료](../ART_DIRECTION.md)를 보고 `tools/props/bridge_build.py`로 재생성한다. 원목·가죽·빵의 무늬와 법선, Blender Cycles로 계산한 창과 등기구의 빛은 GLB에 포함했다. 총기와 항로는 실행할 때 게임 데이터에서 가져온다. 참고 이미지는 게임 파일에 포함하지 않았다(2026-12-25). |
| `props/bread-planet.webp` | 기존 빵주 창밖 행성의 지형·해안·구름 무늬를 구에 감기는 색상 지도로 구웠다(2026-12-25). |
| `props/bread-ring.webp` | 기존 빵주 측면 창밖 고리 행성의 색상과 투명도를 구웠다(2026-12-25). |
| `view/world/geometry/flight-deck.js`, `deck-fittings.js`, `deck-surfaces.js` | 행성·태양·위성·계기판·작전 도표 및 표식을 직접 제작하고 전투용 주무기 모델을 장비고에 재사용했다(2026-12-25). |
| `ui-art/rr-support.webp` | 3인칭 장비고에서 보는 지원 호출 12종. 게임 안에서 촬영한 장비·기체·착탄 장면을 640×320씩 3열 4행으로 묶었다. 12번째 칸은 들판에서 왕사탕을 발사하는 피칭머신이다. 각 호출이 쓸 칸은 `content/ready-media.js`에서 고른다(2026-12-29). |
| `ui-art/rr-statue.jpg`, `rr-mill.jpg`, `rr-relay.jpg`, `rr-eldmart.jpg`, `rr-press.jpg` | 2026-12-29 다섯 현장을 현재 3인칭 게임 장면에서 1520×1070으로 촬영해 760×535로 저장했다. 금박 동상, 엘프라이데이의 제호와 윤전기, 중계소의 접시, 마트 정면과 운반 트럭, 물이 흐르는 수력발전소다. 출격과 미완수된 현장의 결산에 쓴다. |
| `view/world/geometry/citadel.js`, `geometry/props.js`, `field-stalls.js` | 사용자 제공 산성 사진의 석재와 탑, [크라크 데 슈발리에](https://whc.unesco.org/document/152104)의 꺾인 접근로와 이중 성곽, [호엔잘츠부르크](https://www.festung-hohensalzburg.at/en/your-visit/accessibility)의 고저차를 참고했다. 성벽, 철망, 매장, 중계탑과 화면은 코드로 제작했다. |
| `view/combat/apostle-dive.js`, `content/fx/reinforce-pod.js` | 사용자가 2026-12-24에 보낸 파티마 영상에서 공중 자세와 꼬리의 색을, 착지 그림 두 장에서 흙 테두리와 얼굴 높이를 참고했다. 기존 캐릭터 리그에 직접 만든 동작과 절차적 흙더미와 불꽃을 적용했다. |
| `view/world/machine-finish.js`, `content/actors/grey-machine.js`, `view/world/geometry/props.js` | 차량 공용 표면 지도와 수송기, 보급 가방, 운송 상자를 코드로 제작했다. 모나티엄 금속 벽과 기존 사탕·가방 그림, 엘프 배경 3번의 상자를 참고했다. |
| `weapons/diana-axe.glb`, `weapons/polan-musket.glb`, `item-art/diana-axe.png` | 사용자가 준 모델(2026-11-27, ornate_battle_axe_cartoon_2k·ornate_rifle_cartoon_2k), 텍스처 1024로 줄임. 아이콘은 모델 렌더 |
| `weapons/taida-w1.glb` | 돌격소총은 기존 실루엣과 손잡이·총구 위치에 맞춰 `tools/props/taida-w1.mjs`로 다시 모델링했다. 자체 제작한 16×16 베이스 컬러·법선·금속성·거칠기 아틀라스를 쓴다. |
| `weapons/taida-w2.glb` 텍스처 | 기관단총의 베이스 컬러·노멀·메탈·러프니스는 Gemini가 레퍼런스와 UV로 그림(2026-11-29, 2K→1024) |
| `item-art/{gun-carbine,gun-smg,gun-shotgun,gun-marksman,the-exit,polan-musket,colt-cobra}.png` | 게임에 쓰는 3D 총기 7종을 옆에서 정투영했다. 콜트는 총구가 수평을 향하게 노드 회전을 보정했다. |
| `weapons/{taida-w2,taida-w3,taida-w4,canna-cannon}.glb` 메시 정리 | 기존 텍스처·UV·정점 위치를 보존하고 중복 또는 면적 없는 면을 제거했다. Three.js로 각도에 맞춰 표면 법선을 재계산했다. |
| `weapons/{taida-w1,taida-w2,taida-w3,taida-w4,m1911,raging-bull}.glb` 원거리 모델 | `node tools/props/taida-lod.mjs`로 기존 모델에서 먼 단계의 삼각형 목록만 만들었다. 재질과 정점 데이터를 두 단계에서 공유한다. |
| `weapons/canna-cannon.glb`, `item-art/canna-cannon.png` | 칸나의 대포: Claude가 블렌더 화면에서 직접 모델링(2026-11-28), 텍스처는 Gemini(2K→1024). 아이콘은 모델을 게임 셰이더로 렌더 |
| `dist/js/engine/render/actors/toon-matcap.js` 금속 매트캡(크롬·금) | 코드로 그린 것(로드 때 생성, 이미지 파일 없음) |
| `textures/ground/field_relief.webp` | Poly Haven [Leafy Grass](https://polyhaven.com/a/leafy_grass) (Charlotte Baglioni)와 [Grass Path 2](https://polyhaven.com/a/grass_path_2) (Rob Tuytel), [CC0](https://polyhaven.com/en/license). `tools/props/field-relief.mjs`에서 잎의 명도·가림·법선과 자갈의 명도·법선을 읽고, 직접 그린 풀의 접힌 결을 더해 512² 데이터 텍스처로 묶었다. |
| `dist/js/view/combat/support-deliveries-view.js` | 코드로 만든 보급 포드와 기존 군용 상자 모델 재사용 |
| `js/view/combat/support-deployable-models.js` 포터 짐칸 유인 기관총 | 기존 게임용 총열·몸통·탄띠·탄통·회전 받침을 재사용했다. [MVTF 소장품의 양손 손잡이와 탄통](https://commons.wikimedia.org/wiki/File%3AM2_Cal._.50_machine_gun_reciever%2C_ammunition_box%2C_mount_handles_DSC_1005_%2811775604705%29.jpg), [윌리스 MB 전시 차량의 기둥식 거치대와 총열 덮개](https://commons.wikimedia.org/wiki/File%3A1943_Willys_MB_US_Army_Jeep_at_2015_Rockville_Show_3of3.jpg)를 참고해 코드로 조립했다. 사수 발판은 체형에 맞게 각색했고 사용자 제작 엘드르 문양판은 탄통 옆으로 옮겼다. |
| `props/canoa.glb` | 사용자 제공 Gemini 재가공 삼면도 `canoa_3view_v6_pack.zip`으로 모델과 UV를 만들었다. 플레이어의 공용 65본에 얼굴과 장식용 22본을 더했다. [참고 영상](https://bbs.ruliweb.com/community/board/300143/read/77742556)에서 초당 50장씩 추적한 화면 좌표를 3D 대기·시선·발사·연사·쓰러짐 동작에 옮겼다. 가려진 관절과 깊이, 손가락은 추정했다. 정점당 4바이트인 `_SCATTER`에 피부·머리 영역과 얼굴 좌표를 담았다. 볼은 원래 표면의 반투명 피부와 그 아래 최대 1.35mm 깊이에 있는 홍조 메시로 나뉜다. 피부·머리카락의 반사와 투광은 게임 셰이더가 계산한다. `tools/props/canoa-{build,tracks,motion}.mjs`와 `tools/props/cheek-layers.mjs` 참조. 시트와 영상 원본은 배포에서 제외했다. |
| `butter-v6.glb` | 이전 시안이다. 현재 장비고는 아래 Storybook 10을 쓴다. 사용자가 새로 제공한 `butter_3view_official_v6_pack.zip` 삼면도로 플레이어 버터의 머리·의상·손발·눈과 표정, 꼬리를 조형했다. 꼬리는 뒷모습 기준으로 배치했다. 볼은 캐노아와 같은 방식으로 원래 표면에서 최대 1.2mm 들어간 홍조 메시를 쓴다. 피부와 홍조가 표정 7개 및 관절 가중치를 공유한다. `tools/props/butter-build.mjs`에서 공용 플레이어 뼈대에 맞춰 만들며 동작은 기존 `common-body.glb`에서 공유한다. |
| `dist/js/view/combat/{mortar-model,mortar-mascot}.js` | [참고 동작](https://bbs.ruliweb.com/community/board/300143/read/77742556)과 Gemini가 재구성한 v2 문어·박격포 분해도의 비례와 색을 참고했다. 삼각대·거치대·포신·불가사리와 헬멧 쓴 문어는 코드로 조립했다. |
| `dist/assets/props/fur-village/sentry-turret.glb` 무장 트럭 짐칸 총 | 제미나이가 사용자 컨셉(`REEDLINE-작업파일/models/truck-turret/gemini-concept-1.png`)으로 만든 로우폴리 모델. 원본 스크립트 `REEDLINE-작업파일/models/truck-turret/gemini/build.py`, 게임용은 그 사본 `build_reedline.py`(우리 색·사탕 탄띠; 탄통·센서 좌우를 컨셉대로 뒤집음; 총만 기울도록 요크 팔 사이를 비운 머리). 머리판 문양: 사용자가 트레일러 작업에서 만든 엘드르 세계수 문양 SVG(`Downloads/Astra Motion Graphic/eldr-svg/eldr-logo.svg`)를 같은 스크립트가 1024×1088 그림(위 64px 흰 띠, 아래 1024×1024 짙은 산호색 판 + 어두운 테두리 1px의 금색 문양, 언샵 마스크로 선명하게)으로 구워 GLB에 넣음 |
| `item-art/` 장비·가방·헬멧·조끼·부착물·설계도·귀중품·열쇠·퀘스트·짱돌·새총 (29개, f14f64c) | GPT 그림 |
| `item-art/tools, plate, fuel, medicine, filter, powder, weapon-parts` | GPT 그림 |
| `view/fx/candy-rounds.js` | 기존 왕사탕 그림의 나선 줄무늬와 띠를 입체에 맞게 전개했다. 별사탕은 같은 항목의 별사탕 그림을 양쪽의 굴곡진 면에 매핑했다. |
| `item-art/ammo-candy, ammo-macaron, ammo-rock, ammo-star` | GPT 그림 |
| `vfx/candy/*` | 위 탄약 아이콘을 잘라 만든 조각 |
| `item-art/gun-glock, marie-dynamite, random, explosive-muffin-burst` | GPT 그림(머핀 폭발은 원작 아이콘을 GPT가 새로 그림) |
| `item-art/gun-m1911, gun-raging-bull` | 권총 3D 모델 렌더 |
| 버터·디아나·무기·총 GLB | Hunyuan 3D + Blender. 원작 그림을 입력으로 씀 |
| `elves/taida-r41.glb` | 사용자 제공 브랜치 `assets/r41-bbangju-3000`의 베레모 장교 V24 (`932c430d`). `design/r41/characters/taida.glb`의 얼굴·볼·표정과 베레모를 세 거리 단계에 유지한다. |
| `elves/{allet,layze}-r41.glb` | 같은 브랜치의 `15e38ce5`에서 받은 알레트와 레이지. 바이저와 붉은 헬멧을 유지한다. |
| `characters/{butter,renewa}.glb` | 같은 브랜치의 버터 Storybook 10 (`ed48a0a1`)과 흑뉴아 R41 Lash (`61ffaa71`). 원본은 `design/r41/characters/`에 둔다. `tools/rig/pack-r41.py`가 거리별 표면과 고유 장식 동작을 묶는다. 몸의 동작은 `common-body.glb`를 공유한다. |
| `design/r41/common/{common-head-v24,common-body-armfit}.glb`, `design/r41/equipment/renewa-headset.glb` | 같은 브랜치의 공용 두상과 의상 작업용 바디, 흑뉴아가 이미 착용한 헤드셋의 단품이다. 별도 다운로드는 없다. [의상 연동 및 재생성](../tools/common-body/r41-fit.md) 참조. |
| `elves/taida-field-r41.glb` | 기존 프로젝트의 `a2de166b:dist/assets/elves/taida.glb`를 `design/r41/characters/taida-field.glb`로 보존해 기존 헤드셋 일반병의 원래 UV와 무늬에 R41 배색을 적용했다. |
| `weapons/r41-*.glb` | 사용자 제공 `15e38ce5:design/r41/equipment`의 Bell·Aegis·Helios·Kite 두 종을 같은 패커에서 변환했다. 편집용 원본은 공개 폴더에 넣지 않는다. |
| `elves/{taida,layze,allet}.glb` 몸(LOD0·LOD1) | Tripo 스마트메시(타이다 v9, 레이즈 v2, 알레트; 2026-11). 먼 단계(LOD1)는 같은 모델을 Tripo 리토폴로지 2,000으로 줄이고 색·법선·웨이트를 LOD0에서 옮김. 레이즈 헬멧 이음선은 텍스처에 그리고, 원작에 없는 손가락 선은 지움. 뼈대·클립·이름은 이전 GLB 그대로(팔 관절만 새 팔 중심선으로 옮김). 작업 파일 `REEDLINE-작업파일/models/elf-soldiers/smartmesh/retopo2k/`, 이전 GLB `REEDLINE-작업파일/models/elf-soldiers/game-2026-12-12/` |
| `elves/taida.glb` 헤드셋 컵 | 우리 모델(링+고깔), 텍스처는 Gemini(`REEDLINE-작업파일/models/elf-soldiers/smartmesh/gemini-headset-cup/`) |
| `js/view/actors/weapon-builders.js` 알레트 방패와 유탄발사기 | 기존 방패병의 방패판과 짧은 발사관을 엘프 장비로 각색했다. 알레트 전투 참고도(`sprites/allet-idle.png`)에서 관측창, 네 고정점이 있는 보강판, 긁힌 도장과 색을 확인했다. 게임용 도형은 기존 무기 부품으로 조립했고 원본 이미지는 사용하지 않았다. |
| `elves/allet.glb` 바이저 | 우리: 이전 GLB의 바이저(판·테두리·철망·볼트) 곡선을 새 헬멧에 맞춤. 가운데 가로줄 하나, 힌지는 바이저의 볼트(Tripo 헬멧에 붙어 나온 볼트는 잘라 냄). 두 단계(832 / 224삼각형) |
| 기계 종족 회색 임시 모형 12종 (`content/actors/grey-machine.js`) | 우리: 상자·원통·구·원뿔을 코드로 조합한 임시 형태, 원작 디자인을 따르지 않음(2026-11-21). 파일 에셋 없음 |
| 벌레 종족 회색 임시 모형 11종 (`content/actors/grey-swarm.js`) | 우리: 기본 도형을 코드로 조합한 임시 형태, 원작 디자인을 따르지 않음(2026-11-21). 파일 에셋 없음 |
| `drones/ground-drone-v3.glb` 지상 드론 | 사용자 작업 파일 `REEDLINE-작업파일/models/drones/rig/ground-drone-v3.glb`에서 복사. 몸체·내장 총열·다리 4개의 전용 리그와 걷기·사격·쓰러짐 클립 포함. TPS에서 쓰러짐 클립의 루트와 네 다리만 재키잉했다. 30fps 기준 2프레임 준비, 10프레임 정점, 18프레임 등 착지 후 두 번 반동하고 74프레임까지 다리를 젓다 멎는다 |
| `drones/air-drone-v4.glb` 비행 드론 | 사용자 작업 파일 `REEDLINE-작업파일/models/drones/air-bake/air-drone-{rigged,lod}-v4.glb` 및 `air-drone-report-v4.md`. 우측 회전판 위치를 보정하고 우측면과 하부 외장을 복원. 근거리·원거리 메시(11,698 / 4,810 삼각형)를 한 리그에 묶고 기존 게임 좌표계와 호버링·추락·총열별 사격 클립 구성을 유지 |
| `props/showcase/grandeur.glb` 1세대 그랜저(가까운 단계 16,167삼각형, 먼 단계 5,342) | Hunyuan 3D 리토폴로지, 텍스처는 컨셉 그림에서 투영 후 실차(91년식) 사진 기준으로 보정(Astra v7, 기본색만), 전조등·현대 마크 오너먼트 메시 수정(Astra v8·v9), 칠해진 반사 제거·범퍼 윗면 검정·전조등 소등 반사판(Astra v10), 범퍼 윗면 무늬 제거(Astra v11), 차 전체 뾰족한 조각·끊긴 크롬 띠 정리(Astra v12), 바퀴 재작업(Astra wheels out3: 원본 휠 사진을 회전축에 맞춘 회전체에 다시 입힘). 차체를 트라이포로 리토폴로지하고 옛 모습을 구워 옮김(2048·먼 단계 1024), 그려진 문 선대로 문을 자르고 두께·문틀·어두운 실내를 붙임, 바퀴는 같은 회전체를 한 칸 걸러 줄임(`tools/props/vehicle_bake.py`·`vehicle_door.py`·`vehicle_split.py`, 2026-12-13). 기존 재질로 조수석과 뒷문 두 개를 분리하고 창을 내린 뒤 좌석을 붙임(`tools/props/vehicle_passengers.py`). 후드와 휠캡의 H, 그릴과 트렁크의 문구를 제거하고 창틀·그릴·등화류의 경계를 보강함(`tools/props/vehicle_trim.py`, 2026-12-22) |
| `tig.glb`, `rufo.glb`, `beni.glb` 사료스탕스 티그·루포·베니 | Hunyuan 3D(텍스처 포함, 2026-11-11) + Blender로 버터 뼈대·KayKit 대기 동작 입힘. 입력은 GPT 컨셉 그림(`gpt-work-handoff/npc-*`). 베니 꼬리는 원화에 맞춰 짧게 줄임 |
| `boss/ceo.glb` 에피드 대표 SD(히든 보스 1페이즈, 12,838삼각형, 2048 JPEG 기본색 1장) | 우리: GPT 컨셉 그림(`gpt-work-handoff/boss-ceo/ceo-front-v2.png`) → Hunyuan 3D → Astra 리깅(버터와 같은 뼈 이름 17개, 대기·걷기·달리기·몸통 공격·쓰러짐 등 클립 10개 새로 작성). 원본 4096 PNG 3장(29.5 MiB)에서 게임이 쓰는 기본색만 2048 JPEG로 줄임(2026-11-14) |
| `props/fur-village/marked-feed-crate.glb` 요정 얼굴 표식 사료 상자(750삼각형, 텍스처 2장) | Claude가 Blender로 제작. 표식 그림은 GPT 작업 |
| `props/showcase/compoundWall.glb` 담장 패널·기둥 | 자체 모델(Terra). 기존 콘크리트·철조망과 텍스처를 재사용해 연결용 씬을 추가. `tools/props/compound-wall-parts.mjs`로 재생성 |
| `props/fur-village/anvil.glb`, `workbench.glb` 바나 대장간 모루+망치·작업대 | Claude가 Blender로 제작(단색 재질) |
| `props/fur-village/burrow-house.glb` 털부락 살림집(잎 지붕 굴집, 28,000삼각형, 단일 재질) | GPT 컨셉 그림(`BG_BurrowHouse/burrow-house-concept-v2.png`) → Hunyuan 3D → Astra 경량화(감량·UV 재전개·색/노멀 굽기) |
| `props/fur-village/porter2.glb` 사료 운반 트럭(흰색 현대 포터2 슈퍼캡, 가까운 단계 11,768삼각형, 먼 단계 3,829) | 우리: GPT 컨셉 그림 → Hunyuan 3D → Astra 정리(감량, 적재함·차대·바퀴·후면 재구축). 실차 제원 그림(옆·앞·뒤) 참고해 치수 맞춤. 앞유리 귀퉁이 뿔·지붕 원뿔·창 가장자리·범퍼 아랫단 정리(`tools/props/porter2_clean.py`), 문 선대로 운전석 문을 자르고 두께·문틀·어두운 실내를 붙임, 먼 단계의 캡은 트라이포 리토폴로지에 모습을 구움(`vehicle_bake.py`·`vehicle_door.py`·`vehicle_split.py`, 2026-12-13). 기존 재질로 조수석 문을 분리하고 창을 내린 뒤 좌석을 붙임(`tools/props/vehicle_passengers.py`). 앞뒤 H, 번호판·양쪽 문의 차명, 적재함 뒤 적재량 표시를 제거하고 창틀·패널·전조등·그릴의 경계를 보강함(`tools/props/vehicle_trim.py`, 2026-12-22) |
| `props/speaki/speaki-mount.glb` 스피키 탈것(79,422삼각형, 뼈 27개, 클립 Idle·Crawl·Crawl_Fast, 탑승 모프·좌석·RiderSocket) | 우리: 공식 피규어 사진 → Hunyuan 3D → Astra 수정(얼굴 정리·리깅·클립·탑승 모프, `REEDLINE-작업파일/models/speaki/astra2/deliverables/Speaki_Mount.glb`). 게임 사본은 4096 기본색 PNG만 같은 해상도 JPEG로 바꿈(15 → 8.4 MB, 2026-11-15), 안 쓰는 둘째 UV를 빼서 7.9 MB(2026-12-13) |
| `props/boss-house/home_*.glb` 대표의 집 가구·가전 47종(거실·주방·침실·세탁·현관, 각 1,400삼각형 이하, 텍스처 없는 단색 재질) | 우리(자체 제작): Terra 작업자가 Blender로 제작(2026-11-14, `REEDLINE-작업파일/models/home-props/{living,kitchen,bedroom}`). 같은 세트의 욕실 5종(욕조·변기·세면대·수건걸이·욕실 휴지통)은 게임에 넣지 않음 |
| `props/field/field_*.glb` 들판 소품 19종(바위·절벽 덩이·통나무·그루터기·여울 돌 10종, 돌담·울타리·바리케이드·술통·상자·천막·노점·초소·수레 9종, 각 1,000삼각형 이하, 텍스처 없는 단색 재질) | 우리(자체 제작): Terra 작업자가 Blender로 제작(2026-11-17, `REEDLINE-작업파일/models/field-props/{natural,built}`) |
| 디아나 렌더 수정본 | GPT 수정. 원본은 Spine 렌더 |
| `textures/beast-forest/tile_*` 바닥·벽 타일 10장 | GPT 그림(솔, 수인 마을 배경 참고). `tile_dirt_road`는 같은 색을 방향 없는 얼룩으로 다시 배치(`tools/textures/mottle.py`) |
| `textures/ground/tile_harbor_dirt.webp` | 항구 흙길 타일. GPT Work 그림(이 게임용, 2026-11-15) |
| `textures/ground/tile_gravel_path.webp` | 자갈길(항구 서쪽 길, 조차장 건널목) 타일. GPT Work 그림(이 게임용, 2026-11-15) |
| `textures/ground/tile_railyard_ochre.webp` | 조차장 황토 작업로 타일. GPT Work 그림(이 게임용, 2026-11-15) |
| `textures/ground/tile_park_path.webp` | 진료소 공원 길 타일. GPT Work 그림(이 게임용, 2026-11-15) |
| `textures/ground/tile_concrete.webp` | 콘크리트 바닥·벽(조차장·진료소·제재소·지하실·벽돌 건물) 타일. GPT Work 그림(이 게임용, 2026-11-15) |
| `textures/ground/tile_quarry_ground.webp` | 제재소 채석장 바닥 타일. GPT Work 그림(이 게임용, 2026-11-15) |
| `textures/ground/tile_track_ballast.webp` | 선로 밑 자갈 타일. GPT Work 그림(이 게임용, 2026-11-15) |
| `hint-art/roll` 바닥 안내 구르는 버터 선화 | GPT 그림(버터 원작 그림 참고), 흰 크레용 결은 우리 처리 |
| `hint-art/mouse` 바닥 안내 마우스 선화 | 코드로 그림(파이썬) |
| `crayon-paper.png` 크레용 선의 종이 결(높이 그림) | 얼굴 시험 페이지 crayon66의 종이 텍스처(우리 처리: 밝기 고르게) |
| 머리 위 말풍선(`ui/story/speech-bubble.js` SpeechBubble) | 직접 그림(트릭컬 스토리 영상 모양 참고) |

## 클뜯

| 파일 | 출처 | 쓰는 곳 |
|---|---|---|
| `sprites/komi*` | Spine 전투 렌더 | 튜토리얼 잠자는 코미 |
| `sprites/` 타이다·알레트·레이지 | Spine 전투 렌더 | 화면에 안 나옴, `elf-sprite-appearance.js` import로 번들만 됨 |
| `ui-art/ready-1, ready-2, ready-3, ready-4` | 트릭컬 스토리 배경(털부락 숲·정령산 호수·공장 지대·마녀 마을)을 잘라 씀, 사용자 지시 2026-11-30 | 준비 창 카드 배경 |
| `calls/sion-face.png` | 시온 Spine 모델 | 저격 스코프 |
| 대화 상자 외곽선·그림자·광택점·화살표(`content/story/story-frames.js`, `css/dialog.css`) | 원작 대화창 디자인 재현. 트릭컬 테마극장 생성기(acherium.github.io/trickcal-cg-generator)의 상자 그림을 트레이스·수치 측정, 이미지 파일은 없음 | 스토리 대화창 |

## 공개자료

| 파일 | 출처 |
|---|---|
| `item-art/marshmallow, marshmallow-m, marshmallow-l, budeul-cloth, cardboard-armor, sseurarim, explosive-muffin` | 나무위키 트릭컬 아이콘 |
| `item-art/soft-wood, iron-powder, coil-wire, circuit-piece, battery-pack` | 나무위키 교단 재료 아이콘 |
| `item-art/fist.png` | 스플래시 일러스트에서 자름 |
| `calls/sion-fleet-cutin.webp`, `fleet-ships.png`, `warp-gate.png` | 공식 PV 프레임 |
| `voice/sion-fleet.mp3`, `voice/call-key.mp3` | 공식 PV 오디오 |
| `sfx/orbital-118-land.mp3` | 사용자가 지정한 [공식 특별 영상](https://youtu.be/Rdx-sL1nYV8?t=2)의 “회사가 불에 탄다아!”(약 2.30~4.28초)에서 배경음을 줄이고 기존 CC0 녹음 `dodge.mp3`의 종소리와 `body-slam.mp3`의 충격음을 섞었다. |
| `sfx/muffin-blast.mp3`, `sfx/muffin-soft.mp3` | 트릭컬 리바이브 플레이 녹음(사용자). 대푝탄은 1.6초 원음, 일반 아군 폭발은 길이와 음정을 유지하고 고음과 발음 중간의 음량을 조정. |
| `props/ceo-drop.glb` | 프로젝트의 `boss/ceo-giant.glb`에서 투하용 팔 교차 자세를 굳히고 각진 얼굴과 하체 비율을 맞춘 정적 메시. |
| 3인칭 전투 음악 | 선택 시에만 YouTube 플레이어에서 재생한다. 에피드게임즈 [Gold Thief Attack](https://www.youtube.com/watch?v=QrftIio3xkY) · [City Night](https://www.youtube.com/watch?v=8Y-wY2kZmZ0), 개별 영상 [Trick Or Treat](https://www.youtube.com/watch?v=HNeR44LeCzs) · [We're In Trouble](https://www.youtube.com/watch?v=kN2fpUiKqU0) · [Monatium](https://www.youtube.com/watch?v=HVbsQPo-rRk). [Warak의 곡 목록](https://www.youtube.com/watch?v=8kKIzim7ZqU)과 대조했다. 음원과 영상 파일은 번들에 포함하지 않는다. |
| `item-art/chopi-axe.png` | 원작 그림에서 자름(사용자 확인, 어느 그림인지는 기록 없음) |
| `voice/butter-*` | 사용자가 직접 플레이 녹화해서 자름 |
| `loading-butter.mp4` | 구글 검색 "멜트다운 버터 GIF"에서 가져옴 |
| `title-horizon.jpg` | 엘리아스 워페어 키아트로 보임 |
| `boss/ceo-idle.png` 히든 보스 2페이즈 얼굴(상반신, 눈 검은 띠) | 실사: 게임톡 기사 사진(gametoc.co.kr idxno=102399, "인권 안경" 사진)을 잘라 배경을 지움(우리 처리). 실존 인물 사진·언론사 사진이라 저작권·초상권 확인 안 됨 |
| `boss/ceo-giant.glb` 히든 보스 2페이즈 거인(PS1풍 저폴리 1,724삼각형, 뼈 17개, 클립 13개, 일자 선글라스·레이저 발사 소켓) | 메시·리그·클립·선글라스는 우리(Blender, `REEDLINE-작업파일/models/ceo-ps1/out6`). 얼굴 텍스처는 `boss/ceo-idle.png`와 같은 실사 사진(게임톡 기사 사진)에서 잘라 입힘: 저작권·초상권 확인 안 됨 |

## 미확인

| 파일 | 내용 |
|---|---|
| `sfx/speaki-*.mp3` 스피키 목소리 8개(좋아요!, 스피키 스피키, 에으, 으앙, 에, 열심히 했는데, 좋아요 좋아요 2종) | 사용자가 준 WAV(`REEDLINE-작업파일/models/speaki/drive/voice`)를 모노 mp3로 변환. 원 녹음의 출처는 기록 없음 |

## 외부 라이선스

- `dist/assets/fonts/one/`은 [원스토어 공식 글꼴](https://onestorecorp.com/sv/fordev_font/)의 POP 원본 OTF를 게임 화면에 임베드한다. 저작권은 ㈜원스토어에 있으며 글꼴만 별도로 판매·수정·재배포하지 않는다.

CC0·라이선스 효과음 팩, KayKit 애니메이션, 폰트(Pretendard, Jua) 등. 각 팩의 라이선스 파일을 따릅니다.

| 파일 | 출처 |
|---|---|
| `fx/gate-grain.webp`, `fx/gate-surface.png` 적 증원 차원문·주둔지와 임무 설비 | ambientCG [Metal010](https://ambientcg.com/view?id=Metal010), [Metal027](https://ambientcg.com/view?id=Metal027), [Metal030](https://ambientcg.com/view?id=Metal030), [Metal038](https://ambientcg.com/view?id=Metal038), [CC0](https://docs.ambientcg.com/license/). 네 재질의 명도를 WebP에, OpenGL 법선 XY·거칠기·금속성을 PNG의 RGBA에 같은 순서로 배치했다. |
| `fx/yard-sheet.webp` 생활관·초소·정비대 금속 외장 | Poly Haven [Box Profile Metal Sheet](https://polyhaven.com/a/box_profile_metal_sheet) (Amal Kumar), [Corrugated Iron 02](https://polyhaven.com/a/corrugated_iron_02) (Sergej Majboroda 촬영, Jenelle van Heerden 처리), [CC0](https://polyhaven.com/license). 두 판재의 1K 원본으로 416×448 데이터 맵을 만들었다. RG에 OpenGL 법선 XY, B에 재질별 평균을 보정한 명도·높이·가림, A에 거칠기를 넣었다. 도장 색과 비에 씻긴 자국은 설비 셰이더에서 계산한다. |
| `sfx/car-*.mp3` 자동차 시동·공회전·기어·주행 | CC BY 4.0, Freesound 19025 "Car start and drive" by han1 (출처 표시 필요, `sfx/LICENSE.txt`) |
| `dist/js/engine/lib/vendor/d3-delaunay.js` (코드, 번들됨) | d3-delaunay(ISC, Mike Bostock)·delaunator(ISC, Mapbox)·robust-predicates(Unlicense, Vladimir Agafonkin) 압축본. 사용자 맵 생성기 v10.1 zip의 `web/vendor/d3-delaunay.js` 그대로(버전 표기 없음). 라이선스 원문은 옆의 `d3-delaunay-LICENSE.txt`, 빌드가 `dist/THIRD_PARTY_LICENSES.txt`에 넣음 |
| `sfx/drone-rotor.mp3` 공중 드론 로터 루프(4.2초) | CC0 1.0, Freesound 578270 "drone DJI.wav" by bruno.auzet (사용자 제공 2026-12-18, 페이지에서 라이선스 확인, `sfx/LICENSE.txt`) |
| `sfx/boss-inhale.mp3` 보스 숨 들이쉬기 | CC0 1.0, Freesound 169931 "Gasp Inhale" by u3190 (각 페이지에서 라이선스 확인, 2026-11-15, `sfx/LICENSE.txt`) |
| `guns/canna-cannon-out.mp3` 칸나의 대포 발사음 | CC0 1.0, Freesound 127845 "Tank fire Mixed" by GaryQ (페이지에서 라이선스 확인, 2026-11-28, 앞 1.5초, `guns/LICENSE.txt`) |
| `sfx/boss-grunt-1..3.mp3` 보스 기합 | CC0 1.0, Freesound 464679·464677·464678 "MaleDeepGrunt1/3/2.wav" by BranndyBottle (각 페이지에서 라이선스 확인, 2026-11-15, `sfx/LICENSE.txt`) |
| `sfx/boss-pant.mp3` 헐떡임 | CC0 1.0, Freesound 163383 "Heavy Breathing" by Under7dude (각 페이지에서 라이선스 확인, 2026-11-15, `sfx/LICENSE.txt`) |
| `sfx/boss-run.mp3` 배 돌진 발소리 | CC0 1.0, Freesound 133891 "Giant footsteps running" by aroth4 (각 페이지에서 라이선스 확인, 2026-11-15, `sfx/LICENSE.txt`) |
| `sfx/body-thud.mp3` 몸 부딪힘 | CC0 1.0, Freesound 257928 "Body Thud.wav" by Kane53126 (각 페이지에서 라이선스 확인, 2026-11-15, `sfx/LICENSE.txt`) |
| `sfx/body-slam.mp3` 몸통 내려찍기 | CC0 1.0, Freesound 504626 "BODY FALL - V HVY - DIRT" by leonelmail + 879272 "Low Thud" by Qvantor (각 페이지에서 라이선스 확인, 2026-11-15, `sfx/LICENSE.txt`) |
| `sfx/giant-impact.mp3` 거인 주먹·머리 박기 | CC0 1.0, Freesound 879263 "Boom with Rumble" by Qvantor + 257928 "Body Thud.wav" by Kane53126 (각 페이지에서 라이선스 확인, 2026-11-15, `sfx/LICENSE.txt`) |
| `sfx/giant-rise.mp3` 2페이즈 등장 | CC0 1.0, Freesound 529244 "FX - Earthquake" by bolkmar (각 페이지에서 라이선스 확인, 2026-11-15, `sfx/LICENSE.txt`) |
| `sfx/giant-windup.mp3` 주먹 들어 올림 | CC0 1.0, Freesound 719865 "Rumble 1" by _--Q--_ (각 페이지에서 라이선스 확인, 2026-11-15, `sfx/LICENSE.txt`) |
| `sfx/wood-creak.mp3` 책장 삐걱 | CC0 1.0, Freesound 456814 "Creaking Wood" by Breviceps (각 페이지에서 라이선스 확인, 2026-11-15, `sfx/LICENSE.txt`) |
| `sfx/shelf-crash.mp3` 책장 넘어짐 | CC0 1.0, Freesound 115919 "Chairs Break, Crash, pieces move.wav" by issalcake (각 페이지에서 라이선스 확인, 2026-11-15, `sfx/LICENSE.txt`) |
| `sfx/chair-crash.mp3` 의자 떨어짐 | CC0 1.0, Freesound 686712 "Wooden chair falls on the ground" by Janijs (각 페이지에서 라이선스 확인, 2026-11-15, `sfx/LICENSE.txt`) |
| `sfx/appliance-crash-1..3.mp3` 가전 부서짐 | CC0 1.0, Freesound 843340 "Microwave Slams Denoised" by loganzsound (각 페이지에서 라이선스 확인, 2026-11-15, `sfx/LICENSE.txt`) |
| `sfx/throw-whoosh.mp3` 던지기 | CC0 1.0, Freesound 475135 "FX - Swoosh - Low Pitch" by bolkmar (각 페이지에서 라이선스 확인, 2026-11-15, `sfx/LICENSE.txt`) |
| `sfx/grab-swipe.mp3` 볼 당기기 손 | CC0 1.0, Freesound 59988 "SWOSH-01 44.1kHz" by qubodup (각 페이지에서 라이선스 확인, 2026-11-15, `sfx/LICENSE.txt`) |
| `sfx/dizzy.mp3` 비틀거림 | CC0 1.0, Freesound 455266 "Cartoon, Dizzy 06.wav" by LilMati (각 페이지에서 라이선스 확인, 2026-11-15, `sfx/LICENSE.txt`) |
| `sfx/laser-lock.mp3` 안경 레이저 조준 | CC0 1.0, Freesound 467881 "lock on" by SamsterBirdies (각 페이지에서 라이선스 확인, 2026-11-15, `sfx/LICENSE.txt`) |
| `sfx/dodge.mp3` 저스트 회피 | CC0 1.0, Freesound 59988 "SWOSH-01 44.1kHz" by qubodup + 237106 "sqeeeek_bell_ting1.wav" by sqeeeek (각 페이지에서 라이선스 확인, 2026-11-15, `sfx/LICENSE.txt`) |
| `sfx/mission-success.mp3` 주목표 성공 | 2026-12-28 OpenAI Sound로 새로 작곡한 금관 팡파르를 제목 연출 길이에 맞게 편집한 스테레오 음원. |
| `sfx/field-actions.mp3` 현장 효과 | 2026-12-28 OpenAI Sound 원본 WAV에 기존 `throw-whoosh`와 `workbench`의 일부를 섞었다. 폭발 잔향·낙하 파편, 도탄, 회복, 가방 및 무기 회수, 타이어 마찰, 수문 톱니, 전차 장전과 신호탄 준비음을 담았다. 2026-12-29 새 OpenAI Sound 바람·흙·작동음과 기존 녹음을 편집해 좌석 분사, 가속풍, 착지, 이탈과 조작 복귀 소리를 추가했다. |
| `sfx/homecoming.mp3` 궤도 복귀·결산·갑판 | 끝의 좌석 소리(34.4초 이후)는 기존 비행·발걸음·인쇄·회전·충격·투척 효과 원음을 이용해 도움닫기, 스프링, 활공, 부스터 순으로 다시 편집했다. 스프링과 점화 소리 사이를 2.5초 띄웠다. 2026-12-28 기존 상승풍·워프·착지에 새 OpenAI Sound 종이와 금속 녹음, Freesound 도장 347324·362624와 테이프 223375 원본 WAV를 편집했다. 갑판 발소리 네 가지, 장비 착용, 준비 고정쇠와 출격 공압음은 자체 효과와 OpenAI Sound 원본을 사용했다. 2026-12-29 OpenAI Sound로 새로 작곡한 16.2초짜리 경쾌한 결산곡과 발사 좌석 소리를 추가했다. 출처와 편집 구간은 [효과음 장부](../dist/assets/sfx/LICENSE.txt)에 기록했다. |
| `sfx/relay.mp3` 송신소 | 2026-12-28 프로젝트의 `workbench`, `laser-lock`, `laser-hit`, `flagship-charge`, `parcel-gate`, `throw-whoosh` 효과음을 잘라 속도와 방향을 편집했다. 다섯 번 점멸하고 발신하는 3.75초 분량 세 가지와 돌아오는 신호 한 가지를 담았다. |
| `sfx/field-air.mp3`, `bank-air.mp3`, `deck-air.mp3` | 들판의 스테레오 바람, 잎과 물살, 새, 함내 환기와 장비·작전대·좌석·미완수 도장(기존 homecoming 7.7초 도장을 감속·필터링해 혼합)을 위해 [Sonniss GDC 2017](https://sonniss.com/gameaudiogdc/) 녹음을 재편집했다. 아래 2026-12-31과 2027-01-01 편집분에는 [번들 라이선스](https://sonniss.com/gdc-bundle-license/)가 적용된다. 출처별 파일명과 편집본 대응은 [효과음 장부](../dist/assets/sfx/LICENSE.txt)에 있다. 게임에 통합한 형태로 사용하고 라이브러리로 재배포하거나 AI 학습에 쓰지 않는다. |
| `sfx/body-foley.mp3`, `field-motion.mp3`, `lakeside.mp3` | 같은 번들에서 옷과 가방 움직임, 차량·경고·충격·낙하물, 낚시 기구와 물을 골라 대역·길이·속도를 바꾸고 여러 층을 합쳤다. 릴은 [エスフェクツ의 녹음](https://esffects.net/470.html)을 짧게 잘라 필터링하고 카메라 감는 소리·옷자락과 섞었다. [이용 조건](https://esffects.net/kiyaku.html)에 따라 게임 안에서만 쓴다. |
| `sfx/lakeside.mp3` 입질·타이밍·릴 | 아래 [효과음별 기록](../dist/assets/sfx/LICENSE.txt)의 도구·물·금속 녹음을 편집해 헛입질과 챔질할 순간, 빠르게 당길 때를 구분했다. |
| `sfx/downrush.mp3` | 기존 `field-actions` 편집본과 [Sonniss GDC 2017](https://sonniss.com/gameaudiogdc/)의 바람·흙·나무·충격·종소리를 강하, 복귀와 지원 낙하물에 맞춰 편집했다. [녹음 출처](../dist/assets/sfx/LICENSE.txt) |
| `guns/field-arms.mp3` | F8의 마른 총성과 기계음에 같은 번들의 반사음과 금속·옷 움직임을 섞었다. 다섯 종류의 실내·실외 발사음과 장전음을 분할해 쓴다. [출처와 사용 조건](../dist/assets/guns/LICENSE.txt) |
| `sfx/orchard.mp3` | 같은 번들의 나무, 채소, 금속과 프로젝트의 [근접 사격 녹음](../dist/assets/guns/LICENSE.txt)을 편집해 빅우드의 개폐음과 사과 발사음 세 가지를 만들었다. |
| `sfx/rotary.mp3` 인쇄와 회전 | 2026-12-28 OpenAI Sound로 만든 윤전기·종이·공압·기계음 원본 WAV와 기존 승강기, Freesound 도장 347324·362624와 테이프 223375 원본 WAV를 편집했다. 시동·인쇄·접지·압착·송출·톱니·조판에 사용한다. 2026-12-29 OpenAI Sound 원본 및 작업대와 바람 소리를 편집해 3.4초 연속 살포와 목재 압축·회전축·절삭·가림막을 추가했다. 2026-12-31 기존 음원과 Sonniss GDC 2017의 인쇄·금속·모터 녹음을 합쳐 30초 연속 인쇄와 송출을 편집했다. [효과음 장부](../dist/assets/sfx/LICENSE.txt) 참조. |
| `sfx/workbench.mp3` 작업대 | OpenAI Sound로 만든 비음악 효과음 열한 묶음(물레방아 물소리 포함)을 편집하고 섞어 절삭기, 광내기, 기동과 목재 적재, 수력발전, 인쇄와 호외 살포, 간식 운반과 매장 경보 등 동작과 기계 공정별로 나눈 모노 음원(2026-12-26). |
| `sfx/locomotion.mp3` 지면별 발걸음 24개와 구르기 3개 | 원본 여섯 개는 CC0 1.0, Freesound 149233 conleec, 353799 monte32, 272259 sturmankin, 265582 aglinder, 527698 khenshom, 521587 Fission9. 2026-12-21 수록한 녹음 6종을 다시 편집해 풀·흙·콘크리트·물의 발 디딤과 구르기의 옷자락·어깨 착지·발 짚기를 한 파일에 혼합(2026-12-23). 2026-12-31 Sonniss GDC 2017의 신발·옷·장구·물 녹음을 더해 다시 편집한 파일은 두 라이선스를 따른다. |


| `butter-kit.glb` ??? ?? ?? | ?? ??: ??? ?? Charakuru ???? `35ddb4ba-c481-47aa-92eb-015453844ace/work/review.vrm`(2026-11-16), `tools/butter/import-kit.mjs`? ?? ????? ?? ??? ??. ???UV??????? ?? ?? ??. ??? ?? ????? ?? ???? ??. |
| `content/actors/grey-psionic.js` 일루미네이트 회색 임시 모형 | 우리: 기본 도형 조합, 원작 디자인을 따르지 않음 (2026-11-21) |
| `props/hellpod/hellpod.glb` 보급 포드 냉장고, `hellpod-faces.png` 화면 표정 3줄 | 사용자 제공(`refrigerator_hollow_uv_2k.glb`, 표정 `Code_Generated_Image.png`에서 * 무늬를 뺌), 2026-12-07 |
| `common-body.glb` 공용 바디·두상(플레이어 기본 모델, 회색), 원본 믹사모 리그의 뼈 65개(손가락·어깨·윗허리·발가락·끝뼈)를 합치지 않고 전부 남김(12-12) | 우리: 사용자 트라이포 몸(smart1) + hand11 손 + 스컬 B 두상을 채택 비율로 다시 잡은 base2rB(작업파일 `models/user-chibi/base/rig2`), `tools/common-body/build.py`가 버터 뼈·클립으로 옮김 (2026-12-11), `tools/common-body/lod.mjs`가 두상을 줄이고 먼 단계를 붙임(2026-12-12; 지금은 먼 단계만 씀, `--all-levels`로 둘 다), 뼈 65개 판은 rig3/base3 |
| `characters/uros/` 우로스(플레이어) 리그 `rig_fs.json`+`rig_fs.bin`, 텍스처 `*_t.png` | 우리: 사용자 트라이포 우로스를 고쳐 만든 데모 리그(작업파일 `models/uros/hair-new/demo-u2`), `models/uros/game-rig/rerig.mjs`로 게임 리그, `tools/rig/pack-rig.mjs`로 묶음. 배포 허락 2026-12-17 |
| `tools/rig/uros-surfaces.json` 우로스 얼굴과 표정·목·소매, `uros-files.js` 표정 색상표 | 기존 리그에 맞춘 눈꺼풀·입술·볼 사각면과 눈 감기, 눈썹·입꼬리·송곳니·혀·홍조·눈물의 변형 및 색을 직접 제작. 기존 의상 텍스처와 본을 사용해 후리소데의 앞판과 뒷판을 직접 제작. 몸판 진동둘레에 속이 빈 안감을 잇고 큰 소매통 끝을 열어 팔이 통과하도록 조정. 기존 몸통의 정점을 재배치해 어깨에서 턱 아래까지 이어지는 목을 만들고 웨이트와 법선을 조정했다(2026-12-26). 사용자 제공 우로스 Spine의 팔을 든 자세, 소매 앞뒷면의 겹침, 표정 전환과 [ZZZ Studio](https://zzz.0b05.com/?character=ellen)의 표정 조합을 관찰용으로만 참고. 원본 데이터와 원화는 배포물에 미포함 (2026-12-25) |
| `props/eagles/eagle-interceptor.glb` 고속 요격기, `eagle-attacker.glb` 중무장 공격기, `eagle-scout.glb` 정찰기(이글 호출 비행기) | 사용자 제공(사용자가 이 게임용으로 만든 모델 `트릭컬 고속 요격기.glb`·`트릭컬 중무장 공격기.glb`·`트릑컬 정찰기.glb`, 배포 가능), 2026-12-18. 색 지도만 1024로 줄이고(요격기 원본 8192) `KHR_materials_volume`을 뺌, 요격기는 코를 +z로 돌림. 삼각형 3,859 / 4,794 / 3,815 그대로 |
| `js/view/combat/flyover-view.js` 이글 엔진 불꽃 | 사용자 제공 이글 GLB에서 노즐 위치와 반경을 측정하고 정찰기·요격기·공격기의 텍스처에서 각각 색상 `#3e76c3`, `#75e3fa`, `#c6feff`를 추출했다. 불꽃은 셰이더로 그린다. |
| `js/view/combat/flyover-view.js` 공격기 폭격의 황크 | 최상급 크레파스를 폭탄으로 각색. [트릭컬 상점 화면](https://m.ruliweb.com/etcs/board/300143/read/68196804)에서 색을 뽑아 둥근 심은 회전체로, 체크무늬 포장지는 캔버스로 직접 제작. 원본 이미지는 포함하지 않는다. |
| `js/view/fx/tracer-look.js` 적 로켓과 칸나 대포탄 | [Prydwen의 하급 크레파스 아이콘](https://www.prydwen.gg/trickcal/guides/game-modes)에서 갈색을 뽑아 짧아진 심과 포장지를 만들었다. 사용자 첨부 `1000120620.png`를 보고 눈·입·반창고를 곡면에 다시 그리고 양 볼은 입체로 만들었다. 두 원본은 게임에 포함하지 않는다. |
| `props/hellpod/fridge-door.glb` 증원 포드(서랍을 없애고 문을 바닥까지 늘린 냉장고, 부품 이름은 hellpod.glb와 같음) | 사용자 제공(`hellpod.glb`에서 가공), 2026-12-08 |
| `assets/cine-desert/`(boulder_01, coast_rocks_05, 모래) 증원 연출 미리보기 사막 세트(커밋 안 함) | Poly Haven(CC0) 스캔, 색 지도를 그림처럼 바꿈(`REEDLINE-Source/hand-view/neon/reinforce/gemini-v1/stylize_tex.py`), 2026-12-09; `?edit=cine`에서만 읽음 |
| `js/content/world/tree-models.js` 들판 나무 꼭대기 모델(소나무·활엽수 각 3개, 생성 데이터) | 우리: `tools/props/trees.py`(블렌더 스크립트)로 생성, 2026-12-18 |
| `js/view/world/geometry/tree-models.js`, `js/engine/render/leaf-cards.js` 들판 활엽수·침엽수 줄기와 잎 | 자체 절차 생성. 뿌리와 가지는 삼각형, 잎은 캔버스에 그린 실루엣을 사용한다. |
| `js/view/world/ground-cover.js`, `ground-paint.js` 들꽃·고사리·나무껍질·바위 표면 | 자체 생성. 기존 지면 타일과 맵 팔레트, 공용 노이즈 텍스처를 쓴다. |
| `js/view/world/meadow-blades.js`, `js/view/world/geometry/canopy-paint.js` 과슈의 풀잎·꽃·관목과 수관 | 풀과 꽃, 관목은 캔버스에 직접 그린다. 수관은 게임의 기존 잎 그림을 쓴다. [들판 비교 자료](level-design/tps-field-reference.md#과슈로-그린-들판-2026-12-31)는 실루엣과 명암을 관찰하는 데만 썼다. 외부 그림과 영상은 포함하지 않는다. |
| `js/view/world/river-paint.js`, `river-landscape.js`, `river-reflection.js`, `river-layer.js`, `river-wakes.js` 과슈의 수면과 파문 | 자체 절차 생성. 기존 구름 노이즈와 들판의 높이·수목·바위·다리, 대원의 걸음 위상을 사용한다. [수면 참고 장면](level-design/water-paint.md#참고한-장면)은 관찰에만 썼다. |
| `js/view/world/geometry/props.js`, `fortifications.js`, `factory-paint.js`, `far-hills.js` 암석층·망루·송신소·압력계·탈출 단말·도시와 냉각탑 | 자체 절차 생성. 사용자가 제공한 엘프 배경(2026-12-20, 특히 10·11·22·25·37번)의 형태와 표면색을 참고했다. 유리와 계기 무늬는 코드로 그렸다. |
| `js/content/actors/grey-machine.js`의 `MACHINE_SKINS.carrier`, `js/view/world/vehicle-gait.js`의 움직이는 보기륜과 궤도 | 자체 제작. [쿠빈카 마우스 제원·사진, 포탑 번호와 식별띠 자료](level-design/tps-field-reference.md#9-마우스-전차의-외형과-접지)를 참고했다. 도장은 사용자 제공 아멜리아(R41) 장비의 색, 하부는 엘프 배경 3·10·35번을 참고했다. `41`과 띠는 코드로 그렸다. |
| `props/monatium-flag.png` | 프로젝트에서 이미 쓰던 국기 도안(56b68edc)을 차량용 깃발 자료와 대조했다. 전차에는 흰 무늬만 자홍색 바탕에 남겨 전조등 사이에 한 번 붙였다. 참고용 원본은 포함하지 않았다. |
| `js/content/actors/grey-machine.js`의 `MACHINE_SKINS.sawer`와 `shredder` | 자체 각색. 기존 근접 기계의 모형 치수와 전차에 쓴 R41 도장 색을 바탕으로 톱날, 구동부, 얼굴과 외장을 설계했다. |
| `hits/contact.mp3` TPS 명중음 | [기존 CC0 녹음과 편집 내역](../dist/assets/hits/LICENSE.txt). 몸통, 장갑 관통, 약점, 쓰러질 때의 장비 소리, 개머리판과 총검을 12개 구간으로 편집했다. 한 번에 한 구간만 재생한다. |
| `js/content/audio/field-clips.js` 지원 화기·공격기 통과음과 낙하음·차량·사탕 깨지는 소리·명중 저음·피격·탄 스침·투척물 충돌 | 자체 합성. 머핀은 사용자 녹음을 편집해 쓰고, 총성은 녹음마다 시작 지점을 조정한다. |
| `js/view/combat/puff-blast-shader.js` 머핀 구름과 가장자리 | 자체 셰이더. 기존 하늘에 쓰던 노이즈와 보유 중인 머핀 그림을 함께 쓴다. |
| `js/content/anim/challenge.js` 춤과 동작, `js/ui/game/emote-wheel.js` 표정 아이콘 | 사용자 지정 [권루트 챌린지](https://www.youtube.com/shorts/hoVJeMcSeto) 0.00~1.60초의 네 손짓과 뒤이은 384프레임의 자세와 타이밍을 참고해 공용 리그용으로 키를 직접 작성했다. 우로스는 손끝이 네 개라 셋에서 바깥 손가락을 펴고 넷에서 엄지를 벌린다. 셋의 윗손은 소매가 눈을 가리지 않도록 이마 옆으로 옮겼다. 사용자가 제공한 사진 속 이마 옆 손동작을 참고해 발차기 구간의 검지와 엄지, 손목, 어깨 각도를 직접 조정했다(2026-12-26). 주변 동작 여덟 가지와 SVG 아이콘도 자체 제작했다. 원본 영상·이미지·소리는 배포하지 않는다. |
