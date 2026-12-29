# E7b4 조립부 분류표 (866ca5e)

대상은 dist/js/의 combat/·ai/·inventory/ JS 81개다. 금지 42개는 architecture-boundaries의
FORBIDDEN_FILES, 나머지 39개는 허용이다. 판별 기준(명세 §2.1): 기존 시스템 객체(this.combat,
this.mode, Enemy 인스턴스 상태, DOM)에 붙는 메서드 묶음이나 표현 모듈이면 조립부다.

워커가 처음 쓴 표는 저장 인코딩 문제로 한글이 깨져, Claude가 같은 분류(FORBIDDEN_FILES)에
소스에서 기계적으로 읽은 신호(검사기와 같은 esbuild 해석: import는 metafile, 전역은 자유 식별자만)를 붙여 다시 만들었다. 신호는 근거의 일부일 뿐이다. 신호가 없어도
금지인 파일(예: import가 순수한 ammo-switch·crowd-yield)은 조립 대상 객체에 붙는 묶음이라서다.
파일별 예외의 이유와 제거 카드는 engine-migration-status.md §28에 있다.
허용인데 신호가 있는 ai/enemy-state.js·ai/enemy/perception.js 등은 E3/E6에서 분리한 Enemy 규칙
묶음이다. 실증 경로가 실제 Enemy 상태 객체로 직접 돌리며(§27), 명세가 허용 예로 든 파일이다.

| 파일 | 분류 | 소스 신호 |
|---|---|---|
| combat/ai-fire-window.js | 분리된 규칙(허용) | — |
| combat/aim-rig-draw.js | 조립부(금지) | 시스템 객체(this.combat 등) 결합, 메서드 묶음 |
| combat/aim-rig.js | 조립부(금지) | three import, DOM/브라우저 전역, 시스템 객체(this.combat 등) 결합 |
| combat/aim-warning.js | 조립부(금지) | three import |
| combat/ammo-switch.js | 조립부(금지) | 시스템 객체(this.combat 등) 결합, 메서드 묶음 |
| combat/ammunition.js | 분리된 규칙(허용) | — |
| combat/cardboard-box.js | 조립부(금지) | three import, 시스템 객체(this.combat 등) 결합 |
| combat/combat-actions.js | 조립부(금지) | three import, game/world/audio/fx/actors import, 시스템 객체(this.combat 등) 결합, 메서드 묶음 |
| combat/combat-feedback-draw.js | 조립부(금지) | three import, game/world/audio/fx/actors import, 시스템 객체(this.combat 등) 결합, 메서드 묶음 |
| combat/combat-feedback.js | 조립부(금지) | three import, DOM/브라우저 전역, game/world/audio/fx/actors import, 시스템 객체(this.combat 등) 결합 |
| combat/combat-hud.js | 조립부(금지) | DOM/브라우저 전역, 시스템 객체(this.combat 등) 결합, 메서드 묶음 |
| combat/combat-system.js | 조립부(금지) | three import, game/world/audio/fx/actors import, 시스템 객체(this.combat 등) 결합 |
| combat/cover.js | 조립부(금지) | 시스템 객체(this.combat 등) 결합 |
| combat/damage-presentation.js | 조립부(금지) | three import, 시스템 객체(this.combat 등) 결합 |
| combat/damage.js | 분리된 규칙(허용) | 시스템 객체(this.combat 등) 결합 |
| combat/enemy-fire-shot.js | 조립부(금지) | three import, 시스템 객체(this.combat 등) 결합, 메서드 묶음 |
| combat/enemy-fire.js | 조립부(금지) | three import, game/world/audio/fx/actors import, 시스템 객체(this.combat 등) 결합 |
| combat/explosion-fx.js | 조립부(금지) | three import, DOM/브라우저 전역, 시스템 객체(this.combat 등) 결합 |
| combat/explosion-shaders.js | 조립부(금지) | three import |
| combat/fire.js | 조립부(금지) | three import, game/world/audio/fx/actors import, 시스템 객체(this.combat 등) 결합 |
| combat/grenades.js | 조립부(금지) | three import, DOM/브라우저 전역, game/world/audio/fx/actors import, 시스템 객체(this.combat 등) 결합 |
| combat/gunshot-sound.js | 분리된 규칙(허용) | — |
| combat/hit-volumes.js | 분리된 규칙(허용) | — |
| combat/holtzman-rules.js | 분리된 규칙(허용) | — |
| combat/holtzman.js | 조립부(금지) | three import, DOM/브라우저 전역, 시스템 객체(this.combat 등) 결합 |
| combat/hud-ink.js | 조립부(금지) | — |
| combat/melee-cues.js | 조립부(금지) | three import, DOM/브라우저 전역, 시스템 객체(this.combat 등) 결합 |
| combat/player-death.js | 조립부(금지) | game/world/audio/fx/actors import, 시스템 객체(this.combat 등) 결합, 메서드 묶음 |
| combat/projectile-flight.js | 분리된 규칙(허용) | 시스템 객체(this.combat 등) 결합 |
| combat/shot-resolution.js | 분리된 규칙(허용) | 시스템 객체(this.combat 등) 결합 |
| combat/shot-space.js | 분리된 규칙(허용) | — |
| combat/tracer-effects.js | 조립부(금지) | three import, game/world/audio/fx/actors import, 시스템 객체(this.combat 등) 결합, 메서드 묶음 |
| combat/vitals.js | 분리된 규칙(허용) | — |
| combat/weapon-condition.js | 분리된 규칙(허용) | — |
| combat/weapon-equipment.js | 조립부(금지) | game/world/audio/fx/actors import, 시스템 객체(this.combat 등) 결합, 메서드 묶음 |
| combat/weapon-handling.js | 분리된 규칙(허용) | — |
| combat/weapon-mods.js | 분리된 규칙(허용) | — |
| combat/weapon-recoil.js | 분리된 규칙(허용) | — |
| combat/weapon-runtime.js | 조립부(금지, 파일별 예외) | 시스템 객체(this.combat 등) 결합 |
| ai/archetypes.js | 분리된 규칙(허용) | — |
| ai/bullet-notice.js | 분리된 규칙(허용) | — |
| ai/combat-advance.js | 조립부(금지) | — |
| ai/damage-notice.js | 분리된 규칙(허용) | — |
| ai/enemy-state.js | 분리된 규칙(허용) | 시스템 객체(this.combat 등) 결합, 메서드 묶음 |
| ai/enemy.js | 조립부(금지) | game/world/audio/fx/actors import, 시스템 객체(this.combat 등) 결합 |
| ai/enemy/crowd-yield.js | 조립부(금지) | 시스템 객체(this.combat 등) 결합, 메서드 묶음 |
| ai/enemy/decision.js | 조립부(금지) | 시스템 객체(this.combat 등) 결합, 메서드 묶음 |
| ai/enemy/perception.js | 분리된 규칙(허용) | 시스템 객체(this.combat 등) 결합, 메서드 묶음 |
| ai/firing-geometry.js | 조립부(금지) | three import |
| ai/route-follower.js | 조립부(금지) | game/world/audio/fx/actors import, 시스템 객체(this.combat 등) 결합 |
| ai/scheduling.js | 조립부(금지, 파일별 예외) | — |
| ai/sound-field.js | 분리된 규칙(허용) | — |
| ai/sound-perception.js | 분리된 규칙(허용) | — |
| ai/source-notice.js | 분리된 규칙(허용) | — |
| ai/system-cues.js | 조립부(금지) | three import, 시스템 객체(this.combat 등) 결합, 메서드 묶음 |
| ai/system.js | 조립부(금지) | three import, DOM/브라우저 전역, game/world/audio/fx/actors import, 시스템 객체(this.combat 등) 결합 |
| ai/tactics.js | 분리된 규칙(허용) | — |
| ai/threat-response.js | 분리된 규칙(허용) | — |
| inventory/discovery.js | 분리된 규칙(허용) | — |
| inventory/grid.js | 분리된 규칙(허용) | — |
| inventory/icons.js | 조립부(금지) | — |
| inventory/inventory-html.js | 조립부(금지) | DOM/브라우저 전역, 시스템 객체(this.combat 등) 결합, 메서드 묶음 |
| inventory/inventory-input.js | 조립부(금지) | DOM/브라우저 전역, 시스템 객체(this.combat 등) 결합, 메서드 묶음 |
| inventory/inventory-ui.js | 조립부(금지) | DOM/브라우저 전역, 시스템 객체(this.combat 등) 결합 |
| inventory/item-def.js | 분리된 규칙(허용) | — |
| inventory/items-gear.js | 분리된 규칙(허용) | — |
| inventory/items-weapons.js | 분리된 규칙(허용) | — |
| inventory/items.js | 분리된 규칙(허용) | — |
| inventory/loot.js | 조립부(금지) | — |
| inventory/pointer-drag.js | 조립부(금지) | DOM/브라우저 전역 |
| inventory/raid-inventory-save.js | 조립부(금지) | game/world/audio/fx/actors import, 메서드 묶음 |
| inventory/raid-inventory.js | 조립부(금지) | DOM/브라우저 전역, game/world/audio/fx/actors import, 시스템 객체(this.combat 등) 결합 |
| inventory/session.js | 분리된 규칙(허용) | — |
| inventory/session/care.js | 분리된 규칙(허용) | 메서드 묶음 |
| inventory/session/crafting.js | 분리된 규칙(허용) | 메서드 묶음 |
| inventory/session/quests.js | 분리된 규칙(허용) | 메서드 묶음 |
| inventory/session/raid.js | 분리된 규칙(허용) | 메서드 묶음 |
| inventory/session/save.js | 분리된 규칙(허용) | — |
| inventory/session/shop.js | 분리된 규칙(허용) | 메서드 묶음 |
| inventory/session/storage.js | 분리된 규칙(허용) | 메서드 묶음 |
| inventory/session/weapon-service.js | 분리된 규칙(허용) | 메서드 묶음 |
