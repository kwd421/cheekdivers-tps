// Pictures for the animation golden (golden-page.js): chosen scenario frames
// drawn by the game's renderer (cel shading, outlines, sun shadow) on bare
// ground, from the gameplay camera (its yaw, 61 deg down, 18.6 m view: the
// actor at her raid size, cropped round her), close up (2.4 m view) and
// level from her left (side).
// Each picture is read back in the same task as its draw, as a PNG.
import * as THREE from "three";
import { RenderSystem, CAMERA_YAW } from "@game/view/core/renderer.js";
import { GAMEPLAY_CAMERA_SIZE, GAMEPLAY_CAMERA_ELEVATION } from "@game/view/game/gameplay-camera-scale.js";
import { box } from "@game/engine/world/geometry/primitives.js";
import { initializeSettings } from "@game/rules/settings/settings.js";
import { browserStorage } from "@game/engine/platform/browser-storage.js";

const VIEWS = {
  game: { size: GAMEPLAY_CAMERA_SIZE, elevation: GAMEPLAY_CAMERA_ELEVATION, crop: 360 },
  close: { size: 2.4, elevation: GAMEPLAY_CAMERA_ELEVATION, crop: 0 },
  // Level from her left: a held gun's height over the walk.
  side: { size: 2.4, elevation: 0.08, yaw: -Math.PI / 2, crop: 0 },
};

// list: [{ scenario, frame, views: ["game", "close", "side"] }]
export function createGoldenShots(canvas, list) {
  initializeSettings(browserStorage);
  const render = new RenderSystem(canvas);
  render.environment({ sky: "#b9c4bf", fog: "#b9c4bf", sun: "#fff0d2", ambient: "#c6dce0", sunIntensity: 2.8,
    ambientIntensity: 2.1, fillIntensity: 1, shadowBounds: 3 }, render.scene);
  Object.assign(render.scene.fog, { near: 1e4, far: 2e4 });
  const ground = new THREE.Group();
  box(ground, 0, -0.05, 0, 14, 0.1, 14, "#c99a55", 0);
  render.scene.add(ground);
  render.followSun(new THREE.Vector3(0, 0, 0));
  const wanted = new Map(list.map((item) => [`${item.scenario}:${item.frame}`, item.views ?? ["game", "close", "side"]]));
  const taken = [], crop = document.createElement("canvas");
  function draw(view) {
    const v = VIEWS[view];
    render.target.set(0, 0.7, 0);
    render.yaw = v.yaw ?? CAMERA_YAW; render.elevation = v.elevation; render.size = v.size;
    render.resize(); render.updateCamera();
    render.render();
    if (!v.crop) return canvas.toDataURL("image/png");
    // The actor's own pixels at raid scale: a square round the screen centre.
    const w = canvas.width, h = canvas.height, side = Math.min(v.crop, w, h);
    crop.width = crop.height = side;
    crop.getContext("2d").drawImage(canvas, (w - side) / 2, (h - side) / 2, side, side, 0, 0, side, side);
    return crop.toDataURL("image/png");
  }
  return {
    ready: Promise.resolve(true),
    frame(name, k, root) {
      const views = wanted.get(`${name}:${k}`);
      if (!views) return;
      // Drawing keeps its hands off the scenario's random draws.
      const random = Math.random;
      Math.random = () => 0.5;
      render.scene.add(root);
      render.movingRoots?.add(root);
      for (const view of views) taken.push({ name: `${name}-${String(k).padStart(3, "0")}-${view}`, png: draw(view) });
      render.movingRoots?.delete(root);
      render.scene.remove(root);
      Math.random = random;
    },
    take: () => taken.splice(0),
  };
}
