import * as THREE from "three";
import { prepareRuntimeObjects, runtimeObjectRoots } from "./runtime-objects.js";
import { delay, nextPaint } from "../../engine/lib/page-waits.js";
import { creationSeal } from "../../engine/render/creation-seal.js";
import { textureUploads } from "../../engine/render/staged-prepare.js";
import { setFieldStyle, gouache } from "../../engine/core/scene-look.js";
import { asHeld } from "../../engine/core/shadow-cache.js";
import { surfaceTexturesLoaded } from "../../engine/world/surface-slots.js";

/** Abort waits owned by the current raid preparation. */
export function waitForRaidPreparation(promise, signal) {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new DOMException("Raid preparation cancelled", "AbortError"));
    if (signal.aborted) { abort(); return; }
    signal.addEventListener("abort", abort, { once: true });
    Promise.resolve(promise).then(resolve, reject).finally(() => {
      signal.removeEventListener("abort", abort);
    });
  });
}

// Unsupported workers and blocked assets fall back to the same generator
// and the same seed. An actual generation error reaches normal raid error
// handling. Aborting the shield must never mount a late document.
export async function prepareFieldDocument(url, seed, faction, signal, job) {
  if (signal.aborted) throw signal.reason;
  let worker, timer;
  try {
    worker = new Worker(new URL(url, location.href), { type: "module" });
  } catch { return null; }
  try {
    return await waitForRaidPreparation(new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data.document);
      worker.onerror = event => { event.preventDefault(); resolve(null); };
      worker.onmessageerror = () => resolve(null);
      // Also handle a fetch that stalls without firing an error. The
      // synchronous fallback owns the same seed even on a slow device.
      timer = setTimeout(() => resolve(null), 30000);
      worker.postMessage({ seed, faction, ...(job && { job }) });
    }), signal);
  } finally {
    clearTimeout(timer);
    worker.terminate();
  }
}

export async function paintRaidPreparation(signal) {
  // The first RAF is before paint; the second lets the opaque shield paint
  // before synchronous world construction and driver resource work begin.
  // A hidden tab paints nothing and gets no RAF: it goes straight on.
  for (let i = 0; i < 2; i++)
    await waitForRaidPreparation(nextPaint(), signal);
}

function exposeForWarmup(scene) {
  const records = [];
  scene.traverse(object => {
    records.push({ object, visible: object.visible, frustumCulled: object.frustumCulled, autoUpdate: object.autoUpdate });
    // Do not change lighting variants by enabling intentionally hidden lights.
    if (!object.isLight) object.visible = true;
    object.frustumCulled = false;
    if (object.isLOD) object.autoUpdate = false;
  });
  return () => {
    for (const { object, visible, frustumCulled, autoUpdate } of records) {
      object.visible = visible;
      object.frustumCulled = frustumCulled;
      if (object.isLOD) object.autoUpdate = autoUpdate;
    }
    records.length = 0;
  };
}

// three draws every plain shadow caster with one shared depth material and
// picks its program again only when the caster kind changes (skinned,
// instanced, ...), from the caster drawn at that change (its map, alpha cut).
// Which caster that is depends on what is shown, so play can reach a variant
// the warmup draw never made (the drawn pistol right after the skinned body:
// a "uv" depth program at the first aim, 2026-11-17). For the warmup draws
// every caster picks its own variant. Returns the undo.
function ownShadowVariants(scene) {
  const own = [];
  scene.traverse(object => {
    if (!object.castShadow) return;
    const before = object.onBeforeShadow;
    own.push([object, Object.hasOwn(object, "onBeforeShadow") ? before : null]);
    object.onBeforeShadow = function (...args) {
      args[5].needsUpdate = true; // depthMaterial
      return before.apply(this, args);
    };
  });
  return () => {
    for (const [object, before] of own) {
      if (before) object.onBeforeShadow = before;
      else delete object.onBeforeShadow;
    }
  };
}

// Prelink the other field style with the same lights. Reuse the actual
// meshes without reparenting them or spending the game's random numbers
// on the UUID of the temporary group.
function compileOtherFieldStyle(render, alternates) {
  const { renderer, scene, camera } = render, seen = new Set();
  const random = Math.random;
  let field;
  try {
    Math.random = preparationRandom();
    field = new THREE.Group();
  } finally { Math.random = random; }
  scene.traverse(mesh => {
    const m = mesh.material;
    if (!m?.userData?.fieldStyle || seen.has(m)) return;
    field.children.push(mesh);
    seen.add(m);
  });
  if (!seen.size) return;
  try {
    for (const m of seen) setFieldStyle(m, !gouache.value);
    renderer.compile(field, camera, scene);
    if (alternates) for (const m of seen) alternates.add(renderer.properties.get(m).currentProgram);
  } finally {
    for (const m of seen) setFieldStyle(m, gouache.value);
  }
}

/** Start every program the scene (and detached weapon roots) needs at once,
 * so the driver links them in parallel (KHR_parallel_shader_compile), and
 * resolve when all are linked, the signal aborts or the context is lost.
 * Polled here, not with three's compileAsync: its timer outlives a cancelled
 * deploy and throws on the disposed materials. Without the extension the
 * warmup draw compiles after the texture uploads. Shadow-depth
 * variants are not covered by three's compile(): the warmup draw still makes
 * those. Sawmill cold load (2026-10-30): 15-17 s -> 10.4 s. */
export async function compileRaidPrograms(render, weaponRoots, signal, stage = null) {
  if (signal.aborted) return;
  const renderer = render.renderer;
  render.updateCamera();
  // Hidden objects too, as the warmup draw shows them (three's compile skips
  // the invisible): else each linked there, on the main thread, one by one.
  // And for the screen (sRGB), as the draw: a render target left bound picks
  // the linear-output variants instead.
  const restore = exposeForWarmup(render.scene), target = renderer.getRenderTarget(),
    face = renderer.getActiveCubeFace(), level = renderer.getActiveMipmapLevel();
  let materials;
  const alternates = new Set();
  try {
    renderer.setRenderTarget(null);
    compileOtherFieldStyle(render, alternates);
    materials = renderer.compile(render.scene, render.camera);
  } finally { restore(); renderer.setRenderTarget(target, face, level); }
  for (const root of weaponRoots)
    if (root && !root.parent) for (const m of renderer.compile(root, render.camera, render.scene)) materials.add(m);
  // Start the uploads while the driver links. Otherwise the first ground
  // capture uploads every character and prop in a single frozen frame.
  const uploads = textureUploads(materials), pending = new Set();
  if (renderer.extensions.has("KHR_parallel_shader_compile")) {
    for (const program of alternates) if (program) pending.add(program);
    for (const m of materials) {
      const program = renderer.properties.get(m).currentProgram;
      if (program) pending.add(program);
    }
  }
  const total = uploads.length + pending.size;
  while (uploads.length || pending.size) {
    if (signal.aborted || renderer.getContext().isContextLost()) return;
    // The budget is checked between images. One large upload can exceed it.
    const until = performance.now() + 12;
    while (uploads.length) {
      renderer.initTexture(uploads.pop());
      if (performance.now() >= until) break;
    }
    for (const program of pending) {
      if (!program.isReady()) continue;
      program.getUniforms();
      pending.delete(program);
    }
    const done = total - uploads.length - pending.size;
    stage?.(`셰이더·텍스처 준비 ${done}/${total}`, 0.7 * done / total);
    if (done < total) await delay(uploads.length ? 0 : 10);
  }
}

// Resolves once every program the renderer holds is linked (polled: the
// driver links them off the main thread), the signal aborts or the context is lost.
function programsLinked(renderer, signal, stage = null) {
  const pending = new Set(renderer.info.programs), parallel = renderer.extensions.has("KHR_parallel_shader_compile");
  for (const program of pending) if (program.isReady()) pending.delete(program);
  const total = pending.size;
  return new Promise(resolve => {
    const poll = () => {
      if (signal.aborted || !parallel || renderer.getContext().isContextLost()) return resolve();
      for (const program of pending) if (program.isReady()) pending.delete(program);
      if (total) stage?.(`효과 셰이더 컴파일 ${total - pending.size}/${total}`, 0.7 + 0.15 * (1 - pending.size / total));
      if (pending.size) delay(10).then(poll);
      else resolve();
    };
    poll();
  });
}

async function finalizeRaidPrograms(renderer, signal) {
  const programs = new Set(renderer.info.programs);
  await programsLinked(renderer, signal);
  // Compiled variants restored by hooks still defer their first-use check.
  for (const program of programs) {
    if (signal.aborted || renderer.getContext().isContextLost()) return;
    program.getUniforms();
  }
}

// Shader-only fixtures for variants that require a custom render or do not
// have a runtime object lease (for example, a sampled actor material).
const runtimeWarmups = [];
// Preparation must not advance the game's random sequence, so it draws from
// its own: the same values every load, but still varied. A constant broke
// THREE.MathUtils.generateUUID (every geometry built under it shared one
// uuid, so uuid-keyed caches such as the outline hulls handed a fallen
// enemy's pack the first box's hull on every part).
function preparationRandom() {
  let a = 0x2545f491;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function defineRuntimeWarmup(build, hook = null) {
  runtimeWarmups.push({ build, hook });
}
// The live frames' shader fallback stand-ins (creation-seal.js) on every
// geometry family, linked here so a late program never waits on them either.
defineRuntimeWarmup(() => creationSeal.fallbackFixture());

function compileLinearRaidPrograms(render) {
  const renderer = render.renderer, previous = renderer.getRenderTarget();
  const face = renderer.getActiveCubeFace(), level = renderer.getActiveMipmapLevel();
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  try {
    renderer.setRenderTarget(target);
    renderer.compile(render.scene, render.camera);
  } finally {
    renderer.setRenderTarget(previous, face, level);
    target.dispose();
  }
}

/** Parallel compile, then the warmup draw. Both are preventive: a failure is
 * logged and the deploy still attempts its ordinary first draw. False once
 * the preparation is cancelled. stage(text, share): what it is doing now and
 * how much of this warmup is done (0-1), for the loading screen (user
 * 2026-11-13: show the real loading, with a bar). */
export async function prepareRaidRender(render, depth, weaponRoots, signal, { runtime = true, stage = null, spawnModels = null, raid = null } = {}) {
  let late, pooled, poolsReady, samples = [];
  const fixtures = [];
  const random = Math.random;
  try {
    Math.random = preparationRandom();
    late = new THREE.Group();
    if (spawnModels) {
      samples = spawnModels();
      for (const root of samples) late.add(root);
    }
    if (runtime) {
      pooled = new THREE.Group();
      poolsReady = prepareRuntimeObjects(render.scene, pooled, raid);
      late.add(pooled);
      for (const { build } of runtimeWarmups) {
        const object = build();
        fixtures.push(object);
        late.add(object);
      }
    }
  } finally {
    Math.random = random;
  }
  render.scene.add(late);
  try {
    // Setup-only object UUIDs cannot advance the runtime effects' RNG.
    try {
      Math.random = preparationRandom();
      // Room in the live batches for every unit, wherever it walks: under a
      // roof it takes no sun shadow and draws in another batch.
      const roots = runtimeObjectRoots(render.scene), reserve = () => render.liveInstances?.prepare(roots, samples);
      if (raid) asHeld(roots, () => raid.vision.eachShade(samples, reserve));
      else reserve();
      render.spatialInstances?.prepare(raid?.map.root, render.staticShadow?.group);
      // The alternate world look (greybox), if built yet, is drawn in the main view instead.
      render.spatialInstances?.cullCells(render.worldLook?.built);
    } finally { Math.random = random; }
    try {
      await waitForRaidPreparation(Promise.all([render.frames.ready(), poolsReady, surfaceTexturesLoaded()]), signal);
      stage?.("셰이더 컴파일 중…", 0);
      await compileRaidPrograms(render, weaponRoots, signal, stage);
    } catch (error) {
      if (!signal.aborted) console.warn("[REEDLINE RAID COMPILE]", error);
    }
    if (signal.aborted) return false;
    // A hook may return an undo: its swapped materials stay in place through
    // the warmup draw, so the driver finishes them there, not at first use
    // (a kill's see-through corpse: 120 ms, 2026-11-10).
    const undos = [];
    try {
      if (runtime) {
        // Warmup hooks see the whole scene, as the warmup draw does.
        const restore = exposeForWarmup(render.scene);
        try {
          Math.random = preparationRandom();
          // Captures such as fluid dissolve use linear output, including the
          // fading materials installed by the hooks (every projected LOD level).
          compileLinearRaidPrograms(render);
          for (let i = 0; i < runtimeWarmups.length; i++) {
            const undo = runtimeWarmups[i].hook?.(fixtures[i], render);
            if (typeof undo === "function") undos.push(undo);
          }
          if (undos.length) compileLinearRaidPrograms(render);
        } finally {
          Math.random = random;
          restore();
        }
      }
      // The variants compiled since (linear outputs, hooks') linked first, off
      // the main thread: the draw below would wait on each in turn, 3.3 s of
      // frozen page under the title screen (its cheek stuck, user 2026-11-11).
      await programsLinked(render.renderer, signal, stage);
      if (signal.aborted) return false;
      stage?.("그림자·효과 준비 중…", 0.85);
      if (stage) await paintRaidPreparation(signal).catch(() => {}); // its text shows before the draw
      if (signal.aborted) return false;
      warmRaidRenderResources(render, depth, weaponRoots);
    } catch (error) {
      // Its finally has restored state.
      console.warn("[REEDLINE RAID WARMUP]", error);
    } finally {
      for (const undo of undos) undo();
    }
    try {
      await finalizeRaidPrograms(render.renderer, signal);
    } catch (error) {
      console.warn("[REEDLINE RAID WARMUP]", error);
    }
    return !signal.aborted;
  } finally {
    render.liveInstances?.end();
    render.spatialInstances?.end();
    late.removeFromParent();
    pooled?.clear();
    for (const root of samples) root.removeFromParent();
    // The warm copies' own geometry goes with them (each create() makes new
    // buffers: 24 a sawmill raid stayed on the GPU). Their materials stay
    // undisposed: disposing them would release the programs just linked.
    // What else a fixture made goes too: its own textures (a fleet's ship and
    // gate art), skeletons' bone textures and batches' data textures (~16
    // stayed on the GPU each sortie, user 2026-12-19); a texture is no program.
    for (const fixture of fixtures) releaseFixture(fixture);
  }
}

function releaseFixture(root) {
  root.traverse((object) => {
    if (object.userData.borrowed) return;
    if (object.geometry && !object.geometry.userData.shared) object.geometry.dispose();
    if (object.isSkinnedMesh) object.skeleton?.dispose();
    if (object.isBatchedMesh || object.isInstancedMesh) object.dispose();
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      if (!material || material.userData.shared) continue;
      for (const value of Object.values(material)) if (value?.isTexture && !value.userData.shared) value.dispose();
    }
  });
}

/** One finite production color/shadow draw and one depth-proxy upload draw. */
export function warmRaidRenderResources(render, depth, weaponRoots = [], lightsChanged = false) {
  const renderer = render.renderer;
  const target = renderer.getRenderTarget();
  const face = renderer.getActiveCubeFace(), level = renderer.getActiveMipmapLevel();
  const viewport = renderer.getViewport(new THREE.Vector4());
  const scissor = renderer.getScissor(new THREE.Vector4());
  const scissorTest = renderer.getScissorTest(), autoClear = renderer.autoClear;
  const shadows = renderer.shadowMap.enabled, shadowAutoUpdate = renderer.shadowMap.autoUpdate;
  const sunAutoUpdate = render.sun.shadow.autoUpdate;
  const temporaryTarget = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
    generateMipmaps: false, depthBuffer: true, stencilBuffer: false,
    format: THREE.RGBAFormat, type: THREE.UnsignedByteType,
  });
  temporaryTarget.texture.colorSpace = THREE.NoColorSpace;
  const detached = [];
  let restoreObjects = null, restoreShadows = null;
  try {
    // Inactive/holstered models already exist, but may be detached. Include
    // those finite roots without equipping weapons or touching their runtimes.
    for (const root of weaponRoots) {
      if (!root || root.parent) continue;
      const matrices = [];
      root.traverse(object => matrices.push({ object, matrix: object.matrix.clone(),
        world: object.matrixWorld.clone(), dirty: object.matrixWorldNeedsUpdate }));
      detached.push({ root, matrices });
      render.scene.add(root);
    }
    restoreObjects = exposeForWarmup(render.scene);
    restoreShadows = ownShadowVariants(render.scene);
    renderer.autoClear = true;
    renderer.shadowMap.autoUpdate = true;
    render.sun.shadow.autoUpdate = true;
    renderer.shadowMap.needsUpdate = render.sun.shadow.needsUpdate = true;
    // Keep the REAL default framebuffer: offscreen color targets select
    // different color-space/tone-mapping programs from production sRGB + the game tone mapping (color-grade.js).
    renderer.setRenderTarget(null);
    if (lightsChanged) compileOtherFieldStyle(render);
    const pixel = 1 / renderer.getPixelRatio();
    renderer.setViewport(0, 0, pixel, pixel);
    renderer.setScissor(0, 0, pixel, pixel);
    renderer.setScissorTest(true);
    render.updateCamera();
    render.updateSceneWorldMatrices();
    render.crowd?.update(render.scene, render.camera);
    // Projection-only layers are absent from the ordinary camera's compile
    // and draw. Use the real captures (fogless, linear artwork) while every
    // runtime sample is still exposed, then draw the composite and its bloom.
    render.groundProjection.prepare(render.scene, render.camera, render.target, { warmup: true });
    // Captures drawn before the scene each frame (the own body's depth), in
    // or out of view: else they link at the first frame that shows them.
    render.preparePresentationPasses(true);
    renderer.render(render.scene, render.camera);
    // The frame target, and the bloom's effect pass drawing the FX layer into
    // its own buffer (a variant of each FX program) and SMAA (graphics
    // options, switched live): made and linked now (frame-passes.js).
    render.frames.warm(render.scene, render.camera);
    restoreObjects();
    render.groundProjection.primeReceivers(render.scene);
    restoreObjects = null;
    // The static shadow cache bakes once more with only its fixed casters
    // unculled (as it re-bakes in play): a caster outside the first cached
    // area links its shadow program now, not when the player first walks
    // near it (the rack's textured slingshot, sawmill's feed crates).
    render.staticShadow?.warm(() => renderer.render(render.scene, render.camera));
    restoreShadows();
    restoreShadows = null;

    // No depth.update/CubeCamera.update: leave live visibility textures,
    // the cached eye position, proxy flags and uniforms untouched.
    renderer.shadowMap.enabled = false;
    renderer.setRenderTarget(temporaryTarget);
    if (depth) {
      const depthPass = depth.getWarmupPass();
      restoreObjects = exposeForWarmup(depthPass.scene);
      renderer.render(depthPass.scene, depthPass.camera);
    } else renderer.clear();
    // A one-time public completion barrier under the loading shield. No
    // recurring readback, fence polling, or resource-readiness monitor.
    renderer.readRenderTargetPixels(temporaryTarget, 0, 0, 1, 1, new Uint8Array(4));
  } finally {
    restoreShadows?.();
    restoreObjects?.();
    for (const { root, matrices } of detached) {
      root.removeFromParent();
      for (const { object, matrix, world, dirty } of matrices) {
        object.matrix.copy(matrix);
        object.matrixWorld.copy(world);
        object.matrixWorldNeedsUpdate = dirty;
      }
    }
    renderer.autoClear = autoClear;
    renderer.shadowMap.enabled = shadows;
    renderer.shadowMap.autoUpdate = shadowAutoUpdate;
    render.sun.shadow.autoUpdate = sunAutoUpdate;
    renderer.setViewport(viewport);
    renderer.setScissor(scissor);
    renderer.setScissorTest(scissorTest);
    renderer.setRenderTarget(target, face, level);
    // The uncull shadow draw is never the live gameplay shadow cache.
    renderer.shadowMap.needsUpdate = render.sun.shadow.needsUpdate = true;
    temporaryTarget.dispose();
  }
}
