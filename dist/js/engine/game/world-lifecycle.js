// Map load/unload and view-fit steps main.js shares between its map paths.
export function applyMapEnvironment(render, map) {
  render.environment({ sky: map.sky, fog: map.fog, sun: map.sun, ambient: map.ambient,
    sunIntensity: map.sunIntensity, sunOffset: map.sunOffset, ambientIntensity: map.ambientIntensity, fillIntensity: map.fillIntensity,
    modelOnly: map.modelOnly, shadowBounds: map.shadowBounds, sceneLook: map.sceneLook, cloudShadow: map.cloudShadow }, map.root);
}
export function disposeWorld(render, world) {
  if (!world) return;
  render.liveInstances?.dispose();
  if (render.worldLook?.art === world.root) {
    render.worldLook.dispose();
    render.worldLook = null;
  }
  render.scene.remove(world.root);
  const geometries = new Set(),
    materials = new Set(),
    skeletons = new Set(),
    textures = new Set();
  world.root.traverse((o) => {
    if (o.geometry && !o.geometry.userData.shared) geometries.add(o.geometry);
    for (const material of Array.isArray(o.material)
      ? o.material
      : [o.material]) {
      if (!material || material.userData.shared || materials.has(material)) continue;
      materials.add(material);
      for (const value of Object.values(material))
        if (value?.isTexture && !value.userData.shared) textures.add(value);
    }
    // A loaded model may reuse geometry and materials, but each placed
    // rig owns a separate palette. Several of its meshes can share it.
    if (o.isSkinnedMesh && o.skeleton && !o.skeleton.userData?.shared) skeletons.add(o.skeleton);
    if (o.isInstancedMesh || o.isBatchedMesh) o.dispose();
  });
  for (const skeleton of skeletons) skeleton.dispose();
  for (const texture of textures) texture.dispose();
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
  // Animated parts may own GPU work outside the scene (the river's FFT sim).
  for (const animation of world.animated || []) animation.dispose?.();
  render.renderer.renderLists.dispose();
  clearCanvas(render.renderer);
}
// The canvas shows its last drawn picture until something draws again: wiped
// as its world goes, so none of it shows under what comes next (a raid's last
// frame, she lying downed, under the ready room's page until its first draw:
// user 2026-12-19).
function clearCanvas(renderer) {
  if (renderer.getContext().isContextLost()) return;
  const target = renderer.getRenderTarget();
  renderer.setRenderTarget(null);
  renderer.clear(true, true, true);
  renderer.setRenderTarget(target);
}
export function fittedViewSize(view, map, canvas) {
  if (!map?.modelOnly) return view.size;
  const aspect = Math.max(0.3, canvas.clientWidth / canvas.clientHeight);
  const size = Math.max(view.size, (view.minWidth || view.size) / aspect);
  return size * (canvas.clientWidth < 650 ? 1.18 : 1);
}
