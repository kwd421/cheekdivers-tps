import * as THREE from "three";
import { cloudPixels, cloudLevel, FIELD, SIZE } from "./cloud-noise.js";
export { FIELD };

let made = null;
export function cloudField() {
  if (made) return made;
  const data = cloudPixels();
  const texture = new THREE.DataTexture(data, SIZE, SIZE);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  texture.userData.shared = true;
  made = { texture, data, levels: new Map() };
  return made;
}

// The density level that leaves `cover` (0..1) of the ground in cloud for a
// map with tiles of `scale` m and coverage of `spread` m: measured once on a
// 4 km square, as the GLSL reads it (nearest texel; close enough for a share).
export function levelFor(cover, scale, spread) {
  const field = cloudField(), key = `${cover} ${scale} ${spread}`;
  if (field.levels.has(key)) return field.levels.get(key);
  const level = cloudLevel(field.data, cover, scale, spread);
  field.levels.set(key, level);
  return level;
}
