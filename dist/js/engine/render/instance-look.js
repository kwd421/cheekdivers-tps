import { settleNumbers } from "../lib/object-shape.js";
// Per-instance look of a batched material. A presentation variant of a
// material (a hit flash's emissive, a fade's opacity: a clone with the same
// shader and other values, registered here) draws in its base's batch with
// its own values as instance data, so a flashed or fading actor still shares
// the crowd's draw instead of drawing alone with a material of its own.
// The batch draws a copy of the base whose shader reads them per instance:
// reedInstanceLook = (emissive x emissiveIntensity, opacity).
const bases = new WeakMap(), LOOK_NUMBERS = ["emissiveIntensity", "opacity"];

// variant: a clone of base for presentation (same shader, other values).
export function registerMaterialVariant(variant, base) {
  bases.set(variant, bases.get(base) ?? base);
  // Its look values will hold fractions; Three starts them as whole numbers.
  settleNumbers(variant, LOOK_NUMBERS);
}

// The material a variant was made from (itself when it is no variant).
export function variantBase(material) {
  return bases.get(material) ?? material;
}

// The values a material gives the instance look: emissive radiance and opacity.
export function writeInstanceLook(attribute, index, material) {
  const emissive = material.emissive, k = material.emissiveIntensity ?? 1, array = attribute.array, at = index * 4;
  array[at] = emissive ? emissive.r * k : 0;
  array[at + 1] = emissive ? emissive.g * k : 0;
  array[at + 2] = emissive ? emissive.b * k : 0;
  array[at + 3] = material.opacity;
}

// The look in a built-in material's shader (MeshBasic, Lambert, Phong,
// Standard, Toon): opacity and emissive radiance from the instance.
export function patchInstanceLook(shader) {
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nattribute vec4 reedInstanceLook;\nvarying vec4 reedLook;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nreedLook = reedInstanceLook;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\nvarying vec4 reedLook;")
    .replace("vec4 diffuseColor = vec4( diffuse, opacity );", "vec4 diffuseColor = vec4( diffuse, reedLook.a );")
    .replace("vec3 totalEmissiveRadiance = emissive;", "vec3 totalEmissiveRadiance = reedLook.rgb;");
}

// The batch's copy of an exact material, drawn only instanced: the source's
// own shader (its compile hook and program key) plus the instance look.
// transparent: a fade's see-through twin of the same base. One copy per
// source and transparency, shared by every batch drawing that source (other
// geometry), so consecutive draws keep their uniforms as the source did.
const looks = new WeakMap();
export function lookMaterial(source, transparent = source.transparent) {
  let pair = looks.get(source);
  if (!pair) looks.set(source, pair = [null, null]);
  const slot = transparent ? 1 : 0;
  if (!pair[slot]) pair[slot] = makeLook(source, transparent);
  return pair[slot];
}
function makeLook(source, transparent) {
  const material = source.clone();
  material.transparent = transparent;
  material.onBeforeCompile = function (shader, renderer) {
    source.onBeforeCompile.call(source, shader, renderer);
    patchInstanceLook(shader);
  };
  material.customProgramCacheKey = () => "reed-instance-look:" + source.customProgramCacheKey();
  return material;
}
// Frees the copies made for a source (its batches are gone).
export function releaseLook(source) {
  const pair = looks.get(source);
  if (!pair) return;
  looks.delete(source);
  for (const material of pair) material?.dispose();
}
