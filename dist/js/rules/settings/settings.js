import { screenResolution as displayResolution, resolutionsFor as displayResolutions, resolutionHeight as displayResolutionHeight } from "../../engine/core/settings.js";
import { ACTIONS, GENERAL_SLIDERS, RESERVED_CODES, STANDARD_RESOLUTIONS, TIER_DENSITY, GRASS_DENSITIES, WATER_QUALITIES, SHADOW_SIZES, FPS_CAPS, GRAPHICS_PRESETS, SCENE_STYLES, defaults } from "../../content/settings/settings.js";
import { physicalCode, keyLabel, physicsJiggle, saveSettings, emitSettingsChange } from "../../engine/core/settings.js";
// Player options, kept in this browser.
// Systems read `settings` when they start and subscribe for live changes.
const KEY = "reedline-settings";
const LEGACY_VOLUME_KEY = "reedline-volume";

const clamp01 = (v, fallback) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback);

export { ACTIONS };

function readBindings(actions, bindings, saved) {
  for (const a of actions) {
    const code = saved?.[a.id];
    if (typeof code === "string" && !RESERVED_CODES.has(code)) bindings[a.id] = code;
  }
  // An action added since, on a key the player gave to another: it takes a key left free.
  const bound = { ...bindings }, owner = code => actions.find(a => bound[a.id] === code);
  for (const a of actions) {
    if (bound[a.id]) continue;
    let code = a.code;
    for (let other = owner(code); other; other = owner(code)) code = other.code;
    if (code !== a.code) bindings[a.id] = code;
  }
}

function load(storage) {
  const base = defaults();
  try {
    const saved = JSON.parse(storage.getItem(KEY) || "null");
    if (saved) {
      for (const [key, value] of Object.entries(saved.bodySizes ?? {}))
        if (/^[a-z][a-z0-9_-]*$/i.test(key) && Number.isFinite(value))
          base.bodySizes[key] = Math.min(100, Math.max(0, value));
      if (typeof saved.graphics?.motionSicknessRelief === "boolean")
        base.general.motionSicknessRelief = saved.graphics.motionSicknessRelief;
      for (const key of Object.keys(base.general))
        if (typeof base.general[key] === "boolean" && typeof saved.general?.[key] === "boolean") base.general[key] = saved.general[key];
      for (const [key, { min, max }] of Object.entries(GENERAL_SLIDERS))
        if (Number.isFinite(saved.general?.[key])) base.general[key] = Math.min(max, Math.max(min, saved.general[key]));
      for (const k of Object.keys(base.sound)) base.sound[k] = clamp01(saved.sound?.[k], base.sound[k]);
      for (const key of Object.keys(base.controls))
        if (typeof saved.controls?.[key] === "boolean") base.controls[key] = saved.controls[key];
      const resolution = saved.graphics?.resolution;
      if (resolution in TIER_DENSITY || resolution === "native" || Number.isInteger(resolution)) base.graphics.resolution = resolution;
      const style = saved.graphics?.sceneStyle;
      if (SCENE_STYLES.some(([key]) => key === style)) base.graphics.sceneStyle = style;
      else if (typeof saved.graphics?.animeRealism === "boolean")
        base.graphics.sceneStyle = saved.graphics.animeRealism ? "anime" : "classic";
      for (const key of ["antialias", "ambient", "bloom", "fps", "autoQuality", "grassBend", "simworker", "animationLod"])
        if (typeof saved.graphics?.[key] === "boolean") base.graphics[key] = saved.graphics[key];
      // Briefly (2026-12-07) a choice of off / FXAA / SMAA / MSAA: off stays off.
      if (saved.graphics?.antialias === "off") base.graphics.antialias = false;
      if (WATER_QUALITIES.includes(saved.graphics?.waterQuality)) base.graphics.waterQuality = saved.graphics.waterQuality;
      if (typeof saved.graphics?.greybox === "boolean") base.graphics.greybox = saved.graphics.greybox;
      if (saved.graphics?.shadowQuality in SHADOW_SIZES) base.graphics.shadowQuality = saved.graphics.shadowQuality;
      if (saved.graphics?.shadows === false) base.graphics.shadowQuality = "off"; // older on/off switch
      if (FPS_CAPS.includes(saved.graphics?.fpsCap)) base.graphics.fpsCap = saved.graphics.fpsCap;
      if (GRASS_DENSITIES.includes(saved.graphics?.grass)) base.graphics.grass = saved.graphics.grass;
      if (Number.isFinite(saved.graphics?.brightness))
        base.graphics.brightness = Math.min(1.4, Math.max(0.7, saved.graphics.brightness));
      readBindings(ACTIONS, base.tpsBindings, saved.tpsBindings ?? saved.bindings);
    } else {
      // The single volume slider used to live under its own key.
      const legacy = storage.getItem(LEGACY_VOLUME_KEY);
      if (legacy !== null) base.sound.master = clamp01(Number(legacy), base.sound.master);
    }
  } catch {}
  return base;
}

export const settings = defaults();
export const bodySize = fit => settings.bodySizes[fit.key] ?? fit.defaultSize;
export function setBodySize(fit, size, save) {
  if (!Number.isFinite(size)) return;
  settings.bodySizes[fit.key] = Math.min(100, Math.max(0, size));
  if (save) saveSettings(storage, KEY, settings);
}
let storage;

// A comparison link previews the profile for this page only. Even saving an
// unrelated option must leave the previous choice intact until explicitly set.
let previewDirect = false;
export const directLookEnabled = () => previewDirect || settings.controls.tpsDirect;
export const previewingDirectLook = () => previewDirect;
export function selectDirectLook(enabled) {
  previewDirect = false;
  updateSettings(s => { s.controls.tpsDirect = enabled; });
}

export function initializeSettings(store, { tryDirectLook = false } = {}) {
  storage = store;
  Object.assign(settings, load(storage));
  remap = buildRemap();
  previewDirect = tryDirectLook && !settings.controls.tpsDirect;
  physicsJiggle.enabled = settings.general.physicsJiggle;
}
export const bindingOf = (action) => settings.tpsBindings[action.id] || action.code;

// Bind an action to a physical key; an action already on that key takes the
// action's old key, so no two actions share one.
export function bind(actionId, code) {
  updateSettings((s) => {
    const action = ACTIONS.find((a) => a.id === actionId),
      previous = bindingOf(action),
      other = ACTIONS.find((a) => a !== action && bindingOf(a) === code);
    s.tpsBindings[action.id] = code;
    if (other) s.tpsBindings[other.id] = previous;
    for (const a of ACTIONS) if (s.tpsBindings[a.id] === a.code) delete s.tpsBindings[a.id];
  });
}

export function resetBindings() {
  updateSettings((s) => { s.tpsBindings = {}; });
}

// physical code -> code the game reads (null: key is unbound).
function buildRemap() {
  const map = new Map();
  for (const a of ACTIONS) if (bindingOf(a) !== a.code) map.set(a.code, null);
  for (const a of ACTIONS) map.set(bindingOf(a), a.command ?? a.code);
  return map;
}
let remap = buildRemap();
export const canonicalCode = (code) => (remap.has(code) ? remap.get(code) : code);
// The code the game reads for a keyboard event (bindings applied).
export const eventCode = (e) => canonicalCode(physicalCode(e));

export function actionKey(id) {
  const action = ACTIONS.find(a => a.id === id);
  return action ? keyLabel(bindingOf(action)) : "";
}

export const presetOf = (g, display) =>
  Object.keys(GRAPHICS_PRESETS).find((id) =>
    Object.entries(GRAPHICS_PRESETS[id]).every(([k, v]) =>
      k === "resolution" ? resolutionHeight(g[k], display) === resolutionHeight(v, display) : g[k] === v)) || "custom";

export function updateSettings(mutate) {
  mutate(settings);
  physicsJiggle.enabled = settings.general.physicsJiggle;
  remap = buildRemap();
  saveSettings(storage, KEY, settings);
  emitSettingsChange(settings);
}


export const screenResolution = () => displayResolution(STANDARD_RESOLUTIONS);
export const resolutionsFor = display => displayResolutions(display, STANDARD_RESOLUTIONS);
export const resolutionHeight = (choice, display) => displayResolutionHeight(choice, display, STANDARD_RESOLUTIONS, TIER_DENSITY);

export function hipGain(n, direct = directLookEnabled()) {
  const g = settings.general;
  return direct ? n.directRadiansPerUnit * g.directSensitivity :
    n.radiansPerCount * n.sensitivity * (g.tpsSensitivity ?? 1);
}
