// A mesh whose own shader places its vertices (a rig actor's part that bends,
// actors/rig-skinning.js) says how in `userData.placed`, so that every pass
// that draws it with a material of its own (the sun's shadow, a depth capture,
// a tint) puts them in the same places:
//   { key: names the shader text, uniforms, pars: GLSL with
//     void stand() - called once, first;
//     vec3 placed(vec3 position, vec3 normal) - where the vertex is (the mesh's own space);
//     vec3 turned(vec3 direction) - a direction carried with it }.
// Such a material belongs to its mesh (the uniforms are the mesh's own).

// material: a built-in three material made for `mesh` alone, with its own shader
// hook (if it has one) already set. Returns it; unchanged for an ordinary mesh.
// Its vertex shader may read PLACED_NORMAL (defined only for a placed mesh).
export function placedAs(material, mesh) {
  const placed = mesh.userData.placed;
  if (!placed) return material;
  const prior = material.onBeforeCompile, priorKey = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    prior.call(material, shader, renderer);
    Object.assign(shader.uniforms, placed.uniforms);
    shader.vertexShader = `${placed.pars}\n#define PLACED_NORMAL normalize( turned( normal ) )\n` + shader.vertexShader
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nstand();\ntransformed = placed( position, normal );");
  };
  material.customProgramCacheKey = () => `${priorKey()}-placed-${placed.key}`;
  return material;
}
