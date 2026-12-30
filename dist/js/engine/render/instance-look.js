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
// Share a program per transparency and normal transform. Only geometry
// with sloped, non-orthogonal axes needs the full inverse transpose.
const looks = new WeakMap();
export function lookMaterial(source, transparent = source.transparent, shear = false) {
  let copies = looks.get(source);
  if (!copies) looks.set(source, copies = []);
  const slot = (transparent ? 1 : 0) + (shear ? 2 : 0);
  return copies[slot] ??= makeLook(source, transparent, shear);
}
function makeLook(source, transparent, shear) {
  const material = source.clone();
  material.transparent = transparent;
  material.onBeforeCompile = function (shader, renderer) {
    source.onBeforeCompile.call(source, shader, renderer);
    patchInstanceLook(shader);
    if (shear) shader.vertexShader = shader.vertexShader.replace("#include <defaultnormal_vertex>", `
      #include <defaultnormal_vertex>
      transformedNormal = normalMatrix * (transpose(inverse(mat3(instanceMatrix))) * objectNormal);
      #ifdef FLIP_SIDED
        transformedNormal = -transformedNormal;
      #endif
    `);
  };
  material.customProgramCacheKey = () => (shear ? "reed-instance-shear:" : "reed-instance-look:") + source.customProgramCacheKey();
  return material;
}
// Frees the copies made for a source (its batches are gone).
export function releaseLook(source) {
  const pair = looks.get(source);
  if (!pair) return;
  looks.delete(source);
  for (const material of pair) material?.dispose();
}
