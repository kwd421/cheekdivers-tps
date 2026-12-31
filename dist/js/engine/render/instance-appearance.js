import * as THREE from "three";
import { atlasTile } from "./texture-atlas.js";
import { instanceOutlineKey, stockOutlineKey } from "./actors/outline.js";
import { supportsInstanceShader } from "./instance-shader.js";
import { KeyCache } from "./key-cache.js";
import { variantBase } from "./instance-look.js";

// The ordinary draw changes the shared material for each actor. A
// batch carries these values as attributes. Register only that hook.
const rigLights = new WeakMap();
export function bindInstanceRig(object, flash, eyes) {
  const material = object.material;
  if (flash && object.isSkinnedMesh && material.isShaderMaterial && material.userData.rigSurface &&
      material.uniforms.flashAt && !material.transparent) {
    rigLights.set(object, { material, flash, eyes: object.userData.iris ? eyes : null,
      hook: object.onBeforeRender, compile: material.onBeforeCompile });
  }
}

const atlasPages = new WeakMap(), atlasKeys = new KeyCache("/");
// The last appearance handed out per object: the same answer is the same
// object, not a new one each frame.
const lastStates = new WeakMap();
function reuse(object, material, atlas, outline, uv, whole = false) {
  const last = lastStates.get(object);
  if (last && last.material === material && last.outline === outline && last.uv === uv && Boolean(last.atlas) === atlas) return last;
  // whole: a whole texture as its page (wholeTile); such a sprite on an
  // actor batches only with others, as a loose one does.
  const state = atlas ? { material, atlas: true, uv, whole } : { material, exact: true, outline };
  lastStates.set(object, state);
  return state;
}
const defaultHook = THREE.Object3D.prototype.onBeforeRender;
// A sprite whose map is in no atlas is its own one-tile page: the whole
// texture (none for a plain sprite), so such sprites batch per texture as
// atlas tiles do (an effect's glows, sparks and tells: one draw each, not one
// per sprite). The page keeps the texture's own transform.
const wholeTiles = new WeakMap(), WHOLE = new THREE.Vector4(0, 0, 1, 1), NO_MAP = { page: { texture: null }, uv: WHOLE };
function wholeTile(texture) {
  if (!texture) return NO_MAP;
  let tile = wholeTiles.get(texture);
  if (!tile) wholeTiles.set(texture, tile = { page: { texture }, uv: WHOLE });
  return tile;
}

function atlasMaterial(material, tile) {
  let page = atlasPages.get(tile.page);
  if (!page) {
    atlasPages.set(tile.page, page = new Map());
    tile.page.texture?.addEventListener("dispose", () => {
      for (const source of page.values()) source.dispose();
      page.clear();
    });
  }
  // Atlas views have the page's sampler; each tile carries UV, color and alpha.
  atlasKeys.begin().push(material.transparent, material.side, material.toneMapped, material.fog, material.depthTest,
    material.depthWrite, material.depthFunc, material.colorWrite, material.blending, material.premultipliedAlpha,
    material.alphaTest, material.polygonOffset, material.polygonOffsetFactor, material.polygonOffsetUnits);
  const key = atlasKeys.key(material);
  if (!page.has(key)) {
    const source = material.isSpriteMaterial ? new THREE.MeshBasicMaterial() : material.clone();
    for (const property of ["transparent", "side", "toneMapped", "fog", "depthTest", "depthWrite", "depthFunc", "colorWrite",
      "blending", "premultipliedAlpha", "alphaTest", "polygonOffset", "polygonOffsetFactor", "polygonOffsetUnits"])
      source[property] = material[property];
    source.map = tile.page.texture;
    source.opacity = 1;
    source.color.setScalar(1);
    page.set(key, source);
  }
  return page.get(key);
}

// A presentation variant (instance-look.js: a flash or fade copy) answers as
// its base material: the batch is the base's, the variant's own values go
// in as the instance look.
export function instanceAppearance(object) {
  const own = object.material;
  if (!own || Array.isArray(own)) return null;
  const material = variantBase(own);
  if (material.clippingPlanes?.length ||
      material.onBeforeRender !== THREE.Material.prototype.onBeforeRender ||
      object.onAfterRender !== THREE.Object3D.prototype.onAfterRender) return null;
  const stencil = material.stencilWrite;
  // Depth winners may replace stencil bits (a transparent batch keeps its
  // instances back to front). Passes that read stencil or change it on
  // failed tests depend on draw order and stay individual.
  if (stencil && (material.stencilFunc !== THREE.AlwaysStencilFunc ||
      material.stencilFail !== THREE.KeepStencilOp || material.stencilZFail !== THREE.KeepStencilOp ||
      material.stencilZPass !== THREE.ReplaceStencilOp)) return null;
  // A stencil wrapper has its own material and render state while
  // sharing the rig's live uniforms. Distinct shaders draw separately.
  if (own.isShaderMaterial && object.isSkinnedMesh) {
    const rig = rigLights.get(object);
    if (rig && !own.transparent && own.depthWrite && own.depthTest && rig.hook === object.onBeforeRender &&
        rig.compile === own.onBeforeCompile && rig.material.uniforms.flashAt === own.uniforms.flashAt &&
        rig.material.vertexShader === own.vertexShader && rig.material.fragmentShader === own.fragmentShader) {
      const state = reuse(object, own, false);
      state.flash = rig.flash;
      state.eyes = rig.eyes;
      return state;
    }
  }
  if (!stencil && material.instanceAppearance && object.onBeforeRender === defaultHook)
    return material.instanceAppearance;
  const outline = object.userData.outline && !material.transparent &&
    (instanceOutlineKey(object, material) || (!stencil && stockOutlineKey(material)));
  if (!outline && (object.onBeforeRender !== defaultHook || !supportsInstanceShader(material))) return null;
  const atlased = atlasTile(material.map), tile = atlased || (material.isSpriteMaterial ? wholeTile(material.map) : null);
  if (!stencil && tile && !object.castShadow && (material.isMeshBasicMaterial || material.isSpriteMaterial) &&
      !material.alphaMap && !material.aoMap && !material.lightMap && !material.envMap &&
      !material.alphaHash && !material.alphaTest && !material.vertexColors &&
      (material.blending === THREE.NormalBlending || material.blending === THREE.AdditiveBlending)) {
    return reuse(object, atlasMaterial(material, tile), true, undefined, tile.uv, !atlased);
  }
  // A transparent material draws as it is (exact): the batch orders its
  // instances back to front and sorts among other transparent draws at their
  // centre (live-instances.js pack), as one see-through part per actor needs.
  if (!object.isMesh || !(material.isMeshBasicMaterial || material.isMeshLambertMaterial ||
      material.isMeshToonMaterial || material.isMeshStandardMaterial) ||
      (!outline && !material.transparent && (!material.depthTest || !material.depthWrite))) return null;
  return reuse(object, material, false, outline, undefined);
}
