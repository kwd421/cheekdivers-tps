// GLB fills for userData.modelSlot groups. world/model-props.js imports the
// GLBs, so only the browser loads it; it registers its filler here on load.
// Builders that Node tests also load call fillModelSlots, which leaves the
// slots empty there.
let filler = null, known = new Set();
// ids: the GLB props the filler has (MODEL_PROPS), so a map document can ask
// whether a prop's model exists (hasModelSlot) and otherwise keep its box.
export function registerModelSlotFiller(fill, ids = []) { filler = fill; known = new Set(ids); }
export function hasModelSlot(id) { return known.has(id); }
export function fillModelSlots(root) { filler?.(root); }
