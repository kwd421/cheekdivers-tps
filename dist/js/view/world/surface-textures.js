import * as THREE from "three";
import { registerSurfaceTextures } from "../../engine/world/surface-slots.js";
import { tintFor } from "../../engine/world/materials.js";
import { TABLE } from "../../content/world/surface-textures.js";
const loader = new THREE.TextureLoader(), images = new Map(), arrivals = [];
// One texture per image (several surfaces may share one). tint: what the
// material colour multiplies the tile by so its mean lands on the entry's
// colour (white when it names none).
registerSurfaceTextures(new Map(Object.entries(TABLE).map(([id, { url, size, mean, color, data }]) => {
  if (!images.has(url)) {
    let texture;
    arrivals.push(new Promise((done) => { texture = loader.load(url, done, undefined, done); }));
    texture.colorSpace = data ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 4;
    texture.userData.shared = true;
    images.set(url, texture);
  }
  return [id, { texture: images.get(url), size, mean, tint: tintFor(color, mean) }];
})), Promise.all(arrivals));
