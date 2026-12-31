import * as THREE from "three";
import { slideCloudShadow } from "../render/cloud-shadow.js";
import { tickShaderTime, shaderSeconds } from "../render/shader-basics.js";
import { HorizonSky } from "../render/horizon-sky.js";
import { FX_LAYER } from "./bloom-pipeline.js";
import { FramePasses } from "./frame-passes.js";
import { SceneLook } from "./scene-look.js";
import { installFog, setHeightFog } from "./fog.js";
import { installSunShadowFade, setSunShadowFade } from "../render/sun-shadow.js";
import { GpuTimer } from "./gpu-timer.js";
import { actorShadowInView, hideBehindRidges, installActorShadowCull } from "./actor-shadows.js";
import { GroundProjectionPass } from "../render/ground-projection-pass.js";
import { LiveInstances } from "../render/live-instances.js";
import { ActorCrowd } from "../render/crowd/actor-crowd.js";
import { SpatialInstances } from "../render/spatial-instances.js";
import { SceneMatrices } from "./scene-matrices.js";
import { isFixedWorldBranch, openWorldBranch } from "./static-world.js";
import { WorldUI } from "../ui/world-ui.js";
import { NAME_LABEL_LAYER } from "../ui/actors/name-label.js";
import { creationSeal } from "../render/creation-seal.js";
import { seeShadowProxies } from "../render/shadow-proxy.js";
import { installColorGrade } from "./color-grade.js";
// Projections (setProjection): "perspective" (the game, Duckov's look) or
// "orthographic". Either way `size` is the height of the view (m) at the
// target: the perspective camera stands at the distance where its vertical
// field of view spans `size`; the orthographic one stands ORTHO_DISTANCE back.
const ORTHO_DISTANCE = 120;
// No sun shadow: an actor shows only through its own body (actorShadowInView).
const FLAT_SUN = new THREE.Vector3(0, -1, 0);
// Sun steps an hour (15 degrees an hour, so 0.1 degree each).
const SUN_STEPS_PER_HOUR = 150;
export class RenderSystem {
  constructor(canvas, options) {
    this.sunPath = options.sunPath;
    this.revision = 0;
    this.frameWork = new URLSearchParams(location.search).has("ai-log")
      ? { camera:0, sceneWorldUpdate:0, rendererOther:0, sceneUpdates:0, hiddenActors:0 } : null;
    this.actorRoots = new Set();
    // Roots that move but are not crowd actors (the player): ground marks
    // are not projected onto them.
    this.movingRoots = new Set();
    this.presentationPasses = new Set();
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      // MSAA is fixed at context creation: the option applies on next load.
      antialias: options.antialias,
      stencil: true,
      powerPreference: "high-performance",
    });
    // Whether the canvas itself is multisampled (fixed for this context).
    this.canvasMsaa = Boolean(this.renderer.getContext().getContextAttributes()?.antialias);
    // The main view's passes and targets (frame-passes.js: frame target,
    // bloom, SMAA).
    this.frames = new FramePasses(this);
    this.gpuTimer = this.frameWork ? new GpuTimer(this.renderer) : null;
    // Live frames make nothing new and never wait on a shader link.
    creationSeal.install(this.renderer);
    installActorShadowCull(this);
    // The option "해상도" picks the 3D resolution; UI stays native.
    this.renderer.setPixelRatio(options.pixelRatio);
    this.renderer.shadowMap.enabled = true;
    // PCF: three (0.187) turns PCFSoft into it at the first shadow draw, so
    // every program compiled before (the first load's warmup, under the title
    // screen) was keyed for the old type and linked again mid-draw (2026-11-11).
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // Opaque draws: render order, then shader program, then material, then
    // depth. Nearest-first across materials (2026-10) cost more program switches
    // than it saved in overdraw: sawmill, 6 spots at 2201x1217,
    // 107 -> 47 useProgram a frame, render CPU -0.3..0.7 ms, CPU+GPU -0.3..1.5 ms
    // (2026-10-30). three's default sorts by material id, which scatters
    // materials sharing one program; grouping by program (internal
    // properties, read each time: a restored context replaces them; not
    // compiled yet sorts last) cuts a few more switches.
    const programOf = (m) => this.renderer.properties.get(m).currentProgram?.id ?? Infinity;
    this.renderer.setOpaqueSort((a, b) =>
      a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder ||
      programOf(a.material) - programOf(b.material) || a.material.id - b.material.id ||
      a.z - b.z || a.id - b.id);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // ACES plus the game's colour grade (color-grade.js; options.colorGrade).
    installColorGrade(this.renderer, options.colorGrade);
    this.renderer.toneMappingExposure = options.exposure;
    this.scene = new THREE.Scene();
    // Actors are drawn as a crowd (render/crowd/actor-crowd.js): their
    // matrices and parts in one pass over each one's compiled plan, which
    // the live instances run after the scene's own collection.
    this.crowd = new ActorCrowd(this.actorRoots);
    this.sceneMatrices = new SceneMatrices(this.actorRoots);
    this.liveInstances = new LiveInstances(this.scene, this.crowd);
    this.canBatchCaster = object => !this.actorRoots.has(object) ||
      actorShadowInView(object, this.liveInstances.frustum, this.sunOffset);
    this.spatialInstances = new SpatialInstances(this.scene);
    this.groundProjection = new GroundProjectionPass(this.renderer, this.scene,
      (parent, object) => {
        if (!isFixedWorldBranch(object)) openWorldBranch(parent);
        this.sceneMatrices.invalidate(object);
      },
      // Actors, other moving roots (the player) and live-instance batches
      // move: they hide marks, not take them. (A lit body drawn into the
      // capture's own scene also had its program chosen again twice a frame:
      // another scene is another light state.)
      object => this.actorRoots.has(object) || this.movingRoots.has(object) || object.userData.liveInstanceBatch === true);
    // Never moved: an auto-composed scene would force every world matrix each frame.
    this.scene.matrixAutoUpdate = false;
    this.scene.matrixWorldAutoUpdate = false;
    this.cameras = {
      perspective: new THREE.PerspectiveCamera(options.cameraFov, 1, 1, 1000),
      orthographic: new THREE.OrthographicCamera(-40, 40, 25, -25, 0.1, 700),
    };
    // Effects (toon fire) sit on their own layer for the bloom pipeline.
    for (const camera of Object.values(this.cameras)) { camera.layers.enable(FX_LAYER); camera.layers.enable(NAME_LABEL_LAYER); }
    this.camera = this.cameras.perspective;
    // World-anchored UI and every world<->screen conversion (ui/world-ui.js).
    this.worldUI = new WorldUI(this.camera);
    this.actorView = new THREE.Frustum();
    this.actorViewMatrix = new THREE.Matrix4();
    this.offView = [];
    this.nearClear = null;
    this.size = options.size;
    this.target = new THREE.Vector3();
    this.cameraOffset = new THREE.Vector3();
    // Shake and kicks are metres at the usual camera distance; a closer camera
    // (the third-person rig) scales them so they turn it by the same angle.
    this.cameraOffsetScale = 1;
    // A local pitch/yaw impulse visible to this draw only. Aim queries and
    // the next frame's rig must always get the original camera.
    this.cameraImpulse = null;
    this.impulseAngles = new THREE.Vector2();
    this.steadyRotation = new THREE.Quaternion();
    // A CinematicCamera, or null (the game's own camera).
    this.cinematic = null;
    // A CinematicAtmosphere (its fog, sun, sky), or null.
    this.atmosphere = null;
    this.sunLocked = false;
    this.yaw = options.yaw;
    this.elevation = options.elevation;
    this.sun = new THREE.DirectionalLight(...options.sun);
    this.sun.position.set(...options.sunOffset);
    this.sunOffset = new THREE.Vector3(...options.sunOffset);
    // The map's own sun, which setSunHour turns through the day.
    this.sunBase = this.sunOffset.clone();
    this.sunBaseColor = this.sun.color.clone();
    this.sunStep = null;
    this.shadowRight = new THREE.Vector3();
    this.shadowUp = new THREE.Vector3();
    this.updateShadowBasis();
    this.shadowCenter = new THREE.Vector3();
    this.sunShadowsEnabled = options.sunShadowsEnabled;
    this.sun.castShadow = this.sunShadowsEnabled;
    const shadowSize = options.shadowSize;
    this.sun.shadow.mapSize.set(shadowSize, shadowSize);
    this.sun.shadow.camera.left = -95;
    this.sun.shadow.camera.right = 95;
    this.sun.shadow.camera.top = 95;
    this.sun.shadow.camera.bottom = -95;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 250;
    this.sun.shadow.normalBias = 0.035;
    this.sun.shadow.bias = -0.00015;
    // Shadow-only proxies (shadow-proxy.js) are drawn by the sun alone.
    seeShadowProxies(this.sun.shadow.camera, this.camera);
    this.scene.add(this.sun, this.sun.target);
    this.sky = new THREE.HemisphereLight(...options.sky);
    this.scene.add(this.sky);
    // Stand-in for the old sky-gradient IBL (sky #95b7d0..#e0e5de, ground
    // #879487..#37443d at environmentIntensity 0.32): its diffuse part is a
    // hemisphere light of intensity env * PI. Lambert scenery cannot read an
    // environment map, and the PMREM lookup was per-pixel cost on iGPUs.
    this.envLight = new THREE.HemisphereLight(...options.environment);
    this.scene.add(this.envLight);
    this.fill = new THREE.DirectionalLight(...options.fill);
    this.fill.position.set(...options.fillOffset);
    this.scene.add(this.fill);
    this.scene.fog = new THREE.Fog(...options.fog);
    // The engine fog (fog.js): exponential over the distance from the eye,
    // thinning with height; near/far stay the data.
    installFog();
    installSunShadowFade();
    this.baseFog = { near: this.scene.fog.near, far: this.scene.fog.far };
    this.horizon = null;
    window.addEventListener("resize", () => this.resize());
    document.addEventListener("visibilitychange", () => { if (!document.hidden) this.revision++; });
    canvas.addEventListener("webglcontextrestored", () => this.revision++);
    this.resize();
  }
  // Shadow texel grid axes across the light, for followSun's snapping.
  updateShadowBasis() {
    const lightBack = this.sunOffset.clone().normalize();
    this.shadowRight.crossVectors(new THREE.Vector3(0, 1, 0), lightBack).normalize();
    this.shadowUp.crossVectors(lightBack, this.shadowRight).normalize();
  }
  // Sun for an hour of the day. The map's sunOffset is its 10:00 sun (raids
  // start at 10:00, so maps keep their authored look). The light turns a full
  // circle a day, 15 degrees an hour, in 0.1-degree steps (every 0.8 real
  // seconds): the cached static shadow (shadow-cache.js) is redrawn on a step
  // (~0.8 ms), and a step moves a shadow edge too little to see jump. Height: a day arc 05:00-20:00
  // (the daylight fade) peaking at 12:30, then a lower moon arc.
  setSunHour(hour, daylight = 1) {
    if (this.sunLocked) return; // a CinematicAtmosphere holds the sun
    this.daylight = daylight;
    const { MIN_SUN, MOON_TOP, LOW_SUN, MOON } = this.sunPath;
    const step = Math.floor(hour * SUN_STEPS_PER_HOUR) / SUN_STEPS_PER_HOUR;
    if (step === this.sunStep) return;
    this.sunStep = step;
    const base = this.sunBase, length = base.length(), since = (((step - 5) % 24) + 24) % 24;
    const elevation = since <= 15
      ? MIN_SUN + (Math.asin(base.y / length) - MIN_SUN) / Math.sin(Math.PI / 3) * Math.sin(Math.PI * since / 15)
      : MIN_SUN + (MOON_TOP - MIN_SUN) * Math.sin(Math.PI * (since - 15) / 9);
    const azimuth = Math.atan2(base.x, base.z) + (step - 10) * Math.PI / 12;
    this.sunOffset.set(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation),
      Math.cos(azimuth) * Math.cos(elevation)).multiplyScalar(length);
    this.updateShadowBasis();
    const low = since <= 15 ? 1 - THREE.MathUtils.smoothstep(elevation, MIN_SUN, MIN_SUN + 0.35) : 0;
    // Night: the same light is the moon, cool blue.
    if (since > 15) this.sun.color.copy(MOON);
    else this.sun.color.copy(this.sunBaseColor).lerp(LOW_SUN, low * 0.6);
  }
  followSun(position) {
    const camera = this.sun.shadow.camera;
    const stepX = (camera.right - camera.left) / this.sun.shadow.mapSize.x;
    const stepY = (camera.top - camera.bottom) / this.sun.shadow.mapSize.y;
    // normalBiasTexels (set by a mode): the normal offset in shadow-map
    // texels, so it holds at every shadow quality (a fixed offset under one
    // texel striped curved surfaces with acne at medium and low).
    if (this.normalBiasTexels) this.sun.shadow.normalBias = this.normalBiasTexels * stepX;
    const x = position.dot(this.shadowRight),
      y = position.dot(this.shadowUp);
    this.shadowCenter
      .copy(position)
      .addScaledVector(this.shadowRight, Math.round(x / stepX) * stepX - x)
      .addScaledVector(this.shadowUp, Math.round(y / stepY) * stepY - y);
    this.sun.target.position.copy(this.shadowCenter);
    this.sun.position.copy(this.shadowCenter).add(this.sunOffset);
  }
  resize() {
    this.revision++;
    const w = innerWidth,
      h = innerHeight;
    this.renderer.setSize(w, h);
    const a = w / h, camera = this.camera;
    if (camera.isPerspectiveCamera) {
      camera.aspect = a;
      camera.near = this.nearClear ? Math.max(0.1, this.cameraDistance - this.nearClear) : this.defaultNear();
      camera.far = this.cameraDistance + 700;
    } else {
      camera.left = (-this.size * a) / 2;
      camera.right = (this.size * a) / 2;
      camera.top = this.size / 2;
      camera.bottom = -this.size / 2;
      camera.near = this.nearClear ? ORTHO_DISTANCE - this.nearClear : this.defaultNear();
    }
    camera.updateProjectionMatrix();
  }
  // "perspective" or "orthographic"; the view keeps its size, target and
  // angles (and the ADS zoom).
  setProjection(kind) {
    const next = this.cameras[kind];
    if (!next || next === this.camera) return;
    next.zoom = this.camera.zoom;
    this.camera = next;
    this.worldUI.setCamera(next);
    this.revision++;
    this.resize();
    this.updateCamera();
  }
  get projection() {
    return this.camera.isPerspectiveCamera ? "perspective" : "orthographic";
  }
  // How far the camera stands from its target (m).
  get cameraDistance() {
    return this.camera.isPerspectiveCamera
      ? this.size / 2 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2)
      : ORTHO_DISTANCE;
  }
  defaultNear() {
    return this.camera.isPerspectiveCamera ? Math.max(0.5, this.cameraDistance * 0.1) : 0.1;
  }
  // Cut away everything nearer than `metres` in front of the target (the
  // close-up looking in level past walls); null restores the default.
  setNearClear(metres) {
    if (this.nearClear === metres) return;
    this.nearClear = metres;
    this.resize();
  }
  setSunShadowsEnabled(enabled) {
    enabled = Boolean(enabled);
    if (enabled === this.sunShadowsEnabled) return;
    this.sunShadowsEnabled = enabled;
    // Keep the sunlight itself and independent player-vision depth passes.
    // Three's shadow-light count changes its lighting version, so lit materials
    // select the correct shadow/no-shadow program on the next world draw.
    this.sun.castShadow = enabled;
    if (enabled) {
      this.sun.shadow.needsUpdate = true;
      this.renderer.shadowMap.needsUpdate = true;
    }
    // Paused worlds redraw only on a render revision change.
    this.revision++;
  }
  view(at, size) {
    this.target.set(...at);
    this.size = size;
    this.resize();
    this.updateCamera();
  }
  fit(object, margin = 1.1) {
    object.updateWorldMatrix(true, true);
    const bounds = new THREE.Box3().setFromObject(object);
    bounds.getCenter(this.target);
    this.updateCamera();
    this.camera.updateMatrixWorld(true);
    const projected = bounds
        .clone()
        .applyMatrix4(this.camera.matrixWorldInverse),
      extent = projected.getSize(new THREE.Vector3());
    this.size =
      Math.max(extent.y, extent.x / (innerWidth / innerHeight)) * margin;
    this.resize();
    this.updateCamera();
  }
  // The air of a camera that looks level (render/horizon-sky.js): the fog's
  // reach `fog` [near, far] m, which ground marks then show out to, its
  // thinning with height `heightFog` [start, falloff] (fog.js), and a sky dome (`sky`: its rise and deepen);
  // null: the renderer's own fog, no dome (a camera looking down).
  setHorizon(air) {
    const fog = this.scene.fog, [near, far] = air?.fog ?? [this.baseFog.near, this.baseFog.far];
    fog.near = near; fog.far = far;
    setHeightFog(air?.heightFog, air?.mist);
    this.horizon?.dispose();
    this.horizon = air?.sky ? new HorizonSky(this.scene, { ...air.sky, sun: this.sun }) : null;
    this.groundProjection.setReach(air ? far : 0);
    this.revision++;
  }
  updateCamera() {
    const r = this.cameraDistance;
    this.camera.position.set(
      this.target.x + Math.sin(this.yaw) * Math.cos(this.elevation) * r,
      this.target.y + Math.sin(this.elevation) * r,
      this.target.z + Math.cos(this.yaw) * Math.cos(this.elevation) * r,
    );
    this.camera.lookAt(this.target);
    this.camera.position.addScaledVector(this.cameraOffset, this.cameraOffsetScale);
    this.camera.updateMatrixWorld();
    // A scripted shot (engine/render/cinematic-camera.js) lies over it when one is set and driven.
    this.cinematic?.apply(this.camera, this);
    this.atmosphere?.apply(this);
  }
  updateSceneWorldMatrices(gather = false) {
    if (this.frameWork)
      for (const actor of this.actorRoots) if (!actor.visible) this.frameWork.hiddenActors++;
    this.sceneMatrices.update(this.scene, this.camera, gather);
  }
  resetPresentationStencil() {
    // Owned pre-main-draw boundary, not a snapshot of arbitrary caller state.
    // Setters synchronize Three's cache without querying the driver or changing
    // framebuffer data. The subsequent main clear/materials own world stencil.
    const stencil=this.renderer.state.buffers.stencil;
    stencil.setTest(false);stencil.setMask(0xffffffff);
    stencil.setFunc(THREE.AlwaysStencilFunc,0,0xffffffff);
    stencil.setOp(THREE.KeepStencilOp,THREE.KeepStencilOp,THREE.KeepStencilOp);
    stencil.setClear(0);
  }
  // warmup: the loading warmup draw. A pass then draws every variant it can
  // draw in play, even ones the current view would skip (prepare(true)).
  preparePresentationPasses(warmup = false) {
    if (!this.presentationPasses.size) return;
    this.resetPresentationStencil();
    for (const prepare of this.presentationPasses) prepare(warmup);
  }
  setSceneLook(look, root) {
    if (look) this.sceneLook ??= new SceneLook();
    this.sceneLook?.configure(look, root);
    this.revision++;
  }
  renderPreparedScene(scene, camera, playerAt, sources = null) {
    tickShaderTime(performance.now() / 1000);
    slideCloudShadow(shaderSeconds());
    const info = this.renderer.info, autoReset = info.autoReset;
    const worldLook = scene === this.scene && this.worldLook?.enabled ? this.worldLook : null;
    const look = !worldLook && scene === this.scene && this.sceneLook?.look && this.renderer.getRenderTarget() === null
      ? this.sceneLook : null;
    // One actual draw group: presentation capture, shadows and main scene.
    // Preserve callers that already manage cumulative accounting themselves.
    if (autoReset === true) info.reset();
    info.autoReset = false;
    try {
      if (scene === this.scene) this.horizon?.update(this.daylight, this.sunStep);
      if (worldLook) {
        this.preparePresentationPasses();
        worldLook.begin();
        this.sceneMatrices.walk(worldLook.alternate, 0, camera);
      }
      if (!worldLook) this.preparePresentationPasses();
      if (scene === this.scene) {
        const sun = this.renderer.shadowMap.enabled && this.sun.castShadow ? this.sun : null;
        // The cached shadow may slide the sun along its light first
        // (shadow-cache.js alignDepth): culling sees the camera the pass uses.
        if (sun) this.staticShadow?.alignDepthForBlit();
        sun?.shadow.updateMatrices(sun);
        setSunShadowFade(this.staticShadow?.fade && !this.staticShadow.suspended ? sun?.shadow : null, this.shadowCenter);
        this.liveInstances.begin(camera, sun?.shadow.getFrustum(), this.canBatchCaster, sun?.shadow.camera, worldLook ? null : sources);
        this.spatialInstances.begin(camera, sun);
      }
      this.groundProjection.prepare(scene, camera, this.target);
      look?.begin(this.renderer, camera, this.target, playerAt);
      // The scene, bloom and SMAA in their order and targets (frame-passes.js).
      this.frames.draw(scene, camera);
    } finally {
      setSunShadowFade();
      if (scene === this.scene) {
        this.spatialInstances.end();
        this.liveInstances.end();
      }
      look?.end();
      worldLook?.end();
      info.autoReset = autoReset;
    }
  }
  // Actor roots (actorRoots) whose body and shadow cannot reach the view are
  // left out of this draw whole: not matrix-updated, batched or culled part
  // by part (50 field enemies are ~2,000 nodes; most stand off screen). Their
  // gameplay never reads these matrices; they update when back in view.
  hideOffViewActors() {
    const view = this.actorView, hidden = this.offView;
    view.setFromProjectionMatrix(this.actorViewMatrix.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
    // The greybox view (worldLook) draws no sun shadow (shadow-cache.js).
    const shadows = this.renderer.shadowMap.enabled && this.sun.castShadow && !this.worldLook?.enabled;
    const sunOffset = shadows ? this.sunOffset : FLAT_SUN, screen = hideBehindRidges(this), sites = hidden.length;
    for (const root of this.actorRoots)
      if (root.visible && root.parent === this.scene && !actorShadowInView(root, view, sunOffset, screen)) {
        root.visible = false;
        hidden.push(root);
      }
    this.lastOffView = hidden.length - sites;
  }
  showOffViewActors() {
    for (const root of this.offView) root.visible = true;
    this.offView.length = 0;
  }
  // What the profiler shows per frame (engine/profiler): actors drawn and left out.
  frameCounts() {
    return { "행위자": this.actorRoots.size, "화면 밖 행위자 (안 그림)": this.lastOffView ?? 0,
      "묶음으로만 그린 행위자": this.liveInstances.batchedUnits ?? 0,
      "월드 고정 UI": this.worldUI.attached.size,
      "행렬 갱신 노드": (this.sceneMatrices.walked ?? 0) + (this.crowd.walked ?? 0),
      "평면 골격으로 넘긴 뼈": this.crowd.skipped ?? 0,
      // The ground marks' frame: artwork drawn, receivers and lights drawn
      // into their depth, opted-out surfaces stencilled there.
      "바닥 투영 자국": this.groundProjection.counts.sources,
      "바닥 투영 깊이에 그린 물체": this.groundProjection.counts.captured,
      "바닥 투영 깊이 제외 면": this.groundProjection.counts.excluded };
  }
  render(playerAt) {
    const profile = this.frameWork, start = profile ? performance.now() : 0;
    this.updateCamera();
    // A high travelling shot follows the ground anchor, even with no actor ticking the light.
    if (this.staticShadow?.fade && this.cinematic?.weight > 0) this.followSun(this.cinematic.anchor);
    const kicked = this.cameraImpulse?.(this.impulseAngles);
    if (kicked) {
      this.steadyRotation.copy(this.camera.quaternion);
      this.camera.rotateX(this.impulseAngles.x).rotateY(this.impulseAngles.y);
      this.camera.updateMatrixWorld();
    }
    try {
      this.worldUI.update();
      this.hideOffViewActors();
      this.renderView(playerAt, profile, start);
    } finally {
      if (kicked) {
        this.camera.quaternion.copy(this.steadyRotation);
        this.camera.updateMatrixWorld();
      }
      this.showOffViewActors();
    }
  }
  renderView(playerAt, profile, start) {
    if (profile) {
      profile.camera = performance.now() - start;
      profile.sceneWorldUpdate = profile.sceneUpdates = profile.hiddenActors = 0;
    }
    const began = profile ? performance.now() : 0;
    // WorldLook reveals an alternate scene branch inside the prepared draw.
    const sources = this.worldLook?.enabled ? null : this.sceneMatrices;
    this.updateSceneWorldMatrices(!!sources);
    if (profile) {
      profile.sceneWorldUpdate = performance.now() - began;
      profile.sceneUpdates = 1;
    }
    const renderStart = profile ? performance.now() : 0;
    let gpuToken = null, rendered = false;
    try {
      try { gpuToken = this.gpuTimer?.begin() || null; } catch { /* Diagnostics never block a draw. */ }
      this.renderPreparedScene(this.scene, this.camera, playerAt, sources);
      rendered = true;
    } finally {
      try { this.gpuTimer?.end(gpuToken, rendered); } catch { /* Preserve render errors. */ }
      if (profile) profile.rendererOther = performance.now() - renderStart;
    }
  }
}
