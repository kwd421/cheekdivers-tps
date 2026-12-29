import * as THREE from "three";
import { MARKER_MEDIA as markers } from "../../content/media.js";
import { createButterPouch } from "./butter-pouch.js";
import { packed } from "../../content/pack.js";
export const MARKER_MEDIA = packed("media", "markers", {
  pouch: createButterPouch, flag: markers.flag,
});

const flagTexture = new THREE.TextureLoader().load(MARKER_MEDIA.flag);
flagTexture.colorSpace = THREE.SRGBColorSpace;
export const flagMaterial = new THREE.MeshLambertMaterial({ map: flagTexture });
flagMaterial.userData.shared = true;
