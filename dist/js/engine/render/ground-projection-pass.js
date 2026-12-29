import { renderThrough, MainDrawLights } from "./ground-projection-scene.js";
import * as THREE from "three";
import { FX_LAYER, SCENE_DEPTH, PROJECTING_GLOW } from "../core/bloom-pipeline.js";
import { GROUND_PROJECTION_LAYER, PROJECTION_CHANGED, projectionComposite } from "./ground-projection.js";
import { GroundLevels } from "./ground-projection-levels.js";
import { GroundProjectionRegion } from "./ground-projection-region.js";
import { GroundReceiverBranches, receiverBounds, receiverCells } from "./ground-receivers.js";
import { profiler } from "../profiler/frame-profiler.js";

// The profiler's row for the receivers' walk (the capture's draws are three's rows).
const COLLECT = "렌더: 바닥 투영 › 받는 면 고르기";

// Keep registration tied to Three's graph mutations, including reparenting
// an entire subtree or marking an already attached mesh as projected.
class RegisteredObjects {
  constructor(branchAdded, branchChanged) {
    this.artwork = new Set();
    this.lights = new MainDrawLights();
    this.addChild = event => {
      branchAdded?.(event.target, event.child);
      branchChanged(event.target);
      this.add(event.child);
    };
    this.removeChild = event => {
      branchChanged(event.target, event.child);
      this.remove(event.child);
    };
    this.change = event => this.classify(event.target);
  }
  attach(scene) {
    if (this.scene === scene) return;
    if (this.scene) this.remove(this.scene);
    this.scene = scene;
    if (scene) this.add(scene);
  }
  add(object) {
    if (object.isLight) this.lights.all.add(object);
    object.addEventListener("childadded", this.addChild);
    object.addEventListener("childremoved", this.removeChild);
    object.addEventListener(PROJECTION_CHANGED, this.change);
    this.classify(object);
    for (const child of object.children) this.add(child);
  }
  remove(object) {
    if (object.isLight) this.lights.all.delete(object);
    object.removeEventListener("childadded", this.addChild);
    object.removeEventListener("childremoved", this.removeChild);
    object.removeEventListener(PROJECTION_CHANGED, this.change);
    this.artwork.delete(object);
    for (const child of object.children) this.remove(child);
  }
  classify(object) {
    if (object.userData.groundProjection) this.artwork.add(object);
    else this.artwork.delete(object);
  }
}

const MATERIAL_STATE = ["colorWrite", "depthWrite", "depthTest", "blending", "blendSrc", "blendDst",
  "blendEquation", "blendSrcAlpha", "blendDstAlpha", "blendEquationAlpha", "fog", "stencilWrite",
  "depthFunc", "stencilFunc", "stencilRef", "stencilFuncMask", "stencilWriteMask", "stencilFail", "stencilZFail", "stencilZPass"];
const EMPTY = [];
const canWriteDepth = m => m.visible && !m.transparent && m.depthWrite && m.depthTest && m.colorWrite;
const canProject = m => m.visible && m.opacity > 0;
// Which artwork an atlas takes.
const isInk = o => !o.userData.groundProjectionLight, isLight = o => Boolean(o.userData.groundProjectionLight),
  isGlow = o => Boolean(o.userData.groundProjectionBloom);
// 0: hidden, 1: receiver, 2: visible opt-out (still occludes the camera).
function visibility(object) {
  let state = 1;
  for (; object; object = object.parent) {
    if (!object.visible) return 0;
    if (object.userData.groundProjectionReceiver === false) state = 2;
  }
  return state;
}
const anyMaterial = (material, test) => Array.isArray(material) ? material.some(test) : material && test(material);
const STENCIL = { depthFunc: THREE.EqualDepth, depthWrite: false, stencilWrite: true, stencilRef: 1,
  stencilFunc: THREE.AlwaysStencilFunc, stencilFuncMask: 0xff, stencilWriteMask: 0xff,
  stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.ReplaceStencilOp };

// The camera's depth (24 bits, as before) with a stencil to mark the
// pixels where an opted-out surface is the nearest.
// Depth and stencil only (colour writes are off), so it shares the screen's
// shader programs (screenPrograms, tools/three-webgl.mjs) instead of
// switching every captured material's program in and out each frame.
const depthTarget = () => {
  const target = new THREE.WebGLRenderTarget(1, 1, { stencilBuffer: true });
  target.screenPrograms = true; target.texture.name = "바닥 투영 깊이";
  target.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedInt248Type);
  target.depthTexture.format = THREE.DepthStencilFormat;
  return target;
};
const atlasTarget = (name, { width, height }) => {
  const target = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, depthBuffer: false });
  target.texture.name = name;
  return target;
};
// Pushes the marked pixels to the far plane: the composite skips them.
const farMarked = () => {
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    vertexShader: "void main() { gl_Position = vec4(position.xy, 1., 1.); }",
    fragmentShader: "void main() { gl_FragColor = vec4(0.); }",
    colorWrite: false, depthFunc: THREE.AlwaysDepth, stencilWrite: true, stencilWriteMask: 0,
    stencilFunc: THREE.EqualStencilFunc, stencilRef: 1,
  }));
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.matrixWorldAutoUpdate = false;
  scene.add(quad);
  return scene;
};

export class GroundProjectionPass {
  // skip(object): a branch that only occludes marks, never receives them
  // (moving things), left out of the capture; the scene depth hides the ink
  // behind it (projectionFragment).
  constructor(renderer, scene = null, branchAdded = null, skip = null) {
    this.renderer = renderer;
    this.skip = skip;
    this.view = depthTarget();
    this.markScene = new THREE.Scene();
    this.markScene.matrixWorldAutoUpdate = false;
    this.farScene = farMarked();
    this.levels = new GroundLevels();
    this.art = atlasTarget("바닥 투영 자국", this.levels);
    this.lightArt = atlasTarget("바닥 투영 빛", this.levels);
    this.glowArt = atlasTarget("바닥 투영 광채", this.levels);
    this.camera = this.levels.camera;
    this.camera.layers.set(GROUND_PROJECTION_LAYER);
    this.captureScene = new THREE.Scene();
    this.captureScene.matrixWorldAutoUpdate = false;
    // The artwork camera sees no lights. Keep that empty light list separate
    // so the receiver shaders don't switch lighting state every frame.
    this.artScene = new THREE.Scene();
    this.artScene.matrixWorldAutoUpdate = false;
    this.captureEnvironments = [this.captureScene, this.markScene];
    this.size = new THREE.Vector2();
    this.region = new GroundProjectionRegion();
    this.branches = new GroundReceiverBranches(scene);
    this.receiverSphere = new THREE.Sphere();
    this.captureChildren = [];
    this.bared = [];
    this.heldChildren = [];
    this.bareEpochs = new WeakMap();
    this.clear = new THREE.Color();
    this.viewport = new THREE.Vector4();
    this.scissor = new THREE.Vector4();
    this.sources = [];
    this.inactive = [];
    this.hidden = [];
    this.excluded = [];
    this.markChildren = [];
    this.artChildren = [];
    this.saved = [];
    this.materialEpochs = new WeakMap();
    this.epoch = 1;
    this.savedCount = this.hiddenCount = 0;
    this.toHide = [];
    this.updatedLods = [];
    // The last frame's capture, for the profiler: marks drawn, receivers
    // drawn into the depth, opted-out ones stencilled, objects hidden.
    this.counts = { sources: 0, captured: 0, excluded: 0, hidden: 0 };
    this.objects = new RegisteredObjects(branchAdded, (parent, removed) => this.branches.invalidate(parent, removed));
    // The composite's camera crops: every source's columns, and the glowing ones'.
    this.clip = new THREE.Vector4(); this.glowClip = new THREE.Vector4();
    this.overlay = projectionComposite(this);
    if (scene) this.objects.attach(scene);
  }
  // How far marks reach: a camera that looks level sees `reach` m; 0: one
  // that looks down sees its own footprint (ground-projection-levels.js).
  // The atlases are resized, so call it while loading.
  setReach(reach) {
    const { levels } = this;
    levels.setReach(reach);
    this.art.setSize(levels.width, levels.height);
    for (const target of [this.lightArt, this.glowArt])
      target.setSize(levels.width / levels.lightStep, levels.height / levels.lightStep);
    this.overlay.material.uniforms.levelCount.value = levels.count;
  }
  save(material) {
    if (this.materialEpochs.get(material) === this.epoch) return false;
    this.materialEpochs.set(material, this.epoch);
    const at = this.savedCount++;
    const entry = this.saved[at] ??= { material: null, state: [] };
    entry.material = material;
    const state = entry.state;
    for (let i = 0; i < MATERIAL_STATE.length; i++) state[i] = material[MATERIAL_STATE[i]];
    return true;
  }
  // Counts reset before the loops: code after a loop optimised mid-run (OSR) deopted every call.
  restoreMaterials() {
    const count = this.savedCount;
    this.savedCount = 0; this.epoch++;
    for (let j = 0; j < count; j++) {
      const { material, state } = this.saved[j];
      for (let i = 0; i < MATERIAL_STATE.length; i++) material[MATERIAL_STATE[i]] = state[i];
      this.saved[j].material = null;
    }
  }
  hide(object) {
    this.hidden[this.hiddenCount++] = object;
    object.visible = false;
  }
  restoreObjects() {
    const count = this.hiddenCount, hidden = this.hidden;
    this.hiddenCount = 0;
    for (let i = 0; i < count; i++) { hidden[i].visible = true; hidden[i] = null; }
  }
  // The capture draws only collected objects: one with children has them
  // taken away for the capture's draws (restoreChildren puts them back), so
  // Three does not walk into them. Assigning the same property keeps the
  // object's shape; the Object.create stand-ins used before made each mesh a
  // prototype, which put every later read of it on V8's slow path.
  leaf(object) {
    if (object.children.length && this.bareEpochs.get(object) !== this.epoch) {
      this.bareEpochs.set(object, this.epoch);
      this.bared.push(object);
    }
    return object;
  }
  bareChildren() {
    const { bared, heldChildren } = this;
    for (let i = 0; i < bared.length; i++) {
      heldChildren[i] = bared[i].children;
      bared[i].children = EMPTY;
    }
  }
  restoreChildren() {
    const { bared, heldChildren } = this;
    for (let i = 0; i < bared.length; i++) {
      if (bared[i].children === EMPTY) bared[i].children = heldChildren[i];
      heldChildren[i] = null;
    }
    bared.length = 0;
  }
  overlaps(object, warmup) {
    if (warmup || !this.region.count) return true;
    // A packed batch has no single useful sphere. Test the cells it actually
    // drew, whose bounds the spatial pass computed while placing the map.
    const cells = object.isInstancedMesh && receiverCells.get(object);
    if (cells) {
      for (let i = 0; i < cells.length; i++) if (this.region.overlaps(cells[i])) return true;
      return false;
    }
    const bounds = receiverBounds(object);
    return !bounds || this.region.overlaps(this.receiverSphere.copy(bounds).applyMatrix4(object.matrixWorld));
  }
  collect(object, camera, warmup, receiver = true) {
    if (!object.visible || object.userData.groundProjection) return;
    const { layers, material, userData } = object;
    // Animated blades and crowns hide marks with the main depth buffer.
    // A warning decal belongs on the ground below them, not on the leaves.
    if (!warmup && (userData.grass || userData.foliage || this.skip?.(object))) return;
    receiver &&= userData.groundProjectionReceiver !== false;
    if (layers.test(camera.layers)) {
      if (object.isLOD && object.autoUpdate) {
        object.update(camera);
        object.autoUpdate = false;
        this.updatedLods.push(object);
      }
      if (object.isLight) return; // the main draw's lights: captureDepth
      if (material && !userData.groundProjectionOverlay) {
        if (userData.outline || !anyMaterial(material, canWriteDepth)) {
          this.toHide.push(object);
          return;
        }
        if (this.overlaps(object, warmup)) {
          const leaf = this.leaf(object);
          this.captureChildren.push(leaf);
          if (!receiver || !object.isMesh) this.excluded.push(leaf);
          if (Array.isArray(material)) for (const m of material) this.save(m);
          else this.save(material);
        }
      }
    }
    if (warmup || !this.region.count || object.children.length < 8) {
      for (const child of object.children) this.collect(child, camera, warmup, receiver);
    } else this.branches.forEach(object, this.region, child => this.collect(child, camera, warmup, receiver));
  }
  prepare(scene, camera, focus, options) {
    this.overlay.visible = false;
    const counts = this.counts;
    counts.sources = counts.captured = counts.excluded = counts.hidden = 0;
    if (this.objects.scene !== scene) this.branches.reset(scene);
    this.objects.attach(scene);
    const { artwork } = this.objects;
    const { sources, inactive, excluded, markChildren, toHide, artChildren } = this;
    const warmup = options?.warmup;
    let glowCount = 0;
    for (const o of artwork) {
      if (!visibility(o)) continue;
      // Warmup includes dormant programs. In play, no live artwork means
      // there is no reason to touch any receiver or issue a capture.
      if (warmup || (o.count !== 0 && o.geometry?.instanceCount !== 0 && anyMaterial(o.material, canProject))) {
        sources.push(o);
        if (isGlow(o)) glowCount++;
      } else inactive.push(o);
    }
    if (!sources.length) { inactive.length = 0; return; }
    counts.sources = sources.length;
    if (this.overlay.parent !== scene) scene.add(this.overlay);
    const r = this.renderer, target = r.getRenderTarget(), auto = r.autoClear,
      shadowAuto = r.shadowMap.autoUpdate, shadowNeeds = r.shadowMap.needsUpdate,
      alpha = r.getClearAlpha(), capture = this.captureScene,
      depthOn = SCENE_DEPTH.on.value, projectingGlow = PROJECTING_GLOW.value;
    r.getClearColor(this.clear);
    const viewport = r.getViewport(this.viewport), scissor = r.getScissor(this.scissor), scissorTest = r.getScissorTest();
    try {
      SCENE_DEPTH.on.value = PROJECTING_GLOW.value = 0;
      if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld();
      const { clip, glowClip, region, levels } = this;
      levels.frame(camera, focus);
      this.overlay.material.uniforms.inverseViewProjection.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
      const size = target ? this.size.set(target.width, target.height) : r.getDrawingBufferSize(this.size);
      this.view.setSize(size.x, size.y);
      if (warmup) clip.set(-1, -1, 1, 1), glowClip.set(-1, -1, 1, 1), region.everything(sources, levels);
      else if (!region.update(sources, levels, camera, size, this.view.scissor, clip, glowClip)) return;
      this.view.scissorTest = !warmup;
      capture.children = this.captureChildren;
      // The marks draw as in the capture (same fog, environment, lights).
      for (const copy of this.captureEnvironments) {
        copy.matrixWorld.copy(scene.matrixWorld);
        copy.fog = scene.fog;
        copy.environment = scene.environment;
        copy.environmentIntensity = scene.environmentIntensity;
        copy.environmentRotation.copy(scene.environmentRotation);
      }
      r.autoClear = true;
      r.shadowMap.autoUpdate = r.shadowMap.needsUpdate = false;
      r.setScissorTest(false);
      r.setClearColor(0, 0);
      this.captureDepth(scene, camera, warmup);
      for (const o of inactive) this.hide(o);
      this.drawArtwork(scene);
      // The bloom's effect pass draws the composite's glow atlas alone: without glowing artwork in view
      // (glowClip empty) it stays out (a lone scorch mark ran the whole blur chain to add nothing, 2026-12-07).
      this.overlay.layers[warmup || (glowCount && glowClip.x < glowClip.z && glowClip.y < glowClip.w) ? "enable" : "disable"](FX_LAYER);
      this.overlay.visible = true;
    } finally {
      this.restoreChildren();
      this.restoreMaterials();
      this.restoreObjects();
      for (const lod of this.updatedLods) lod.autoUpdate = true;
      this.updatedLods.length = 0;
      capture.children = this.markScene.children = this.artScene.children = EMPTY;
      sources.length = inactive.length = excluded.length = markChildren.length = toHide.length = artChildren.length = 0;
      this.captureChildren.length = 0;
      SCENE_DEPTH.on.value = depthOn;
      PROJECTING_GLOW.value = projectingGlow;
      this.camera.layers.set(GROUND_PROJECTION_LAYER);
      r.autoClear = auto;
      r.shadowMap.autoUpdate = shadowAuto;
      r.shadowMap.needsUpdate = shadowNeeds;
      // The renderer's viewport and scissor first, then the target, which
      // applies them as three does (canvas: CSS pixels times the pixel ratio,
      // floored). setViewport applies them rounded: at a fractional ratio
      // (1029 x 7/6 = 1200.5) that drew the frame 1 px taller than the
      // buffer whenever marks were in view.
      r.setViewport(viewport);
      r.setScissor(scissor);
      r.setScissorTest(scissorTest);
      r.setRenderTarget(target);
      r.setClearColor(this.clear, alpha);
    }
  }
  // Under the loading screen, after the warmup draw has put the scene back
  // (it shows everything unculled: bounds read then are none, and an index
  // built there kept every fixed branch out for the whole raid, each frame
  // with a mark walking all the map's scenery, 2 ms; 2026-12-19): the
  // receivers' index built now, not in the raid's first frame with a mark.
  primeReceivers(scene) {
    this.objects.attach(scene);
    this.branches.reset(scene);
    this.branches.prime(scene);
  }
  // The camera's depth of the receivers under the marks (with the opted-out
  // surfaces' stencil): what the overlay projects the artwork onto. The
  // profiler's counts say what it drew (frameCounts).
  captureDepth(scene, camera, warmup) {
    const { sources, excluded, markChildren, toHide } = this, r = this.renderer, capture = this.captureScene;
    // The depth draw keeps real receiver shaders (alpha cutouts, LOD
    // fades, skinned meshes) but only visits overlapping, visible leaves.
    profiler.enter(COLLECT);
    this.collect(scene, camera, warmup);
    for (const light of this.objects.lights.visible(scene, camera)) this.captureChildren.push(this.leaf(light)), this.markChildren.push(light);
    profiler.exit();
    // Classify every object before changing any shared material.
    for (let i = 0; i < this.savedCount; i++) {
      const m = this.saved[i].material;
      if (m.transparent || !m.depthTest || !m.colorWrite) m.depthWrite = false;
      m.colorWrite = m.stencilWrite = false;
    }
    const count = markChildren.length;
    for (const o of toHide) this.hide(o);
    for (const o of sources) this.hide(o);
    r.setRenderTarget(this.view);
    this.bareChildren();
    renderThrough(this.renderer, scene, capture.children, camera);
    // Mark opt-outs only where their depth matches the nearest surface.
    for (const o of excluded) {
      markChildren.push(o);
      const material = o.material;
      if (Array.isArray(material)) for (const m of material) {
        this.save(m);
        Object.assign(m, STENCIL);
      }
      else {
        this.save(material);
        Object.assign(material, STENCIL);
      }
    }
    if (markChildren.length > count || warmup) {
      r.autoClear = false;
      renderThrough(this.renderer, scene, markChildren, camera);
      r.render(this.farScene, camera);
      r.autoClear = true;
    }
    this.restoreChildren();
    this.restoreMaterials();
    this.restoreObjects();
    const counts = this.counts;
    counts.captured = this.captureChildren.length;
    counts.excluded = excluded.length;
    counts.hidden = toHide.length;
  }
  // The registered artwork drawn by the projector camera into the mark,
  // light and glow atlases.
  drawArtwork(scene) {
    const { sources, artChildren, region, overlay } = this, { uniforms } = overlay.material;
    // Original geometry/materials are the artwork, so rings, atlas cells,
    // instanced particles and batched marks share exactly this one path.
    for (const o of sources) {
      const material = o.material;
      if (Array.isArray(material)) for (const m of material) this.artMaterial(m);
      else this.artMaterial(material);
    }
    // Only the registered artwork enters the projector camera. If one
    // source contains another, Three already visits the child with its parent.
    for (const object of sources) {
      let parent = object.parent;
      while (parent && !parent.userData.groundProjection) parent = parent.parent;
      if (!parent) artChildren.push(object);
    }
    this.artScene.children = artChildren;
    this.artScene.matrixWorld.copy(scene.matrixWorld);
    this.drawAtlas(this.art, uniforms.artBounds.value, region.crops.ink, isInk);
    uniforms.lightOn.value = Number(this.drawAtlas(this.lightArt, uniforms.lightBounds.value, region.crops.light, isLight));
    // Last: the glow's own shader state (the pass puts it back).
    SCENE_DEPTH.on.value = PROJECTING_GLOW.value = 1;
    uniforms.glowOn.value = Number(this.drawAtlas(this.glowArt, uniforms.glowBounds.value, region.crops.glow, isGlow));
  }
  // One atlas: each level some of its artwork shows in, cleared, drawn and
  // read inside the crop of that artwork there. false: nothing to draw.
  drawAtlas(target, bounds, crops, takes) {
    const { sources, region, levels, renderer: r } = this;
    let drawn = false;
    for (let k = 0; k < levels.count; k++) {
      if (!region.cropLevel(target, bounds[k], crops[k], levels, k)) continue;
      for (let i = 0; i < sources.length; i++) sources[i].visible = takes(sources[i]) && (region.masks[i] & 1 << k) !== 0;
      try {
        levels.project(k);
        r.setRenderTarget(target);
        r.render(this.artScene, this.camera);
        drawn = true;
      } finally { for (const o of sources) o.visible = true; }
    }
    return drawn;
  }
  artMaterial(m) {
    if (!this.save(m)) return;
    m.depthTest = m.depthWrite = m.stencilWrite = m.fog = false;
    const additive = m.blending === THREE.AdditiveBlending;
    m.blending = THREE.CustomBlending;
    m.blendEquation = m.blendEquationAlpha = THREE.AddEquation;
    m.blendSrc = m.premultipliedAlpha ? THREE.OneFactor : THREE.SrcAlphaFactor;
    m.blendDst = additive ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor;
    m.blendSrcAlpha = additive ? THREE.ZeroFactor : THREE.OneFactor;
    m.blendDstAlpha = additive ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor;
    // A stamp's ink (GroundDecalBatch): the larger of it and what is there
    // (premultiplied colour and coverage), not one laid over the other, so
    // that overlapping marks do not add up their darkness.
    if (m.userData.inkCap) m.blendEquation = m.blendEquationAlpha = THREE.MaxEquation;
  }
  dispose() {
    this.branches.dispose();
    this.objects.attach(null);
    this.overlay.removeFromParent();
    this.overlay.geometry.dispose();
    this.overlay.material.dispose();
    const far = this.farScene.children[0];
    far.geometry.dispose();
    far.material.dispose();
    for (const target of [this.view, this.art, this.lightArt, this.glowArt]) target.dispose();
  }
}
