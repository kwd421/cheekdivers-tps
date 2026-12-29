# E8m 셰이더·비셰이더 연출과 최적화

소스 기준 HEAD 1ba4c58. 아래 경로는 `dist/js/` 상대다. 생성/갱신/해제 심볼의 파일:줄은 끝의 참조 장부와 연결된다.
단위는 별도 표기가 없으면 월드 미터·초·라디안이다. Three 기본값을 쓰는 항목의 일반 불투명 재질은 깊이 검사/쓰기와 불투명 패스이며, 아래에 명시한 예외를 따른다.
새 GPU 측정이나 이미지 동등성 검증은 하지 않았다. 셰이더 전문 대신 재구현에 필요한 식과 소유 경계를 기록한다.

## 전투 연출

| 항목·분류 | 목적·입력·식·시간 | 패스·옵션 | 생성/갱신/종료·규칙 결합 | 재구현 수용 조건 |
|---|---|---|---|---|
| tracer-effects 예광탄, 비셰이더 변환 | 발사체 위치/단위 방향/travelled. 길이=min(3.6,travelled), 중심=position-direction*길이/2, scale=(.029,max(.03,길이),.029). +Y 실린더를 방향에 맞춤 | 빨강 Basic, transparent, depthWrite=false, 기본 depthTest. 길이>.001이고 선 중심이 PlayerVision.contains일 때 표시 | CombatSystem.createTracerPool 48개, nextEffect가 이전 flight.visual 연결 해제. ProjectileFlight.launch/advance→begin/update/end. stopped뿐 아니라 reach 소진 및 clear/restore 경로에도 숨김; visual pool 재사용과 유료 발사체 수명은 별개 | 거리 증가·시야 중심·풀 탈취 때 잔상 없음, 사거리 종료/출격 종료에서 숨김. 피해·탄속 계산과 시각 pool 혼동 금지 |
| impact sparks, FlashEffect | 비액터 명중은 진행 반대 방향. SHORT_FLASH life=.2, scale=.25, opacity=.55, emission=1, faceCamera | 투명 양면 quad, depthWrite=false. +Z 축, front가 카메라를 향함 | tracer pool의 16 spark 슬롯, age로 show; 시야 밖 숨김, 수명 후 반환. 배우 명중/방어는 candy 경로 | spark 위치·축·.2초 dissolve·재사용을 비교, 탄도 종료의 원인으로 취급하지 않음 |
| muzzle-flashes 총구 섬광 | MUZZLE_FLASH/SHORT_FLASH life=.2. long/side/front texture와 Hermite 수명 곡선; 총구용 scale=.4, 발사마다 spin/크기 reroll | FlashEffect의 투명 양면, 깊이 쓰기 없음. glow hemisphere는 옵션. uniform progress/time/emission/opacity, UV 뒤집기·cupDistance/Exponent | 무기 모델이 createGunFlash로 생성, 발사 나이 show(age), 범위 밖이면 숨김·lastAge=Infinity; dispose는 개인 재질/돔 해제, quad/texture 캐시는 공유 | 실제 총구 sample/행렬 갱신 시점·재시작 난수 순서·camera star 방향 보존 |
| candy-burst 사탕, 입자 | hit 3개: life .45..65, size .2..28, speed 1.6..3, gravity modifier=1. death 16개: 3.5..4초, bounce=.35; shield stop 1개: 2.2..2.6초·낮은 speed | ParticleEffect alpha/FX_LAYER, 빨간 사탕·보라 별 캔버스 texture | tracer.placeImpact/방어 end, player-death에서 pop. CandyBurst.update→세 emitters, dispose 해제. 명중/실드 분기는 규칙 결과를 입력으로 받음 | actors/환경/회피/실드별 발생·수량·바닥 정착·숨김 비교; 피격 계산 자체와 분리 |
| ExplosionFX·explosion-shaders | ground+scale. core .5초(크기 .8+.6*(1-(1-t)^2)), smoke32/2초, ring2/1초, cone1.5초, wave .8초, shrapnel16/1초, bits4/2초·puff60/s. 속도·감쇠·중력 갱신 뒤 life uniform | material helper는 additive일 때만 transparent=true/depthWrite=false, 나머지는 normal 불투명·깊이 쓰기. core/smoke 뒷면 outline. glow renderOrder3, haze 999+serial/1000, depthTest=false. cellular/fractal noise128px | Grenades가 spawn/update/dispose; warm으로 사전 compile. 부품 life 종료 시 재질 해제, 전체 종료 group/haze map 회수. haze는 performance.now 기반 time, 512px 프레임 복사·1.2초, 각 폭발별 texture pool | 동시 폭발의 독립 haze·가림·노이즈·모든 부품 종료·warm 전후 첫 폭발 비교. 피해 반경/traceSolid는 Grenades 규칙이며 이 형상 반경과 별개 |
| HoltzmanShield 셸+HUD | 본체/착용·수납 총기 표면 gap=.012, Fresnel=(1-abs(dot(n,view)))^3, ripple .45초·reach1.6m. 충전량/now로 alpha pulse=.85+.15*sin(now*3), rise는 발부터1.9m | additive FrontSide, transparent/depthWrite=false, polygonOffset=-2, toneMapped=false, 원 mesh order+1. 상자는 코팅 제외, worn box일 때 숨김 | CombatSystem이 생성/update/dispose. 실제 shot/throw→open; DamagePipeline→absorb→shieldBlocks, charge/resumeAt/붕괴와 hitAt 설정. draw가 재질 uniform·미터에 투영 | 피해 차단과 시각 개방/상승/붕괴 시점, body/skin/gun 부착·분리, dead/box 시 숨김. 단순 빛 효과로 규칙 차단을 대체하지 않음 |
| MeleeCues 예고+slash | 손 월드 행렬→플레이어 방향/거리. windup<.35 공 성장, <.65 띠 신장, 나머지 링·얇은 선. swing arc는 SWING_TIME=.13, 반경 .8m, yaw+.35*t, uT/Seed/Glow | warning normal overlay의 depthTest=false/depthWrite=false, order12..14. slash 본체 normal·glow add, 깊이 검사 유지, 양면/쓰기 없음, order12/11 | EnemyFire의 warning 상태와 적 근접 swing 호출; CombatSystem.update, dispose. 메서드는 임의 actor root를 받지만 현재 직접 호출은 enemy-fire 한 곳이며 player 호출은 확인되지 않음 | 보이는 적만 예고, 손 최신 월드 좌표, 경고 단계·실제 타격 시점 대응, 가림은 warning과 slash가 다름 |

## 입자·후처리 공용 경로

`engine/particles.js`는 emitter당 instanced quad 하나다. 입력은 rate(초당/perArea이면 m²당), life/size/speed/gravity/spin 범위, shape(point/sphere/disc/ring), tiles, colorLife, gain이다.
CPU는 carry+=rate*dt, 한도까지 spawn, age>=life 제거, `vy-=g*dt`(g=modifier*9.81), 위치 적분, spinRate 적분을 한다.
원판은 sqrt(random)*radius, sphere는 균일 방향이다. bounce는 바닥+size/2에 붙이고 vy 반사/수평 .6/회전 .5 감쇠를 적용한다.
colorLife는 구간 선형, flipbook frame=min(frames-1,t*frames), 색은 pow(sRGB,2.2)*gain으로 전달한다.
FX_LAYER=5, alpha는 order2, add는3, 양면·depthWrite=false이며 bloom 때 SCENE_DEPTH를 셰이더로 비교한다.
ParticleEffect.group을 호출자가 배치하고 update(dt), stop(방출만 중단), done(정지+잔여0), dispose(geometry/material·등록 해제)를 소유한다.
수용 조건은 프레임률별 방출 carry/최대 입자/stop 후 소진, 모드별 깊이 차단·색 공간·난수 소비 순서다. 고정된 단일 수명을 발명하지 않는다.

`content/fx/toon-fire.js`는 데이터 정의다. BURNING_FIRE 두 add emitter는 rate10, life .8..1/.5..7, size .4..6이며 sphere에서 상승한다.
GROUND_FIRE는 반경에 따라 면적당 rate와 max를 확장하고 바닥 pool/불꽃/add, outline smoke/alpha를 합친다.
3×3 flipbook, GROUND_DECAL_LIFT, GROUND_SCALE=1.5, LEGACY_TINT=2*pow(.5,2.2)를 공유한다.
BURNING_FIRE는 sawmill에서 TraversalMode.initialize가 만든 LightShowcase의 모닥불이다.
LightShowcase.constructor가 new ParticleEffect(BURNING_FIRE)를 생성하고, 모닥불 그룹을 월드 (-77, floorAt(-77,83).y, 83)에 둔 뒤 flame.group의 로컬 y를 .15로 설정한다. 캐릭터에 부착하지 않는다.
TraversalMode.update → LightShowcase.update → flame.update(dt)로 계속 방출한다. 종료는 TraversalMode.dispose → LightShowcase.dispose이며, 루트를 장면에서 제거하고 자식 geometry/material을 순회 해제한다.
이 경로는 flame.stop()이나 ParticleEffect.dispose()를 직접 호출하지 않는다. 일반 ParticleEffect.dispose의 emitter 등록 해제와 동일한 경로라고 기술하지 않는다.
GROUND_FIRE는 combat/fire의 FireFields가 생성·갱신·해제한다. 화염의 잔불·겹침 피해는 simulation/burn·FireFields에서 별도로 계산한다.
수용 조건은 ground 반경/바닥 들뜸/수명·멈춤·가림과 규칙 tick의 분리다.

`engine/core/bloom-pipeline.js`: RenderSystem.renderPreparedScene에서 settings.graphics.bloom일 때 지연 생성한다.
world(FX_LAYER 제외)→HalfFloat+depth target→ACES tone map→tone map하지 않는 FX 합성(저장한 scene depth로 검사)→UnrealBloom(strength1,radius.7,threshold1)→NoToneMapping OutputPass 순이다.
camera layer·autoClear·shadow autoUpdate·background·FX 재질 깊이 상태를 복원한다. 버퍼는 drawingBuffer 크기 변경 때 resize한다.
BloomPipeline에는 별도 dispose 메서드가 없다(일괄 해제 경로를 지어내지 않음). 수용 조건은 on/off의 색/가림·해상도 변경·파이프라인 재사용과 후속 엔진의 명시적 리소스 수명 검증이다.

## 시야·방·조명

| 항목 | 입력·CPU/셰이더 핵심 | 생성/갱신/종료와 렌더 | 규칙·수용 조건 |
|---|---|---|---|
| AmbientField AO | records+닫힌 doorway. disabled, fence/wire-fence/railing/grating/glass/post/terrain 제외; 높이<.15, 바닥보다 minY>.35면 제외. 4 texels/m·최대1024. strength=.38*smoothstep(.1,.9,height), reach=.12+.08*min(height,2), open의 곱으로 겹침 | PlayerVision 생성. RGBA HalfFloat: R AO/G 바닥/B corner/A 미사용, LinearFilter. 셰이더는 normal xz*.1 위치 읽고 높이 .6m 감쇠, 상향 top>.35 제외·오목 corner. actor contact disc(검정 alphaMap·투명 알파 블렌딩, transparent=true·opacity=.32, depthWrite=false, order2) attach. graphics.ambient로 strength/contact visible, dispose texture/geometry/material | 닫힌 문 필드는 문 개폐를 실시간 재구축하지 않음. 생성 입력·바닥 표본·접촉 원·옵션을 함께 비교. occludes:false와 동일한 필터로 바꾸지 않음 |
| VisionFloor | floorHeightAt의 512² 셀 중심 Float32, shader clamp+수동 bilinear | PlayerVision→VisionMask uniform. 면 개수/enabled 결과 변할 때 refresh; dispose texture | terrain exporter 보간과 별개. 같은 개수의 y 변경은 자동 감지 아님. 수리 전후 검증 필요 |
| VisionDepth | collider metadata는 큰 차단물 선택에만 사용, 실제 scene 삼각형·지붕·지형을 bake. 낮은 물체/foliage/water 제외. 문은 dynamic proxy+완전 닫힘 seal | PlayerVision 소유. forward2048×1024, near cube512(NEAR_SIZE). 이동·문 변환·범위·방향>.035rad·invalidate 때 갱신, near capture 최초 두 번. 프레임 상태 finally 복원; context restore 재촬영, dispose owned geometry/material/targets/listener | NPC 인지는 이 texture로 raycast하지 않음. 원 scene triangle 없는 JSON만으로 재현 불가. 문/창/구릉·숨은 지붕·재개/복구에서 시야 경계 비교 |
| VisionMask | 1024각×96반경 polar, 거리=32*v², floor+eyeOffset로 occlusion. 각도 방향13tap blur, radius=.15+.045*distance. 최종 smoothstep(.15,.85) | depth capture가 있을 때 A→B 두 패스, depthTest/write=false. angle repeat·distance clamp. PlayerVision world shader가 viewMaskAt(xz) 읽음; dispose 두 target/재질/quad | shade는 GPU mask, actor 공개는 contains+Sight. 한 종류의 판정으로 합치지 않음. 극좌표 seam/문 움직임·층 높이에서 비교 |
| PlayerVision | circle+fan, 낮밤 range25..32, near2.94..3.78, halfAngle35..60°. contains는 방 공개→근거리→거리/방향. world는 viewDim .52..7과 마스크*.85로 어둡게 | TraversalMode 생성/update/dispose, clone 재질 hook 유지. 시야 눈높이 crouch1.48/stand1.7; fullSight는 맵 대각선 원, indoor/interior는 고정 daylight. 원 재질/광량 복원 | AISystem visibleToPlayer=contains&&Sight.hasExposure, WorldVisibility가 방 권한으로 추가 숨김. Enemy 자신의 sight/perception은 별도. 캐릭터 위치 공개·실제 사선·바닥 음영을 함께 수용 검사 |
| WorldVisibility | bounds/visibilityRooms의 inverse로 roomIn, entryRecord 양옆 probe로 linkDoors·complex. 진입 complex/커서 near 원이 닿는 complex·열린 문 이웃 공개 | TraversalMode가 WorldQuery 뒤·배칭 전에 생성. 지붕 visibility, foliage 화면 원 smoothstep/노이즈 discard, trunk 고정 절단 높이·내부 sawn face depth. clone 소재/원 visibility dispose 복원 | NPC/loot 방 공개는 규칙과 결합. isIndoor는 방 공개 상태 아닌 고정 기하 판정(음향에 사용). visibilityPortals는 보존 메타데이터지만 현재 이 구현에서 직접 읽지 않음. 입구 밖 개방/실내 복합체/커서/배칭 가림을 비교 |
| occlusion-stencil + PlayerOcclusionReveal | 가장 가까운 depth-writing 면이 bit1 자격 결정, 일반 props/actors는0. 자기 body nearest depth와 UV dot lattice(24,16), local normal crown/rim을 적용 | WorldVisibility가 가림 가능 재질 설정; reveal.registerBlockers가 다른 물체0 설정. 프록시 order99, GreaterDepth, depthWrite=false, normal alpha, Equal stencil mask3/ref1; 통과하면 bit2 invert해 중복 glow 제한. update 최신 body 행렬/표시, dispose 원 재질/개인 자원 복원 | 자기 몸만 가림 뒤 표시하며 적을 공개하지 않음. 장비/총은 고정 body 목록 제외. render 준비의 body-depth와 stencil clear 경계까지 비교; 픽셀 동등성은 실행 미검증 |
| IndoorLighting | occupied building.light??roomLightDefault??white. k=1-exp(-dt*3), sky색 lerp, sun은 white→방색 .5 혼합 | map.indoor일 때 lifecycle.add, awake 원 색 저장, update에서 색만 변경·광원 추가 없음, onDestroy 복원 | 실내 광량은 PlayerVision 별도; null light는 정상 fallback. 방 이동·종료 복원·shader 재컴파일 없는 변경을 비교 |

시각 mask를 AI 인지의 정답으로 보지 않는다. 반대로 순수 시각이라고 게임과 무관하다고도 하지 않는다.
contains/방 공개는 적 표시·명중 연출 허용에 쓰이고, 실제 탄도와 AI 눈은 Sight의 레코드/원 지형/지붕 검사에 의존한다.

## 비셰이더 연출과 화면 전환

| 항목 | 목적·입력/시간식 | 렌더·생성/갱신/해제 | 수용 조건 |
|---|---|---|---|
| Graves | AISystem 사망 위치→floorAt; surrender backpack+flag, player pouch/보관용 grave. fresh rise=.45초에 y-.8*(1-t)^3; 사체는 .25초 대기+.5초 opacity 감소 | AISystem.graves.spawn/fadeAway/update; restored는 즉시 숨김·표지. kill X=.5초, .08초 pop, order7/depthTest/write=false/normal/toneMapped=false, 카메라 quaternion. 복제 material은 fade 후 해제·원복. dispose root 제거·남은 X 재질 해제 | fresh/restored·사체 제거·전리품 ID 유지(표지는 소유권 원본 아님), 벽 위 X와 실제 바닥 표지 가림 구분 |
| IrisWipe | close(radius CSS px,seconds), update(dt,x,y)도 CSS px. t²(3-2t) 보간, radius0이면 검정, radial-gradient 가장자리+1px | DOM overlay. player-death 및 raid preparation 생성/진행/dispose. play는 RAF·performance.now, dt 상한 .05. uniform/깊이/블렌딩 해당 없음 | 창 크기·카메라 화면점·0시간·닫힘 대기·사망 전환·취소 시 DOM 해제 비교 |
| animateMap | beacon.rotation.y+=dt*.22, wheel.rotation.z+=dt*.13 후 updateMatrix. rain은 instanceMatrix y([13],16 stride)-=dt*10; .4 미만이면+24, needsUpdate=true | main.simulate의 !frozen 조건. 맵 section 생성, map disposal이 소유. 별도 공통 life/uniform 없음, 각 원 재질 사용 | pause/dead/preparing/검수별 호출 조건과 행렬 동결 후 반영, rain 반복 경계 비교. JSON yaw/위치만으로 이 식 복원 불가 |
| 미션 ring/목적지 marker·shelter toss | ring opacity=.34+sin(clock*2+i)*.12; destination=.65+sin(elapsed*5)*.2. toss=.45초, 높이 .9*4*s*(1-s), performance.now 기반 | MissionRuntime/TraversalMode/ShelterStations가 생성·갱신·해제; ring/marker Basic 투명 depthWrite=false, toss 일반 무기 모델 | 실제 missionExits/목표 바닥·경로 marker·상자 장착/정착의 입력과 동기. 고정 timestep과 실시간 애니메이션 차이 기록 |

## 외형과 렌더 최적화

| 항목·분류 | 입력·핵심 규칙 | 생성/갱신/수명·옵션 | 재구현 수용 조건 |
|---|---|---|---|
| outline, 셰이더 | 반전 hull BackSide; smoothed normal을 clip에서 1.6*pixelRatio px 확장, 원색*.06. rigid는 .025m world 기준 vertex cluster(뼈별), skin은 skin matrix 반영 | TraversalMode/Graves/actor callers attachOutlines, onBeforeRender 해상도·bias=.2/(far-near), graphics.outline은 twin.visible. shared hull cache·removed listener; batchedOutline 별도 batch. world는 지형/물/식생 제외 | camera 줌·skin·instance/batch·표시 복귀 때 폭/부착, depth bias와 공유 해제 소유 확인. 주석의 orthographic 설명과 달리 제품 카메라는 perspective도 지원 |
| sd-toon, 셰이더/외형 생성 | toon ramp [105,185,255] nearest. 별도 ink는 원색*.32, world .014m 성장과 clip .0048 중 작은 비율. faceCap textured transparent/depthWrite=false | toon/ink/sphere는 공유 캐시. appearance builder→mesh/blob/faceCap/createSdPose. createDisposer가 개인 geo/material/texture 해제, 공유 제외 | 일반 outline과 혼합하지 않고 SD 외형별 실루엣·face UV·팔 자세·소유권 비교 |
| RigidVisualCache, 최적화 | immutable visual children·key; mutable direct children 보호. 표준 diffuse-only mesh만 색을 vertex로 bake(선형 RGB), 양의 determinant 필요 | courier 쪽 compile, max64 templates. geometry/shared materials 재사용, 개인 material·보호 geometry는 우회. 별도 update/life 해당 없음 | 캐시 첫 생성/재사용의 실제 color/pose/gear 참조·행렬·경계 조건, unsupported fallback 보존 |
| skinned-merge, 최적화 | leaf rigid 조각을 재질 family로 묶고 각 vertex를 원 조각 bone 하나(weight1)에 결합. 그룹마다 owner·전체 actor는 skeleton 공유 | courier 생성→mergeActorAsSkinned. 원 조각은 숨긴 논리 bone으로 유지, shared geometry+actor별 material, frustumCulled=false(루트가 cull) | 숨김/표시·장비 토글·hit anchors·죽음 포즈 비교. 렌더 bone과 논리 판정 포즈 혼동 금지 |
| compileStaticWorld/batchSubtree, 최적화/표현 | 재질·그림자·vision flags·order로 merge, root-local vertices. collision 메타데이터는 Group에 남김. toonWorld는 지원 PBR 재질만 변환 | 각 map factory 마지막. ownInteriorFixtures→log piles→instance partition→building/local batches→terrain partition→layer order→finalizeStaticMatrices. animated/repairBridge/extraLootRoot/destructible/doors/roofs 보호 | 시스템이 읽기 전 scene provenance·실내 소유·숨김 규칙 유지, 동결 local writer는 updateMatrix; R3 계약 필요. geometry 일치만으로 room 권한 보장 안 됨 |
| static-log-piles, 최적화 | registerAuthoredLogPile의 원본 provenance만; 최소2·동일 상태·공유 금지·정확 attribute/index/groups·양의 행렬 등 자격 | compileStaticWorld 내부 호출. 직접 자식 local만 bake, bark/cap triangle ranges로 재배열, 3-slot material 배열 유지·개인 원 geometry 해제, registry 삭제 | 트럭 비균일 부모 scale·원 UV/삼각형 방향·재질·권한·탈락 조건 비교, 비슷한 모델 자동 대상화 금지 |
| static-batch, 최적화 | fixed visible leaf만 shader look 그룹, 색은 instance color. ancestor matrixAutoUpdate/liveMatrix/숨김이면 제외 | Traversal이 query/vision/outline 읽은 뒤 batchStaticMeshes. 원 hooks/stencil/flags 유지, 별도 outline order.5; pruneEmptyGroups는 이미 소비한 metadata Group만 제거 | 문·지붕·loot·animated 제외, 색·시야 hooks·깊이·outlines·가시성·자원 해제 비교 |
| StaticShadowCache, 최적화 | 고정 caster를 margin1.5, 최대4096 cache에 bake; 매 shadow pass 깊이 포함 copy 뒤 dynamic. 지붕/extraLoot는 shadow-only copies | Traversal 배칭 뒤 생성. sunStep/size/box/settings/중심 여유 초과 때 stale→bake, finally 상태 복원. dispose shadowMap.render 원복·구독/target/copy 해제 | 문/배우 움직임, 지붕 숨김, 태양 .1도 step, 옵션/캐시 경계·해상도, static/dynamic 차폐의 깊이 비교 |

성능 주석은 조건부 과거 근거다. static-batch 머리 주석의 sawmill 623 meshes→52 batches/yard draws519→284/main thread -1.35ms,
AmbientField 머리 주석의 Radeon780M·2880×1440 GTAO 약16ms, static-world의 같은 계열 GPU 주석은 이번 실행 측정이 아니다.
그림자 재생성 각도는 현재 renderer의 .1도/sunStep 코드가 기준이다. 다른 엔진이 동일하게 최적화한다고 보장하지 않는다.

## 생성·갱신·해제 코드 참조 장부

| 모듈·역할 | 파일:줄과 실제 심볼 |
|---|---|
| engine/render/actors/outline.js | [dist/js/engine/render/actors/outline.js:176](../../dist/js/engine/render/actors/outline.js#L176) → `export function attachOutlines`; [dist/js/engine/render/actors/outline.js:158](../../dist/js/engine/render/actors/outline.js#L158) → `export function batchedOutline` |
| view/actors/sd-toon.js | [dist/js/view/actors/sd-toon.js:16](../../dist/js/view/actors/sd-toon.js#L16) → `export function toon`; [dist/js/view/actors/sd-toon.js:27](../../dist/js/view/actors/sd-toon.js#L27) → `export function ink`; [dist/js/view/actors/sd-toon.js:168](../../dist/js/view/actors/sd-toon.js#L168) → `export function createDisposer` |
| view/combat/explosion-fx.js | [dist/js/view/combat/explosion-fx.js:166](../../dist/js/view/combat/explosion-fx.js#L166) → `spawn(`; [dist/js/view/combat/explosion-fx.js:303](../../dist/js/view/combat/explosion-fx.js#L303) → `update(dt)`; [dist/js/view/combat/explosion-fx.js:387](../../dist/js/view/combat/explosion-fx.js#L387) → `dispose()` |
| view/combat/explosion-shaders.js | [dist/js/view/combat/explosion-shaders.js:17](../../dist/js/view/combat/explosion-shaders.js#L17) → `export function material`; [dist/js/view/combat/explosion-shaders.js:104](../../dist/js/view/combat/explosion-shaders.js#L104) → `export const HAZE` |
| rules/combat/holtzman.js | [dist/js/rules/combat/holtzman.js:194](../../dist/js/rules/combat/holtzman.js#L194) → `absorb(hit)`; [dist/js/rules/combat/holtzman.js:236](../../dist/js/rules/combat/holtzman.js#L236) → `draw(` |
| view/combat/melee-cues.js | [dist/js/view/combat/melee-cues.js:146](../../dist/js/view/combat/melee-cues.js#L146) → `swing(root)`; [dist/js/view/combat/melee-cues.js:172](../../dist/js/view/combat/melee-cues.js#L172) → `update(dt)` |
| view/combat/tracer-effects.js | [dist/js/view/combat/tracer-effects.js:13](../../dist/js/view/combat/tracer-effects.js#L13) → `createTracerPool()`; [dist/js/view/combat/tracer-effects.js:45](../../dist/js/view/combat/tracer-effects.js#L45) → `updateProjectileVisual(`; [dist/js/view/combat/tracer-effects.js:54](../../dist/js/view/combat/tracer-effects.js#L54) → `endProjectileVisual(` |
| rules/combat/projectile-flight.js | [dist/js/rules/combat/projectile-flight.js:173](../../dist/js/rules/combat/projectile-flight.js#L173) → `advance(now)`; [dist/js/rules/combat/projectile-flight.js:295](../../dist/js/rules/combat/projectile-flight.js#L295) → `clear()` |
| engine/core/bloom-pipeline.js | [dist/js/engine/core/bloom-pipeline.js:53](../../dist/js/engine/core/bloom-pipeline.js#L53) → `render(scene, camera)` |
| engine/core/rigid-visual-cache.js | [dist/js/engine/core/rigid-visual-cache.js:104](../../dist/js/engine/core/rigid-visual-cache.js#L104) → `compile(root,` |
| engine/core/shadow-cache.js | [dist/js/engine/core/shadow-cache.js:130](../../dist/js/engine/core/shadow-cache.js#L130) → `stale()`; [dist/js/engine/core/shadow-cache.js:139](../../dist/js/engine/core/shadow-cache.js#L139) → `bake(camera)`; [dist/js/engine/core/shadow-cache.js:170](../../dist/js/engine/core/shadow-cache.js#L170) → `dispose()` |
| engine/core/skinned-merge.js | [dist/js/engine/core/skinned-merge.js:29](../../dist/js/engine/core/skinned-merge.js#L29) → `export function mergeActorAsSkinned` |
| engine/core/static-batch.js | [dist/js/engine/core/static-batch.js:96](../../dist/js/engine/core/static-batch.js#L96) → `export function batchStaticMeshes`; [dist/js/engine/core/static-batch.js:159](../../dist/js/engine/core/static-batch.js#L159) → `export function pruneEmptyGroups` |
| view/world/static-log-piles.js | [dist/js/view/world/static-log-piles.js:7](../../dist/js/view/world/static-log-piles.js#L7) → `export function registerAuthoredLogPile`; [dist/js/view/world/static-log-piles.js:13](../../dist/js/view/world/static-log-piles.js#L13) → `export function batchAuthoredLogPiles` |
| engine/core/static-world.js | [dist/js/engine/core/static-world.js:57](../../dist/js/engine/core/static-world.js#L57) → `export function batchSubtree`; [dist/js/engine/core/static-world.js:225](../../dist/js/engine/core/static-world.js#L225) → `function finalizeStaticMatrices`; [dist/js/engine/core/static-world.js:359](../../dist/js/engine/core/static-world.js#L359) → `export function compileStaticWorld` |
| engine/flash-effect.js | [dist/js/engine/flash-effect.js:172](../../dist/js/engine/flash-effect.js#L172) → `show(age)`; [dist/js/engine/flash-effect.js:153](../../dist/js/engine/flash-effect.js#L153) → `dispose()` |
| engine/particles.js | [dist/js/engine/particles.js:153](../../dist/js/engine/particles.js#L153) → `update(dt, emitting)`; [dist/js/engine/particles.js:191](../../dist/js/engine/particles.js#L191) → `export class ParticleEffect` |
| view/game/graves.js | [dist/js/view/game/graves.js:160](../../dist/js/view/game/graves.js#L160) → `spawn(position`; [dist/js/view/game/graves.js:180](../../dist/js/view/game/graves.js#L180) → `updateFading(dt)`; [dist/js/view/game/graves.js:211](../../dist/js/view/game/graves.js#L211) → `flash(x` |
| view/game/occlusion-stencil.js | [dist/js/view/game/occlusion-stencil.js:5](../../dist/js/view/game/occlusion-stencil.js#L5) → `export function setOcclusionStencil` |
| view/game/player-occlusion-reveal.js | [dist/js/view/game/player-occlusion-reveal.js:69](../../dist/js/view/game/player-occlusion-reveal.js#L69) → `proxyMaterial(`; [dist/js/view/game/player-occlusion-reveal.js:145](../../dist/js/view/game/player-occlusion-reveal.js#L145) → `update()`; [dist/js/view/game/player-occlusion-reveal.js:159](../../dist/js/view/game/player-occlusion-reveal.js#L159) → `dispose()` |
| view/game/player-vision.js | [dist/js/view/game/player-vision.js:171](../../dist/js/view/game/player-vision.js#L171) → `contains(position)`; [dist/js/view/game/player-vision.js:252](../../dist/js/view/game/player-vision.js#L252) → `update(dt =`; [dist/js/view/game/player-vision.js:466](../../dist/js/view/game/player-vision.js#L466) → `dispose()` |
| view/game/visibility.js | [dist/js/view/game/visibility.js:215](../../dist/js/view/game/visibility.js#L215) → `updateRooms(`; [dist/js/view/game/visibility.js:262](../../dist/js/view/game/visibility.js#L262) → `isIndoor(`; [dist/js/view/game/visibility.js:270](../../dist/js/view/game/visibility.js#L270) → `update(player` |
| game/vision-depth.js | [dist/js/game/vision-depth.js:78](../../dist/js/game/vision-depth.js#L78) → `build(map`; [dist/js/game/vision-depth.js:245](../../dist/js/game/vision-depth.js#L245) → `update(eye`; [dist/js/game/vision-depth.js:401](../../dist/js/game/vision-depth.js#L401) → `dispose()` |
| view/game/vision-floor.js | [dist/js/view/game/vision-floor.js:30](../../dist/js/view/game/vision-floor.js#L30) → `refresh()`; [dist/js/view/game/vision-floor.js:43](../../dist/js/view/game/vision-floor.js#L43) → `update(eyeOffset)` |
| view/game/vision-mask.js | [dist/js/view/game/vision-mask.js:79](../../dist/js/view/game/vision-mask.js#L79) → `update(eye)`; [dist/js/view/game/vision-mask.js:109](../../dist/js/view/game/vision-mask.js#L109) → `float viewMaskAt` |
| view/game/ambient-field.js | [dist/js/view/game/ambient-field.js:26](../../dist/js/view/game/ambient-field.js#L26) → `constructor(map`; [dist/js/view/game/ambient-field.js:123](../../dist/js/view/game/ambient-field.js#L123) → `attachContact(`; [dist/js/view/game/ambient-field.js:149](../../dist/js/view/game/ambient-field.js#L149) → `float viewAmbientAt` |
| view/game/indoor-lighting.js | [dist/js/view/game/indoor-lighting.js:16](../../dist/js/view/game/indoor-lighting.js#L16) → `awake()`; [dist/js/view/game/indoor-lighting.js:21](../../dist/js/view/game/indoor-lighting.js#L21) → `update(dt)`; [dist/js/view/game/indoor-lighting.js:30](../../dist/js/view/game/indoor-lighting.js#L30) → `onDestroy()` |
| engine/game/iris-wipe.js | [dist/js/engine/game/iris-wipe.js:32](../../dist/js/engine/game/iris-wipe.js#L32) → `update(dt`; [dist/js/engine/game/iris-wipe.js:40](../../dist/js/engine/game/iris-wipe.js#L40) → `play(steps`; [dist/js/engine/game/iris-wipe.js:58](../../dist/js/engine/game/iris-wipe.js#L58) → `dispose()` |
| view/world/map-animations.js | [dist/js/view/world/map-animations.js:3](../../dist/js/view/world/map-animations.js#L3) → `export function animateMap` |
| view/fx/candy-burst.js | [dist/js/view/fx/candy-burst.js:96](../../dist/js/view/fx/candy-burst.js#L96) → `export class CandyBurst`; [dist/js/view/fx/candy-burst.js:104](../../dist/js/view/fx/candy-burst.js#L104) → `burst(at`; [dist/js/view/fx/candy-burst.js:120](../../dist/js/view/fx/candy-burst.js#L120) → `dispose()` |
| content/fx/muzzle-flashes.js | [dist/js/content/fx/muzzle-flashes.js:35](../../dist/js/content/fx/muzzle-flashes.js#L35) → `export const createGunFlash`; [dist/js/content/fx/muzzle-flashes.js:39](../../dist/js/content/fx/muzzle-flashes.js#L39) → `export const createBulletSpark` |
| content/fx/toon-fire.js | [dist/js/content/fx/toon-fire.js:18](../../dist/js/content/fx/toon-fire.js#L18) → `export const BURNING_FIRE`; [dist/js/content/fx/toon-fire.js:31](../../dist/js/content/fx/toon-fire.js#L31) → `export const GROUND_FIRE` |
| rules/combat/grenades.js | [dist/js/rules/combat/grenades.js:47](../../dist/js/rules/combat/grenades.js#L47) → `new ExplosionFX` |
| rules/combat/combat-system.js | [dist/js/rules/combat/combat-system.js:126](../../dist/js/rules/combat/combat-system.js#L126) → `new MeleeCues`; [dist/js/rules/combat/combat-system.js:412](../../dist/js/rules/combat/combat-system.js#L412) → `this.meleeCues.update` |
| rules/combat/enemy-fire.js | [dist/js/rules/combat/enemy-fire.js:298](../../dist/js/rules/combat/enemy-fire.js#L298) → `this.combat.meleeCues?.swing`; [dist/js/rules/combat/enemy-fire.js:46](../../dist/js/rules/combat/enemy-fire.js#L46) → `flash = createGunFlash` |
| rules/combat/weapon-equipment.js | [dist/js/rules/combat/weapon-equipment.js:171](../../dist/js/rules/combat/weapon-equipment.js#L171) → `const flash = createGunFlash` |
| rules/combat/player-death.js | [dist/js/rules/combat/player-death.js:55](../../dist/js/rules/combat/player-death.js#L55) → `new IrisWipe` |
| view/core/raid-render-warmup.js | [dist/js/view/core/raid-render-warmup.js:41](../../dist/js/view/core/raid-render-warmup.js#L41) → `new IrisWipe` |
| rules/combat/fire.js | [dist/js/rules/combat/fire.js:20](../../dist/js/rules/combat/fire.js#L20) → `new ParticleEffect` |
| rules/game/traversal.js | [dist/js/rules/game/traversal.js:172](../../dist/js/rules/game/traversal.js#L172) → `if (map.id === "sawmill")`; [dist/js/rules/game/traversal.js:373](../../dist/js/rules/game/traversal.js#L373) → `this.lights?.update`; [dist/js/rules/game/traversal.js:427](../../dist/js/rules/game/traversal.js#L427) → `this.lights?.dispose()` |
| tools/game/light-showcase.js | [dist/js/tools/game/light-showcase.js:93](../../dist/js/tools/game/light-showcase.js#L93) → `new ParticleEffect`; [dist/js/tools/game/light-showcase.js:126](../../dist/js/tools/game/light-showcase.js#L126) → `this.flame.update(dt)`; [dist/js/tools/game/light-showcase.js:146](../../dist/js/tools/game/light-showcase.js#L146) → `dispose()` |
| view/actors/courier-appearance.js | [dist/js/view/actors/courier-appearance.js:204](../../dist/js/view/actors/courier-appearance.js#L204) → `mergeActorAsSkinned([` |
