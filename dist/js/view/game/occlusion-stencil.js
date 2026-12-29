import * as THREE from "three";
import { cloneSharingTextures } from "../../engine/core/material-clone.js";
import { allowInstanceShader, supportsInstanceShader } from "../../engine/render/instance-shader.js";
import { registerMaterialVariant } from "../../engine/render/instance-look.js";

// The nearest depth-writing surface decides whether only the own player may
// be drawn through it. Ordinary props/actors replace a farther wall's bit.
export function setOcclusionStencil(material, eligible = false) {
  material.stencilWrite = material.depthWrite;
  material.stencilWriteMask = 1;
  material.stencilFuncMask = 1;
  material.stencilRef = eligible ? 1 : 0;
  material.stencilFunc = THREE.AlwaysStencilFunc;
  material.stencilFail = THREE.KeepStencilOp;
  material.stencilZFail = THREE.KeepStencilOp;
  material.stencilZPass = THREE.ReplaceStencilOp;
  material.userData.reedStencil = true;
}

// A runtime pool's `prepared` (runtime-objects.js): its objects take their
// occlusion materials, and so the batches that draw them, at load, not when
// one first shows mid-raid (a looted gun in hand, a vest dropped on the floor).
export function prepareBlockers(objects, raid) {
  for (const root of objects) raid?.reveal?.registerBlockers(root);
}

// copy: how a shader's uniforms are copied (material-clone.js).
export function clonePresentationMaterial(original, copy = cloneSharingTextures) {
  const material = copy(original);
  material.onBeforeCompile = original.onBeforeCompile;
  material.customProgramCacheKey = original.customProgramCacheKey.bind(original);
  if (supportsInstanceShader(original)) allowInstanceShader(material);
  material.userData.shared = true;
  return material;
}

// A copy that differs from its original only in emissive, opacity or
// transparency (a hit flash, a fade): batched draws give it its original's
// batch and its own values per instance (instance-look.js).
export function cloneLookVariant(original) {
  const material = clonePresentationMaterial(original);
  registerMaterialVariant(material, original);
  return material;
}
