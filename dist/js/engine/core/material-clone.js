// Material.clone() for materials that live and die with their copies.
// ShaderMaterial.clone() also clones every texture uniform. Nobody disposed
// those copies, so each one held the shared texture on the GPU after its owner
// disposed the original (a raid or shelter teardown). The copy keeps the
// template's texture objects instead; everything else is cloned as before.
export function cloneSharingTextures(template) {
  const material = template.clone();
  for (const [name, uniform] of Object.entries(template.uniforms || {}))
    if (uniform?.value?.isTexture) material.uniforms[name].value = uniform.value;
  return material;
}

// Presentation wrappers need the source's live uniforms, including render targets.
export function cloneSharingUniforms(template) {
  if (!template.isShaderMaterial) return template.clone();
  // Give Three's copy an empty uniform table so it never clones textures.
  const material = new template.constructor().copy(Object.create(template, { uniforms: { value: {} } }));
  Object.assign(material.uniforms, template.uniforms);
  material.onBeforeCompile = template.onBeforeCompile;
  material.customProgramCacheKey = template.customProgramCacheKey.bind(template);
  return material;
}
