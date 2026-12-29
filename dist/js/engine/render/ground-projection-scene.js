// The ground projection's capture draws, through the main scene object.
// Three keeps one lights state per scene object: receivers drawn in a scene of
// their own re-chose every material's program twice a frame (there and in the
// main draw), about 30 a frame and 2-4 ms of CPU while marks lay on the ground
// (render probe, RX 7900 GRE, 2026-11-29). So the capture swaps the main
// scene's children for its own and keeps the main draw's lights.

// Draws children as the scene's, without its background or matrix update.
export function renderThrough(renderer, scene, children, camera) {
  const kept = scene.children, background = scene.background, auto = scene.matrixWorldAutoUpdate;
  scene.children = children;
  scene.background = null;
  scene.matrixWorldAutoUpdate = false;
  try { renderer.render(scene, camera); } finally {
    scene.children = kept;
    scene.background = background;
    scene.matrixWorldAutoUpdate = auto;
  }
}

// The lights Three's main draw gathers: visible up to the scene, on the
// camera's layers. RegisteredObjects already sees every graph mutation, so
// collecting a long barrage never has to walk the whole map for new lights.
export class MainDrawLights {
  constructor() { this.all = new Set(); this.out = []; }
  visible(scene, camera) {
    const out = this.out;
    out.length = 0;
    for (const light of this.all) {
      let o = light;
      while (o && o !== scene && o.visible) o = o.parent;
      if (o === scene && light.layers.test(camera.layers)) out.push(light);
    }
    return out;
  }
}
