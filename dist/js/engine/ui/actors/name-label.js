import * as THREE from "three";
import { TextureAtlas } from "../../render/texture-atlas.js";

// Labels live on their own camera layer (the game's cameras show it), so a scripted shot can leave them out.
export const NAME_LABEL_LAYER = 7; // 5 is FX_LAYER, 6 GROUND_PROJECTION_LAYER
// userData flag on the materials of the map's own ground marks (spawn and site discs, exit lines): static
// batching merges their meshes, so a shot hides them by material (see markedMaterials).
export const MARK_FLAG = "worldMark";
export const markedMaterials = (scene) => {
  const found = new Set();
  scene.traverse((o) => { for (const m of [].concat(o.material ?? [])) if (m.userData[MARK_FLAG]) found.add(m); });
  return found;
};
const font = "700 44px 'ONE Mobile POP', 'Pretendard', 'Malgun Gothic', sans-serif";
const atlases = new WeakMap();
let measure;

function labelWidth(text) {
  measure ??= document.createElement("canvas").getContext("2d");
  measure.font = font;
  return Math.ceil(measure.measureText(text).width) + 36;
}

function labelTile(scene, width) {
  if (!scene) return null;
  if (!atlases.has(scene)) atlases.set(scene, new TextureAtlas("Actor label text"));
  return atlases.get(scene).reserve(width, 64);
}

export function disposeNameLabels(scene) {
  const labels = atlases.get(scene);
  if (!labels) return;
  labels.dispose();
  atlases.delete(scene);
}

// Sprite contract for consumers, with an optional scene-owned atlas for raids.
export function createNameLabel(text, { height = 2.55, color = "#fff6d8", row = 0, reserve = null,
  scene = null, depthTest = true } = {}) {
  const worldHeight = 0.52;
  const width = Math.max(labelWidth(text), labelWidth(reserve ?? text));
  const tile = labelTile(scene, width);
  const canvas = tile ? null : document.createElement("canvas");
  if (canvas) { canvas.width = width; canvas.height = 64; }
  const texture = tile ? tile.view() : new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest, depthWrite: false }));
  let shown = null;
  function paint(ctx, value, w) {
    ctx.font = font;
    ctx.fillStyle = "rgba(12, 20, 28, 0.72)";
    ctx.beginPath();
    ctx.roundRect(0, 4, w, 56, 14);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(value, w / 2, 33, w - 36);
  }
  function draw(value) {
    if (value === shown) return;
    const w = Math.min(width, labelWidth(value));
    if (tile) {
      tile.crop(w, texture);
      tile.paint(ctx => paint(ctx, value, w), texture);
    } else {
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, width, 64);
      texture.repeat.x = w / width;
      paint(ctx, value, w);
      texture.needsUpdate = true;
    }
    shown = value;
    sprite.scale.set(worldHeight * (w / 64), worldHeight, 1);
  }
  draw(text);
  sprite.position.y = sprite.userData.height = height;
  sprite.center.set(0.5, 0.5 + row * 1.1);
  sprite.renderOrder = 10;
  sprite.layers.set(NAME_LABEL_LAYER);
  sprite.userData.setText = draw;
  sprite.userData.dispose = () => {
    texture.dispose();
    sprite.material.dispose();
  };
  return sprite;
}
