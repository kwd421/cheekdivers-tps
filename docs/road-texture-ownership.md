# Cached road texture ownership

Source-only change, 2026-10-09, based on
`c6558321e61f4ff003b1d241804c7841d5682f8a`. Only `pathMaterial` in
`dist/js/engine/world/materials.js` changes runtime behavior.

## Cache ownership and scene cleanup

`pathMaterials` retains one base material per color for the lifetime of the
module. Each base material holds its generated color `map` and ground
`bumpMap`. Explicit consumers in sawmill, harbor and railyard pass that
material to `ribbon`; ribbon calls with a color also use `pathMaterial`.
Nontransparent ribbons use a per-parent `groundOverlayMaterials` cache of
cloned materials to set the existing depth and polygon-offset presentation.

Installed Three r180 `Material.clone` calls `copy`, and `Material.copy`
JSON-copies the material's `userData`. `MeshStandardMaterial.copy` assigns
`map` and `bumpMap` by reference. Consequently, each private road overlay
borrows the exact textures retained by `pathMaterials`; it does not own a
new texture copy.

Both `disposeWorld` in `dist/js/main.js` and `disposeMap` in
`dist/js/tools/lab/main.js` collect textures from nonshared scene materials and
dispose any texture without `userData.shared`. Previously, unloading a road
overlay disposed the cached textures while the module cache continued to
hold them for later worlds. The texture objects and canvas sources survived,
but their renderer resources were released.

The change marks only the cached color and bump textures with the existing
`userData.shared = true` convention. The base material stays unmarked:
marking its material metadata shared would copy that flag into private
overlay clones and make world cleanup skip their material disposal. Road
overlay materials and geometry therefore keep their existing scene-owned
cleanup, while both world-unload paths skip the cache-owned textures.
Three's `Material.dispose` dispatches a material disposal event and does not
dispose its texture fields. Existing player-vision and visibility wrapper
cleanup remains unchanged.

## Bounded benefit and tradeoff

Three r180 `WebGLTextures.onTextureDispose` deallocates the texture's renderer
properties and releases its WebGL texture when its source/cache-key usage
reaches zero. On subsequent use, `initTexture` creates a missing WebGL texture
and forces an upload even when the source image is unchanged. Keeping the
cache-owned textures out of ordinary world cleanup removes this source-
derived redundant allocation/upload path for cached road colors used again
by the same renderer. It does not remove first-use uploads, context-loss
recreation, uploads for new colors, shader setup or unrelated scene work.

This intentionally retains the uploaded texture resources for the cached
colors across world changes, matching the existing module cache lifetime.
There are two cached texture objects per color; no new cache, eviction policy,
global sharing default or teardown system is introduced. Scene-private
textures produced by `textured`, labels and other canvas texture callers
remain unmarked and follow their existing cleanup. No reduction in GPU
memory, frame time or hitch duration has been measured or claimed.

Texture pixels, sizes, color spaces, wrapping, repeat, anisotropy, bump scale,
material render state, shader behavior, geometry, map layout and gameplay
are unchanged. This is not a verified fix for a particular browser hitch.

## Verification limits

Verification consists of source review of all `pathMaterial` call sites,
ribbon material cloning, both world-unload paths and installed Three r180
copy/disposal/upload behavior; `node --check dist/js/engine/world/materials.js` and
`git diff --check`. No tests, harnesses, simulations, builds, browser/Mac
execution, benchmarks, commits, pushes, publication or uploads were run.
