# 래그돌 (2026-12-06 조사·구현)

사용자 지시: 차에 치였을 때 / 폭발했을 때 / 쓰러졌을 때 래그돌을 쓴다.

## 조사 요약

| 주제 | 다른 엔진·게임이 하는 법 | 출처 |
|---|---|---|
| 몸 구성 | 뼈마다 강체 하나 + 관절 하나. 유니티 마법사 기준 11개(골반·척추·머리·팔 2마디·다리 2마디 ×2). 어깨·엉덩이 = 원뿔(swing-twist), 팔꿈치·무릎 = 경첩 | Unity Ragdoll Wizard; Jolt `SwingTwistConstraintSettings`("어깨 같은 관절에 근사") |
| Jolt API | `RagdollSettings`(Skeleton + Part = BodyCreationSettings + `mToParent` 관절) → `Stabilize`, `DisableParentChildCollisions`, `CalculateBodyIndexToConstraintIndex` → `CreateRagdoll(groupID, userData, system)` → `AddToPhysicsSystem`. 같은 래그돌끼리는 GroupFilterTable로 부모-자식 충돌 끔. `IsActive`로 잠듦 확인, `AddLinearVelocity`/`AddImpulse`로 밀기, `ResetWarmStart`로 재사용 | Jolt docs: class_ragdoll_settings, class_ragdoll, index(Sleeping, Collision filtering) |
| 애니→래그돌 | 쓰러지는 그 순간의 포즈를 몸 위치로 복사하고 걷던 속도를 이어 준다(Unreal "Set All Bodies Below Simulate Physics", 이어 붙이기는 그 프레임 스냅샷) | Unreal Physics-Driven Animation 문서, 포럼(blend-from-ragdoll-to-standing, blend physics weight spin) |
| 래그돌→애니(일어서기) | 마지막 래그돌 포즈를 스냅샷으로 잡고 몇백 ms 동안 애니로 섞는다. 물리 가중치 0↔1 직접 섞기는 회전 튐 문제가 많다 | Unreal 포럼(305703, 153769) |
| 많은 수 | Source: 래그돌은 클라이언트 전용(규칙에 영향 없음), `g_ragdoll_maxcount`/`cl_ragdoll_limit`(CS2 기본 20)로 수 제한, 넘으면 오래된 것부터 지움 | Valve wiki Client_ragdoll, Game_ragdoll_manager, Ragdoll; cl_ragdoll_limit 명령 설명 |
| 치우기 | Source: 쓰러진 뒤 몇 초(RAGDOLL_FADE_OUT_DELAY 3초) 후 페이드. 잠든 몸은 시뮬레이션을 멈춤 | Valve wiki Fading_Out_NPC_Ragdolls, Jolt 잠듦 |

## 우리 게임 결정 (구현)

- **화면과 판정**. 관절 물리는 뷰의 Jolt 월드(`view/actors/ragdolls.js`)에서 돈다. 레이와 수류탄은 이 몸과 충돌하지 않는다. 생존자의 실제 밀림은 호스트의 `forced` 이동이 담당하며 벽에 막힌다. 협동 게스트는 스냅샷의 위치와 기울기, 폭발마다 한 번씩 오는 충격 신호(`actor.animation`)로 몸을 그린다.
- **3인칭 폭압**. 피해가 실제 들어간 보병만 폭심 바깥으로 밀린다. 정중앙에서는 등 쪽으로 넘어진다. `content/games/shoulder.js`의 `hitStagger.blast`에서 속도 10 m/s에 거리 감쇠를 곱하고 질량의 제곱근으로 나눈다. 질량 3 초과, 비행 중, 탑승 중, 비활성 표적은 제외한다. 살아남으면 0.95초간 이동하고 0.25초 더 누운 뒤 조작이 돌아온다. 포탄 직격으로 쓰러지면 바로 `fall`을 쓰고 살아남으면 폭발 판정에서 한 번만 넘긴다. 냉장고 안으로 숨을 때 몸을 초기화해 증원 직후 누운 자세가 남지 않게 한다.
- **월드 크기**: 레이드 로딩 때 등록된 생김새마다 풀 크기만큼 몸을 잡는다. 만들다 실패하면 래그돌만 끄고 클립으로 쓰러진다. 레이드 중 추가되는 콜라이더(설치 엄폐물 등)도 따라 넣는다.
- **엔진**: `engine/physics-ragdoll.js`(PhysicsRagdolls: reserve/take/push/damp/read/awake/release), `engine/anim/ragdoll-rig.js`(뼈 ↔ 몸 프레임 변환), 레이어 `ragdoll`(`physics-layers.js`), `PhysicsWorld({ ragdollBodies })`.
- **데이터**: 몸 모양·관절 한계 `content/anim/chibi-ragdoll.js`, 맞은 것별 밀기 `content/combat/fall-push.js`(shot/melee/blast/ram).
- **경우별**: 쓰러짐(총·근접) = `fall` 신호의 `push`(가슴); 폭발 = `blast`(가까울수록 셈, 몸 전체 + 가슴에 `tip`을 더 줘서 넘어감); 차 = `ram`(접촉면 방향의 상대속도와 양쪽 질량 반영), 안 쓰러지고 넘어지기만 하면 `knock` 신호로 래그돌 → 넘어진 시간 끝나면 riseSeconds 동안 서 있는 자세로 섞음.
- **차와 래그돌**: 달리는 차(규칙에서 캐릭터를 통과시키는 `trigger`)는 래그돌도 통과한다. 밀어붙이면 규칙 위치와 3 m까지 벌어져서(실측) 넘어진 몸이 일어날 때 미끄러졌다. 느린·세운 차는 막는다.
- **풀**: 플레이어 전용 생김새는 4개, 적과 공유하거나 적 전용인 치비 생김새는 30개(약 13 KB씩)를 레이드 로딩 때 만들고, 생김새마다 하나씩 한 스텝 돌려 둔다(출격 중 생성 없음). 동시에 30개까지(limit), 넘으면 기존 쓰러짐 클립.
- **치우기**: 잠들거나 settleSeconds(2초) 지나거나 몸이 숨겨지면 그 자세로 고정하고 풀에 돌려준다. 쓰러진 몸은 lieSeconds(2초) 누워 있다가 기존 무덤 페이드.
- **공중 팔 동작**. 차량 충돌이나 폭압으로 몸이 뜨면 공용 리그의 어깨부터 팔꿈치와 손목까지 차례로 움직인다. 양팔은 서로 다른 박자로 허우적댄다. 화면에 보이는 몸의 가장 낮은 충돌 지점과 그 아래 지면의 간격이 줄어들면 움직임도 잦아들고 5.5 cm에서 멈춘다. 동작은 `CHIBI_RAGDOLL.flail`로 조절한다. 물리와 피격 판정에는 영향을 주지 않는다.
- **차량 폭발**. 탑승자의 피해는 폭발 순간에 적용한다. 숨겨진 운전석을 포함해 사망한 탑승자는 하차 위치에 모델이 나타날 때 차체 중심에서 바깥으로 한 번 날아간다. 보행자는 피격 즉시 날아간다.
- **사망 후 이동**. 몸은 충격과 중력, 바닥과 벽 충돌에 따라 움직인다. 장비는 사망 지점에 남고, 몸이 멀어져도 감속시키거나 당기지 않는다. 생존자는 일어설 때 위치가 어긋나지 않도록 이동 중인 판정 위치와 몸의 간격을 보정한다.
- **경사면에서의 옷과 머리카락**. 래그돌의 골반 아래 지면 높이로 스킨의 바닥을 보정한다. 몸이 멈추면 마지막 자세와 함께 이 높이를 저장한다. 사망 지점의 높이를 계속 쓰면 내리막에서는 옷이 머리 위로 들린다.
- **차량 충돌**. 시속 30·50·70km로 평지에서 서 있는 질량 1 보병을 포터로 정면 충돌했을 때 생존자 이동거리는 약 3.5·9.8·15.4m다. 수직 속도는 같은 높이의 지면에 일어서기 전까지 내려올 수 있도록 제한한다.
- **솔버**: 래그돌 월드는 속도 6회·위치 1회, 잠드는 속도 0.08 m/s(Jolt 기본 10·2·0.03).

## 측정 (2026-12-06, AMD Radeon 780M 노트북, 1920×1200, lab 적 30명을 한 프레임에 쓰러뜨림, `tools/headless/perf-ragdoll.mjs`)

| | 프레임 CPU 중앙/p95/최대 (ms) | 래그돌 스텝 중앙/p95 | 래그돌 포즈 중앙/p95 | 드로 중앙 |
|---|---|---|---|---|
| 쓰러지기 전 | 5.2 / 6.5 / 6.9 | 0 | 0 | 52 |
| 래그돌 30개 (2초) | 9.0 / 13.5 / 38.6 | 2.8 / 4.6 | 0.1 / 0.5 | 66 |
| 래그돌 끔(같은 장면, 클립, `--no-ragdoll`) | 6.1 / 13.4 / 38.0 | 0 | 0 | 45 |

쓰러뜨리는 그 프레임(최대값)은 래그돌이 있든 없든 약 38 ms(30명 쓰러짐 처리 자체). Jolt 힙: 128 MB 중 28.8 MB 사용(레이드 월드 + 래그돌 월드와 풀 4종×30), 쓰러진 뒤에도 28.8 MB. 사용자 컴퓨터(7900GRE)에서는 재지 않음.

## 임시값 (사용자 결정 필요)

lieSeconds 2, pool 30·limit 30, settleSeconds 2, 생존자 위치 보정 leash 1.5·leashPull 60, riseSeconds 0.5, 밀기 속도(shot 1.6 / melee 2.5 / blast 기본 8·3인칭 보병 10, tip 0.5 / ram 0.85×질량을 반영한 접근 속도, lift 0.36, tip 0.5), 솔버 값, 관절 한계 각도. 일어서기 전용 클립 없음.
