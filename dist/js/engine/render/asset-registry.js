// Engine asset registry: one render resource per distinct asset, shared by
// every object that draws it (Unity's sharedMaterial and asset materials,
// Godot's shared Resource; research/engine-compare-2026-11-27.md). Three has
// no such rule: each `new` or clone() is another material, so two cells of
// the same scenery or two actors of the same model drew with separate copies
// (separate batches and a material switch each, same settings).
//
// derivedMaterial(source, variant, make): the copy of `source` for one
// variant ("vertex colors", a cut height): made once by make(source), then
// handed to every caller asking for the same source and variant. A copy
// lives while its source does: disposing the source disposes its copies;
// disposing a copy drops it from the registry (the next ask makes a new one).
// Code that changes one object's look takes its own copy (outline.js
// ownOutline: Unity's Renderer.material), never a registry copy.
const derived = new WeakMap();

export function derivedMaterial(source, variant, make) {
  let copies = derived.get(source);
  if (!copies) {
    derived.set(source, copies = new Map());
    source.addEventListener("dispose", () => {
      derived.delete(source);
      for (const copy of copies.values()) copy.dispose();
      copies.clear();
    });
  }
  let copy = copies.get(variant);
  if (copy) return copy;
  copy = make(source);
  copy.userData.derivedFrom = variant;
  copies.set(variant, copy);
  copy.addEventListener("dispose", () => { if (copies.get(variant) === copy) copies.delete(variant); });
  return copy;
}
