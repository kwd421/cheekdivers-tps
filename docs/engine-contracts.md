# REEDLINE 엔진 계약 — E2

## 판정 포즈 (S1)

JSDoc 원본: `engine/contracts/hit-pose.js`의 HitVolumeData·HitPoseSource.
`rules/simulation/hit-pose-source.js`(게임 몸 앵커로 만든 구현)의 `createHitPoseSource(model)`만 판정용 앵커 행렬을
만든다(W1, W4a). `model.transform`의 숫자 위치·XYZ 회전과 액터 소유 `actor.pose` 숫자(`model.rig.pose`와 동일 참조; 마지막 규칙 포즈의 몸통·머리,
구르기 시각, 그림판의 카메라 yaw·elevation·좌우)로 `rules/simulation/hit-pose.js`가
계산하며 장면 그래프 행렬과 스킨 boneMatrices를 읽지 않는다. 좌표는 미터, Y-up이다.
앵커는 root·torso·head·board이고 courier가 볼륨 생성 때 정한다.

- HitVolumeData는 `{matrix,center,radii,weakPoint,part}`다. weakPoint는 약점 표시(어느 몸 어느 볼륨이든 가능), part는 방어구를 고르는 부위 이름("head" 또는 null)이다. matrix는 앵커 월드 행렬의
  16개 숫자(Three elements 순서), center·radii는 앵커 로컬 `[x,y,z]`다.
  볼륨 순서·앵커·center·radii·weakPoint·part는 생성 시 고정하며 수치는 바꾸지 않았다.
  courier-hit-volumes, varyag-profile, scarecrow-appearance에서 생성하고
  실행 중 배열을 교체·추가·삭제하거나 치수를 바꾸는 경로는 없다.
- 모델당 원천 하나를 `model.hitPose`로 노출하며 모델이 소유한다.
  모델 dispose와 수명이 같다. 원천은 별도 리소스를 해제할 필요가 없다.
- `origin(out)`은 transform.position 값을 `{x,y,z}`에 복사하고 갱신하지 않는다.
  `root(out)`은 root 위치·XYZ 회전을 `{x,y,z,rx,ry,rz}`에 복사해 돌려주고, `pose`는
  포즈 숫자 레코드다(읽기 전용). 적 총구(`rules/simulation/weapon-pose.js`, W2)가 쓴다.
  `count`는 볼륨 수, `isWeakPoint(i)`는 갱신 없는 필터다.
  `readVolume(i,out)`·`readFlightVolume(i,out)`은 읽을 때 앵커 행렬을 숫자로
  계산해 복사한다. 노드를 갱신하지 않는다.
- out은 호출자(hit-volumes 모듈 scratch)가 소유한다. 한 동기 판정 호출
  안에서만 유효하며 다음 readVolume/readFlightVolume이 덮어쓴다.
  원천은 out을 보관하지 않는다. 행렬·center·radii·origin 모두 값 복사다.
- 탄도 record는 생성 시 `actor.model?.hitPose`를 pose로 보관한다.
  cache는 기존처럼 역행렬·head만 보관한다. 준비 시 volumes.length를 맞추며
  원천/볼륨이 없으면 빈 캐시, 광선 조회는 null이다. resetActorHistory의
  `cache.tick = -1`과 준비 시작 시 tick 설정을 유지한다.

W4b-2: Enemy.poseBody와 PlayerController.setPose가 `poseBody`(duck·flinch, 2026-11-28부터 걸음 흔들림 없음)로
액터의 pose 숫자를 정한다. courier.setPose는 별도 그리기용 숫자로 torso·head만
갱신한다. 적의 60Hz 제한·교대 위상과 반응·피격·숙임 즉시 갱신 조건은 그대로다.
DodgeRoll이 roll 시각과 roll 몸통을 쓰고 cancel에서 roll을 비운다.
쓰러짐·넘어짐·일어서기의 roll과 바닥 보정은 규칙이 motion.transform에 쓴 뒤
화면이 복사한다. 그림판의 카메라 방향 기록은 기존 그리기 시점에 남긴다. rules/ai/enemy.js의 스폰·이동·회전,
rules/ai/system.js의 분리 보정과 개발 순간이동/저장 복원은 root 변환을 바꾼다.
rules/combat/shot-resolution.js의 사망은 root.rotation.z=1.48과 높이를 바꾼다.
root scale·부모 변환은 판정에 넣지 않는다(쓰는 곳 없음). 구르기 중 판정 몸통은
`rules/simulation/roll-lift.js` 표(구르기 시각만의 함수, `tools/butter/bake-roll-lift.mjs`로
생성)만큼 올라간다. 화면 피벗(view/actors/dodge-roll-view.js)은 지금처럼 살아 있는
스킨의 가장 낮은 점으로 땅에 맞춘다. 플레이어 판정은 이 볼륨을 쓰지 않고
기존 root.position·crouched의 두 구를 사용한다.

| 조회 | 실행 경로 | 계산 시점 |
|---|---|---|
| intersectActor → intersectPose | aim-rig.refreshWeakTargets: combat-actions, combat-system | origin 빠른 거부 후 weakOnly 통과 볼륨마다 앵커 행렬 계산 |
| intersectActor → intersectPose | aim-rig.sampleTarget: 조준 갱신, aim-rig-draw HUD, grenades, dev-api, 발사 조준 | 같은 조회 시점, 같은 볼륨별 계산 |
| intersectActor → intersectPose | enemy-fire-shot.friendlyInLine: enemy-fire 발사 게이트 | padding 0.08; npc.includeNpcs=false라 제품에서는 조회 전 반환 |
| intersectFlightActor → prepareFlightVolumes | projectile-flight.advance | 빠른 거부 통과 후 틱 첫 조회만, 볼륨별 1회 계산 |

앵커 행렬은 숫자로 만들지만 hit-volumes.js의 교차 계산은 Matrix4·Vector3·Quaternion의
Three 수학을 유지하는 과도기다. 따라서 architecture-boundaries ROOTS에는 계약 파일만
넣고 three를 import하는 rules/combat/hit-volumes.js는 넣지 않는다. getWorldScale은
갱신 후 matrixWorld.decompose이며, 복사 행렬의 decompose도 같은 연산이다.
R3는 이 조회 시점·갱신 위치·대상·횟수를 지켜야 한다. E6b에서 수학 의존을
대체하고 포즈 캡처를 틱의 정해진 지점으로 옮겨도 되는지 별도로 검증한다.

## 숨김 적 논리 행렬 (E8e)

시각 컬링을 지원하는 courier는 초기화 뒤 숨김 상태의 setPose에서 논리 행렬을
즉시 갱신하지 않는다. root 하위의 저장된 `matrixWorld`는 최신이 아닐 수 있다.
읽는 쪽이 `updateWorldMatrix` 또는 `getWorldPosition`으로 조상까지 갱신해야 한다.
판정(`HitPoseSource`)은 노드 행렬을 읽지 않는다.
setPose 뒤 root가 다시 움직일 수 있으므로 저장 행렬을 최종 스냅샷으로 보지 않는다.
`setVisualActive(true)`로 가시성이 복귀하면 최신 외형 포즈를 샘플하고 전체 행렬을 갱신한다.
보이는 상태·초기화·컬링 미지원 외형의 기존 갱신 순서와 소비자 갱신은 유지한다.

## 공통 규약 (확인된 세션 범위)

- 공간 단위는 미터, 위쪽은 Y-up이다. 각도·회전 규약은 E4에서 확정한다.
- dt는 현재 호출부가 전달하는 초 단위 값이다. `GameSession.advanceClock(dt)`는
  유한한 양수만 받아 기존 속도인 `dt * 0.5` 게임 분을 더한다.
- 실행 순서는 현재 `TraversalMode.update` 호출부를 따른다:
  미션 → 인벤토리 → 카메라 → 조준 → 플레이어 이동 → 시야 → AI → 전투 →
  lifecycle.tick → 가시성 → 입력 정리. E2는 dt와 실행 순서를 바꾸지 않는다.
- 아이템 ID는 `crypto.randomUUID()`이며, 없으면
  `item-${Date.now()}-${Math.random().toString(36).slice(2)}`다
  (`content/inventory/items.js`). 출격 ID도 UUID이며, 없으면 `String(Date.now())`다
  (`rules/inventory/session/raid.js`). 두 ID는 저장 시 그대로 직렬화된다.
  시간·난수·crypto 의존은 남아 있다. 임무 제출 시각도 `new Date()`를 사용한다.
- 반환값은 별도 표기가 없으면 참조다. `snapshot()`도 살아 있는 그리드·아이템
  참조를 포함하며, 실제 저장 복사는 JSON 직렬화 시 이루어진다.
- 세션 행동 메서드의 결과는 문자열 메시지(`""` = 성공)이며, 개별 메서드에
  명시된 boolean 등의 반환 계약은 그대로다. `save()`는 성공 여부 boolean이다.
  영속 세션 생성 시 storage가 없으면 `TypeError("GameSession needs a storage")`다.

## 동기 저장소

JSDoc 원본: `dist/js/engine/contracts/storage.js`의 `SyncStorage`.

```js
{ getItem(key): string | null, setItem(key, value: string): void }
```

호출은 동기이며 예외는 실패를 뜻한다. 저장소의 소유권은 호출자에게 있다.
세션은 저장소를 닫거나 지우지 않으며, 자신의 슬롯 키 하나만 읽고 쓴다.

`GameSession({ storage = null, slot = 1, ephemeral = false } = {})`에서
숫자 2·3만 별도 슬롯이고 나머지는 1이다. 키는 `reedline.campaign.v1`,
`reedline.campaign.v1.2`, `reedline.campaign.v1.3`이다. URL 해석은 조립부가 한다.

- `engine/platform/browser-storage.js`: `browserStorage`는 호출 시에만
  `globalThis.localStorage`에 접근한다. 접근 자체가 던져도 세션의 기존 try가 처리한다.
- `engine/platform/memory-storage.js`: `createMemoryStorage(entries = {})`는 Map 기반이다.
  없는 키는 null, 초기 값과 쓰는 값은 문자열로 저장한다. 실패 주입 옵션은 없다.
- 읽기/JSON 파싱 실패와 형식 복원 실패는 기존 오류 문구를 남기고 저장을 차단한다.
  손상된 원문은 보존한다. 쓰기 실패는 false이며 다음 성공 쓰기는 오류를 비운다.
- ephemeral 세션은 storage가 없어도 생성되며, 주입하더라도 읽거나 쓰지 않는다.

세션 하위의 `content/pack.js`는 import 시 URL·localStorage를 읽는다.
try로 보호된 기존 팩 선택 경로이며 E8 미션/콘텐츠에서 제거할 환경 의존성이다.

## 피해 (E3a)

JSDoc 원본: `dist/js/engine/contracts/hit.js`의 `PlayerHitInput`·`PlayerHitResult`.
`rules/simulation/player-damage.js`의 `resolvePlayerHit(state, hit)`는 맞은 경우의
계산만 맡는다. 입력은 값 복사본이며 변경하지 않고 새 결과 객체를 반환한다.

- state: `{ health, minHealth, durability, profile }`. Vitals가 머리/몸에 맞는
  내구도를 한 번 읽고 `armorProfile?.(head) || { grade: durability ? 1 : 0 }`을
  계산한다. armorless면 장비를 읽거나 profile을 호출하지 않고 내구도 0과
  `{ grade: 0 }`을 전달한다.
- hit: `{ raw, head, penetration, armorless }`. raw는 방어 전 피해다.
- 결과: `{ durability, damage, health, healthLoss, rollsBleed, bleedChance }`.
  damage는 방어 후 피해이며 기존 `Vitals.hurt`의 반환값이다. healthLoss는
  실제 체력 감소량으로 `minHealth` 하한 때문에 damage보다 작을 수 있다.
  체력·피해·내구도 단위는 체력 포인트다. armorless의 결과 내구도는 입력
  그대로이며 Vitals는 장비에 쓰지 않는다.
- 순수 계산은 난수를 쓰지 않는다. `Vitals.random = () => Math.random()`을
  주입 지점으로 두며 호출할 때 전역 난수 함수를 읽는다. damage > 10일 때만
  장비 setter → 체력 반영 → lastDamage = 1 뒤에서 한 번 호출한다.
  penetration !== null이고 방어되었으면 확률 0.08, 나머지는 0.24이며
  난수가 확률보다 작을 때 기존 출혈 상태를 갱신한다.
- 조기 반환은 Vitals의 `dead || sheltered || (invulnerable && !armorless)`
  단락 평가 순서를 유지한다. dead/sheltered가 아니면 armorless여도
  damageGuard는 평가된다. 조기 반환 시 장비·profile·난수를 읽지 않는다.
  치료 취소, 출혈 적용, 사망 시 resetBleedTick, 체력 감소 시
  onHealthImpact 알림은 기존 순서대로 Vitals에 남는다.

### 적 피해 (E3b)

JSDoc 원본: `engine/contracts/hit.js`의 `EnemyHitInput`·`EnemyHitResult`.
`rules/simulation/enemy-damage.js`의 `resolveEnemyHit(state, hit)`는 입력을 변경하지
않고 새 `{ durability, wear, damage, health }`를 반환한다. 난수를 사용하지 않는다.

- state: `{ health, immortal, durability, grade, maximum }`.
  `Enemy.takeDamage`가 ITEMS에서 정의를 조회하며, gear가 없거나 armorless면
  내구도·등급·maximum을 모두 0으로 전달한다. maximum은 현재 미사용이어도
  기존과 같이 resolveProtection에 전달한다.
- hit: `{ raw, head, penetration }`. 단위는 체력 포인트다.
- damage는 실제 감소량으로 남은 체력으로 잘린다. immortal은 방어 후
  잘리기 전 피해를 반환하고 체력 하한은 1이다.
- gear 내구도 쓰기 → sinceHurt = 0 → health 쓰기 → immortal의 dps.total·
  dps.idle 쓰기 → damage 반환 순서를 유지한다. armorless면 gear를 읽거나
  쓰지 않는다. 호출자는 결과 durability 대신 `max(0, gear.durability − wear)`로
  장비 자신의 필드에 쓴다(필드 없는 복원 장비는 옛 코드처럼 NaN).

| 정책 | 플레이어 (Vitals.hurt) | 적 (Enemy.takeDamage) |
|---|---|---|
| 조기 반환 | dead·sheltered·구르기 무적(armorless 제외) | 없음 |
| 반환 damage | 방어 후 피해, 실제 감소량과 다를 수 있음 | 실제 감소량, immortal은 방어 후 전체 피해 |
| 체력 하한 | minHealth | 일반 0, immortal 1 |
| 난수 | damage > 10일 때 Vitals에서 출혈 추첨 1회 | 없음 |

## 피해 연출 (E3c)

`DamagePipeline(combat, presentation = null)`은 규칙을 소유하고,
`DamagePresentation(combat)`은 피해 연출을 소유한다. presentation이 null이면
Node에서 브라우저 전역 흉내나 feedback·hud·hitFrom·playAction 없이 규칙만 실행한다.

- 규칙: apply의 shield 흡수 → vitals.hurt/target.takeDamage → recordSourceHurt,
  deal의 finishEnemyDeath, resolve의 creditKill → ai.notifyDamage → receiveHit.
- 연출: playerHurt의 hitFrom → feedback.hurt → playAction,
  enemyHit의 feedback.hit, confirm의 hitTime → HUD textContent → feedback.kill.
  플레이어 연출 조건은 각각 damage > 0 && from, damage > 0,
  damage > 0 && !armorless다. confirm의 kill은 killCue일 때만 호출한다.
- 적 resolve의 전체 순서는 creditKill → notifyDamage → enemyHit → receiveHit이며,
  deal은 apply → finishEnemyDeath → resolve → 플레이어 공격 confirm 순서다.
  연출은 큐에 넣지 않고 원래 자리에서 동기 호출한다. 연출도 Math.random을
  소비하므로 지연하면 후속 규칙의 난수와 전체 호출 순서가 달라진다.
  hurt는 1회, hit는 marker=true면 4회, false면 2회이며 실행 중인 오디오는
  일반 hit에서 1회, punch에서 2회를 더 쓴다. 난수 스트림을 분리하지 않는다.

효과 데이터 e는 ID와 값만 담고 Mesh·DOM·함수·combat/session 객체는 넣지 않는다.
playerHurt는 `{ damage, weakPoint, pellets, tone, from, armorless }`, enemyHit는
`{ damage, weakPoint, pellets, point, marker, aimRadius, aimRoll, killed, tone, sound }`,
confirm은 `{ downed, killCue }`를 받는다.
완료(E6c): enemyHit의 별도 인자는 targetId이며, from/point는 `{x,y,z}` 값
또는 null이다. DamagePipeline.resolve는 원래 연출 호출 자리에서 좌표를 복사한다.
presentation은 combat.ai.enemies에서 id로 적을 찾고 feedback.hit에 같은 적 객체를
전달한다. 사망한 적도 조회하며 없는 id는 무동작이다. playerHurt는 hitFrom에
새 THREE.Vector3를 전달해 기존 clone·sub의 좌표 결과를 유지한다.
feedback.hit는 point를 mark로 전달하며 mark는 contactPosition에 x/y/z를 복사한다.

enemyDowned(targetId)는 이름표를 숨긴다. finishEnemyDeath는 presentation이 없으면
직접 이름표를 숨겨 기존 동작을 보존한다. friendlyFlash(targetId)는 조회한 적의
root를 flash하며 visibleToPlayer 판정은 규칙에 남긴다.
coverHit({point,aimRadius,aimRoll,fell,cover})는 feedback.mark → 조건부 flash
순서다. point는 값이며 cover는 object를 연출이 읽는 과도기 불투명 차단물 record다.
cover의 confirm은 기존처럼 ShotResolution에서 연출 직후 호출한다.

사망 규칙 enemyDies({alive,health})는 boolean `alive && !(health > 0)`이며
NaN도 기존 조건과 같다. finishEnemyDeath는 조건 → alive=false → 이름표 숨김
→ navigator.stop → attackIntent=null → root.rotation.z=1.48 →
root.position.y=space.floorAt(x,z).y+0.43 → true 순서다. 이미 죽었거나 양수 체력이면
false다. 개발 kill과 저장 복원은 이 어댑터로 합치지 않는다.

규칙이 관찰하는 연출 결합도 남는다. playAction → 자세 → 총구 위치
(`combat-system.js`의 shoot), hitFrom의 hurtKick → cameraKick의 카메라 오프셋
→ `engine/core/renderer.js`의 카메라 → `aim-rig.js`의 조준·명중 판정이다.
총구: E6a, 조준 광선·clearLane: E6b로 나눈다. 자세에 따른 총구 좌표는
E6a 어댑터에서 샘플한다. 조준 광선은 펠릿별 산포 난수와 얽혀 있으므로
탄도 해석과 함께 hurtKick → 카메라 → 조준 경로의 동일성을 검증한다.

## 물리 (E4)

JSDoc 원본: `engine/contracts/physics.js`의 `PhysicsHandle`, `PhysicsVector`,
`PhysicsRotation`, `PhysicsImpactListener`. Jolt 객체는 어댑터 안에만 둔다.

- `addBall`은 해당 PhysicsWorld가 소유하는 동결된 빈 객체 핸들을 반환한다.
- `position`, `velocity`, `angularVelocity`는 `{x,y,z}`, `rotation`은
  `{x,y,z,w}` 단위 쿼터니언을 반환한다. 좌표는 월드 미터, Y-up이다.
  매번 새 일반 객체이며 호출자가 소유하고 어댑터는 반환값을 보관하지 않는다.
- 입력 벡터는 호출 중에만 읽고 보관하지 않는다. THREE.Vector3도 x/y/z만
  읽는다. `setVelocity`, `setAngularVelocity`는 항상 body를 깨운다.
- `impacts(handle)`는 시작 접촉의 누적 수다. `onImpact(handle, fn)`은
  동기 리스너 하나를 교체하며 null이면 해제한다. 카운트 증가 뒤 불투명 핸들을
  인자로 넘긴다. 각 충돌의 두 기록은 기존 순서로 처리하되 각 기록의 증가·호출
  직전에 아직 이 월드에 있는지 확인한다. 첫 콜백이 상대를 제거하면 상대의
  카운트도 증가하지 않고 리스너도 호출하지 않는다(기존과의 의도한 차이).
- 제거되거나 다른 월드의 핸들로 조회·변경·등록하면
  `Error("unknown physics handle")`다. `remove`는 없는 핸들이나 다른 월드
  핸들을 무시하고 원래 월드는 건드리지 않는다. 반복 제거는 안전하다.
  제거 시 리스너를 지우며 이후 접촉 이벤트는 전달하지 않는다.
- `dispose()`는 모든 기록과 리스너를 지운다. 이후 사용은 정의하지 않는다.

## 공간 조회 (E5)

JSDoc 원본: `engine/contracts/space.js`의 MovementSpace·SpacePosition.
좌표는 월드 미터, Y-up이며 원은 바닥 위 수직 원기둥의 수평 단면이다.

- `resolveMove(position, dx, dz, radius, height) → {x,y,z}`는 입력 위치를
  바꾸지 않고 새 객체를 반환한다. 벽에 막히면 벽면을 따라 미끄러진다.
- 막는 기록은 `!disabled && maxY >= floorY + 0.1 &&
  minY <= floorY + height - 0.08`이다. 두 경계값 모두 막는다.
- `findStandable(x,z,radius)`는 설 수 있으면 요청한 x/z와 바닥 y를 반환한다.
  아니면 반경 0.6 m 간격, 최대 14 m의 이산 원주 표본 중 처음 설 수 있는 점을
  반환한다. 실패하면 원래 x/z와 그 바닥 y다. 반경 안의 빈 공간도 표본이 놓칠 수 있다.
- 평지에서 WorldQuery 바닥 y는 `map.height(x,z) + 0.045`다.
  공통 테스트는 어댑터별 바닥 y를 픽스처로 받는다.
- 계단·경사·문 여닫기·walkable 세부 의미는 WorldQuery가 정의한다.
  공통 계약 사례는 평평한 바닥만 다루며 이 세부 사항은 범위 밖이다.
- FlatSpace는 테스트·예제용이다. floorY(기본 0), width/depth 사각 경계와
  `{x,z,w,d,angle,minY,maxY,disabled}` 벽 기록을 사용한다. 밖은 설 수 없다.
  회전 사각형 접촉은 공용 circleContact로 구한다. 게임에서는 사용하지 않는다.
- 지붕 기록(W3, `RoofSpace`): WorldQuery가 만들 때 한 번 `view/game/roof-data.js`로
  건물 지붕의 불투명·비인스턴스 메시를 숫자로 읽는다(주인 건물 번호, 월드 행렬과 역행렬,
  월드 구, 지역 상자, 지역 삼각형). `roofHits(from, dx, dy, dz, distance, near, far)`는
  `engine/lib/geometry/triangle-ray.js`로 양면 삼각형을 재고 `[{owner, distance}]`를
  가까운 순서로 반환한다. three.js r187 Raycaster와 같은 식이라 답이 같다
  (`tools/headless/roof-parity.mjs`). 화면이 지붕을 숨겨도 지붕은 시야와 탄을 막는다.

## 적 위치 소유 (E8h)

EnemyMotion.position(일반 객체)이 원본이며 place(x,y,z)가 축별로 변경한다.
Enemy.place는 motion.place 직후 #mirror를 호출한다. 변경과 거울 사이에
다른 읽기·콜백을 넣지 않는다. #mirror만 적 root.position을 쓰며 기존
Vector3와 원본 position 객체는 인스턴스 수명 동안 교체하지 않는다.
축별 직접 대입으로 -0·NaN·undefined도 보존한다. Vector3.set의 undefined z
기본값을 쓰지 않아 저장 fromArray의 짧은 배열 의미를 유지한다.

| 쓰기 | 새 입구와 순서 |
|---|---|
| W1 스폰 | 같은 자리에서 motion 생성 → Enemy.place → #mirror |
| W2 경로 | RouteFollower(world,place)의 콜백. moved·remaining·progress·blocked 계산 뒤, progressDistance 누적 전 동기 호출 |
| W3 crowd yield | 이웃에 막히지 않을 때만 this.place(next...) |
| W4 적–적 A | A 예산 차감 뒤 a.place(next...) |
| W5 적–적 B | A 쓰기 뒤 B 예산 차감 → b.place(next...) |
| W6 플레이어–적 | player.place 먼저 → 적 resolveMove → enemy.place(enemyPoint...) |
| W7 사망 | rotation.z → 같은 floorAt(x,z).y+0.43 → target.place(기존 x,y,기존 z) |
| W8 복원 | 저장 배열 [0],[1],[2] → enemy.place → yaw 복원 |
| W9 개발 순간이동 | findStandable → e.place → navigator.stop; park/parkAll도 같은 경로 |

위치 읽기는 root.position에 남는다. nearby 배열과 근접 hit.from의 참조 보관,
화염 hit.from 별칭은 동기 거울 덕분에 이후 변경을 즉시 관찰한다.
SourceNotice·sound-field의 좌표 복사도 그대로다. 경로 탐색·회피·분리 계산,
회전 소유·행렬 갱신 시점은 변경하지 않는다. 사망의 xyz 거울 쓰기는 의도한
구조 차이이며 x/z는 이전과 Object.is로 같은 값이다.

쓰기 소유권은 정적 정규식 검사로 보증하지 않는다. 별칭·변경 메서드를
놓칠 수 있으므로 상태 문서 §37의 W1–W9 감사와 외부 새 빌드의 실행 중
감시를 함께 쓴다. 적 위치 인스턴스의 x/y/z 접근자·변경 메서드를 가로채
호출 스택이 #mirror 안인지 확인하고 매 스텝·Enemy.update 직후·분리 직후
motion/root의 축별 Object.is와 객체 동일성을 검사한다. Node 테스트는 이
브라우저 감시 및 제품 추적을 대신하지 않는다.

## 이동 명령과 위치 소유 (E5)

`readMoveCommand(input) → {x,z,sprint}`: x는 D/→ − A/←,
z는 S/↓ − W/↑, sprint는 ShiftLeft/ShiftRight의 isDown 값이다.
isDown만 호출하고 소비하지 않는다. 호출 위치는 기존 ix/iz 계산 자리다.
Space → KeyC → 조건부 Escape 소비 순서는 controller에 남는다.
구르기/사망/가방의 조기 반환과 구르기 시작 시 Escape 미소비,
키보드 이동 시 Escape 단락 평가도 그대로다.

PlayerMotion.position(일반 객체)이 이동 원본이며 place와 walk가 변경한다.
W4a: PlayerMotion·EnemyMotion은 `transform = { position: {x,y,z}, rotation: {x,y,z} }`도
소유한다. place는 두 위치를 함께 갱신한다. transform은 쓰러짐 높이·기울기와
탑승 좌석 보정을 포함한 판정 좌표이며 SightQuery·Traversal·HitPoseSource가 읽는다.
화면은 이 레코드를 Three 루트에 복사한다. 루트 변경을 시뮬레이션으로 역전파하지 않는다.
W4b-2에서는 포즈·쓰러짐 수치를 규칙이 기존 호출 위치에서 먼저 쓰고
화면에 반영한다. 좌석 보정은 W4b-1의 숫자 소켓에서 온다. 후속 카드는 이 호출 순서와
이동 위치/판정 transform의 차이를 보존해야 한다. 스냅샷·이벤트는 아직 만들지 않는다.
PlayerController.place는 motion.place 직후 #mirror를 호출하고,
걷기는 motion.walk 바로 다음 줄에서 #mirror를 호출한다.
변경과 거울 사이에 다른 읽기·콜백을 넣지 않는다.
PlayerView가 player.root.position을 쓰며 기존 Vector3 인스턴스를 유지하므로
읽기 별칭은 이후 위치 변경도 즉시 관찰한다. 구르기·사망·AI 분리·개발 순간이동·
저장 복원·편집기 복원도 controller.place를 거친다.

쓰기 소유권은 정적 정규식 검사로 보증하지 않는다. 별칭·lerp·setY·복합 대입을
놓칠 수 있기 때문이다. engine-migration-status.md E5의 수동 감사 표와,
외부 새 빌드에서 인스턴스 x/y/z 접근자·변경 메서드를 가로채 호출 스택이
#mirror 밖인지 검사하는 실행 중 감시로 확인한다. 매 스텝 motion/root 일치도
검사한다. 이번 Node 워커 테스트는 그 브라우저 실행 중 감시를 대신하지 않는다.

## 스태미나·구르기 (E8a)

`rules/simulation/player-stamina.js`는 호출자 소유 state를 직접 갱신한다.
제품에서는 PlayerController 자체가 state다. stamina, maxStamina, sprinting,
exhausted, recoveryDelay는 initStamina가 종전 값으로 초기화하며 tireless는
초기화하지 않는다(기존 undefined 유지). 별도 복제본·양방향 동기화·접근자는 없다.
selectSprint는 입력/상태 플래그를 받아 탈진 해제 후 달리기를 판정한다.
stepStamina는 loadTier의 기존 참조를 반환하며 소모 또는 회복을 수행한다.
movementSpeed는 인자와 zone 배열을 동기적으로 읽고 보관·변경하지 않는다.
payRollStamina는 비용을 지불하고 탈진·지연·달리기를 갱신한다. tireless도
Roll.start의 비용 자격 검사를 통과해야 하며 지불만 생략한다.

`rules/simulation/roll.js`의 Roll은 DodgeRoll이 소유하며 같은 수명을 가진다.
elapsed/cooldown은 초, direction은 살아 있는 일반 `{x,z}` 참조다.
start(x,z,yaw,flags)는 active → cooldown → dead → inventoryOpen → 비용 부족
순으로 실패하면 false, 성공하면 비용 숫자를 반환한다. 실패 시 상태는 그대로다.
성공 시 방향 설정·Vector2와 같은 sqrt/역수 곱 정규화·elapsed=0까지만 수행한다.
호출자는 toss 난수와 landing을 먼저 처리한 뒤 commitStart로 cooldown을 설정하고,
payRollStamina → aiming=false → cancelPath → onRollStart를 동기 실행한다.
규칙 모듈은 난수를 호출하지 않는다. FLIP_FROM/DIVE_DISTANCE는 표현도 공유한다.

advance(dt,load,limit)는 경과 시간을 갱신하고 이번 거리 숫자를 반환한다.
move는 그 거리로 space.resolveMove(position,dx,dz,0.46,height)를 한 번 부르고
새 `{next,yaw,moved}`를 반환한다. next는 공간이 반환한 참조이고 입력 위치는
변경하지 않는다. 호출자는 즉시 player.place → yaw → 누적 거리/lastMovement →
holdRollStamina → pose 또는 cancel 순으로 반영한다. 좌표는 미터, yaw는 라디안이다.
dt 정책과 입력 소비 위치는 E5와 같으며 경로 탐색/진행은 옮기지 않았다.

snapshot은 새 객체와 새 direction 배열을 반환한다. 저장 형식은 종전 그대로
`{elapsed,cooldown,direction:[x,z]}`다. restore는 이 값을 복사하고 입력을 보관하지 않는다.
범위 제한·숫자 변환·방향 배열 검증·정규화·작은 방향 대체도 종전과 같다.
restore(null)은 cancel 후 cooldown/direction을 유지한다. 잘못된 방향 배열은
기존 방향을 유지하되 길이 제곱이 0.1 미만이면 (0,1)로 바꾼다.
stamina만 종전 저장 필드로 복원하며 exhausted/sprinting/recoveryDelay/tireless를
추가 직렬화하거나 구르기 복원으로 재계산하지 않는다.

## 무기 주기 (E6a)

`rules/simulation/weapon-cycle.js`의 `WeaponCycle(instance, { actorMode = "player",
free = () => false, onSound = () => {}, onCancelReload = () => {},
random = () => Math.random() } = {})`가 기계 상태를 소유한다. instance는 기존 아이템
참조이며 rounds·reserve·condition을 직접 변경한다. actorMode는 player/npc만
허용하며 플레이어만 내구도를 소비한다. free는 기존 위치·횟수로 호출한다.

- 소유 필드: cooldown, reloadRemaining, reloadDuration, reloading, reloadTo,
  reloadTotal, reloadAmmoKind, shotAge, dryAge, triggerPressed, reloadScale,
  kick, shake, ruleKey, effectiveRules, handling, handlingKey.
  시간은 초이며 dt는 기존 호출자가 전달한 값 그대로다.
- rules/dry getter, syncHandling/resetHandling/updateHandling/shotHandling,
  snapshotHandling/restoreHandling, fire/reloadTarget/reload/reloadProgress/
  cancelReload/tick이 기계 API다. 규칙·조작감 객체는 기존 참조를 유지한다.
- fire는 기존 dry → cooldown → 재장전 판정 순서로 false를 반환하거나,
  탄·내구도·쿨다운·반동을 바꾸고 random 1회 → onSound("shot") 뒤 true다.
  빈 총 소리는 triggerPressed일 때만 나며 dryAge 간격도 그대로다.
- cancelReload는 reloading=false → reloadAmmoKind=null → reloadRemaining=0
  직후 동기 onCancelReload를 호출한다. 산탄 장전 중 발사·탄종 변경·장전 완료
  모두 이 경로로 모델 magazine·reloadPose를 복구한다. 완료는 reload-seat 뒤,
  산탄 발사는 shot 소리·행렬 갱신 전에 복구한다.
- tick은 쿨다운·나이·재장전·kick 감쇠 순서다. 탄종 변경 취소만 false이며
  그때 kick 감쇠와 runtime의 모델 연출을 건너뛴다. 다른 경로는 true다.
- WeaponRuntime은 기계 필드를 읽기/쓰기 접근자로, 메서드를 위임으로 노출한다.
  기존 여섯 clock 필드의 Object.assign(runtime, clocks) 복원과 저장 형식은 같다.
  instance/model/onShot/aimShare/home/homeRotation/magHome은 어댑터에 남는다.

`rules/simulation/weapon-rules.js`는 기존 규칙·인스턴스 생성 함수의 원본이고
weapon-runtime.js는 더 이상 재수출하지 않는다(E8c). handling/mods/ammunition/condition은
Three·DOM import가 없다. createWeaponInstance는 호출 시
`globalThis.crypto?.randomUUID?.()`를 사용하고 없으면 Math.random으로 ID를 만든다.
따라서 환경·난수 의존은 유지되며 완전한 결정론적 생성기는 아니다.

## 총구 입력 (E6a)

WeaponRuntime.fire는 cycle.fire 성공 뒤 root.updateWorldMatrix(true,true) →
muzzle.getWorldPosition(runtime 소유 muzzleScratch) → onShot(model,rules,muzzle)
순서로 동기 실행한다. 좌표는 월드 미터, Y-up이며 다음 발사에 덮어쓰는 Vector3다.
소비자는 보관 전에 복사해야 한다. 플레이어 shoot는 기존 combat.muzzle에 copy,
적 shoot는 clone하여 기존 새 객체 소유권을 유지한다. prepareShot 이후 발사된
사격의 총구 좌표는 명시 입력이며 자세·손 추적·반동에 따른 샘플 시점은 같다.
카메라의 sampleBaseAim/sampleShotDirection은 E6b까지 기존 경로에 남는다.

| 남은 모델 총구 조회 | 용도·후속 |
|---|---|
| enemy-fire-shot.clearLane | selectAim·enemy.fireLine의 실제 발사 전 판정 결합, E6b |
| enemy-fire-shot.friendlyInLine | npc.includeNpcs=false로 제품 미실행 |
| aim-rig.js HUD 총구 | 연출 |
| enemy-fire.js warning 총구 | 적 조준 경고 연출 |
## 사격 공간 (E6b)

`engine/contracts/shot-space.js`의 ShotSpace는 탄도·명중의 공간 조회 계약이다.
`traceProjectile(from,to,options?)`와 `coverBlock(origin,from,to)`는
`{t,record}|null`, `traceSolid(from,to)`도 같되 고정 벽과 문을 함께 본다(문만 따로 보는 두 번째 레이 없이).
`staticRevision()`은 number,
`coverProtects(at,from)`은 record|null, `lineClear(from,to)`는 boolean이다.
`floorAt(x,z)`는 호출 시점의 combat.ai.world.floorAt에 위임하고 바닥 결과를
그대로 반환한다. 사망 어댑터는 그 결과의 y를 사용한다.
trace 옵션 `{dynamicOnly?,skip?(record)}`는 동일 객체로 전달한다.
lineClear는 기존 `sight.clear(from,to,{vision:false})`와 같다.

`createShotSpace(combat)`는 동결 객체이며 각 호출 시점의 combat.ai.sight,
combat.ai.world, combat.cover에 위임한다. 인자와 결과를 복사하거나 감싸지 않는다.
record는 불투명 차단물이며 기존 판정은 kind·hp, 연출은 object를 읽는다.
flight.staticRecord는 revision 변경까지 동일 참조를 보관한다.
조회 순서·횟수·인자·단락 평가와 호출마다 만드는 skip 클로저를 유지한다.
ShotResolution이 소유하고 ProjectileFlight가 같은 space를 사용한다.
적 laneClear(chest,muzzle,target)는 두 구간을 &&로 검사한다.
clearLane은 target 검증 → 모델 없음 반환 → 총구 getWorldPosition → chest 계산
→ laneClear 순서의 어댑터다.

## 사격 조준 (E6b)

ShotAim은 `{point: 새 Vec3, weakPointAimed: boolean, weakTargets: [적 id, 약점 부위][], onActor}` 값 데이터다.
발사당 한 번 captureShotAim으로 refreshWeakTargets → sampleBaseAim →
weakTargets.size 판독 순서로 캡처한다. weakTargets는 HUD용으로 계속 갱신한다.
shoot의 shield.open·muzzle.copy 직후 캡처하고 prepareShot·displayedRadius보다
앞서 base point를 얻는다. sampleTarget(false)는 sight·nextShotId를 읽지 않고,
prepareShot은 카메라·적 앵커를 읽지 않는다. 제품 handling의 displayedRadius는
행렬을 갱신하지 않는다. 이 순서 변경 사이에 updateWorldMatrix 호출은 없다.

| 시점 | 카메라·피격·조준 |
|---|---|
| N 추적·줌 | aimFollowCamera.update(deferCamera=true) → aim.update → updateZoom → updateCamera; N−1 끝의 cameraOffset 사용 |
| N 전투 | flight.advance에서 피격 → hitFrom/hurtKick → 플레이어 발사 → enemyFire.update → hurtKick 감쇠 |
| N 끝 | cameraKick(kick×shake + hurtKick) → updateCamera |
| N+1 발사 | N의 hurtKick이 조준 광선에 반영됨 |

hurtKick·cameraKick·updateCamera와 앵커 갱신 지점은 변경하지 않는다.
제품 네 무기는 모두 handling이며 펠릿은 캡처 point에서 방향을 계산한다.
비 handling은 제품 미실행, 단발 비 handling은 화면 원판 샘플로 카메라를 읽음.

| 남는 화면·연출 조회 | 범위 |
|---|---|
| kick·shake 투영, aim.shot, displayedRadius | 기존 연출 유지 |
| aim-rig-draw의 sampleTarget | HUD |
| grenades의 sampleTarget | 수류탄 |
| dev-api의 sampleTarget | 개발 조작 |
| sampleTarget의 cover.rayHit | 조준 화면 |

## 플레이어 맨손 주먹 (E8b)

rules/simulation/melee.js의 createMelee는 새 {cooldown:0,land:0}을 반환한다.
CombatSystem.melee가 단독 소유하며 전투 시스템과 수명이 같다. 초 단위이며 저장하지 않는다.
startMelee(state)는 cooldown > 0이면 변경 없이 false, 아니면 기존 cooldown 설정 후 true다.
scheduleMelee(state)는 swish → playAction → aim.twist 뒤에 호출한다.
stepMeleeCooldown(state,dt)는 사망 검사 전, stepMeleeLand(state,dt,active)는 뒤다.
active는 무인자 동기 질의다. land > 0이고 감소 후 <= 0일 때만 호출하여 기존 단락 평가를 유지한다.
무장 중에도 land는 감소하여 음수로 남으며 부동소수 잔여를 반올림하지 않는다.

selectMeleeTarget(position,yaw,enemies,blocked)는 미터/Y-up 위치와 라디안 yaw,
원래 순서의 적 목록을 읽는다. 입력을 변경·보관하지 않는다. 첫 {enemy,normal} 또는 null이다.
enemy는 원래 적 참조이고 normal은 호출자가 소유하는 새 일반 {x,y,z}다.
blocked(from,to)는 새 눈높이 좌표를 받는 동기 질의다. 제품 조립부는 기존
sight.trace(from,to,{vision:false})를 그대로 호출한다. refreshWeakTargets 1회 → 선택
→ pause 쓰기 → 약점 조회 → rawDamage(weakPoint) → DamagePipeline.deal 순서를 유지한다.
수치 모듈은 오디오·클립·헤드 갱신·pause 쓰기·피해 적용을 하지 않는다.

from은 player.root.position Vector3의 기존 참조다. deal은 원래 hit를 반환한다.
recordSourceHurt를 거친 SourceNotice.recordHurt는 적중 순간 source.root.position 및
normal을 검사 후 복사한다. 선택용 좌표 복사와 from 전달은 별개다.

FlatSpace에는 trace가 없으므로 실증 blocked는 !!space.traceProjectile(from,to)다.
이는 lineClear의 부정으로, 끝점을 포함하는 회전 벽/평면 지형 조회이며 ballisticPassThrough를 적용한다.
게임 trace의 끝점 허용오차·지형 표본·지붕·동적 문 검사와 같은 의미라고 주장하지 않는다.

## 적 근접 (E8g)

`rules/simulation/enemy-melee.js`는 import·Three·DOM·실행 환경 의존이 없는 순수
값·판정 모듈이다. 입력을 변경하거나 보관하지 않는다. 좌표는 월드 미터/Y-up,
windup·recovery는 초, 피해는 방어 전 체력 포인트다. 상태 원본은 기존
EnemyFire 레코드와 적 객체이며 새 상태·접근자·재수출 façade는 없다.

| 함수 | 입력 | 출력·평가 순서 |
|---|---|---|
| withinMeleeReach(from,to) | 숫자 x/y/z를 가진 두 액터 root 위치 | dx·dy·dz 계산 후 Math.hypot(dx,dz) <= groundReach, 참일 때만 Math.hypot(dx,dy,dz) < reach인 boolean |
| canMeleeAttack(enemyPos,playerPos,state,distance) | 두 root 위치, 기존 레코드, 조립부에서 이미 구한 수평 거리 | 기본 reach가 참이면 aimTime을 읽지 않고 true. 거짓일 때만 state.aimTime > 0 → distance <= commitReach → 높이 차이 < commitHeight를 단락 평가한 boolean |
| meleeWindup(profile) | named·special | !named && !special이면 windup, 아니면 namedWindup인 숫자 |
| meleeLine(enemyPos,playerPos) | 두 root 위치 | 새 {from,to}와 새 일반 {x,y,z} 두 개. 입력 참조는 보관하지 않음 |
| meleeDamage(profile) | meleeDamage | null/undefined일 때만 기본 damage. 0은 그대로 유지 |

ENEMY_MELEE_RULES는 동결된 규칙 표다:
windup=0.25, namedWindup=0.55, commitReach=1.75, commitHeight=1.2,
recovery=1.15, damage=17, lineHeight=1, groundReach=1.4, reach=1.8.
거리 비교 연산자와 Math.hypot 호출·피연산자 순서는 기존과 같다.
meleeLine은 각 x·z에 `+ 0`, y에 lineHeight를 더한다. 따라서 -0도
종전 Vector3.clone().add(Vector3(0,1,0))처럼 +0이 된다.

조립부는 state === combat → attackIntent → canSee → melee 분기를 유지한다.
거절 시 interrupt → meleeCueStarted=false → allyBlockedTime=0 →
aimTime=0 → burst=0이다. 허용 시 cooldown > 0이면 예비 동작 없이 끝난다.
나머지는 firingStance=true → meleeWinding=true → meleeCueStarted=true →
aimTime += dt → meleeWindup=Math.min(1,aimTime/windup) →
aimTime >= windup 비교 순서다. 이 모든 쓰기와 시계 누적·비교는
rules/combat/enemy-fire.js에 남으며 순수 모듈이 묶어서 처리하지 않는다.

적중 시 swing(enemy.root) 뒤에만 타격선을 만든다.
`ai.sight.clear(from,to)`는 옵션 없이 기본 vision 정책을 사용한다.
traceSolid나 원거리의 vision:false 정책으로 대체하지 않는다.
선이 열리면 deal({target,raw,source,sourceId,from})을 호출하며 from은
enemy.root.position의 기존 참조, source는 적, target은 플레이어다.
차단 여부와 관계없이 aimTime=0 → meleeCueStarted=false →
cooldown=recovery 순서다. 다음 update에서 meleeWinding만 false로 초기화하고
meleeWindup은 다음 예비 동작이 덮을 때까지 남는다. dt 정책·호출 순서는 그대로다.

## 적 판단 주기 (E8d)

`rules/simulation/decision-interval.js`의 `decisionInterval(enemy)`는
`enemy.decisionPolicy`, `enemy.state`, `enemy.threat.active`만 읽고 변경하지 않는다.
import나 환경 의존이 없는 순수 함수이며 반환값은 초 단위 숫자다.
아래 표를 위에서부터 평가하여 처음 맞는 값을 반환한다.

| 조건 | 반환값(초) |
|---|---|
| decisionPolicy가 scheduled가 아님 | 0.16 |
| state가 combat 또는 suspicious | 0.16 |
| state가 alert 또는 threat.active | 0.25 |
| state가 investigate | 0.24 |
| state가 search | 0.35 |
| 그 외 | 0.45 |

## 행렬 소유 (R3)

`compileStaticWorld`의 마지막 `finalizeStaticMatrices`는 먼저 기존대로
`root.updateWorldMatrix(true, true)`로 현재 local/world를 확정한다.
일반 Group/Mesh(정확한 프로토타입)의 local 자동 합성을 끄고, 보호 가지 밖은
world 자동 갱신도 끈다. 보호 루트에는 `userData.liveMatrix = true`를 붙이고
그 루트와 하위 일반 Group/Mesh의 world 자동 갱신은 유지한다. interactive와
기타 프로토타입은 하위 가지 전체를 그대로 둔다.

컴파일 뒤 동결된 맵 객체의 position/rotation/quaternion/scale 등 local 변환을
쓰는 소유자는 `updateMatrix()`를 직접 호출한다. 문은 기존
`updateWorldMatrix(true, true)` 직전에 합성하고, beacon/wheel은 회전 직후
합성하여 다음 렌더의 world 갱신으로 전파한다. 컴파일 뒤 새로 붙인 객체는
이번 동결 대상이 아니므로 기본 자동 갱신을 유지한다.

정적 배치와 그림자 캐시의 고정 판별은 맵 루트 전까지 조상을 순회하며
`p.matrixAutoUpdate || p.userData.liveMatrix || p.userData.hideable || !p.visible`이면 제외한다.
보호 가지의 local 자동 합성을 꺼도 정적 객체로 오인하지 않는다.
`userData.destructible` 소품(차량 제외)은 보호 가지가 아니라 `userData.hideable`이다.
움직이지 않고 쓰러질 때 숨기만 하므로 변환은 고정하되, 자기 메시를 남기고
그림자는 실시간으로 그린다. 그 평범한 메시는 `SpatialInstances`가 한 칸짜리
배치로 묶는다. 모델 슬롯 채움이 동결된 자리 아래로 늦게 오면 그 채움 그룹도
같이 동결한다(움직이는 모델 제외).
`attachOutlines`의 twin은 항등 local을 그대로 두고 local 자동 합성만 끈다.
world 자동 갱신은 유지하여 부모 이동·스키닝·인스턴싱을 따른다.
액터 루트·뼈·torso/head 판정 앵커는 이 동결 대상이 아니며 S1·E6b의
조회 시점·행렬 갱신 위치·호출 열을 변경하지 않는다.

메인 장면(`engine/core/renderer.js`의 Scene)은 local 자동 합성을 끈다. 자동 합성되는
Scene은 프레임마다 모든 노드의 world를 강제로 다시 곱하고, 그러면 위 동결이
효과를 내지 못한다. 그래서 world는 `matrixAutoUpdate` 노드(액터 등)와
`matrixWorldNeedsUpdate`가 켜진 노드의 하위에서만 다시 계산된다.
- `.matrix`를 직접 쓰는 코드는 `matrixWorldNeedsUpdate = true`를 켜거나
  `updateMatrix()`를 거쳐야 한다. 예전에는 Scene의 강제 갱신이 이 누락을 가렸다.
- local 자동 합성을 끈 채 새로 만든 노드도 첫 world를 위해 같은 표시가 필요하다.
  외곽선 twin은 `matrixWorldNeedsUpdate = true`로 붙는다.

## 투척물 (E8i)

`rules/simulation/grenade-rules.js`와 `content/simulation/burn.js`는 import·콜백 주입이 없다.
숫자 필드만 구조적으로 읽으며 Vector3 메서드·물리 핸들·액터를 조회하지 않는다.
위치는 월드 미터/Y-up, yaw는 라디안, 시간은 초다. 기존 부동소수 연산 순서,
Math.hypot·비교 연산자와 -0·NaN 처리를 그대로 유지한다.
GRENADE·BLAST_RINGS·GRAVITY·QUICK_THROW·BALL·ROLL_DISTANCE는 grenade-rules,
FIRE는 burn에만 정의·export한다. 기존 Object.freeze·값·키 순서도 유지한다.
combat 모듈의 재수출·새 façade는 없다.

| 함수 | 입력 | 출력·쓰기 |
|---|---|---|
| throwOrigin(p,yaw) | root 숫자 x/y/z, yaw | 새 일반 {x,y,z}; 전방 0.45, 높이 1.45 |
| throwReach(origin,aim,yaw,quick) | 원점·조준 숫자 x/z, yaw, quick | 새 {dx,dz,reach}; 거리 → 사거리 제한 → 정규화 또는 yaw 방향 |
| throwVelocity(origin,dx,dz,reach,floorY,quick) | 원점 y, 수평 변위·사거리, 조회한 바닥 y, quick | 새 {velocity:{x,y,z},time}; floorY+0.1 → time → velocity 순서 |
| blastDamage(distance) | 3D 거리 | 첫 distance <= share × radius 고리의 damage × 배율, 없으면 0; 바깥 거리도 직접 계산 가능 |
| aboveFloor(y,floorY) | 높이·바닥 높이 | y-floorY > BALL.radius+0.04; NaN이면 false |
| rollLanding(t,v) | 위치 x/z·속도 x/z | 새 {x,z,speed:Math.hypot(v.x,v.z)} |
| rollLeft(landed,t) | 착지점·현재점 x/z | Math.max(0,1-수평 이동 거리/ROLL_DISTANCE) |
| rollVelocity(landed,left,v) | 초기 speed·남은 비율·현재 속도 x/y/z | hypot 뒤 landed.speed를 읽고 cap 계산; speed > cap이면 새 {x,y,z}, 아니면 null; y 유지 |
| rollSpin(w,left) | 각속도 x/y/z·남은 비율 | 새 {x,y,z}, 각 성분에 left 곱 |
| firesCovering(position,fields,radius) | 숫자 위치·원래 순서의 지대 배열·반지름 | 높이 차 < 1.2 && 수평 거리 < radius인 지대 수; 겹침 합산 |
| shedBurn(burn) | 기존 일반 연소 레코드 | stacks=Math.max(0,stacks-FIRE.rollShed) 한 번 쓰기, 반환 undefined |
| burnStep(burn,fires,step) | 기존 {stacks,wait,ticks}, 겹침 수·step | 아래 순서로 변경하고 {raw,inFire} 또는 null |

plan은 p → yaw → throwOrigin → 새 Vector3 → sampleTarget(false) → throwReach →
world.floorAt(origin.x+dx,origin.z+dz) **1회** → throwVelocity →
{origin,velocity,time} 반환 순서다. origin은 기존처럼 새 Vector3이며 clone 소비자는 같다.
settle은 미착지일 때만 t.y → floorAt(t.x,t.z) → aboveFloor를 평가하고,
높으면 물리 호출 없이 반환한다. 착지하면 velocity 1회 → landed 쓰기 → rollLeft →
velocity → angularVelocity → rollVelocity → 필요할 때 setVelocity → rollSpin →
setAngularVelocity다. 첫 착지는 velocity 2회, 이후 1회이며 각속도 조회는 1회다.
모든 물리·바닥 호출과 landed 쓰기는 조립부에 남긴다.
explode는 살아 있는 적의 chest·거리 → radius 이상 제외 → traceSolid → deal을
배열 순서대로 수행한 뒤 플레이어를 처리한다. 고리 계산만 blastDamage로 옮긴다.
오디오 → shake → 바닥 조회·폭발 연출의 기존 순서도 유지한다.

burnStep은 wait -= step → wait > 0이면 null 반환 → wait += FIRE.tick 순서다.
fires가 있으면 ++ticks → stackFrom 도달 시 stacks=Math.min(maxStacks,stacks+fires)
→ {raw:FIRE.damage*fires,inFire:true}다. 없으면 ticks=0 → stacks-- →
{raw:FIRE.afterDamage,inFire:false}다. step 크기와 관계없이 한 호출에 최대 한 틱이다.
생성·삭제와 피해 적용은 하지 않는다. burn Map의 소유자는 FireFields이며,
지대 수명·만료 제거 → player와 생존 적 목록 → 지대 수 조회 → burn 생성 →
잔불 없는 레코드 삭제 → burnStep → hit가 있으면 tick → 죽은 적 burn 정리를 유지한다.
shed는 기존 레코드가 있을 때만 shedBurn을 호출한다. inside는 내부 호출 메서드로 유지하며
외부 소비자는 검색 결과 없다. Grenades.fixedUpdate는 fire.fixedUpdate를 먼저 실행한 뒤
기존 물리·fuse·폭발/점화를 진행한다. 미리보기·연출·입력·소비·소리 경로는 그대로다.

## 인벤토리 조작 의도 (E8j)

`rules/inventory/inventory-intents.js`는 weapon-mods·ammunition·items만 import한다.
DOM·window·document·performance에 의존하지 않고 세션을 변경하지 않는다.
세션과 격자 조회는 원래 순서·횟수를 보존한다. 반환값은 새 일반 객체 또는
기존 대상 이름·메뉴 항목 배열이며 UI가 세션 변경과 화면 효과를 실행한다.

| 함수 | 입력 | 반환·조회 순서 |
|---|---|---|
| ammoDropHint | s, selected, targetId | locate(selected) → locate(targetId), 탄→총이면 {valid}, 아니면 null; dragging 검사는 UI가 호출 뒤 수행 |
| itemDropIntent | s, selected, targetId, slot(null 또는 DOM slot 문자열) | locate 2회 → attach {part,gun} → load {ammo,gun} → slot 있으면 locate 1회 뒤 equip {id,slot}/refuse {message} → 아니면 locate 2회 뒤 merge {from,to}/grid; 객체에 kind 포함 |
| slotDropIntent | s, selected, slot | locate → equipment[slot] → load {ammo,gun} → attach {part,gun} → equip {id,slot}/refuse {message}; 객체에 kind 포함 |
| placementChoice | grid, item, ignoreId, cx, cy, cols, rows, start | 범위·페이지 용량 검사 → dy·dx 순서의 3×3 canPlace(item,x,y,false,ignoreId) → Math.hypot 거리 안정 정렬; null 또는 {x,y,visualX,visualY,rotated:false,w:1,h:1,valid} |
| otherSide | {raid,external,tab,station} | raid이면 external 또는 null; 기지 storage 탭이며 station이 bag/deploy가 아니면 stash, 나머지 null |
| emptySlotFor | equipment, value | 무기는 빈 primary → sidearm → null, 그 외 정의의 빈 slot 또는 null |
| rightClickIntent | from, id, other, slot | 세션 조회 없음; unequip {slot,to} → equip {id,slot} → transfer {id,to} → none; 객체에 kind 포함 |
| quickTarget | s, from, external | raid 1회 읽기; raid bag→external/그 외→bag, 기지 stash→bag/그 외→stash; external의 undefined 보존 |
| itemMenuEntries | s, from | use → equip → unload → split → pin → secure → repair → salvage → discard/sell 순서의 [action,label] 배열, filter(Boolean); 기존 조건·문구·repairQuote 2회 조회 유지 |

refuse 문구는 `장착할 수 없는 자리`다. placementChoice의 좌표는 격자 칸이며,
ignoreId는 UI가 from.grid === grid일 때만 selected를 넘긴다. UI의 placementAt은
locate → grid 조회 → 없으면 null → DOM 측정 순서를 그대로 담당한다.
rightClick은 locate(id) → otherSide()를 각각 한 번 호출하고 from이 없으면 반환한다.
장착 중이면 emptySlotFor를 부르지 않고, 그 외에만 한 번 호출하여 의도에 넘긴다.

아래 표에서 clear는 실제 clearPlacementPreview, action은 콜백 실행 뒤 notify다.
새 UI는 의도 판정만 위 함수에 위임하며 아래 옛 순서를 그대로 유지한다.

| 경로 | 옛 호출·쓰기 순서 | 새 호출·쓰기 순서 |
|---|---|---|
| 아이템 탄약 힌트 | preventDefault → locate 2회 → dragging 검사 → stopPropagation → clear → valid/invalid 토글 | ammoDropHint 안 locate 2회 후 동일 |
| 아이템 attach | locate 2회 → dragging=false → clear → action(attachPart); dragOffset 유지 | itemDropIntent 안 locate 2회 후 동일 |
| 아이템 load | locate 2회 → dragging=false → dragOffset=null → clear → action(loadAmmo) | itemDropIntent 안 locate 2회 후 동일 |
| 아이템 equip/refuse | locate 2회 → slot 확인 → locate 1회 → dragging=false → clear → action(equip)/notify | itemDropIntent 안 locate 3회 후 같은 쓰기·호출 |
| 아이템 merge | locate 2회 → locate 2회 → dragging=false → action(merge), clear 없음 | itemDropIntent 안 locate 4회 후 동일 |
| 아이템 grid | locate 4회 → closest(data-grid) → dropAt | itemDropIntent의 grid 후 동일 |
| 장비 칸 | preventDefault → dragging 검사 → dragging=false → dragOffset=null → clear → locate → equipment 읽기 → action(loadAmmo/attachPart/equip) 또는 notify | 정리 후 slotDropIntent 안 같은 조회, 이후 같은 action/notify |
| 격자 dropAt | placementAt → dragging=false → dragOffset=null → clear → 유효하면 action(transfer), 아니면 notify(빈 칸 부족) | placementAt 안 placementChoice 호출 외 동일 |
| 우클릭 | locate → otherSide → 조건부 emptySlotFor → action(unequip/equip/transfer), 해당 없으면 render | rightClickIntent에 조회 결과를 넘긴 뒤 같은 action/render |
| quick | locate → 없으면 반환 → raid 읽기 → 대상 없으면 notify(보관함을 먼저 열기), 있으면 action(transfer) | 대상 계산만 quickTarget, 동일 |
| 메뉴 | closeItemMenu → locate → 메뉴 규칙 조회 → DOM 생성·배치 → 메뉴 필드 쓰기 → window 구독 | 메뉴 규칙 조회만 itemMenuEntries, 동일 |

허용되는 순서 차이는 아이템 ondrop의 closest(data-slot)가 attach/load 분기보다
앞으로 이동하는 DOM 조회 한 가지다. 부수 효과 없는 순수 아이템 규칙 조회
(MOD_RULES·AMMO_RULES·ITEMS·compatibleAmmo·fitsEquipmentSlot)의 평가 시점·횟수는
계약상 관찰 대상에서 제외한다. 세션 메서드·필드 읽기와 UI 쓰기·메서드 호출은
제외하지 않는다. 퀵슬롯·HTML·pointer-drag·세션 동작은 변경하지 않는다.

## 미션·귀환 규칙 (E8k)

`rules/campaign/mission-rules.js`는 `content/inventory/items.js`의 ITEMS만 import한다.
DOM·Three·환경 API·세션 쓰기 없이 값과 순수 함수를 제공한다. 입력 객체의
필드는 접근자 없는 data 속성이다. 읽기 콜백은 `count(kind)` 하나뿐이다.
런타임의 기존 메서드 이름과 exits·channel 필드, 외부 소비자는 유지한다.

| 함수 | 입력 | 출력 |
|---|---|---|
| withinRadius | point, p, radius (월드 미터) | Math.hypot(point.x-p.x, point.z-p.z) < radius |
| floorClose | floorY, p | Math.abs(floorY-p.y) < FLOOR_GAP(2) |
| exitReady | exit, upgrades, raid | free 또는 repair의 bridge 값 또는 !!raid?.exitStates[exit.id]; raid가 있고 exitStates가 없으면 기존처럼 예외 |
| exitRequirement | exit, upgrades, count | radio는 medicalRadio/radio에 따라 빈 문자열 또는 거점 무전 복구 필요; 그 외 부족 물품 이름·현재/필요 수량을 · 로 연결 |
| extractSeconds | type | EXTRACT_SECONDS[type] 또는 기본 4초; free/repair 4, powered/fuel 6, radio 10 |
| extractTitle | exit | 이름이 귀환으로 끝나면 그대로, 아니면 귀환 접미사 |
| extractSound | type | radio 65, powered/fuel 40, 나머지 0 |
| prepSeconds | type | repair 4, 나머지 3초 |
| prepSound | type | repair 25, radio 55, 나머지 18 |
| exitPrompt | keyLabel, name, need | 키 · 이름 / 필요 물품, need가 없으면 / 준비하기 |

상수는 EXIT_ZONE=1.14(고리 바깥 반지름), PROMPT_RADIUS=3.8,
NEAR_RADIUS=3.5, TRANSMIT_RADIUS=3, FLOOR_GAP=2, CHANNEL_DRIFT=0.65,
CHANNEL_SOUND_GAP=1, RADIO_ALARM=65다. 시간표 EXTRACT_SECONDS와 PREP_VERBS,
TRANSMIT(구조 좌표 송신, 8초, 소리 65), MISSION_TEXT는 Object.freeze한 값이다.
등록되지 않은 type도 귀환 시간은 4초, 준비 제목은 undefined인 기존 동작을 유지한다.

| 경로 | 옛 읽기·호출·쓰기 순서 | 새 읽기·호출·쓰기 순서 |
|---|---|---|
| near | p의 x/z → 수평 거리 참일 때만 floorAt → p.y | withinRadius 안 x/z → 참일 때만 런타임 floorAt → floorClose 안 p.y |
| 필요 물품 | filter에서 모든 항목 count 1회씩 → map에서 부족 항목만 count 1회씩 | exitRequirement 안 같은 순서·횟수; radio는 count 없음 |
| 준비 시작 | exitReady → requirement → 부족하면 toast, 아니면 begin → cancelPath → cancelReload → p.clone → channel 쓰기 | 순수 값 계산만 위임, 같은 메서드 호출·쓰기 순서 |
| 준비 완료 | requirement → radio 외 consume → repair면 bridge 쓰기·applyBridge → exitStates 쓰기 → changed → toast → radio 경보 | 동일 |
| 귀환 완료 | channel=null → inventory.save → extract → queueMicrotask → onExit | 동일 |
| 채널 갱신 | moving·firing 선계산 → exit이면 near, 아니면 distanceTo·피해·입력 → 중단 또는 nextSound 쓰기·emit → remaining 쓰기 → 완료 | 동일; > CHANNEL_DRIFT와 clock + CHANNEL_SOUND_GAP은 런타임 |
| 자동 귀환 | near(3.8) → exitReady → near(1.14) → inside와 leftRing이면 interactExit, 밖이면 leftRing=true | 동일 |
| 송신 완료 | 격자·data 생성 → floorAt → containers 쓰기 → transmitted=true → changed → toast | 동일 |
| HUD·지도 | count → 기존 삼항의 선택 분기만 ITEMS 이름 조회 → 거리 반올림; paintMap은 지점마다 exitReady → 거짓일 때 requirement | 문구 상수만 위임, 같은 순서 |

exit·mission·ITEMS·session.upgrades/raid와 하위 객체의 평범한 데이터 읽기는
시점·횟수가 바뀔 수 있다. 테스트에서 own descriptor의 value를 단언한다.
세션 메서드와 위치 숫자 읽기, 런타임 자기 호출·쓰기·예외는 비교에서 제외하지 않는다.
floorAt의 지연 평가와 count 호출 횟수는 계약이다. HUD의 ITEMS[m.item].name은
마지막 분기에서만 조회하며, 거리 Math.hypot(...).toFixed(0)은 런타임에 남는다.
입력·toast·sounds.emit·세션 변경·begin·onExit·자동 귀환 고리·지도·연출도 런타임 소유다.

고정 d2f14d6 참조와 실제 GameSession을 사용한 144사례의 단일 시간순 로그를
JSON 문자열로 비교한다. 호출 인자·쓰기·반환·HUD·지도 문구·예외를 포함하며,
-0·NaN·undefined와 함수를 명시적으로 인코딩한다. 새 규칙만 메모리에서 변형하여
실제 런타임에 연결한다. 문법·import 실패는 검출로 세지 않는다. 결과는 상태 §40 참조.

## prefab 배치 레코드 (E8l)

`content/world/prefab-layouts.js`는 ITEMS 이름만 import한다. 네 Layout 함수의 인자·기본값은
기존 prefab과 같다. 반환 키 순서는 `{ name, x, z, parts, colliders, stations }`다.
name은 루트 이름, x/z는 월드 배치 좌표, parts는 로컬 좌표의 순서 있는 부품 목록이다.
colliders/stations는 월드 좌표이며 객체 키 순서·숫자(-0 포함)·문구를 보존한다.
충돌 키는 `{ x, z, w, d, height, minY: floor, kind: "furniture" }`다.
레코드와 배열은 얼리지 않는다.

| 부품 | 의미·Three 빌더 대응 |
|---|---|
| box: args | x,y,z,w,h,d,color 및 나머지 인자를 `box(root,...args)`로 전달. gunBox 둘째만 8개(끝 0), 나머지는 7개 |
| cylinder: args | `cylinder(root,...args)`의 root 제외 인자 7개 그대로 |
| weapon: kind,mods,position,rotation | `createWeaponModel(kind,mods)` → position.set → rotation.set → root.add; 회전은 라디안 |
| label: text,x,z,height | `createNameLabel(text,{height})` → position.x → position.z → root.add |
| cardboardBox: y | `createCardboardBoxModel()` → position.y → root.add |

`buildPrefab(layout)`은 Group 생성 → name 쓰기 → position.set(x,0,z) → parts 순회다.
반환은 `{ root, colliders, stations }`이며 두 배열은 레코드 배열과 동일 참조다.
네 기존 공개 함수는 options 객체를 그대로 Layout 함수에 전달한다. 기본값은 Layout에만 있다.

| prefab/경로 | 옛 호출·쓰기 순서 | 새 순서 |
|---|---|---|
| weaponRack | 벤치 box → 종류별 무기(position→rotation→add) → label | box → 종류별 weapon → label |
| throwTable | 탁자 box → 종류별 cylinder → 뚜껑 box → label | box → 종류별 cylinder → box → label |
| trialItem | 상자(y→add) → label | cardboardBox → label |
| gunBox | 바깥 box → 안쪽 box(끝 인자 0) → label | box → box(8개 인자) → label |
| addPrefab | root.add → colliders.push → stations.push → prefab 반환 | 동일 |

배치 레코드 계산이 장면 생성보다 먼저 끝난다. 평범한 입력 데이터 읽기와 레코드 생성 시점은
옮겨지지만 최종 자식 순서·변환·geometry 버퍼·material·이름표 그리기·충돌·지점은 같다.
입력은 기존 맵의 평범한 데이터 객체다. geometry/material 캐시는 기존 구현 소유이며 변경하지 않는다.
다른 엔진은 레코드를 받아 name/x/z로 루트를 배치하고 다섯 부품을 순서대로 자체 모델·
프리미티브·이름표로 만든다. colliders와 stations의 trial/throwTrial/itemTrial/boxX/boxY는
게임의 충돌·상호작용 데이터로 연결한다. Three 객체를 레코드에 넣거나 재수출하지 않는다.

다른 맵의 직접 메시·충돌 작성, geometry 원시 함수, 무기·이름표·상자 모델 구현,
compileStaticWorld 및 셰이더·배칭·가림 표현은 범위 밖이다. 맵별 귀환 지점 덮어쓰기도
콘텐츠 변경이므로 이식 자료 카드의 데이터 표로 다룬다.
고정 babab92 참조와 독립 기대 레코드로 비교하며 세부 검증 결과는 상태 §41 참조.


## 규칙 → 화면 사건 (W4b-3a)

`TraversalMode.events`는 `rules/simulation/view-events.js`의 `ViewEvents` 한 개다.
플레이어·적·AI·미션·인벤토리가 같은 목록에 `emitView(owner, type, values)`로
기록한다. `{type, actor, values}`의 actor는 `player`, 적 route id, `ai`,
`mission`, `inventory`다. values는 숫자·문자열·boolean·null·undefined 및
이 값의 작은 일반 객체·배열이다. 위치는 월드 미터/Y-up, yaw·roll은 라디안,
시간은 초다. 중첩 값은 그대로 복사하며 -0·NaN·Infinity도 보존한다.
Three·DOM·행위자·콜백 참조는 목록에 넣지 않는다. 타입별 기록과 중첩 객체를
재사용하므로 소비자는 프레임 이후 보관하려면 먼저 복사해야 한다.
위치·yaw·자세·DPS는 임시 객체 없이 풀에 기록한다. 자세 입력은 drain 전
재변경될 수 있으므로 풀에 복사한다. 배우 조회는 생성 때 등록하고 dispose
사건 소비 뒤 삭제하는 `AISystem.actorsById`를 사용한다.

| 사건 | 호출 시점에 복사하는 값 |
|---|---|
| actor.position / yaw | x,y,z / yaw |
| actor.pose | name, phase, motion의 모든 숫자·문자열 입력 |
| actor.roll / rollCancel | elapsed, 방향 dx,dz, toss 숫자 / 없음 |
| actor.lie / dps | roll,y / peak,total |
| actor.register / dispose / activate / visible | 없음 / 없음 / 없음 / visible |
| ai.add / grave | enemy id / enemy id, x,y,z, primed |
| ai.gravesUpdate / pulses / whistle / cues | dt / dt / x,y,z / 없음 |
| mission.repairBridge / update / photo / map | 없음 / clock,mapOpen,x,y,z / 없음 / open |
| inventory.visuals / drops / radioHidden / radioText | 없음 / 없음 / hidden / name,dx,dz |

`view/game/view-events.js`의 `drainViewFrame`이 라이브 프레임마다 한 번 호출된다.
`TraversalRuntime.update`의 단계 iterator를 진행하며 미션·인벤토리 뒤,
이동 뒤, AI의 무덤·개별 행위자 갱신 뒤, 전투의 posePlayer 직후 및 종료 뒤,
lifecycle 뒤, 전리품 표시와 cue 뒤의 기존 화면
경계에서 같은 목록의 다음 기록을 순서대로 처리한다. 프레임이 끝나야 목록을
비우므로 한 사건을 두 번 적용하지 않는다. 준비 화면·출격 조립 때는 같은
소비자를 명시적으로 실행하며 시뮬레이션 dt=0을 호출하지 않는다.
이 절은 W4b-3a 시점의 계약이다(combat 전환은 아래 W4b-3 참조). CombatSystem.update에는
combat의 미전환 화면 호출은 다음 카드 범위다. game은 아래 W4b-3 계약을 따른다. CombatSystem.update에는
사격 손동작보다 posePlayer 사건을 먼저 적용하는 yield 한 곳만 추가했다. 단계 경계가 그 호출에
앞선 위치·자세 적용을 보존한다. 다음 카드는 같은 목록·소비자를 확장한다.

실행 중 반환값 조회는 PlayerView.aim 하나였다. 메인이 ADS 카메라 준비 뒤
`aimRay`로 원점·방향 여섯 숫자를 공급한다. 규칙 `aimFromRay`가 이동 **후**
발 높이 + SHOT_HEIGHT 평면과 교차시킨다. 이동 전 조준점을 고정하면 계단에서
달라지므로 광선 입력을 쓴다. 평행·뒤쪽 교차는 이전 aimTarget을 유지한다.
Three.Ray.intersectPlane과 동일 연산 순서다. appearance(headAnchor), poseLead,
create의 측정값은 시작 시 조립 입력으로 옮겼다. roll의 반환은 시작 시
DodgeRollView 할당이며 조회 이벤트로 만들지 않았다. 이 네 폴더에 view.now,
카메라 방향을 돌려주는 다른 실행 중 호출은 없었다.

직접 호출 예외(경계 검사의 파일·메서드별 한정 목록): PlayerController 생성자의
bind/roll과 dispose, AISystem 생성자의 initialize/audio/register/createCues와
dispose, MissionRuntime 생성자의 initialize와 dispose, RaidInventory.dispose.
RaidInventory의 createView는 출격 시 UI 조립 팩토리다. 적의 모델 생성·장비·이름표
조립은 AISystemView.initialize가 설치하는 assembleEnemy 팩토리로 이동했다. 초기 적과 증원 모두 같은 조립을
한 번 거치며 장면 등록·추가·위치·자세는 사건이다. Enemy는 화면 팩토리를
보관하지 않고 숫자 생성 입력과 initializeEquipment/initialize만 제공한다.
`architecture-boundaries-view-events.test.mjs`가 네 폴더의 직접/optional/computed
view 호출을 검사하고 위 예외를 실행 중 메서드로 옮긴 변형도 거부한다.

## 전투 화면 사건 (W4b-3)

combat도 같은 목록의 `actor: "combat"` 기록을 쓴다. 소비자는
`view/combat/view-events.js`·`weapon-events.js`이며, 기존 drain에서 순서대로
호출한다. 위치·각도·시각 단위와 중첩 값 복사/풀 수명은 위 계약과 같다.
`combatEvent`의 a/b/c/d는 타입별 위치 인자이며 함수·모델·행위자를 담지 않는다.
리소스는 숫자 ID, 적은 기존 route ID로 찾는다. 패턴의 key는 약한 ID이며
차단 물체는 화면용 boolean으로 복사한다. 지원 호출의 순환 참조·목표 행위자는
내보내지 않으며 화면이 보관하는 함대·탄착점은 별도 복사본이다.

| 사건 계열 | 값 |
|---|---|
| weapon.create/set/offhand/home/stowed/equipment/release/bindRuntime | 리소스 ID, 아이템 값, 장착 시간·선택 ID·장비 값 |
| weapon.update/fire/cancelReload/flash | 런타임 ID, 포즈 배열·재장전 위상·탄 시각 / 발사 포즈 / ID / 섬광 시각 |
| enemy.weaponCreate/bindRuntime/warningHide/warningShow/flash/melee/cue/hideName/death | 적 ID, 무기 종류·근접 여부, 경고 진행·목표 좌표, 섬광 시각, 쓰러짐 포즈 |
| cover.weak/show/mark/hide | 물체 ID와 표시 여부. 3인칭에서는 mark 생략. 다른 시점에서 mark는 해당 플레이어의 거리 판정이 바뀔 때, weak는 약점 노출이 바뀔 때만 전달 |
| box.wear/remove/update, shield.collapse/flash/draw | 들어올림·착용 여부·dt, 피격 좌표·출발 좌표·충전량·복구 시각 |
| patterns.update | 예고·위험 물체·배경 보스·폭발의 일반 값 프레임, dt |
| grenade.previewVisible/preview/create/capture/burn/remove/effects/draw/explode | ID, 종류, 투척 계획, 물리 위치·회전, fuse·보간 alpha·fixedStep, 폭발 값 |
| fire.ignite/sound/update/remove | ID, 바닥 좌표, 필드 나이, dt |
| support.beam/update | 비컨 ID·호출 종류, 메뉴·시전·함대·재사용 대기·살아 있는 비컨 ID |
| damage.player/enemy/confirm/cover/friendly/dissolve | 기존 피격 값 복사, 적/엄폐물 ID, 확인 여부·디졸브 값 |
| tracer.begin/move/end/effect/pop/update | 풀 슬롯 ID, 위치·방향·거리·탄종·피격 값 / 끝점 / 바닥 / dt |
| feedback.update, melee.update/strike, dodge.update | dt, 타격 cue·적 ID |
| combat.cameraKick, player.sync, death.update/clear/effects | 반동·피해 방향·시각, 숫자 transform, dt·iris 닫기 여부 |

광선·화면 밖·반동·산탄 계산은 `combat-math.js`의 순수 수학이다. 카메라
행렬·화면 크기·zoom·클립 길이·벽시각은 프레임 입력이다. 지원 호출은 이전
그리기의 비컨 x/z를 규칙의 물리 보간으로 재현한다. 쓰러짐 iris 완료는 동일한
닫기 시점과 0.45초 타이머로 판정한다. 피격 방향·flinch·hitTime 변경은
화면 어댑터에서 기존 DamagePipeline 호출 위치로 옮겼다.

추가 drain 경계: CombatSystem의 장비 선택 뒤(`combat-input`), 카메라 반동 뒤.
초기 장비 사건은 생성자의 initializeWeapons에서 같은 drain으로 소비해 HUD와
피드백 생성 전에 모델을 준비한다. 무기 런타임은 규칙의 HeldWeapon이며
화면은 cycle을 진행하거나 발사 판정을 하지 않는다.

직접 호출 예외: CombatSystem 생성자의 bind/createHud/initializeWeapons 및
dispose, AimRig 생성자의 bind 및 dispose, CoverSystem 생성자의 bind,
Grenades 생성자의 fire와 onDestroy.dispose, EnemyFire.disposeWarning,
EnemyPatterns/CardboardBox/HoltzmanShield/FireFields의 dispose. 모두 출격 조립·
종료에만 쓰며 경계 검사는 combat을 포함한 다섯 폴더를 검사한다.

CombatSystem 생성자의 tracers.createTracerPool과 종료의 feedback/meleeCues/justDodge.dispose도 시작·종료 전용 예외다. combat의 model.cue와 presentation/tracers/feedback 직접 실행 중 호출도 경계 검사로 금지한다.

## game 규칙 → 화면 사건 (W4b-3)

`rules/game`도 같은 목록과 drain을 쓴다. `gameView(owner,type,a,b,c)`는
고정 인자의 일반 값을 기존 타입별 풀에 복사한다(임시 객체·인자 배열 없음).
actor 키는 `game`이며 화면 소비자가 `mode.runtimeView` 또는 거점 화면으로 연결한다.

| 사건 | 값 (위치 m, 각도 rad, dt 초) |
|---|---|
| game.track / rotate / easeZoom / zoom | dt,paused,mapOpen / dt / dt,framing / wheel delta |
| game.updateRooms / updateCamera / toggleFlashlight / toggleHelp / updateButtons | 없음 |
| game.aim / destination | dt / goal{x,y,z} 또는 null,elapsed |
| game.interactions | marks[{id,label,x,y,z}],pick,missionPrompt,inventoryPrompt,anchored,x,y,z |
| game.setCursor / vision / lights | point 또는 null,radius / dt / dt,target |
| game.vehicles / followSun / visibility / reveal | dt / 없음 / target 또는 null / 없음 |
| game.status / prompt / message | stamina,rolling,crouched,sprinting / text / text |
| game.jump / passage / hide | dx,dy,dz / 닫힘 비율 0..1 / hidden |
| shelter.showBoxGuns / updateFlight / refreshRest / openMedical / closeDialog | 없음 |
| shelter.tossToBox | item의 일반 데이터,from{x,y,z} 또는 undefined |

상호작용 표시 값은 문/차량/전리품 참조 없이 원래 표시 시점에서 계산한다.
`marks`의 좌표는 화면에 표시할 월드 지점이다. 차량은 선택한 좌석의 `entry`를 차체 자세로 변환하고,
탑승자의 `inventoryPrompt`에 든 `{interact}`는 각 클라이언트가 자기 하차 키로 바꾼다.
문 상태가 바뀌기 전의 문구를 유지한다. 피드백이 보관하는 marks와 카메라가
보관하는 framing은 소비자 소유 재사용 객체에 복사한다. status는 액터가 아닌
네 표시 값만 받는다. 위치 미러·탑승 숨김·문 통과는 같은 목록에 순서대로 기록한다.

방 갱신은 미션 앞, 회전/확대/추적은 조준 앞, 시야/조명은 AI 앞,
차량 외형은 lifecycle 앞, 카메라/가시성은 전리품 표시 앞에서 drain한다.
HUD의 마지막 message까지 소비한 뒤 input.endFrame을 실행한다.
일시정지/정산 프레임도 같은 소비자를 사용한다.

반환값: aim-input 경계에서 `runtime.frameInput.movement.yaw`와 `near`를
공급한다. yaw는 ADS 조준 갱신 뒤, near는 그 프레임 시야 갱신 전 값이다.
거점 F 상호작용 직전 shelter-input 경계에서 손 위치를 `inventory.heldPosition`에
일반 좌표로 공급한다(장비 교체 전). 진료창 열림은 `ShelterStations.dialogOpen`이
소유하며 화면 닫기 버튼/ESC는 규칙 명령을 호출한다. `now()` 조회는 규칙에서
없앴으며 profile-start/vision/ai/combat 경계의 소비자가 기존 측정 구간을 기록한다.
확대의 size/frame 조회와 카메라 보간 상태는 화면 어댑터 내부에만 남는다.

추가 직접 호출 예외는 `game/shelter-zone.js` 생성자 initialize와 dispose의
 disposeGuns/dispose뿐이다. 세 호출은 거점 시작·종료에 한 번 실행된다.
경계 검사는 이제 ai/actors/campaign/inventory/game 다섯 폴더를 검사한다.

## W4c: 프레임 스냅샷과 플레이어 입력

`rules/simulation/actor-snapshot.js`의 `ActorSnapshot`이 수치 원본을 읽어
`Float64Array`를 채운다. 행은 24개 숫자(192 bytes)다. 플레이어 행 다음 적 행을
각 그룹의 id 순서로 둔다. `header`의 ids/names와 pose/state 이름표는 생성·추가·제거 때만
교체한다. `fill()`은 배열·객체를 만들지 않으며 같은 버퍼를 쓴다.

| offset | 값 |
|---|---|
| 0–2 | 발 위치 x/y/z (m) |
| 3–5 | 몸 yaw (rad), 쓰러짐 roll (rad), 바닥 y 보정 (m) |
| 6–10 | 포즈 이름 번호, 포즈 phase, duck, flinch, stride |
| 11–14 | 걷기 방향 x/z, locomotionWeight, 구르기 lift (m) |
| 15–18 | 상태 번호, 체력, alive 0/1, visible 0/1 |
| 19–21 | 시야 yaw, 탑승 좌석 x/z 보정 (m) |
| 22–23 | 현재 보행 phase, 표시 플래그(crouched=1, moving=2, sprinting=4) |

구르기 중 포즈 phase는 정규화한 구르기 시각(0..1), 방향은 월드 방향이다.
보행 phase는 마지막 포즈 phase와 별도다. 기존 상자 걸음 흔들림은 몸 포즈보다 먼저
현재 보행 phase를 읽는다. 좌석 보정과 시야 yaw도 몸 yaw/발 위치와 같지 않을 수 있다.
기존 중간 yield 경계는 유지한다. 위치·yaw·포즈·쓰러짐 사건의 생산 시 해당 행을 갱신하고,
프레임 종료에 전체 행을 채운다. 화면은 `view/game/actor-snapshot.js`의 재사용 `actorFrame`
레코드로 수치 변환과 포즈 입력을 읽는다. 기존 사건의 순서와 payload는 유지한다.
clip·toss·무기·효과는 기존 사건 입력을 유지하며 숫자 몸 포즈는 스냅샷에서 읽는다.
판정용 `model.transform`/`rig.pose` 연결은 생성 때의 계약이며 화면 포즈 원본이 아니다.

`TraversalRuntime.players`와 `AISystem.players`가 플레이어 목록이다. 각 `PlayerController`는
playerIndex와 고유 eventActor를 갖고, `CombatSystem`은 여전히 개별 플레이어 소유 시스템이다.
런타임의 playerIndex는 해당 입력/미션의 행위자이고, 화면의 localPlayerIndex는 카메라·HUD·
브라우저 입력 선택용이다. AI 소리·몸 간격·원거리 판단은 전체 목록을 본다. 대상 선택은
`AISystem.targetPlayer(enemy)`/selectPlayer 정책 지점이다. 미지정 시 기존 첫 플레이어를
유지하며 다인 전투 우선순위를 새로 만들지 않는다.

`PlayerInput(playerIndex)`는 browser 객체를 참조하지 않는 명령 레코드다. keys/pressed,
buttons/clicks(button만), active, singleFire, interact, 순서 있는 wheel, 지원 호출 키,
world aim과 pointer.inside를 보관한다. consume/isDown은 이 레코드만 읽는다.
메인은 `capturePlayerInput`으로 로컬 레코드를 만들고, 이동 전후 aim-input 경계에서
화면→월드 조준점을 계산한다. 산탄과 조준점 가장자리 표본은 메인이 만든 월드 beam과
두 월드 축을 사용한다. 화면 좌표·카메라 역투영은 규칙 사격 경로에서 하지 않는다.
입력 소비 결과와 active/blur/endFrame은 메인 어댑터가 브라우저 입력에 반영한다.

`tools/tests/snapshot-boundaries.test.mjs`는 rules 전체의 DOM/browser global 및
GameInput import를 거부한다. view의 액터 위치/포즈 직접 읽기도 검사하며, 생성 시 판정 연결,
조립부의 규칙 조회 콜백, 값 레코드를 받는 순수 카메라 정책만 명시한 목록으로 허용한다.
표시용 root/리그는 스냅샷을 적용한 화면 객체이며 스킨 정점·부착물 계산은 기존대로 남는다.

## W6a — view-free setup

공용 조립·몸/총구 콘텐츠·입력·결정적 시계·출력 소유권은
[simulation-assembly.md](simulation-assembly.md)를 따른다. `createSimulation`을
architecture-boundaries 루트로 검사한다. 화면 포즈와 규칙 hitPose는 별도 소유다.

### W6b transferable ownership

Worker mode uses the W4 input/snapshot/event contracts and W5 world arrays. The main
thread owns the displayed snapshot until it returns that buffer in the next step; the
Worker never writes a main-owned buffer. Two transport buffers alternate, separate
from the persistent rule snapshot. A membership change is the only transport resize.
Each frame ID pairs snapshot and ordered events. There is at most one in-flight step;
render N draws N-1, waiting asynchronously when necessary. No intermediate event is
dropped or reordered. One display dt runs one traversal, matching the main path.
Ordered events and HUD/equipment/mission values use pooled numeric delta transport;
the main-thread event form remains plain objects. These values are
presentation projections, not shared rule objects. See [assembly](simulation-assembly.md#w6b-worker-transport).
