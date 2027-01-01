import { TPS_CAMERA } from "../camera/tps.js";
// Rebindable actions. `code` is the KeyboardEvent.code the game logic reads;
// a binding maps a different physical key onto it (see canonicalCode).
// Keep saved TPS binding IDs and network command codes stable.
export const ACTIONS = [
  { id: "up", label: "앞으로 이동", code: "KeyW" },
  { id: "down", label: "뒤로 이동", code: "KeyS" },
  { id: "left", label: "왼쪽 이동", code: "KeyA" },
  { id: "right", label: "오른쪽 이동", code: "KeyD" },
  { id: "sprint", label: "달리기 전환", code: "ShiftLeft" },
  { id: "roll", label: "구르기 · 제동/드리프트", code: "Space" },
  { id: "crouch", label: "자세 낮추기", code: "KeyC" },
  { id: "inventory", label: "지도 열기 · 닫기", code: "Tab" },
  { id: "reload", label: "재장전", code: "KeyR" },
  { id: "grenade", label: "수류탄", code: "KeyG" },
  { id: "weapon1", label: "주 무기", code: "Digit1" },
  { id: "weapon2", label: "보조 무기", code: "Digit2" },
  { id: "holster", label: "무기 넣기", code: "Digit0" },
  { id: "quick1", label: "지원 무기", code: "Digit3" },
  { id: "quick2", label: "임무 장비", code: "Digit4" },
  { id: "care", label: "회복", code: "KeyQ" },
  { id: "whistle", label: "휘파람", code: "Backquote" },
  { id: "cancel", label: "동작 취소", code: "KeyX" },
  { id: "help", label: "조작 안내", code: "KeyO" },
  { id: "melee", label: "근접 공격 / 근접 무기", code: "KeyV" },
  { id: "interact", label: "상호작용 · 승하차", code: "KeyE", command: "KeyF" },
  { id: "shoulder", label: "어깨 전환 · 운전 중 정면 보기", code: "KeyY", command: TPS_CAMERA.shoulderKey },
  { id: "horn", label: "차량 경적", code: "KeyF", command: "KeyT" },
  { id: "emote", label: "감정 표현 (누른 채 휠로 전환)", code: "KeyT", command: "EmoteWheel" },
];
// Never rebindable: menus, the hitch record's save, the FPS readout and the profiler depend on them.
export const RESERVED_CODES = new Set(["Escape", "F7", "F8", "F9"]);
// Option lists run from cheapest to most expensive (left to right in the menu).
// 3D resolution: the display's own resolution or a standard one of its shape
// below it (16:9, 16:10, 21:9), smallest first.
export const STANDARD_RESOLUTIONS = [[1280, 720], [1280, 800], [1440, 900], [1600, 900], [1680, 1050], [1920, 1080],
  [1920, 1200], [2560, 1080], [2560, 1440], [2560, 1600], [2880, 1800], [3440, 1440], [3840, 2160], [3840, 2400], [5120, 2160]];
// Preset tiers: "native", or the largest standard resolution at most this
// many device pixels per CSS pixel of the display's height (medium keeps
// the former 1.25 density cap, low three quarters of it).
export const TIER_DENSITY = { low: 0.94, medium: 1.25 };
export const GRASS_DENSITIES = [0.25, 0.5, 1];
export const WATER_QUALITIES = ["low", "high"];
export const SHADOW_SIZES = { off: 0, low: 1024, medium: 2048, high: 4096 };
export const FPS_CAPS = [60, 120, 144, 240];

// Quality presets cover the costly graphics options; style, resolution, frame cap,
// brightness and the FPS readout stay as set.
export const GRAPHICS_PRESETS = {
  low: { antialias: true, shadowQuality: "low", grass: 0.5, grassBend: false, waterQuality: "low", bloom: false },
  // null follows the art style. Low and high still force their own budget.
  medium: { antialias: true, shadowQuality: "medium", grass: 1, grassBend: true, waterQuality: "high", bloom: null },
  // Shadows stay at medium: 4096 looks the same at 2880x1564 (barely sharper
  // at 4K) and cost the 780M 110 -> 120 FPS on the sawmill.
  high: { antialias: true, shadowQuality: "medium", grass: 1, grassBend: true, waterQuality: "high", bloom: true },
};
// The two mouse profiles share the camera's framing but remember their own
// gains. System movement and raw hardware counts need not have the same units.
const lookGain = { label: "3인칭 마우스 감도", min: 0.1, step: 0.05, show: (v) => v.toFixed(2) };
const adsGain = { label: "정조준 감도 배율", min: .2, max: 1.5, step: .05, show: (v) => v.toFixed(2) + "×" };
export const GENERAL_SLIDERS = {
  tpsSensitivity: { ...lookGain, max: 20, direct: false },
  tpsAdsScale: { ...adsGain, direct: false },
  directSensitivity: { ...lookGain, max: 5, direct: true },
  directAdsScale: { ...adsGain, direct: true },
  tpsBlastStrength: { label: "폭발 흔들림", fieldOnly: true, min: 0, max: 100, step: 5, show: v => v + "%" },
  tpsFov: { label: "3인칭 시야각", min: 40, max: 80, step: 1, show: (v) => `${v}°` },
};
export const SCENE_STYLES = [["classic", "기본"], ["gouache", "과슈"], ["sunbreak", "비 갠 하늘"], ["anime", "애니메 리얼리즘"]];
export const defaults = () => ({
  bodySizes: {},
  general: { cameraShake: true, motionSicknessRelief: false, physicsJiggle: true, thirdPerson: false,
    tpsSensitivity: 1, tpsAdsScale: 1, directSensitivity: 1, directAdsScale: .6, tpsBlastStrength: 100, tpsFov: TPS_CAMERA.fov },
  sound: { master: 0.8, effects: 1, feedback: 1, ambient: 1, music: .3 },
  controls: { gamepadHaptics: false, tpsDirect: false, tpsRaw: true, tpsSmooth: "auto" },
  graphics: { sceneStyle: "gouache", greybox: "map", simworker: false, autoQuality: false, resolution: "medium", shadowQuality: "medium", antialias: true, fpsCap: 240, brightness: 1, grass: 1, grassBend: true, waterQuality: "high", ambient: true, bloom: null, fps: false, animationLod: false },
  tpsBindings: {},
});
