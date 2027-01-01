import * as THREE from "three";
import { setCloudShadow } from "../../engine/render/cloud-shadow.js";
import { creationSeal } from "../../engine/render/creation-seal.js";
import { warmRaidRenderResources } from "./raid-render-warmup.js";
import { RIG_LOOK } from "../../engine/render/actors/rig-look.js";
import { DynamicResolution } from "../../engine/core/dynamic-resolution.js";
import { settings, screenResolution, resolutionHeight } from "../../rules/settings/settings.js";
import { onSettingsChange } from "../../engine/core/settings.js";
import { animeRealism, gouache, sunbreak, setFieldStyle } from "../../engine/core/scene-look.js";
import { SHADOW_SIZES } from "../../content/settings/settings.js";
import { RenderSystem as Renderer } from "../../engine/core/renderer.js";
import { GrassBend } from "../../engine/render/grass-bend.js";
import { setRiverWaterQuality } from "../world/river-water.js";
import { COLOR_GRADES, DEFAULT_COLOR_GRADE } from "../../content/look/color-grade.js";
// Old IBL intensity -> stand-in hemisphere intensity. PI is the diffuse
// irradiance of a uniform environment; x1.3 returns the brightness the PBR
// specular sheen used to add (matched on sawmill screenshots).
// The shipped grade; development builds can try a candidate with ?grade=<name>.
function colorGrade() {
  const asked = globalThis.__REEDLINE_DEV_API__ && new URLSearchParams(location.search).get("grade");
  return COLOR_GRADES[asked] || COLOR_GRADES[DEFAULT_COLOR_GRADE];
}

export const ENV_TO_HEMI = Math.PI * 1.3;
// Sun path (setSunHour): never lower than this (grazing light stretches
// shadows past the shadow box and into acne), a lower moon arc at night,
// and a low sun warms toward orange.
const MIN_SUN = THREE.MathUtils.degToRad(18), MOON_TOP = THREE.MathUtils.degToRad(50),
  LOW_SUN = new THREE.Color("#ffb36b"), MOON = new THREE.Color("#a9bde6");
export const CAMERA_FOV = 30; // vertical, degrees (Duckov fit, 2026-10-26)
export const CAMERA_YAW = Math.PI * 0.24; // the gameplay camera stands this way round from its target
export class RenderSystem extends Renderer {
  constructor(canvas) {
    const display = screenResolution(), grade = colorGrade();
    super(canvas, {
      sunPath: { MIN_SUN, MOON_TOP, LOW_SUN, MOON },
      antialias: false, exposure: 1.02 * settings.graphics.brightness,
      colorGrade: grade,
      sunShadowsEnabled: settings.graphics.shadowQuality !== "off",
      shadowSize: SHADOW_SIZES[settings.graphics.shadowQuality] || SHADOW_SIZES.medium,
      pixelRatio: (devicePixelRatio * resolutionHeight(settings.graphics.resolution, display)) / display.height,
      cameraFov: CAMERA_FOV, size: 50, yaw: CAMERA_YAW, elevation: 0.82,
      sun: ["#ffebc5", 3.0], sunOffset: [-45, 80, 35], sky: ["#b8d8e0", "#3c5139", 2.1],
      environment: ["#b3cbdc", "#5f6c62", 0.32 * ENV_TO_HEMI], fill: ["#acced2", 0.7],
      fillOffset: [40, 25, -60], fog: ["#b7c9be", 140, 340],
    });
    // The grade's light budget (content/look/color-grade.js `light`), or null.
    this.lightBudget = grade.light ?? null;
    this.dynamicResolution = new DynamicResolution();
    this.greyboxOverride = new URLSearchParams(location.search).get("greybox");
    this.applySettings();
    onSettingsChange(() => this.applySettings());
  }
  // A grade without a tone curve brings its own budget: the sun at
  // budget.sun, the map's ambient as one flat ambient, no fill or sky-gradient
  // light (each added light lifts a lit surface past its painted colour).
  applyLightBudget(light) {
    const budget = this.lightBudget;
    RIG_LOOK.uniforms.rigHighlights.value = budget && !budget.white ? light?.rigHighlights ?? 0 : 0;
    if (!budget) return;
    if (budget.white) this.sun.color.set("#ffffff");
    this.sunBaseColor.copy(this.sun.color);
    this.sun.intensity = budget.sun;
    this.sky.groundColor.copy(budget.white ? this.sky.color.set("#ffffff") : this.sky.color);
    this.sky.intensity = budget.ambient;
    if (light && !budget.white) {
      this.sky.groundColor.set(light.bounce);
      this.sky.color.set(light.sky);
      this.sky.intensity = Math.PI * light.strength;
      this.sun.intensity *= light.sun;
    }
    this.envLight.intensity = 0;
    this.fill.intensity = 0;
  }
  bloomEnabled() { return settings.graphics.bloom ?? (settings.graphics.sceneStyle === "anime"); }
  // SMAA after the frame (engine/core/post-antialias.js), switched live.
  postAntialias() { return settings.graphics.antialias; }
  // The chosen resolution as a share of the display's: fullscreen draws at
  // exactly that resolution, a smaller window at the same share.
  pixelRatio() {
    const display = screenResolution();
    return (devicePixelRatio * resolutionHeight(settings.graphics.resolution, display)) / display.height;
  }
  applySettings() {
    if (!settings.general.cameraShake && this.cameraOffset.lengthSq()) {
      this.cameraOffset.set(0, 0, 0);
      this.updateCamera();
      this.revision++;
    }
    const ratio = this.pixelRatio();
    this.dynamicResolution.configure(settings.graphics.autoQuality, ratio, settings.graphics.fpsCap);
    this.applyPixelRatio(ratio * this.dynamicResolution.scale);
    this.applyGraphicsSettings();
  }
  updateResolution(frameMs, workMs, budget, active) {
    if (!settings.graphics.autoQuality) return;
    const ratio = this.pixelRatio();
    this.dynamicResolution.configure(settings.graphics.autoQuality, ratio, settings.graphics.fpsCap);
    this.applyPixelRatio(ratio * this.dynamicResolution.sample(frameMs, workMs, budget, active));
  }
  applyPixelRatio(ratio) {
    if (this.renderer.getPixelRatio() !== ratio) {
      this.renderer.setPixelRatio(ratio);
      this.resize();
      this.revision++;
    }
  }
  applyGraphicsSettings() {
    this.applyWorldLook();
    const style = settings.graphics.sceneStyle;
    const anime = style === "anime", clearing = style === "sunbreak";
    const painted = style === "gouache" || clearing;
    if (animeRealism.value !== anime || gouache.value !== painted || sunbreak.value !== clearing) {
      sunbreak.value = clearing;
      animeRealism.value = anime;
      gouache.value = painted;
      this.revision++;
    }
    if (this.antialiasShown !== settings.graphics.antialias) { this.antialiasShown = settings.graphics.antialias; this.revision++; }
    const bloom = this.bloomEnabled();
    if (this.bloomShown !== bloom) { this.bloomShown = bloom; this.revision++; }
    if (setRiverWaterQuality(settings.graphics.waterQuality)) this.revision++;
    if (this.grassBend?.setEnabled(settings.graphics.grassBend)) this.revision++;
    const size = SHADOW_SIZES[settings.graphics.shadowQuality];
    if (size && this.sun.shadow.mapSize.x !== size) {
      // Keep the prewarmed depth texture and its bindings across presets.
      this.sun.shadow.map?.setSize(size, size);
      this.sun.shadow.mapSize.set(size, size);
      this.revision++;
    }
    this.applyWorldDetails(this.scene);
    if (this.sunShadowsEnabled !== Boolean(size)) {
      this.setSunShadowsEnabled(Boolean(size));
      // Changing the shadow light count selects a different Three program.
      // Prepare it in the options menu, before the next live frame. A raid
      // launched without shadows has no depth buffers to reuse yet.
      creationSeal.allow(() => warmRaidRenderResources(this, null, [], true));
    }
    const exposure = 1.02 * settings.graphics.brightness;
    if (this.renderer.toneMappingExposure !== exposure) {
      this.renderer.toneMappingExposure = exposure;
      this.revision++;
    }
  }
  applyWorldLook() {
    const look = this.worldLook;
    if (!look) return;
    const preference = settings.graphics.greybox;
    const enabled = this.greyboxOverride === "1" || (this.greyboxOverride !== "0" &&
      (preference === "map" ? look.defaultEnabled : preference));
    if (look.enabled !== enabled) { look.enabled = enabled; this.revision++; }
  }
  // Keep character and weapon ink. The map's static outline batch and
  // instanced tree hulls duplicate silhouettes in the lit environment.
  applyWorldDetails(root) {
    root.traverse((o) => {
      setFieldStyle(o.material, gouache.value);
      if (o.userData.outline && !o.userData.liveInstanceBatch && (o.isBatchedMesh || o.isInstancedMesh)) {
        o.visible = !animeRealism.value && !gouache.value;
        return;
      }
      // Only the field's shaped trunks take the canopy shadow in gouache.
      if (o.userData.trunkCut && o.userData.placed) o.receiveShadow = gouache.value;
      if (!o.isInstancedMesh || !o.userData.grass) return;
      o.userData.fullCount ??= o.count;
      const count = Math.round(o.userData.fullCount * settings.graphics.grass);
      if (o.count !== count) { o.count = count; this.revision++; }
    });
  }
  environment({ sky, fog, sun, ambient, sunIntensity, sunOffset,
    ambientIntensity, fillIntensity, modelOnly, shadowBounds, sceneLook, cloudShadow }, root) {
    this.grassBend = GrassBend.forRoot(root);
    this.grassBend?.clear();
    this.grassBend?.setEnabled(settings.graphics.grassBend);
    this.applyWorldDetails(root);
    this.revision++;
    this.scene.background = new THREE.Color(sky);
    this.scene.fog.color.set(fog);
    this.setSceneLook(sceneLook, root);
    setCloudShadow(cloudShadow);
    this.sun.color.set(sun);
    this.sky.color.set(ambient);
    this.sun.intensity = sunIntensity ?? 2.8;
    this.sunOffset.set(...(sunOffset ?? [-45, 80, 35]));
    this.sunBase.copy(this.sunOffset);
    this.sunBaseColor.copy(this.sun.color);
    this.sunStep = null;
    this.updateShadowBasis();
    this.sky.intensity = (ambientIntensity ?? 2.1) * 0.8;
    this.fill.intensity = (fillIntensity ?? 0.7) * 0.75;
    this.envLight.intensity = (modelOnly ? 0.48 : 0.32) * ENV_TO_HEMI;
    this.applyLightBudget(sceneLook?.light);
    const bounds = shadowBounds ?? 95;
    Object.assign(this.sun.shadow.camera, {
      left: -bounds,
      right: bounds,
      top: bounds,
      bottom: -bounds,
    });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.shadow.normalBias = shadowBounds ? 0.003 : 0.035;
    this.sun.shadow.bias = shadowBounds ? -0.000015 : -0.00015;
  }
}
