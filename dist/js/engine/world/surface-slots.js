// Tiling surface textures by id (map documents: surfaces / a room's
// floorTexture, wallTexture). world/surface-textures.js imports the images, so
// only the browser loads it; it registers them here. Node builders get null
// and keep the surface colour.
let textures = new Map(), loaded = Promise.resolve();
// loaded: settles when every registered image has arrived (or failed). A
// tile drawn before then has no picture yet: three skips its upload with
// "Texture marked for update but no image data found" and uploads it at a
// later draw, a live frame (view/core/raid-render-warmup.js waits for it).
export function registerSurfaceTextures(table, ready = Promise.resolve()) { textures = table; loaded = ready; }
export function surfaceTexturesLoaded() { return loaded; }
// { texture, size, mean, tint } (size: metres one tile covers; tint: the
// material colour for the surface's own colour, see materials.js tintFor) or null.
export function surfaceTexture(id) { return (id && textures.get(id)) || null; }
