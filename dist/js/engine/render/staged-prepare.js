import * as THREE from "three";

// Decode data maps before their first upload. ImageBitmap fixes orientation at
// decode time. A source we are going to crop into a canvas still needs its
// original top-left origin and Three's normal flip on the finished atlas.
export async function loadRawMap(url, { flipY = true, forCanvas = false } = {}) {
  if (forCanvas || !globalThis.createImageBitmap) {
    const map = await new THREE.TextureLoader().loadAsync(url);
    map.flipY = flipY;
    return map;
  }
  const loader = new THREE.ImageBitmapLoader().setOptions({
    imageOrientation: flipY ? "flipY" : "none", premultiplyAlpha: "none",
  });
  const bitmap = await loader.loadAsync(url);
  const map = new THREE.Texture(bitmap);
  map.flipY = flipY;
  map.needsUpdate = true;
  map.addEventListener("dispose", () => bitmap.close());
  return map;
}

// Shared by the ready room and the raid loading screen. A material may
// bind the same image through both a map and a custom shader uniform.
export function textureUploads(materials) {
  const textures = new Set();
  const take = value => {
    if (value?.isTexture && !value.isRenderTargetTexture && !value.isDepthTexture &&
        value.image && value.image.complete !== false) textures.add(value);
  };
  for (const material of materials) {
    for (const key in material) take(material[key]);
    for (const key in material.uniforms) take(material.uniforms[key]?.value);
  }
  return [...textures];
}

// A root made outside a loading screen (the ready room's character) shown
// without a stalled frame: its shader programs are started at once, the
// driver links them off the main thread (KHR_parallel_shader_compile), and
// its textures go to the GPU one a step; step() is true once all of it is
// there, and the caller shows the root only then (and keeps stepping until
// finished: its shadows follow its first picture). Drawn at once instead,
// three waits for each program's link in the first frame that uses it
// (measured 2026-12-19, ready room: one 2.6-3.2 s frame, ~2.0 s of link wait
// and ~0.5 s of texture upload). Without the extension step() is true after
// the uploads: the first draw links as before.
const FIRST_SCALE = 1e-4, ROUND = 2; // the first draws' size, and programs first drawn in a frame
export function stagedPrepare(renderer, root, camera, scene) {
  const shown = root.visible;
  root.visible = true; // three's compile skips the invisible
  root.updateMatrixWorld(true);
  const target = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), level = renderer.getActiveMipmapLevel();
  let materials;
  try {
    renderer.setRenderTarget(null); // the screen's variants, as the draw's
    materials = renderer.compile(root, camera, scene);
  } finally {
    renderer.setRenderTarget(target, face, level);
    root.visible = shown;
  }
  const uploads = textureUploads(materials), parallel = renderer.extensions.has("KHR_parallel_shader_compile");
  // The first draw of each program is work for the driver too (ANGLE builds
  // its D3D shaders at the first draw: all of them in one frame held the
  // page 0.55 s, measured). So the root's first draws are spread: drawn a
  // few programs a round at a size no pixel shows (FIRST_SCALE), the next
  // round when a fence says the driver is through with the last. Its
  // shadows come the same way after its first picture: three makes the
  // shadow-depth programs in its shadow pass, and their first-use checks
  // asked while the driver was still busy held a frame 0.7 s (measured).
  const casters = [], rounds = new Map();
  root.traverse(object => {
    if (object.castShadow) { object.castShadow = false; casters.push(object); }
    if (!object.isMesh && !object.isLine && !object.isPoints) return;
    const material = Array.isArray(object.material) ? object.material[0] : object.material;
    const key = renderer.properties.get(material).currentProgram ?? material;
    if (!rounds.has(key)) rounds.set(key, []);
    rounds.get(key).push([object, object.layers.mask]);
    object.layers.mask = 0;
  });
  const waiting = [...rounds.values()], gl = renderer.getContext(), scale = root.scale.clone();
  let phase = "upload", fence = null, drew = false;
  // True once the driver has done all sent before the last call's draw.
  const through = () => {
    if (!drew) return true;
    if (!fence) { fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); return false; }
    if (!gl.isContextLost() && gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) return false;
    gl.deleteSync(fence);
    fence = null;
    return true;
  };
  const restore = () => {
    for (const round of waiting.splice(0)) for (const [object, mask] of round) object.layers.mask = mask;
    for (const object of casters) object.castShadow = true;
    root.scale.copy(scale);
    if (fence) gl.deleteSync(fence);
    fence = null;
    work.finished = true;
  };
  const work = {
    finished: false,
    // During the sub-pixel draws the root does not have its physical size.
    get miniature() { return phase === "draw"; },
    // Each frame before the draw, until finished; the root is drawn in a
    // frame only when this returned true. One texture a call, then the
    // links, then the first draws (too small to see), then the root as it
    // is, then its shadows.
    step() {
      if (phase === "upload") {
        const texture = uploads.pop();
        if (texture) { renderer.initTexture(texture); return false; }
        phase = "link";
      }
      if (phase === "link") {
        if (parallel) {
          for (const material of materials)
            if (renderer.properties.get(material).currentProgram?.isReady() === false) return false;
          // Their first-use checks (link status, uniforms: a blocking query
          // each) here, in a frame that starts no other program.
          for (const material of materials) renderer.properties.get(material).currentProgram?.getUniforms();
        }
        root.scale.multiplyScalar(FIRST_SCALE);
        phase = "draw";
      }
      if (phase === "draw") {
        if (!through()) return true;
        if (waiting.length) {
          for (const round of waiting.splice(0, ROUND)) for (const [object, mask] of round) object.layers.mask = mask;
          return drew = true;
        }
        root.scale.copy(scale);
        phase = "shown";
        return drew = true;
      }
      if (phase === "shown" && through()) restore();
      return true;
    },
    // Let go before finished: the root as it was given.
    cancel() { if (!work.finished) restore(); },
  };
  return work;
}
