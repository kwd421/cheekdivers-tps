# REEDLINE 엔진 이식 진행 기록

- 작성일: 2026-10-30
- 카드: P00 — 기준선과 호출 관계 기록 (`docs/engine-execution-plan.md` §5-P00)
- 작업 규칙: 런타임·소스 수정 없음. 이 문서만 새로 만들었다.
- 인용 형식: `path:line`. 경로는 저장소 루트 기준이고 소스는 `dist/js/` 아래에 있다.

## 1. 기준선

| 항목 | 값 |
|---|---|
| HEAD | `9c44247e040a23b8a9530eebe4cb41b72a8cdc91` (짧게 `9c44247`) |
| 브랜치 | `engine/p00` |
| 빌드 산출물 번들 쿼리 | `dist/index.html`의 `game.js?v=8d6e99f72276aca6` |
| 작업 시작 시 `git status --short` | `?? docs/engine-execution-plan.md` 1건 (추적되지 않은 계획 문서). 추적 중인 파일의 수정은 없었다. |
| 확인 날짜 | 2026-10-30 |

검증을 위해 `node tools/check.mjs`가 `dist/`를 다시 빌드했다. 그 결과와 산출물 변화는 §5에 적었다.

계획 §9의 기준선(`9c44247`)과 실제 HEAD가 일치한다. 계획 §2는 "기존 테스트는 10개 파일"이라고 적었으나 현재
`tools/tests/*.test.mjs`는 13개다(§5). 이번 카드는 런타임을 바꾸지 않으므로 그 차이는 카드 P00의 판단에 영향을 주지 않는다.

## 2. 네 경로의 호출 관계

각 표의 `상태 원본`은 "그 값을 실제로 읽고 쓰는 객체/필드"를 뜻한다. 원칙상 화면 메시는 상태 원본이 되면 안 되지만, 현재 플레이어 위치는 예외다: `PlayerController.root`는 모델 `root`의 별칭이고(`dist/js/actors/player-controller.js:25`) 이동 결과가 그 THREE 객체 위치에 직접 기록된다(`:260`). 이 결합은 P06의 분리 대상이다.

### 2.1 이동 (move)

| 항목 | 내용 |
|---|---|
| 시작 함수 | `TraversalMode.update()` `dist/js/game/traversal.js:250` → `player.update(dt, render, this.combat.movementRules)` `dist/js/game/traversal.js:291` → `PlayerController.update()` `dist/js/actors/player-controller.js:111` |
| 상태 원본 | 위치 = `PlayerController.root.position`(THREE Object3D) `dist/js/actors/player-controller.js:25`, 기록 `:260`; 스태미나 `:34`·`recoverStamina()` `:311`; `crouched` `:31`, `sprinting` `:202`; 구르기 `this.dodge`(DodgeRoll, 생성 `:27`, 갱신 `:112`); 카메라 회전 `render.yaw` (`:108` 갱신, `:232` 이동 좌표 변환) |
| 효과 호출 | 발소리(적 청취+재생) `dist/js/ai/system.js:264`, `dist/js/ai/system.js:271`; 자세 `model.setPose()` `dist/js/actors/player-controller.js:304`; 스태미나·좌표 HUD `dist/js/game/traversal.js:402`, `:404`; 목적지 마커 `dist/js/game/traversal.js:305`, `:313`; 상호작용 프롬프트 `dist/js/game/traversal.js:347` |
| 종료·정리 | `TraversalMode.dispose()` `dist/js/game/traversal.js:409` → `player.dispose()` `dist/js/game/traversal.js:430` → `model.dispose()` `dist/js/actors/player-controller.js:317`; 마커 지오메트리/머티리얼 해제 `dist/js/game/traversal.js:431`, `:432`, `:433`; HUD 제거 `:434` |

이동 판정의 충돌 조회는 `world.resolveMove(position, dx, dz, 0.46, height)` `dist/js/actors/player-controller.js:253`
→ `WorldQuery.resolveMove()` `dist/js/game/world-query.js:283`다. `Collision.moveAndSlide()` `dist/js/engine/collision.js:79`는
게임 코드에서 호출되지 않는다(`rg -n "moveAndSlide" dist/js` 결과: 정의 1곳, 주석 1곳뿐. 소비자는
`tools/tests/engine-collision.test.mjs:29`). 즉 캐릭터 이동은 Rapier가 아니라 `WorldQuery` 레코드 기반이다.

### 2.2 사격 (shoot)

| 항목 | 내용 |
|---|---|
| 시작 함수 | `CombatSystem.update()` `dist/js/combat/combat-system.js:251`의 발사 입력 판정 `:374` → `WeaponRuntime.fire()` `dist/js/combat/weapon-runtime.js:269` → `onShot` `:296` → `CombatSystem.shoot()` `dist/js/combat/combat-system.js:151` → `ShotResolution.prepareShot()` `dist/js/combat/shot-resolution.js:47` → `resolvePellet()` `:78` → 탄 등록 `this.flight.launch()` `:85` → 매 틱 비행 진행 `flight.advance(this.elapsed)` `dist/js/combat/combat-system.js:290`. 적 사격은 별도 진입: `onShot` 콜백 `dist/js/combat/enemy-fire.js:110` → `shoot(record, model, rules)` `dist/js/combat/enemy-fire-shot.js:103`(mixin `enemyShotMethods`) |
| 상태 원본 | 탄약·마모 = `WeaponRuntime.instance.rounds/condition` (`dist/js/combat/weapon-runtime.js:281`, `:283`); 무기 선택 `this.weapons`/`this.selected` `dist/js/combat/combat-system.js:101`, `:102`; 비행 중 탄 = `ProjectileFlight.active`(비행 레코드) `dist/js/combat/projectile-flight.js:18`, `shots`(사격 단위 Map) `:19`, 저장 형식 `snapshot()` `:303`; 명중 후 체력은 §2.3이 소유 |
| 효과 호출 | 총구 섬광 `dist/js/combat/combat-system.js:170`; 탄 퍼짐/반동 `:186`; 총소리: 재생 콜백 `onSound("shot")` `dist/js/combat/weapon-runtime.js:294`, 적 청취용 발생 `emitGunshot()` `dist/js/combat/combat-system.js:191`(적 사격은 `dist/js/combat/enemy-fire-shot.js:106`); 화면 흔들림 `dist/js/combat/combat-system.js:428`; 궤적(`tracerMethods` 혼합) `dist/js/combat/combat-system.js:473`; 벽 명중 표시 `dist/js/combat/shot-resolution.js:104`; 피격 숫자·마커 `dist/js/combat/damage.js:47` |
| 종료·정리 | 사격 접수 마감 `finishShot()` `dist/js/combat/shot-resolution.js:87`; 접촉 일괄 확정 `commitContacts()` `:204`; 구역 비활성 시 비행 탄 제거 `dist/js/game/traversal.js:281`; `CombatSystem.dispose()` `dist/js/combat/combat-system.js:435`(HUD/이펙트 해제 `:455`–`:470`) |

수류탄·화염은 사격과 별도 경로지만 같은 `DamagePipeline`으로 들어간다(§2.3). 수류탄 생명주기는
`this.lifecycle.add(this.combat.grenades)` `dist/js/game/traversal.js:87` → `lifecycle.tick(dt)` `:384` →
`lifecycle.dispose()` `:423` → `Grenades.onDestroy()` `dist/js/combat/grenades.js:455`다.

### 2.3 피해 (damage)

| 항목 | 내용 |
|---|---|
| 시작 함수 | `DamagePipeline.apply()` `dist/js/combat/damage.js:17`. 사격은 `dist/js/combat/shot-resolution.js:143`에서 호출. 즉시 타격은 `deal()` `dist/js/combat/damage.js:58` ← 수류탄 `dist/js/combat/grenades.js:434`, `:440`; 근접 `dist/js/combat/combat-actions.js:120`; 출혈은 파이프라인을 거치지 않고 `Vitals`가 체력을 직접 깎는다 `dist/js/combat/vitals.js:142`(통지 `:145`); 일반 피해의 체력 쓰기는 `:68`; 적 근접 `dist/js/combat/enemy-fire.js:317`; 화염 `dist/js/combat/fire.js:94` |
| 상태 원본 | 플레이어 = `combat.vitals`(Vitals) `dist/js/combat/combat-system.js:42`, 체력 쓰기 `dist/js/combat/vitals.js:68`(피해), `:142`(출혈); 쓰기 방향이 여럿이다 — vitals→session: 매 프레임 `dist/js/combat/combat-system.js:400`, `:401`, 저장 직전 캡처 `dist/js/inventory/raid-inventory-save.js:200`, `:201`(후크 등록 `dist/js/inventory/raid-inventory.js:47`, `:48` → 호출 `dist/js/inventory/session/save.js:164`); session→vitals: 초기화 `dist/js/combat/combat-system.js:43`, 거점 치료·휴식 `syncVitals()` `dist/js/game/shelter-zone.js:189`(쓰기 `:191`, 호출 `:165`, `:181`); 방어구·치료품 수량의 원본은 세션 아이템(접근자) `dist/js/combat/combat-system.js:69`–`:74`, `:79`–`:86`; 적 = `enemy.health` 초기값 `dist/js/ai/enemy.js:132`, 피해 적용 `takeDamage()` `dist/js/ai/enemy-state.js:47`(체력 쓰기 `:70`, 불사 대상 `:62`), 적 방어구 `enemy.gear` `:48` |
| 효과 호출 | 피격 방향·신음 `dist/js/combat/damage.js:39` → `CombatSystem.hitFrom()` `dist/js/combat/combat-system.js:416`; 플레이어 피해 HUD `dist/js/combat/damage.js:40`; 플린치 `:42`; 킬 크레딧 `:45`; AI 피해 통지 `:46`; 히트마커/숫자 `:47`; 적 반응 `:48` |
| 종료·정리 | 플레이어 사망: `vitals.dead` 감지 `dist/js/combat/combat-system.js:263` → `fall()` `dist/js/combat/player-death.js:30`(비행 탄 제거 `:31`, 구르기·경로 취소 `:36`, `:37`, 세션 사망 처리 `:47`, 복귀 콜백 `:27`); 적 처치 확정 `finishEnemyDeath()` `dist/js/combat/shot-resolution.js:166` → `commitContacts()` `:204` 안에서 `feedbackHits.clear()` `:229`, `deathCredits.clear()` `:231`; 세션 반영은 `CombatSystem.update()` 말미 `dist/js/combat/combat-system.js:400`–`:401` |

주의: `dist/js/combat/damage.js:54`는 파이프라인 안에서 `combat.hud.querySelector(".shot-feedback").textContent`를 직접 쓴다.
피해 규칙과 HUD가 같은 함수에 있다(P04의 분리 대상).

### 2.4 저장 (save)

| 항목 | 내용 |
|---|---|
| 시작 함수 | `GameSession.save()` `dist/js/inventory/session.js:128`; 일반 입구 `changed()` `:140`; 출격 중 `RaidInventory.save()` `dist/js/inventory/raid-inventory.js:68`; pagehide/visibility `:49`–`:54`; 추출 전 `dist/js/campaign/mission-runtime.js:176` |
| 상태 원본 | `GameSession` 필드 `dist/js/inventory/session.js:57`–`:103`(`bag`, `stash`, `equipment`, `raid` …); 출격 런타임 스냅샷은 `session.raid`에 기록(`capture()` `dist/js/inventory/raid-inventory-save.js:160`: 위치 `:165`–`:168`, 출혈 틱 `:198`, 문 `:243`, 발사체 `:245`); 직렬화 형식 `snapshot()` `dist/js/inventory/session/save.js:159` |
| 효과 호출 | `localStorage.setItem` `dist/js/inventory/session.js:131`; 변경 알림 `notifyChange()` `:149` → `dist/js/inventory/inventory-ui.js:54`, `dist/js/game/shelter-zone.js:42`; 오류 문구는 UI 상태로 표시 `dist/js/inventory/inventory-ui.js:193` |
| 종료·정리 | 실패 시 `storageBlocked`/`this.error` `dist/js/inventory/session.js:129`, `:135`; 출격 인벤토리 정리 `dispose()` `dist/js/inventory/raid-inventory.js:259` 안에서 마지막 저장 `:260`과 스냅샷 후크 해제 `:261`; 리스너 해제 `:272`–`:273` |

`snapshot()`은 `this.bag` 등 살아 있는 객체를 그대로 담는다(`dist/js/inventory/session/save.js:172`–`:186`).
실제 복사는 `JSON.stringify` `dist/js/inventory/session.js:131`에서 일어난다. 즉 "스냅샷 반환값은 복사본"이 아니다.

## 3. 경로별 환경 의존

### 3.1 브라우저 전역

| 경로 | 전역 | 실제 사이트 |
|---|---|---|
| 이동 | `innerWidth`/`innerHeight` | `dist/js/actors/player-controller.js:267`, `:268`(조준 NDC 계산); `dist/js/game/input.js:21`, `:118`, `:119` |
| 이동 | `document.pointerLockElement`, `document.hidden` | `dist/js/game/input.js:77`, `:110` |
| 이동 | `window`/`document` 이벤트 | `dist/js/game/input.js:154`–`:167`(등록), `:219`–`:227`(해제); `dist/js/game/input.js:197` `document.exitPointerLock()` |
| 이동 | `location` | `dist/js/game/traversal.js:44` `URLSearchParams(location.search)`(`ai-log` 계측 여부) |
| 이동 | `document`(HUD) | `dist/js/game/traversal.js:186`, `:191` |
| 사격 | `innerWidth`/`innerHeight` | `dist/js/combat/combat-system.js:183`; `dist/js/combat/aim-rig.js:104`, `:116`, `:126`, `:173`, `:175`, `:214`, `:235`, `:292`, `:293`, `:300` |
| 사격 | `window`/`document` 이벤트 | `dist/js/combat/aim-rig.js:72`–`:74`, `:323`–`:325` |
| 사격 | `document`(캔버스·HUD) | `dist/js/combat/grenades.js:79`(글로우 텍스처), `dist/js/combat/combat-feedback.js:17`, `:20`(피드백 캔버스), `dist/js/combat/combat-hud.js:24`(HUD 생성) |
| 피해 | `document`(HUD 직접 쓰기) | `dist/js/combat/damage.js:54`; `dist/js/combat/combat-feedback.js:14`–`:17`, `:229`(연출 갱신) |
| 피해 | (규칙 계산 자체) | `damage.js`, `vitals.js`, `ammunition.js`, `ai/enemy-state.js`에는 `window`/`document`/`localStorage`/`performance` 접근이 없다(`rg` 확인). 예외는 위 HUD 한 줄과 §3.3의 `Math.random`이다. |
| 저장 | `location` | `dist/js/inventory/session.js:26`(`?slot=` 파싱) |
| 저장 | `localStorage` | `dist/js/inventory/session.js:39`(읽기), `:131`(쓰기) |
| 저장 | `document.hidden`, `window`/`document` 이벤트 | `dist/js/inventory/raid-inventory.js:49`–`:54`, `:272`–`:273` |
| 저장 | `crypto.randomUUID` | `dist/js/inventory/session/raid.js:39`, `dist/js/inventory/items.js:20` |

참고: `requestAnimationFrame`은 이 네 경로 안에 없다. 메인 루프에만 있다(`dist/js/main.js:432`, `:439`, `:481`, `:483`).

### 3.2 Three.js / Rapier 객체가 모듈 경계를 넘는 곳

이동

- `PlayerController`가 `THREE.Raycaster`/`Vector2`/`Vector3`/`Plane`을 필드로 소유한다: `dist/js/actors/player-controller.js:48`–`:51`.
- 위치 상태가 THREE 객체 그 자체다: `this.root = this.model.root` `dist/js/actors/player-controller.js:25`, 이동 결과 기록 `:260`, 이전 위치 복사 `:247`(`position.clone()`).
- `TraversalMode`가 `new THREE.Mesh(...)`를 만들어 `render.scene`에 넣는다: `dist/js/game/traversal.js:109`, `:121`.
- 반면 `WorldQuery.resolveMove()`는 `{x, y, z}` 숫자 객체를 돌려준다(`dist/js/game/world-query.js:283`). 이동의 공간 조회는 이미 엔진 중립에 가깝다.
- Rapier는 이동 경로에 없다. `dist/js/engine/physics.js:4`의 "Characters do not use it" 주석과 일치한다.

사격

- `shoot()`이 무기 시각 객체를 직접 받아 총구 월드 좌표를 읽는다: `model.muzzle.getWorldPosition(this.muzzle)` `dist/js/combat/combat-system.js:153`, 섬광 `:170`(`this.active.flash.show(0)`).
- `shot` 객체가 THREE 벡터를 들고 다닌다: `origin`/`chest`/`muzzle` 복사 `dist/js/combat/shot-resolution.js:57`, `:67`; 복원 시 `new THREE.Vector3().fromArray(...)` `:275`.
- 명중`hit`도 THREE 벡터다: `origin`, `point`, `direction`, `normal` `dist/js/combat/projectile-flight.js:242`; 공유 `contactNormal` `:30`.
- 피해로 넘어갈 때 `from`이 THREE 벡터다: `dist/js/combat/shot-resolution.js:140` → `dist/js/combat/damage.js:39` → `position.clone()` `dist/js/combat/combat-system.js:423`.
- Rapier: `PhysicsWorld.addBall()`이 `{ body, collider, impacts, onImpact }`를 그대로 반환한다 `dist/js/engine/physics.js:78`. 소비자는 `dist/js/combat/grenades.js:295`(반환 handle), `:316`(`handle.body.translation()`), `:339`(`translation`/`rotation`), `:360`(`body.linvel()`), `:367`–`:373`(`setLinvel`/`setAngvel`), `:312`(`onImpact` 대입), 그리고 `tools/tests/engine-physics.test.mjs:12`–`:19`.
- 수류탄이 자기 `PhysicsWorld`를 비동기로 만든다: `loadPhysics().then(...)` `dist/js/combat/grenades.js:93`–`:96`. 한 `CombatSystem`에 `Grenades` 하나(`dist/js/combat/combat-system.js:124`).

피해

- `hit.point`/`hit.from`/`hit.normal`이 THREE 벡터다(위 사격 항목과 같은 객체). `DamagePipeline`은 이를 그대로 `feedback`과 `hitFrom`에 넘긴다 `dist/js/combat/damage.js:39`, `:47`.
- 대상이 게임 객체이고 규칙 메서드가 객체 위에 있다: `target.takeDamage(...)` `dist/js/combat/damage.js:26` → `dist/js/ai/enemy-state.js:47`.
- 적 반응에 엔진 객체를 넘긴다: `target.receiveHit(hit.hurtNotice, ai.sight, ai.sounds, hit.damage)` `dist/js/combat/damage.js:48`.
- HUD DOM을 직접 쓴다: `dist/js/combat/damage.js:54`.
- Rapier는 피해 경로에 없다.

저장

- `snapshot()`이 살아 있는 그리드 객체를 반환한다 `dist/js/inventory/session/save.js:172`–`:186`(복사본 아님).
- 런타임 캡처는 THREE 위치를 숫자로 바꾼다: `dist/js/inventory/raid-inventory-save.js:165`–`:168`; 문 `:243`; 발사체는 `snapshotShot()`이 `origin.toArray()`로 평탄화한다 `dist/js/combat/shot-resolution.js:237`.
- 복원은 다시 THREE를 만든다: `dist/js/combat/shot-resolution.js:275`.
- 수류탄 비행체·폭발·화염 장판은 저장 대상이 아니다. `raid-inventory-save.js`에서 `fire`로 검색되는 것은 적 사격 상태 `fireWindow`뿐이고(`dist/js/inventory/raid-inventory-save.js:106`, `:112`, `:118`, `:236`) 수류탄·화염 상태의 직렬화는 없으며, `dist/js/combat/fire.js`에 `snapshot`/`restore`가 없다. 저장/복구 시 소멸하는 것이 현재 동작이다(의도 여부는 미확인).

### 3.3 `Math.random` / `Date.now` / `performance.now` 전부

이동

- `Math.random`: 구르기 총 던지기 `dist/js/actors/dodge-roll.js:88`, `:90`(2회), `:91`.
- `performance.now`: 입력 잠금 시각 `dist/js/game/input.js:79`; 경로 탐색 예산 `dist/js/game/navigation.js:178`, `:203`, `:204`, `:242`; `ai-log` 계측 `dist/js/game/traversal.js:45`, `:48`, `:371`, `:375`, `:376`, `:380`, `:381`, `:385`; AI 진단 `dist/js/ai/system.js:244`, `:276`; 스킨 스웨이 `dist/js/actors/butter-appearance.js:271`, `:318`, `:324`; 무기 페이드 `dist/js/actors/courier.js:115`, `:117`.
- `Date.now`: 없다.

사격

- `Math.random`: 탄 퍼짐 위상 `dist/js/combat/combat-system.js:200`; 펠릿 반경 `:214`; 조준 표본 `dist/js/combat/aim-rig.js:230`, `:231`; 사격 롤 `:314`; 적 연사 후 회복시간 `dist/js/combat/enemy-fire.js:457`; 산포 요 `dist/js/combat/weapon-handling.js:103`(기본 인자, 호출 `dist/js/combat/aim-rig.js:280`); 반동 표본 `dist/js/combat/weapon-recoil.js:49`(기본 인자, 호출 `dist/js/combat/aim-rig.js:300`); 반동 방향 `dist/js/combat/weapon-runtime.js:292`; 적 크리티컬 `dist/js/combat/shot-resolution.js:76`; 적 사격 탄 퍼짐 `dist/js/combat/enemy-fire-shot.js:162`, `:164`, `dist/js/combat/ai-fire-window.js:3`; 무기 인스턴스 id `dist/js/combat/weapon-runtime.js:155`; 연출 `dist/js/combat/combat-feedback.js:84`, `:109`, `:124`, `:133`, `:270`, `:296`, `dist/js/combat/aim-rig-draw.js:201`, `dist/js/combat/melee-cues.js:168`, `dist/js/combat/explosion-fx.js:152`, `:182`, `:184`, `:194`, `:199`, `:369`, `dist/js/combat/grenades.js:145`.
- `performance.now`: 수류탄 쿨다운/연출 `dist/js/combat/grenades.js:284`, `:292`; 피드백 펄스 `dist/js/combat/combat-feedback-draw.js:220`; 조준 UI `dist/js/combat/aim-rig-draw.js:93`, `:144`; 폭발 연출 `dist/js/combat/explosion-fx.js:304`, `:385`; 적 사격 준비 계측 `dist/js/combat/enemy-fire.js:34`, `:45`, `:48`, `:56`, `:69`, `:141`.
- `Date.now`: 없다.

피해

- `Math.random`: 출혈 판정 `dist/js/combat/vitals.js:72` — 이 경로의 유일한 규칙 난수다. 연출 난수는 `dist/js/combat/combat-feedback.js:84`, `:109`, `:124`, `:133`, `:270`, `:296`.
- `performance.now` / `Date.now`: 규칙 파일(`damage.js`, `vitals.js`, `ammunition.js`, `ai/enemy-state.js`)에는 없다.

저장

- `Date.now`: 저장되는 id의 대체 생성 `dist/js/inventory/items.js:21`, 출격 id `dist/js/inventory/session/raid.js:39`. 저장소 전체에서 `Date.now`는 이 2곳뿐이다(`rg -n "Date\.now" dist/js`).
- `Math.random`: 같은 id 대체 `dist/js/inventory/items.js:21`; 전리품 생성(저장 대상 컨테이너 내용) `dist/js/inventory/loot.js:168`, `:169`, `:201`, `:205`, `:206`, `:209`, `:215`, `dist/js/inventory/raid-inventory.js:194`, `:206`, `:208`.
- `performance.now`: UI 메뉴 판정 `dist/js/inventory/inventory-ui.js:113`, 인벤토리 입력 `dist/js/inventory/inventory-input.js:85`, `:428`. 세션 저장 모듈 자체에는 없다.

### 3.4 오디오 (네 경로의 효과 호출이 공유)

- 전역: 재생 깨우기 `window` 이벤트 등록 `dist/js/audio/world-audio.js:66`–`:67`, 해제 `:469`–`:470`; `window.AudioContext || window.webkitAudioContext` `:71`; `window.OfflineAudioContext` `:214`.
- 오디오 시계 `context.currentTime`: `:182`, `:219`, `:267`, `:283`, `:308`, `:316`, `:384`, `:419`, `:465`.
- `Math.random`(연출 전용, 규칙 아님): 공통 `jitter()` `:52`; 노이즈 버퍼 `:87`, `:169`; 발소리 `:298`, `:299`, `:301`; 총소리 `:375`, `:376`; 피격음 `:437`, `:438`; 그 밖 `:307`, `:337`, `:347`, `:351`, `:383`, `:392`, `:397`, `:398`, `:406`, `:411`, `:412`, `:418`, `:426`, `:429`, `:444`.
- 샘플 재생(총소리·명중음이 실제로 쓰는 경로): `GUN_SOUNDS.play` `dist/js/audio/world-audio.js:364`, `HIT_SOUNDS.play` `:458` → `dist/js/audio/sample-bank.js:26`(샘플 고르기 `Math.random`), `:31`(오디오 시계 `currentTime`).
- `performance.now` / `Date.now`: 이 모듈들에는 없다(모든 타이밍이 `AudioContext` 시계 기준).

## 4. 카드 상태

| 카드 | 제목 | 상태 | 근거 |
|---|---|---|---|
| P00 | 기준선과 호출 관계 기록 | 완료 | 이 문서 + §5 검증 통과. 런타임 무변경. |
| P01 | 실증 경로 계약과 회귀 사례 정의 | 미착수 | P00 완료로 착수 가능. |
| P02 | 세션에서 브라우저 저장소 분리 | 미착수 | P01 대기. |
| P03 | 피해 계산 경계와 난수 주입 | 미착수 | P01 대기. |
| P04 | 피해 결과와 피격 연출 분리 | 미착수 | P03 대기. |
| P05 | Rapier 객체 노출 제거 | 미착수 | P01·P04 대기. |
| P06 | 작은 방의 이동 상태 분리 | 미착수 | P03–P05 대기. |
| P07 | 한 무기·한 적의 실제 전투 경로 연결 | 미착수 | P06 대기. |
| P08 | 루팅·저장 연결과 콘텐츠 추가 실증 | 미착수 | P02·P07 대기. |
| P09 | 의존성 경계 자동 검사 | 미착수 | P03부터 소규모 도입. |
| P10 | 나머지 기능의 점진적 이전 | 미착수 | P08·P09 대기. |
| P11 | 엔진 사용법과 최종 수용 시험 | 미착수 | P08/P09/P10 대기. |

엔진 계획 v2의 E1a(step 실행 경로 동일성)는 §9에 따로 적었다. 판정은 **미완료**다.

## 5. 검증 결과

실행 위치: 저장소 루트(`C:/Users/Fleurdelys/Downloads/REEDLINE-work`).

### 5.1 `node tools/check.mjs` (비헤드리스)

결과: **성공**, 종료 코드 0, 마지막 줄 `all checks passed`.

| 단계 | 결과 |
|---|---|
| free names | 통과 |
| unused imports | 통과 |
| file length | 통과 (모든 파일 500줄 이하) |
| repeated literals | 통과(보고 전용) — 반복 135쌍, 내보낸 상수를 가리는 리터럴 11개. 이번 카드 이전부터 있던 항목이며 실패로 집계되지 않는다. |
| 단위 테스트 13개 | 전부 통과: bleed, content-pack, engine-collision, engine-lifecycle, engine-physics, hits-to-kill, holtzman, map-document-limits, map-photo, progression, security-config, session-regression(55단계), tags |
| build | 통과 — `Built dist/index.html and standalone dist/REEDLINE.html (production deploy staged)` |

`engine-physics` 결과값: `{ west: 0.05, se: 2.05, ne: 3.05, wallMaxX: -10.54, impacts: 3 }` (기준선과 비교할 값으로 기록).

### 5.2 `git diff --check`

종료 코드 0. 출력은 CRLF 경고뿐이었다(`core.autocrlf=true`):

```
warning: in the working copy of 'dist/REEDLINE.html', LF will be replaced by CRLF ...
warning: in the working copy of 'dist/THIRD_PARTY_LICENSES.txt', ...
warning: in the working copy of 'dist/game.js', ...
warning: in the working copy of 'dist/index.html', ...
warning: in the working copy of 'dist/style.css', ...
```

공백 오류는 없다.

### 5.3 `git status --short`

```
 M dist/REEDLINE.html
 M dist/THIRD_PARTY_LICENSES.txt
 M dist/game.js
 M dist/index.html
 M dist/style.css
?? docs/engine-execution-plan.md
?? docs/engine-migration-status.md
```

빌드가 `dist/` 산출물 5개를 다시 썼다. 확인한 결과 **내용은 HEAD와 같다**:

- `git diff` 출력이 비어 있다(변경 없음).
- `git hash-object <file>` == `git rev-parse HEAD:<file>` — 5개 파일 모두 동일.
- `dist/index.html`의 번들 쿼리도 `game.js?v=8d6e99f72276aca6`로 그대로다.

즉 status의 `M`은 빌드가 같은 바이트를 다시 쓴 데 따른 것이고, 커밋할 내용 차이는 없다. 지시대로 되돌리지 않았다.
`deploy/`는 `.gitignore:2`(`deploy/`)로 추적되지 않지만, 빌드가 `deploy/`에 5개 파일(fonts.css, game.js, index.html,
style.css, THIRD_PARTY_LICENSES.txt)을 다시 만들었다. 이번 카드는 `deploy/`를 수정·삭제하지 않았다.

### 5.4 실행하지 않은 검증

- `node tools/check.mjs --headless`: 이번 카드는 런타임·맵·전투를 바꾸지 않으므로 계획 §6의 "게임 동작/렌더링/전투를 바꾼 카드"에 해당하지 않는다. 브라우저 시나리오·UI 간격·맵 지문은 **미검증**이다.
- 전 맵 스모크: 미검증(위와 같은 이유).

### 5.5 기존 실패

없음. 기준 HEAD에서 `check.mjs` 전 단계가 통과했다. 이번 카드의 실패와 구분할 기존 실패는 관찰되지 않았다.

### 5.6 미확인 / 문서와 코드의 차이

1. **미확인** — 이동 경로의 모든 소비자. `rg -n "resolveMove" dist/js` 결과는 호출 9곳(게임 8곳: 플레이어 `dist/js/actors/player-controller.js:253`, 구르기 `dist/js/actors/dodge-roll.js:189`, 적 이동 `dist/js/ai/enemy/crowd-yield.js:25`, `dist/js/ai/route-follower.js:154`, 밀치기 `dist/js/ai/system.js:337`, `:342`, `:365`, `:373`; 엔진 `dist/js/engine/collision.js:80`), 정의 1곳(`dist/js/game/world-query.js:283`), 주석 2곳(`dist/js/game/navigation.js:2`, `dist/js/engine/collision.js:78`)이다. P06 범위 밖(관전 카메라·거점 모드)의 이동 소비자는 전수 확인하지 않았다.
2. **미확인** — 수류탄·화염 상태가 저장되지 않는 것이 의도인지. 검색: `rg -n "grenade|fire" dist/js/inventory/raid-inventory-save.js` → 적 사격 상태 `fireWindow`만 나온다(`dist/js/inventory/raid-inventory-save.js:106`, `:112`, `:118`, `:236`), `rg -n "snapshot|restore" dist/js/combat/fire.js`(0건).
3. **문서 차이** — `docs/ENGINE_API.md:96`은 `addBall({...})`만 적고 반환 handle이 Rapier `body`/`collider`를 노출한다는 사실을 적지 않는다(`dist/js/engine/physics.js:78`). P05에서 API와 문서를 함께 고쳐야 한다.
4. **문서 차이** — `docs/ENGINE_API.md:33`의 `TraversalMode.zoom(delta)`는 실제로 `dist/js/game/traversal-controls.js:58`의 mixin 메서드다(동작은 일치, 위치만 다름).
5. **미확인** — `Collision.moveAndSlide()`의 게임 내 소비자가 없다는 사실이 의도된 것인지. 검색: `rg -n "moveAndSlide" dist/js` → 정의 `dist/js/engine/collision.js:79`, 주석 `dist/js/engine/physics.js:4`뿐. 테스트만 사용한다(`tools/tests/engine-collision.test.mjs:29`).

## 6. 리뷰 반영 (2026-10-30)

초안(딥시크)에 대해 GPT-6-Astra 리뷰가 10건을 지적했고, Claude와 딥시크가 코드에서 다시 확인해 반영했다. 2차 리뷰의 2건(오디오 샘플 경로, `fire` 검색 근거)은 12번에 반영했다. 모두 코드에서 다시 확인해 반영했다.

1. 플레이어 체력 쓰기 주체와 방향 전부 기록(vitals→session 2곳, session→vitals 2곳) — §2.3.
2. 적 체력 초기화 `dist/js/ai/enemy-state.js:132` → `dist/js/ai/enemy.js:132`, 적용 줄 `dist/js/ai/enemy-state.js:70`/`:62` — §2.3.
3. 비행 탄 상태 `dist/js/combat/projectile-flight.js:303`(snapshot) → `active`/`shots`(`dist/js/combat/projectile-flight.js:18`, `:19`), `contactNormal` `:41` → `:30` — §2.2, §3.2.
4. 위치 캡처 `dist/js/inventory/raid-inventory-save.js:170` → `dist/js/inventory/raid-inventory-save.js:165`–`:168` — §2.4, §3.2.
5. 총소리 `dist/js/combat/weapon-runtime.js:295`(행렬 갱신) → `onSound` `dist/js/combat/weapon-runtime.js:294`; 적 `dist/js/combat/enemy-fire-shot.js:106` — §2.2. (리뷰는 294행을 언급하지 않았으나 이 줄이 실제 재생 콜백이다.)
6. 사격의 탄 등록·비행 진행·적 사격 진입 추가 — §2.2.
7. 출혈의 직접 체력 감소(`dist/js/combat/vitals.js:142`; 리뷰의 `:145`는 통지 줄)와 플레이어 사망 정리 `fall()` 추가 — §2.3.
8. 누락 난수·시간 사이트 추가 — §3.3.
9. 오디오 전역·시계·난수 — §3.4 신설.
10. "화면 메시는 상태 원본이 아니다" 총론을 현재 예외(플레이어 위치)와 함께 수정 — §2 머리말.
11. 리뷰 반영 후 문서 전체 인용을 다시 대조해 추가로 고쳤다: 구르기 필드 생성 `dist/js/actors/player-controller.js:27`(이전 `:112`는 갱신 호출), `crypto.randomUUID` `dist/js/inventory/items.js:20`(이전 `:19`는 `id:` 줄), `dispose()`의 마지막 저장 `dist/js/inventory/raid-inventory.js:259`–`:261`, 탄 마모 인용 `dist/js/combat/weapon-runtime.js:283`(이전 `:284`는 `0,` 줄), 적 사격 함수 이름(`enemyShotMethods`의 `shoot`), `resolveMove` 집계 6곳 → 호출 9곳(§5.6), 오디오 `currentTime`·`window` 이벤트 누락분(§3.4). 리뷰가 든 출혈 `:145`는 통지 콜백이라 직접 감소 `:142`와 함께 적었다.
12. 2차 리뷰: 샘플 재생 경로 `dist/js/audio/sample-bank.js:26`, `:31` 추가(§3.4); `fire` 검색 결과를 "0건"에서 "적 사격 상태 `fireWindow`만"으로 정정(§3.2, §5.6).

## 7. P00 완료 판단

- 후속 카드가 "어느 함수가 어느 상태를 소유하는가"를 추측하지 않아도 되는 수준으로 네 경로를 기록했다(§2).
- 브라우저 전역, Three/Rapier 경계, 난수·시간 접근을 파일·줄 단위로 나열했다(§3).
- 검증 결과와 기존 실패 유무를 분리해 기록했다(§5).
- 런타임·소스·도구는 수정하지 않았다. 새 파일은 이 문서 하나다.
- P01 착수 가능.

## 8. 완료 보고 (계획 §7 형식)

1. **변경된 동작/구조와 변경 파일** — 런타임·게임 규칙·빌드 설정의 동작 변경 없음. 변경 파일은 새 문서
   `docs/engine-migration-status.md` 하나다. `node tools/check.mjs`가 `dist/` 산출물 5개를 다시 썼으나
   내용은 HEAD와 동일하다(§5.3). 도구·`build.mjs`·`css`·`dist/js`는 수정하지 않았다.
2. **유지한 계약과 실제 호출 경로** — 이동은 `WorldQuery.resolveMove`(`dist/js/game/world-query.js:283`)와
   `PlayerController.update`(`dist/js/actors/player-controller.js:111`), 사격은 `WeaponRuntime.fire`
   (`dist/js/combat/weapon-runtime.js:269`)→`ShotResolution`(`dist/js/combat/shot-resolution.js:47`), 피해는
   `DamagePipeline.apply/resolve`(`dist/js/combat/damage.js:17`), 저장은 `GameSession.save`
   (`dist/js/inventory/session.js:128`)→`snapshot`(`dist/js/inventory/session/save.js:159`) 경로를 그대로
   기록했다. 상태 원본은 플레이어 `root.position`·`combat.vitals`·`session.raid`, 적 `enemy.health`다.
3. **실행 명령, 성공/실패, 비교 결과 파일** — `node tools/check.mjs` 성공(단위 테스트 13개 전부 통과,
   build 성공), `git diff --check` 종료 코드 0(CRLF 경고만), `git status --short`는 `dist/` 5개 `M`과
   문서 2개 `??`. 산출물 비교 근거는 `git hash-object` == `git rev-parse HEAD:<file>`(5개 모두 동일)와
   번들 쿼리 `8d6e99f72276aca6`. 결과 파일은 따로 만들지 않았다(이번 카드는 런타임 무변경).
4. **새 의존성과 남은 임시 어댑터** — 새 의존성 없음, 새 어댑터 없음. 문서에 기록한 기존 결합:
   피해 파이프라인의 HUD 직접 접근(`dist/js/combat/damage.js:54`), `PhysicsWorld.addBall`의 Rapier
   `body`/`collider` 노출(`dist/js/engine/physics.js:78`), `snapshot()`의 참조 반환
   (`dist/js/inventory/session/save.js:172`).
5. **미검증 항목과 다음 카드 착수 가능 여부** — 헤드리스 시나리오·UI 간격·맵 지문·전 맵 스모크는 실행하지
   않았다(런타임 무변경 카드). 이동 소비자 전수, 수류탄·화염 미저장의 의도, `Collision.moveAndSlide` 미사용의
   의도는 미확인(§5.6). P00 완료 조건은 충족했으므로 **P01 착수 가능**하다.

## 9. E1a — `step()` 실행 경로 동일성과 브라우저 기준선 (2026-10-30)

- 카드: `docs/engine-plan-v2.md` E1a. 명세: 저장소 밖 `e1a-spec.md` v2(Astra 1차 리뷰 반영).
- 브랜치 `engine/e1a`, 기준 HEAD `444330b502ba4ebfa195d4fd10327a0e397a2ee7`(engine/p00의 444330b).
- 작업 시작 시 `git status --short`: `dist/` 산출물 5개 `M`. 줄바꿈만 다르고 내용은 HEAD와 같아 그대로 두었다(§9.6에서 다시 확인).
- **판정: 미완료.** 1회차와 수정 라운드 재실행(§9.9) 모두 16개 시나리오 중 15개가 `initial-mismatch`이고
  1개(`holtzman-field`)만 `same`이다. `error`·`noise`·`path-mismatch`는 0건이고, 재실행에서는
  `pistol-range-falloff`의 A2가 `pass: false`여서 `scenario-failed`가 1건 추가됐다. 명세 §3의 표는
  `initial-mismatch`를 "step 비교 전 단계 문제"로 규정하고 미완료로 계산한다. **A 대 B 실행 경로의 동일성은 아직 판정되지 않았다.**
  게임 코드는 `dist/js/dev/dev-api.js` 외에 고치지 않았고, 원인 수정은 다음 카드로 넘긴다(규칙 13).

### 9.1 비교한 두 경로와 관측 범위

| 경로 | 코드 | `step()` 한 번의 실행 |
|---|---|---|
| A (현재) | `dist/js/dev/dev-api.js:145`–`:157` | `simulate(dt)`를 프레임 수만큼 연속 호출한 뒤 RAF 1회(`:153`, `:155`). `simulate()`(`dist/js/main.js:399`–`:407`)는 `traversal.update(dt)`(`:403`) 전체를 부르므로 시야 깊이 렌더(`dist/js/game/vision-depth.js:370`)와 마스크 렌더(`dist/js/game/vision-mask.js:87`, `:91`)도 그 안에서 돈다(`dist/js/game/traversal.js:372`). 즉 "렌더 없는 실행"이 아니라 **중간 메인 렌더가 없는 연속 실행**이다. |
| B (9c44247 이전) | `dist/js/dev/dev-api.js:148`–`:151` | `simClock.step = dt; simClock.pending += frames;` 후 대기마다 RAF 1회. 걸음마다 `dist/js/main.js:444`–`:481`의 `frame()` 전체(메인 렌더, `performanceRoute`, `gpuTimer`, 오버레이, 비동기 작업)가 돈다. |

관측 필드만 비교했다: 개발 API `state()`(`dist/js/dev/dev-api.js:158`–`:174`), 개발 API 이벤트 로그, `Math.random` 호출 횟수.
`state()`는 전체 상태가 아니다. 문 상태, 비행 중 탄, 수류탄 위치·속도, 경로 탐색 진행, 세션 시계는 빠져 있다. 따라서 결과는
**"관측 필드에서"** 동일/불일치이고, 차이의 단위는 `step()` 호출 경계다(시나리오의 `step(180)`을 `step(1)` 180번으로 바꾸지 않았다).

### 9.2 변경 파일

| 파일 | 변경 | 이유 |
|---|---|---|
| `dist/js/dev/dev-api.js` (408줄) | `clock.drawEach(on = true)`(`:138`), `?manual-clock`(`:49`–`:52`), `note()`의 `__observe` 탭(`:77`–`:83`), `api.__observe` 선언(`:113`), `clock.manual(false)`가 `drawEach`를 끔(`:131`) | 명세 §1. 이 카드에서 고친 유일한 게임 소스다. `main.js`·`traversal`·기타 게임 코드는 수정하지 않았다. |
| `tools/headless/scenario-list.mjs` (396줄, 신규) | `scenarios` 객체, `scenarioMap(name)`, `scenarioExpression(fn)` | 명세 §2. 시나리오 표와 맵 선택 규칙(제재소 = `holtzman-field`, 나머지 `basement-map1`), 메서드 문법 → 함수 변환을 두 도구가 공유한다. |
| `tools/headless/scenarios.mjs` (417 → 37줄) | 위 모듈을 import해서 같은 순서·같은 출력·같은 종료 코드로 실행 | 명세 §2. 동작 변경 없음. `node tools/check.mjs --headless`의 시나리오 단계가 그대로 통과했다. |
| `tools/headless/step-equivalence.mjs` (268줄, 신규) | A1·A2·B1(+B2) 비교 도구 | 명세 §3. `openGame` 재사용, 문서 시작 `Math.random` 카운터 1회 등록, 페이지 안 단일 비동기 실행. |
| `docs/ENGINE_API.md` | 개발 API 3줄(`clock.drawEach`, `?manual-clock`, `__observe`) + 도구 2줄 | 명세 §1.4. |
| `AGENTS.md` | 새 시나리오를 추가하는 위치 1줄(`scenarios.mjs` → `scenario-list.mjs`) | 파일을 옮겨 기존 안내가 틀어졌다. |

도구의 파일 출력(`--out`)은 호출별 `frames`/`dt`/`rng`/`eventSeq`·첫 차이·실행별 `result`/`initial`/`final`/이벤트를 남기고,
호출마다의 `state()` 전문은 남기지 않는다(80 MB → 2.1 MB). 비교 자체는 메모리에서 전문으로 한다.

1차 리뷰 수정 라운드에서 고친 파일은 `tools/headless/step-equivalence.mjs` 하나다(231 → 268줄). `--only`는
`Object.hasOwn`으로 자체 속성만 인정하고(없는 이름은 종료 코드 2), B2는 비교가 하나라도 다르면 실행하며,
`judge()`는 B1=B2가 아닌 경우도 `path-mismatch`로 판정한다. 첫 차이는 공통 호출 구간을 먼저 비교하고,
이벤트 차이는 `eventSeq`로 호출 경계에 붙인다. 실행 제한 시간은 `navigate()`부터 평가까지 전체를 덮는다.

### 9.3 명령

명세 §4의 PowerShell 블록을 경로만 바꿔 한 번 실행했다(`C:/Users/Fleurdelys/Downloads/e1a-results/`를 먼저 만들었다).

```powershell
$failed = @()
function Step($name, [scriptblock]$cmd) {
  if ($script:failed.Count) { Write-Output "미실행: $name"; return }
  & $cmd
  if ($LASTEXITCODE -ne 0) { $script:failed += "$name ($LASTEXITCODE)" }
}
try {
  Step "dev build"        { node build.mjs --dev-api }
  Step "step-equivalence" { node tools/headless/step-equivalence.mjs --out C:/Users/Fleurdelys/Downloads/e1a-results/equivalence.json }
  Step "smoke"            { node tools/headless/smoke.mjs --out C:/Users/Fleurdelys/Downloads/e1a-results/smoke.json }
  Step "check --headless" { node tools/check.mjs --headless }
} finally {
  # 제품 빌드 + LF 정리: tools/check.mjs가 build.mjs 다음에 normalizeBuildOutputs를 실행한다(tools/check.mjs:32–40).
  node tools/check.mjs
  if ($LASTEXITCODE -ne 0) { $failed += "restore ($LASTEXITCODE)" }
}
if ($failed.Count) { Write-Output ("실패: " + ($failed -join ", ")); exit 1 } else { Write-Output "모두 통과" }
```

블록의 실제 결과: 종료 코드 **1**, 마지막 줄 `실패: step-equivalence (1)`.
`Step`이 앞선 실패 뒤의 단계를 건너뛰므로 **`smoke`와 `check --headless`는 블록 안에서 `미실행`으로 출력됐고 실행되지 않았다.**
`finally`의 `node tools/check.mjs`(제품 빌드 + LF 복원)는 통과했다. 그래서 기준선을 얻기 위해 남은 두 명령을 같은 순서로
따로 실행했다(§9.6). `check --headless`는 명세대로 한 번만 실행했다(블록에서는 건너뛰었으므로 총 1회).

| 실행 | 명령 | 시간 | 결과 |
|---|---|---|---|
| 1회차(블록 안) | `step-equivalence --out …/equivalence.json` | 306.4 s | 15 `initial-mismatch` + 1 `same`, 종료 코드 1 |
| 2회차(도구 파일 출력만 축소 후 재실행) | 같음, 같은 경로 | 314.6 s | **판정 동일**, 첫 차이의 적 index만 다름(§9.4) |
| 스모크 | `smoke.mjs --out …/smoke.json` | 151 s | 5맵 통과, `errors: []` |

두 번 돌린 이유: 1회차 산출물이 80 MB였고, `--out` 파일에 호출별 `state()` 전문을 넣을 이유가 없어 도구의 파일 기록만 줄인 뒤
같은 명령을 다시 실행했다(비교 로직·실행 순서·프레임 수는 그대로). 판정은 두 번 모두 같다.

### 9.4 시나리오별 판정

`--only` 없이 16개 전부. 실행 순서 A1 → A2 → B1. 이 표는 **수정 전 도구의 1회차** 결과다. 그때 B2 조건은
"A1=A2인데 B1이 다름"이어서 한 번도 성립하지 않아 **B2는 실행되지 않았다**. 수정 후에는 비교가 하나라도 다르면
(초기 스냅샷 차이 포함) B2를 실행하므로, 수정 라운드 재실행(§9.9)에서는 15개 모두 B2까지 돌았다.

| 시나리오 | 맵 | step 호출 | 판정 | 첫 차이 | A1 / A2 / B1 (초) |
|---|---|---|---|---|---|
| `grenade-static-cover` | basement-map1 | 1 | `initial-mismatch` | `initial.enemies[1].helmet` false → true (A2) | 7.7 / 4.3 / 4.5 |
| `grenade-door-cover` | basement-map1 | 3 | `initial-mismatch` | `initial.enemies[8].helmet` false → true (A2) | 4.9 / 4.7 / 5.3 |
| `grenade-fuse-frames` | basement-map1 | 157 | `initial-mismatch` | `initial.enemies[0].helmet` false → true (A2) | 6.2 / 6.2 / 7.2 |
| `medkit-timing` | basement-map1 | 2 | `initial-mismatch` | `initial.enemies[0].helmet` true → false (A2) | 5.1 / 4.8 / 6.0 |
| `quest-kill-credit` | basement-map1 | 13 | `initial-mismatch` | `initial.enemies[2].helmet` true → false (A2) | 5.2 / 5.0 / 6.2 |
| `tier-gear` | basement-map1 | 0 | `initial-mismatch` | `rngAtStart` 155099 → 155055 (A2) | 4.4 / 4.3 / 4.2 |
| `pistol-range-falloff` | basement-map1 | 45 | `initial-mismatch` | `initial.enemies[3].helmet` false → true (A2) | 6.5 / 6.7 / 14.4 |
| `gunshot-heard` | basement-map1 | 3 | `initial-mismatch` | `initial.enemies[7].helmet` true → false (A2) | 4.9 / 4.7 / 5.6 |
| `door-blocks-until-open` | basement-map1 | 1 | `initial-mismatch` | `initial.enemies[0].helmet` true → false (A2) | 4.5 / 4.5 / 5.0 |
| `reacquire-after-losing-sight` | basement-map1 | 390 | `initial-mismatch` | `rngAtStart` 155099 → 155055 (A2) | 8.3 / 8.2 / 11.3 |
| `turn-to-unseen-shooter` | basement-map1 | 94 | `initial-mismatch` | `initial.enemies[0].helmet` false → true (A2) | 5.7 / 5.6 / 6.5 |
| `ally-death-alerts` | basement-map1 | 302 | `initial-mismatch` | `initial.enemies[1].helmet` true → false (A2) | 7.5 / 7.6 / 10.4 |
| `corpse-yields-to-gunshot` | basement-map1 | 4 | `initial-mismatch` | `initial.enemies[2].helmet` true → false (A2) | 4.5 / 4.5 / 5.0 |
| `fires-at-retreating-player` | basement-map1 | 560 | `initial-mismatch` | `initial.enemies[1].helmet` false → true (A2) | 9.8 / 10.0 / 14.5 |
| `player-death` | basement-map1 | 1 | `initial-mismatch` | `initial.enemies[1].helmet` true → false (A2) | 4.4 / 4.3 / 4.4 |
| `holtzman-field` | sawmill | 1 | `same` | — | 12.6 / 7.9 / 7.8 |

요약: `same` 1, `initial-mismatch` 15, `noise` 0, `path-mismatch` 0, `error` 0, `scenario-failed` 0.
`tier-gear`는 `step()`을 부르지 않는 시나리오라 "no steps"로 표시되고, 그래도 반환값·최초/최종 상태·RNG·이벤트를 비교했다.

### 9.5 첫 차이와 원인 (증거)

차이는 **모두 첫 `step()` 이전**에 생긴다. 원인은 두 가지이고, 어느 쪽도 "렌더"가 아니다. A1과 A2(같은 경로) 사이에서도
재현되므로 실행 경로 차이로 단정하지 않는다.

**(1) 적 방어구(`helmet`) — 문서마다 새로 만드는 raid id가 gear 추첨의 seed다.**

- `dist/js/inventory/session/raid.js:39`: `id: globalThis.crypto?.randomUUID?.() || String(Date.now())`. raid id는 문서마다 새로 만든다.
  하네스는 `Math.random`만 시드 고정한다(`tools/headless/harness.mjs:80`–`:84`).
- `dist/js/ai/system.js:136`–`:138`: `const seed = (session?.raid?.id || "") + route.id;` →
  `tierRoll(seed + "helmet") < tier.helmet ? TIER_GEAR.helmetProtection : 0`.
- `dist/js/campaign/progression.js:13`–`:14`: `sawmill: { vest: 0, helmet: 0 }`, `"basement-map1": { vest: 1, helmet: 0.7 }`.
- `dist/js/ai/enemy.js:57`–`:60`: `gear.helmet`은 `profile.helmetProtection`에서 정해진다. 관측은 `dist/js/dev/dev-api.js:171`.
- 실측: 같은 빌드의 두 문서에서 raid id가 `eaf8a9d3-8855-4226-ba44-e7daf30c749a`, `b6419982-2116-4698-beab-ccfb58d29f3b`로
  달랐고 helmet 배열도 달랐다. 한 문서에서 `tierRoll(raidId + routeId + "helmet")`을 직접 계산해 관측값과 일치함을 확인했다:
  `basement-map1-patrol-0` 0.03444 → helmet true, `-patrol-1` 0.87731 → false, `-patrol-2` 0.70990 → false,
  `-patrol-3` 0.81213 → false, `-patrol-4` 0.59496 → true, `-patrol-5` 0.63639 → true (임계 0.7).
- 그래서 첫 차이의 적 index는 실행마다 달라진다(1회차 `grenade-static-cover` `enemies[5]`, 2회차 `enemies[1]`).
- 부수 증거: `quest-kill-credit`의 `step()` 호출 수는 A1/A2/B1이 **13/9/13**회로 갈렸다. 초기 gear가 시나리오 자체의 분기(사격 횟수)를
  바꿨다는 뜻이고, 초기 상태가 실제 입력이라는 뜻이다.
- `holtzman-field`만 `same`인 이유: `TIERS.sawmill`의 vest/helmet 확률이 0이라 raid id가 관측 상태에 닿지 않는다.
  이 시나리오의 A/B 비교는 유효하고, 관측 필드에서 같았다.

**(2) `rngAtStart` 44 차이 — 첫 `Grenades.update`의 폭발 셰이더 예열이 `Math.random`을 쓴다.**

- 관측: `tier-gear`·`reacquire-after-losing-sight`의 A1에서 155099, A2/B1에서 155055. 차이 44.
- 실측 스택(문서 시작 래퍼와 별개로 `ready()` 직후 2초간 `Math.random` 호출 스택을 기록):
  `Math.random ← generateUUID ← new Object3D ← new Scene ← ExplosionFX.warm ← Grenades.update ← Lifecycle.tick`.
- 소스: `dist/js/combat/grenades.js:384`–`:388`(첫 update에서 한 번 `fx.warm`), `dist/js/combat/explosion-fx.js:287`
  (`new THREE.Scene()` + 템플릿별 Mesh/Sprite, 실측 11개 Object3D). Three의 `Object3D` 생성은 `generateUUID`로
  `Math.random`을 4회 쓰므로 11 × 4 = 44다.
- 즉 `ready()`가 이 예열보다 먼저 끝날 수 있어, 스냅샷 시점의 호출 횟수가 실행마다 44만큼 달라진다. 1회차에는 이 차이가
  `tier-gear`에서 나타나지 않았다(둘 다 155055). 경합이지 고정 차이가 아니다.
- 이 44는 게임 코드의 `Math.random` 사이트가 아니라 three의 UUID 생성이다. 호출 횟수를 맞추려고 전역 시간을 고정하는
  해결은 쓰지 않았다(명세 §5).

### 9.6 기준선

| 검사 | 결과 | 시간 |
|---|---|---|
| `node tools/check.mjs --headless` (1회) | 통과, 종료 코드 0, `all checks passed` | 232 s |
| └ lint(free names·unused imports·file length) + 단위 테스트 13개 + 제품 빌드 | 통과. `engine-physics { west: 0.05, se: 2.05, ne: 3.05, wallMaxX: -10.54, impacts: 3 }`는 §5.1과 같다 | 약 5 s |
| └ production browser boundary | 통과 | 24.3 s |
| └ 헤드리스 시나리오 16개 | 통과(`all scenarios passed`) | 98.9 s |
| └ UI 간격 | 통과 | 36.9 s |
| └ 맵 지문 | 통과(변동 없음, `--save` 사용 안 함) | 65.8 s |
| └ 제품 빌드 복원 | 통과 | 0.7 s |
| 전 맵 스모크 5맵(`sawmill`, `railyard`, `clinic`, `harbor`, `basement-map1`) | 통과, 모든 맵 `errors: []` | 151 s |
| 블록 `finally`의 `node tools/check.mjs` | 통과(`all checks passed`) | — |
| `repeated literals` | 보고 전용: 반복 135쌍, 내보낸 상수를 가리는 리터럴 11개(이번 카드 이전부터) | 0.5 s |

스모크는 로딩·스크립트 오류가 없다는 뜻일 뿐이고 전투 결과의 성공을 뜻하지 않는다(명세 §4). 실제로 5맵 모두
`medkit.started: false`였고(`health` 50 유지) 이번 카드는 그 원인을 조사하지 않았다(§9.8).

블록 이후 `dist/` 5개 산출물은 `git hash-object` == `git rev-parse HEAD:<file>`로 **내용이 HEAD와 같고**, `dist/index.html`의
번들 쿼리는 `game.js?v=8d6e99f72276aca6`(§1과 같음)다. 작업 파일에 CRLF는 없다.

### 9.7 결과 JSON

- `C:/Users/Fleurdelys/Downloads/e1a-results/equivalence.json` (2.1 MB): 1회차 기준선. 시나리오별 `verdict`/`passed`/`steps`/`first`,
  실행별 `mode`·`map`·`elapsedMs`·`rngAtStart`·`rngFinal`·`result`·`initial`·`final`·`events`·호출별 카운터.
- `C:/Users/Fleurdelys/Downloads/e1a-results/equivalence-2.json`: 수정 라운드 재실행(§9.9). 같은 형식이며 B2 실행이 포함된다.
- `C:/Users/Fleurdelys/Downloads/e1a-results/smoke.json` (전 맵 스모크 `--out`).

### 9.8 실시간 성능 수치는 동일성 비교 대상이 아니다

위 표의 A1/A2/B1 초는 진행 보고용이고 판정에 쓰지 않는다. A1이 A2보다 느린 것은 브라우저 첫 문서의 셰이더 컴파일 등
준비 비용 때문이며, 같은 빌드에서도 흔들린다(계획 §9). 이 카드는 `state()`·이벤트·`Math.random` 횟수만 비교했다.
E1b가 중앙값·p95/p99로 따로 잰다.

### 9.9 수정 라운드 재실행 (`equivalence-2.json`)

1차 리뷰 5개 항목을 고친 뒤, 이번 라운드에서 요구한 세 명령만 다시 실행했다. `dist/js/dev/dev-api.js`와 게임 코드는
추가로 고치지 않았다.

| 순서 | 명령 | 종료 코드 | 시간 |
|---|---|---|---|
| 1 | `node build.mjs --dev-api` | 0 | — |
| 2 | `node tools/headless/step-equivalence.mjs --out C:/Users/Fleurdelys/Downloads/e1a-results/equivalence-2.json` | 1 | 403.4 s |
| 3 (finally) | `node tools/check.mjs` (제품 빌드 + LF 복원) | 0 | — |

종료 코드 1은 "모든 시나리오가 `same`은 아니다"라는 뜻이다(명세 §3). 3번은 2번이 실패해도 실행했고, 제품 빌드와
LF 복원은 통과했다. B2를 "비교가 하나라도 다르면" 실행하도록 고쳤으므로 `initial-mismatch` 15개도 B2까지 돌았다.

| 시나리오 | step 호출 A1/A2/B1/B2 | 판정 | 첫 차이 | A1/A2/B1/B2 (초) |
|---|---|---|---|---|
| `grenade-static-cover` | 1/1/1/1 | `initial-mismatch` | `initial.enemies[0].helmet` true → false (A2) | 7.5 / 4.2 / 4.4 / 4.3 |
| `grenade-door-cover` | 3/3/3/3 | `initial-mismatch` | `initial.enemies[0].helmet` true → false (A2) | 4.5 / 4.4 / 5.1 / 5.2 |
| `grenade-fuse-frames` | 157/157/157/157 | `initial-mismatch` | `initial.enemies[1].helmet` true → false (A2) | 6.1 / 6.1 / 7.2 / 7.0 |
| `medkit-timing` | 2/2/2/2 | `initial-mismatch` | `initial.enemies[0].helmet` true → false (A2) | 4.5 / 4.6 / 5.9 / 5.6 |
| `quest-kill-credit` | 13/13/13/9 | `initial-mismatch` | `initial.enemies[0].helmet` false → true (A2) | 4.2 / 4.1 / 5.4 / 4.9 |
| `tier-gear` | 0/0/0/0 | `initial-mismatch` | `initial.enemies[0].helmet` true → false (A2) | 3.5 / 3.6 / 3.6 / 3.5 |
| `pistol-range-falloff` | 45/45/45/45 | `initial-mismatch`, `scenario-failed` | `initial.enemies[0].helmet` false → true (A2) | 5.2 / 5.0 / 13.4 / 13.5 |
| `gunshot-heard` | 3/3/3/3 | `initial-mismatch` | `initial.enemies[0].helmet` true → false (A2) | 3.9 / 4.6 / 6.0 / 5.1 |
| `door-blocks-until-open` | 1/1/1/1 | `initial-mismatch` | `initial.enemies[1].helmet` false → true (A2) | 3.7 / 4.3 / 4.8 / 5.0 |
| `reacquire-after-losing-sight` | 390/390/390/390 | `initial-mismatch` | `initial.enemies[0].helmet` true → false (A2) | 8.2 / 8.3 / 11.3 / 11.2 |
| `turn-to-unseen-shooter` | 94/94/94/94 | `initial-mismatch` | `initial.enemies[1].helmet` false → true (A2) | 5.4 / 5.3 / 6.3 / 6.3 |
| `ally-death-alerts` | 302/302/302/302 | `initial-mismatch` | `initial.enemies[0].helmet` false → true (A2) | 7.5 / 7.3 / 10.3 / 10.3 |
| `corpse-yields-to-gunshot` | 4/4/4/4 | `initial-mismatch` | `initial.enemies[0].helmet` false → true (A2) | 4.5 / 4.4 / 5.1 / 5.1 |
| `fires-at-retreating-player` | 560/560/560/560 | `initial-mismatch` | `initial.enemies[1].helmet` true → false (A2) | 9.7 / 9.6 / 14.2 / 14.1 |
| `player-death` | 1/1/1/1 | `initial-mismatch` | `initial.enemies[0].helmet` false → true (A2) | 3.7 / 4.2 / 4.3 / 4.4 |
| `holtzman-field` | 1/1/1/— | `same` | — | 12.5 / 7.7 / 7.5 |

요약: `same` 1, `initial-mismatch` 15, `noise` 0, `path-mismatch` 0, `error` 0, `scenario-failed` 1.
2회차 `rngAtStart`는 `grenade-door-cover`·`corpse-yields-to-gunshot`에서 A1/A2/B1 = 155055, B2 = 155099로
44회 예열 경합이 재현됐다. `holtzman-field`는 A1/A2/B1 모두 183600이다. 첫 판정 차이는 표와 같다.

- `quest-kill-credit`은 A1/A2/B1이 13/13/13, B2만 9회였다. 초기 gear가 시나리오 분기(사격 횟수)를 바꾼다는
  증거가 실행마다 다시 나타난 것이다(1회차는 A1/A2/B1 = 13/9/13).
- `pistol-range-falloff`는 A2의 반환값이 `pass: false`였다. `loss`가 A1/B1/B2 `[9.8, 5.88, 0]`인데 A2만
  `[9.8, 8.4, 0]`이다. 같은 A 경로의 실행끼리 갈렸으므로 실행 경로 차이로 단정하지 않는다. 원인은 미확정이며,
  이 시나리오 하나 때문에 E1a는 `scenario-failed`로도 실패다.
- 초기 스냅샷 차이는 첫 `step()` 이전이라 `callIndex`/`cumulativeFrames`가 `null`이다. 1회차 기준선(§9.3–§9.8)은
  그대로 두고, 이번 실행을 별도 결과로 추가한다.

### 9.10 미검증 / 남은 일

1. **A 대 B 동일성 미판정** — 1회차와 수정 라운드 재실행 모두 15개 시나리오가 `initial-mismatch`에서 멈춰
   `noise`/`path-mismatch` 판정에 도달하지 못했다. `same` 1건(`holtzman-field`)은 유효한 A/B 비교다.
2. **B2 판정 경로** — 1회차에는 B2가 한 번도 실행되지 않았다. 수정 라운드에서는 15개 모두 B2까지 실행했고
   `error`는 없었다. 다만 모두 `initial-mismatch`라 실제 입력에서 B1≠B2에 따른 `path-mismatch`는 아직 나오지 않았다.
   합성 입력(A1=A2=B1≠B2)에서 `judge()`가 `path-mismatch`를 내는 것은 별도로 확인했다.
3. **원인 미확정 항목** — helmet 차이는 두 번 모두 관측했다. 44회 예열 경합도 두 번 모두 나타났다(수정 라운드의 두 시나리오에서
   B2 = 155099, A1/A2/B1 = 155055). `ready()` 시점의 예열 경합이 어느 프레임에서 끝나는지는 여전히 좌우하지 않았다.
   44라는 값과 1회차 스택이 그 증거의 전부다.
4. **스모크 `medkit.started: false`** — 5맵 모두. 이 카드는 게임 코드를 바꾸지 않았으므로 이번 변경과 무관할 가능성이 크지만,
   기준 HEAD와 직접 비교하지 않아 원인은 미확인이다.
5. **관측 범위** — `state()`에 없는 상태(문, 비행 중 탄, 수류탄, 경로 탐색 진행, 세션 시계)와 이벤트 종류 간 우선순위는
   비교하지 않았다. 한 `step(N)` 안에서 생겼다 사라진 상태 변화도 보이지 않는다.
6. **환경** — 헤드리스 Chrome + ANGLE D3D11 한 가지뿐이다. 다른 브라우저·GPU·`fpsCap` 설정은 재지 않았다.

다음 카드 후보(이 카드에서 고치지 않았다): (a) raid id를 테스트에서 고정하거나 `tierRoute`의 seed를 raid id가 아닌
저장된 값으로 두어 초기 상태를 재현 가능하게 만든다. (b) `ready()`가 첫 `Grenades.update`의 예열까지 기다리게 한다
(`grenades.js:384`). **두 원인을 모두 고쳐야** 15개 시나리오가 실제 A/B 비교 단계로 넘어간다. raid id만 고정하면
예열 RNG 경합이 남아 `rngAtStart`가 갈리고, 예열만 기다리면 helmet 차이가 남는다. 저장된 결과에서도 두 문제가
동시에 나타난다.

### 9.11 E1a-2 — 결정성 보완 (구현: GPT-6.1-Sol. 샌드박스 안 빌드 실패 기록은 아래 1–5에 이력으로 보존)

#### 1. 변경 파일과 이유

기준 HEAD `444330b502ba4ebfa195d4fd10327a0e397a2ee7`, 브랜치 `engine/e1a`.
착수 시 기존 E1a 변경(AGENTS, 개발 API, ENGINE_API, 이 문서, scenarios, 신규 scenario-list/step-equivalence,
dist 산출물 5개)을 유지했다. npm install, git add/commit/push, 삭제 명령, 기준선 갱신은 실행하지 않았다.

| 파일 | E1a-2 변경과 근거 |
|---|---|
| `tools/headless/harness.mjs:85` | seed에서 파생한 독립 상태로 문서마다 `crypto.randomUUID` 열 재시작. 소문자 v4/variant 형식. `Math.random`·`getRandomValues`·시간 함수는 추가 변경하지 않음. |
| `dist/js/dev/dev-api.js:122` | 기존 준비 조건에 `grenades.fxWarm`을 AND로 추가. 60초 제한과 100ms 폴링 유지. |
| `tools/headless/step-equivalence.mjs:103` | 각 실행의 이전/현재 eventSeq로 이벤트 구간을 잘라 호출 순서대로 상태·RNG와 함께 비교. `:136`에서 호출 후 잔여 이벤트/0-call도 비교하고 phase 기록. `:173`에서 B1≠B2는 `noise-b`. 콘솔에도 phase 표시. |
| `docs/ENGINE_API.md:255` | `ready()`가 기다리는 세 조건을 한 줄로 문서화. |
| `AGENTS.md:32` | 하네스의 Math.random/crypto.randomUUID 시드 고정을 안내. |
| `docs/engine-migration-status.md` | §9.9–9.10의 2회차 RNG 설명 정정 및 이 보고 추가. |

출격 ID는 `dist/js/inventory/session/raid.js:39`에서 생성하며 `dist/js/ai/system.js:135`–`:138`에서
장비 추첨 시드로 사용한다. 아이템/무기 ID 생성(`dist/js/inventory/items.js:20`,
`dist/js/combat/weapon-runtime.js:154`)과 구분한다. `state()`는 아이템 종류별 개수와 활성 무기 종류·잔탄을
반환한다(`dist/js/dev/dev-api.js:167`, `:172`). 무기는 primary→sidearm 순서로 Map에 넣는다
(`dist/js/combat/weapon-equipment.js:93`–`:96`, `:142`); UUID 정렬이 아니다.
`unlockedSave()`는 Node에서 페이지 스텁 등록 전에 만든다(`tools/headless/harness.mjs:79`–`:80`).
저장 아이템 ID까지 결정적으로 바뀐 것으로 해석하지 않는다. UUID 생성 자체가 Math.random을 소비하지 않는다는
뜻이며, 장비 변화 후 게임 분기의 난수 소비량이 같다는 뜻은 아니다.

#### 2. 예열 조사와 추가 조건

설치된 rg.exe로 `rg -n "Warm|warm\(" dist/js` 실행, sed로 구현과 호출부 확인.

| 대상 | 확인한 실행 순서/난수 소비 | ready 조건 |
|---|---|---|
| 폭발 셰이더 | `dist/js/combat/grenades.js:385`–`:387` 첫 update의 일회성 실행. `dist/js/combat/explosion-fx.js:286`–`:300`에서 Scene/Mesh/Sprite를 만들며 Three Object3D UUID가 Math.random을 소비한다. 기존 E1a 실측은 44회. 이번 브라우저 재측정은 미실행. | `fxWarm`만 추가 |
| 렌더 예열·최초 그리기 | `dist/js/main.js:312`–`:325`, `dist/js/core/raid-render-warmup.js:106`, `dist/js/game/vision-depth.js:238`. 준비 종료 전에 실행. | 기존 `!t.preparing`으로 대기 |
| 최초 물리 스텝 | `dist/js/engine/physics.js:41`의 생성자 내부 step 후 `dist/js/combat/grenades.js:95`에서 physics 대입, `:99`–`:100` ready가 참이 됨. | 기존 ready로 대기 |
| 초기 벙커 Butter 비동기 attach | `dist/js/main.js:230`에서 벙커 생성. `dist/js/actors/butter-appearance.js:18`–`:35`의 로딩/재질 생성 후 공유 Promise 해결, `:448`에서 등록한 attach가 clone(`:88`–`:90`)하며 객체 UUID 난수를 소비. 출격은 `dist/js/main.js:289`에서 같은 preload Promise를 기다린 뒤 Traversal 생성(`:294`). Promise 등록 순서상 살아 있는 초기 attach는 출격 생성보다 먼저 끝나고, 이미 dispose됐으면 `:87`에서 반환한다. 비동기 완료 시점이 초기 동기 생성과 어떻게 섞이는지는 이번 환경에서 실측하지 못함. | 추가하지 않음 |
| 최초 입력의 오디오 초기화 | `dist/js/audio/world-audio.js:65`–`:77`의 DOM pointerdown/keydown → init. `:87`–`:94`, `:169`의 버퍼가 난수 소비. `r.press()`는 Set만 수정(`dist/js/dev/dev-api.js:245`)하므로 이 DOM 경로를 타지 않음. UI 검사는 `tools/headless/ui-spacing.mjs:32`에서 실제 DOM keydown을 보냄. | 추가하지 않음 |

`dt=0`도 최초 AI 판단을 한다(`dist/js/ai/enemy.js:176`–`:186`). 경로 탐색은 실제 시간 예산을 쓴다
(`dist/js/ai/system.js:384` → `dist/js/ai/scheduling.js:17`). 추가 프레임이나 시간 스텁을 넣지 않았다.
manual-clock 비교는 `tools/headless/step-equivalence.mjs:189`의 URL로 시작해 대기 중 dt=0만 돈다.
일반 시나리오/UI의 ready 이후 수동 시계 전환과 결과는 별도이며 이번에 실측하지 못했다.

합성 검증 코드는 저장소 밖 Temp에만 작성했다. 실제 비교 함수를 추출해 실행한 결과:

| 합성 사례 | 실제 첫 차이 |
|---|---|
| A 이벤트 없음, B call 1 이벤트 | callIndex 1, cumulativeFrames 1, events.length 0→1 |
| call 1 이벤트 차이 + call 3 상태 차이 | callIndex 1, cumulativeFrames 1, events.length 0→1 |
| 같은 이벤트가 A call 1 / B call 2 | callIndex 1, cumulativeFrames 1, events.length 1→0 |
| 마지막 호출 후 추가 이벤트 | phase `after-last-call`, 마지막 callIndex 3, cumulativeFrames 3 |
| step 0회 이벤트 차이 | phase `0-call`, callIndex 0, cumulativeFrames 0 |

A1=A2=B1≠B2 → `noise-b`, A1=A2≠B1=B2 → `path-mismatch`도 통과했다.
UUID는 실제 하네스 스크립트를 추출한 **Node VM 보조 검사만** 통과했다: 동일 seed/reset 열 일치,
1,000개 중복 없음, v4 형식, UUID 호출 전후 Math.random 호출 0회, UUID를 끼운/끼우지 않은 첫 난수 20개 일치.
명세의 **페이지 안 UUID 검증은 미실행**이다.

#### 3. 시나리오별 판정

개발 빌드 실패로 step-equivalence 단계 자체가 미실행이다. `—`는 호출 수 0이 아니라 측정하지 못했다는 뜻이다.
`equivalence-3.json`은 이번 실행에서 생성하지 못했다. 기존 결과를 이번 결과로 재사용하지 않았다.

| 시나리오 | A1/A2/B1/B2 step 호출 수 | 판정 | 첫 차이 |
|---|---|---|---|
| grenade-static-cover | —/—/—/— | 미실행 | 미측정 |
| grenade-door-cover | —/—/—/— | 미실행 | 미측정 |
| grenade-fuse-frames | —/—/—/— | 미실행 | 미측정 |
| medkit-timing | —/—/—/— | 미실행 | 미측정 |
| quest-kill-credit | —/—/—/— | 미실행 | 미측정 |
| tier-gear | —/—/—/— | 미실행 | 미측정 |
| pistol-range-falloff | —/—/—/— | 미실행 | 미측정 |
| gunshot-heard | —/—/—/— | 미실행 | 미측정 |
| door-blocks-until-open | —/—/—/— | 미실행 | 미측정 |
| reacquire-after-losing-sight | —/—/—/— | 미실행 | 미측정 |
| turn-to-unseen-shooter | —/—/—/— | 미실행 | 미측정 |
| ally-death-alerts | —/—/—/— | 미실행 | 미측정 |
| corpse-yields-to-gunshot | —/—/—/— | 미실행 | 미측정 |
| fires-at-retreating-player | —/—/—/— | 미실행 | 미측정 |
| player-death | —/—/—/— | 미실행 | 미측정 |
| holtzman-field | —/—/—/— | 미실행 | 미측정 |

#### 4. PowerShell 검증과 check --headless 결과

명세에서 블록을 그대로 추출해 `powershell -NoProfile -Command`에서 실행했다.
처음 .ps1 직접 호출은 실행 정책으로 거부돼 검증 명령이 실행되지 않았다. 이어 같은 블록 텍스트를
`Invoke-Expression`으로 실행했다(Chrome 실행 방식·샌드박스 변경 없음).

| 단계 | 결과 | 시간 |
|---|---|---|
| dev build | 실패(1) | 별도 계측 없음 |
| step-equivalence | 미실행 | — |
| check --headless 전체 및 시나리오/UI/맵 지문 | 미실행 | — |
| finally: 일반 check — free names / unused imports / file length | 통과 | 0.3 / 0.2 / 0.1초 |
| repeated literals | 보고 전용, 11개 상수 가림·135쌍 | 0.5초 |
| 단위 테스트 12개 | 통과(세션 골든 55단계 포함) | 각각 0.1–0.9초 |
| security-config.test.mjs | 실패, 내부 빌드의 동일 접근 오류 | 0.2초 |
| 제품 빌드 복원 | 실패, 동일 접근 오류 | 0.1초 |

블록 전체 도구 측정 4.14초, 종료 코드 1. 마지막 출력 `실패: dev build (1), restore (1)`.
esbuild가 `build.mjs:39`의 build 호출에서 낸 원문:

```text
X [ERROR] Cannot read directory "../..": Access is denied.
X [ERROR] Could not resolve "./dist/js/main.js"
Error: Build failed with 2 errors:
error: Cannot read directory "../..": Access is denied.
error: Could not resolve "./dist/js/main.js"
```

스택은 `C:\Users\Fleurdelys\Downloads\REEDLINE\node_modules\esbuild\lib\main.js:1467:15`를 가리킨다.
Chrome 시작 단계에 도달하지 않았으므로 Chrome 실행 실패를 관측했다고 주장하지 않는다. 환경 우회나 설치는 하지 않았다.
빌드는 bundle 이전에 라이선스/CSS를 쓴다(`build.mjs:30`, `:38`). 기존 산출물 변경을 유지했고 제품 번들 재생성/복원 성공은 주장하지 않는다.

`git diff --check`: 종료 코드 0, 공백 오류 없음(LF→CRLF Git 경고만 있음).
`git status --short`: M = AGENTS.md, dist/REEDLINE.html, dist/THIRD_PARTY_LICENSES.txt, dist/game.js,
dist/index.html, dist/js/dev/dev-api.js, dist/style.css, docs/ENGINE_API.md, docs/engine-migration-status.md,
tools/headless/harness.mjs, tools/headless/scenarios.mjs;
?? = tools/headless/scenario-list.mjs, tools/headless/step-equivalence.mjs. 삭제 항목 없음.

#### 5. 미검증 항목

페이지 안 UUID 검증, 16개 시나리오의 시작 상태·A/B 동일성·pass, 고정 장비에 따른 상시 실패 여부,
ready 후 예열 예외의 실제 브라우저 오류 수집, dt=0 초기 판단/경로 탐색의 잔여 노이즈,
production browser boundary·UI 간격·맵 지문·제품 빌드 복원은 검증하지 못했다.
E1a-2 수용 완료로 판정하지 않는다. 접근 가능한 환경에서 동일 PowerShell 블록과 페이지 UUID 검증을 실행해야 한다.

### 9.12 E1a-2 실측 결과와 E1a 종료 판단 (Claude, 2026-10-30)

검증 블록은 Codex 샌드박스 밖에서 Claude가 실행했다(`C:/Users/Fleurdelys/Downloads/e1a-results/e1a2-verify.log`, `equivalence-3.json`).

- 개발 빌드는 통과했다. step-equivalence는 종료 코드 1이었다. `check --headless`는 블록 규칙에 따라 미실행했다. finally의 `tools/check.mjs`(제품 빌드 복원)는 통과했다.
- 모든 실행이 `pass === true`였고, `initial-mismatch`는 0건이었다. UUID 고정과 `fxWarm` 대기로 출발 상태 차이가 사라졌다.
- 판정: **same 11, noise 4, noise-b 1, path-mismatch 0.**

| 시나리오 | 판정 | 첫 차이 |
|---|---|---|
| grenade-fuse-frames | noise | A2 call 24(누적 24) rng 155115 → 155119 |
| quest-kill-credit | noise | A2 call 11(누적 175) 명중 거리 0.355 → 0.238 |
| pistol-range-falloff | noise | A2 call 6(누적 209) 명중 거리 4.903 → 4.904 |
| reacquire-after-losing-sight | noise | A2 call 146(누적 146) 적 z 32.480 → 32.417 |
| ally-death-alerts | noise-b | B2 call 159(누적 237) 적 x −15.990 → −16.016 |
| 나머지 11개 | same | — |

**E1a 결론**

- 비교가 가능했던 11개 시나리오에서 A(중간 렌더 없는 연속 실행)와 B(9c44247 이전, 매 걸음 프레임)는 관측 필드가 같았다.
- 실행 경로 차이의 증거는 없다.
- 남은 5개는 같은 경로끼리도 갈라진다. 따라서 A/B 판정이 불가능하며, 이것을 `step()` 변경의 영향으로 보지 않는다.

**알려진 비결정성 (원인 후보, 미확정 — GPT-6-Astra 리뷰 근거)**

1. 수류탄 조준점 표시를 실제 시간으로 끝낸다(`dist/js/combat/grenades.js:284`). 표시가 끝나면 탄약 UI가 난수를 4회 소비한다(`dist/js/combat/aim-rig-draw.js:50`, `:201`). 관측된 차이 4와 일치한다.
2. 경로 탐색이 실제 시간 예산을 쓴다(`dist/js/ai/scheduling.js:17`, `dist/js/game/navigation.js:178`). 이 경로를 `dist/js/ai/route-follower.js:105`가 소비하며, 적 좌표 차이의 후보다.
3. 무기 자세 보간이 실제 시간을 쓰고(`dist/js/actors/courier.js:117`), 그 자세의 총구 좌표로 발사한다(`dist/js/combat/combat-system.js:153`). 명중 거리 차이의 후보다.

이 원인들은 추적하지 않고 기록만 한다(사용자, 2026-10-30). 게임 동작 문제가 아니라 테스트 재현성 문제이고, 원인이 모두 게임 코드에 있다. 리팩터링 카드에서 trace 단위 동일성이 실제로 필요해지면 그때 별도 카드로 다룬다.

**하지 않은 것**

- 페이지 안 UUID 재탐색 검증: Node VM 검사만 했다.
- 위 원인의 호출 스택 확정.
- 이번 변경 후의 `check --headless`: E1a-1 기준선(통과)은 유지된다. 하네스 변경 이후 결과는 다음 커밋 전 검사에서 확인한다.

## 10. E2 — 세션 저장소 분리 (2026-10-30)

브랜치 `engine/e2`, HEAD `f221bdc6bdf2a5019489d9f001d834bb8372d1f2`,
착수 시 작업 트리는 깨끗했다. 리뷰 통과한 `e2-spec.md` 범위만 구현했다.

변경 파일:

- `dist/js/inventory/session.js`: 동기 storage·slot 주입, 브라우저 전역 제거.
- `dist/js/main.js`: browserStorage와 `Number(startupQuery.get("slot"))` 전달.
  `stripDevelopmentQuery`의 삭제 목록에는 slot이 없으므로 기존 URL 판정과 같다.
- `dist/js/platform/browser-storage.js`, `memory-storage.js`: 호출 시 접근하는
  브라우저 어댑터와 Map 기반 메모리 저장소.
- `dist/js/engine/contracts/storage.js`, `docs/engine-contracts.md`: SyncStorage와
  확인된 세션 규약·소유권·실패 계약.
- `tools/tests/progression.test.mjs`, `session-regression.test.mjs`,
  `tools/headless/harness.mjs`: 세션용 브라우저 전역 흉내 제거. ephemeral 인자는 유지.
- `tools/tests/session-storage.test.mjs`, `architecture-boundaries.test.mjs`:
  저장 계약 사례와 직접·간접 import 경계 검사. 검사기 fixture는 만들지 않았다.
- `docs/ENGINE_API.md`, 이 문서: 생성자와 어댑터 API·이식 결과 기록.

보존: SAVE_KEY, 슬롯 키 3개, 오류 문구 3개, 기존 try 범위, 손상 저장 보존,
ephemeral 무읽기·무쓰기, save boolean, 저장 형식, 골든, 동작·밸런스·이름.
기존 파일별 CRLF/LF를 유지했다. 새 소스와 변경 소스는 모두 500줄 이하다.

검증 결과 (각 명령 개별 실행, 모두 종료 코드 0):

- `node tools/tests/session-storage.test.mjs`: 통과.
- `node tools/tests/architecture-boundaries.test.mjs`: 30개 도달 파일, 예외 1개, 통과.
- `node tools/tests/progression.test.mjs`: 13개 의뢰 통과.
- `node tools/tests/session-regression.test.mjs`: 55단계 통과, golden 변경 없음.
- `node tools/tests/content-pack.test.mjs`: 18개 아이템·8개 적 통과.

`git diff --check`와 `node tools/lint/file-length.mjs`도 통과했다.
session.js와 session/의 localStorage/location/URLSearchParams 참조는 0건이다.
rg가 설치되어 있지 않아 Node 파일 검색으로 확인했다.

남은 환경 의존: `content/pack.js`의 import 시 URL·localStorage 선택은
경계 검사에서 이 파일의 브라우저 전역만 면제한다(제거 카드 E8 미션/콘텐츠).
아이템·출격 ID의 crypto/Date.now/Math.random과 임무 제출의 Date 사용도 유지한다.
브라우저 저장소 구현 자체는 localStorage를 사용한다.

사용자 지시로 build/check/check --headless는 실행하지 않았다.
빌드 산출물 갱신과 브라우저·실제 GPU 검증은 Claude의 샌드박스 밖 실행이 남았다.
커밋과 golden --write는 실행하지 않았다. 명세와 다르게 구현한 점은 없다.

## 11. E3a — 플레이어 피해 계산 분리 (2026-10-30)

브랜치 `engine/e3a`, 착수 시 작업 트리는 깨끗했다. `e3a-spec.md` 범위만 구현했다.

- `simulation/player-damage.js`: resolveProtection을 재사용하는 순수 계산.
- `combat/vitals.js`: 기존 조기 반환·장비 접근·효과 적용을 유지하고 계산만 위임.
  profile은 기존 위치에서 계산한다. 장비 getter와 damageGuard의 조건·순서를
  바꾸지 않기 위해 미리 상태를 읽지 않는다. 난수는 호출 시 전역을 읽는 함수로 주입한다.
- `engine/contracts/hit.js`, `docs/engine-contracts.md`, `docs/ENGINE_API.md`:
  입력·결과, raw/damage/healthLoss, 난수와 효과 소유권을 기록했다.
- `tools/tests/player-damage.test.mjs`: 직접 계산 18건과 Vitals 연결·호출 순서 검증.
  `architecture-boundaries.test.mjs`: 계산·계약 모듈을 경계 검사에 등록했다.

개별 실행 결과: player-damage, architecture-boundaries(32개 파일·예외 1개),
bleed, hits-to-kill, holtzman 테스트 모두 통과(종료 코드 0).
새 테스트 최초 실행에서는 테스트용 상태 복사가 장비 getter를 호출해 실패했다.
속성 기술자와 체력을 비교하도록 고친 뒤 재실행하여 통과했다.

피해 반환값·밸런스·출혈 조건·장비/profile/guard 접근 조건·효과 순서를 유지했다.
기존 파일의 CRLF/LF를 보존했다. 새 소스·테스트와 수정 소스는 500줄 이하다.
이 진행 문서는 착수 전부터 758줄이었다. 명세 밖 분할·포맷 변경 금지에 따라
기존 구조를 유지하고 E3a 절만 추가하여 문서 자체의 500줄 제한은 충족하지 못한다.

사용자 지시대로 build/check, 커밋, golden --write는 실행하지 않았다.
Claude 외부 검증(커밋 전): 옛/새 hurt 입력 격자 217,728건 차이 0(호출 순서 포함),
check --headless 통과, 결정적 추적 6개 동일, 전 맵 스모크는 시간 잡음 외 동일. 순수 결과의 출혈 정보는 명시된 6개 반환 필드인
rollsBleed/bleedChance로 제공하며 성공 추첨은 Vitals에 남겼다.

## 12. E3b — 적 피해 계산 분리 (2026-10-30)

브랜치 `engine/e3b`, 착수 시 작업 트리는 깨끗했다. 리뷰 통과한 `e3b-spec.md`
범위만 구현했다.

- `simulation/enemy-damage.js`: resolveProtection만 import하는 순수 계산.
  입력 값 복사본을 변경하지 않고 `{ durability, wear, damage, health }`를 반환한다.
  일반 적은 체력으로 피해를 자르고, immortal은 전체 피해와 체력 하한 1을 유지한다.
- `ai/enemy-state.js`: ITEMS 조회와 takeDamage 시그니처·반환값을 유지하고
  계산만 위임했다. gear 내구도 → sinceHurt → health → immortal의 dps.total →
  dps.idle 쓰기 순서를 유지했다. armorless는 gear를 읽거나 쓰지 않는다.
- `engine/contracts/hit.js`, `docs/engine-contracts.md`, `docs/ENGINE_API.md`:
  적 입력·결과와 플레이어 정책과의 차이를 기록했다.
- `tools/tests/enemy-damage.test.mjs`: 순수 계산 9건, 실제 takeDamage 연결 34건.
  `architecture-boundaries.test.mjs`의 ROOTS에 적 계산 모듈을 추가했다.

명세 §4의 개별 검증 결과(모두 종료 코드 0):

- enemy-damage: 무방어·방어 1/2/3등급·마모 상한·overkill·immortal 통과.
  입력 불변성, 머리/몸 장비 선택, armorless 장비 무접근, 상태 쓰기 순서와
  반환값, dps 유무 및 기본 인자 연결을 확인했다.
- architecture-boundaries: 33개 도달 파일, 기존 예외 1개, 통과.
- hits-to-kill, holtzman: 통과.

`enemy-state.js`는 전역 흉내 없이 Node에서 직접 import 가능했다.
연결 사례도 같은 Node 환경에서 실제 enemyStateMethods.takeDamage를 call로 실행했다.
남은 환경 의존성: `inventory/items.js` → `content/pack.js`는 import 시
globalThis.location·localStorage를 조회한다. 기존 optional 접근과 try로 Node에서
로드되며, 이를 제거한 것으로 주장하지 않는다.

기존 파일의 CRLF/LF를 유지했고 새 파일은 LF다. 이 진행 문서는 기존 초과 파일
예외이며 나머지 변경 파일은 500줄 이하다. 플레이어 계산·공통 helper·damage.js·
피드백·AI 통지·밸런스는 변경하지 않았다.

Claude 외부 검증: 옛/새 takeDamage 입력 격자 80,640건에서 차이가 하나 나왔다.
durability 필드가 없는 장비(저장 복원 `session/save.js:130`,
`raid-inventory-save.js:55`에서 가능)가 옛 코드는 NaN, 순수 결과는 0이었다.
그래서 순수 함수가 `wear`도 돌려주고, takeDamage는 옛 식
`max(0, gear.durability − wear)`로 장비 자신의 필드에 쓴다. 회귀 테스트를 추가했고
재대조 차이는 0이다. check --headless 통과, 결정적 추적 6개 동일(번들 줄번호만 다름),
전 맵 스모크는 시간 잡음 외 동일(`discToAim` 0.03은 같은 빌드 두 번 실행에서도 흔들림).

## 13. E3c — 피해 연출 분리 (2026-10-30)

브랜치 `engine/e3c`, 착수 시 작업 트리는 깨끗했다. 리뷰 통과한 `e3c-spec.md`
범위만 구현했다.

- `combat/damage-presentation.js`: playerHurt·enemyHit·confirm의 기존 연출을
  같은 조건·순서로 동기 실행한다. 생성자는 combat 참조만 저장한다.
- `combat/damage.js`: 선택적 presentation을 주입받고 규칙 호출 사이의
  원래 자리에서 연출을 위임한다. apply·deal과 호출부는 유지한다.
- `combat/combat-system.js`: DamagePipeline(this, new DamagePresentation(this))로
  조립한다. feedback보다 먼저 생성되지만 생성자는 feedback을 읽지 않으며,
  연출 메서드를 호출할 때만 읽는다. 새 테스트도 빈 combat으로 생성한 뒤
  의존성을 붙이고 실제 연출 메서드를 호출하여 확인했다.
- 계약·API 문서에 값 데이터, 과도기 참조와 E6c 제거 조건, E6a에서 끊을
  자세·총구와 hurtKick·카메라·조준 결합, 동기 호출과 난수 순서를 기록했다.
- 경계 검사 ROOTS에 damage.js를 추가했다. 속성 접근은 검사기가 잡지 못하므로
  feedback·hud·hitFrom·playAction 없는 combat으로 규칙 전용 테스트를 보완했다.

개별 테스트 6개 모두 통과(종료 코드 0): damage-pipeline,
architecture-boundaries(34개 파일·기존 예외 1개), hits-to-kill, holtzman,
player-damage(순수 18건과 Vitals 연결), enemy-damage(순수 9건과 연결 34건).
새 테스트는 실제 DamagePresentation의 플레이어 조건·인자·confirm과
규칙 호출 순서, 중복 처치도 검증한다. 다중 타격은 feedbackHits 직접 구성이
아니라 실제 applyImpact로 집계·deathCredits를 채워 commitContacts를 호출했다.
여러 펠릿의 1회 집계·처치, 같은 프레임 두 샷의 치명타 귀속, 시체 재타격을 확인했다.

남은 연출 직접 호출은 shot-resolution.js의 엄폐물 피격 feedback.mark/flash
(`contact`, 기존 101–106줄)와 finishFriendlyImpact의 feedback.flash다.
이 카드에서는 호출부를 바꾸지 않으며 E6에서 정리한다.

수정한 JS는 LF로 정리했다(AGENTS.md). 진행 문서의 기존 초과 예외를 제외한
변경 파일은 500줄 이하다. 명세와 다른 구현은 없다.

Claude 외부 검증: 옛/새 DamagePipeline 입력 격자 512건(대상·피해·머리·armorless·
from·killed·marker·source·shield)에서 호출 순서·인자·난수 횟수 차이 0. 결정적
headless 시나리오 6개의 난수열·피해/규칙 호출 열이 E3a 기준과 같다(연출 메서드
호출 기록만 추가). check --headless 통과, 전 맵 스모크는 시간 잡음 외 동일.

## 14. R3 조사 · L3 · L4 (2026-10-30)

**R3 조사(변경은 E6b 뒤).** 제재소에서 렌더 시 `updateMatrixWorld`는 프레임당
1.1–1.5 ms였다. 맵 루트가 0.66–1.13 ms(노드 1,266개 중 자동 갱신 650개),
보이는 적이 0.1–0.43 ms, 플레이어가 0.10–0.14 ms, 숨겨진 FX 그룹 약 20개가 약 0.15 ms다.
판정 앵커가 아닌 후보는 동결 뒤 붙은 외곽선 InstancedMesh 53개, 움직이지 않는
지붕 그룹, 숨겨진 FX 그룹 생략이다. 예상 절감은 0.3–0.5 ms(추정)다. 적·플레이어
액터는 S1에서 판정 포즈 소유권을 정한 뒤 다룬다.

**L3 미채택.** 자산을 인라인 대신 별도 파일로 내는 시제품은 배포 JS가 8.3 MB에서
5.9 MB와 자산 3.9 MB로 나뉘었다. domInteractive는 3.0–3.8 s 대 3.0–3.1 s로
잡음 범위였다. 이득이 확인되지 않아 채택하지 않았다.

**L4.** 개발 API의 `?raid=<맵>`은 벙커 대신 그 맵을 미리 띄우고, beginRaid가
기존 미리보기 재사용 경로(`reusedPreview`)로 맵을 한 번만 만든다. 출격이 거부되면
(아직 맵을 만들기 전) 벙커와 출격 모드가 모두 없을 때만 벙커로 들어간 뒤 창고 안내를
띄운다. 출시 경로는 거부 시점에 항상 벙커가 있어 바뀌지 않는다.
- 측정(headless 실제 GPU, 3회): sawmill 8.9–9.4 s → 7.2–7.3 s,
  basement-map1 5.8–5.9 s → 3.3–3.5 s.
- 개발 경로 한정 차이: 벙커 생성의 `Math.random` 소비가 빠져 난수열이 밀린다.
  아이리스가 배달부가 아닌 기본 위치에서 닫힌다. 개발 시나리오는 벙커 → 출격 전환을
  거치지 않는다(출시 경로와 `?dev` 벙커 출격 버튼으로만 남음).
- 기존 문제(범위 밖, 출시 포함): 맵을 만든 뒤 출격 준비가 예외로 실패하면 벙커가
  이미 없어 창고를 닫은 뒤 조작할 화면이 없다. 준비 중 pagehide·컨텍스트 손실 취소도
  개발 `?raid=`에서는 같은 상태가 된다.
- 검증: 강제 거부 빌드로 벙커 복귀·안내·Esc 뒤 조작을 확인했다. check --headless,
  전 맵 스모크.

## 15. E4 — 물리 핸들 분리 (2026-10-30)

브랜치 `engine/e4`, 시작 시 작업 트리는 깨끗했다. 리뷰 통과한 `e4-spec.md`의
워커 범위만 구현했다. Rapier body·collider는 PhysicsWorld 내부 기록에 두고,
`addBall`은 `Object.freeze({})`를 반환한다. `handles` Map이 핸들 → 기록을,
`bodies` Set과 `contacts` Map이 같은 기록을 보관한다.

| 접근자·변경자 | 계약 |
|---|---|
| `position(handle)` | 새 일반 `{x,y,z}`, 월드 미터·Y-up |
| `rotation(handle)` | 새 일반 `{x,y,z,w}`, 단위 쿼터니언 |
| `velocity(handle)` / `angularVelocity(handle)` | 새 일반 `{x,y,z}` |
| `setVelocity(handle, v)` / `setAngularVelocity(handle, w)` | 호출 중 x/y/z만 읽고 보관하지 않음, 기존 wake=true 유지 |
| `impacts(handle)` | 시작 접촉 누적 수 |
| `onImpact(handle, fn)` | 슬롯 하나 교체, null 해제, 인자는 동일한 불투명 핸들 |
| `remove(handle)` | 반복·외부 월드 핸들 제거는 무시, 리스너 해제 |
| `dispose()` | 기록·리스너 비움, 이후 사용은 미정의 |

제거·외부 월드 핸들로 조회·변경·등록하면 `Error("unknown physics handle")`다.
각 충돌 기록의 카운트 증가·리스너 호출 직전에 소유 여부를 다시 확인한다.
첫 콜백이 상대를 제거한 경우 상대 카운트를 늘리거나 콜백을 부르지 않는 것이
기존과의 유일한 의도한 동작 차이다. 수류탄 리스너는 제거하지 않으므로 그 경로는 같다.

`combat/grenades.js`는 위 API만 사용한다. 착지 프레임의 velocity 조회 2회를
포함한 조회·변경 순서와 횟수, setLinvel/setAngvel의 true, 물리값·중력·스텝·
addBall 인자와 이벤트 순서를 유지했다. 리스너 인자는 테스트에서 strictEqual로
확인했고 수류탄은 기존처럼 closure의 handle을 사용한다.

경계 ROOTS에 `engine/physics.js`, `engine/contracts/physics.js`를 추가했다.
`IMPORT_ALLOWED`는 physics.js의 정확한 `@dimforge/rapier3d-compat`만 허용한다.
three와 다른 파일·패키지의 Rapier import는 금지하며 미사용·미도달 예외도 실패한다.
기존 REEDLINE_JS 주입으로 임시 가짜 소스 트리를 실제 검사기에 전달하여 허용,
다른 파일 금지, three 금지, 다른 @dimforge 패키지 금지, 미사용 예외를 시험했다.

개별 Node 테스트 모두 통과(종료 코드 0):

- `engine-physics`: 기존 지형 높이 0.05/2.05/3.05, 벽 최대 X -10.54와 접촉 3회.
  기존 값·허용 오차 유지. 새 계약은 반환 복사와 시뮬레이션 불변, 입력 비보관,
  setter 반영, 리스너 인자·교체·해제, 제거·콜백 중 제거, 외부 월드 격리를 검증한다.
- `architecture-boundaries`: 실제 소스 36개 파일·기존 전역 예외 1개와 가짜 트리 사례 통과.
- tools/tests의 Node 테스트에 수류탄 모듈을 import하는 파일은 없었다.

테스트 전용 내부 검사는 dispose 뒤 `handles.size`, `bodies.size`, `contacts.size`가
모두 0인지 확인하고, dispose 전 확보한 기록들의 `listener === null`도 확인한다.
콜백 중 제거 시험도 제거 직전 기록을 확보해 impacts가 0인 채인지 확인한다.

남은 의존성: Rapier import는 어댑터 내부에 유지한다. 수류탄의 THREE 메시·보간과
오디오·AI·시간 의존성은 그대로다. 캐릭터 이동(E5)은 변경하지 않았다.
수정한 JS/MJS는 LF이고 변경 파일은 이 기존 초과 진행 문서를 제외하고 500줄 이하다.
명세와 다른 구현은 없다. 사용자 지시대로 build/check, git commit, golden --write는
실행하지 않았다. 명세 §4의 Claude 담당 비트 동등성·열리는 문·실제 투척 추적·
6개 시나리오·반복 출격 리소스·헤드리스/스모크 비교는 이번 워커 검증에 포함하지 않았다.

Claude 외부 검증: 옛/새 PhysicsWorld Node 비교(지형·벽·여는 문·속도 편집·제거,
979행) 비트 단위 차이 0. 실제 투척 headless 추적(manual-clock, 지하실 벽·바닥 튐,
제재소 여는 문)의 스텝별 위치·회전·속도·각속도·impacts·clink·소리·폭발·피해 차이 0.
시나리오 6개는 L4 기준과 같다(첫 실행에서 corpse 시나리오 끝에 실시간 난수 8개가 더
붙었고 재실행 2회는 같았다). check --headless 통과, 스모크는 시간 잡음 외 동일.

반복 출격 리소스(지하실, 출격 → 수류탄 3발 → 재출격 5회, GC 뒤): 변경 전후 추세가
같다. **기존 누수**가 있다. 재출격마다 JS 힙 약 +32 MB, 텍스처 약 +80개가 쌓인다
(66 → 229 MB, 137 → 548개). 지오메트리·프로그램 수는 안정적이다. E4와 무관하며
별도 카드로 원인을 찾는다.

## 16. E5 — 플레이어 기본 걷기 위치 분리 (2026-10-30)

브랜치 engine/e5, 착수 시 작업 트리는 깨끗했다. 리뷰 통과한 e5-spec.md의
워커 범위를 구현했다. PlayerMotion이 일반 position을 소유하고 PlayerController가
변경 직후 #mirror로 기존 root.position Vector3에 동기 반영한다.
걷기의 곱셈 순서·resolveMove 인자·수평 거리 식과 입력 소비 위치를 유지했다.
WorldQuery/resolveMove와 적 이동 계산은 변경하지 않았다.

수동 쓰기 감사(명세 §1의 8곳):

| 기존 쓰기 경로 | 변경 후 |
|---|---|
| player-controller 스폰 | motion 생성 후 controller.place → #mirror |
| player-controller 걷기 | motion.walk 바로 다음 줄 #mirror |
| dodge-roll 이동 | p.place(next.x,next.y,next.z), 계산은 기존 그대로 |
| player-death 무클립 보정 | player.place(x,floor + 0.43,z) |
| ai/system 플레이어 분리 | this.player.place(playerPoint...), p는 읽기 별칭 유지 |
| dev-api player.teleport | t.player.place(spot...) |
| raid-inventory-save 복원 | mode.player.place(p...), 자세 복원 전 동기화 |
| map-editor 재생 재구축 | player.place(p...), yaw 적용 전 동기화 |

남은 의존성: root.position 읽기 약 100곳, 속도·스태미나·경로·조준 방향은
controller에 남는다. 구르기 이동 계산과 적 위치 소유·쓰기도 기존 위치에 남는다.
readMoveCommand는 isDown만 읽고 Space/KeyC/Escape 소비는 옮기지 않았다.
FlatSpace는 시험·예제 전용이고 게임에 연결하지 않았다.

개별 워커 테스트 모두 통과(종료 코드 0): space-contract(FlatSpace·실제
WorldQuery 각각 공통 사례 6묶음), player-motion(직선·충돌·place·인자·이동 명령),
architecture-boundaries(41개 도달 파일, 기존 예외 1개 및 fixture),
engine-physics(기존 물리값과 핸들 계약), hits-to-kill.
WorldQuery는 new THREE.Group(), 평평한 height와 colliders로 Node에서 직접
생성 가능하며 브라우저 전역 흉내를 넣지 않았다.

쓰기 검색과 감사: dist/js 전체 root.position 직접 쓰기 후보와 §1 경로의
위치 별칭·변경 호출을 확인했다. 플레이어 쓰기는 player-controller의 #mirror
한 곳만 남았다. 다른 검색 결과는 적·무기·효과·월드 모델의 위치 쓰기다.
정적 검색은 별칭과 임의 메서드를 모두 증명하지 못하므로 전용 정규식 검사를
추가하지 않았다. 소유권 증거는 위 수동 감사와 명세 §4의 외부 실행 중 감시다.
외부 감시는 새 빌드의 player.root.position x/y/z 접근자와 변경 메서드를
가로채 #mirror 밖 호출 스택을 기록(목표 0건)하고 매 스텝 motion과 비교한다.
이번 워커에서는 실행 중 감시와 E4/E5 비트 동등성을 실행·확정하지 않았다.

수정 JS/MJS는 LF, 이 기존 초과 문서를 제외한 변경 파일은 500줄 이하다.
사용자 지시대로 build/check, git commit, golden --write는 실행하지 않았다.
명세와 다른 구현은 없다. §4 Claude 담당 headless 위치·입력 소비 추적,
실행 중 쓰기 감시, 사망·복원·편집기 경로, 시나리오 6개와 전 맵 스모크 비교는
외부 검증으로 남는다. 빌드 산출물도 갱신하지 않았다.

추가 확인: git diff --check, file-length, 수정 파일의 unused-imports는 통과했다.
수정 JS/MJS의 CR 문자도 0건이다. free-names는 player-controller.js의
`this.#mirror()` 호출을 `mirror` 미정의 이름으로 오인하여 종료 코드 1이었다.
명세가 요구한 비공개 메서드를 유지하고 검사기 수정은 범위 밖이므로 하지 않았다.

Claude 후속 기록(워커 이후 변경): (a) `tools/lint/free-names.mjs`가 비공개 메서드
`#mirror`를 미정의 이름으로 오인해 `#` 뒤 이름을 건너뛰게 했다. (b)
`tools/headless/smoke.mjs:64`가 플레이어를 `root.position.set`으로 옮기고 있었다.
거울 규칙 때문에 다음 걷기 갱신에서 되돌아가 접촉 시험이 무력화되어
(`playerHurt` true → false) `player.place`로 바꿨다. 다른 도구·테스트에 직접 쓰기는 없다.

Claude 외부 검증: 이동 추적(manual-clock, 지하실: 걷기·대각·벽 미끄러짐·달리기·
앉기·구르기 중/쿨다운 재입력·동시 입력·짧은 탭·가방·경로 이동과 취소·적에게 밀림·
순간이동·구르기 중 저장/복원·무클립 사망)이 E4 대비 811행 비트 단위 차이 0. 비교는
dt > 0 갱신과 실제로 키를 소비한 consume 호출만 쓴다(수동 시계에서도 평가 호출 사이
rAF가 dt = 0 갱신을 비결정적 횟수로 돌린다). 실행 중 쓰기 감시(root.position 접근자)에서
`#mirror` 밖 쓰기 0, 거울 불일치 0. 편집기(`?map=basement-map1`) 플레이 → 편집 → 플레이
재구축 뒤 위치 유지. 시나리오 6개 E4와 동일. check --headless 통과. 스모크(수정 후)는
시간 잡음 외 동일.

## 17. S1 — 판정 포즈 데이터 분리 (2026-10-30)

브랜치 engine/s1, 착수 시 작업 트리는 깨끗했다. 리뷰 통과 s1-spec.md의
워커 범위를 구현했다. 모델이 소유하는 hitPose 원천에서 숫자 행렬·치수를
복사하고 hit-volumes 계산부는 장면 그래프 대신 그 데이터만 읽는다.
계약·소유권·수명은 engine-contracts.md §판정 포즈와 hit-pose.js에 명시했다.

| 조회 지점 | 시점과 갱신 |
|---|---|
| aim-rig.refreshHeadTargets (combat-actions, combat-system) | 빠른 거부 후 headOnly 필터를 통과한 볼륨마다 ancestry 갱신 |
| aim-rig.sampleTarget (조준 갱신·HUD·수류탄·개발 API·발사 조준) | 기존 조회 자리에서 볼륨마다 ancestry 갱신 |
| enemy-fire-shot.friendlyInLine (enemy-fire 발사 게이트) | npc.includeNpcs=false로 제품에서는 조회 전 반환; 정책 유지 |
| projectile-flight → intersectFlightActor → prepareFlightVolumes | 빠른 거부 통과 뒤 틱 첫 조회에서 노드별 1회 + 볼륨별 1회 갱신 |

Object3D.getWorldScale은 updateWorldMatrix(true,false) 후 matrixWorld.decompose를
호출한다. 원천에 같은 갱신을 유지하고 복사 행렬에 같은 decompose를 적용한다.
Node 시험에서 회전 부모·비균일·음수 스케일의 scale 성분과 탄도 역행렬이
기존 getWorldScale 계산과 정확히 같았다. 앵커별 첫 볼륨 표는 생성 때 고정하며
소스 전수 검색에서 hitVolumes를 생성 뒤 교체·추가·삭제하는 경로는 없었다.

createCourier() 기본 외형을 Node에서 브라우저 전역 흉내 없이 생성·dispose했다.
이동·회전·duck·flinch 뒤 행렬 갱신, 공유 앵커 행렬 일치, origin/out 값 복사,
가짜 숫자 원천의 명중·빗나감·headOnly·padding·빠른 거부를 확인했다.
호출 열 검사에서 대상·인자·순서를 포함한 ancestry 갱신은 기존 패턴과 같고
틱 재조회·빠른 거부 시 추가 호출은 0이었다. 플레이어 두 구 판정은 변경하지 않았다.

개별 워커 테스트 종료 코드 0: hit-pose, architecture-boundaries(42개 도달
파일·기존 예외 1개와 fixture), hits-to-kill, holtzman. 기존 tools/tests에는
hit-volumes 직접 사용 테스트가 없었다. free-names 전체 검사도 통과했다.

남은 의존성은 Three 수학과 조회 시점의 지연 갱신이다. 계약 파일만 경계
ROOTS에 넣고 three를 import하는 계산부는 넣지 않았다. R3는 현재 갱신 지점을
지켜야 하며 E6b에서 수학을 대체하고 캡처 시점을 틱의 정해진 지점으로 옮길지
검증해야 한다. friendlyInLine의 제품 미실행 상태도 그대로다.

명세와 다른 구현은 없다. 사용자 지시대로 build/check, git commit,
golden --write는 실행하지 않았으며 빌드 산출물도 갱신하지 않았다.
§4 Claude 담당의 E5 대비 독립 객체 Node 격자 비트 비교·headless 피해/난수
및 매 프레임 조준 추적·전 맵 스모크·프레임 시간 측정은 워커 검증에 포함하지 않았다.

Claude 외부 검증: 옛/새 판정 경로 Node 격자 36,000건(courier·varyag·scarecrow 볼륨,
무작위 root 위치·yaw·rotation.z·duck·flinch·crouch, 회전 부모·비균일·음수 스케일,
padding 0/0.08, headOnly, maxDistance, normalOut 재사용, 탄도의 같은 틱 재조회·틱 안
변환 변경·다음 틱, 빈 볼륨; 광선 명중 2,523건·탄도 명중 21,606건)에서 결과(법선 `-0`
구분) 차이 0, `updateWorldMatrix` 호출 열(노드·인자) 차이 0. 옛/새는 따로 만든 같은
초기 객체에서 돌렸다. headless 조준 탐침(지하실, 적 3명 이동 중 매 3스텝 5개 조준점의
sampleTarget·headTargets, 머리 판정 141건)이 E5와 같다(사격 구간은 기준 빌드에서도
실시간 프레임 난수가 섞여 비교에서 뺐다). 시나리오 6개 E5와 동일, check --headless
통과, 스모크 시간 잡음 외 동일. 프레임 시간은 채택 조건이 아니며 잡음 범위였다.

## 18. E6a — 무기 기계 상태와 총구 입력 (2026-10-30)

브랜치 engine/e6a, 착수 시 작업 트리는 깨끗했다. 리뷰 통과 e6a-spec.md의
워커 범위를 구현했다. 규칙 본문·밸런스·저장 형식은 변경하지 않았다.

| 책임 | 소유·시점 |
|---|---|
| 규칙·인스턴스 생성 | simulation/weapon-rules.js; 기존 runtime import는 재수출로 유지 |
| 발사·탄약·재장전·handling·캐시 | simulation/weapon-cycle.js의 WeaponCycle |
| 모델 반동·ADS·재장전 연출 | WeaponRuntime.update: tick 성공 뒤 기존 본문 |
| magazine·reloadPose 취소 복구 | cycle의 동기 onCancelReload 훅, 기존 세 내부 경로 공통 |
| 발사된 사격의 총구 | WeaponRuntime.fire: onSound → 행렬 갱신 → 총구 샘플 → onShot |
| 플레이어·적 총구 소유 | 플레이어는 기존 combat.muzzle에 copy, 적은 clone |
| 저장·복원 | 기존 여섯 clock 필드 읽기와 Object.assign을 접근자로 cycle에 전달 |

runtime은 cooldown, reloadRemaining, reloadDuration, reloading, reloadTo,
reloadTotal, reloadAmmoKind, shotAge, dryAge, triggerPressed, reloadScale,
kick, shake, ruleKey, effectiveRules, handling, handlingKey를 읽기/쓰기 접근자로
노출한다. 기존 actorMode/free/onSound도 접근자로 유지하며 rules/dry는 getter다.
instance/model/onShot/aimShare/home/homeRotation/magHome은 runtime에 남는다.

탄종 변경 시 tick은 false를 반환해 kick 감쇠·모델 연출을 건너뛴다.
산탄 재장전 중 발사에서는 취소 복구가 random·shot 소리·행렬 갱신보다 앞서고,
재장전 완료에서는 탄 이동·reload-seat 뒤 복구한다. 각 내부 취소 훅 1회를
모델 없는 Node 테스트로 확인했다. 난수는 기존 흔들림 자리에서 1회 소비한다.

경계 ROOTS에 weapon-cycle을 등록했다. rules·handling·mods·ammunition·condition은
Three·DOM import를 끌어오지 않는다. 세션의 간접 import가 runtime에 도달하므로
총구 scratch는 모델의 Vector3를 clone하여 새 Three import 없이 소유한다.
createWeaponInstance는 기존 globalThis.crypto?.randomUUID?.() 및 Math.random
대체 ID 경로를 그대로 유지한다. import 시 crypto를 호출하지 않는다.

| 남은 결합 | 후속·범위 |
|---|---|
| sampleBaseAim·sampleShotDirection | E6b 워커 분리 완료(§19), 외부 동일성 검증 대기; 산포 난수 유지 |
| hurtKick → 카메라 → 조준 | E6b 시점 계약 기록 완료(§19), 외부 동일성 검증 대기 |
| enemy-fire-shot.clearLane 총구 | E6b 명시 좌표 laneClear 분리 완료(§19), 기존 샘플 시점 유지 |
| friendlyInLine 총구 | npc.includeNpcs=false로 제품 미실행 |
| aim-rig HUD·enemy-fire warning 총구 | 연출 |
| 자세·손 추적·반동 → 총구 위치 | 어댑터가 기존 시점에 샘플, 좌표 생성의 결합 유지 |

개별 워커 테스트 통과: weapon-cycle, architecture-boundaries(44개 도달 파일,
기존 예외 1개 및 fixture), hits-to-kill, holtzman, damage-pipeline,
content-pack, enemy-damage, player-damage, progression, session-regression(55단계),
session-storage. free-names 전체 검사 통과. golden은 갱신하지 않았다.

명세와 다른 구현은 없다. 사용자 지시대로 build/check, git commit은 실행하지
않고 빌드 산출물도 갱신하지 않았다. §4 Claude 담당의 옛/새 runtime 고정 사례·
독립 객체 Node 격자·실제 GPU headless 사격/피해/전역 난수 추적·저장 복원·
시나리오·전 맵 스모크 검증은 이번 워커 검증에 포함하지 않았다.

Claude 외부 검증: 옛/새 WeaponRuntime Node 격자 480건(권총·소총·산탄총, player/npc,
free, 장전·탄 교체·빈 탄창·내구도 0, 프레임 시간 변화)에서 상태·소리·난수 호출 열과
총구 좌표 차이 0. 옛/새는 따로 만든 같은 초기 객체에서 돌렸다. headless 사격 추적
(manual-clock, 전역 난수 포함)이 S1과 같다. 시나리오 6개의 피해·난수 열은 같고, 차이는
난수 호출자 이름(`WeaponRuntime.fire` → `WeaponCycle`)뿐이다. 스모크는 discToAim 잡음
외 동일. weapon-cycle 테스트는 발사 프레임 열 `[0,8,17,25,34,42,51]`로
쿨다운 이월을 검증한다.

check --headless 중 `pistol-range-falloff`가 S1 빌드에서도 약 절반 확률로 실패했다.
12 m 사격이 확산으로 머리에 맞으면 몸통 4.9 대신 8.4가 기록되어 `mid < near*0.7`을
넘는다. 시나리오가 머리 명중(`events` hit.head)을 측정에서 빼고 다시 쏘도록 고쳤다
(수정 후 8회 연속 통과). 게임 코드는 바꾸지 않았다.

## 19. E6b — 사격 공간·조준 입력·적 사선 총구 (2026-10-30)

브랜치 engine/e6b, 착수 시 작업 트리는 깨끗했다. e6b-spec.md 워커 범위를
구현했다. ShotResolution이 동결 ShotSpace를 만들고 ProjectileFlight와 공유한다.
어댑터는 호출 시점의 위임 대상을 읽고 인자·옵션·결과·차단물 참조를 유지한다.

| 조회 지점 | 변경·보존 |
|---|---|
| queryMuzzleObstruction | space.traceProjectile 정적 → 동적 두 번, skip 생성 유지 |
| flight.cacheStatic | traceProjectile → NPC coverBlock → staticRevision; staticRecord 참조 보관 |
| flight.advance | staticRevision 비교 → 필요 시 재캐시 → 동적 traceProjectile → 명중 시 coverProtects |
| clearLane | target 검증 → 모델 없음 반환 → 총구 샘플 → chest → laneClear |
| laneClear(chest,muzzle,target) | space.lineClear 두 구간 && 단락 평가 |
| 플레이어 shoot | shield.open → muzzle.copy → captureShotAim → prepareShot; 이후 캡처 point·headCritical 사용 |

§2.2 독립성 근거: sampleTarget(false)는 카메라 광선·평면·cover.rayHit·적
판정 포즈를 읽고 sight·nextShotId를 읽지 않는다. sampleBaseAim의 보정은 반환
벡터만 바꾼다. prepareShot은 shooter.root.position·총구·규칙과 공간 차단을 읽고
카메라·적 앵커를 읽지 않는다. 제품 네 무기 모두 handling이며 displayedRadius는
handling 동기화·산포값만 읽어 카메라·앵커 갱신이 없다. 따라서 두 호출보다 앞으로
옮긴 sampleBaseAim과 refreshHeadTargets 사이 및 뒤에 기존 행렬 갱신 호출이
끼어들지 않는다. intersectActor/HitPoseSource의 갱신 본문·호출 지점은 그대로다.
hurtKick·cameraKick·updateCamera, 난수 소비 코드는 변경하지 않았다.
사격 N은 N의 추적·줌과 N−1 끝 cameraOffset을 사용하고 N의 피격은 N+1부터
반영하는 계약을 engine-contracts.md에 기록했다. 실제 호출 열 동등성은 외부 검증 대기다.

§1.1 표 밖 추가 감사에서 이번 범위의 탄도·명중 공간 조회는 발견하지 못했다.
확인된 나머지 조회는 아래에 남긴다.

| 남은 결합 | 후속·범위 |
|---|---|
| finishEnemyDeath의 ai.world.floorAt | 사망 처리 E6c |
| contact의 cover.damage | 상태 변경, 이번 범위 밖 |
| sampleTarget의 cover.rayHit | 화면 조준 어댑터 |
| 비 handling 두 분기 | 제품 미실행; 단발은 화면 원판 샘플로 카메라를 읽음 |
| HUD·수류탄·dev의 sampleTarget, kick·shake·aim.shot·displayedRadius | 기존 화면·연출·다른 시스템 |
| enemy-fire.js 근접 sight, AI 시야 | 이번 범위 밖 |
| friendlyInLine 총구 | npc.includeNpcs=false, 제품 미실행 |
| 총구·판정 앵커의 지연 행렬 갱신 | R3 변경은 현재 갱신 지점을 지켜야 함 |

Node 스텁 구성: §2.4의 모든 필수 항목을 구성할 수 있었다. 새 shot-space 시험은
다섯 메서드의 생성 후 대상 교체·인자/옵션/결과 동일성, 동결을 검증했다.
실제 ProjectileFlight를 최소 combat·가짜 ShotSpace와 실행해 정적 벽 t/거리,
revision 재캐시, 더 가까운 문, 플레이어 두 구 실제 접촉 뒤 엄폐 보호,
NPC coverBlock 우선 정지와 조회 순서를 검증했다. laneClear 단락 평가도 통과했다.
추가 AimRig 직접 import 시험은 draw → grenades → flame.png 때문에 Node 기본
로더에서 ERR_UNKNOWN_FILE_EXTENSION으로 실패해 제거했다. 이는 필수 스텁
항목이 아니며 조준의 실제 캡처/행렬/난수 동등성은 명세의 외부 검증으로 남긴다.

개별 워커 테스트 종료 코드 0: shot-space, architecture-boundaries(46개 도달 파일,
기존 예외 1개 및 fixture), weapon-cycle, hits-to-kill, holtzman, hit-pose,
damage-pipeline, session-regression(55단계). 기존 Node 테스트 전수 검색에서
flight/shot-resolution을 직접 사용하는 기존 시험은 damage-pipeline이었다.
golden을 갱신하지 않았다.
추가 검증: queryMuzzleObstruction의 정적/동적 조회 순서·skip·가까운 문 선택도
shot-space에서 통과했다. 수정 소스 free-names·unused-imports 및 git diff --check
통과. 수정 JS/MJS의 CR은 0개이고 최대 길이는 combat-system.js 474줄이다.

명세와 다른 구현은 없다. 수정 JS/MJS는 LF이고 500줄 이하,
combat-system.js는 기존 줄 수를 유지했다. build·check·git commit을 실행하지
않았고 빌드 산출물은 갱신하지 않았다. §4 Claude 담당 E6a 대비 실제 GPU
공간/조준/행렬/피해/난수 추적, 동일 틱 피격·발사와 다음 틱 발사, 시나리오 6개,
fire 추적, check --headless와 전 맵 스모크는 이번 워커 검증에 포함하지 않았다.

Claude 외부 검증(E6a 8ff859f 기준, manual-clock 지하실). 적 셋이 쏘는 동안 플레이어가
매 틱 입력(`requestSingleFire`)으로 쏘는 추적이다. 쿨다운 0·탄창 가득은 시험용이고
양쪽 빌드에 같게 넣었다. 자세 애니메이션의 실시간 잡음을 없애려고 총구를 몸 기준
고정점으로 넣었다. 결과: 공간 조회 8,271건(traceProjectile·clear·enemyShotBlock·
protects의 인자·결과), prepareShot·펠릿·피해, 기준 조준점 300건, 사격 300건의
camera.position·cameraOffset·hurtKick, 난수 11,067개가 모두 같다(기준끼리 같은 허용치
0.1, 실제 차이 0). 몸통 조준을 늘린 변형에서 shoot 안 updateWorldMatrix 호출 17건
(노드·인자·순서)도 같다. 차이는 명세대로 기준 조준점 샘플이 prepareShot 앞으로 온
순서뿐이다. 피격 틱의 발사 5건에서 hurtKick은 그 틱 값인데 cameraOffset에는 아직
들어가지 않았다. 다음 틱 사격의 offset에는 들어갔다(§1.3 시점 확인).
시나리오 6개 추적 차이 0, fire 추적 492건·난수 차이 0, check --headless 통과, 전 맵 스모크는 discToAim 잡음 외 동일.

주의: dev `reedline.fire()`는 틱 밖에서 `runtime.fire()`를 바로 부른다. 그래서
flight.advance보다 먼저 쏘고, 틱 순서를 보는 검증에는 입력 경로를 써야 한다.

## 20. R3 — 맵 보호 가지·외곽선 local 합성 동결 (2026-10-30)

### 변경 파일과 구현

- `dist/js/core/static-world.js`: 보호 가지의 일반 Group/Mesh local 동결,
  보호 루트 liveMatrix 표식, world 갱신 유지. interactive/기타 프로토타입은
  가지 전체를 보존한다. 기존 동결 직전 갱신 호출은 그대로다.
- `dist/js/core/static-batch.js`, `dist/js/core/shadow-cache.js`: 고정 판별에
  조상 liveMatrix를 포함하여 기존 보호 가지의 배치·캐시 제외를 유지한다.
- `dist/js/game/world-query.js`, `dist/js/world/map-animations.js`: local 쓰기
  직후 직접 합성. 문 world 갱신 호출의 위치·인자·호출 열은 그대로다.
- `dist/js/actors/outline.js`: attachOutlines twin의 local 자동 합성만 끈다.
- `tools/tests/static-matrices.test.mjs`: 공개 compileStaticWorld 경로로 동결,
  자식 world 전파, interactive/특수 타입 가지, wheel/beacon/rain, twin 검증.
  테스트용 export를 추가하지 않았다.
- `docs/engine-contracts.md`, `docs/ENGINE_API.md`, `docs/engine-plan-v2.md`,
  이 문서: 행렬 소유 계약·사용법·R3 진행 상태·워커 검증 기록.

### 변환 쓰기 감사표

아래 경로는 `dist/js/` 기준이다. position/rotation/quaternion/scale,
lookAt/applyMatrix4와 attach 및 변환 보조 메서드를 소스 전체에서 검색하고
컴파일 이후 맵 객체 쓰기인지 호출 경로를 확인했다. 생성 단계의 월드 제작
함수 쓰기는 최종 동결 전이므로 변경하지 않았다.

| 파일:줄 | 대상·호출 경로 | 조치/보존 근거 |
|---|---|---|
| game/world-query.js:435–450 | poseLeaf의 slide/hinge-z/일반 swing 문 | :449 updateMatrix 추가 후 기존 world 갱신. pushSwing 시험 포즈/복구도 같은 경로 |
| inventory/raid-inventory-save.js:145–155 | 저장한 open/progress 복원 | 직접 TRS 쓰기 없음. updateDoors(0) → updateDoor → poseLeaf로 합성 |
| world/map-animations.js:5–7 | beacon y/wheel z 회전 | 회전 직후 updateMatrix 추가. 다음 world 갱신이 전파 |
| world/map-animations.js:8–15, world/clinic-hospital.js:281–298 | rain instanceMatrix | InstancedMesh는 동결 제외. 인스턴스 버퍼만 쓰므로 변경 없음 |
| campaign/mission-runtime.js:66–116 | 수리 다리 | 기존 debris 숨김 및 새 box 생성만. 기존 동결 객체의 TRS 쓰기 없음. 새 자식은 자동 갱신 유지 |
| combat/cover.js:85 | 파괴 엄폐물 | visible만 변경하므로 합성 불필요 |
| game/traversal.js:52–55,414 | 보급품 가지 부착/제거 | add/remove만, TRS 쓰기 없음. 보호 가지 world는 계속 갱신 |
| game/visibility.js:49–126 및 방 표시 경로, world/geometry/buildings.js:304 등 | 건물/지붕 | 런타임은 표시만 변경. roof.position 등 생성 쓰기는 컴파일 전 |
| game/map-editor.js:55–64,100,243; editor/map-document.js:44,185 | 맵 편집 | JSON 변경마다 createBasement로 새 맵 생성 후 동결. lines는 별도 오버레이. 플레이어는 대상 밖 |
| game/shelter-zone.js:111–133 | 총기 상자/투척 총기 | 컴파일 후 새 모델을 map.root에 추가. 동결된 맵 메시를 변형하지 않음 |
| core/static-world.js:217; world/map-basement.js:78–85; world/sawmill-districts.js:128–129 | attach로 부모 변경 | 컴파일 전. Three attach의 기존 합성과 반올림을 유지 |
| core/shadow-cache.js:54,64–70 | 고정 캐스터 attach, 지붕/보급품 그림자 사본 | 기존 attach와 copy.updateMatrix 유지. 보호 원본은 liveMatrix로 제외되며 사본은 별도 생성 |
| actors/outline.js:192–206 | twin 생성·부착 | 항등 local의 자동 합성만 끔(:202). 런타임 twin TRS 쓰기 없음. 옵션은 visible만 변경 |
| dev/dev-api.js:184–207,267–269; game/graves.js:163–169,234; game/light-showcase.js:53,111–143 | 개발 조작, 무덤, 조명 | 액터/새 모델/scene 별도 루트. 동결된 맵 객체 TRS 쓰기 없음 |
| combat/grenades.js:395–401,448; combat/fire.js:39; combat/explosion-fx.js:324 등 | 수류탄/불/효과 | 컴파일 후 생성 객체. 이번 맵 동결 대상 밖 |

### matrixAutoUpdate / matrixWorldAutoUpdate 읽기 전수 감사표

프로젝트 소스의 모든 읽기를 검색했다. 나머지 검색 결과는 플래그 쓰기이며
고정 판별을 추가로 수행하지 않는다.

| 파일:줄 | 읽기의 뜻 | 조치/동일성 근거 |
|---|---|---|
| core/static-batch.js:34 | 조상 고정 여부 | liveMatrix 추가. 기존 정적 노드/배치는 표식이 없어서 종전 판별 유지. 보호 가지는 표식으로 종전 제외 유지 |
| core/shadow-cache.js:45 | 캐시 캐스터의 조상 고정 여부 | 같은 규칙. 보호 원본 제외 유지. 사본은 새 Mesh이며 표식 없고 종전 플래그/visible 유지 |
| core/static-log-piles.js:41 | 작성한 통나무의 기본 플래그 적격성 | batchAuthoredLogPiles는 finalizeStaticMatrices보다 먼저 실행. R3 표식/동결 이전이므로 결과 불변 |
| core/rigid-visual-cache.js:35 | 강체 액터 조각의 world 갱신 지원 조건 | 액터 외형 생성 경로만 사용. 맵 동결 대상이 아니므로 불변 |
| core/rigid-visual-cache.js:51 | 합성이 필요한 local인지 | 고정 판별이 아닌 현재 local 합성 가드. 같은 액터 외형 생성 경로로 불변 |
| actors/courier-appearance.js:192 | 이미 동결된 장비 local 중복 합성 생략 | 액터 장비 생성 전용. 맵 보호 가지 및 이후 부착 twin과 무관하여 불변 |
| game/vision-depth.js:314,339,372 | 전용 depth scene의 world 자동 갱신 저장/복구 | 맵의 고정성 판별이 아님. 기존 값을 그대로 복구하여 불변 |
| core/renderer.js 전체 | 행렬 자동 플래그를 읽는 지점 없음 | 실제 scene 갱신 래퍼·숨긴 액터 처리 그대로. 다른 renderer 관련 검색 결과도 카메라/프록시 플래그 쓰기 |

### 87노드 그룹·기타 프로토타입

이름 없는 87노드 그룹은 `world/sawmill-yard.js:153–155`에서 등록하는
waterWheel이다. `world/geometry/structures.js:100–139` 생성 함수를 Node에서
실행하고 실제 attachOutlines를 붙여 확인했다. 원본은 Group 1 + Mesh 43 =
44노드(테두리 2, 살 24, 날개 16, 축 1)이고 twin 43개를 더하면 87노드다.
이 수치는 노드 수 확인이며 렌더 성능 측정이 아니다.

rain은 정확한 Group/Mesh 프로토타입이 아닌 InstancedMesh다. 가지 전체를
건드리지 않고 기존 instanceMatrix 업데이트를 유지한다. SkinnedMesh,
BatchedMesh, Sprite, Light, Object3D 및 사용자 하위 클래스도 동일하게
가지 전체를 제외한다. attachOutlines가 만드는 InstancedMesh/SkinnedMesh
twin에는 명세대로 local 합성만 끄며 world 자동 갱신은 유지한다.
sd-toon hull·holtzman은 변경하지 않았다.

### 워커 검증

다음 명령을 각각 독립 Node 프로세스로 실행했으며 전부 종료 코드 0이다.

| 개별 명령 (`node tools/tests/…`) | 결과 |
|---|---|
| static-matrices.test.mjs | compileStaticWorld 동결 규칙·부모 이동 전파·애니메이션·실제 outline factory 통과 |
| architecture-boundaries.test.mjs | 도달 파일 46개·기존 예외 1개 및 fixture 통과 |
| hit-pose.test.mjs | numeric query·Node courier·판정 앵커 갱신 trace·flight cache 통과 |
| shot-space.test.mjs | 위임·flight·revision·문·엄폐·NPC lane 통과 |
| session-regression.test.mjs | 기존 golden 55단계 통과, 갱신 없음 |
| engine-collision.test.mjs | 실제 지하실 문 닫힘/열림 ray·sweep·이동 통과 |
| engine-physics.test.mjs | 실제 지하실 바닥·벽·충돌 및 핸들 계약 통과 |
| map-document-limits.test.mjs | 맵 문서 제한 통과 |
| map-photo.test.mjs | 맵 사진 방향·좌표·행 뒤집기 통과 |
| space-contract.test.mjs | FlatSpace/WorldQuery 공간 계약 통과 |
| tags.test.mjs | 맵·문 태그 통과 |

`finalizeStaticMatrices` 비공개 상태를 유지하고 공개 compileStaticWorld를
통해 요청된 작은 맵 fixture 검증이 가능했다. 수정 JS/MJS는 LF이며 500줄
이하(최대 world-query.js 500줄). static-world.js의 기존 혼합 줄바꿈도 LF로
정리되어 일반 diff에는 줄바꿈 정리가 함께 보인다.
추가 검증: 수정 소스 free-names·unused-imports와 git diff --check 통과.

### 명세 차이·외부 검증 대기

명세와 다른 구현은 없다. build·check·git commit은 실행하지 않았으며
빌드 산출물과 golden은 쓰지 않았다. 작업 시작 시 이미 수정된
`dist/game.js`, `dist/REEDLINE.html`, `dist/index.html`은 보존했다.

§4 Claude 담당 E6b 기준 실제 렌더 직후 local/world 비트 동일성 추적,
배치·그림자 캐스터 이름 경로/개수 집합 비교, 시나리오 6개·fire 추적,
check --headless·전 맵 스모크 및 실제 GPU 행렬 갱신 시간 전후 측정은
워커 범위 밖이므로 실행하지 않았다. 이번 결과만으로 렌더 동일성이나
성능 개선 수치를 확정하지 않는다. §14 수치는 기존 조사 기록이다.

### Claude 추가 변경과 외부 검증

워커 구현만으로는 렌더 시간이 줄지 않았다(제재소 맵 루트 0.65–0.69 ms 그대로).
메인 Scene이 `matrixAutoUpdate`라서 매 프레임 합성되고 `force=true`로 맵 루트 전체를
강제 갱신했기 때문이다(맵 루트 호출 프레임당 1회, 매번 force). 그래서 두 가지를
추가했다.
- `core/renderer.js`: `this.scene.matrixAutoUpdate = false`. Scene 변환을 쓰는 곳은 없다.
- `actors/outline.js`: twin에 `matrixWorldNeedsUpdate = true`를 단다. 강제 갱신이
  없으면 동결된 맵 메시 아래 twin의 첫 world가 계산되지 않는다.

직접 행렬 쓰기 감사(`.matrix`/`.matrixWorld` 쓰기, `applyMatrix4`).
- 메인 장면에서는 `raid-render-warmup.js:214`가 있다. 임시로 떼어 낸 노드를 복원하면서
  `matrixWorldNeedsUpdate`도 되돌리므로 안전하다.
- vision-depth·player-body-depth·sight 프록시는 각자의 장면을 강제 갱신하거나
  world를 직접 쓴다.
- static-world의 chunk 쓰기는 컴파일 중이다.

검증(E6b 53708ba 대비, manual-clock, 실제 렌더의 `scene.updateMatrixWorld` 직후).
- 추적 대상: 제재소·진료소·항구의 맵 노드 전체와 액터 밖 장면 노드, 실행 중 생긴
  노드(탄 궤적·폭발·처치 뒤 떨어진 물건 포함).
- 추적 동작: 바퀴·beacon, 문 여닫기, 건물을 숨긴 채 문 이동 → 재표시, 엄폐물 파괴,
  다리 수리, 외곽선 끄기·켜기, 사격, 수류탄, 처치, 저장 복원.
- 결과: local·world 행렬이 모든 시점에서 비트 단위로 같다. 그림자 캐시·배치 구성원 수도 같다.
- 액터 노드는 자세 잡음 때문에 빌드 안에서 따로 검사했다. twin local은 항등이고
  world는 부모와 같다.
- 갱신 누락 검사(world 갱신 노드마다 world == parent.world × local, 숨긴 액터 제외)는
  네 맵 모두 0이다. 음성 대조로 맵 루트 아래에 플래그 없이 `.matrix`를 바꾼 노드를
  넣으면 R3 빌드는 1건을 잡고, 기준 빌드는 강제 갱신이 가린다.
- 시나리오 6개 추적과 fire 추적(492건·난수) 차이 0.
- 렌더 프레임 `updateMatrixWorld`(headless 데스크톱, 3회).

| 맵 | 장면 전체 ms | 맵 루트 ms |
|---|---|---|
| 제재소 | 0.84–1.01 → 0.58–0.65 | 0.63–0.73 → 0.36–0.39 |
| 지하실 | 0.34–0.38 → 0.26–0.29 | 0.15–0.17 → 0.08–0.09 |
| 항구 | 0.44–0.51 → 0.33–0.35 | 0.22–0.25 → 0.10–0.11 |

남은 맵 비용은 동결 노드 방문 자체다(three r180은 자식을 조건 없이 방문). 더 줄이려면
맵 정적 가지를 갱신 순회에서 빼야 한다. 이번 범위는 아니다.

check --headless 통과. 전 맵 스모크 차이는 지하실 discToAim 잡음과 contact.playerHurt뿐이다.
playerHurt는 실시간 접촉 검사의 잡음이다. 지하실 단독 3회에서 기준은 3회 모두 false,
R3는 false·true·false였다.

## 21. E6c — 한 적의 사망 처리와 피격 연출의 값 입력

`engine/e6c`에서 워커 구현 및 Node 검증 완료. 피해 계산·밸런스는 변경하지 않았다.

| 단계 | 소유자와 순서 |
|---|---|
| 사망 조건 | simulation/enemy-death.js의 enemyDies: boolean `alive && !(health > 0)`, NaN 포함 기존 조건 유지 |
| 사망 적용 | ShotResolution.finishEnemyDeath: 조건 → alive=false → 이름표 숨김 → navigator.stop → attackIntent=null → rotation.z=1.48 → space.floorAt(x,z).y+0.43 → true |
| 이름표 | presentation이 있으면 enemyDowned(id), 없으면 어댑터가 직접 숨김 |
| 바닥 | ShotSpace.floorAt: 호출 시점의 ai.world.floorAt에 위임, 인자·반환 객체 그대로 |
| 적 피격 | 기존 resolve 위치에서 id·값 point 전달 → presentation이 사망 여부와 무관하게 id 조회 → feedback.hit에 같은 적 객체 전달 |
| 플레이어 피격 | 기존 resolve 위치에서 from 값 복사 → presentation에서 Vector3 복원 → hitFrom·hurt·playAction 기존 순서 |
| 엄폐물·아군 | coverHit의 mark → 조건부 flash 뒤 규칙에서 confirm; 아군 visibleToPlayer 판정은 기존 규칙 위치, friendlyFlash는 id 조회 |

없는 id의 enemyHit·enemyDowned·friendlyFlash는 무동작이다. 개발 kill과 저장 복원
경로는 변경하지 않았다. 적 위치는 여전히 root.position이 소유하며 PlayerMotion 같은
적 이동 소유자는 E8 AI 범위다. 시체 자세도 root 변환으로 남는다. cover는 불투명
차단물 record이며 cover.object를 연출이 읽는 과도기 참조다.

### 워커 검증

아래 명령을 각각 독립 Node 프로세스로 개별 실행했으며 최종 결과는 모두 종료 코드 0이다.

| 개별 명령 | 결과 |
|---|---|
| `node tools/tests/enemy-death.test.mjs` | 사망 진리표·NaN, 실제 사망 어댑터 단계 순서·바닥 인자·상수·중복 호출, presentation 없는 이름표, id 조회·없는 id·사망한 적, 좌표 값 복사·Vector3 복원, 실제 feedback의 point 처리, 엄폐물·아군 순서 통과 |
| `node tools/tests/damage-pipeline.test.mjs` | 규칙 전용·연출 순서·플레이어 조건·중복 처치·다중 타격 통과 |
| `node tools/tests/enemy-damage.test.mjs` | 순수 9사례·takeDamage 34사례 및 전역 스텁 없는 Node import 통과 |
| `node tools/tests/player-damage.test.mjs` | 순수 18사례·Vitals 통합 통과 |
| `node tools/tests/hits-to-kill.test.mjs` | 통과 |
| `node tools/tests/holtzman.test.mjs` | 통과 |
| `node tools/tests/shot-space.test.mjs` | 위임·flight·revision·문·엄폐·NPC lane 및 floorAt의 호출 시점 소유자·this·인자·반환 객체 동일성 통과 |
| `node tools/tests/architecture-boundaries.test.mjs` | enemy-death ROOTS 등록, 도달 파일 47개·기존 예외 1개 및 fixture 통과 |
| `node tools/tests/session-regression.test.mjs` | 기존 golden 55단계 통과, 갱신 없음 |

새 enemy-death 테스트의 첫 실행은 스텁 위치 객체에 ProjectileFlight 생성자가 요구하는
clone이 없어 실패했다. 스텁 보완 후 재실행해 통과했다. 기존 damage-pipeline 테스트는
presentation 스텁에 enemyDowned를 추가하고 호출 순서에 반영했으며, enemyHit 입력을
id·일반 point 값으로 고쳤다. 기존 검증 의미는 유지했다. shot-space 테스트에는
floorAt 위임 검증을 추가했다.

feedback.hit는 point를 mark로 전달하고, mark는 x/y/z를 contactPosition으로 복사한다.
실제 두 메서드를 DOM 생성 없이 호출해 일반 값 point의 수용·복사와 입력 변경 후
보존을 확인했다. playerHurt 복원 Vector3의 clone·sub 결과도 기존 벡터와 같았다.

### 명세 차이·외부 검증 대기

명세와 다른 구현은 없다. 수정 JS/MJS는 LF이며 모두 500줄 이하다.
build·check·git commit은 실행하지 않았고 빌드 산출물·golden은 변경하지 않았다.
§4 Claude 담당 시나리오 6개·경로 행렬·fire/E6b 사격 추적·전체 난수열·처치 직후
시체 root 위치/회전의 기준 대비 비교·check --headless·전 맵 스모크는 실행하지 않았다.
이 워커 결과만으로 해당 외부 동일성 검증의 완료를 주장하지 않는다.

Claude 외부 검증(R3 603d3e4 대비, manual-clock, 총구는 몸 기준 고정점).
- 지하실·제재소 경로 행렬을 돌렸다: 사격으로 처치, 주먹, 파편 폭발, 화염, 엄폐물 사격,
  적이 플레이어를 쏨, 개발 kill, 처치 뒤 저장 복원. 기록은 feedback hit·mark·flash·hurt·kill,
  hitFrom, 피해 apply·deal, 이름표 숨김, 시체 root 위치·회전, 전체 난수열이다.
- 결과: 지하실은 차이 0. 제재소는 화염 단계 시체 yaw 2건만 다르고, 기준끼리도 같은 항목이
  다르다(실시간 잡음). 난수열은 같다.
- 불사 허수아비는 벙커에 있고 dev 레이드 핸들이 없어 추적하지 못했다. HP 1 바닥은
  enemy-damage 테스트가 덮는다. 아군 flash는 npc.includeNpcs=false라 제품에서 실행되지
  않아 Node 테스트로만 확인했다.
- 시나리오 6개·fire 추적 차이 0, check --headless 통과, 전 맵 스모크는 지하실
  contact.playerHurt(실시간 잡음, §20)와 discToAim 외 동일.

## 22. E6d — 단일 피해 입구 고정과 E6 경로 지도 (2026-10-30)

`engine/e6d`. 제품 코드는 바꾸지 않았다. E6a–c는 병렬 경로를 만들지 않고 제자리에서
분리했으므로 "옛·새 전투의 이중 피해" 위험은 피해 입구가 둘이 되는 회귀로 바뀐다.
`tools/tests/damage-entry.test.mjs`가 그 회귀를 막는다.

### E6 경로 지도 (플레이어 사격 한 발, 한 적)

| 단계 | 소유 파일 | 계약 | 카드 |
|---|---|---|---|
| 입력 → 발사 시점 | `simulation/weapon-cycle.js` `WeaponCycle` | 기계 시계·탄약·재장전, Three 없음 | E6a §18 |
| 총구 | `combat/weapon-runtime.js` `fire()` → `onShot(model, rules, muzzle)` | 명시 총구 입력 | E6a §18 |
| 조준 | `combat/aim-rig.js` `captureShotAim()` | 발사당 `{point, headCritical}` 한 번 | E6b §19 |
| 탄 준비 | `combat/shot-resolution.js` `prepareShot` | 정책·펠릿 | E6b §19 |
| 비행·충돌 | `combat/projectile-flight.js` + `combat/shot-space.js` `ShotSpace` + 판정 포즈 | 공간 조회 위임, 앵커 행렬 | S1 §17, E6b §19 |
| 접촉 → 피해 | `ShotResolution.applyImpact` → `DamagePipeline.apply` → `resolveEnemyHit`/`resolvePlayerHit` | 접촉당 1회 | E3b, E6d |
| 틱 끝 확정 | `commitContacts` → `resolve`/`confirm` | 추가 피해 없음, 처치 보상 1회 | E3c, E6d |
| 사망 | `simulation/enemy-death.js` `enemyDies` → `finishEnemyDeath` | 단계 순서 고정, `space.floorAt` | E6c §21 |
| 연출 | `combat/damage-presentation.js` | id·값 입력 | E3c, E6c §21 |

### 피해 입구

캐릭터(플레이어·적) 대상 공격 피해는 모두 `DamagePipeline`을 지난다.

| 공격원 | 입구 |
|---|---|
| 플레이어·적 사격 | `apply`(`shot-resolution.js` applyImpact) → 틱 끝 `commitContacts` |
| 주먹 | `deal`(`combat-actions.js`) |
| 적 근접 | `deal`(`enemy-fire.js`) |
| 화염·잔불 | `deal`(`fire.js`) |
| 수류탄 | `deal`(`grenades.js`) |

엄폐물 hp는 공격이지만 별도 입구다(`shot-resolution.js` → `cover.damage`). 이번에 합치지 않았다.

테스트가 고정하는 호출(주석 제거 뒤 정규식, 정의 제외, `?.(` 포함, lib 제외, 파일별 개수까지):

| 호출 | 허용 파일 |
|---|---|
| `.takeDamage(` | `combat/damage.js` 1, `dev/dev-api.js` 1 |
| `vitals.hurt(` | `combat/damage.js` 1, `dev/dev-api.js` 1 |
| `resolvePlayerHit(` | `combat/vitals.js` 1 |
| `resolveEnemyHit(` | `ai/enemy-state.js` 1 |
| `finishEnemyDeath(` | `combat/damage.js` 1, `combat/shot-resolution.js` 1, `dev/dev-api.js` 1 |

한계: 정규식이므로 별칭, 동적 속성 접근, 문자열 속 코드, 직접 체력 쓰기(`health -=`)는
못 잡는다. 보조 장치다. 그래서 같은 파일에서 실제 `ShotResolution`·`DamagePipeline`을
스텁 combat으로 돌려 다음도 확인한다: `applyImpact` 3회 → `takeDamage` 3회,
`commitContacts` 동안 `takeDamage`·`hurt` 추가 0회와 체력 불변, 사격 전체에서 처치 보상 1회, `deal` 1회 →
`takeDamage` 1회.

공격이 아닌 체력 쓰기(입구 밖, 정당함): 출혈 지속 피해(Vitals 내부 상태 효과), 치료
(vitals·session care), 저장 복원·세션 동기화(`raid-inventory-save.js`, `shelter-zone.js`,
`combat-system.js`), 불사 허수아비 재생(`enemy-state.js`), dev 도구(`dev-api.js`).

### 남은 결합 (E7·E8로)

- 적 위치는 `root.position`이 소유한다. 적 이동 소유자는 E8 AI.
- 시체 자세는 root 변환이다.
- `cover.object`를 연출이 읽는 과도기 참조, 엄폐물 별도 피해 입구.
- `combat/aim-rig.js`에 비 handling 무기의 산포·bloom 분기가 handling 분기와 나란히 남아 있다.
- AI끼리 사격 피해는 `npc.includeNpcs=false`로 비활성이다. `finishFriendlyImpact`는 남은 코드다.

### 실드와의 차이 (정책 변경 없음)

사용자 홀츠만 규칙은 "모든 피해 흡수"다. 현재 `apply → shield.absorb`는 체력 계산 전
단계이지만 화염·잔불(armorless), 근접·폭발(speed 없음)을 흡수하지 않고, 출혈은 파이프라인
자체를 우회한다. 게임 작업(홀츠만 묶음)에서 다룬다.

### E6 완료 근거

E6a §18, E6b §19, E6c §21의 외부 검증(시나리오 추적·fire 추적·경로 행렬 차이 0,
check --headless, 전 맵 스모크)과 S1 §17, 이 절의 입구 고정으로 E6을 완료한다.

## 23. S2 — 숨겨진 적의 시각 포즈 생략 (2026-10-30)

`engine/s2`. 장치는 이미 있었다(`courier.js` `supportsVisualCulling`·`setVisualActive`,
v160의 Varyag·Butter). 레이드 적의 기본 courier 외형만 켜지 않아 숨겨져도 팔다리
포즈를 매번 샘플했다. `courier-appearance.js`에 `supportsVisualCulling: Boolean(optimize)`
한 줄을 넣었다. optimize는 적만 켠다(플레이어는 Butter 외형, 스튜디오·상인은 optimize 없음).

안전 근거:
- courier 포즈(`courier-pose.js`)는 팔다리 메시만 쓰고 torso는 읽기만 한다. 판정 앵커
  torso/head, flinch·duck, 무기 마운트(총구)는 숨김과 무관하게 `courier.js` setPose가 갱신한다.
- 숨김 중 같이 빠지는 `followHand`·`stow.update`는 적에게 효과가 없다. courier에 손 본이
  없고, 적 포즈에 clip이 없어 무기 visible은 늘 true이며, 적은 보관 무기가 없다.
- `root.visible`을 켜는 두 곳(`ai/system.js`, `game/traversal.js`)은 바로 뒤에
  `setVisualActive`를 부른다. 재표시 때 마지막 포즈를 다시 샘플하고 전체 행렬을 갱신한다.

검증:
- `tools/tests/visual-culling.test.mjs`: 같은 courier 둘에 같은 포즈 20단계(이동·회전·
  idle/walk/ready/crouch·flinch·duck)를 주고 한쪽만 9단계 숨겼다. 판정 볼륨 전부와 총구
  행렬이 매 단계 비트 단위로 같고, 재표시 단계부터 팔다리가 같다. 숨김 중 실제로 멈추는지,
  setPose 없이 재표시해도 최신 포즈가 되는지, optimize 없는 courier는 계속 포즈하는지도 본다.
- headless(E6c 대비): 시나리오 6개 차이 0(2회), fire 추적 0, 경로 행렬(지하실·제재소) 0,
  난수열 같음. `corpse-yields-to-gunshot` 끝의 HUD 탄약 게이지 난수 4개(한 프레임)는 기준
  빌드에서도 1458/1454로 흔들리는 잡음이다. check --headless 통과, 스모크는 discToAim만 다르다.

비용(headless 소프트웨어 렌더, 900프레임, 시작 지점에서 적 전원 숨김, 숨김 적 setPose 합):
제재소 0.91 → 0.58 ms/프레임, 지하실 2.91 → 1.84 ms/프레임(약 35% 감소). 남은 몫은
논리 앵커 갱신과 마운트 포즈다.

남은 것: 숨김 중 HUD·연출과 무관한 팔다리 상태는 다음 재표시까지 낡는다(그리지 않으므로
보이지 않음). 적 외형은 교체 예정이라 이 플래그는 새 외형도 같은 계약(포즈가 논리 앵커를
쓰지 않음)을 지킬 때만 켠다.

## 24. E7a — 루팅·저장 연결: ID와 복원 정책 (2026-10-30)

상태: **완료**. 이 카드의 검사·문서는 제품 코드를 바꾸지 않는다. 검사가 찾은 재장전 복원
결함은 별도 커밋으로 고쳤다(아래 "재장전 복원 수정"). 저장 v3·밸런스는 그대로다.
아래 정책은 코드 확인 결과이며 모든 행의 실행 검증을 뜻하지 않는다.
경로는 별도 표기가 없으면 `dist/js/` 기준이다.

### 식별자와 소유권

| 구분 | 식별자·수명 | 근거 |
|---|---|---|
| 저장 | 아이템 UUID, 부품도 독립 UUID | `inventory/items.js` createItem, `inventory/session/save.js` validateItem의 전역 seen |
| 저장 | `crate-<i>`, 맵 지정 `starter-sawmill`, `holtzman-start` | `inventory/loot.js` createContainer/placeStartShield/initializeLoot |
| 저장 | `enemy-<enemyId>` 시체 | `inventory/raid-inventory.js` update: 죽었고 컨테이너가 없을 때만 생성 |
| 저장 | `left-gear`, 바닥 `drop-ground-<n>`, `raid.nextDropId` | `inventory/session/raid.js` die/discard; 번호가 이미 있으면 건너뜀 |
| 저장 | `raid.id`(출격 UUID), 적 id(맵 route.id), 문 id | `session/raid.js` startRaid, `ai/enemy.js` constructor, `raid-inventory-save.js` enemies/doors 키 |
| 저장 | 플레이어 무기 시계 키 = 무기 아이템 id, 선택 무기도 그 id | `inventory/raid-inventory-save.js` playerWeapons/selectedWeapon, `combat/weapon-equipment.js` equip |
| 저장 | 수색 known/current의 아이템 id | `inventory/discovery.js` ensureDiscovery/advanceDiscovery |
| 저장 | 발사 nextShotId, shot.id, flight.shotId; 아이템 UUID와 별개 | `combat/projectile-flight.js` snapshot/restore, `combat/shot-resolution.js` snapshotShot/restoreShot; shot.itemId는 원래 무기 참조 |
| 런타임 | 소리 nextId/event.id·receipts | `ai/sound-field.js` constructor/emit; capture 대상 아님 |
| 런타임 | Three Object3D.uuid·메시·행렬·모델 | `actors/hit-pose-source.js`, `combat/weapon-equipment.js` buildWeaponVisual; snapshot은 게임 상태만 기록 |
| 런타임 | combat.weapons Map의 객체·모델·runtime·reserve 접근자 | `combat/weapon-equipment.js` syncEquipment/weaponRuntime; 저장하는 것은 아이템과 별도 시계 값 |

장부는 가방·창고·보안함·총 상자·장비·레이드 컨테이너·영구 컨테이너의 아이템 및 부품을
`[id, kind, quantity, 위치, 부모 총 id, 상태]`로 정렬한다. 상태는 rounds, ammoKind,
condition, durability, charge, pinned이며, 없는 pinned는 false와 동등하게 비교한다
(restore가 false를 명시하기 때문). 물리적인 그리드 칸 위치는 소유권 위치와 구분한다.
같은 id가 장부에 두 번 나오면 실패한다. 종류별 수량을 합산하되 탄약은 탄종별 스택 수량과
그 탄종의 장전 탄수를 합친다. 완전 병합은 원본 id 소멸, 부분 병합은 원본 id·잔량 유지다.
장전/언로드는 탄 스택과 장전 탄수 사이의 이동이다(`session/storage.js`, `session/weapon-service.js`).

죽은 적의 `raid.enemies[].weapon`(부품 포함)·gear는 아이템 소유권에서 제외하는 그림자 사본이다.
`raid-inventory-save.js`는 적 무기 인스턴스에 Object.assign, gear에 저장값을 대입한다.
이미 존재하는 빈 시체도 유지되므로 아이템을 다시 지급하지 않는다. 살아 있는 적의 같은 필드는
앞으로 생성할 전리품의 원천이다. 그림자 사본 예외를 일반 인벤토리 중복 허용으로 확장하지 않는다.
영구 컨테이너는 `engine/containers.js` mountPersistent에서 저장소에서 제거해 레이드로 이동한다.
사망·추출 시 비어 있지 않은 persist 컨테이너만 남고 일반 전리품은 레이드와 함께 소멸한다.

### 복원 정책 (코드 확인)

| 상태 | 저장 / 초기화 / 파생과 근거 |
|---|---|
| WeaponCycle 기계 시계 | `raid-inventory-save.js` capture/restore: cooldown, reloadRemaining, reloadDuration, reloading, shotAge, reloadAmmoKind, angularHandling 저장. `simulation/weapon-cycle.js`와 `combat/weapon-runtime.js`의 전달 속성으로 복원 |
| WeaponCycle 비저장 값 | dryAge=10, triggerPressed=false, kick=0은 새 cycle 초기값. shake는 생성 시 없음, 발사 때 생성. reloadScale=1에서 보유자의 akimbo 선택이 다시 설정. 규칙 캐시는 아이템·부품에서 재계산 |
| 재장전 목표·진행 표시 | 저장: reloadTo·reloadTotal을 시계와 함께 capture한다. 이 키가 없는 예전 저장은 restore에서 reloading일 때 다시 만든다. reloadTo는 `reloadTarget()`이다(탄창식은 재장전이 끝날 때까지 탄수가 그대로라 원래 값과 같고, 산탄총은 tick이 reloadTo를 쓰지 않는다). reloadTotal은 `reloadProgress().remaining`으로 근사하므로 진행 막대는 재개 지점에서 0%부터 다시 찬다. 최종 탄수와 완료 시간은 같다. 수정 전에는 탄창식 완료에서 undefined - rounds → NaN이었다 |
| 플레이어 위치 | r.position을 `player.place(x,y,z)`로 복원, yaw 재적용. `simulation/player-motion.js`가 논리 위치를 소유하고 player 어댑터가 root에 반영 |
| 구르기 | position.roll에 DodgeRoll.snapshot(elapsed/cooldown/direction) 저장, `actors/dodge-roll.js` restore가 범위 제한·방향 정규화·활성 pose 재적용 |
| ProjectileFlight 시계·진행 | `projectile-flight.js` snapshot: version 1, combat.elapsed(clock), nextShotId, shots, flights. flight는 shotId/pellet/position/direction/travelled/lastTime/nearMisses. restore는 검증 후 clock과 진행 복원; 번호는 저장값·복원 shot id의 최댓값보다 크게 유지 |
| ProjectileFlight 파생 판정 | restore의 clear/resetActorHistory/launch가 풀·시각·정적 충돌 캐시·이동 이력을 다시 구성. nearMisses는 유효 적 id만 복원. whizzed는 false로 초기화. shot의 정책은 현재 sourceRole에서 재선택, headTargets/killCuePlayed·유효 rules는 저장값 사용. headAimCritical은 플레이어 탄만 저장값이고 NPC 탄은 null로 초기화 (`shot-resolution.js` restoreShot) |
| 수류탄 비행·화염 | 비저장. `combat/grenades.js` live/blasts/물리·fuse, `combat/fire.js` fields/burns는 생성자에서 빈 상태. `raid-inventory-save.js`는 이를 capture하지 않음. 이미 소비한 수류탄 아이템은 세션에 반영된 상태 그대로 |
| Holtzman | 아이템 charge는 저장. `combat/holtzman.js` resumeAt=0은 새 객체 초기화; 일시 개방·충전 연출은 현재 아이템·combat.elapsed로 재계산. 개방 마감시각은 저장하지 않음 |
| HitPoseSource·ShotSpace | 저장 없음. `actors/hit-pose-source.js`는 새 모델 앵커에서 행렬/볼륨을 복사하는 파생 어댑터. `combat/shot-space.js`는 현재 sight/world/cover 조회 위임으로 독립 게임 상태 없음 |
| DamagePipeline 접촉 | `shot-resolution.js` contact/applyImpact에서 적용하고 commitContacts에서 사망·연출·보상을 확정. feedbackHits/deathCredits는 틱 끝 비움. snapshotShot에 미확정 접촉은 없고 restoreShot은 빈 Map 생성. `session/save.js` beforeSnapshot → capture는 현재 상태만 캡처하며 틱 안 미확정 접촉을 영속화하지 않음 |
| 사망 자세 | `shot-resolution.js` finishEnemyDeath는 z 회전과 바닥 y를 설정. capture는 위치/yaw/alive 저장, restore는 죽은 적 rotation.z=1.48을 재적용하고 y는 저장 위치를 사용(새 floorAt 적용 안 함) |
| S2 시각 컬링 | 파생. `actors/courier.js`와 `ai/system.js`, `game/traversal.js`의 visible/setVisualActive 경로로 재판정. 숨긴 팔다리 포즈를 저장하지 않으며 논리 앵커는 계속 갱신(§23) |
| 무기 선택·홀스터·꺼내기 | selectedWeapon/weaponHolstered/weaponDrawRemaining 저장. restore는 equip 후 선택 무기 시계를 마지막에 재적용(선택의 reload 취소를 피함), holster 후 drawRemaining 복원. fists·offhandReload 자체는 저장하지 않음 (`raid-inventory-save.js`, `combat/weapon-equipment.js`) |
| 플레이어/NPC angularHandling | 둘 다 capture하지만 플레이어는 카메라 포착이 없어 restoreHandling(null)로 중립 상태, aim.restoreHandling도 초기화. NPC는 저장 angularHandling을 복원 (`raid-inventory-save.js` restoreClocks의 coldPlayer) |
| 출혈·치료 | 세션 health/bleeding, raid.bleedTime/bleedTick/treatment 저장. `combat/vitals.js` restoreBleedTick은 미완료·유효 틱만 복원하고 피해 부채 상한 제한. 치료 remaining/duration/source는 저장 객체로 재개 |
| NPC fireWindow·combatAdvance | `raid-inventory-save.js` firing에 각각 snapshot 저장, 유효 무기·탄이 있는 경로에서 restore. fireWindow 사용 시 기존 aimTime/cooldown/burst=0; thinkDelay/remoteDelay=0으로 새 관측. `combat/ai-fire-window.js`, `ai/combat-advance.js`가 상태를 검증하며 이동 경로는 재구성 |
| NPC threat·시계 | enemy.clock/stateTime/lastSeenTime/searchTime/searchIndex/pause/soundWatchUntil 및 threat snapshot 저장. `ai/threat-response.js`는 Enemy.clock 기준 절대시각과 evidence를 복원·정규화. combatSound와 수색 중심/상태도 저장 |
| NPC sourceNotice | `ai/source-notice.js` snapshot은 SoundField.time 기준 age·sourceId·위치·방향·피격 값을 저장. 적 복원 후 현재 sound 시계로 나이를 재기준화하고 sourceId를 실제 receiver로 연결. legacy는 비움; hurtSearch는 false로 초기화 |
| NPC 시야 | canSee=false/exposure=0/lastSeenHead=null/visualSamples=null로 초기화. 저장한 lastSeen은 기억이지 현재 시야의 증명이 아님 (`raid-inventory-save.js` restore) |
| stamina·crouched | position에 저장, restore에서 stamina는 누락 시 maxStamina, crouched는 boolean으로 복원 |
| 문 | doors[id]에 open/locked/progress 저장. restore는 progress를 0..1 제한(누락 시 open에서 파생), userData와 query.updateDoors(0)로 실제 문에 반영 |
| 수색 | 컨테이너 discovery의 known/complete/current/elapsed/paused 저장. `inventory/discovery.js`는 기존 discovery를 유지. UI를 다시 열고 수색이 진행될 때만 paused=false로 바꿈 (`raid-inventory.js` update) |
| 컨테이너 초기화·드롭 번호 | raid.initialized/containers/nextDropId 저장. `inventory/loot.js`는 initialized면 일반 loot 재생성 안 함. holtzman-start와 starter-sawmill은 컨테이너가 없으면 보충하므로 **빈 기록 유지**가 중요. 시체도 없으면 다음 update에서 재생성 |

### 검증 행렬과 실행 근거

| 트리거 | 기대 결과 | 이번 확인 |
|---|---|---|
| Node fixture snapshot→JSON→restore | 장부·부분 수색·v3 키 동일 | 실행 통과 (`tools/tests/item-ledger.test.mjs`) |
| die→왕복→같은 맵 재출격 | left-gear 한 번 이동·보안함 유지·소유권 중복 없음 | 실행 통과 |
| discard→왕복→transfer→재드롭 | 빈 드롭 유지·번호 증가·아이템 보존 | 실행 통과 |
| extract→왕복 | 소지품·영구 컨테이너 유지, 일반 전리품 소멸 | 실행 통과 |
| equip/unequip·부품 attach/detach·loadAmmo/unload 각각 왕복 | 소유자 하나·탄종별 총탄수 보존 | 실행 통과 |
| 가방/컨테이너 중복과 죽은 적 그림자 사본 | 전자는 거부, 후자는 허용 | 실행 통과 |
| sawmill·basement-map1 A→B→C, 각 복원 직후/step 후 | 처치·수색·병합·빈 쉴드 상자·장전 보존 | 통과(Claude, 2회) |
| 메모리에서만 시체 기록 삭제 후 다음 문서 로드 | 실제 읽은 JSON 확인, 재생성·중복 실패 검출 | 통과(Claude, 2회): duplicate ownership 검출 |
| 저장된 시계만 새 WeaponCycle에 복원→완료 | 유한 탄수·보존 | 수정 전 실패 재현(rounds·reserve NaN), 수정 뒤 headless B·C 재장전 완료 통과 |

새 headless 도구는 맵마다 `openGame({continueUuids:true})`를 새로 열며,
실제 사격은 in-tick requestSingleFire, 나머지 한 명은 dev kill이다. 완전·부분 수색 후
session.transfer로 총 이동·완전/부분 스택 병합을 검사한다. 각 저장은 save 반환과 저장 JSON을
확인하고 각 재개는 raid.id/error/storageBlocked 및 장부·시체 수/lootCount·discovery를 비교한다.
재장전 결함이 나도 B/C 및 음성 대조를 계속 시도하고 종료 코드는 실패로 남긴다.
음성 대조의 원본 덮어쓰기는 outgoing pagehide/visibility 저장 차단으로 방지하고,
다음 문서의 Storage.getItem이 실제 반환한 입력 문자열을 별도로 확인한다.

시험 환경: harness는 매 문서마다 slot 1에 해금 저장을 주입하므로 slot 2를 쓴다.
기본 UUID 스트림은 매 로드 초기화되어 새 아이템이 과거 저장 id와 충돌할 수 있다.
선택 옵션 continueUuids만 sessionStorage에 스트림 상태를 이어 두며 Math.random은 건드리지 않는다.
옵션 기본값 false는 기존 UUID 순서를 유지한다. 맵마다 새 프로필·포트라 slot 2 초기화가 필요 없다.

워커 검증 결과: item-ledger, session-regression(55단계), session-storage,
progression(13 의뢰) 통과. 개발/운영 빌드는 esbuild의
`Cannot read directory "../..": Access is denied`로 차단되었다.
save-resume 2회 및 기존 scenarios 실행은 진행하지 못해 중단했다. Chrome 별도 진단에서
GPU process exit_code=-1073741790, `GPU process isn't usable. Goodbye.`를 확인했다.
따라서 두 맵의 건수·병합·재장전 시계 관찰값, 실제 브라우저 음성 대조와 기본 시나리오 회귀는
미검증이다. 마지막 `node build.mjs`도 같은 접근 거부로 실패하여 운영 빌드 복원은
완료하지 못했다. 시작 시 이미 변경되어 있던 dist/game.js·index.html·REEDLINE.html은
되돌리지 않았고, 지정된 빌드 산출물의 LF 정리만 수행했다.

추가 Node 메모리 검증: HEAD의 기본 하네스 스크립트와 새 기본 옵션의 UUID/Math.random
출력 12쌍이 같았다. continueUuids=true에서 다음 문서의 UUID 12개는 중단 없이 만든
다음 12개와 같고 Math.random은 이전처럼 문서마다 초기화되는 것을 확인했다.
이는 브라우저 시나리오 회귀의 대체 증거로 간주하지 않는다.

### Claude 검증과 재장전 복원 수정

워커 샌드박스에서는 빌드·Chrome이 막혀 headless를 실행하지 못했다. Claude가 실행했다.
- 수정 전 dev 빌드: `save-resume.mjs`가 두 맵의 B·C에서 "reload produced non-finite
  ammunition"으로 실패했다. 결함을 실제 브라우저에서 재현한 것이다. 음성 대조는 통과했다.
- 재장전 복원 수정(`inventory/raid-inventory-save.js`, 별도 커밋): 시계 capture에
  reloadTo·reloadTotal을 넣고, restore에서 없으면 다시 만든다. 결함은 엔진 작업 전
  (7b74ca2, 장전된 한 발 재장전)부터 있었다.
- 수정 뒤 `save-resume.mjs` 2회: 제재소 167행·지하실 24행, 시체 2개씩, 완전·부분 병합,
  B·C 즉시·step 뒤 비교, 재장전 완료 뒤 탄종별 총탄수 보존, 음성 대조 검출 모두 통과.
  재장전 시계 관찰: 재개마다 remaining이 2 step만큼 준다(1.0167 → 0.9833 → 0.95, 비교 뒤
  step 진행분). 플레이어 angularHandling ads는 기존 규칙대로 재개 때 0이 된다.

## 25. E7b1 — 사격 기하 Three 분리 (2026-10-31)

사격 기하 분리와 워커 검증 완료. E7b 전체 완료는 b2의 전리품/팩 의존 제거,
b3 수용 시험과 b4 경계 검사기 검증 뒤에 판단한다. 브라우저 검증은 Claude 담당이다.
밸런스·BULLET_RADIUS·저장 JSON 형식·골든은 변경하지 않았다.

### 변경 파일

- `dist/js/lib/math/vec3.js`, `mat4.js`: import 없는 Vec3·Segment3·Mat4.
- `dist/js/combat/hit-volumes.js`, `projectile-flight.js`, `shot-resolution.js`:
  Three import 제거, 입력 메서드 호출을 lib 벡터 복사로 전환.
- `dist/js/combat/holtzman.js`: 충돌점의 유한 x/y/z 구조 판별.
- `tools/tests/shot-math.test.mjs`: 설치 Three 0.180.0(r180)과 연산 차등 검사.
- `tools/tests/holtzman.test.mjs`: 실제 비행 충돌점 방어막 위치·복사 수명 회귀.
- `tools/tests/architecture-boundaries.test.mjs`: 세 사격 파일과 두 수학 파일 ROOTS 추가.
- `docs/ENGINE_API.md`, `docs/engine-plan-v2.md`, 이 문서.

### 연산 전수 조사

| 호출 파일 | 실제 사용하는 연산 |
|---|---|
| hit-volumes | Vec3 생성, set, copy, add, sub, divideScalar, applyMatrix4, lengthSq, dot. Mat4 생성, makeScale, setPosition(숫자 3개), multiplyMatrices, fromArray, copy, invert, scaleOf |
| projectile-flight | Vec3 생성, set, copy, sub, addScaledVector, normalize, lengthSq, lerp, distanceTo, fromArray, toArray. Segment3 생성, set, closestPointToPointParameter, closestPointToPoint |
| shot-resolution | Vec3 생성, copy(입력·접촉점 집계), add, lerp, fromArray, toArray |
| 내부 보조 연산·명시 계약 | Vec3 length(normalize), multiplyScalar(divideScalar·Segment3), distanceToSquared(distanceTo), subVectors(Segment3), clone(명세의 최소 연산·독립 복사 검사). Mat4 determinant(scaleOf) |

decompose 전체는 옮기지 않았다. scaleOf는 열 길이의 sqrt·정식 determinant
연산 순서·음수 determinant의 x축 반전을 유지한다. invert의 det===0은 영행렬,
applyMatrix4는 동차 분모의 역수를 먼저 구해 곱한다. setPosition은 실제 사용하는
숫자 인자 형식만 지원한다. miss의 출력 할당 없음, normalOut 재사용, 틱별 inverse
캐시와 비행 풀 수명을 유지한다. 쓰지 않는 Three 플래그·메서드는 추가하지 않았다.

### 소비자 전수 조사

`dist/js`와 `tools`의 import·공개 필드·콜백·snapshot 참조를 검색했다.
검색 기록은 저장소 밖 `../e7b1-verify/consumer-audit.txt`에 있다.
copy/sub 등은 소비자 소유 Three 객체가 값을 읽는 메서드도 포함한다.
“없음”은 전달된 lib 값에 Three 플래그·instanceof·생성자 검사가 없다는 뜻이다.

| 소비자 | 읽는 값·메서드 | 타입 판별 | 참조 동일성·보관 수명 |
|---|---|---|---|
| combat/aim-rig.js | intersectActor truthiness·distance, 소유 벡터 copy/addScaledVector | 없음 | 동기 조회만; 결과 미보관 |
| combat/enemy-fire-shot.js | truthiness·distance; shot.origin을 소유 벡터 sub에 전달, origin.toArray, muzzleBlock | 없음 | shot은 발사/비행 단위; target과 origin은 별개 |
| combat/combat-system.js | prepareShot/resolvePellet/finishShot, origin을 sub/copy·onPlayerShot에 전달, muzzleBlock, flight.active.length/advance/clear | 없음 | 원점은 shot 소유; 비행 풀은 기존처럼 재사용 |
| game/traversal.js → game/light-showcase.js | onPlayerShot(origin) → muzzleLight.position.copy; flight.clear | 없음 | 동기 복사; 원점 참조 미보관. clear는 레이드 종료 |
| combat/projectile-flight.js | t/head/normal, queryNormal을 contactNormal.copy | 없음 | queryNormal은 조회마다 재사용; contactNormal은 동기 접촉 시퀀스 동안 대여 |
| combat/shot-resolution.js | hit.point를 Vec3.copy·숫자 배열로 복사, direction.x/y/z, origin.toArray, target·blocker | 없음 | point는 풀 대여; 집계 point는 새 Vec3에 복사해 틱 끝까지 소유. 배우·차단체 동일성 유지 |
| combat/shot-space.js → game/sight.js·combat/cover.js | from/to/origin/at의 x/y/z, record | 없음 | 인자·차단체를 바꾸지 않는 동기 위임 |
| combat/damage.js | hit/from/point/normal 전달, point·from 좌표 복사 | 없음 | apply 동기; resolve는 연출용 값 객체 복사 |
| ai/source-notice.js·적 피격 기록 | normal/point 유한 좌표 판별·값 복사 | 구조 판별 | 벡터 참조 미보관; source 배우 참조는 유지 |
| combat/holtzman.js | hit.point 유한 좌표 → hitAt.copy | isVector3를 구조 판별로 변경 | hitAt은 쉴드 소유; 충돌점 복사 후 원본 재사용 영향 없음 |
| combat/tracer-effects.js | position/direction, line.position.copy/addScaledVector, quaternion.setFromUnitVectors, hit.point | 없음 | effect.flight===projectile로 풀 연결 검사; 양방향 참조는 종료·재할당 때 해제 |
| fx/candy-burst.js → engine/particles.js | 충돌점 x/y/z, 소유 축 벡터로 setFromUnitVectors | 없음 | 입자 생성 때 숫자 복사; 비행 점 미보관 |
| game/player-vision.js·game/visibility.js | contains/isRoomVisible의 좌표 | 없음 | 동기 조회; visibility의 별도 raycast hit.point는 이 사격 출력이 아님 |
| combat/damage-presentation.js → combat/combat-feedback.js | point 좌표를 marker.contactPosition에 복사 | 없음 | marker는 값 소유. clone/project는 배우 위치/소유 Three 벡터에만 적용 |
| ai/system.js | bulletPassed의 from/end 좌표, 후보 배우·notified Set | 없음 | nearMisses Set은 탄 수명 동안 동일; 알림은 값 객체 |
| audio/world-audio.js → game/player-hearing.js | whiz 위치 x/y/z, 소유 panPoint.set 후 project | 없음 | whizAt은 스크래치; pan은 동기 읽기, 참조 미보관 |
| combat/weapon-equipment.js·player-death.js | flight.configure/clear | 없음 | 풀 설정·종료; 벡터 직접 보관 없음 |
| inventory/raid-inventory-save.js | flight.configure/snapshot/restore, snapshotShot 배열 | 없음 | snapshot은 새 배열/객체; restore는 새 벡터·Map·Set. JSON 키/버전 불변 |
| dev/dev-api.js | applyImpact 결과 수치·불리언, finishEnemyDeath | 없음 | 로그는 수치 복사; 벡터 미보관 |
| tools/tests·tools/headless·dev 진단 | query/flight/shot의 수치·배열·snapshot, 객체 동일성 | 출력의 Three 타입 요구 없음 | normalOut·캐시·배우/차단체 동일성 회귀 유지; 저장은 배열/JSON |

추가 수정이 필요한 Three 전용 메서드·타입 요구는 발견하지 못했다.
배우 root/model과 표시 객체는 기존 어댑터 소유이며 교체 대상이 아니다.

### 워커 검증

shot-math, hit-pose, hits-to-kill, holtzman, shot-space, damage-pipeline,
damage-entry, enemy-death, architecture-boundaries를 각각 Node로 실행해 모두 통과했다.
shot-math는 seed `0xe7b10001`, 4,096 입력과 plain 충돌점 회귀, Object.is 864,281회가 일치했다.
무작위/특이 행렬·음수/비균일 scale·동차 w≠1/0·-0·NaN·퇴화 선분을 포함한다.

차등 스크립트·HEAD 사본·시드·결과는 저장소 밖
`C:/Users/Fleurdelys/Downloads/e7b1-verify/`에 있다. `run.mjs`가 9개 테스트와
두 차등 비교를 실행하고 `results.json`을 남긴다. 원본 사본은 import 경로만 바꿨다.
숫자는 JSON 직렬화 전에 Object.is로 비교한다. 의도한 Three 타입 플래그·프로토타입
차이만 제외하며, 배우 참조는 고유 ID로 대응하고 상태를 틱마다 검사한다.

| 비교 | 건수·조건 | 명중/이벤트 수 | 수치 비교·차이 |
|---|---|---|---|
| 기하 5함수 전체 결과·캐시 | seed `0xe7b1d1ff`, 무작위 30,000건. 회전 부모+자식·비균일/음수 scale·특이 행렬·padding·headOnly·maxDistance·normalOut 재사용·같은 틱 재조회·다음 틱 갱신 | intersectPose 1,552; intersectPlayer 6,980; intersectFlightActor 2,958; intersectFlightPlayer 12,753. prepareFlightVolumes 30,000 캐시 재조회 | Object.is 3,426,972회, 차이 0 |
| ShotResolution+ProjectileFlight | 같은 seed, 스텁 combat+실제 DamagePipeline+실제 bulletPassed 메서드. 200 시나리오·13,000틱, 이동 표적·3펠릿·동적 문·revision 갱신·막힌 총구·헤드·회피·처치 | 접촉 420(배우 360·벽 60), 사거리 종료 miss 120, near miss 480, whiz 60, 총구 차단 연출 60, 처치 20. 새 인스턴스 restore 133회·357탄 모두 수락 후 비행 계속 | 매 틱 상태·콜백 순서/인자·snapshot, Object.is 1,473,429회, 차이 0 |

방어막 회귀는 실제 intersectFlightPlayer 충돌점으로 absorb를 호출해 hitAt 일치와
원본 변경 뒤 독립성을 확인했다. plain 유한 점 수락, NaN/Infinity/null fallback도 검사했다.
free-names·unused-imports·file-length 검사 통과. 수정·신규 JS/MJS는 LF, 각 500줄 이하.

### 경계 검사와 명세 차이

ROOTS 5개 추가 뒤 53파일 도달, 새 위반 0. 기존 content/pack.js 전역 읽기 예외 1개와
engine/physics.js Rapier import 허용은 그대로다. ALLOWED를 추가하지 않았다.
기존 예외 문구의 E8은 수정하지 않았으며 실제 제거는 E7b2에서 한다.
허용/금지 fixture도 통과했다.

명세와 다른 구현 사항 없음. 지시대로 build.mjs·Chrome·npm install·git commit·
golden --write는 실행하지 않았다. 빌드 산출물은 갱신하지 않았다. Claude의 headless
6개·fire 추적·S2 경로 행렬 비교·check --headless·스모크는 별도 검증 대기다.


Claude 외부 검증(S2 3cd5cf6 대비, dev 빌드): 시나리오 6개 차이 0(`fires-at-retreating-player`의
`from`은 Vector3 대신 Vec3라 추적 직렬화가 배열에서 `{x,y,z}`로 바뀌었을 뿐, 좌표로 정규화하면 0;
`corpse-yields-to-gunshot` 끝 HUD 한 프레임은 §23의 잡음). fire 추적 0, 난수열 같음. 경로 행렬은
제재소에서 화염 단계 시체 yaw(알려진 잡음)만 다르다. 지하실 첫 실행에는 사격 명중점 차이가 있었으나
재실행 결과 0이어서 실시간 잡음으로 판단했다. 스모크는 discToAim만 다르다. check --headless 통과.

## 26. E7b2 — 시체 전리품 규칙과 팩 선택 분리

### 변경 파일과 보존 범위

- `dist/js/simulation/corpse-loot.js`: `createCorpseLoot`로 무기·예비탄·장비·scrap·역할 표식/치료품·가방 배치를 기존 순서대로 추출했다. 확률 RNG만 주입하며 UUID는 기존 createItem의 전역 crypto 또는 Date.now/Math.random 경로를 유지한다.
- `dist/js/inventory/raid-inventory.js`: 규칙 함수를 호출하고 컨테이너 레코드·ensureDiscovery·session.save는 그대로 둔다.
- `dist/js/content/pack-selection.js`, `content/pack.js`, `platform/pack-choice.js`, `main.js`: 원래 id 보관·팩 검증·브라우저 선택을 분리했다. URL 우선순위, 알 수 없는 id 저장, 저장소 예외 처리와 base 기본값을 유지한다.
- `tools/tests/corpse-loot.test.mjs`, `content-pack.test.mjs`, `architecture-boundaries.test.mjs`: HEAD 174f7a4 규칙·선택 참조본과의 차등 검사 및 전역 접근 거부 fixture를 추가했다.
- `docs/ENGINE_API.md`, `docs/engine-plan-v2.md`, 이 문서.

밸런스·저장 형식·golden은 변경하지 않았다.

### 난수·배치 비교와 워커 검증

전리품 188사례에서 HEAD 블록과 전체 그리드(id·kind·quantity·상태·x·y·rotated),
한 기록에 섞은 난수·UUID·Date.now 호출 1,806건이 모두 일치했다.
무기 유무, 예비탄 0·스택 경계·경계 초과, 장비 0·2개, named 역할 세 종류와 일반,
0.18·0.3 직전/정확히/직후, scrap 경계, 가득 찬 그리드 8사례를 포함한다.
실패한 배치 이후에도 생성 호출은 동일하다. UUID fallback은 같은 시드 전역 난수와
Date.now 스텁으로 비교했다. 장비 객체·무기 parts 참조와 입력 불변도 확인했다.
주입 RNG 사례는 UUID가 crypto를 쓸 때 전역 Math.random을 차단해 주입 경로를 확인한다.

팩 선택은 별도 자식 프로세스 16사례에서 검증했다. 순수 import의 base,
명시적 kane/알 수 없는 id, 선택 후 재선택·take 후 선택 예외를 확인했다.
플랫폼은 URL/저장값 충돌, 기억된 kane, 알 수 없는 URL/저장값, 빈 URL 값,
무설정, 저장소 접근·읽기·쓰기 예외를 HEAD choose 참조본과 비교해 결과·저장값·호출 기록이 일치했다.
기존 Kane 아이템·적·퀘스트·제작법 및 제외 문구 검사도 유지했다.

각각 실행한 corpse-loot, content-pack, architecture-boundaries,
session-regression(55단계), progression(13퀘스트), item-ledger가 모두 통과했다.
free-names·unused-imports·file-length 및 git diff --check도 통과했다.
수정·신규 JS/MJS는 LF, 각 500줄 이하이다.

### 팩 평가 순서와 다른 진입점

`main.js` 첫 import는 `platform/pack-choice.js`다. 이 모듈은 import 없는
`content/pack-selection.js`만 의존하므로 먼저 selectPack을 완료하고,
뒤쪽 의존 그래프의 pack.js가 takePackSelection으로 잠근 뒤 items·archetypes·
progression·crafting 표가 생성된다. 플랫폼 모듈에서 팩 적용 표로 가는 역방향 의존은 없다.

소스의 entryPoints 설정은 build.mjs와 tools/bench/gpu-bench.mjs 두 곳이다.
build.mjs의 운영·개발 번들 모두 dist/js/main.js를 사용한다.
package.json에는 sideEffects 제거 선언이 없으며, build.mjs에는 이 초기화 import를
제거하는 설정이 없다. production-boundary의 sideEffects:false는 명시된 개발용 스텁
세 개에만 해당한다. selectPack의 상태 변경과 예외는 부수 효과이므로 제거 대상이 아니다.
실제 번들 산출물의 평가 순서는 Claude 빌드 검증에서 확인해야 한다.

별도 GPU 벤치의 gpu-bench-page.js 정적 로컬 JS 의존 그래프는 8파일이며
pack.js·팩 적용 표에 닿지 않아 수정하지 않았다. dist/js/lab/main.js는 팩에 의존하지만
dev/start-tool.js를 통해 같은 main 개발 번들에 들어가므로 별도 초기화 import는 필요 없다.

### 경계 결과와 명세 차이

ROOTS에 corpse-loot·pack-selection을 추가하고 content/pack.js 전역 예외를 제거했다.
55파일 도달, 브라우저 전역 위반 0, ALLOWED 예외 0이다.
pack.js의 window fixture 거부 및 기존 Rapier 허용/금지 fixture가 통과했다.
engine/physics.js의 Rapier import 허용은 유지했다.

명세와 다른 구현 사항 없음. 지시대로 build.mjs·Chrome·npm install·git commit·
golden --write는 실행하지 않았으며 빌드 산출물은 갱신하지 않았다.
§4 Claude 검증(headless·fire·경로 행렬·save-resume, 운영/개발 팩 비교,
check --headless·스모크)은 별도 검증 대기다.

Claude 외부 검증(E7b1 174f7a4 대비): 시나리오 6개는 난수 기록의 호출자 이름(`RaidInventory.update` →
`createCorpseLoot`)만 다르고 값·순서는 같다. fire 추적 0, 경로 행렬은 지하실 0·제재소 화염 단계 시체
yaw(알려진 잡음)만 다르다. 팩: 운영·dev 빌드 각각에서 `?pack=kane`·`?pack=base`·저장된 kane·
`?pack=kane&dev`(운영)·알 수 없는 값과 그 뒤 재접속(dev)의 적 이름·퀘스트·인벤토리 글자·저장된 팩 값이
기준 빌드와 같다(FPS 숫자 제외). dev·운영 번들 모두 `selectPack` 호출이 `PACK_ID` 평가보다 앞선다.
content-pack 순수 사례는 전역 getter 접근 횟수 0도 검사한다(Astra P3).

## 27. E7b3 — 실증 경로와 두 번째 콘텐츠

기준 HEAD는 engine/e7b의 50ddf68. 워커 구현, Claude 통합·실제 게임 검증 완료.
E7b 전체 완료는 b4 이후다. 빌드 산출물·밸런스·저장 v3 형식은 변경하지 않았다.

### 변경 파일과 b3a/b3b 경계

b3a:

- dist/js/ai/{system,damage-notice,bullet-notice,archetypes}.js
- dist/js/combat/{ammunition,weapon-handling}.js
- dist/js/content/{pack,pack-selection}.js
- dist/js/game/sight.js, dist/js/lib/geometry/ballistic-pass.js
- dist/js/inventory/items.js, dist/js/simulation/{flat-space,weapon-rules}.js
- tools/acceptance/{base-content,proof-path,node-run,cases}.mjs
- tools/tests/{acceptance-path,content-add,space-contract}.test.mjs
- tools/headless/acceptance-browser.mjs, tools/check.mjs
- docs/ENGINE_API.md, docs/engine-migration-status.md, docs/engine-plan-v2.md

b3b는 tools/acceptance/second-content.mjs 새 파일과 tools/acceptance/cases.mjs의
second 등록만이다. 공유 파일 cases.mjs는 b3a에 base 등록/선택만 넣고 b3b에 cases 배열의
"second"와 second 선택 블록을 넣는다. 공용 조립·제품 코드에는 두 번째 kind/role 분기가 없다.
b3a·b3b는 별도 커밋이다.

### §2.1 설계·충돌 처리

selectPack(id,packs)는 표 평가 전에 주입 팩을 보관하고 pack.js가 PACKS에 합친다.
base/kane 주입은 예외다. 각 BASE에 add를 붙인 후 packed를 적용한다. 기존 키 충돌,
무기 items/rules 누락, 기존 무기가 아닌 base는 예외다. 추가 키는 뒤에 붙인다.
ITEMS·항목 동결, WEAPON_RULES·ARCHETYPES 비동결을 유지하고 탄 구경·핸들링은 base를 공유한다.
content-add의 독립 프로세스 9사례로 정상 확장·충돌·누락·잘못된 base·예약 id를 확인했다.
시험 팩만 기존 kill 퀘스트의 role을 packed로 덮어써 새 role의 실제 noteKill 집계를 검증한다.

### 조립에 필요한 비규칙 필드

| 필드 | 의미·사용처 |
|---|---|
| player.root.position | PlayerMotion의 발 위치와 명시적 총구/출처 좌표 |
| enemy.id, route.role | 출처 수신자 식별과 session.noteKill 역할 |
| profile, health, gear | 실제 원형·현재 체력·장갑 슬롯(시험은 빈 슬롯) |
| root.position/rotation | 숫자 발 위치와 실제 시체 자세/바닥 배치 |
| model.hitPose, hitVolumes, node.matrixWorld | 실제 HitPoseSource가 읽는 숫자 논리 포즈 |
| alive | finishEnemyDeath가 갱신하는 생존 래치 |
| clock, state, awareness, nextAlarm | 실제 perception/위협 반응의 시계·FSM·의심·경보 기한 |
| fovDegrees, seenCasualties | 통지 수신 시야각·시체 중복 관측 방지 |
| navigator.path/stop() | 경로 없는 고정 적의 이동 정지(배열 비움) |
| threat, sourceNotice, sourceNoticeReceiver | 실제 ThreatResponse·SourceNotice·수신자 등록 |
| enemy.weapon | 플레이어 총과 별개인 전리품 무기·예비탄 |
| combat.elapsed, ai.sounds.time | 비행과 피해 출처·인지 시계 동기화 |
| ai.enemies/sight/world | flight 전에 완성한 목록, FlatSpace 및 floor/revision 어댑터 |
| combat.cover | FlatSpace의 null 엄폐 계약에 위임 |
| combat.creditKill | 실제 session.noteKill(role,mapId)에 위임 |
| effect/projectile visual, presentation | 출력용 무동작/기록 콜백, null 연출 |
| session.raid.containers.proof | 실제 transfer가 읽는 시체 컨테이너 |

조립 파일에 각 입력 필드와 순서를 주석으로 설명했다. 숫자 node 행렬 갱신과 stop은
공간/이동 어댑터이며 피해·인지·처치 규칙을 흉내 내지 않는다. contacts 래퍼는 실제 contact를
먼저 호출하고 결과만 복사한다. 전리품별 소유 수량 증가와 빈 시체 컨테이너도 검사한다.

### Three/DOM 의존과 명세 차이

notifyDamage 본문을 그대로 damage-notice.js로 옮기고 AISystem이 위임한다.
ThreatResponse·SourceNotice·SoundField·enemyStateMethods·perceptionMethods는
Three/DOM 없이 실제 객체·메서드로 사용했다.
추가로 flight.advance가 요구하는 실제 bulletPassed도 bullet-notice.js로 그대로 추출했다.
이것이 명세의 명시적 추출 범위에 더한 규칙 분리다. 스텁 방지와 AISystem 생성자의 DOM
회피가 이유다. HEAD 본문 대비 일회성 12사례에서 호출 순서·인자·casualty 쓰기가 같았다.
실제 제품 AI 통지 시나리오 추적은 아래 표의 Claude 검증에서 b2와 같았다.

Claude 통합: ARCHETYPES의 허수아비 `appearance`를 외형 함수 대신 이름 `"scarecrow"`로 두고,
ai/enemy.js의 ENEMY_APPEARANCES가 외형 팩토리로 바꾼다. 그래서 규칙 표는 actors/·three에
닿지 않는다. acceptance-browser는 three import map 없이 두 콘텐츠 모두 통과한다(맨 이름
`three` import가 남았다면 브라우저에서 해석 실패). base·kane 표 직렬화는 HEAD와 같다(appearance 표기 제외).
실증 밖에는 Enemy/AISystem 생성자(모델·이름표·DOM), SightQuery(지붕·지형/Three ray),
courier·외형·무기 모델·HUD·피드백·오디오·미션/UI·메인 루프 의존이 남는다.

### 콘텐츠 실행 기록·결정성

| 항목 | 기본 pistol/scav | proofPistol/proofGuard |
|---|---|---|
| 방 | 20×18, 벽 1×2 | 26×22, 회전 벽 2×1 |
| 이동 | (-3,0)→(-2,0), 약 1m | (-4,-1)→(-3,-1), 약 1m |
| 발사 시각(s) | 0, 1.066667, 2.133333, 3.2 | 0, 1.083333, 2.183333, 3.283333 |
| 접촉 | 벽 차단 1회+헤드 3회 | 벽 차단 1회+헤드 3회 |
| 실제 피해/체력 | 16.8,16.8,1.4 / 35→18.2→1.4→0 | 24,24,2 / 50→26→2→0 |
| 처치·보상 | alive=false, kill 퀘스트 +1 | alive=false, 새 role kill 퀘스트 +1 |
| 전리품 | pistol×1, ammo9×6, scrap×2 | proofPistol×1, ammo9×6, scrap×2 |
| 저장 왕복 | 원래 ID 장부 15행 일치, 중복 0 | 원래 ID 장부 15행 일치, 중복 0 |

각 콘텐츠를 별도 자식 프로세스에서 2회 실행하여 기록 전체가 동일했다.
UUID는 저장 전후 실제 장부 비교에서는 그대로 두고 환경 간 출력에서만 등장 순번으로 정규화했다.
Node v24.13.1의 --no-experimental-global-navigator가 동작했다. window/document/
localStorage/location/navigator/requestAnimationFrame은 시작/종료 모두 미정의였고 설치하지 않았다.

### 워커 검증·표 동일성

개별 실행한 acceptance-path, content-pack(16사례), item-ledger, session-regression
(55단계, golden 변경 없음), progression(13퀘스트), architecture-boundaries(57파일,
예외 0 및 fixture), corpse-loot(188비교/1806호출), shot-math(864281비교),
space-contract(MovementSpace 및 ShotSpace 사례) 모두 통과했다.
추가 content-add 9사례, free-names·unused-imports·500줄·구문·diff 공백 검사도 통과했다.
수정·새 JS/MJS는 LF다.

HEAD 아카이브와 작업 트리를 base/kane별 각각 별도 프로세스로 import했다.
ITEMS·WEAPON_RULES·ARCHETYPES·BASE_AMMO·QUESTS·RECIPES의 깊은 값,
재귀 Object.keys 순서, 표·항목 동결 플래그가 모두 같다. PACK·PACK_ID·kane 덮어쓰기와
packText 치환 결과도 같다. 설치 없이 기존 node_modules를 HEAD 아카이브에서 참조했다.
일회성 검사 스크립트·HEAD 아카이브는 저장소 밖 Downloads에 있다.

### 실제 게임 단계별 보장과 남은 검증

Node↔브라우저 비교는 공용 조립의 환경 동등성만 보이며 제품 연결 검증을 대체하지 않는다.

| 단계 | 검사 | 기준 결과(기존 문서) | 이번 b3 결과 |
|---|---|---|---|
| 이동 | step-equivalence·시나리오 | §26: b2 시나리오 6개 난수 값·순서 같음; step-equivalence b2 별도 수치 미기록 | 시나리오 6개 b2와 같음(corpse-yields-to-gunshot 꼬리 1454/1458 알려진 HUD 한 프레임 잡음) |
| 사격·피격 표현 | fire 추적·경로 행렬 feedback hit/mark/hurt | §26: fire 차이 0, 지하실 행렬 0, 제재소 화염 시체 yaw 알려진 잡음 | fire 차이 0, 지하실·제재소 행렬 b2와 차이 0 |
| 처치·AI 통지 | corpse-yields-to-gunshot·경로 행렬·시나리오 통지 추적 | §25–26: 해당 시나리오 포함, HUD 한 프레임/시체 yaw 잡음 기록 | 위 시나리오·행렬에 포함, 알려진 잡음 외 차이 0 |
| 루팅·복원 | save-resume | §24: 수정 뒤 2회, 제재소 167행·지하실 24행, 시체 2개씩; b2 별도 수치 미기록 | 통과: 지하실 24행·시체 2개, A-B-C 장전 시계 일치(제재소 포함 전 사례 pass) |
| 환경 동등성 | acceptance-browser | 신규 시험, Node 기록이 기준 | base·second 기록 전체 같음, import map 없음 |
| 통합·렌더 | check --headless·전 맵 스모크 | 이전 카드 기준 문서 참조 | check --headless 통과, 스모크 5맵 ok(시간 측정값 외 b2와 같음) |

Astra diff 리뷰 반영: content-add 실패 사례는 표 평가 import만 검사하고 사례별 예외 메시지를
고정한다(이전에는 정상 사례 단언 실패도 통과로 쳤다). `Missing weapon rules` 검사를 지운 변형에서
missing-rules가 실패함을 확인했다. weapon-collision은 import 순서상 ammunition의 상속 검사가 먼저 잡는다.

워커는 지시대로 build.mjs·Chrome·npm install·git commit·golden --write를 실행하지 않았다. 빌드·브라우저 검증은 위 표의 Claude 실행이다.

## 28. E7b4 — 경계 검사기 완성 (2026-10-31)

기준: `engine/e7b`, HEAD `866ca5e`, 시작 작업 트리 깨끗함. 제품 코드 변경 없음.
워커가 검사기·fixture를 구현했고, Claude가 현재 역의존 4파일을 판정해 파일별 예외로 두었다.
문자열 오탐은 파일 해석을 esbuild로 바꿔 없앴다. **E7b는 실증 경로 완료로 판정한다.**

### 검사 범위와 예외

`tools/tests/architecture-boundaries.test.mjs`는 40 ROOTS에서 68파일을 추적한다.
proof-path의 dist 모듈 20개와 E7b3 규칙 모듈을 ROOTS에 보충했다.
정적 import(부수효과 포함)·re-export를 재귀 추적하며, 도달 파일 자체의 계층도 검사한다.
브라우저 전역, three·@dimforge/*, 동적 import, 역의존, 새/변경 SCC를 검사한다.
브라우저·패키지·계층 예외 모두 미도달·미사용을 검사한다.

| 목록 | 현재 값·이유·제거 카드 |
|---|---|
| ALLOWED | 비어 있음. 브라우저 전역 허용 없음 |
| IMPORT_ALLOWED | engine/physics.js의 @dimforge/rapier3d-compat만. PhysicsWorld 구현 경계 유지; E8 물리 어댑터 교체 시 제거 |
| LAYER_ALLOWED | platform/memory-storage.js: 환경 무관 저장소, 실증 경로의 계약 예제. 상시 허용이며 E8에서 재검토 |
| LAYER_ALLOWED | actors/hit-pose-source.js: Three/DOM 없는 숫자 포즈 복사. E8에서 lib로 이전하면 제거 |
| LAYER_ALLOWED | core/math.js·core/mixin.js: import 없는 순수 도우미. E8에서 lib/로 옮기면 제거 |
| LAYER_ALLOWED | ai/scheduling.js: 순수 decisionInterval 때문에 도달. 같은 파일의 advancePaths는 AISystem 조립. E8에서 파일을 나누면 제거 |
| LAYER_ALLOWED | combat/weapon-runtime.js: simulation/weapon-rules.js re-export만 사용. WeaponRuntime(표현 어댑터)은 실증 경로에서 호출되지 않음. E8에서 import를 weapon-rules.js로 바꾸면 제거 |
| KNOWN_CYCLES | 빈 목록. 866ca5e 확장 그래프의 SCC 재계산 결과 순환 0 |

순환은 Tarjan SCC로 계산하고 자기 import도 포함한다. 예외는 정렬한 파일 집합과
모든 내부 방향 간선을 함께 비교한다. 확대·같은 집합의 간선 추가·새 순환을 거부하며,
기존 순환이 사라지거나 바뀌면 stale known cycle로 목록 정리를 강제한다.
향후 순환 등록에는 이유와 제거 카드를 함께 적어야 한다.

역의존 금지는 main.js 및 game/core/world/audio/fx/dev/lab 접두, platform/actors 기본 거부와
파일별 예외, combat/ai/inventory 조립부 42파일이다.
실제 디렉터리 81파일 전수 분류·판별 근거는 [대조표](engine-boundary-audit-e7b4.md)에 있다.
수입이 순수한 ammo-switch와 crowd-yield뿐 아니라 scheduling, weapon-runtime,
cover, hud-ink, loot 등 혼합·표현 모듈도 금지했다. 분리된 규칙은 직접 허용한다.

### 워커 보고 위반과 Claude 판정

워커는 제품 수정 없이 다음을 보고했다. 모두 실제 유입 간선이 규칙/순수 부분만 쓰므로
금지 목록에는 남기고 파일별 예외(위 표)로 둔다. 금지 파일도 LAYER_ALLOWED로만 면제된다.

| 대상 | 실제 유입 간선 |
|---|---|
| combat/weapon-runtime.js | inventory/items.js, combat/shot-resolution.js, combat/projectile-flight.js, inventory/session/weapon-service.js (모두 weapon-rules re-export) |
| core/math.js | lib/geometry/rotated-rect.js, ai/enemy/perception.js |
| core/mixin.js | inventory/session.js |
| ai/scheduling.js | ai/enemy-state.js (decisionInterval) |

ai/archetypes.js의 `rangedTiming: "window"` 오탐은 파일 해석을 esbuild로 바꿔 없앴다.
파일마다 esbuild로 해석한다(한 파일, 모든 import external).
- 정적 import는 metafile 목록이다. 문자열·템플릿 속 `import` 글자는 의존성이 아니다.
- 브라우저 전역은 `define` 치환이다. 자유 식별자 참조만 바뀌므로 문자열·객체 키·멤버 이름·같은 이름의
  지역 변수는 접근이 아니다. `globalThis.window`(공백 포함)도 잡는다.
- 동적 import는 `supported: { "dynamic-import": false }`로 esbuild의 `__require` 도우미가 되므로
  문자열이 아닌 인자도 잡는다.

fixture는 다음을 확인한다.
- 통과: 전역 이름 문자열, 주석, 정규식, 객체 키, 지역 변수 `location`, 문자열 속 `import 'three'`.
- 실패: 문자열·URL 뒤 접근, `/'/` 뒤 접근, 나눗셈 뒤 접근, 제어문 뒤 정규식 다음 접근, `"/*"` 사이 접근,
  템플릿 `${window.location}`, 삼항, 공백 한정 이름, `"import"` 문자열 뒤 실제 `import "three"`, 비문자열 동적 import.
- 예외가 있는 금지 파일은 통과한다. 쓰이지 않는 계층 예외(도달하지만 금지 대상이 아님)는 실패한다.

fixture 파일은 디스크 임시 디렉터리 대신 scan의 `read` 옵션으로 메모리에서 읽는다.
임시 디렉터리 방식은 변이까지 54초 걸렸고, 지금은 약 1초다.

Astra 리뷰 3회에서 따옴표 비우기, 주석 정규식, 손으로 짠 lexer가 실제 접근을 숨겼다.
그래서 실제 파서(esbuild)로 바꿨다.

- 전역 표식은 실행마다 무작위라, 원문 문자열·이름이 표식을 흉내 낼 수 없다.
- 상대 .js만 따라간다. 루트 기준·패키지 경로(three·Rapier 외)는 `unfollowed import`, JSON·CSS는 `non-JS import`로 실패한다.
- 원문에 esbuild 도우미 문자열 `var __require =`가 있으면 동적 import로 보수적으로 실패한다.
- Astra 4차 리뷰: 표식 문자열 오탐, 루트 기준 import 누락, JSON·CSS 파싱 중단을 위처럼 고쳤다.

못 다루는 것: `globalThis[...]`, 문자열로 만든 코드(eval·new Function), 조건부 import 의미.

### 검증과 E7b 조건별 판정

`node tools/tests/architecture-boundaries.test.mjs`: fixture 108사례 통과,
검사 한 줄을 메모리에서 비활성화한 변이 20개 모두 fixture 단언 실패로 검출.
변이는 임시 모듈을 data URL로 import하며 디스크의 검사기·제품은 바꾸지 않는다.
실제 그래프 68파일, 순환 0, 위반 0으로 통과한다. check --headless 통과.
fixture는 실제 그래프 단언보다 먼저 실행하여 현재 위반이 검사기 검증을 가리지 않게 했다.

| 조건 | 근거·판정 |
|---|---|
| 수용 1 이동→발사→피격→처치→루팅→저장 | §27 두 콘텐츠 실제 규칙 실행·장부 15행 왕복, §24 제품 save-resume 근거 확보 |
| 수용 2 Three/Rapier/DOM/브라우저 전역 없는 Node | §25 기하 분리·§26 팩/전리품 분리·§27 전역 미설치 Node 실행과 import map 없는 브라우저 실행 통과. 정적 경계는 이 절의 검사기 |
| 수용 3 기존 브라우저 판정·표현 | §25–§27 Claude fire/행렬/시나리오·save-resume·스모크·환경 기록 비교. b4는 제품 코드 무변경 |
| 수용 4 두 번째 무기·적·방 | §27 second-content/cases만 추가, 엔진·어댑터 무수정 및 두 환경 결정성 근거 |
| P08 후반 콘텐츠·루팅·저장 | §24 소유권·복원, §26 규칙 분리, §27 add 충돌/누락·실제 noteKill·transfer·왕복 근거 확보 |
| P09 경계 | 직접/간접·브라우저·패키지·역의존·순환·예외 fixture 및 변이 검출 완료. 실제 그래프 위반 0, 남은 예외 6개는 이유·제거 카드(E8) 기록 |

보고 범위는 **실증 경로 완료**다. 게임 전체의 엔진 중립화 완료가 아니다.
P11 잔여: Enemy/AISystem 생성자(모델·이름표·DOM), SightQuery 지붕·지형/Three ray,
courier·캐릭터/무기 모델·HUD·피드백·오디오·미션/UI·메인 루프, 구르기·기타 이동,
나머지 무기·근접·수류탄·화염·맵 제작 API와 셰이더 이식 자료(E8).

명세 차이: 검사기를 보조 파일 2개(rules·fixtures, `.test.mjs` 아님)로 나눴다. 81파일 분류표는
[engine-boundary-audit-e7b4.md](engine-boundary-audit-e7b4.md)에 있다(워커 표는 한글이 깨져 Claude가
같은 분류에 소스 신호를 붙여 재생성). 워커가 500줄 제한 때문에
이 문서를 5파일로 나눴으나, 문서는 줄 제한 대상이 아니어서 Claude가 되돌렸다.

## 29. E7b 뒤 재측정과 S3 판정 (2026-10-31)

기준 d8825fe, 개발 빌드. headless Chrome, 2057×1117(사용자 표시 해상도), 레이드 시작 3초 뒤
5초 CPU 샘플링(200 µs). 함수별 집계 2회(차이 약 ±10%), 호출 트리 귀속 1회. 수치는 프레임당 포함 시간(ms).
적 수는 제재소 74, 지하실 85이고 측정 시점에 보이는 적은 둘 다 0이다.

| 항목 | 제재소 | 지하실 |
|---|---|---|
| FPS | 73–74 | 105–106 |
| 프레임 전체 | 10.9–12.1 | 8.4 |
| 렌더 | 6.7–7.5 (setProgram 2.7–3.0, 유니폼 업로드 1.3–1.5) | 2.4–2.5 |
| 시뮬레이션 | 4.1–4.5 | 5.8 |
| AISystem.update | 1.7–1.9 | 4.0 |
| Enemy.update | 0.9–1.1 | 3.2–3.3 |
| Enemy.update 아래 setPose (호출 트리) | 0.54 | 2.06 |
| setPose 아래 updateWorldMatrix (호출 트리) | 0.52 | 1.88 |
| CombatSystem.update | 1.0 | 0.9 |
| 경로 탐색 advancePaths (PathRequest.step) | 0.41 (0.38) | 0.10 (0.09) |
| 이동 충돌 resolveMove (Enemy.update 아래) | 0.26 (0.21) | 0.97 (0.72) |

원시 출력: 세션 스크래치 remeasure-e7b.txt, remeasure-e7b-2.txt, remeasure-tree.txt.

후보별 판정:
- 렌더(제재소 최대): GL 호출은 메인 스레드 렌더러 몫이다. Worker로 옮기려면 렌더러 전체(OffscreenCanvas)를
  옮겨야 해서 S3 범위 밖이다.
- 숨김 적 논리 포즈(지하실 최대, 약 2.1 ms): 모두 숨김인데도 courier setPose가 판정 앵커·무기 마운트
  Three 노드 행렬을 갱신한다(대부분 updateWorldMatrix). Worker로 보내려면 courier 포즈를 숫자 데이터로
  계산하는 분리가 먼저다. 이는 E8 AI(적 외형·포즈) 하위 카드 범위다.
- 경로 탐색: Navigation/PathRequest는 좌표와 공간 조회로 동작해 단일 경로로 분리할 수는 있다.
  그러나 이미 프레임 예산으로 잘려 있고 0.1–0.4 ms(프레임의 4% 이하)다. 격자 전달·결과 반환 비용을 넣으면
  이득이 작아 병목으로 고르지 않는다.
- 이동 충돌·AI 결정: Enemy 상태와 FSM 메서드 안에서 돈다. 분리 범위가 E8 AI와 같다.

**S3 판정: 잠정 보류.** 지금 단일 경로로 분리 가능한 후보(경로 탐색)는 병목이 아니다. 병목 후보
(숨김 적 논리 포즈)는 E8 AI 하위 카드의 숫자 포즈 분리가 먼저다. 계획 §5 S3 행대로 그 카드 뒤에 다시 잰다.

## 30. E8a — 플레이어 스태미나·속도·구르기 규칙 (2026-10-31)

기준: engine/e8a, HEAD 3184357. 착수 때 dist/game.js, dist/index.html,
dist/REEDLINE.html에 기존 변경이 있었으며 워커는 이 파일들을 편집하지 않았다.
워커 범위 구현·Node 검증 완료이며 제품 추적/브라우저/성능 검증 완료 판정은 대기한다.

### 허용 API와 경계

- simulation/player-stamina.js: initStamina, selectSprint, stepStamina,
  recoverStamina, movementSpeed, payRollStamina, holdRollStamina,
  PLAYER_MAX_STAMINA. import는 inventory/items.js의 MAX_WEIGHT/loadTier뿐이다.
- simulation/roll.js: Roll, ROLL_RULES, rollProgress와 표현도 공유하는
  FLIP_FROM/DIVE_DISTANCE/FLIP_END_SPEED. import는 같은 items.js뿐이다.
  active/invulnerable, tick, staminaCost/burden, start/commitStart,
  advance/move, cancel, snapshot/restore가 수치 API다.
- 두 파일 모두 Three/Rapier/DOM/브라우저 전역·입력 소비·난수 호출이 없다.
  architecture-boundaries ROOTS에 추가했다. 새 예외는 없다(70파일, 순환 0).
- PlayerController의 경로 탐색/진행·입력 소비·방향·보폭/위상은 기존 위치에 남는다.
  DodgeRoll은 state: Roll을 소유하고 표현·배치·콜백을 조립한다.
  기존 elapsed/cooldown/direction 접근자나 재수출 façade는 남기지 않았다.
  controller는 dodge.state.cooldown, roll-studio는 roll.state.elapsed을 사용한다.
  저장은 계속 dodge.snapshot/restore, 전투/사망은 pose/cancel을 사용한다.

### 필드 소유와 읽기·쓰기 전수 감사

스태미나 상태는 기존 PlayerController 객체가 계속 소유한다. 새 모듈은 그 객체를
state 인자로 받아 직접 갱신한다. 별도 객체/접근자/복제본을 만들지 않아 저장 복원과
외부 도구의 기존 필드 접근이 그대로이고, 저장되지 않던 래치를 재계산하지 않는다.
tireless는 초기 undefined를 유지하고 벙커 조립부만 true로 쓴다.
구르기 상태만 Roll이 소유하며 snapshot의 배열은 값 복사다. 세부 계약은 engine-contracts E8a.

아래는 수정 후 dist/js 전수 검색·문맥 확인 결과다. S=simulation/player-stamina.js,
P=actors/player-controller.js, R=simulation/roll.js이며 나머지 경로도 dist/js 기준이다.
S의 state는 제품 호출에서 같은 player 참조다. R:53은 flags 구조 분해 읽기다.
읽기/쓰기 양쪽이 있는 복합 대입은 양쪽에 적었다. 테스트 픽스처는 제품 사용처가 아니다.

| 필드 | 읽기 (파일:줄) | 쓰기 (파일:줄) |
|---|---|---|
| stamina | S:16,17,20,22,27,29,49,50; R:53(비용 비교 56); dev/dev-api.js:343; game/stamina-ring.js:6; game/traversal.js:403; inventory/raid-inventory-save.js:175 (29의 p.stamina는 저장 값) | S:8,16,27,49; inventory/raid-inventory-save.js:29 |
| exhausted | S:22 | S:10,17,20,29,50 |
| sprinting | S:26,35; P:256,260; ai/system.js:190,195,210; combat/cardboard-box.js:184; combat/combat-system.js:283,375,387; combat/grenades.js:105; game/stamina-ring.js:7; game/traversal.js:404 | S:9,21,45,52; P:129 |
| recoveryDelay | S:14,15 | S:11,14,28,46,51 |
| maxStamina | S:8,16; game/stamina-ring.js:7,28; inventory/raid-inventory-save.js:29 | S:7 |
| tireless | S:26,49 | game/traversal.js:99 |

### 순서·저장·동작 비교

구르기 시작은 자격/비용 검사 → 방향 정규화 → elapsed=0 → toss 난수 6회와
landing → commitStart(cooldown) → payRollStamina(비용/탈진/지연/달리기) →
aiming=false → cancelPath → onRollStart 순서다. 성공 시 toss 활성 1회,
axis.randomDirection 2회, turns 2회, height 1회이며 toss 비활성 때도 같다.
실패는 난수를 소비하지 않는다. HEAD 참조본과 실제 DodgeRoll의 난수 호출 시점 상태,
cancelPath/onRollStart 시점 상태·toss 결과도 비교했다.

player-movement.test.mjs는 HEAD 3184357의 스태미나/속도 블록과 DodgeRoll 본문을
참조본으로 담아 같은 입력 열에서 355,189건을 Float64 바이트로 비교했다.
걷기/waypoint·달리기·앉기·치료·조준·겹친 slowZone·tireless·탈진 3/25·회복 지연·
무게/한도 경계·burden 하한·쿨다운/활성 중 재입력·비용 부족·0 방향·10,000개 임의
Vector2 정규화·복원 범위/NaN/짧은 배열/null(새 객체/사용한 객체)을 포함한다.
resolveMove 입력 참조·곱셈 순서·반지름/높이·결과 거리와 상태 비변경도 고정했다.
저장 형식은 stamina 및 {elapsed,cooldown,direction:[x,z]} 그대로다.

proof-path에 별도 숫자 플레이어로 달리기 소모 → 구르기 비용 → 무적 구간 →
콘텐츠의 실제 FlatSpace 벽 충돌 → 쿨다운 거부/만료를 추가했다.
base/second 두 콘텐츠에 매 스텝 기록을 넣었고 각각 독립 프로세스 2회 기록이 같다.
acceptance-browser는 기존처럼 기록 전체를 비교하므로 새 기록도 자동 비교 대상이다.
워커는 Chrome 금지에 따라 브라우저 비교 자체는 실행하지 않았다.

개별 node 실행 모두 종료 코드 0: player-movement, player-motion, space-contract,
session-regression(55단계, golden 무변경), item-ledger, architecture-boundaries
(fixture 108개·변이 20개), acceptance-path(base/second), content-add(독립 9사례).
추가 free-names/unused-imports와 변경 범위 git diff --check도 통과했다.
새/수정 JS/MJS는 500줄 이하이며 수정 파일은 바이트 읽기로 CR 0을 확인했다.
기존 2천 줄 이상인 이 누적 상태 문서는 §16/§28과 같이 분할하지 않고 §30을 덧붙였다.

### 프레임 비용·미검증·명세 차이

프레임 비용 수치는 미측정이다. Chrome·빌드를 금지한 워커 범위에서 숫자를 추정하지 않았다.
걷기에는 상태 복사나 프레임별 새 상태 객체를 추가하지 않았다. 구르기 move는 기존
before Vector3 clone 대신 좌표 스칼라를 읽고 새 {next,yaw,moved}를 반환한다.
제재소/지하실 PlayerController.update 포함 시간 비교는 명세 §4 Claude 검증으로 남는다.
이동 추적 1057행 비교, 제품 입력/사망/저장 재개/편집기, 시나리오/fire/경로 행렬,
acceptance-browser/check --headless/스모크도 해당 담당 검증 대기다.
워커는 npm install, git commit, build.mjs, Chrome, golden --write를 실행하지 않았다.
명세 밖 기능 변경은 없다. 스태미나 소유권은 명세의 선택 사항에 따라 기존 객체 유지로 결정했다.

### Claude 검증 (2026-10-31)

- 이동 추적(`Downloads/e8a-move.mjs`, 지하실 수동 시계): 변경 전 3184357 기준 2회와 변경 뒤 기록이
  필터 뒤 1057행 모두 같다. update 안의 난수(구르기마다 6회)·`onRollStart` 시점 상태·입력 소비 순서 포함.
  스크립트가 구간 집계로 진입을 단언한 사례: 구르기(시작 2회 이상), 경로 이동, 비용 부족 구르기(시작 0·앉기 0),
  `tireless` 달리기·구르기, 경로 달리기, 구르기 중 저장·재복원. 이동 중 Escape는 갱신 실행만 확인하고
  Escape 미소비는 위 필터 비교(consume 기록)로 본다. `#mirror` 밖 위치 쓰기 0. 편집기 플레이→편집→플레이 전환(버튼 문구
  변화 확인) 뒤 이동한 위치 유지.
- 시나리오 6개: b3 기준과 같다(corpse-yields-to-gunshot 꼬리 1454/1458 알려진 잡음).
  fire 추적·제재소 경로 행렬 차이 0. 지하실 행렬은 1회차에 사격 지점 소수점 차이가 있었고
  재실행에서 차이 0(알려진 간헐 잡음).
- save-resume 통과, acceptance-browser base·second 기록 전체 같음, 스모크 5맵 ok(시간 값 외 같음).
- Astra diff 리뷰 반영: 테스트 참조 초기값을 HEAD 생성자 값으로 독립 고정하고 초기 상태를 단언
  (최대 스태미나 100→99 변이가 이제 실패). 비교 스크립트의 편집기 판정은 스폰 대비 실제 이동과
  모드 전환을 함께 요구한다.
- 프레임 비용(CPU 샘플링, 2057×1117): PlayerController.update 포함 시간 제재소 0.08 → 0.09 ms,
  지하실 0.07 → 0.06 ms. 잡음 범위이고 FPS도 같다(72 / 102–106).

## 31. E8b — 플레이어 맨손 주먹 규칙 (2026-10-31)

기준 engine/e8b, HEAD 2941c7b. 착수 전 수정된 번들 3개는 보존했다.
제품 변경: simulation/melee.js, combat/{combat-actions,combat-system}.js.
도구 변경: acceptance/proof-path.mjs, tests/{melee,acceptance-path,architecture-boundaries}.test.mjs.
문서 변경: 이 절, ENGINE_API, engine-contracts, engine-plan-v2의 E8 행.

### 허용 API·금지 의존·소유권

createMelee/startMelee/scheduleMelee/stepMeleeCooldown/stepMeleeLand/
selectMeleeTarget/rawDamage 및 MELEE_RULES가 수치 API다. import는 items.js의
세 상수와 lib/math/vec3.js뿐이다. Three/DOM/Rapier/브라우저 전역·난수·효과 호출은 없다.
ROOTS 등록 뒤 71파일·순환 0·위반 0, 새 예외 없음.
CombatSystem.melee가 cooldown/land를 단독 소유한다. 저장 형식은 그대로다.
초기 land=0은 종전 undefined > 0과 같은 판정이다. 옛 필드/접근자·재수출 façade는 없다.

### 필드 읽기·쓰기 감사

dist/js 및 tools 전수 검색. 이전 줄은 HEAD 2941c7b 기준이다.
저장·HUD·dev API·raid-inventory-save 및 기존 테스트에는 소비자가 없었다.
새 테스트의 옛 이름은 독립 참조본에만 있다.

| 이전 필드 | 읽기 | 쓰기 | 변경 후 |
|---|---|---|---|
| unarmedCooldown | combat-actions.js:79; combat-system.js:254 | combat-actions.js:80; combat-system.js:254 | melee.cooldown; simulation/melee.js:9 읽기, :10 쓰기, :16 읽기/쓰기 |
| strikeLand | combat-system.js:256 | combat-actions.js:90; combat-system.js:256 | melee.land; simulation/melee.js:14 쓰기, :19 읽기/쓰기 |
| 새 초기화 | 없음 | 없음 | simulation/melee.js:7 두 필드 0; combat-system.js:97 객체 소유 |

조립부: combat-actions.js:77 시작, :87 예약; combat-system.js:256 쿨다운, :258 적중 시계.
proof-path는 각 step에 새 두 필드를 복사해 기록하며 melee.test는 상태를 읽고 비교한다.
acceptance-path/acceptance-browser는 두 콘텐츠 기록 전체를 비교한다.

### 동작·참조·수학 근거

오디오 → 클립 → twist → 예약, head 후보 갱신 → 배열 순서 선택 → pause=0.4
→ head 조회 → 피해 계산 → deal 순서를 유지했다. elapsed 다음 쿨다운,
사망 반환 다음 land다. active는 지연 질의로 land 만료 시점에만 읽는다.
무장 중 land 음수 잔류, 사망 중 쿨다운 감소, 30프레임 뒤 미세 잔여도 보존한다.

from은 combat-actions.js:100에서 기존 p(root.position) 참조 그대로다.
DamagePipeline.deal은 hit를 그대로 반환한다. apply는 recordSourceHurt로 normal을 넘기며
SourceNotice.recordHurt는 source.root.position 및 normal을 복사한다.
실제 파이프라인 테스트에서 반환 hit/from 동일성과 이후 플레이어·normal 변경에도
출처 기억의 좌표/법선이 그대로임을 확인했다.

Vec3.distanceTo는 sqrt(dx*dx+dy*dy+dz*dz), normalize는 length||1의 역수 곱,
dot은 x*x'+y*y'+z*z'다. Three r180 Vector3와 피연산자·순서가 같다.
선택은 Vec3.copy로 읽으며 입력 객체에 Three 메서드를 요구하지 않는다.
HEAD 두 주먹 메서드와 update 첫 시계 블록을 독립 참조본으로 테스트에 보관했다.
Object.is 비교 822,950건: 거리 1.8 직전/정확/직후, cone 0.45 경계,
배열 순서·사망·차단·헤드/몸통·높이·같은 위치·법선 -0·무장·사망 시계·잔여,
2,500개 임의 배치(각 6적), 이동한 플레이어 위치를 포함한다.
길이 0은 cone에서 거부된다. 별도로 정규화 성분과 반대 법선 -0도 Three와 비교했다.
실제 조립 메서드는 skin import만 상수로 대체해 Node에서 실행하고,
실제 update의 시계 prefix를 읽어 독립 참조본과 비교했다.

### 검증·변형·실증

각각 node 실행, 모두 종료 코드 0: melee, damage-entry, damage-pipeline,
enemy-damage, hits-to-kill, architecture-boundaries, acceptance-path, content-add.
melee 메모리 변형 17개 모두 단언 실패: reach/cone/land/pause/eye/cooldown,
head/body 피해, 무장 억제, 쿨다운 감소, 배열 순서, alive, blocked,
거리 경계 포함 여부, 재시작 조건, land 단락 조건, 법선 부호.
경계 검사 fixture 108개와 기존 메모리 변형 20개도 통과했다.
free-names/unused-imports와 변경 범위 diff 공백 검사도 통과했다.

실증: base/second 각각 시작 승인 → 쿨다운 재시작 거부 → 8프레임 시계
→ 콘텐츠 FlatSpace 벽 뒤 적 제외/앞 적 선택 → 실제 DamagePipeline.deal 피해 7.
실제 enemyStateMethods/SourceNotice/ThreatResponse와 피해 반응도 실행한다.
기존 총격/처치에 영향을 주지 않도록 별도 숫자 적으로 시험한다.
각 콘텐츠 독립 프로세스 2회의 전체 기록이 같다. acceptance-browser도 기존 전체
기록 비교에 melee를 포함한다(브라우저 실행은 안 함).
FlatSpace blocked는 !!traceProjectile이며 lineClear의 부정이다.
게임 SightQuery.trace와 다른 끝점/지형/지붕 의미는 계약 E8b에 명시했다.

### 프레임 비용·명세 차이·외부 검증

프레임 비용은 미측정이다. update에 지연 active 질의 클로저가 추가되며
주먹 선택 때 Vec3 위치 복사와 결과 객체를 만든다. dt 정책 변경·최적화는 없다.
Claude 담당 제품 추적/경로 행렬·시나리오/fire·save-resume·acceptance-browser·
check --headless·스모크·CombatSystem.update 비용 비교는 실행하지 않았다.
빌드·Chrome·npm install·git commit·golden --write는 실행하지 않았다.
새/수정 JS/MJS는 500줄 이하, 수정 파일은 바이트 읽기로 CR 0을 확인했다.
기존 누적 문서의 500줄 초과는 §28/§30처럼 분할하지 않고 §31을 덧붙였다.
명세와 다른 기능/행동 변경은 없다. active 인자는 단락 평가 보존을 위한 함수다.

### Claude 검증 (2026-10-31)

Astra diff 검토의 테스트 공백 2건을 보강했다. deal 기록에 sourceId를 넣었고,
무장 단락 시험은 0.02~0.3 s 작은 단계로 land를 여러 프레임에 걸쳐 넘긴다.
active 조회는 만료 프레임에 감소 후 정확히 1회여야 한다.
실제 combat-system의 "land>0이면 감소 전 active 조회" 변형과 combat-actions의
sourceId "wrong-player" 변형을 임시로 적용해 둘 다 실패함을 확인하고 되돌렸다.
제품 주먹 추적(지하실, 수동 시계): 정면/거리 안팎/측면 55°·70°/연타/입력 발사/
무장 생략/벽 뒤(실제 sight.trace 차단 쌍 탐색)/죽은 적. 각 land 시점 전제를
단언했다. HEAD 2941c7b 기준과 바이트 동일하다.
e3c 시나리오는 e8a 대비 기존 잡음(corpse-yields-to-gunshot 1454/1458)만 다르다.
fire와 basement-map1/sawmill 경로 행렬은 동일하다. save-resume 종료 0,
acceptance-browser base/second 동일, 스모크 5맵 정상.
프레임 비용(2057×1117, basement-map1, 5 s 프로파일 2회): CombatSystem.update
HEAD 0.78/0.70 ms/f, E8b 0.76/0.73 ms/f로 잡음 범위다. fps 108 내외로 같다.

## 32. E8c — 무기 규칙 재수출 제거 (2026-10-31)

기준 engine/e8c, HEAD 7846146, 착수 작업 트리 깨끗함.
무기 규칙 소비자를 simulation/weapon-rules.js 직접 import로 바꿨다.
이름·순서·별칭·수치·게임 로직은 그대로다. enemy-fire의 혼합 import만
createWeaponInstance와 WeaponRuntime으로 나눴고 적 사격 로직은 바꾸지 않았다.
weapon-runtime의 9개 이름 재수출 블록을 제거했다. 그 이름의 내부 사용은 없어
추가 일반 import가 필요하지 않았다. WeaponRuntime 클래스와 기존 위임은 유지한다.
새 façade/어댑터는 없다.

변경 파일:
- dist/js/combat/{aim-rig-draw,combat-system,projectile-flight,shot-resolution,
  enemy-fire,weapon-runtime}.js
- dist/js/inventory/{inventory-html,items}.js 및 inventory/session/weapon-service.js
- tools/tests/{hits-to-kill,architecture-boundaries}.test.mjs
- docs/{ENGINE_API,engine-contracts,engine-migration-status,engine-plan-v2}.md

LAYER_ALLOWED의 combat/weapon-runtime.js만 제거했고 FORBIDDEN_FILES는 그대로다.
[E7b4 감사표](engine-boundary-audit-e7b4.md)의 weapon-runtime 행(54행)과
이 문서 §28의 예외·소비자 표(1992·2013행 부근)는 E7b4 당시 기록이다.
E8c에서 그 소비자를 직접 import로 바꾸어 예외를 제거했다. 옛 기록은 수정하지 않았다.

### 검증 결과와 범위

각 명령을 node로 개별 실행했고 모두 종료 코드 0이다.

| 테스트 | 결과 |
|---|---|
| architecture-boundaries.test.mjs | fixture 107개, 메모리 변형 20개 검출, 실제 그래프 70파일·순환 0·위반 0; 미사용 예외 검사 통과 |
| hits-to-kill.test.mjs | 맨몸 3발, 방호 1/2/3등급 4/5/6발 통과 |
| acceptance-path.test.mjs | base/second 각각 2회 전체 기록 동일; 이동·주먹·사격·처치·루팅·저장 왕복 통과 |
| melee.test.mjs | Object.is 비교 827,263건, 변형 17개 모두 검출 |
| content-add.test.mjs | 팩 평가 순서 및 잘못된 팩 정의 오류 포함 독립 9사례 통과 |

`grep -rn "weapon-runtime.js" dist/js tools/tests` 결과는 정확히 3곳이다.
enemy-fire.js:8 및 weapon-equipment.js:5의 WeaponRuntime import,
architecture-boundaries.test.mjs:75의 FORBIDDEN_FILES 항목만 남는다.
수정 JS/MJS는 모두 500줄 이하이고 수정 파일 전체를 바이트로 읽어 CR 0을 확인했다.
git diff --check 통과. 기존 CRLF가 있던 수정 파일도 LF로 정리했다.

### 제품·테스트 진입점의 평가 순서 분석

아래는 빌드 없이 소스 import 그래프를 선언 순서로 추적한 변경 전후 분석이다.
약칭: R=simulation/weapon-rules.js, W=combat/weapon-runtime.js,
C=simulation/weapon-cycle.js, I=inventory/items.js, M=simulation/melee.js.
W의 첫 의존성이 C이고 C의 첫 의존성이 R이므로, 종전 첫 도달은 재수출 간선보다
W→C→R을 먼저 지난다. 변경 후에도 R 자체와 그 의존성·표 생성 코드는 그대로다.

| 진입점 | R 첫 도달 경로: 변경 전 → 변경 후 | 보존하는 선후관계 |
|---|---|---|
| 제품 main.js | main→inventory/session→I→W→C→R → main→inventory/session→I→R | 첫 import platform/pack-choice.js의 selectPack 실행 → content/pack.js가 선택 소비·잠금 → R의 added("weapons", ...) 평가 |
| hits-to-kill.test.mjs | 첫 await load(W)→C→R → 첫 await load(R) | 직접 선택 없이 기본 팩 소비·잠금 → 무기 테이블 평가 |
| acceptance-path.test.mjs / node-run / proof-path | runProofPath의 병렬 load 목록에서 첫 R 도달 후보 C→R은 전후 동일; I 경유는 I→W→C→R에서 I→R로 단축 | selectCase(base/second)가 selectPack 직접 호출을 마친 뒤 runProofPath 실행 → 팩 소비·잠금 → 무기 테이블 평가 |
| melee.test.mjs | 정적 import M→I→W→C→R → M→I→R | 직접 선택 없이 기본 팩 소비·잠금 → 무기 테이블 평가; data URL 참조·변형 시험은 이미 평가된 같은 I 사용 |
| content-add.test.mjs | 자식의 첫 tables() import I→W→C→R → I→R | selectPack("proof", ...) 직접 호출 → 팩 소비·잠금 → 무기 테이블 평가; reserved-base/kane는 선택 단계 예외로 R 미도달 |
| architecture-boundaries.test.mjs | 첫 ROOT M→I→W→C→R → M→I→R | 제품 모듈을 실행하지 않고 소스를 해석하므로 팩 선택·소비·무기 테이블의 런타임 평가는 없음 |

proof-path의 Promise.all은 여러 import를 동시에 요청하므로 유일한 실시간 첫 도달
경로를 선언 순서만으로 단정하지 않는다. C→R, I 경유, session 경유,
shot-resolution/projectile-flight 경유 모두 선택 완료 뒤 요청되며,
R의 첫 직접 의존성 content/pack.js가 반드시 먼저 평가되는 조건은 같다.
content-add의 tables()는 await import(I)부터 순차 실행하므로 첫 경로가 고정된다.
ammunition의 상속 검사는 I와 R 모두에서 무기 테이블보다 먼저 유지되며,
weapon-collision의 Invalid inherited weapon 오류도 9사례 시험에서 유지됐다.

빌드·Chrome·npm install·git commit·golden --write는 실행하지 않았고
dist/game.js·dist/index.html·dist/REEDLINE.html은 수정하지 않았다.
실제 번들 모듈 배치 비교와 제품 브라우저 추적은 명세 §5의 후속 검증 범위다.

### Claude 검증 (2026-10-31)

위 산출물 미수정 기록은 워커 완료 시점 기준이다. 그 뒤 Claude가 검증용 dev 빌드를
만들었고, 커밋 전 프로덕션 빌드(`node build.mjs`)로 세 산출물을 다시 만들었다.
dev 번들 모듈 순서는 E8b 대비 `simulation/weapon-cycle.js`·`combat/weapon-runtime.js`
두 모듈만 뒤로 갔다(items가 weapon-rules를 직접 가져오므로). 두 파일의 최상위는
import·class·Object.freeze 상수뿐이라 부작용 순서가 바뀌지 않는다. pack-selection →
pack-choice → content/pack → weapon-rules 순서는 같다.
제품 추적: e3c 시나리오·fire·basement-map1/sawmill 경로 행렬 모두 E8b 기준과 동일.
acceptance-browser base/second 동일. check --headless(save-resume 포함) 통과. 전 맵 스모크는 이 카드에서 돌리지 않았다(§34 끝 정정).

## 33. E8d — 적 판단 주기 규칙 분리 (2026-10-31)

기준 engine/e8d, HEAD 3882f21. 착수 작업 트리는 깨끗했다.
ai/scheduling.js의 decisionInterval과 위 두 줄 주석을 글자 그대로
simulation/decision-interval.js로 옮겼다. import 없는 순수 함수이며
decisionPolicy, state, threat.active만 읽는다. 식·상수·분기 순서는 같다.
ai/enemy-state.js와 ai/enemy.js만 새 파일을 직접 import한다.
advancePaths 본문과 ai/system.js의 import는 그대로이며 재수출·어댑터는 없다.

경계 검사의 LAYER_ALLOWED에서 ai/scheduling.js 항목만 제거했고
FORBIDDEN_FILES에는 남겼다. 실증 경로는 이제 scheduling.js에 닿지 않는다.
[E7b4 감사표](engine-boundary-audit-e7b4.md)의 scheduling 행과 §28의
예외·소비자 표는 당시 기준 기록이다. E8d에서 파일을 나누어 그 예외를
제거했으며 옛 기록과 메모리 fixture는 수정하지 않았다.
ENGINE_API에 API, engine-contracts에 입력 세 필드·순서별 반환값,
engine-plan-v2의 E8 행에 이번 카드를 기록했다.

### 워커 검증 결과와 범위

다음 테스트를 각각 node로 실행했고 모두 종료 코드 0이다.

| 테스트 | 결과 |
|---|---|
| architecture-boundaries.test.mjs | fixture 106개, 메모리 변형 20개 검출, 실제 그래프 70파일·순환 0·위반 0 |
| acceptance-path.test.mjs | base/second 각각 2회 전체 기록 동일; 이동·주먹·사격·처치·루팅·저장 왕복 통과 |
| melee.test.mjs | Object.is 비교 827,263건, 변형 17개 모두 검출 |
| player-movement.test.mjs | 비트 일치 비교 355,195건 통과 |
| content-add.test.mjs | 독립 9사례 통과 |
| enemy-damage.test.mjs | 순수 계산 9사례·실제 takeDamage 34사례 통과 |

`grep -rn "decisionInterval" dist/js tools/tests tools/acceptance`는 5곳이다.
정의는 simulation/decision-interval.js:3 하나, import는 enemy-state.js:3과
enemy.js:4 두 곳, 호출은 enemy-state.js:121과 enemy.js:191 두 곳이다.
HEAD의 ai/scheduling.js 1–10행(주석 포함)과 새 파일 본문이 바이트 일치한다.
남은 advancePaths도 HEAD의 12행 이후와 일치한다.
수정 JS/MJS는 모두 500줄 이하이고 수정 파일 전체를 바이트로 읽어 CR 0을 확인했다.
git diff --check 통과. 동작·수치·실행 순서 변경은 없다.

acceptance 통과는 import 해석 확인이며 scheduled 판단 주기 값 검증은 아니다.
이번 워커는 값 보존을 원문 일치로 확인했다. 제품 추적·번들 평가 순서·브라우저
검증은 명세 §5의 후속 담당 범위다. 빌드·Chrome·npm install·git commit·
golden --write는 실행하지 않았고 세 번들 산출물도 수정하지 않았다.

### Claude 검증 (2026-10-31)

워커 뒤 Claude가 검증용 dev 빌드를 만들었고 커밋 전 프로덕션 빌드로 산출물을 다시 만들었다.
dev 번들 모듈 순서: E8c 대비 `simulation/decision-interval.js`가 옛 `ai/scheduling.js` 자리에
들어가고 scheduling.js는 ai/system.js 쪽으로 뒤에 간다. 두 파일 최상위는 함수 선언뿐이다.
제품 추적: e3c 시나리오는 알려진 잡음(corpse-yields-to-gunshot 1458/1454)만 다르고,
fire·basement-map1/sawmill 경로 행렬은 E8c와 동일. acceptance-browser base/second 동일.
check --headless(save-resume 포함) 통과. 전 맵 스모크는 이 카드에서 돌리지 않았다(§34 끝 정정).

## 34. E8e — 숨김 적 논리 행렬 즉시 갱신 생략 (2026-10-31)

기준 engine/e8e, HEAD 6929977(E8d). 착수 때 기존 Claude 개발 빌드가 담긴
dist/game.js·dist/index.html·dist/REEDLINE.html은 그대로 보존했다.
courier.setPose 마지막 분기에서 초기화가 끝난 숨김 상태의
refreshLogicalMatrices 호출만 생략했다. 보이는 상태·초기화·컬링 미지원
외형은 기존 경로를 유지한다. refreshLogicalMatrices·refreshAttachments·
setVisualActive 본문과 소비자의 갱신·행렬 연산 순서는 바꾸지 않았다.
프레임 캐시·dirty flag·새 접근점·재수출·어댑터를 추가하지 않았다.

변경 파일은 dist/js/actors/courier.js, tools/tests/visual-culling.test.mjs와
docs/{ENGINE_API,engine-contracts,engine-migration-status,engine-plan-v2}.md다.
숨김 하위 matrixWorld의 저장 값은 낡을 수 있고 읽는 쪽이 갱신하며,
가시성 복귀는 전체 갱신한다는 계약을 문서화했다. S3 행은 수정하지 않았다.

### 워커 검증 결과와 변형 시험

다음 테스트를 각각 node로 개별 실행했고 모두 종료 코드 0이다.

| 테스트 | 결과 |
|---|---|
| visual-culling.test.mjs | 기존 단언 유지; 숨김 setPose 직후 head 저장 행렬 불변, 세 소비자의 독립 첫 읽기·pose 뒤 root 재이동 시 비트 일치, 다른 읽기 없이 재표시한 전체 하위 행렬 일치 통과 |
| architecture-boundaries.test.mjs | fixture 106개, 메모리 변형 20개 검출, 실제 그래프 70파일·순환 0·위반 0 |
| acceptance-path.test.mjs | base/second 각각 2회 전체 기록 동일; 이동·주먹·사격·처치·루팅·저장 왕복 통과 |
| enemy-damage.test.mjs | 순수 계산 9사례·실제 takeDamage 34사례 통과 |
| melee.test.mjs | Object.is 비교 827,263건, 변형 17개 모두 검출 |

visual-culling은 readVolume·readFlightVolume·총구 getWorldPosition마다
서로 독립된 숨김/표시 쌍을 사용한다. 각 볼륨 읽기 전에도 새 pose를 적용해
이전 읽기의 도움을 배제했고 root 재이동 유무를 각각 확인했다.
항상 논리 행렬을 갱신하도록 조건을 바꾼 소스를 메모리의 data URL로만
import했다. 동일한 head 저장 행렬 불변 단언이 AssertionError로 실패하여
변형 1개를 검출했다. 이 변형은 제품 파일에 쓰지 않았다.

수정 JS/MJS는 500줄 이하이며 수정 파일을 바이트로 읽어 CR 0을 확인했다.
git diff --check 통과. 세 번들 파일의 착수 전후 SHA-256은 동일하다.
빌드·Chrome·npm install·git commit·golden --write는 실행하지 않았다.
제품 소비 시점 원시값 추적·브라우저·성능 측정은 명세 §5 후속 검증 범위이며
워커의 Node 검증으로 그 완료나 성능 개선 수치를 주장하지 않는다.

### Claude 검증 (2026-10-31)

워커 뒤 Claude가 검증용 dev 빌드를 만들었고 커밋 전 프로덕션 빌드로 산출물을 다시 만들었다.
소비 시점 원시값 추적(`Downloads/e8e-reads.mjs`, 수동 시계, performance.now 가짜 시계,
1500프레임, 90프레임마다 플레이어 사격, 매 프레임 뒤 숨김 적 최대 3명 첫 소비 탐침):
- 지하실: 29,223건(숨김 readVolume 9,000·readFlightVolume 9,016·muzzle 4,500, 표시 쪽 6,704, 가시성 전환
  기록 3건: 숨김→표시 2·표시→숨김 1). E8d 2회 기록이 바이트 동일했고 E8e 기록도 같은 바이트다.
  E8e 첫 실행 1회는 681프레임에 표시 적 patrol-37의 readFlightVolume 0~3 호출 4건이 추가됐다(그 4건을 빼면 순서·값 모두 기준과 동일). 그러나
  이어진 2회는 서로·기준과 바이트 동일했다. 같은 빌드 안의 도구 비결정성으로 본다.
- 제재소: 22,500건(모두 숨김 탐침), E8d와 바이트 동일.
제품 추적: e3c 시나리오·fire·basement-map1/sawmill 경로 행렬 모두 E8d와 동일(이번에는
corpse-yields-to-gunshot 꼬리 잡음도 없었다). acceptance-browser base/second 동일.
check --headless(save-resume 포함) 통과.

정정(2026-10-31): `tools/check.mjs`는 전 맵 스모크(`tools/headless/smoke.mjs`)를 부르지 않는다.
§32·§33과 위 표기의 "스모크 포함"은 틀렸다. E8e 커밋 뒤 dev 빌드로 스모크를 따로 돌렸고
(`e3a-results/smoke-e8e.json`), E8b 기준(`smoke-e8b.json`) 대비 시간 값(worstMs·frames)과
discToAim 외 차이가 없었다. E8c·E8d 개별 스모크는 돌리지 않았고, 그 누적 변경은 E8e에서 E8b와 비교했다.

프레임 비용(2057×1117, live-profile3 5 s, 각 2회, E8d → E8e):

| 맵 | courier setPose | Enemy.update | fps |
| --- | --- | --- | --- |
| basement-map1 | 1.84/1.85 → 0.24/0.27 ms | 3.24/3.38 → 1.58/1.58 ms | 107.8/107.4 → 107.4/107.2 |
| sawmill | 0.82/0.80 → 0.29/0.31 ms | 1.55/1.43 → 1.00/1.04 ms | 95.6/96.8 → 101.0/96.4 |

지하실 fps는 프레임 상한 근처라 그대로다. S3 재선정: §29의 병목 후보(숨김 적 논리 포즈)는
이 카드로 약 1.6 ms 줄었고, 남은 분리 가능 후보(경로 탐색 0.1–0.4 ms)는 병목이 아니다.
렌더는 OffscreenCanvas 전체 이전이 필요해 S3 범위 밖이다. 따라서 S3는 보류를 유지한다.

## 35. E8f — 도우미 이전과 층 예외 3개 제거 (2026-10-31)

기준 engine/e8f, HEAD 9b5524d. 착수 작업 트리는 깨끗했다.
다음 세 파일을 HEAD 원문 그대로 옮겼다. 함수·상수·이름·연산·실행 순서는
바꾸지 않았으며 옛 파일과 재수출 façade·별칭·잔여 어댑터는 남기지 않았다.

| 이전 | 새 위치 | HEAD 원문 바이트 비교 |
|---|---|---|
| core/math.js | lib/math/scalar.js | 833바이트 동일 |
| core/mixin.js | lib/mixin.js | 472바이트 동일 |
| actors/hit-pose-source.js | engine/hit-pose-source.js | 1,623바이트 동일 |

scalar는 스칼라·2D 수학 도우미 모음이며 시드 난수와 선분 거리도 포함한다.
판정 포즈 원천은 순수 수학이 아니라 matrixWorld.elements·updateWorldMatrix·
toArray 모델 API를 읽는 구현 어댑터다. 따라서 E7b4 제거 카드의 lib/ 대신
Rapier 구현인 engine/physics.js와 같은 engine/에 두었다. 계약은 계속
engine/contracts/hit-pose.js이며 simulation/은 구현을 import하지 않고
계약 모양으로만 받는다. 생성은 courier와 proof-path가 맡는다.
경계 검사기는 engine/ 전체를 별도 어댑터 층으로 구별하지 않는 한계가 있다.
새 위치 세 파일에는 Three·DOM import나 브라우저 전역 접근이 없다.

수학 직접 소비자 18파일·mixin 직접 소비자 11파일과 courier의 import 경로만
바꿨다(enemy는 두 목록에 포함). proof-path의 동적 경로 두 곳과
hit-pose.test의 import도 바꿨다. 현행 사용법 문서는 ENGINE_API 네 곳,
engine-contracts·geometry-library-contract·AGENTS의 지정 경로를 갱신했고
engine-plan-v2의 E8 행에 이 카드를 기록했다.

변경 파일 목록(중괄호 안은 같은 디렉터리의 파일):
- dist/js/actors/{courier,player-controller}.js
- dist/js/ai/{combat-advance,enemy,system}.js 및 ai/enemy/{decision,perception}.js
- dist/js/combat/{aim-rig,combat-feedback,combat-system,enemy-fire}.js
- dist/js/game/{performance-route,traversal-controls,traversal,world-query}.js
- dist/js/inventory/{inventory-ui,raid-inventory,session}.js
- dist/js/lib/geometry/rotated-rect.js
- dist/js/world/geometry/landscape.js 및 world/{ground-cover,harbor-quay,map-clinic,
  map-harbor,map-railyard,map-sawmill,railyard-freight,sawmill-landforms,sawmill-sites}.js
- 위 이전 표의 세 옛 파일 삭제와 세 새 파일 추가
- tools/acceptance/proof-path.mjs 및 tools/tests/{architecture-boundaries.test,
  architecture-boundaries.fixtures,hit-pose.test}.mjs
- AGENTS.md 및 docs/{ENGINE_API,engine-contracts,geometry-library-contract,
  engine-migration-status,engine-plan-v2}.md

ROOTS 두 항목은 새 경로로 바꿨다. LAYER_ALLOWED에서 세 예외를 제거하여
platform/memory-storage.js만 남겼고 IMPORT_ALLOWED의 Rapier 예외는 유지했다.
[E7b4 감사표](engine-boundary-audit-e7b4.md)와 이 문서 §28의 옛 경로·예외·
제거 카드 문구는 당시 기준 기록이다. 그 세 층 예외는 E8f에서 제거했으며
과거 기록은 수정하지 않았다.

fixture는 제품 예외 대신 메모리 안의 actors/fixture-adapter.js를 루트와
허용 목록에 넣는다. Three 금지 사례도 이 가짜 파일에서 forbidden import
three를 검출한다. fixture는 106개에서 104개로 줄었다. 제품 예외 3개를
가짜 어댑터 예외 1개로 대체하여 adapter 반복 검사 두 개가 줄어든 결과이며
검사 의미와 메모리 변형 20개는 유지했다. 미사용·도달 불가 예외 검사도 통과했다.

### 워커 검증 결과와 범위

다음 16개 테스트를 각각 node로 실행했고 모두 종료 코드 0이다.

| 구분 | 테스트·결과 |
|---|---|
| 지정 | architecture-boundaries: fixture 104개·변형 20개 검출, 실제 그래프 70파일·순환 0·위반 0 |
| 지정 | hit-pose: 수치 조회·Node courier·앵커 갱신 순서·탄도 scale/cache 통과 |
| 지정 | acceptance-path: base/second 각각 독립 2회 전체 기록 동일 |
| 지정 | visual-culling: 독립 첫 읽기·전체 재표시 비트 일치, 즉시 갱신 변형 1개 검출 |
| 지정 | enemy-damage: 순수 계산 9사례·실제 takeDamage 34사례 통과 |
| 지정 | melee: Object.is 비교 827,263건·변형 17개 검출 |
| 지정 | content-add: 독립 9사례 통과 |
| 지정 | player-movement: 비트 일치 비교 355,195건 통과 |
| 간접 소비 | enemy-death, engine-collision, item-ledger, player-motion, progression(13 의뢰), session-regression(55단계), session-storage, space-contract 모두 통과 |

간접 소비는 테스트의 정적·동적 경로와 실제 소스 import를 따라 확인했다.
session의 mixin, WorldQuery/FlatSpace의 rotated-rect → scalar,
enemy-death의 CombatFeedback → mixin 경로를 포함한다.
명세 §4의 옛 경로 검색은 지정 범위에서 0건이며 ./math.js·../math.js를
비롯해 상대 경로를 해석해도 삭제한 모듈을 가리키는 import가 없다.
세 이전 파일은 git show HEAD 원문과 바이트 동일하고, 소비자 본문은
import 경로와 LF 정리 외에 동일하다. 수정·새 JS/MJS는 500줄 이하이며
수정 파일은 바이트 읽기로 CR 0을 확인했다. git diff --check도 통과했다.

세 번들 산출물은 수정하지 않았다. 빌드·Chrome·npm install·git commit·
golden --write는 실행하지 않았다. 번들 배치·제품 추적·브라우저·전 맵 스모크·
agent 하네스 검증은 명세 §5 후속 담당 범위이며 이 워커의 완료 판정에 포함하지 않는다.

### Claude 검증 (2026-10-31)

워커 뒤 Claude가 검증용 dev 빌드를 만들었고 커밋 전 프로덕션 빌드로 산출물을 다시 만들었다.
Astra diff 검토의 지적 1건(AGENTS.md 구조 안내의 `core/ … mixin`)을 고쳐 `lib/` 줄을 넣고
engine/ 줄에 hit-pose-source를 적었다.
- dev 번들 모듈 순서: E8e 순서(`e3a-results/e8e-module-order.txt`)에서 옛 세 경로를 새 경로로
  바꾸면 E8f 순서와 완전히 같다(자리 이동도 없음).
- 제품 추적: e3c 시나리오는 corpse-yields-to-gunshot 꼬리 1454/1458만 다르고, fire·
  basement-map1/sawmill 경로 행렬은 E8e와 동일. acceptance-browser base/second 동일.
- 전 맵 스모크(`smoke-e8f.json`)는 `smoke-e8e.json` 대비 시간 측정값(worstMs·flightWorstMs·blastWorstMs·holdWorstMs·throwWorstMs·fuseWorstMs)·frames·discToAim 외 차이 없음.
- `tools/agent/live.mjs`를 별도 포트로 띄워 basement-map1 ready와 세션 대기까지 확인했다.
- check --headless 통과.

## 36. E8g — 적 근접 공격 규칙 분리 (2026-10-31)

기준 engine/e8g, HEAD 83a4d08(E8f). 착수 전 수정된 세 번들은 그대로 보존했다.
E8b(§31)에서 AI 카드로 남긴 적 근접 공격만 분리했다.
제품 변경은 dist/js/simulation/enemy-melee.js 추가,
combat/enemy-fire.js·ai/tactics.js·ai/enemy/decision.js다.
도구 변경은 tools/tests/enemy-melee.test.mjs 추가와
architecture-boundaries.test.mjs ROOTS 등록이다.
문서는 ENGINE_API·engine-contracts·engine-plan-v2와 이 절을 갱신했다.

### 경계·소유권·읽기/쓰기 순서

새 모듈은 동결 규칙 9개와 순수 값·판정 함수 5개뿐이다.
import·Three·DOM·실행 환경·난수·상태 쓰기는 없다.
기존 tactics에는 FIRING_RANGE_SCALE·rangedReach만 남긴다.
재수출 façade·별칭·잔여 어댑터는 없다.
decision의 combatTarget.rootY 판정과 enemy-fire-shot·melee-cues 소비자는 그대로다.
[E7b4 감사표](engine-boundary-audit-e7b4.md)의 tactics 분류와 §28은 당시 기록이며
수정하지 않았다. E8f(§35)의 경계 이전을 이어 이번 근접 규칙만 simulation으로 옮겼다.

| 단계 | 옛 순서 | 새 순서 |
|---|---|---|
| 사거리 읽기 | distance hypot → melee → state/attackIntent/canSee → 기본 reach, 거짓일 때만 aimTime → commit 거리 → 높이 | 동일; 기본/commit 판정만 canMeleeAttack |
| 거절 쓰기 | interrupt → meleeCueStarted=false → allyBlockedTime=0 → aimTime=0 → burst=0 | 동일, 조립부에 유지 |
| 준비 쓰기·읽기 | cooldown 검사 → windup 선택 → firingStance=true → meleeWinding=true → meleeCueStarted=true → aimTime 읽기·+=dt 쓰기 → aimTime 읽기·meleeWindup 쓰기 → aimTime 읽기·>= 비교 | 동일; windup 선택만 meleeWindup(profile) |
| 적중 효과·피해 | swing(root) → from/to 생성 → sight.clear(from,to) → 열린 경우 deal(target,raw,source,sourceId,from) | 동일; 타격선은 meleeLine, raw는 meleeDamage. 옵션 없는 기본 vision, from은 기존 적 위치 참조 |
| 적중 뒤 쓰기 | aimTime=0 → meleeCueStarted=false → cooldown=1.15 | 동일; recovery 규칙 사용. 차단되어도 실행 |
| 다음 프레임 | meleeWinding=false, cooldown=Math.max(0,cooldown-dt), meleeWindup 잔존 | 동일, 기존 update 앞부분 |

타격선 x·z의 +0과 y+1을 유지해 -0 처리도 Vector3.add와 같다.
Math.hypot 호출·피연산자·비교 연산자, dt 정책과 모든 필드 쓰기 위치를 보존했다.

### 워커 검증 결과

각 테스트는 node로 개별 실행했고 모두 종료 코드 0이다.

| 테스트 | 결과 |
|---|---|
| enemy-melee | 155사례·168프레임, 사건 2,113건, Object.is 비교 23,888건 동일; 메모리 변형 20/20 검출 |
| architecture-boundaries | fixture 104개, 변형 20개 검출, 실제 그래프 71파일·순환 0·위반 0·사용 예외 0 |
| acceptance-path | base/second 각각 독립 2회 전체 기록 동일 |
| melee | Object.is 비교 827,263건, 변형 17개 검출 |
| enemy-damage | 순수 계산 9사례·실제 takeDamage 34사례 통과 |
| player-movement | 비트 일치 비교 355,195건 통과 |
| content-add | 독립 9사례 통과 |
| visual-culling | 숨김 저장 행렬·독립 첫 읽기·전체 재표시 일치, 즉시 갱신 변형 1개 검출 |

enemy-melee는 HEAD 83a4d08의 상수·reach·조립 블록을 테스트에 고정했다.
실제 enemy-fire 소스의 distance 계산부터 selectAim 직전까지를 잘라
do/while(false)로 감싸 같은 스텁으로 실행한다. 레코드·적 필드 쓰기,
aimTime 읽기, interrupt·swing·clear·deal·Math.hypot만 순서대로 기록한다.
호출 인자 수·키 순서·피해 출처/대상/위치 참조·-0과 반환값도 비교한다.
그 밖의 객체 탐색·profile/root 재읽기·Vector3 메서드 접근은 기록하지 않는다.

지면·3D·commit 거리·높이 경계, named/special, 피해 undefined/null/0/27,
쿨다운·aimTime·weaponDry·시야/의도/상태 거절, 타격선 차단, 양 끝 x/z -0,
시계 누적·적중 다음 프레임 잔존·준비 중 시야/의도 상실을 포함했다.
시계 prefix는 기존 meleeWinding=false와 cooldown 감소 식을 그대로 수행한다.
고정 시드 탐색으로 1.4와 1.8 두 경계에서 hypot과 sqrt 제곱합의 실제 판정 차이를
찾아 사례에 넣었다. hypot 사건 기록은 그와 별도로 호출 제거도 검출한다.
새 모듈만 메모리에서 바꾼 규칙 상수 9개, 비교 연산자 4개, OR, aimTime 선행 읽기,
+0 제거, nullish 대체, sqrt 대체, named/special 반전 총 20개가 모두 단언 실패했다.
import·문법·컴파일 오류는 검출로 세지 않는다. 제품 파일에 변형을 쓰지 않았다.

ROOTS 등록은 의존성 경계 확인이며 실행 증명이 아니다. proof-path는 확장하지 않았다.
flinch/reaction·crowd yield·combatAdvance·사망·동결은 추출 블록 앞의 바뀌지 않은
코드이므로 새 테스트 범위 밖이다. 그 자연 교차는 명세 §5의 후속 제품 추적 범위다.
브라우저·제품 추적·전 맵 스모크·성능 검증 완료를 Node 결과로 주장하지 않는다.

수정·새 JS/MJS는 모두 500줄 이하이며 수정 파일을 바이트로 읽어 CR 0을 확인했다.
지정 검색의 정의는 새 simulation 파일과 테스트의 고정 참조뿐이며,
소비는 decision·새 테스트·문서 범위에 있다. enemy-fire는 canMeleeAttack 등 새 API를 직접 쓴다.
git diff --check는 이번 수정 범위에서 통과했다. 전체 작업 트리 검사는 착수 전부터
있던 번들 두 파일(game.js·REEDLINE.html)의 space-before-tab 오류를 보고한다.
착수 전후 세 번들 SHA-256은 동일하다.
빌드·Chrome·npm install·git commit·golden --write는 실행하지 않았다.

### Claude 검증 (2026-10-31)

워커 뒤 Claude가 검증용 dev 빌드를 만들었고 커밋 전 프로덕션 빌드로 산출물을 다시 만들었다.
- dev 번들 모듈 순서: E8f 대비 `simulation/enemy-melee.js` 한 줄이 추가됐을 뿐이다(최상위는
  Object.freeze 상수와 함수 선언).
- 적 근접 제품 추적(`Downloads/e8g-enemy-melee.mjs`, basement-map1, 수동 시계, performance.now
  가짜 시계): front·commit(swing 순간 1.4 < d ≤ 1.75)·out(물러난 다음 프레임 aimTime 0)·
  heavy(meleeDamage 27, deal raw 27)·weaponDry(도구가 플래그 설정)·wall(적중 한 프레임 전
  이동, swing 뒤 첫 타격선 clear 거짓, deal 없음) 전제가 모두 성립했다. E8f 빌드 2회 기록
  (13,901건)이 바이트 동일했고 E8g 기록도 같은 바이트다.
- 제품 추적: e3c 시나리오는 corpse-yields-to-gunshot 꼬리 1458/1454만 다르고, fire·
  basement-map1/sawmill 경로 행렬은 E8f와 동일. acceptance-browser base/second 동일.
- 전 맵 스모크(`smoke-e8g.json`)는 `smoke-e8f.json` 대비 시간 측정값·frames·discToAim 외 차이 없음.
- check --headless 통과.


## 37. E8h — 적 위치 소유자 (2026-10-31)

기준 engine/e8h, HEAD aeec8d2(E8g). §20·§21의 적 root.position 소유 기록과
§16 E5의 플레이어 위치 분리를 이어, 적 위치 원본만 EnemyMotion으로 옮겼다.
기존 절은 당시 기록으로 유지한다. 경로 탐색·회피·분리 계산과 회전은 그대로다.
EnemyMotion은 import 없이 일반 position을 소유하고 Enemy.place가 변경 직후
#mirror로 같은 Vector3에 동기 반영한다. 재수출 façade·직접 쓰기 fallback은 없다.

### W1–W9 쓰기 감사

| 지점 | 파일(dist/js/) | 옛 쓰기 | 새 쓰기 |
|---|---|---|---|
| W1 | ai/enemy.js | root.position.set(spawn...) | 같은 자리 motion 생성 → this.place(spawn...) |
| W2 | ai/route-follower.js | position.set(result...) | this.place(result...) 콜백, 진행 계산 뒤·누적 전 |
| W3 | ai/enemy/crowd-yield.js | !blocked일 때 p.set(next...) | 같은 조건 this.place(next...) |
| W4 | ai/system.js | pa.set(next...) | A 예산 차감 뒤 a.place(next...) |
| W5 | ai/system.js | pb.set(next...) | B 예산 차감 뒤 b.place(next...) |
| W6 | ai/system.js | q.set(enemyPoint...) | player.place 뒤 enemy.place(enemyPoint...) |
| W7 | combat/shot-resolution.js | root.position.y=floorAt(x,z).y+0.43 | rotation.z 뒤 같은 floorAt → target.place(기존 x,y,기존 z) |
| W8 | inventory/raid-inventory-save.js | root.position.fromArray(state.position) | enemy.place(state.position[0],state.position[1],state.position[2]) → yaw |
| W9 | dev/dev-api.js | e.root.position.set(spot...) | e.place(spot...) → navigator.stop |

제품 RouteFollower 생성은 Enemy 한 곳뿐이며 place 콜백을 주입한다.
finishEnemyDeath의 제품 호출은 damage.deal의 비플레이어 분기,
shot-resolution.commitContacts의 비플레이어 분기, dev-api의 enemy.kill이다.
모두 적 대상이다. 근접 hit.from·nearby·화염 hit.from 읽기 별칭과 기존 Vector3를
보존한다. W7은 xyz 거울 쓰기로 늘지만 x/z 값은 그대로이며 W8은 짧은 배열의
undefined도 보정하지 않는다.

### 변경 파일·fixture

제품은 위 표의 7개 파일과 새 simulation/enemy-motion.js다.
tools/tests/architecture-boundaries.test.mjs ROOTS에 새 모듈을 등록했다.
새 tools/tests/enemy-motion.test.mjs는 실제 Enemy/courier 생성·즉시 거울·객체
동일성·-0/NaN/undefined/경계값을 검사한다. 실제 RouteFollower와 crowd yield를
aeec8d2 본문 고정 참조와 비교하며 콜백 시점 blocked/bestWaypointDistance,
progressDistance 누적 전 상태, 이동량·resolveMove 인자·쓰기 뒤 재경로 좌표,
경로 없음·속도 0·dt=0, 이웃 차단 시 무쓰기를 확인한다.
실제 raidSaveMethods.restore도 생존/시체·짧은 배열·명시적 undefined로 실행해
HEAD fromArray 결과와 원본/거울의 축별 Object.is 및 객체 동일성을 확인한다.

proof-path.mjs·damage-pipeline.test.mjs·damage-entry.test.mjs의 일반 객체 적에
동적 this를 쓰는 place 메서드를 추가했다. proof-path는 복제 front 사망 뒤
원래 적의 좌표가 그대로임을 단언한다. enemy-death.test.mjs는 기존 사망 순서
단언을 유지하면서 y 쓰기 기록을 place 기록으로 바꾸고 floorAt 1회·인자,
place 1회·xyz·rotation 선행·x/z Object.is·fixture motion/거울 최종 값·기존
위치 별칭의 새 y 관찰을 추가했다. 그 밖의 fixture에는 새 입구가 필요 없었다.
문서는 ENGINE_API.md·engine-contracts.md·engine-plan-v2.md와 이 절을 갱신했다.

### 워커 검증

각 명령을 별도 Node 프로세스로 실행했고 모두 종료 코드 0이다.

| node tools/tests/…test.mjs | 결과 |
|---|---|
| enemy-motion | 실제 Enemy·경로/crowd HEAD 비교·실제 복원 통과 |
| architecture-boundaries | 104 fixture·20 변형 검출, 72파일·순환 0·예외 0 |
| acceptance-path | base/second 각각 독립 2회 기록 동일, front 사망 분리 단언 통과 |
| enemy-death | 사망 순서·place·원본/거울·별칭 통과 |
| damage-pipeline, damage-entry | 피해 적용·중복 처치·호출 지점 통과 |
| enemy-damage | 순수 9사례·takeDamage 34사례 통과 |
| enemy-melee | 155사례·168프레임·23,888 Object.is 비교·20/20 변형 검출 |
| melee | 827,263 Object.is 비교·17 변형 검출 |
| player-movement | 비트 일치 355,195건 통과 |
| visual-culling | 숨김 행렬·독립 첫 읽기·재표시·변형 검출 통과 |
| content-add | 독립 9사례 통과 |
| hit-pose | 수치 조회·실제 courier·앵커·flight cache 통과 |

명세 §4 직접 root.position 쓰기 패턴 검색 결과는 tracer-effects.js:81의
독립 탄 궤적 모델 1건, weapon-runtime.js:104–108,114–115의 무기 모델 7건이다.
플레이어 직접 쓰기와 적 직접 쓰기는 이 검색 결과에 없다.
별칭 재검사: route-follower position.set, crowd-yield p.set, system pa/pb/q.set,
shot-resolution position.y=, dev-api position.set 모두 0건이다.
raid-inventory-save의 유일한 fromArray(:133)는 사격 조준점 rec.target이며
적 위치 쓰기가 아니다. 적 거울 쓰기는 Enemy.#mirror의 v.x/v.y/v.z뿐이다.
정적 검색은 보증이 아니며 실행 중 쓰기 감시·Object.is·combatAdvance 순서,
save-resume 및 제품 추적·성능·스모크는 명세 §5 Claude 후속 검증으로 남는다.

새 테스트 초기 실행은 고정 참조 함수 선언 순서와 기록에 섞인 set 메서드 때문에
실패했고 테스트만 수정한 뒤 통과했다. 제품 동작 수정은 없다.
수정·새 JS/MJS는 모두 500줄 이하(최대 dev-api.js 408줄, 새 테스트 272줄),
수정 파일은 바이트 읽기로 CR 0을 확인했다. 기존 누적 문서는 그대로 유지했다.
착수 전 세 번들 변경은 보존하며 SHA-256 비교로 무변경을 확인했다.
변경 범위 git diff --check와 수정 제품 소스 free-names·unused-imports도 통과했다.
빌드·Chrome·npm install·git commit·golden --write는 실행하지 않았다.

### Claude 검증 (2026-10-31)

워커 뒤 Claude가 검증용 dev 빌드를 만들었고 커밋 전 프로덕션 빌드로 산출물을 다시 만들었다. 근거 파일은
`Downloads/e3a-results/`의 `e8h-*`다.
- 번들 모듈 순서(`e8h-module-order.txt`): E8g 대비 `simulation/enemy-motion.js` 한 줄 추가, 기존 상대 순서 동일.
- 실행 중 쓰기 감시(`Downloads/e8h-watch.mjs`, ready 뒤 모든 적 root.position에 x/y/z 접근자와
  변경 메서드 래퍼, `e8h-watch-{basement-map1,sawmill}.json`): `#mirror` 밖 쓰기 0건. 감시 끝의 음성 대조
  (#mirror 밖 의도적 쓰기 1건)는 검출됐다.
  - basement-map1: 쓰기 215,134건, 지점별 RouteFollower(W2) 62,838, 적–적 분리 W4(@57478) 4,327 ·
    W5(@57483) 4,455, dev teleport(W9) 88, finishEnemyDeath(W7) 2, 플레이어–적 분리(W6) 1.
  - sawmill: 쓰기 47,119건, W2 11,518, W4·W5 1,888·2,220, W9 77, W7 2, W6 1.
  - afterMovement 호출 중 같은 프레임에 W2가 먼저 있었던 경우 basement-map1 62,901회, sawmill 10,491회.
    나머지(65,753회·19,127회)는 선행 W2가 없던 호출이며, 도구는 이를 실패로 보지 않는다. 즉 순서 검사는
    "W2 → afterMovement가 실제로 일어남"만 보이고 afterMovement 뒤 W2(순서 역전)를 배제하지 않는다.
    순서 자체는 Enemy.update 안 동기 호출 구조와 워커의 RouteFollower 테스트로 본다.
  - 매 스텝·매 Enemy.update 직후 motion/root 축별 Object.is 일치, 두 객체 동일성 유지.
  - crowd yield(W3)는 자연 발생이 없었다(0회). W3는 워커의 실제 updateCrowdYield 테스트로 본다.
  - E8g 빌드에서 감시의 앞 버전(`e8h-watch-base.json`)은 쓰기 238,450건을 기록했고 #mirror 안은 0건이었다.
    그 빌드에는 motion이 없어 오류는 `no motion`만 보고됐으므로, 이것은 쓰기 위반 검출의 증거가 아니라
    쓰기 가로채기가 동작한다는 근거일 뿐이다. 위반 검출은 위의 음성 대조로 본다.
- 복원(W8, `e8h-restore.log`): save-resume 사본에 복원 직후 점검을 넣어, 저장 좌표 배열과
  motion·root.position이 축별 Object.is로 같음을 확인했다(sawmill B·C 74명, basement-map1 B·C 85명,
  각 시체 2 포함, 불일치 0). 기존 save-resume 단계도 모두 통과.
- 제품 추적: e3c 시나리오(`trace-e8h.json`)는 E8g와 값이 같고, 다른 84곳은 모두
  `corpse-yields-to-gunshot`의 호출 위치 행 번호(`game.js:70405` → `:70430`)뿐이다. fire와
  basement-map1/sawmill 경로 행렬은 동일. 적 근접 추적(`e8h-melee.json`)은 `e8g-melee-base-1.json`과
  바이트 동일. acceptance-browser(`e8h-acceptance.log`) base/second 동일.
- 전 맵 스모크(`smoke-e8h.json`)는 `smoke-e8g.json` 대비 시간 측정값·frames·discToAim 외 차이 없음.
- 프레임 비용(basement-map1, live-profile3 각 2회, `e8h-prof-{base,new}-{1,2}.txt`, E8g → E8h):
  AISystem.update 1.59/1.55 → 1.58/1.60 ms/f, fps 107.6/107.8 → 107.2/107.2. 각 5초·2회 측정에서
  큰 성능 저하는 관찰되지 않았다. 미세한 회귀나 개선 여부는 판단하지 않는다.
- check --headless 통과.


## 38. E8i — 수류탄·화염 규칙 분리 (2026-10-31)

기준 engine/e8i, HEAD 044043e(E8h). 착수 전 수정된 세 번들은 그대로 보존했다.
투척 계획 → 굴림 감속 → 폭발 피해 / 화염 지대 → 연소 누적·틱 피해 → 구르기 털기의
규칙만 simulation으로 옮겼다. 미리보기 충돌·물리 어댑터·연출·입력·쿨다운·소비·
AI 소리는 변경하지 않았다. 새 façade·재수출·잔여 호환 어댑터는 없다.

### 변경 파일과 소유권

- 제품: dist/js/simulation/grenade-rules.js·burn.js 추가,
  dist/js/combat/grenades.js·fire.js 수정.
- 도구: tools/tests/throwables.test.mjs 추가,
  architecture-boundaries.test.mjs ROOTS에 두 새 모듈 등록.
- 문서: ENGINE_API.md·engine-contracts.md·engine-plan-v2.md와 이 절.
  E8e–E8h 상태는 §34–§37의 기존 Claude 제품 검증 기록에 맞췄다.

새 모듈은 import·콜백 주입 없이 동결 상수, 순수 숫자 값 함수,
일반 {stacks,wait,ticks} 상태 전이만 가진다. Vector3를 받아도 메서드는 부르지 않는다.
물리 핸들·액터·공간 조회·피해·소리·씬 호출과 Map 소유권은 조립부에 남겼다.
inside의 외부 소비자는 dist/js·tools 검색 결과 0건이다. 내부 fixedUpdate가 쓰는
메서드는 유지하고 firesCovering으로 계산을 옮겼다. flat-space의 동명 메서드는 별개다.

### 호출·쓰기 순서

| 경로 | 옛 순서 | 새 순서 |
|---|---|---|
| plan | p → yaw → origin Vector3 → sampleTarget(false) → reach → floorAt 1회 → time·velocity → 반환 | 같은 자리 throwOrigin → Vector3, throwReach, throwVelocity로 계산; 외부 호출·반환 형식 동일 |
| settle 첫 착지 | 높이 → floorAt → 비교 → velocity → landed 쓰기 | aboveFloor 뒤 velocity → rollLanding → 같은 landed 쓰기; NaN 비교 보존 |
| settle 감속 | rolled·left → velocity → angularVelocity → speed·cap → 필요 시 setVelocity → 각속도 곱셈 → setAngularVelocity | rollLeft → 같은 물리 조회 → rollVelocity → 필요 시 setVelocity → rollSpin → setAngularVelocity |
| explode | 생존 적 배열 순서: chest·거리 → radius 검사 → traceSolid → deal, 이후 플레이어 → explosion → shake → floorAt·연출 | falloff만 blastDamage로 대체; 검사·호출·대상·키 순서 동일 |
| 화염 준비·정리 | 지대 age·만료 → player·생존 적 → 지대 수 → burn 생성/빈 잔불 삭제 → 틱 → 죽은 적 burn 삭제 | 조립부에 같은 순서 유지 |
| 연소 틱 | wait -= step → 양수면 건너뜀 → wait += tick → 불 안: ++ticks·조건부 stacks 쓰기 → 피해; 불 밖: ticks=0 → stacks-- → 피해 | burnStep이 같은 순서로 쓰고 {raw,inFire} 또는 null 반환, 그 뒤 기존 tick 호출 |
| 구르기 털기 | burn 조회 → 있으면 stacks=Math.max(0,stacks-rollShed) | 같은 자리 shedBurn의 stacks 1회 쓰기 |

Grenades.fixedUpdate의 fire.fixedUpdate → 물리·fuse·폭발/점화 순서는 그대로다.
첫 착지의 velocity는 2회, 이미 착지한 경우 1회, angularVelocity는 1회다.
높으면 물리 호출 없이 반환한다. 각속도 곱셈은 setVelocity 뒤에만 수행한다.

### 워커 Node 검증

아래 테스트를 각각 별도 node 명령으로 실행했고 모두 종료 코드 0이다.

| 테스트 | 결과 |
|---|---|
| throwables | 2,334사례(조립부 215, 함수 단위 2,119), 고정 시드 12개·1,200프레임, 사건 6,398건, Object.is 비교 213,072건 동일(Claude가 burn 스텁을 원본 Proxy로 고친 뒤 수치); 메모리 변형 39/39 검출 |
| architecture-boundaries | fixture 104개·변형 20개 검출, 실제 그래프 74파일·순환 0·예외 0 |
| acceptance-path | base/second 각각 독립 2회 기록 동일 |
| damage-entry | 고정 호출 지점·접촉당 1회 적용·commit 중 미적용 통과 |
| damage-pipeline | 규칙 단독·연출 순서·플레이어 조건·중복 사망·다중 적중 통과 |
| enemy-melee | 155사례·168프레임·Object.is 비교 23,888건·변형 20/20 검출 |
| melee | Object.is 비교 827,263건·변형 17개 검출 |
| content-add | 독립 9사례 통과 |

throwables는 HEAD 044043e의 상수와 plan·settle·explode·inside·shed·fixedUpdate·tick
본문을 테스트에 고정했다. 현재 조립부 소스를 잘라 new Function으로 만들고 동일한
스텁으로 실행한다. 새 규칙 모듈은 실제 파일을 import한다. 각 순수 함수도 독립 HEAD
식과 직접 비교한다. 키 순서·대상 동일성·from/normal 성분·-0·NaN을 포함한다.
Map 스텁은 set에서 값을 Proxy로 감싸고 get으로 반환한다. 생성 프레임의 지역 리터럴
쓰기는 감시되지 않으며, 이후 burn 필드 쓰기와 직접 shedBurn 쓰기는 기록한다.
인접 Float64 비트로 경계 양쪽을 만들고 실제 거리·높이차가 양쪽임을 단언했다.
Math.hypot 대체는 큰 유한 입력 및 고정 시드 수치 사례의 실제 계산 차이로 검출하며,
수학 함수 호출 자체를 추가 기록하지 않는다.

검출 변형 39개: GRENADE.damage/radius/throwRange, QUICK_THROW.reach/speed,
GRAVITY, BALL.radius, ROLL_DISTANCE, 앞 두 고리 몫·세 고리 배율·마지막 고리 축소/확대,
FIRE.seconds/tick/damage/maxStacks/stackFrom/afterDamage/rollShed,
고리 <= → <, aboveFloor·speed 비교 > → >=, Math.hypot 다섯 위치의 sqrt 제곱합 대체,
++ticks → ticks++, stacks 상한 제거, wait -=/+= 순서 교환, inFire 두 방향 반전,
0.45·1.45·0.1·0.04 변경이다. 새 모듈만 메모리에서 변경했다.
문법·import·컴파일 실패는 검출로 세지 않는다.

제외 또는 시험 위치를 제한한 변형과 이유:
- ?? 0 → || 0은 기존 배율이 모두 양수여서 동등 변형이다.
- 마지막 고리 몫 확대는 explode의 radius 선행 검사 때문에 조립부에서 도달할 수 없다.
  blastDamage 함수 단위 시험에서 거리 6.6의 0 대 38 차이로 검출했다.
- GRENADE.fuse·cooldown·bounceSoundRange/bounceSounds/bounceSoundGap은 추출한 경로가 읽지
  않는다. fuse 감소·입력·소리 소비는 범위 밖이다.
- BALL.restitution/friction/density는 addBall·미리보기, FIRE.reach는 생성자의 FIRE_RADIUS
  경로가 읽으므로 이번 변형 범위 밖이다. 그 밖의 규칙 상수는 제외하지 않았다.

지정 GRENADE/BLAST_RINGS/ROLL_DISTANCE/QUICK_THROW/BALL/FIRE 검색은 7파일·90행이다.
정의는 새
두 simulation 파일, 테스트의 고정 참조뿐이다. 소비는 grenades·fire·새 테스트·문서뿐이다.
free-names·unused-imports와 변경 범위 diff --check도 통과했다.
수정·새 JS/MJS는 모두 500줄 이하(최대 grenades.js 437줄, 새 테스트 360줄)다.
바이트 검사 결과 새 파일·수정 JS/MJS는 CR 0이다. fire.js는 작업 트리에서만 CRLF(autocrlf
체크아웃, HEAD 객체는 LF)였고 워커가 그대로 두었으나, 수정 JS는 LF 규칙이라 Claude가 LF로 바꿨다. 수정 문서 네 개는
착수 전후 모두 LF·CR 0이며 일괄 변환하지 않았다.
착수 전후 세 번들의 SHA-256은 동일하다. 빌드·Chrome·npm install·git commit·
golden --write는 실행하지 않았다. 제품 추적·브라우저·전 맵 스모크는 명세 §5의
Claude 후속 검증으로 남으며 Node 결과로 제품 검증 완료를 주장하지 않는다.

### Claude 검증 (2026-10-31)

근거 파일은 `Downloads/e3a-results/`의 `e8i-*`·`*-e8i.json`이다.
- Astra diff 검토 지적 2건(`e8i-astra-diff-review.md`)을 Claude가 고쳤다: 테스트 burn Map 스텁이 `{...value}`
  복사본을 감싸 생성 프레임의 변경을 잃던 것을 원본 Proxy로, 위 줄바꿈 기록. 재실행(`e8i-throwables.log`)
  2,334사례·비교 213,072건 동일·변형 39/39. Astra 재확인 지적 없음(`e8i-astra-diff-review2.md`).
- 번들 모듈 순서(`e8i-module-order.txt`): E8h 대비 `simulation/burn.js`·`simulation/grenade-rules.js` 두 줄 추가만.
- 투척물 제품 추적(`Downloads/e8i-throw.mjs`, 수동 시계·가짜 performance.now): 파편 일반·quick, 화염 1개
  (플레이어 불 안 → 구르기 → 밖 잔불, 체력 12 적 불 안 사망). 기준은 E8h 빌드 2회 바이트 동일
  (basement-map1 28,546건, sawmill 30,930건). 고리 피해는 sawmill 95·66.5·38, basement-map1 95·66.5.
  - sawmill: E8i 1회 바이트 동일.
  - basement-map1: E8i 4회 중 3회(`-2`·`-3`·`-4`) 바이트 동일. 첫 실행(`e8i-throw-new-basement-map1.json`,
    28,550건)은 rand 아닌 기록이 모두 같고, Math.random 호출이 4개 더 많았다. 난수열 순서로 맞추면
    1,200건의 rand 기록이 한 프레임 앞에 찍히고 끝에 4건이 더 있다. 같은 E8i 빌드의 다른 3회가 기준과
    같으므로 재현되지 않는 실행 흔들림으로 보지만 원인은 확정하지 못했다.
- e3c 시나리오(grenade-static-cover·grenade-door-cover 포함)는 `corpse-yields-to-gunshot` 호출 위치 행 번호
  84곳(`game.js:70430` → `:70473`) 외 동일. fire·basement-map1/sawmill 경로 행렬은 E8h와 동일.
- acceptance-browser(`e8i-acceptance.log`) base/second 동일. 전 맵 스모크(`smoke-e8i.json`)는 `smoke-e8h.json`
  대비 시간 측정값·frames·discToAim 외 차이 없음.
- 프레임 비용은 재지 않았다. 투척물·지대·잔불이 없으면 바뀐 규칙 함수에 도달하지 않고, 있는 동안에는
  착지·감속, firesCovering, burnStep 호출 경계가 더해진다.
- check --headless 통과(`e8i-check.log`).

## 39. E8j — 인벤토리 UI 조작 의도 분리 (2026-10-31)

기준은 engine/e8j의 2276388(E8i)다. 게임 기능 변경 없이 인벤토리 화면의
조작 판정만 환경 독립 모듈로 옮겼다. 워커 Node 검증 완료, 명세 §5의 Claude
제품 추적·브라우저·전 맵 스모크 검증은 후속 단계로 남는다.

변경 파일:
- dist/js/inventory/inventory-intents.js: 세션 읽기와 규칙으로 의도 값 반환.
- dist/js/inventory/inventory-input.js: 의도 소비, 기존 UI 쓰기·세션 변경 순서 유지.
- tools/tests/inventory-input.reference.mjs: 2276388 원문 고정, 출처 주석과 import 경로만 변경.
- tools/tests/inventory-intents.test.mjs: 실제 GameSession과 bind된 실제 UI 메서드 비교·메모리 변형.
- tools/tests/architecture-boundaries.test.mjs: 새 모듈을 ROOTS에 추가,
  inventory-input.js의 FORBIDDEN_FILES 등록은 유지.
- docs/ENGINE_API.md, docs/engine-contracts.md, docs/engine-plan-v2.md, 이 문서.

새 모듈은 weapon-mods·ammunition·items만 import한다. 세션을 변경하지 않고
DOM·window·document·performance를 쓰지 않는다. 기존 UI 메서드 이름과 외부 quick
소비자는 유지한다. 퀵슬롯·HTML·pointer-drag·세션 소스는 수정하지 않았다.

### 호출·쓰기 순서

clear는 clearPlacementPreview, action은 콜백 실행 뒤 notify를 뜻한다.
세부 입력·반환 계약과 전체 표는 engine-contracts.md E8j에 있다.

| 의도·경로 | 옛 호출·쓰기 순서 | 새 호출·쓰기 순서 |
|---|---|---|
| 탄약 힌트 | preventDefault → locate 2회 → dragging → stopPropagation → clear → 토글 2회 | ammoDropHint 안 locate 2회, 나머지 동일 |
| 아이템 attach | locate 2회 → dragging=false → clear → action(attachPart), dragOffset 유지 | itemDropIntent 안 조회 후 동일 |
| 아이템 load | locate 2회 → dragging=false → dragOffset=null → clear → action(loadAmmo) | itemDropIntent 안 조회 후 동일 |
| 아이템 equip/refuse | locate 2회 → slot → locate 1회 → dragging=false → clear → action(equip)/notify | 조회 3회, 동일한 쓰기·호출 |
| 아이템 merge | locate 4회 → dragging=false → action(merge), clear 없음 | itemDropIntent 안 조회 후 동일 |
| 아이템 grid | locate 4회 → closest(data-grid) → dropAt | itemDropIntent의 grid 후 동일 |
| 장비 칸 | dragging=false → dragOffset=null → clear → locate → equipment 읽기 → action/notify | 정리 후 slotDropIntent, 동일 |
| 격자 dropAt | placementAt → dragging=false → dragOffset=null → clear → action(transfer)/notify(빈 칸 부족) | placementAt 안 placementChoice 외 동일 |
| 우클릭 | locate → otherSide → 장착 중이 아니면 emptySlotFor → action(unequip/equip/transfer)/render | rightClickIntent 뒤 같은 action/render |
| quick | locate → raid → 대상 없으면 notify, 있으면 action(transfer) | quickTarget 안 raid 읽기 후 동일 |
| 메뉴 | close → locate → 항목 조회 → DOM 생성 → 메뉴 필드 쓰기 → window 구독 | itemMenuEntries 안 같은 조회 후 동일 |

허용 차이는 아이템 ondrop의 closest(data-slot) 조회가 attach/load 분기 전으로
옮겨지는 것, 그리고 부수 효과 없는 순수 아이템 규칙 평가 시점·횟수다.
세션 읽기·호출과 UI 쓰기·호출은 관찰 대상에서 제외하지 않는다.

### 워커 Node 검증

명세 §4의 아래 테스트를 각각 독립 node 명령으로 실행했고 모두 종료 코드 0이다.

| 테스트 | 결과 |
|---|---|
| inventory-intents | 301사례·전체 시간순 로그 문자열 비교 301건, 기록 21,033항목 동일; 비동등 변형 54/54 검출; 동등 변형 2개·602건 추가 비교 동일 |
| architecture-boundaries | fixture 104개·변형 20개 검출; 그래프 75파일, 순환 0, 예외 0 |
| session-regression | 기존 golden과 55단계 동일, --write 미사용 |
| item-ledger | 왕복·사망·버리기·탈출·장비·부품·탄약·중복 방지·dead shadows·v3 keys 통과 |
| session-storage | 통과 |
| acceptance-path | base/second의 이동·접촉·벽·사망·의뢰·전리품·ID 장부·결정성 통과 |
| content-add | 독립 9사례 통과 |

고정 참조가 HEAD 2276388과 주석·import 경로 외 동일함도 직접 비교했다.
실제 GameSession 두 개를 같은 직렬화 저장에서 복원하고 모든 inventoryInputMethods를
붙인 가짜 UI에 bind한다. UI 쓰기·메서드, 세션 메서드와 equipment/raid/upgrades/quickSlots
읽기, changed와 onChange, 이벤트·클래스·DOM 생성·스타일·메뉴 문구를 하나의 시간순
로그에 남긴다. 각 이벤트 조작 뒤 snapshot JSON·error, placementAt 반환값도 비교한다.
아이템은 ID, 함수는 <fn>, -0·NaN·undefined는 문자열로 인코딩한다.
참조 실행에 예외가 없음을 단언한다. 변형의 문법·import 실패는 검출로 세지 않는다.

변형은 새 의도 모듈만 메모리에서 바꾸고 실제 UI에 연결한다. 각 if 조건 반전,
equip·quick·메뉴의 조건, 병합 종류·동일 ID, stack과 범위 비교 경계,
external·빈 무기 칸의 || null 제거, 메뉴 사용 항목 제거, refuse 문구 변경을 검출했다.
다음 두 동등 변형은 실제 UI에서도 각각 301사례가 동일함을 확인하고 제외했다.
- attach/load 순서 교환: MOD_RULES와 AMMO_RULES의 키가 겹치지 않음을 단언한다.
  어느 아이템도 두 분기를 동시에 만족하지 않아 순서 교환으로 결과가 바뀌지 않는다.
- Math.hypot(dx,dy)를 제곱합으로 대체: dx·dy는 -1/0/1 정수뿐이므로
  중심 < 축 이웃 < 대각 이웃과 동률 관계가 유지된다. 정렬이 바뀌는 입력은 이 경로에 없다.

지정 grep은 Git 배포판의 grep -rn으로 실행했다. 총 10파일·48행이며
inventory-input.js에는 MOD_RULES·AMMO_RULES·fitsEquipmentSlot·FIREARM_SLOTS가 0건이다.
남은 사용은 새 의도 모듈과 범위 밖 기존 HTML·UI·정의·pointer-drag·세션이다.
free-names·unused-imports와 변경 범위 diff --check도 통과했다.
수정·새 JS/MJS는 각각 383·122·480·285·97줄이며 모두 CR 바이트 0이다.
문서 네 개는 착수 전부터 LF·CR 0이며 그대로 보존했다.

세 번들의 착수 전후 SHA-256이 같다:
- dist/game.js: 268445f43c88af291abd64f4168dd51ec92c317847e5a4016729ac0e29764001
- dist/index.html: f258fd9fe61490db1e493ca084305f4bc215c94aa2c6630b5a0a1b5d66985dea
- dist/REEDLINE.html: 65a98e4c39c8a07ee801db2a1c10ad3dcda3dc87657694715011387119fe20d8

빌드·Chrome·npm install·git commit·golden --write는 실행하지 않았다.

### Claude 검증 (2026-10-31)

근거 파일은 `Downloads/e3a-results/`의 `e8j-*`·`*-e8j.json`이다.
- Astra diff 검토 지적 없음(`e8j-astra-diff-review.md`). 새 테스트 재실행(`e8j-intents.log`) 301사례·21,033항목
  일치, 변형 54/54 검출, 동등 변형 2개 제외.
- 번들 모듈 순서(`e8j-module-order.txt`): E8i 대비 `inventory/inventory-intents.js` 한 줄 추가만.
- 인벤토리 제품 추적(`Downloads/e8j-inventory.mjs`, 실제 InventoryUI DOM 핸들러에 합성 이벤트): 기지 창고 38조작
  (부품 장착, 탄 호환·비호환 힌트와 드롭, 장비 칸 장착·거부·탄·부품, 장착 타일 위 드롭, 병합·같은 id,
  dragging 아님, 격자 대체, 창고 격자 호버·드롭 3칸, 점유 칸, 우클릭 5분기, quick 2, Shift 클릭, 메뉴 5종과
  split 실행, otherSide 3조합)과 raid 상자 8조작(외부↔가방 우클릭, quick, 외부 없음 quick, 메뉴). 초기 상태와
  매 조작 뒤 인벤토리 상태·오류·문구·드래그 필드·힌트·미리보기·메뉴를 기록. 스냅숏에서 `worldMinutes`(기지
  시계)와 `raid` 전체를 빼고 `raid.containers`만 남기며, 아이템 id는 등장 순서대로 `ID0…`로 바꿔 비교한다.
  E8i 빌드 2회 바이트 동일 기준(`e8j-inv-base-1/2.json`)과 E8j(`e8j-inv-new-1.json`) 바이트 동일.
- e3c 시나리오는 E8i 대비 `corpse-yields-to-gunshot.trace` 배열 길이 1454/1458과 끝의 rand 4건(기존 허용
  잡음), 그리고 호출 위치 행 번호 84곳(`game.js:70473` → `:70536`) 외 동일. fire·basement-map1/sawmill 경로 행렬은 동일.
- acceptance-browser(`e8j-acceptance.log`) base/second 동일. 전 맵 스모크(`smoke-e8j.json`)는 `smoke-e8i.json` 대비
  시간 측정값·frames·discToAim 외 차이 없음.
- 프레임 비용은 재지 않았다. 바뀐 코드는 인벤토리 화면 조작 때만 실행된다.
- check --headless 통과(`e8j-check.log`).

## 40. E8k — 미션·귀환 규칙 분리 (2026-10-31)

기준은 engine/e8k의 d2f14d6(E8j)다. 필드 미션의 준비 여부·필요 물품 문구·
채널 시간과 소리·중단 경계·HUD 문구만 순수 값 규칙으로 분리했다.
워커 Node 검증 완료이며 명세 §5의 Claude 제품 추적·브라우저·전 맵 스모크와
번들 모듈 순서·check --headless는 후속 검증이다. 빌드와 Chrome은 실행하지 않았다.

변경 파일:
- dist/js/campaign/mission-rules.js: ITEMS 이름만 import하는 상수·순수 함수.
- dist/js/campaign/mission-runtime.js: 규칙 소비; 기존 메서드와 호출·쓰기 순서 유지.
- tools/tests/mission-runtime.reference.mjs: d2f14d6 원문 고정, 출처 주석과 import 경로만 변경.
- tools/tests/mission-rules.test.mjs: 실제 GameSession·런타임의 시간순 로그 비교와 메모리 변형.
- tools/tests/architecture-boundaries.test.mjs: 새 모듈을 ROOTS에 추가.
- docs/ENGINE_API.md, docs/engine-contracts.md, docs/engine-plan-v2.md, 이 문서.

지점 고리 메시·applyBridge·지도 사진과 패널·DOM HUD·세션 진행·캠페인 정의는
수정하지 않았다. 지도는 실제 paintMap 메서드를 미리 채운 photoURL과 가짜 패널로
실행하여 문구와 exitReady·requirement 자기 호출 순서까지 비교했다.
applyBridge는 호출을 기록하는 스텁이며 연출의 실행은 후속 제품 검증 범위다.
지도별 덮어쓰기(sawmill bridge 이름, harbor 배 좌표)는 콘텐츠 데이터로서
다음 맵 제작 API 카드에서 다룰 후보이며 이번에는 런타임에 그대로 남겼다.

### 읽기·호출·쓰기 순서

함수별 입력·출력과 세부 순서는 engine-contracts.md E8k 참조.

| 경로 | 옛 순서 | 새 순서 |
|---|---|---|
| near | p.x/z → 거리 참일 때만 floorAt → p.y | withinRadius → 같은 지연 floorAt → floorClose |
| 필요 물품 | 모든 비용 count → 부족 항목만 count 재호출 | exitRequirement에서 순서·횟수 동일; radio는 count 없음 |
| 준비 시작 | exitReady → requirement → begin → cancelPath → cancelReload → clone → channel 쓰기 | 순수 값 계산만 이동, 동일 |
| 준비 완료 | requirement → consume → bridge·applyBridge → exitStates → changed → toast → radio 경보 | 조건·호출·쓰기 동일 |
| 귀환 완료 | channel=null → inventory.save → extract → queueMicrotask → onExit | 동일 |
| 채널 갱신 | moving·firing → near 또는 distanceTo·피해 → 중단/nextSound·emit → remaining → 완료 | 동일 |
| 자동 귀환 | near → exitReady → 고리 near → interactExit 또는 leftRing 쓰기 | 동일 |
| 송신 완료 | 격자·data → floorAt → containers → transmitted → changed → toast | 동일 |
| HUD·지도 | count → 선택 분기 문구·거리; 지점별 exitReady → 거짓이면 requirement | 동일 |

평범한 exit·mission·ITEMS·upgrades·raid 데이터 읽기의 시점·횟수만 달라질 수 있다.
own descriptor의 value를 실행 전후 단언한다. 위치 숫자 Proxy 읽기와 모든 세션·
런타임 자기 호출·channel/exitStates/upgrades/leftRing/raid 쓰기는 시간순 로그에 포함한다.
입력·toast·소리·저장·queueMicrotask·onExit·반환·HUD·지도 문구와 예외도 포함한다.

### 워커 Node 검증

아래 테스트를 각각 독립 node 명령으로 실행했고 모두 종료 코드 0이다.

| 테스트 | 결과 |
|---|---|
| mission-rules | 144사례·전체 로그 문자열 비교 144건·6,136항목 일치; 비동등 메모리 변형 48/48 검출 |
| architecture-boundaries | fixture 104개·변형 20개 검출; 그래프 76파일·순환 0·예외 0 |
| progression | 의뢰 13개 검증 통과 |
| session-regression | 기존 golden과 55단계 일치; --write 미사용 |
| item-ledger | 왕복·사망·버리기·탈출·장비·부품·탄약·중복 방지·dead shadows·v3 keys 통과 |
| acceptance-path | base/second 이동·접촉·벽·사망·의뢰·전리품·ID 장부·결정성 통과 |
| content-add | 독립 9사례 통과 |

변형은 새 규칙 모듈만 메모리에서 바꾸고 실제 런타임에 연결한다.
각 반지름·층 높이·CHANNEL_DRIFT·CHANNEL_SOUND_GAP·귀환 시간표·준비/송신 시간과
소리 숫자, 문구 각각, withinRadius/floorClose/count의 <→<=, 기본 || 4 제거,
raid의 ?. 제거, filter→전체 map, exitReady의 || 두 곳을 각각 &&로 바꾸면 실패한다.
문법·import 실패는 검출로 세지 않는다. 동등 변형 제외는 0개다.
near의 &&와 drift의 >는 런타임에 남는 식이므로 새 파일 변형 범위에서 제외한다.
미등록 type의 기본 귀환 시간·undefined 준비 제목, raid 없는 직접 exitReady,
기본 near 반지름, 양쪽 층 경계, 일반 채널과 귀환 채널의 서로 다른 중단 규칙도 포함한다.

지정 `grep -rn "EXIT_ZONE\|exitReady\|requirement(" dist/js`를 Git Bash에서 실행했다.
총 4파일·17행: mission-rules.js 2행(상수·함수 정의), mission-runtime.js 13행
(import·기존 메서드·준비·귀환·지도 소비), shelter-zone.js 1행(기존 기지 스텁),
raid-inventory.js 1행(기존 무전 방향 소비)이다. 새 재수출·façade·어댑터는 없다.

수정·신규 JS/MJS는 각각 65·380·255·406·98줄이며 바이트 읽기로 모두 CR 0을 확인했다.
문서 네 개도 바이트 읽기에서 CR 0이며 기존 LF를 유지한다.
고정 참조는 d2f14d6과 주석·import 경로 외 동일함을 직접 비교했다.
free-names·unused-imports와 변경 범위 diff --check도 통과했다.
세 번들은 착수 전후 SHA-256이 같고 기존 Claude 개발 빌드를 그대로 유지한다.
빌드·Chrome·npm install·git commit·golden --write는 실행하지 않았다.

### Claude 검증 (2026-10-31)

근거 파일은 `Downloads/e3a-results/`의 `e8k-*`·`*-e8k.json`이다.
- Astra diff 검토 지적 없음(`e8k-astra-diff-review.md`). 새 테스트 재실행(`e8k-mission-rules.log`) 144사례·6,136항목
  일치, 변형 48/48 검출.
- 번들 모듈 순서(`e8k-module-order.txt`): E8j 대비 `campaign/mission-rules.js` 한 줄 추가만.
- 미션 제품 추적(`Downloads/e8k-mission.mjs`, 수동 시계·가짜 performance.now, 적 park): sawmill·railyard·clinic·
  harbor의 모든 귀환 지점(맵마다 2곳 — free 4곳과 repair·powered·radio·fuel 각 1곳)에 대해 플레이어를 2.5 m 밖에 순간 이동시킨 뒤
  고리 중심으로 순간 이동해 자동 귀환(보행 경계 통과는 검증하지 않음), 준비 안 된 지점은 물품 부족 문구 → 물품 지급 → F 준비 채널(첫 지점은 W로 "작업 중단"
  뒤 재시작) → 완료, clinic 무전은 업그레이드 없을 때 "거점 무전 복구 필요" 뒤 `upgrades.radio`를 켜 준비·경보,
  harbor는 송신 채널 완료(완료 뒤 F 재입력은 update의 미송신 조건에 막혀 transmit 재시도 분기에 도달하지 않음). `session.extract`·`onExit`는 기록 뒤 삼켜 같은 출격에서 계속했다. 매 스텝
  계산하되 직전과 달라진 경우만 기록하는 update 반환 프롬프트·채널(title, remaining, duration, sound, nextSound, exit)·HUD 문구·exitStates·bridge, 그리고
  toast·sounds.emit·extract·onExit 사건을 기록(둘을 합쳐 맵별 1,835–2,331건). 시작 시 exit·upgrades·raid·exitStates·mission의 열거 가능한
  자체 속성을 얕게 검사해 접근자를 기록했고(실패 처리 없이 기록만) 기록 0. E8j 빌드 2회 바이트 동일 기준(`e8k-mission-base-1/2.json`)과 E8k
  (`e8k-mission-new-1.json`) 바이트 동일.
- e3c 시나리오는 호출 위치 행 번호 88곳(`game.js:70536` → `:70586`) 외 E8j와 동일. fire·basement-map1/sawmill 경로
  행렬 동일.
- acceptance-browser(`e8k-acceptance.log`) base/second 동일. 전 맵 스모크(`smoke-e8k.json`)는 `smoke-e8j.json` 대비
  시간 측정값·frames·discToAim 외 차이 없음.
- 프레임 비용은 재지 않았다. 바뀐 매 프레임 경로는 MissionRuntime.update의 함수 호출 경계(near·exitReady·문구)뿐이다.
- check --headless 통과(`e8k-check.log`).

## 41. E8l — prefab 배치 데이터 분리 (2026-10-31)

기준은 engine/e8l의 babab92(E8k)다. 벙커가 사용하는 네 prefab의 수치·문구·
충돌·상호작용 지점을 엔진 중립 배치 레코드로 옮겼다. 워커 Node 검증 완료이며
명세 §5의 Claude 장면 덤프·브라우저·전 맵 스모크·번들 순서 검증은 후속 작업이다.
빌드와 Chrome은 실행하지 않았고 기존 Claude 개발 번들은 유지했다.

변경 파일:
- dist/js/world/prefab-layouts.js: ITEMS 이름만 import하는 네 Layout 함수와 furniture.
- dist/js/world/prefabs.js: 기존 공개 함수가 options를 그대로 전달하고 공통 buildPrefab 사용.
- tools/tests/prefabs.reference.mjs: babab92 원문 고정; 머리 주석·import 경로 외 동일 확인.
- tools/tests/prefab-layouts.test.mjs: 독립 기대 레코드·고정 Three 참조·메모리 변형 비교.
- tools/tests/architecture-boundaries.test.mjs: 새 ROOT와 world 네임스페이스의 데이터 모듈 층 허용.
- docs/ENGINE_API.md, docs/engine-contracts.md, docs/engine-plan-v2.md, 이 문서.

경계 검사기는 world 전체를 렌더링 층으로 막으므로 새 데이터 파일 하나만 층 허용에
등록했다. Three·브라우저 전역·역의존·순환 검사는 계속 적용한다. 기존 범용 fixture는
자기 층 허용 목록으로 교체하므로 해당 빈 world 루트를 제외한 기존 구성으로 실행하고,
실제 그래프 검사에는 새 루트를 포함한다. 검사기·fixture 구현은 변경하지 않았다.

§40에서 넘긴 맵별 귀환 지점 이름·좌표 덮어쓰기는 지문·태그가 바뀌는 콘텐츠 변경이다.
이번 무동작 변경 범위 밖이며 이식 자료 카드에서 데이터 표로 다룬다.
다른 맵·geometry·무기·이름표·상자 모델·정적 배칭은 수정하지 않았다.

### 호출·쓰기·부품 순서

| 경로 | 옛 root.add/호출·쓰기 순서 | 새 parts/호출·쓰기 순서 |
|---|---|---|
| weaponRack | 벤치 box → 종류별 무기(position→rotation→add) → label | box → 종류별 weapon → label; 변환 쓰기 동일 |
| throwTable | 탁자 box → 종류별 cylinder → 뚜껑 box → label | box → 종류별 cylinder → box → label |
| trialItem | 상자(y→add) → label | cardboardBox → label; y 쓰기 동일 |
| gunBox | 바깥 box → 안쪽 box(끝 0) → label | box → box(8인자) → label |
| 공통 루트 | Group 생성 → name → position(x,0,z) | 동일 |
| label | 생성 → position.x → position.z → add | 동일 |
| addPrefab | root.add → colliders.push → stations.push → prefab 반환 | 동일 |

레코드 계산은 빌드 전에 끝나며 최종 장면·충돌·지점과 반환 키 순서를 보존한다.
colliders/stations는 레코드와 동일 참조이며 기본값은 Layout 함수 한 곳에만 있다.

### 워커 Node 검증

각각 독립 node 명령으로 실행했고 모두 종료 코드 0이다.

| 테스트 | 결과 |
|---|---|
| prefab-layouts | 85사례; 레코드·공개 함수·직접 빌더·addPrefab 각 85건, 빈 무기 캐시 공개 함수·빌더 각 4건: 총 348건·353,108성분 일치 |
| architecture-boundaries | fixture 104사례·변형 20개 검출; 그래프 77파일·순환 0·브라우저 전역 예외 0 |
| acceptance-path | base/second 각 2회; 이동·접촉·벽·사망·의뢰·전리품·원래 ID 장부·결정성 통과 |
| content-add | 독립 9사례 통과 |
| map-document-limits | 10경로: 출하 맵 및 용량·구조·개수·순찰/방·가시성·시작점 제한 통과 |

레코드는 키 순서를 포함한 JSON.stringify와 Object.is 성분 비교(-0 인코딩)를 사용한다.
장면은 자식 순서·type·name·변환·geometry parameters·모든 attribute/index 바이트와
material type/color·캔버스 그리기 호출을 비교한다. 기존 무기 템플릿의 첫 생성과 복제는
Euler의 ±0이 다를 수 있어 기본 비교는 양쪽 캐시를 채운 뒤 수행하고, 벙커 네 호출은
독립적인 빈 무기 캐시 세 개(참조·공개 함수·직접 빌더)로 추가 비교했다.

새 배치 파일만 메모리에서 바꾼 변형 96/96개를 검출했다. 각 숫자 리터럴 74개
(spacing/floor 기본값 포함), 문구·색상·이름 접두사 각 출현 15개, 키 순서 1개,
부품 순서 1개, first 부호 2개, 지점 z 오프셋 부호 3개다. 문법/import 오류는
검출로 세지 않으며 동등 변형 제외는 0개다. geometry args는 cylinder/box 7개,
gunBox 둘째 box만 8개임을 단언한다.

grep 패턴 `weaponRack|throwTable|trialItem|gunBox|buildPrefab`을 세 소스 파일에 적용한
결과 15행: prefab-layouts.js 정의 4행, prefabs.js import·빌더·공개 함수 6행,
map-bunker.js 기존 import·호출 5행이다. 새 façade·재수출·잔여 어댑터는 없다.
rg가 설치되지 않아 동일 패턴을 바이트에서 UTF-8로 읽은 파일에 정규식으로 검색했다.

수정·신규 JS/MJS는 63·62·94·241·105줄이며 바이트 검사에서 모두 CR 0이다.
기존 LF 문서 네 개도 CR 0을 유지한다. 세 번들은 작업 전후 SHA-256이 같다.
free-names·unused-imports 및 변경 파일 diff --check도 통과했다.
빌드·Chrome·npm install·git commit·golden --write·map-fingerprint --save는 실행하지 않았다.

### Claude 검증 (2026-10-31)

근거 파일은 `Downloads/e3a-results/`의 `e8l-*`·`*-e8l.json`이다.
- Astra diff 검토 지적 없음(`e8l-astra-diff-review.md`). 새 테스트 재실행(`e8l-prefab-layouts.log`) 85사례·353,108성분
  일치, 변형 96/96 검출.
- 번들 모듈 순서(`e8l-module-order.txt`): E8k 대비 `world/prefab-layouts.js` 한 줄 추가만.
- 대피소 장면 덤프(`Downloads/e8l-bunker.mjs`, 정적 병합 뒤 `__reedlineBunker.map`): 객체 140개마다 경로·type·name·
  변환·matrixWorld·visible·그림자·renderOrder·userData 키, geometry type·parameters·정점 수·모든 attribute와 index
  버퍼의 FNV 해시, material type·색·거칠기·금속성·투명도·텍스처(크기·캔버스 toDataURL 해시·repeat·offset·wrap),
  인스턴스 행렬 버퍼; 충돌 17개·지점 13개 전체 키. E8k 빌드 2회 바이트 동일 기준(`e8l-bunker-base-1/2.json`)과
  E8l(`e8l-bunker-new-1.json`) 바이트 동일.
- e3c 시나리오는 호출 위치 행 번호 88곳(`game.js:70586` → `:70630`) 외 E8k와 동일. fire·basement-map1/sawmill 경로
  행렬 동일.
- acceptance-browser(`e8l-acceptance.log`) base/second 동일. 전 맵 스모크(`smoke-e8l.json`)는 `smoke-e8k.json` 대비
  시간 측정값·frames·discToAim 외 차이 없음. check의 맵 지문(대피소 포함) 통과.
- 프레임 비용은 재지 않았다. 바뀐 코드는 대피소 맵 생성 때 한 번만 실행된다.
- check --headless 통과(`e8l-check.log`).

## 42. E8m — 이식 대비 문서와 자료 검사 (2026-10-31)

착수 기준: branch engine/e8m, HEAD 1ba4c58bc44780ec0e892aa215342f756e32a08a.
기존 수정 dist/game.js·dist/index.html·dist/REEDLINE.html 및 미추적
tools/porting/export-maps.mjs와 docs/porting/maps의 여섯 JSON을 보존했다.
이번 작업은 문서·검사와 headless 단계 연결이며 exporter·JSON 형식·게임 소스를 변경하지 않았다.

### 산출물과 계약 범위

- docs/porting/README.md: 자료 안내, 이식 순서, 검사 결과와 소유자의 미완료 검증.
- docs/porting/map-data.md: 여섯 맵 키·생성/추출/소비 경로·kind 목록·충돌 소비자 차이,
  보행면 우선순위, 문 local/world 변환, 지형 샘플 복원 한계, 누락/부분 자료 구분.
- docs/porting/engine-api-mapping.md: ENGINE_API 진입점과 engine-contracts의 계약을
  대응표 묶음으로 연결하고 규칙 보존·플랫폼 어댑터·렌더 재구현 경계를 구분했다.
  Godot 4.5/Unity 6000.0 공식 문서 12개를 대응 후보의 근거로 연결했다. 동등성 보장은 아니다.
- docs/porting/effects-catalog.md: 셰이더·비셰이더의 식·시간·패스·생성/갱신/종료,
  CPU/시야/방 공개 규칙과 렌더 최적화의 소유권·재구현 수용 조건.
- tools/tests/porting-map-data.test.mjs: 원본과 모든 독립 메모리 변조가 같은 validate 진입점을 사용한다.
- tools/tests/porting-map-schema.mjs: 공통 구조·지문·함수 마커·숫자/null·문 변환 검사.
- tools/tests/porting-map-regressions.mjs: 소스와 교차 확인한 개수·문 좌표·수리·난간 표본.
- tools/check.mjs: headless dev build 뒤, production 복원 전에 exporter --check를 일반 실패 단계로 등록.
- docs/ENGINE_API.md와 docs/engine-plan-v2.md: 자료 안내 및 E8m의 완료 범위와 후속 검증을 연결.

### Node 검사 결과

| 명령 | 결과 |
|---|---|
| node tools/tests/porting-map-data.test.mjs | 종료 0; 여섯 맵 구조·다섯 authored 지문·49/49 독립 변조 검출 |
| node tools/tests/architecture-boundaries.test.mjs | 종료 0; fixture 104·변조 20, 실제 그래프 77파일·순환 0·예외 0 |
| node --check tools/check.mjs | 종료 0; 문법 검사 통과 |

변조 검사는 resolved 세 배열의 누락/삭제(연결된 counts도 함께 줄인 경우 포함),
authored/resolved 한쪽 보행면 순서/높이, 양쪽 함수 마커의 제거/빈 값/타입/추가 키,
문 rotation 누락/null·parent 누락/null/성분 변경·entry 좌표 변경, harbor 출구 좌표 원복,
terrain 세 배열의 셀 null, loot/exits/stations 유효값 변경을 검출했다.
clinic doorway·basement 문 소유·harbor 난간·건물/animated 변환의 null도 검사한다.
각 사례는 예상 항목의 AssertionError를 확인하며 무관한 구문/import 예외를 성공으로 세지 않는다.
합법적인 null은 위치별로 허용하고, map.shadowBounds의 null/Infinity 등은 거부한다.
JSON만으로 모든 null의 발생 원인을 구분할 수 있다고 주장하지 않는다.

MJS 파일은 모두 500줄 이하·CR 바이트 0이다. 새 문서는 LF이며 기존 문서의 LF를 유지했다.
금지 경로는 작업 전후 SHA-256으로 비교한다. 기존 미커밋 변경은 되돌리지 않는다.

검토 지적 수정 후 위 세 검사를 다시 실행해 모두 종료 0을 확인했다.
한국어가 실제 `?`로 손실된 API 안내·계획 문장·본 절·참조 장부를 복구하고,
BURNING_FIRE의 소유자를 LightShowcase로 바로잡았다. 참조 장부 220개의 파일:줄과
심볼을 원 코드와 대조했으며, 보호 대상 424개 파일의 SHA-256이 작업 시작 때와 같았다.
수정한 Markdown 여섯 파일은 UTF-8·CR 바이트 0이며 기존 LF를 유지했다.

### 핵심 주장과 소스 재검증 장부

파일:줄·심볼 참조는 각 porting 문서의 참조 장부에 둔다. 아래는 핵심 계약별 대조 경로다.

| 계약 묶음 | 확인한 코드·심볼 |
|---|---|
| resolved 수집·중복 제거·기본값 | WorldQuery.constructor/addCollider, exporter EXPORT/map/resolved |
| 문 local home/parent와 world entry·동적 문짝/disabled | registerDoor/updateDoor/poseLeaf, harbor-yard/geometry.buildings, clinic-building, map-basement |
| sawmill 함수 클로저와 다리 수리 | map-sawmill.h/heightFn/enabled/repairRailings, sawmill-landforms.makeValleyHeight, MissionRuntime.applyBridge |
| 지형·보행면과 소비자별 샘플/경계 | WorldQuery._floorAt/canStand/resolveMove, Sight.trace/traceProjectile, PhysicsWorld.addTerrain, VisionFloor·VisionMask/PlayerVision |
| 생성 시 배치·런타임 조립 | ground-cover/sawmill-sites/harbor-quay, main·environment/animateMap, Traversal.initialize/extraLootRoot |
| AI/loot/실내 음향 | archetypes.encounterRoutes/sawmillEncounters/AISystem·Enemy.perception, initializeLoot, WorldAudio.setSpace/spaceFor·isIndoor |
| missionExits/원 exits/임무 목표 | MissionRuntime.constructor/paintMap, missionFor, WorldQuery.tags, dev-api 관측 |
| 비셰이더 연출·종료 | tracer·ProjectileFlight.advance/clear, animateMap, Graves, IrisWipe, LightShowcase, static/skinned/cache |
| 검사 연결·오류 누락 한계 | check.run·headless의 porting 단계·production 복원·최종 exit, exporter의 루프 끝 errors 검사, harness.navigate 초기화 |

authored/resolved의 차이, local 문 변환, 함수 마커 14개와 클로저 부재,
지형 보간/Float32/경계 처리의 차이, mission 출구 덮어쓰기, 생성 시 식생 배치,
populationRevision 분기, Rapier의 disabled/occludes 필터 부재와 정적 갱신 제약을 기록했다.
WorldVisibility의 complex 공개 범위와 visibilityPortals의 직접 소비 부재도 구분한다.
BURNING_FIRE의 실제 소비자는 LightShowcase다. 생성/갱신/루트 순회 정리는 연출 목록에 기록한다.

### 소유자의 미완료 최종 검증과 한계

빌드·Chrome·npm install·git commit·golden --write·지문 --save·전체 check는 실행하지 않았다.
Node 통과나 정적 코드 대조를 브라우저 검증 통과로 기록하지 않는다.
현재 exporter와 dev 빌드로 여섯 맵 --check, 각 맵 오류 누락 확인 로그가 필요하다.
별도 임시 사본에서 유효 숫자를 변조한 뒤 exporter exit 1, check 최종 exit 1 전달,
production 복원 실행도 검증해야 한다. 등록 코드 확인만으로 실패 전달 실증이 끝난 것은 아니다.
빌드는 dist 산출물을 쓸 수 있으므로 기존 번들 변경과 구분해 소스·JSON·지문·골든을 확인한다.
JSON 전체 비교는 현재 추출 결과와의 일치를 검사할 뿐, 누락된 장면·클로저 재구현이나
Godot/Unity 동등성을 증명하지 않는다. E8m 문서·Node 검사 범위를 E8 전체 이식 완료로 확대하지 않는다.

### Claude 검증 (2026-10-31)

- 작업 방식: 이 카드부터 Astra가 명세를 직접 확정(3회)하고 Sol과 diff 리뷰를 왕복했다(1회차 한국어 `?` 손실,
  2회차 AO 접촉 그림자 투명도 서술 지적 → Sol 수정 → 3회차 지적 없음). 내보내기 도구와 maps JSON은 Claude 산출물.
- `node tools/tests/porting-map-data.test.mjs`(`Downloads/e3a-results/e8m-porting-test.log`) 통과.
- `check --headless`(`e8m-check.log`) 통과, 새 단계 `porting map data`(export-maps `--check`: 여섯 맵을 실제 게임에서
  다시 내보내 커밋된 JSON과 바이트 비교) 포함. `dist/` 변경 없음(프로덕션 빌드 뒤 세 번들도 HEAD와 동일).

## 43. E8n — 엔진 사용법과 독립 실행 예제 (2026-10-31)

착수 HEAD는 `7e7abea5d09db1745a0ed2b141c364aacf82738d`이며 작업 트리는 깨끗했다.
기존 API를 조립한 tools 예제와 문서·검사를 추가했다. 제품 코드·팩·맵·번들·acceptance fixture는
수정하지 않았다. E8 전체 완료나 제품 확장 시스템 완성 선언이 아니다.

변경 파일:

- docs/engine-examples.md: 한국어 사용법, 다섯 주제의 실행 파일·검증 함수·소비자 근거,
  좌표/시간·실패·소유권·데이터 변경/기존 API 조립/제품 확장 경계.
- docs/ENGINE_API.md: 예제 링크, 표의 얕은 동결 범위와 가변 표·Sprite 공유 geometry 예외,
  팩/배치/행동/효과/Lifecycle 계약 정정.
- docs/engine-plan-v2.md: E8 행에 이번 완료 범위와 미실행 검증만 추가.
- docs/engine-migration-status.md: 이 기록. §42의 기존 미완료 검증은 유지.
- tools/examples/engine/content.mjs, room.mjs, behavior.mjs: 세 import 가능한 실행 함수/CLI.
- tools/examples/engine/cli.mjs: CLI 판별·JSON 출력·실패 exit.
- tools/examples/engine/room-layout.mjs: Node/브라우저 공용 배치.
- tools/examples/engine/validate.mjs: 실제 관측값에 적용하는 Node 단언.
- tools/examples/engine/effect-adapters.mjs: 예제 소유 Lifecycle 어댑터.
- tools/examples/engine/visual.mjs: 독립 WebGL 장면과 window.engineExample.
- tools/examples/engine/visual-prefabs.mjs: 실제 prefab 배열/레코드 identity·변환·순서·fillText 관찰.
- tools/examples/engine/visual-resources.mjs: 자원 identity·dispose 계수·이미지 준비/URL 오류·정리.
- tools/examples/engine/build-visual.mjs: 저장소 밖 빈 전용 폴더만 허용하는 예제 빌더.
- tools/tests/engine-examples.test.mjs, engine-example-visual-contract.test.mjs: Node/변이 검증.
- tools/headless/engine-examples.mjs: 빌드·GPU 장면 정상 절차·증거 보존·timeout/실패 exit runner.
- tools/check.mjs: headless dev build 뒤/production 복원 앞 일반 실패 단계 하나만 추가.

무기·적은 secondPack/secondContent와 runProofPath를 재사용한다. 실제 표 조회 diagnostics와
proof 기록을 분리하고 fresh 프로세스당 한 번만 실행한다. primary proof-target은 실제 사격으로
사망한다. 기존 punch-front의 health=0 보조 위치 복제 회귀 단계는 유지하며 실제 공격 처치로
확대하지 않는다. 원래 ID 저장 전후 검사는 기존 proof 내부, 출력 ledger의 정규화는 환경 간
전체 기록 비교용이다. 같은 팩 환경에서의 저장 왕복이며 제품 팩 전환 호환 보장이 아니다.

방은 네 기존 kind의 rack 두 개와 gunBox 두 개, 음수·소수 좌표와 명시/기본 floor·spacing을
검사한다. 실제 장면은 같은 배치를 buildPrefab/addPrefab으로 소비하지만 상호작용은 설치하지
않는다. 행동은 독립 ctx/leaves의 조건·행동 false·fallback true 순서와 양쪽 단락·args·ctx 변경,
빈 seq/sel·없는 leaf를 검사한다. 제품 LEAVES를 복제하거나 팩에 등록하지 않는다.

효과 어댑터는 update 한 곳에서만 초 단위 갱신한다. stop 뒤 입자는 계속 갱신해 done 때 제거하고
Flash는 수명 뒤 숨긴 상태로 같은 객체를 유지한다. 재시작은 show(Infinity) 뒤 show(0)이다.
reset은 제거/flush 직후 기준 복귀 기록을 남기고 새 세대를 만든다. 실제 dispose 이벤트·parent·
fxMaterials 및 이전 세대의 갱신/해제 횟수를 관찰한다. 공유 캐시는 남기고 이름표 Sprite의
geometry는 해제하지 않는다. ready는 실제 map image 상태·URL별 로딩 실패와 compile/render/
console.error를 검사한다. 이 브라우저 구현은 아직 실행하지 않았다.

### 워커 검증 결과

아래 실제 명령은 모두 종료 코드 0이다. 새 테스트는 수정 후 다시 실행했다.

| 명령 | 결과 |
|---|---|
| node tools/tests/engine-examples.test.mjs | content fresh 2회 전체 정규화 기록 동일, 세 실행 함수/CLI·import 무실행, 선택 잠금 2종·unknown fallback, 기존 content-add 9사례 재사용, 출력 realpath/junction/빈 폴더 검사; 변이 8/8 검출 |
| node tools/tests/engine-example-visual-contract.test.mjs | update 1회/프레임·age·stop 뒤 소멸·Flash 재시작/대기·dispose 1회·parent 제거; 결함 2/2 검출. GPU/텍스처 검사가 아님 |
| node --no-experimental-global-navigator tools/examples/engine/content.mjs | damage=20, cycle=0.2, health=50, ammo9/권총 handling; rounds 12→11→10→9, primary 사망·roundtrip=true |
| node --no-experimental-global-navigator tools/examples/engine/room.mjs | 배치 레코드 4개 JSON |
| node --no-experimental-global-navigator tools/examples/engine/behavior.mjs | 거리 1/5의 true 결과·호출 로그·ctx 변경 JSON |
| node tools/tests/acceptance-path.test.mjs | base/second 각 2회, 실제 이동·명중·벽·사망·의뢰·전리품·원래 ID·결정성 |
| node tools/tests/content-add.test.mjs | 격리 9사례 |
| node tools/tests/architecture-boundaries.test.mjs | fixture 104, 변이 20, 실제 그래프 77파일·순환 0·예외 0 |
| node tools/tests/prefab-layouts.test.mjs | 85사례·353,108성분·변이 96/96 |
| node tools/tests/engine-lifecycle.test.mjs | 통과 |
| node tools/tests/session-regression.test.mjs | 기존 golden 55단계 일치; --write 미사용 |
| node --check (신규/수정 MJS 15개 각각) | 전부 통과 |
| node tools/lint/unused-imports.mjs (같은 15파일) | no unused imports |
| node tools/lint/free-names.mjs (같은 15파일) | no free names |
| git diff --check 및 바이트/행 수·문서 링크·보호 경로 검사 | 신규/수정 MJS 500줄 이하·CR 0, 새 md LF·기존 md 줄바꿈 유지, 금지 경로 변경 없음 |

동일 validateContent에 damage diagnostic·shots.rounds·ledger 소유 위치를 각각 변조해 해당 필드의
AssertionError를 확인했다. validateRoom에는 station.x offset 변이, validateBehavior에는
near 반환·tree args·act 반환 변이를 넣었다. leaf 이름 변이는 지정 없는 leaf 예외로 확인했다.
동일 validateAdapters에 종료 시 dispose 누락/stop 뒤 update 누락 구현을 주입해 각 단언 실패를
확인했다. 제품/기대값을 함께 고치지 않았고 무관한 import 오류나 mock의 임의 예외는 검출로
세지 않는다. CLI import는 출력도 없고 콘텐츠 선택/실증 실행도 하지 않는다.

### Claude 후속 검증 — 미실행

제품/예제 빌드·Chrome·npm install·git commit·전체 check·golden --write·지문 --save는
실행하지 않았다. 독립 장면의 GPU/텍스처·사진·실제 해제/캐시 재생성 증거는 아직 없다.
runner의 정상 검사, 실제 HTTP texture 누락에 따른 ready reject/URL 보존과 비영 종료,
별도 임시 사본의 check 실패 전달·production 복원 로그가 필요하다.
이어 check --headless, 별도 전 맵 smoke, base/kane 새 프로필의 production 벙커·dev sawmill
30 step, 마지막 production 복원/LF/경계 재검사가 남는다. E8m exporter의 마지막 navigate
오류만 확인하는 한계도 그대로다. Chrome 핸들 반환 전 시작 실패는 하네스 정리 한계로 보고한다.
무기 외형/음향/UI, 적 전체 AI·출현, 임의 실내 방과 제품 bloom/depth 연결은 이번 검증 범위 밖이다.

### Claude 검증 (2026-10-31)

- Astra 차이 검토 2회차 "지적 없음" 뒤 확인했다.
- node 시험: engine-examples(변이 8/8), engine-example-visual-contract(결함 8/8). CLI content/room/behavior 종료 코드 0.
- 브라우저 예제 실행기(dev 빌드, HeadlessChrome 156): pass, errors.json 빈 배열. 섬광·입자·방 스크린샷에서 효과가 보인다.
  증거는 `Downloads/e8n-results/examples/`.
- 스모크(`e3a-results/smoke-e8n.json`)는 E8l과 프레임 수·최악 프레임 시간 외 같다.
- 프로덕션 빌드 뒤 dist 변화 없음. `node tools/check.mjs --headless` 전체 통과(engine examples 단계 포함),
  로그 `Downloads/e8n-results/check.log`.
- 실패 전달 항목과 `?pack=` 팩별 제품 회귀는 이번에 따로 실행하지 않았다.

## 44. P11 — 최종 수용 시험과 잔여 의존 보고 (2026-10-31)

브랜치 engine/p11. 잔여 Three/DOM/브라우저 의존은 Astra가 코드 집계로
[engine-residual-dependencies.md](engine-residual-dependencies.md)에 정리했다
(dist/js 272파일 중 Three import 114, Rapier 1, 브라우저 전역 55; Claude가 파일 수와 import 수를 다시 셌다).
완료 범위는 **실증 경로 완료**이며 게임 전체 엔진 중립화가 아니다.

### 최종 수용 시험 (계획 §1, P11)

- 1–2 Node 실증 경로: `acceptance-path.test.mjs` base/second 통과(전역 부재 단언 포함).
- 3 브라우저 연결: check --headless의 acceptance browser·시나리오 6개·저장 재개·UI 간격·맵 지문·이식 자료·예제 단계 통과
  (`Downloads/p11-results/check-2.log`). 시나리오 추적은 E8l 기준과 허용 잡음(corpse-yields-to-gunshot 1458/1454 꼬리)만 다르고,
  사격 추적은 같다(`e3a-results/trace-p11.json`, `fire-p11.json`). 스모크는 E8n과 시간 잡음 외 같다(`smoke-p11.json`).
- 4 두 번째 콘텐츠: 실증 경로 second(시험 팩 무기·적·방)가 엔진/어댑터 수정 없이 통과.
- 5 시각 효과 확장: E8n 독립 예제(engine-examples.md)와 GPU 실행기 통과.
- 운영 배포 경계: production browser boundary 단계 통과.

### 반복 출격 → 귀환 → 정리 (E1b 재실행)

방법: 벙커에서 출격 → 수류탄 3발 → 미션 완료 본문(inventory.save, session.extract, onExit) → 벙커, 6회.
매 단계 GC 두 번 뒤 JS 힙·renderer.info(지오메트리·텍스처·프로그램)를 잰다. 도구 `Downloads/p11-repeat.mjs`(미커밋).

수정 전(HEAD b2fb2b5, `p11-results/repeat-basement.log`): 벙커 기준 힙 56 → 223 MB, 텍스처 212 → 636(사이클마다 +33 MB, +85).
지오메트리 120–133, 프로그램 39–41은 안정. E4 §15에서 본 기존 누수와 같은 크기이며 귀환 경로에서도 재현된다.

원인(힙 스냅샷 최단 보유 경로 `p11-retain.mjs`, 해제 없이 회수된 텍스처 집계 `p11-tex.mjs`):
1. `actors/outline.js` 모듈 수준 twins Set이 옛 월드 전체를 보유했다. 루트를 장면에서 떼면 twin에는 "removed"가 오지 않는다.
2. `combat/weapon-equipment.js`의 reserve 접근자: delete 뒤에도 V8의 공유 DescriptorArray가 getter를 보유했고,
   그 클로저 체인이 CombatSystem → TraversalMode를 보유했다.
3. `actors/courier-appearance.js` dispose가 병합 rig의 Skeleton(16×16 뼈 DataTexture)을 해제하지 않았다.
4. ShaderMaterial.clone()이 텍스처 uniform까지 복제했고 복제본은 해제되지 않아, 원본 해제 뒤에도 GPU 텍스처가 남았다
   (explosion-fx 입자·선·haze, occlusion-stencil 가림 재질).

수정 a36eae9: twins를 WeakRef + FinalizationRegistry로, reserve를 모듈 수준 reserveBinding의 link로(해제 때 끊음),
courier skeleton.dispose, `core/material-clone.js` cloneSharingTextures. Astra 검토 2회차 지적 없음.

수정 후: 지하실 6회 벙커 기준 텍스처 123 고정, 지오메트리 133, 프로그램 41, 힙 52.1–57.6 MB 추세 없음
(`repeat-basement-fixed4.log`, `-fixed5.log`). 제재소 4회 텍스처 136 고정, 힙 58.1 → 61.9 MB(사이클당 약 +1 MB, 원인 미조사).
외곽선 옵션 끄기/켜기는 한 사이클 뒤 1118개 twin 모두에 적용(`outline-toggle-2.log`).
`window.__reedlineRaid` 진단 핸들(dev + ?ai-log 전용)은 마지막 출격 하나를 남기지만 누적되지 않는다.
같은 누수는 main에도 있었다. 2026-10-31 main 병합(88f53af)으로 반영했다.

## 45. V00 — 기준선 도구 저장소 반입 (2026-10-31)

[v3 계획](engine-plan-v3.md)의 첫 카드. 저장소 밖에서 쓰던 관측 도구를 그대로 옮겼다(dev 빌드 필요).

- `tools/headless/trace-scenarios.mjs <out.json>`: 피해 시나리오 6개의 난수·피해·규칙 호출 추적.
- `tools/headless/trace-fire.mjs <out.json>`: 사격·피해·무기 시계 추적. 출격 중 저장·복원 단계는 출격 저장 폐지로 뺐다.
- `tools/headless/repeat-raids.mjs <map> [cycles]`: 반복 출격 뒤 힙·지오메트리·텍스처·프로그램.
- `tools/headless/compare-json.mjs a b [--ignore <regex>]`: 정규화 비교, 차이가 있으면 종료 코드 1.

같은 빌드(4604e81, dev) 두 번 실행 결과: 사격 추적 동일. 시나리오 추적은 corpse-yields-to-gunshot 길이 1454/1458만 다름(기존 허용 잡음).
smoke는 `--ignore "WorstMs|worstMs|run\.frames|discToAim"` 외에 제재소 `contact.states` 끝의 "search" 유무가 실행마다 달랐다(같은 빌드 잡음).
지하실 3회 반복: 벙커 텍스처 123 고정, 힙 53.1–53.9 MB. 결과는 `Downloads/v3-results/`.
