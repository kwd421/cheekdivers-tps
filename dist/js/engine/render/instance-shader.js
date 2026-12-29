import { Material } from "three";

const compatible = new WeakMap();

export function allowInstanceShader(material) {
  compatible.set(material, material.onBeforeCompile);
}

export function supportsInstanceShader(material) {
  return material.onBeforeCompile === Material.prototype.onBeforeCompile ||
    compatible.get(material) === material.onBeforeCompile;
}
