import { profiler } from "../../engine/profiler/frame-profiler.js";
import { PathRequest } from "../../engine/game/navigation.js";
import { NavigationField } from "../../engine/game/navigation-field.js";
import { AISystem } from "../../rules/ai/system.js";
import { Enemy } from "../../rules/ai/enemy.js";
import { PatrolWaves } from "../../rules/ai/patrol-waves.js";
import { SoundField } from "../../rules/ai/sound-field.js";
import { EnemyFire } from "../../rules/combat/enemy-fire.js";
import { ProjectileFlight } from "../../rules/combat/projectile-flight.js";
import { DamagePipeline } from "../../rules/combat/damage.js";
import { Grenades } from "../../rules/combat/grenades.js";
import { SupportCalls } from "../../rules/combat/support-calls.js";
import { AimRig } from "../../rules/combat/aim-rig.js";
import { DrawRecorder } from "../../engine/ui/draw-recorder.js";
import { BarLayers } from "../../ui/combat/bar-layers.js";

// The systems the frame profiler splits out of its regions (those keep only
// the time left over): the rule systems out of "규칙: AI", "규칙: 전투" and
// "시뮬레이션"; the 2D overlay's repaint and bar pictures out of the view
// events that draw it (the recording stays with them). Wrapped only while
// profiling (FrameProfiler.sections).
profiler.sections([
  ["규칙: AI › 웨이브·증원", PatrolWaves.prototype, "update"],
  ["규칙: AI › 적 생성", AISystem.prototype, "spawn"],
  ["규칙: AI › 적 무기 준비", EnemyFire.prototype, "add"],
  ["규칙: AI › 소리 전파", SoundField.prototype, "update"],
  ["규칙: AI › 적 행동", Enemy.prototype, "update"],
  ["규칙: AI › 적 감지", Enemy.prototype, "observe"],
  ["규칙: AI › 적 판단", Enemy.prototype, "decide"],
  ["규칙: AI › 길찾기", PathRequest.prototype, "step"],
  ["규칙: AI › 이웃 찾기", AISystem.prototype, "neighbors"],
  ["규칙: AI › 대상 고르기", AISystem.prototype, "targetPlayer"],
  ["규칙: AI › 쓰러진 동료 확인", AISystem.prototype, "observeCasualties"],
  ["규칙: 전투 › 적 사격", EnemyFire.prototype, "update"],
  ["규칙: 전투 › 탄 비행", ProjectileFlight.prototype, "advance"],
  ["규칙: 전투 › 피해", DamagePipeline.prototype, "deal"],
  ["규칙: 전투 › 폭발", Grenades.prototype, "explode"],
  ["규칙: 전투 › 투척물", Grenades.prototype, "fixedUpdate"],
  ["규칙: 전투 › 지원 호출", SupportCalls.prototype, "update"],
  ["시뮬레이션 › 약점 겨냥 판정", AimRig.prototype, "refreshWeakTargets"],
  ["UI 캔버스 › 다시 그리기", DrawRecorder.prototype, "replay"],
  ["UI 캔버스 › 체력 막대 그림", BarLayers.prototype, "take"],
]);
profiler.counter("길찾기 바닥 샘플", () => NavigationField.sampled);
